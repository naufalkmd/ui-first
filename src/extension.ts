import * as path from 'node:path';
import * as vscode from 'vscode';
import { COMMANDS, DEFAULT_REPLICATE_MODEL, OUTPUT_CHANNEL, SECRET_KEYS, SETTINGS, VIEWS } from './constants';
import { LmPipelineClient } from './copilot/lmPipelineClient';
import { DesignFlowService } from './flow/designFlowService';
import { PenpotBridgeServer } from './penpot/bridgeServer';
import { ReplicateClient } from './services/replicateClient';
import type { ActiveFlowSummary } from './types';
import { OutputLogger } from './utils/logger';
import { ControlCenterActions, type ControlCenterHost } from './ui/controlCenterActions';
import { ControlCenterViewProvider } from './webview/controlCenterView';
import { openPenpotEditorPanel } from './webview/penpotEditorView';

function getPenpotBaseUrl(): string {
  return vscode.workspace.getConfiguration().get<string>(SETTINGS.penpotBaseUrl, '').trim();
}

function getPenpotBridgePort(): number {
  const raw = vscode.workspace.getConfiguration().get<number>(SETTINGS.penpotBridgePort, 43138);
  if (!Number.isFinite(raw)) {
    return 43138;
  }
  return Math.max(1024, Math.min(65535, Math.round(raw)));
}

function getOutputFramework(): string {
  return vscode.workspace.getConfiguration().get<string>(SETTINGS.outputFramework, 'nextjs');
}

function normalizeReplicateModels(value: readonly string[] | undefined): string[] {
  const models = (value ?? [])
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .filter((item, index, list) => list.indexOf(item) === index);

  return models.length > 0 ? models : [DEFAULT_REPLICATE_MODEL];
}

function getReplicateModels(): string[] {
  const raw = vscode.workspace.getConfiguration().get<string[]>(SETTINGS.replicateModels, [DEFAULT_REPLICATE_MODEL]);
  return normalizeReplicateModels(raw);
}

function createHost(args: {
  context: vscode.ExtensionContext;
  bridge: PenpotBridgeServer;
  logger: OutputLogger;
  getActiveFlow: () => ActiveFlowSummary | undefined;
}): ControlCenterHost {
  return {
    getWorkspaceUri: () => vscode.workspace.workspaceFolders?.[0]?.uri,
    getPenpotBaseUrl: () => getPenpotBaseUrl(),
    getPenpotBridgePort: () => getPenpotBridgePort(),
    getOutputFramework: () => getOutputFramework(),
    getReplicateModels: () => getReplicateModels(),
    saveSettings: async (settings) => {
      const target =
        vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0
          ? vscode.ConfigurationTarget.Workspace
          : vscode.ConfigurationTarget.Global;
      const config = vscode.workspace.getConfiguration();
      const replicateModels = normalizeReplicateModels(settings.replicateModels);
      await Promise.all([
        config.update(SETTINGS.penpotBaseUrl, settings.penpotBaseUrl, target),
        config.update(SETTINGS.penpotBridgePort, settings.penpotBridgePort, target),
        config.update(SETTINGS.outputFramework, settings.outputFramework, target),
        config.update(SETTINGS.replicateModels, replicateModels, target),
      ]);

      if (settings.replicateApiToken?.trim()) {
        await args.context.secrets.store(SECRET_KEYS.replicateApiToken, settings.replicateApiToken.trim());
      }

      await args.bridge.start(settings.penpotBridgePort);
    },
    hasReplicateToken: async () => {
      const token = await args.context.secrets.get(SECRET_KEYS.replicateApiToken);
      return Boolean(token?.trim());
    },
    configureReplicateKey: async () => ReplicateClient.configureApiToken(args.context),
    openExtensionSettings: async () => {
      await vscode.commands.executeCommand('workbench.action.openSettings', '@ext:naufalkmd.ui-first');
    },
    openPenpotEditor: async () => {
      await openPenpotEditorPanel(args.context, {
        baseUrl: getPenpotBaseUrl(),
        activeFlow: args.getActiveFlow(),
      });
    },
    pickOutputFolder: async (defaultUri: vscode.Uri) => {
      const selected = await vscode.window.showOpenDialog({
        title: 'Choose output folder for generated Next.js app',
        canSelectMany: false,
        canSelectFiles: false,
        canSelectFolders: true,
        defaultUri,
      });

      return selected?.[0];
    },
    confirmOverwrite: async (targetPath: string) => {
      const picked = await vscode.window.showQuickPick(['No', 'Yes'], {
        title: `Folder ${targetPath} exists. Overwrite existing files?`,
      });
      return picked === 'Yes';
    },
    joinPath: (base: vscode.Uri, ...segments: string[]) => vscode.Uri.joinPath(base, ...segments),
    pathExists: async (uri: vscode.Uri) => {
      try {
        await vscode.workspace.fs.stat(uri);
        return true;
      } catch {
        return false;
      }
    },
  };
}

async function runStartFlowFromCommand(actions: ControlCenterActions): Promise<void> {
  const configuredModels = getReplicateModels();
  const prompt = await vscode.window.showInputBox({
    title: 'UI First: Start Penpot Flow',
    prompt: 'Describe the design to generate',
    placeHolder: 'SaaS analytics dashboard with KPI cards and trend charts',
    ignoreFocusOut: true,
  });

  if (!prompt?.trim()) {
    return;
  }

  const imagePrompt = await vscode.window.showInputBox({
    title: 'UI First: Optional Style/Mockup Hints',
    prompt: 'Optional style hints used for prompt engineering and mockup generation',
    placeHolder: 'glass cards, blue gradients, compact nav',
    ignoreFocusOut: true,
  });

  let replicateModel = configuredModels[0] ?? DEFAULT_REPLICATE_MODEL;
  if (configuredModels.length > 1) {
    const pickedModel = await vscode.window.showQuickPick(configuredModels, {
      title: 'UI First: Replicate Model',
      placeHolder: 'Choose the Replicate model for mockup generation',
      ignoreFocusOut: true,
    });

    if (!pickedModel) {
      return;
    }

    replicateModel = pickedModel;
  }

  const result = await actions.startPenpotFlow({
    prompt: prompt.trim(),
    imagePrompt: imagePrompt?.trim() || undefined,
    replicateModel,
  });

  if (!result.ok) {
    vscode.window.showErrorMessage(result.error);
    return;
  }

  const selection = await vscode.window.showInformationMessage(
    `Flow started. Session ${result.data.sessionToken}. Open the Penpot editor, attach the UI First Bridge plugin, sync design, then export the selected board.`,
    'Copy Session Token',
    'Copy Plugin Manifest URL',
    'Open Penpot Editor',
  );

  if (selection === 'Copy Session Token') {
    await vscode.env.clipboard.writeText(result.data.sessionToken);
    vscode.window.showInformationMessage('Session token copied to clipboard.');
  } else if (selection === 'Copy Plugin Manifest URL') {
    await vscode.env.clipboard.writeText(result.data.pluginManifestUrl);
    vscode.window.showInformationMessage('Plugin manifest URL copied to clipboard.');
  } else if (selection === 'Open Penpot Editor') {
    const openResult = await actions.openPenpotEditor();
    if (!openResult.ok) {
      vscode.window.showErrorMessage(openResult.error);
    }
  }
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const output = vscode.window.createOutputChannel(OUTPUT_CHANNEL);
  const logger = new OutputLogger(output);

  const bridge = new PenpotBridgeServer({
    pluginRootDir: path.join(context.extensionPath, 'src', 'penpot-plugin'),
    logger,
  });
  await bridge.start(getPenpotBridgePort());

  const lmPipeline = new LmPipelineClient();
  const flowService = new DesignFlowService({
    lmPipeline,
    bridge,
    resolveReplicateClient: async () => ReplicateClient.fromSecret(context, logger),
    logger,
  });

  const host = createHost({
    context,
    bridge,
    logger,
    getActiveFlow: () => {
      const active = flowService.getActiveFlow();
      if (!active) {
        return undefined;
      }

      return {
        sessionToken: active.sessionToken,
        bridgeUrl: active.bridgeUrl,
        pluginManifestUrl: active.pluginManifestUrl,
        replicateModel: active.replicateModel,
        mockupPath: active.mockupPath,
        mockupStatus: active.mockupStatus,
        sessionState: bridge.getSessionState(active.sessionToken),
      };
    },
  });
  const actions = new ControlCenterActions({
    host,
    flowService,
    bridgeState: (sessionToken) => ({
      running: bridge.isRunning,
      sessionState: sessionToken ? bridge.getSessionState(sessionToken) : undefined,
    }),
  });

  context.subscriptions.push(output);
  context.subscriptions.push({
    dispose: () => {
      void bridge.stop();
    },
  });

  const provider = new ControlCenterViewProvider(context, actions, logger);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(VIEWS.controlCenter, provider, {
      webviewOptions: {
        retainContextWhenHidden: true,
      },
    }),
  );
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (
        event.affectsConfiguration(SETTINGS.penpotBaseUrl) ||
        event.affectsConfiguration(SETTINGS.penpotBridgePort) ||
        event.affectsConfiguration(SETTINGS.outputFramework) ||
        event.affectsConfiguration(SETTINGS.replicateModels)
      ) {
        provider.notifySettingsChanged();
      }
    }),
  );
  context.subscriptions.push(
    context.secrets.onDidChange((event) => {
      if (event.key === SECRET_KEYS.replicateApiToken) {
        provider.notifySettingsChanged();
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(COMMANDS.focusControlCenter, async () => {
      await vscode.commands.executeCommand(`workbench.view.extension.${VIEWS.container}`);
      try {
        await vscode.commands.executeCommand(`${VIEWS.controlCenter}.focus`);
      } catch (error) {
        logger.warn(`Failed to focus Penpot Studio: ${String(error)}`);
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(COMMANDS.configureReplicateKey, async () => {
      const result = await actions.configureReplicateKey();
      if (!result.ok) {
        vscode.window.showErrorMessage(result.error);
        return;
      }
      if (result.data.saved) {
        vscode.window.showInformationMessage('Replicate API token saved in SecretStorage.');
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(COMMANDS.openPenpotEditor, async () => {
      const result = await actions.openPenpotEditor();
      if (!result.ok) {
        vscode.window.showErrorMessage(result.error);
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(COMMANDS.startPenpotFlow, async () => {
      await runStartFlowFromCommand(actions);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(COMMANDS.syncDesignToPenpot, async () => {
      const result = await actions.syncDesignToPenpot();
      if (!result.ok) {
        vscode.window.showErrorMessage(result.error);
        return;
      }
      vscode.window.showInformationMessage('Queued design payload for Penpot plugin.');
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(COMMANDS.convertSelectedFrameToCode, async () => {
      const result = await actions.convertSelectedFrameToCode();
      if (!result.ok) {
        if (result.error !== 'Action cancelled.') {
          vscode.window.showErrorMessage(result.error);
        }
        return;
      }
      const openChoice = await vscode.window.showInformationMessage(
        `Generated Next.js app at ${result.data.outputPath}`,
        'Open Folder',
      );
      if (openChoice === 'Open Folder') {
        await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(result.data.outputPath), {
          forceReuseWindow: false,
        });
      }
    }),
  );

  logger.info('UI First Penpot Studio activated.');
}

export function deactivate(): void {}
