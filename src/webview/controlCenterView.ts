import type * as vscode from 'vscode';
import { DEFAULT_REPLICATE_MODEL } from '../constants';
import type { ControlCenterActions } from '../ui/controlCenterActions';
import type { OutputLogger } from '../utils/logger';
import { parseControlCenterInboundMessage, type ControlCenterOutboundMessage } from './controlCenterMessages';

function getNonce(): string {
  let value = '';
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let index = 0; index < 32; index += 1) {
    value += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return value;
}

const CANCELLED_MESSAGE = 'Action cancelled.';

export class ControlCenterViewProvider implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly actions: ControlCenterActions,
    private readonly logger: OutputLogger,
  ) {}

  resolveWebviewView(view: vscode.WebviewView): void | Thenable<void> {
    this.view = view;
    view.webview.options = {
      enableScripts: true,
      enableCommandUris: true,
    };

    view.webview.onDidReceiveMessage(
      async (message: unknown) => {
        await this.handleMessage(message);
      },
      undefined,
      this.context.subscriptions,
    );

    view.onDidChangeVisibility(
      () => {
        if (view.visible) {
          void this.refreshSettings();
        }
      },
      undefined,
      this.context.subscriptions,
    );

    view.webview.html = this.buildHtml(view.webview);
  }

  public notifySettingsChanged(): void {
    void this.refreshSettings();
  }

  private async handleMessage(message: unknown): Promise<void> {
    const parsed = parseControlCenterInboundMessage(message);
    if (!parsed.ok) {
      this.postError('invalid', parsed.error);
      return;
    }

    switch (parsed.message.type) {
      case 'ready':
        this.postStatus('info', 'Penpot Studio ready.');
        await this.refreshSettings();
        break;
      case 'loadSettings':
        await this.refreshSettings();
        break;
      case 'saveSettings': {
        const payload = parsed.message.payload;
        await this.runBusyAction('saveSettings', 'Saving settings...', async () => {
          const result = await this.actions.saveSettings(payload);
          if (!result.ok) {
            this.postError('saveSettings', result.error);
            return;
          }

          this.post({
            type: 'settings',
            payload: result.data,
          });
          this.postResult('saveSettings', 'Settings saved.', result.data);
        });
        break;
      }
      case 'startFlow': {
        const payload = parsed.message.payload;
        await this.runBusyAction(
          'startFlow',
          'Running flow: Copilot prompt engineering -> Replicate mockup -> Copilot Penpot DSL...',
          async () => {
            const result = await this.actions.startPenpotFlow(payload);
            if (!result.ok) {
              this.postError('startFlow', result.error);
              return;
            }
            this.postResult(
              'startFlow',
              `Flow started. Session ${result.data.sessionToken}. Open Penpot editor, attach UI First Bridge in Penpot, sync design, then export the selected board.`,
              result.data,
            );
            await this.refreshSettings();
          },
        );
        break;
      }
      case 'syncDesign':
        await this.runBusyAction('syncDesign', 'Queueing DSL for Penpot plugin...', async () => {
          const result = await this.actions.syncDesignToPenpot();
          if (!result.ok) {
            this.postError('syncDesign', result.error);
            return;
          }
          this.postResult('syncDesign', 'Design payload queued for Penpot.', result.data);
        });
        break;
      case 'convertToCode':
        await this.runBusyAction(
          'convertToCode',
          'Waiting for selected frame export from Penpot, then generating code...',
          async () => {
            const result = await this.actions.convertSelectedFrameToCode();
            if (!result.ok) {
              if (result.error === CANCELLED_MESSAGE) {
                this.postStatus('warn', CANCELLED_MESSAGE);
                return;
              }
              this.postError('convertToCode', result.error);
              return;
            }
            this.postResult('convertToCode', `Generated app at ${result.data.outputPath}`, result.data);
          },
        );
        break;
      case 'configureReplicateKey':
        await this.runBusyAction('configureReplicateKey', 'Opening Replicate key prompt...', async () => {
          const result = await this.actions.configureReplicateKey();
          if (!result.ok) {
            this.postError('configureReplicateKey', result.error);
            return;
          }
          if (result.data.saved) {
            this.postResult('configureReplicateKey', 'Replicate API token saved in SecretStorage.');
            await this.refreshSettings();
          } else {
            this.postStatus('warn', CANCELLED_MESSAGE);
          }
        });
        break;
      case 'openExtensionSettings':
        await this.runBusyAction('openExtensionSettings', 'Opening UI First settings...', async () => {
          const result = await this.actions.openExtensionSettings();
          if (!result.ok) {
            this.postError('openExtensionSettings', result.error);
            return;
          }
          this.postResult('openExtensionSettings', 'Opened UI First extension settings.');
        });
        break;
      case 'openPenpotEditor':
        await this.runBusyAction('openPenpotEditor', 'Opening embedded Penpot editor...', async () => {
          const result = await this.actions.openPenpotEditor();
          if (!result.ok) {
            this.postError('openPenpotEditor', result.error);
            return;
          }
          this.postResult('openPenpotEditor', 'Embedded Penpot editor opened.');
        });
        break;
      default:
        this.postError('unknown', 'Unsupported action.');
        break;
    }
  }

  private async refreshSettings(): Promise<void> {
    const settings = await this.actions.loadSettings();
    if (!settings.ok) {
      this.postError('loadSettings', settings.error);
      return;
    }

    this.post({
      type: 'settings',
      payload: settings.data,
    });
  }

  private async runBusyAction(
    action: string,
    busyMessage: string,
    fn: () => Promise<void>,
  ): Promise<void> {
    this.post({
      type: 'busy',
      payload: {
        busy: true,
        message: busyMessage,
      },
    });

    try {
      await fn();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.postError(action, message);
      this.logger.error(`Control center action failed: ${action}`, error);
    } finally {
      this.post({
        type: 'busy',
        payload: {
          busy: false,
        },
      });
    }
  }

  private postResult(action: string, message: string, data?: unknown): void {
    this.post({
      type: 'result',
      payload: {
        action,
        message,
        data,
      },
    });
  }

  private postError(action: string, error: string): void {
    this.post({
      type: 'error',
      payload: {
        action,
        error,
      },
    });
  }

  private postStatus(level: 'info' | 'warn' | 'error', message: string): void {
    this.post({
      type: 'status',
      payload: {
        level,
        message,
      },
    });
  }

  private post(message: ControlCenterOutboundMessage): void {
    if (!this.view) {
      return;
    }
    void this.view.webview.postMessage(message);
  }

  private buildHtml(webview: vscode.Webview): string {
    const nonce = getNonce();
    const extensionSettingsCommandUri = `command:workbench.action.openSettings?${encodeURIComponent(JSON.stringify(['@ext:naufalkmd.ui-first']))}`;
    return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';" />
    <title>UI First Penpot Studio</title>
    <style>
      :root {
        --panel-border: var(--vscode-editorWidget-border, var(--vscode-panel-border));
        --panel-bg: var(--vscode-editorWidget-background, var(--vscode-sideBar-background));
        --panel-muted: var(--vscode-descriptionForeground);
        --panel-accent: var(--vscode-textLink-foreground, var(--vscode-button-background));
        --panel-strong: var(--vscode-foreground);
        --panel-soft: var(--vscode-textCodeBlock-background, var(--vscode-editor-background));
      }
      * {
        box-sizing: border-box;
      }
      body {
        margin: 0;
        padding: 14px;
        font-family: var(--vscode-font-family);
        font-size: var(--vscode-font-size);
        color: var(--panel-strong);
        background:
          radial-gradient(circle at top right, rgba(77, 148, 255, 0.16), transparent 34%),
          radial-gradient(circle at top left, rgba(255, 179, 71, 0.09), transparent 28%),
          var(--vscode-sideBar-background);
      }
      .shell {
        display: grid;
        gap: 14px;
      }
      .card {
        position: relative;
        display: grid;
        gap: 12px;
        background:
          linear-gradient(180deg, rgba(255, 255, 255, 0.02), rgba(255, 255, 255, 0)),
          var(--panel-bg);
        border: 1px solid var(--panel-border);
        border-radius: 14px;
        padding: 14px;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.08);
      }
      .card-accent {
        border-color: rgba(77, 148, 255, 0.35);
      }
      .hero {
        gap: 14px;
        padding: 16px;
        background:
          linear-gradient(140deg, rgba(77, 148, 255, 0.18), rgba(77, 148, 255, 0.03) 34%, rgba(255, 179, 71, 0.08)),
          var(--panel-bg);
      }
      .hero-top,
      .card-head,
      .toolbar,
      .status-strip,
      .button-grid,
      .field-row {
        display: grid;
        gap: 10px;
      }
      .hero-top {
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: start;
      }
      .eyebrow {
        font-size: 11px;
        letter-spacing: 0.16em;
        text-transform: uppercase;
        color: var(--panel-muted);
      }
      h1 {
        margin: 4px 0 6px;
        font-size: 22px;
        line-height: 1.1;
      }
      .hero-copy,
      .card-copy,
      .hint {
        margin: 0;
        color: var(--panel-muted);
        font-size: 11px;
        line-height: 1.45;
      }
      .card-head {
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: start;
      }
      h3 {
        margin: 0 0 4px;
        font-size: 12px;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--panel-muted);
      }
      .card-title {
        font-size: 16px;
        font-weight: 700;
        line-height: 1.2;
      }
      .status-strip {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
      .pill {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 34px;
        border-radius: 999px;
        border: 1px solid rgba(77, 148, 255, 0.22);
        background: rgba(77, 148, 255, 0.09);
        color: var(--panel-strong);
        padding: 0 10px;
        font-size: 11px;
        text-align: center;
      }
      label {
        display: grid;
        gap: 7px;
        font-size: 12px;
      }
      input,
      textarea,
      button,
      select {
        width: 100%;
        border: 1px solid var(--vscode-input-border, var(--panel-border));
        border-radius: 10px;
        background: var(--vscode-input-background);
        color: var(--vscode-input-foreground);
        padding: 10px 11px;
        font: inherit;
      }
      input,
      select {
        min-height: 38px;
      }
      textarea {
        min-height: 104px;
        resize: vertical;
      }
      input:focus,
      textarea:focus,
      select:focus,
      button:focus,
      .button-link:focus {
        outline: 1px solid var(--panel-accent);
        outline-offset: 1px;
      }
      .field-row,
      .button-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .button-grid.compact {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
      button,
      .button-link {
        cursor: pointer;
        border-color: transparent;
        background: var(--vscode-button-background);
        color: var(--vscode-button-foreground);
        font-weight: 600;
        transition: transform 120ms ease, filter 120ms ease, opacity 120ms ease;
      }
      button:hover,
      .button-link:hover {
        filter: brightness(1.05);
        transform: translateY(-1px);
      }
      button.secondary,
      .button-link.secondary {
        background: var(--vscode-button-secondaryBackground);
        color: var(--vscode-button-secondaryForeground);
      }
      button.ghost,
      .button-link.ghost {
        border-color: var(--panel-border);
        background: rgba(255, 255, 255, 0.02);
        color: var(--panel-strong);
      }
      .button-link {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 38px;
        width: 100%;
        border: 1px solid transparent;
        border-radius: 10px;
        padding: 10px 11px;
        text-decoration: none;
        text-align: center;
      }
      button:disabled,
      .button-link[aria-disabled="true"] {
        opacity: 0.6;
        cursor: not-allowed;
        transform: none;
        pointer-events: none;
      }
      .panel {
        max-height: 260px;
        overflow: auto;
        white-space: pre-wrap;
        font-family: var(--vscode-editor-font-family);
        font-size: 11px;
        line-height: 1.45;
        border: 1px solid var(--panel-border);
        border-radius: 12px;
        padding: 11px;
        background: var(--panel-soft);
      }
      .panel.tight {
        min-height: 180px;
      }
      .callout {
        border: 1px dashed rgba(77, 148, 255, 0.32);
        border-radius: 12px;
        padding: 10px 11px;
        background: rgba(77, 148, 255, 0.06);
      }
      .toolbar {
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
      }
      #busyText {
        min-height: 18px;
        color: var(--panel-accent);
        font-weight: 600;
      }
      @media (max-width: 520px) {
        .hero-top,
        .card-head,
        .toolbar,
        .field-row,
        .button-grid,
        .button-grid.compact,
        .status-strip {
          grid-template-columns: 1fr;
        }
      }
    </style>
  </head>
  <body>
    <div class="shell">
      <section class="card hero">
        <div class="hero-top">
          <div>
            <div class="eyebrow">UI First</div>
            <h1>Penpot Studio</h1>
            <p class="hero-copy">Prompt-driven design flow for Penpot, Replicate mockups, and frame-to-code handoff inside VS Code.</p>
          </div>
          <a id="openExtensionSettingsBtn" class="button-link ghost" href="${extensionSettingsCommandUri}">Open VS Code Settings</a>
        </div>
        <div class="status-strip">
          <span id="replicateStatus" class="pill">Replicate key: loading</span>
          <span id="bridgeStatus" class="pill">Bridge: loading</span>
          <span id="modelCountStatus" class="pill">Models: loading</span>
        </div>
      </section>

      <section class="card card-accent">
        <div class="card-head">
          <div>
            <h3>Start Flow</h3>
            <div class="card-title">Generate a Penpot-ready concept</div>
            <p class="card-copy">Write the product direction, choose the Replicate model, then start the design pipeline.</p>
          </div>
        </div>
        <label>Prompt
          <textarea id="promptInput" placeholder="Design a SaaS analytics dashboard with KPI cards, quick filters, revenue trend chart, and recent invoices table"></textarea>
        </label>
        <label>Style and mockup hints
          <input id="imagePromptInput" type="text" placeholder="clean glass cards, blue accent, subtle gradients, compact nav" />
        </label>
        <label>Replicate model
          <select id="replicateModelInput">
            <option value="${DEFAULT_REPLICATE_MODEL}">${DEFAULT_REPLICATE_MODEL}</option>
          </select>
        </label>
        <div class="button-grid">
          <button id="startFlowBtn" type="button">Start Penpot Flow</button>
          <button id="syncBtn" type="button" class="secondary">Sync Design To Penpot</button>
          <button id="openPenpotEditorBtn" type="button" class="ghost">Open Penpot Editor</button>
          <button id="convertBtn" type="button" class="secondary">Convert Selected Frame To Code</button>
        </div>
        <div class="callout">
          <p class="hint">Run the UI First Bridge plugin inside your Penpot file to receive DSL and export the selected board back into VS Code.</p>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <div>
            <h3>Active Flow</h3>
            <div class="card-title">Current bridge session</div>
            <p class="card-copy">Use the session token and manifest URL here when pairing the Penpot plugin with the active flow.</p>
          </div>
          <button id="openPenpotEditorSecondaryBtn" type="button" class="ghost">Open Penpot Editor</button>
        </div>
        <div id="activeFlowBox" class="panel tight">No active flow.</div>
      </section>

      <section class="card">
        <div class="card-head">
          <div>
            <h3>Penpot Studio Settings</h3>
            <div class="card-title">Workspace defaults and credentials</div>
            <p class="card-copy">These values feed the embedded Penpot editor, bridge server, and available Replicate model choices.</p>
          </div>
        </div>
        <label>Penpot Base URL
          <input id="penpotBaseUrlInput" type="text" placeholder="http://localhost:9002" />
        </label>
        <div class="field-row">
          <label>Bridge Port
            <input id="bridgePortInput" type="number" min="1024" max="65535" value="43138" />
          </label>
          <label>Output Framework
            <select id="outputFrameworkInput">
              <option value="nextjs">nextjs</option>
            </select>
          </label>
        </div>
        <label>Replicate Models
          <textarea id="replicateModelsInput" placeholder="${DEFAULT_REPLICATE_MODEL}&#10;another-owner/another-model"></textarea>
        </label>
        <label>Replicate API Key
          <input id="replicateApiTokenInput" type="password" placeholder="Stored securely in SecretStorage. Leave blank to keep current key." />
        </label>
        <div class="button-grid compact">
          <button id="saveSettingsBtn" type="button">Save Settings</button>
          <button id="reloadSettingsBtn" type="button" class="secondary">Reload</button>
          <a id="openExtensionSettingsSecondaryBtn" class="button-link ghost" href="${extensionSettingsCommandUri}">Open VS Code Settings</a>
        </div>
        <p class="hint">Add one Replicate model per line. The Start Flow dropdown is populated from this list.</p>
      </section>

      <section class="card">
        <div class="toolbar">
          <div>
            <h3>Status</h3>
            <div class="card-title">Activity log</div>
          </div>
          <div id="busyText"></div>
        </div>
        <div id="statusLog" class="panel"></div>
      </section>
    </div>

    <script nonce="${nonce}">
      const vscode = acquireVsCodeApi();
      const elements = {
        penpotBaseUrlInput: document.getElementById('penpotBaseUrlInput'),
        bridgePortInput: document.getElementById('bridgePortInput'),
        outputFrameworkInput: document.getElementById('outputFrameworkInput'),
        replicateModelsInput: document.getElementById('replicateModelsInput'),
        replicateApiTokenInput: document.getElementById('replicateApiTokenInput'),
        saveSettingsBtn: document.getElementById('saveSettingsBtn'),
        reloadSettingsBtn: document.getElementById('reloadSettingsBtn'),
        replicateStatus: document.getElementById('replicateStatus'),
        bridgeStatus: document.getElementById('bridgeStatus'),
        modelCountStatus: document.getElementById('modelCountStatus'),
        promptInput: document.getElementById('promptInput'),
        imagePromptInput: document.getElementById('imagePromptInput'),
        replicateModelInput: document.getElementById('replicateModelInput'),
        startFlowBtn: document.getElementById('startFlowBtn'),
        syncBtn: document.getElementById('syncBtn'),
        openPenpotEditorBtn: document.getElementById('openPenpotEditorBtn'),
        openPenpotEditorSecondaryBtn: document.getElementById('openPenpotEditorSecondaryBtn'),
        convertBtn: document.getElementById('convertBtn'),
        openExtensionSettingsBtn: document.getElementById('openExtensionSettingsBtn'),
        openExtensionSettingsSecondaryBtn: document.getElementById('openExtensionSettingsSecondaryBtn'),
        activeFlowBox: document.getElementById('activeFlowBox'),
        busyText: document.getElementById('busyText'),
        statusLog: document.getElementById('statusLog'),
      };
      let lastActiveSessionToken = '';
      let lastSessionStateSignature = '';

      function appendStatus(level, message) {
        const now = new Date().toLocaleTimeString();
        const line = '[' + now + '] ' + level.toUpperCase() + ': ' + message;
        elements.statusLog.textContent = line + '\\n' + elements.statusLog.textContent;
      }

      function setBusy(busy, message) {
        document.querySelectorAll('button, input, textarea, select, .button-link').forEach((node) => {
          if (node instanceof HTMLAnchorElement) {
            if (busy) {
              node.setAttribute('aria-disabled', 'true');
              node.tabIndex = -1;
            } else {
              node.removeAttribute('aria-disabled');
              node.tabIndex = 0;
            }
            return;
          }
          node.disabled = busy;
        });
        elements.busyText.textContent = busy ? (message || 'Working...') : '';
      }

      function post(type, payload) {
        vscode.postMessage({ type, payload });
      }

      function parseReplicateModels(value) {
        return String(value || '')
          .split(/[\r\n,]+/)
          .map((item) => item.trim())
          .filter((item, index, list) => item && list.indexOf(item) === index);
      }

      function syncReplicateModelOptions(models, selectedModel) {
        const normalizedModels = Array.isArray(models) && models.length ? models : ['${DEFAULT_REPLICATE_MODEL}'];
        const currentValue = selectedModel || elements.replicateModelInput.value || normalizedModels[0];
        elements.replicateModelInput.innerHTML = '';
        normalizedModels.forEach((model) => {
          const option = document.createElement('option');
          option.value = model;
          option.textContent = model;
          if (model === currentValue) {
            option.selected = true;
          }
          elements.replicateModelInput.appendChild(option);
        });

        if (!normalizedModels.includes(elements.replicateModelInput.value)) {
          elements.replicateModelInput.value = normalizedModels[0];
        }
      }

      function formatActiveFlow(activeFlow) {
        if (!activeFlow) {
          return 'No active flow.';
        }

        const sessionState = activeFlow.sessionState || {};
        return [
          'Session token: ' + activeFlow.sessionToken,
          'Bridge URL: ' + activeFlow.bridgeUrl,
          'Plugin manifest URL: ' + activeFlow.pluginManifestUrl,
          'Replicate model: ' + activeFlow.replicateModel,
          'Mockup: ' + (activeFlow.mockupPath || 'not generated'),
          'Mockup status: ' + (activeFlow.mockupStatus || (activeFlow.mockupPath ? 'available' : 'n/a')),
          '',
          'Bridge session state:',
          'Pending design queued: ' + (sessionState.hasPendingDesign ? 'yes' : 'no'),
          'Latest board export available: ' + (sessionState.hasExport ? 'yes' : 'no'),
          'Last design queued: ' + (sessionState.lastDesignQueuedAt || 'n/a'),
          'Last design consumed by plugin: ' + (sessionState.lastDesignConsumedAt || 'n/a'),
          'Last board export received: ' + (sessionState.lastExportReceivedAt || 'n/a'),
          '',
          'Plugin steps:',
          '1. Open UI First Bridge in Penpot.',
          '2. Save the session token.',
          '3. Sync design from bridge.',
          '4. Export the selected board.',
          '5. Convert the selected frame to code in VS Code.',
        ].join('\\n');
      }

      elements.saveSettingsBtn.addEventListener('click', () => {
        post('saveSettings', {
          penpotBaseUrl: elements.penpotBaseUrlInput.value,
          penpotBridgePort: Number(elements.bridgePortInput.value || 43138),
          outputFramework: elements.outputFrameworkInput.value,
          replicateModels: parseReplicateModels(elements.replicateModelsInput.value),
          replicateApiToken: elements.replicateApiTokenInput.value,
        });
      });
      elements.reloadSettingsBtn.addEventListener('click', () => post('loadSettings'));
      elements.startFlowBtn.addEventListener('click', () => {
        post('startFlow', {
          prompt: elements.promptInput.value,
          imagePrompt: elements.imagePromptInput.value,
          replicateModel: elements.replicateModelInput.value,
        });
      });
      elements.syncBtn.addEventListener('click', () => post('syncDesign'));
      elements.convertBtn.addEventListener('click', () => post('convertToCode'));
      elements.openPenpotEditorBtn.addEventListener('click', () => post('openPenpotEditor'));
      elements.openPenpotEditorSecondaryBtn.addEventListener('click', () => post('openPenpotEditor'));
      elements.openExtensionSettingsBtn.addEventListener('click', () => appendStatus('info', 'Opening UI First extension settings...'));
      elements.openExtensionSettingsSecondaryBtn.addEventListener('click', () => appendStatus('info', 'Opening UI First extension settings...'));

      window.addEventListener('message', (event) => {
        const message = event.data;
        if (!message || typeof message.type !== 'string') {
          return;
        }

        if (message.type === 'busy') {
          setBusy(Boolean(message.payload && message.payload.busy), message.payload && message.payload.message);
          return;
        }

        if (message.type === 'settings') {
          const payload = message.payload || {};
          const replicateModels = Array.isArray(payload.replicateModels) ? payload.replicateModels : [];
          elements.penpotBaseUrlInput.value = payload.penpotBaseUrl || '';
          elements.bridgePortInput.value = String(payload.penpotBridgePort || 43138);
          elements.outputFrameworkInput.value = payload.outputFramework || 'nextjs';
          elements.replicateModelsInput.value = replicateModels.join('\n');
          syncReplicateModelOptions(replicateModels, elements.replicateModelInput.value);
          elements.replicateApiTokenInput.value = '';
          elements.replicateStatus.textContent = payload.replicateConfigured
            ? 'Replicate key: configured'
            : 'Replicate key: missing';
          elements.bridgeStatus.textContent = payload.bridgeRunning
            ? 'Bridge: running'
            : 'Bridge: stopped';
          elements.modelCountStatus.textContent = 'Models: ' + String(replicateModels.length || 1);
          elements.activeFlowBox.textContent = formatActiveFlow(payload.activeFlow);
          if (payload.activeFlow && payload.activeFlow.sessionToken) {
            if (payload.activeFlow.sessionToken !== lastActiveSessionToken) {
              appendStatus('info', 'Active session: ' + payload.activeFlow.sessionToken);
              lastActiveSessionToken = payload.activeFlow.sessionToken;
            }

            const sessionState = payload.activeFlow.sessionState || {};
            const signature = JSON.stringify({
              hasPendingDesign: Boolean(sessionState.hasPendingDesign),
              hasExport: Boolean(sessionState.hasExport),
              lastDesignConsumedAt: sessionState.lastDesignConsumedAt || '',
              lastExportReceivedAt: sessionState.lastExportReceivedAt || '',
            });
            if (signature !== lastSessionStateSignature) {
              if (sessionState.lastDesignConsumedAt) {
                appendStatus('info', 'Penpot plugin consumed the queued design.');
              }
              if (sessionState.lastExportReceivedAt) {
                appendStatus('info', 'Bridge received a selected board export from Penpot.');
              }
              lastSessionStateSignature = signature;
            }
          } else {
            lastActiveSessionToken = '';
            lastSessionStateSignature = '';
          }
          return;
        }

        if (message.type === 'result') {
          appendStatus('info', message.payload.message);
          if (message.payload.data) {
            appendStatus('info', JSON.stringify(message.payload.data, null, 2));
          }
          return;
        }

        if (message.type === 'status') {
          appendStatus(message.payload.level || 'info', message.payload.message);
          return;
        }

        if (message.type === 'error') {
          appendStatus('error', message.payload.error);
        }
      });

      post('ready');
      setInterval(() => post('loadSettings'), 4000);
    </script>
  </body>
</html>`;
  }
}
