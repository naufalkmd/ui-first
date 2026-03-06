import * as vscode from 'vscode';
import { DEFAULT_OUTPUT_FOLDER, FLOW_DIR, DEFAULT_REPLICATE_MODEL } from '../constants';
import { getReplicateRateLimitRetryAfterMs } from '../services/replicateRetry';
import type {
  ActiveFlowState,
  CodegenResult,
  DesignFlowInput,
  PenpotDslDocument,
  StartFlowResult,
} from '../types';
import { ensureDirectory, pathExists, readTextFile, writeTextFile } from '../utils/fsUtils';
import type { OutputLogger } from '../utils/logger';
import type { LmPipelineClient } from '../copilot/lmPipelineClient';
import type { PenpotBridgeServer } from '../penpot/bridgeServer';
import { generateNextAppFromPenpot } from '../codegen/nextScaffold';

interface ReplicateAdapter {
  generateImageToFile(options: {
    model: string;
    prompt: string;
    destinationUri: vscode.Uri;
    referenceImage?: string;
  }): Promise<void>;
}

interface DesignFlowServiceDeps {
  lmPipeline: LmPipelineClient;
  bridge: PenpotBridgeServer;
  resolveReplicateClient: () => Promise<ReplicateAdapter | undefined>;
  logger: OutputLogger;
}

export class DesignFlowService {
  private activeFlow?: ActiveFlowState;

  constructor(private readonly deps: DesignFlowServiceDeps) {}

  getActiveFlow(): ActiveFlowState | undefined {
    return this.activeFlow ? JSON.parse(JSON.stringify(this.activeFlow)) as ActiveFlowState : undefined;
  }

  async startPenpotFlow(args: {
    workspaceUri: vscode.Uri;
    input: DesignFlowInput;
  }): Promise<StartFlowResult> {
    const replicate = await this.deps.resolveReplicateClient();
    if (!replicate) {
      throw new Error('Replicate token not configured. Run UI First: Configure Replicate API Key.');
    }

    const engineered = await this.deps.lmPipeline.engineerPrompt(args.input);
    const session = this.deps.bridge.startSession();
    const replicateModel = args.input.replicateModel?.trim() || DEFAULT_REPLICATE_MODEL;

    const flowRoot = vscode.Uri.joinPath(args.workspaceUri, FLOW_DIR, session.sessionToken);
    await ensureDirectory(flowRoot);

    const mockupUri = vscode.Uri.joinPath(flowRoot, 'mockup.png');
    let mockupPath: string | undefined;
    let mockupStatus: string | undefined;
    let dsl: PenpotDslDocument;

    try {
      await replicate.generateImageToFile({
        model: replicateModel,
        prompt: engineered.replicatePrompt,
        destinationUri: mockupUri,
      });

      const bytes = await vscode.workspace.fs.readFile(mockupUri);
      dsl = await this.deps.lmPipeline.convertMockupToPenpotDsl({
        input: args.input,
        promptEngineering: engineered,
        mockupBytes: bytes,
        mockupMime: 'image/png',
      });
      mockupPath = mockupUri.fsPath;
      mockupStatus = 'Generated with Replicate.';
    } catch (error) {
      const retryAfterMs = getReplicateRateLimitRetryAfterMs(error);
      if (!retryAfterMs) {
        throw error;
      }

      mockupStatus = `Skipped because Replicate is rate limited. Wait about ${Math.ceil(retryAfterMs / 1_000)}s before retrying mockup generation.`;
      this.deps.logger.warn(`Replicate mockup unavailable; continuing with prompt-only DSL generation. ${mockupStatus}`);
      dsl = await this.deps.lmPipeline.convertPromptToPenpotDsl({
        input: args.input,
        promptEngineering: engineered,
      });
    }

    await this.persistFlowArtifacts(flowRoot, {
      dsl,
      engineeredPrompt: engineered.engineeredPrompt,
      replicatePrompt: engineered.replicatePrompt,
      sessionToken: session.sessionToken,
      bridgeUrl: session.bridgeUrl,
      pluginManifestUrl: session.pluginManifestUrl,
      replicateModel,
      mockupPath,
      mockupStatus,
    });
    this.deps.bridge.queueDesign(session.sessionToken, dsl);

    this.activeFlow = {
      sessionToken: session.sessionToken,
      bridgeUrl: session.bridgeUrl,
      pluginManifestUrl: session.pluginManifestUrl,
      replicateModel,
      workspacePath: args.workspaceUri.fsPath,
      mockupPath,
      mockupStatus,
      engineeredPrompt: engineered.engineeredPrompt,
      replicatePrompt: engineered.replicatePrompt,
      dsl,
    };

    this.deps.logger.info(`Started Penpot flow for session ${session.sessionToken}`);
    return {
      sessionToken: session.sessionToken,
      replicateModel,
      mockupPath,
      mockupStatus,
      engineeredPrompt: engineered.engineeredPrompt,
      replicatePrompt: engineered.replicatePrompt,
      bridgeUrl: session.bridgeUrl,
      pluginManifestUrl: session.pluginManifestUrl,
    };
  }

  syncDesignToPenpot(): PenpotDslDocument {
    if (!this.activeFlow) {
      throw new Error('No active flow. Start a Penpot flow first.');
    }

    this.deps.bridge.queueDesign(this.activeFlow.sessionToken, this.activeFlow.dsl);
    this.deps.logger.info(`Queued Penpot DSL for session ${this.activeFlow.sessionToken}`);
    return JSON.parse(JSON.stringify(this.activeFlow.dsl)) as PenpotDslDocument;
  }

  async convertSelectedFrameToCode(args: {
    outputUri: vscode.Uri;
    overwrite: boolean;
    outputFramework: string;
  }): Promise<CodegenResult> {
    if (!this.activeFlow) {
      throw new Error('No active flow. Start a Penpot flow first.');
    }

    let frame;
    try {
      frame = await this.deps.bridge.waitForExport(this.activeFlow.sessionToken, 180_000);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/Timed out waiting for Penpot selected frame export/i.test(message)) {
        throw new Error(
          'Timed out waiting for Penpot selected frame export. In Penpot, open UI First Bridge, save the current session token, select exactly one board, click "Export Selected Board", then retry conversion.',
        );
      }
      throw error;
    }
    const converted = await this.deps.lmPipeline.convertPenpotFrameToTailwind({
      frame,
      outputFramework: args.outputFramework,
    });

    return generateNextAppFromPenpot({
      outputUri: args.outputUri,
      overwrite: args.overwrite,
      routeSlug: converted.routeSlug,
      pageTitle: converted.pageTitle,
      bodyHtml: converted.bodyHtml,
      logger: this.deps.logger,
    });
  }

  static buildDefaultOutputUri(root: vscode.Uri): vscode.Uri {
    return vscode.Uri.joinPath(root, DEFAULT_OUTPUT_FOLDER);
  }

  private async persistFlowArtifacts(
    flowRoot: vscode.Uri,
    args: {
      dsl: PenpotDslDocument;
      engineeredPrompt: string;
      replicatePrompt: string;
      sessionToken: string;
      bridgeUrl: string;
      pluginManifestUrl: string;
      replicateModel: string;
      mockupPath?: string;
      mockupStatus?: string;
    },
  ): Promise<void> {
    const dslUri = vscode.Uri.joinPath(flowRoot, 'penpot.dsl.json');
    const metaUri = vscode.Uri.joinPath(flowRoot, 'flow.meta.json');
    await writeTextFile(dslUri, `${JSON.stringify(args.dsl, null, 2)}\n`);
    await writeTextFile(
      metaUri,
      `${JSON.stringify(
        {
          engineeredPrompt: args.engineeredPrompt,
          replicatePrompt: args.replicatePrompt,
          sessionToken: args.sessionToken,
          bridgeUrl: args.bridgeUrl,
          pluginManifestUrl: args.pluginManifestUrl,
          replicateModel: args.replicateModel,
          createdAt: new Date().toISOString(),
        },
        null,
        2,
      )}\n`,
    );

    const mockupUri = vscode.Uri.joinPath(flowRoot, 'mockup.png');
    const hasMockupFile = await pathExists(mockupUri);
    const indexUri = vscode.Uri.joinPath(flowRoot, 'README.md');
    await writeTextFile(
      indexUri,
      [
        '# UI First Penpot Flow',
        '',
        hasMockupFile ? '- Mockup: `mockup.png`' : '- Mockup: not generated',
        args.mockupStatus ? `- Mockup status: ${args.mockupStatus}` : undefined,
        `- Replicate model: \`${args.replicateModel}\``,
        '- DSL: `penpot.dsl.json`',
        '- Metadata: `flow.meta.json`',
        `- Session token: \`${args.sessionToken}\``,
        `- Bridge URL: \`${args.bridgeUrl}\``,
        `- Plugin manifest URL: \`${args.pluginManifestUrl}\``,
        '',
        '## Prompts',
        '',
        `- Engineered prompt: ${args.engineeredPrompt}`,
        `- Replicate prompt: ${args.replicatePrompt}`,
        '',
        '## Next Steps',
        '',
        '1. Install or open the UI First Bridge plugin in Penpot.',
        '2. Save the bridge URL and session token in the plugin UI.',
        '3. Click "Sync Design From Bridge" in the Penpot plugin.',
        '4. Edit the design inside Penpot.',
        '5. Select exactly one board in Penpot and click "Export Selected Board" in the plugin.',
        '6. Run "Convert Selected Frame To Code" in UI First.',
        '',
      ]
        .filter((line): line is string => Boolean(line))
        .join('\n'),
    );

    // Ensure text files are readable (throws early when FS or permissions are problematic).
    await readTextFile(vscode.Uri.joinPath(flowRoot, 'penpot.dsl.json'));
  }
}
