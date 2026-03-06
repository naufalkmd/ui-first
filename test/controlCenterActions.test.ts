import assert from 'node:assert/strict';
import test from 'node:test';
import { ControlCenterActions, type ControlCenterHost } from '../src/ui/controlCenterActions';
import type { CodegenResult, StartFlowResult } from '../src/types';
import { DEFAULT_REPLICATE_MODEL } from '../src/constants';

interface FakeUri {
  fsPath: string;
  path: string;
}

function asUri(path: string): FakeUri {
  return {
    fsPath: path,
    path: path.replace(/\\/g, '/'),
  };
}

function createHost(overrides: Partial<ControlCenterHost> = {}): ControlCenterHost {
  return {
    getWorkspaceUri: () => asUri('C:/repo') as unknown as never,
    getPenpotBaseUrl: () => 'http://localhost:9001',
    getPenpotBridgePort: () => 43138,
    getOutputFramework: () => 'nextjs',
    getReplicateModels: () => [DEFAULT_REPLICATE_MODEL],
    saveSettings: async () => undefined,
    hasReplicateToken: async () => false,
    pickOutputFolder: async () => asUri('C:/repo') as unknown as never,
    confirmOverwrite: async () => true,
    configureReplicateKey: async () => true,
    openExtensionSettings: async () => undefined,
    openPenpotEditor: async () => undefined,
    joinPath: (base, ...segments) =>
      asUri(`${(base as unknown as FakeUri).fsPath}/${segments.join('/')}`) as unknown as never,
    pathExists: async () => false,
    ...overrides,
  };
}

function createActions(options: {
  host?: ControlCenterHost;
  startPenpotFlow?: () => Promise<StartFlowResult>;
  convertSelectedFrameToCode?: () => Promise<CodegenResult>;
}) {
  const host = options.host ?? createHost();
  const startPenpotFlow =
    options.startPenpotFlow ??
    (async () => ({
      sessionToken: 'session-123',
      replicateModel: DEFAULT_REPLICATE_MODEL,
      mockupPath: 'C:/repo/.ui-first-flow/session-123/mockup.png',
      engineeredPrompt: 'engineered prompt',
      replicatePrompt: 'replicate prompt',
      bridgeUrl: 'http://127.0.0.1:43138',
      pluginManifestUrl: 'http://127.0.0.1:43138/plugin/manifest.json',
    }));
  const convertSelectedFrameToCode =
    options.convertSelectedFrameToCode ??
    (async () => ({
      outputPath: 'C:/repo/generated-app',
      routes: ['dashboard'],
    }));

  return new ControlCenterActions({
    host,
    flowService: {
      getActiveFlow: () => ({
        sessionToken: 'session-123',
        bridgeUrl: 'http://127.0.0.1:43138',
        pluginManifestUrl: 'http://127.0.0.1:43138/plugin/manifest.json?sessionToken=session-123',
        replicateModel: DEFAULT_REPLICATE_MODEL,
        workspacePath: 'C:/repo',
        mockupPath: 'C:/repo/.ui-first-flow/session-123/mockup.png',
        engineeredPrompt: 'engineered prompt',
        replicatePrompt: 'replicate prompt',
        dsl: {
          version: '1.0',
          name: 'Sample',
          frames: [],
        },
      }),
      startPenpotFlow: async () => startPenpotFlow(),
      syncDesignToPenpot: () => ({
        version: '1.0',
        name: 'Sample',
        frames: [],
      }),
      convertSelectedFrameToCode: async () => convertSelectedFrameToCode(),
    } as never,
    bridgeState: (sessionToken) => ({
      running: true,
      sessionState: sessionToken
        ? {
            sessionToken,
            hasPendingDesign: true,
            hasExport: false,
            lastDesignQueuedAt: '2026-03-06T10:00:00.000Z',
            lastDesignConsumedAt: '2026-03-06T10:01:00.000Z',
          }
        : undefined,
    }),
  });
}

test('loadSettings returns Penpot-first settings snapshot', async () => {
  const actions = createActions({
    host: createHost({
      hasReplicateToken: async () => true,
    }),
  });

  const result = await actions.loadSettings();

  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }

  assert.equal(result.data.penpotBaseUrl, 'http://localhost:9001');
  assert.equal(result.data.penpotBridgePort, 43138);
  assert.equal(result.data.outputFramework, 'nextjs');
  assert.deepEqual(result.data.replicateModels, [DEFAULT_REPLICATE_MODEL]);
  assert.equal(result.data.replicateConfigured, true);
  assert.equal(result.data.bridgeRunning, true);
  assert.equal(result.data.activeFlow?.sessionToken, 'session-123');
  assert.equal(result.data.activeFlow?.bridgeUrl, 'http://127.0.0.1:43138');
  assert.equal(result.data.activeFlow?.replicateModel, DEFAULT_REPLICATE_MODEL);
  assert.match(String(result.data.activeFlow?.pluginManifestUrl), /sessionToken=session-123/);
  assert.equal(result.data.activeFlow?.sessionState?.hasPendingDesign, true);
  assert.equal(result.data.activeFlow?.sessionState?.hasExport, false);
  assert.equal(result.data.activeFlow?.sessionState?.lastDesignConsumedAt, '2026-03-06T10:01:00.000Z');
});

test('startPenpotFlow fails when no workspace is open', async () => {
  const actions = createActions({
    host: createHost({
      getWorkspaceUri: () => undefined,
    }),
  });

  const result = await actions.startPenpotFlow({
    prompt: 'dashboard',
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.error, /Open a workspace folder/i);
  }
});

test('startPenpotFlow fails when penpot base url is missing', async () => {
  const actions = createActions({
    host: createHost({
      getPenpotBaseUrl: () => '',
    }),
  });

  const result = await actions.startPenpotFlow({
    prompt: 'dashboard',
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.error, /penpotBaseUrl/i);
  }
});

test('convertSelectedFrameToCode uses generated-app folder under selected output root', async () => {
  const actions = createActions({
    host: createHost({
      pickOutputFolder: async () => asUri('C:/exports') as unknown as never,
    }),
  });

  const result = await actions.convertSelectedFrameToCode();
  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }

  assert.equal(result.data.outputPath, 'C:/repo/generated-app');
  assert.deepEqual(result.data.routes, ['dashboard']);
});

test('openExtensionSettings delegates to host', async () => {
  let opened = false;
  const actions = createActions({
    host: createHost({
      openExtensionSettings: async () => {
        opened = true;
      },
    }),
  });

  const result = await actions.openExtensionSettings();

  assert.equal(result.ok, true);
  assert.equal(opened, true);
});
