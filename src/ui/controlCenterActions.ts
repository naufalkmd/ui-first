import type * as vscode from 'vscode';
import { DEFAULT_REPLICATE_MODEL, SETTINGS } from '../constants';
import type {
  ActiveFlowSummary,
  DesignFlowInput,
  PenpotBridgeSessionState,
  StartFlowResult,
} from '../types';
import type { DesignFlowService } from '../flow/designFlowService';
import type { CodegenResult } from '../types';

export interface ActionSuccess<T> {
  ok: true;
  data: T;
}

export interface ActionFailure {
  ok: false;
  error: string;
}

export type ActionResult<T> = ActionSuccess<T> | ActionFailure;

export interface StudioSettingsSnapshot {
  penpotBaseUrl: string;
  penpotBridgePort: number;
  outputFramework: string;
  replicateModels: string[];
  replicateConfigured: boolean;
  bridgeRunning: boolean;
  activeFlow?: ActiveFlowSummary;
}

export interface ControlCenterHost {
  getWorkspaceUri: () => vscode.Uri | undefined;
  getPenpotBaseUrl: () => string;
  getPenpotBridgePort: () => number;
  getOutputFramework: () => string;
  getReplicateModels: () => string[];
  saveSettings: (settings: {
    penpotBaseUrl: string;
    penpotBridgePort: number;
    outputFramework: string;
    replicateModels: string[];
    replicateApiToken?: string;
  }) => Promise<void>;
  hasReplicateToken: () => Promise<boolean>;
  configureReplicateKey: () => Promise<boolean>;
  openExtensionSettings: () => Promise<void>;
  openPenpotEditor: () => Promise<void>;
  pickOutputFolder: (defaultUri: vscode.Uri) => Promise<vscode.Uri | undefined>;
  confirmOverwrite: (targetPath: string) => Promise<boolean>;
  joinPath: (base: vscode.Uri, ...segments: string[]) => vscode.Uri;
  pathExists: (uri: vscode.Uri) => Promise<boolean>;
}

interface ControlCenterActionsDeps {
  host: ControlCenterHost;
  flowService: DesignFlowService;
  bridgeState: (sessionToken?: string) => {
    running: boolean;
    sessionState?: PenpotBridgeSessionState;
  };
}

const WORKSPACE_REQUIRED_MESSAGE =
  'Open a workspace folder before using UI First. Use File -> Open Folder and retry.';
const ACTION_CANCELLED_MESSAGE = 'Action cancelled.';

export class ControlCenterActions {
  constructor(private readonly deps: ControlCenterActionsDeps) {}

  private requireWorkspaceUri(): ActionResult<vscode.Uri> {
    const workspace = this.deps.host.getWorkspaceUri();
    if (!workspace) {
      return {
        ok: false,
        error: WORKSPACE_REQUIRED_MESSAGE,
      };
    }

    return {
      ok: true,
      data: workspace,
    };
  }

  async loadSettings(): Promise<ActionResult<StudioSettingsSnapshot>> {
    try {
      const replicateConfigured = await this.deps.host.hasReplicateToken();
      const active = this.deps.flowService.getActiveFlow();
      return {
        ok: true,
        data: {
          penpotBaseUrl: this.deps.host.getPenpotBaseUrl(),
          penpotBridgePort: this.deps.host.getPenpotBridgePort(),
          outputFramework: this.deps.host.getOutputFramework(),
          replicateModels: this.deps.host.getReplicateModels(),
          replicateConfigured,
          bridgeRunning: this.deps.bridgeState(active?.sessionToken).running,
          activeFlow: active
            ? {
                sessionToken: active.sessionToken,
                bridgeUrl: active.bridgeUrl,
                pluginManifestUrl: active.pluginManifestUrl,
                replicateModel: active.replicateModel,
                mockupPath: active.mockupPath,
                mockupStatus: active.mockupStatus,
                sessionState: this.deps.bridgeState(active.sessionToken).sessionState,
              }
            : undefined,
        },
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async saveSettings(payload: {
    penpotBaseUrl: string;
    penpotBridgePort: number;
    outputFramework: string;
    replicateModels: string[];
    replicateApiToken?: string;
  }): Promise<ActionResult<StudioSettingsSnapshot>> {
    try {
      await this.deps.host.saveSettings(payload);
      return await this.loadSettings();
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async startPenpotFlow(input: DesignFlowInput): Promise<ActionResult<StartFlowResult>> {
    const workspace = this.requireWorkspaceUri();
    if (!workspace.ok) {
      return workspace;
    }

    const penpotBaseUrl = this.deps.host.getPenpotBaseUrl().trim();
    if (!penpotBaseUrl) {
      return {
        ok: false,
        error: `Missing ${SETTINGS.penpotBaseUrl} setting.`,
      };
    }

    try {
      const replicateModel =
        input.replicateModel?.trim() || this.deps.host.getReplicateModels()[0] || DEFAULT_REPLICATE_MODEL;
      const started = await this.deps.flowService.startPenpotFlow({
        workspaceUri: workspace.data,
        input: {
          ...input,
          replicateModel,
        },
      });
      return {
        ok: true,
        data: started,
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async openExtensionSettings(): Promise<ActionResult<{ opened: boolean }>> {
    try {
      await this.deps.host.openExtensionSettings();
      return {
        ok: true,
        data: { opened: true },
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async syncDesignToPenpot(): Promise<ActionResult<{ queued: boolean }>> {
    try {
      this.deps.flowService.syncDesignToPenpot();
      return {
        ok: true,
        data: { queued: true },
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async convertSelectedFrameToCode(): Promise<ActionResult<CodegenResult>> {
    const workspace = this.requireWorkspaceUri();
    if (!workspace.ok) {
      return workspace;
    }

    const targetRoot = await this.deps.host.pickOutputFolder(workspace.data);
    if (!targetRoot) {
      return {
        ok: false,
        error: ACTION_CANCELLED_MESSAGE,
      };
    }

    const outputUri = this.deps.host.joinPath(targetRoot, 'generated-app');
    const exists = await this.deps.host.pathExists(outputUri);

    let overwrite = false;
    if (exists) {
      overwrite = await this.deps.host.confirmOverwrite(outputUri.fsPath);
      if (!overwrite) {
        return {
          ok: false,
          error: ACTION_CANCELLED_MESSAGE,
        };
      }
    }

    try {
      const result = await this.deps.flowService.convertSelectedFrameToCode({
        outputUri,
        overwrite,
        outputFramework: this.deps.host.getOutputFramework(),
      });
      return {
        ok: true,
        data: result,
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async configureReplicateKey(): Promise<ActionResult<{ saved: boolean }>> {
    try {
      const saved = await this.deps.host.configureReplicateKey();
      return {
        ok: true,
        data: { saved },
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async openPenpotEditor(): Promise<ActionResult<undefined>> {
    try {
      await this.deps.host.openPenpotEditor();
      return {
        ok: true,
        data: undefined,
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
