import * as vscode from 'vscode';
import type { ActiveFlowSummary } from '../types';
import { VIEWS } from '../constants';

function getNonce(): string {
  let value = '';
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let index = 0; index < 32; index += 1) {
    value += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return value;
}

function normalizeBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('Penpot base URL is empty. Configure uiFirst.penpotBaseUrl first.');
  }
  return trimmed;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function maybeBlockingXFrameOptions(value: string | null): boolean {
  if (!value) {
    return false;
  }
  const normalized = value.toLowerCase();
  return normalized.includes('deny') || normalized.includes('sameorigin');
}

function maybeBlockingFrameAncestors(csp: string | null): boolean {
  if (!csp) {
    return false;
  }
  const match = csp.match(/frame-ancestors\s+([^;]+)/i);
  if (!match) {
    return false;
  }
  const directive = match[1].toLowerCase();
  return directive.includes("'none'") || directive.includes("'self'");
}

export async function assertPenpotEmbeddable(baseUrl: string): Promise<void> {
  const normalizedBaseUrl = normalizeBaseUrl(baseUrl);
  const response = await fetch(normalizedBaseUrl, {
    method: 'GET',
  });

  if (!response.ok) {
    throw new Error(`Penpot URL check failed (${response.status}).`);
  }

  if (maybeBlockingXFrameOptions(response.headers.get('x-frame-options'))) {
    throw new Error(
      'Penpot embedding blocked by X-Frame-Options. Disable SAMEORIGIN/DENY at your local reverse proxy for strict in-panel mode.',
    );
  }

  if (maybeBlockingFrameAncestors(response.headers.get('content-security-policy'))) {
    throw new Error(
      'Penpot embedding blocked by CSP frame-ancestors policy. Relax CSP at your local Penpot reverse proxy.',
    );
  }
}

export async function openPenpotEditorPanel(
  context: vscode.ExtensionContext,
  args: {
    baseUrl: string;
    activeFlow?: ActiveFlowSummary;
  },
): Promise<void> {
  const normalizedBaseUrl = normalizeBaseUrl(args.baseUrl);
  const escapedBaseUrl = escapeHtml(normalizedBaseUrl);
  const escapedActiveFlow = args.activeFlow
    ? {
        sessionToken: escapeHtml(args.activeFlow.sessionToken),
        bridgeUrl: escapeHtml(args.activeFlow.bridgeUrl),
        pluginManifestUrl: escapeHtml(args.activeFlow.pluginManifestUrl),
        replicateModel: escapeHtml(args.activeFlow.replicateModel),
        mockupPath: escapeHtml(args.activeFlow.mockupPath ?? ''),
        mockupStatus: escapeHtml(args.activeFlow.mockupStatus ?? ''),
        hasPendingDesign: args.activeFlow.sessionState?.hasPendingDesign ? 'yes' : 'no',
        hasExport: args.activeFlow.sessionState?.hasExport ? 'yes' : 'no',
        lastDesignConsumedAt: escapeHtml(args.activeFlow.sessionState?.lastDesignConsumedAt ?? 'n/a'),
        lastExportReceivedAt: escapeHtml(args.activeFlow.sessionState?.lastExportReceivedAt ?? 'n/a'),
      }
    : undefined;
  await assertPenpotEmbeddable(normalizedBaseUrl);

  const panel = vscode.window.createWebviewPanel(
    VIEWS.penpotEditorPanel,
    'UI First - Penpot Editor',
    vscode.ViewColumn.Active,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
    },
  );

  const nonce = getNonce();
  panel.webview.html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta
      http-equiv="Content-Security-Policy"
      content="default-src 'none'; frame-src ${escapedBaseUrl}; style-src ${panel.webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';"
    />
    <title>Penpot Editor</title>
    <style>
      html, body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        background: var(--vscode-editor-background);
        color: var(--vscode-foreground);
        font-family: var(--vscode-font-family);
      }
      body {
        display: grid;
        grid-template-rows: auto 1fr;
      }
      .toolbar {
        display: grid;
        gap: 10px;
        padding: 12px;
        border-bottom: 1px solid var(--vscode-panel-border);
        background:
          radial-gradient(circle at top right, color-mix(in srgb, var(--vscode-button-background) 25%, transparent), transparent 38%),
          var(--vscode-sideBar-background);
      }
      .toolbar h2, .toolbar p, .toolbar code, .toolbar ul {
        margin: 0;
      }
      .toolbar h2 {
        font-size: 13px;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--vscode-descriptionForeground);
      }
      .meta {
        display: grid;
        gap: 4px;
        font-size: 12px;
      }
      .meta code {
        font-family: var(--vscode-editor-font-family);
      }
      .steps {
        padding-left: 18px;
        font-size: 12px;
        line-height: 1.5;
      }
      .steps li + li {
        margin-top: 2px;
      }
      .frame {
        width: 100%;
        height: 100%;
        border: 0;
      }
    </style>
  </head>
  <body>
    <section class="toolbar">
      <div>
        <h2>Embedded Penpot</h2>
        <p>Use the UI First Bridge plugin inside Penpot to sync the queued DSL and export the selected board back to VS Code.</p>
      </div>
      ${
        escapedActiveFlow
          ? `
      <div class="meta">
        <div>Session token: <code>${escapedActiveFlow.sessionToken}</code></div>
        <div>Bridge URL: <code>${escapedActiveFlow.bridgeUrl}</code></div>
        <div>Plugin manifest URL: <code>${escapedActiveFlow.pluginManifestUrl}</code></div>
        <div>Replicate model: <code>${escapedActiveFlow.replicateModel}</code></div>
        <div>Mockup file: <code>${escapedActiveFlow.mockupPath || 'not generated'}</code></div>
        <div>Mockup status: <code>${escapedActiveFlow.mockupStatus || (escapedActiveFlow.mockupPath ? 'available' : 'n/a')}</code></div>
        <div>Pending design queued: <code>${escapedActiveFlow.hasPendingDesign}</code></div>
        <div>Board export available: <code>${escapedActiveFlow.hasExport}</code></div>
        <div>Last plugin sync: <code>${escapedActiveFlow.lastDesignConsumedAt}</code></div>
        <div>Last board export: <code>${escapedActiveFlow.lastExportReceivedAt}</code></div>
      </div>
      <ol class="steps">
        <li>Open the UI First Bridge plugin in Penpot and save the session token.</li>
        <li>Click <strong>Sync Design From Bridge</strong> in the plugin to apply the queued DSL.</li>
        <li>Edit the board in Penpot.</li>
        <li>Select one board and click <strong>Export Selected Board</strong> in the plugin.</li>
        <li>Back in VS Code, run <strong>Convert Selected Frame To Code</strong>.</li>
      </ol>
      `
          : `
      <div class="meta">
        <div>No active UI First flow yet. Start a Penpot flow in Penpot Studio to generate a session token and plugin manifest URL.</div>
      </div>
      `
      }
    </section>
    <iframe class="frame" src="${escapedBaseUrl}" title="Embedded Penpot"></iframe>
    <script nonce="${nonce}">
      window.addEventListener('message', () => {});
    </script>
  </body>
</html>`;
}
