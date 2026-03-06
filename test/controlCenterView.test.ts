import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_REPLICATE_MODEL } from '../src/constants';
import { type StudioSettingsSnapshot } from '../src/ui/controlCenterActions';
import { ControlCenterViewProvider } from '../src/webview/controlCenterView';

function createSettingsSnapshot(): StudioSettingsSnapshot {
  return {
    penpotBaseUrl: 'http://localhost:9002',
    penpotBridgePort: 43138,
    outputFramework: 'nextjs',
    replicateModels: [DEFAULT_REPLICATE_MODEL],
    replicateConfigured: true,
    bridgeRunning: true,
  };
}

test('ControlCenterViewProvider posts status and settings after ready handshake', async () => {
  const outboundMessages: Array<{ type: string; payload?: unknown }> = [];
  let messageHandler: ((message: unknown) => Promise<void>) | undefined;

  const provider = new ControlCenterViewProvider(
    {
      subscriptions: [],
    } as never,
    {
      loadSettings: async () => ({
        ok: true,
        data: createSettingsSnapshot(),
      }),
    } as never,
    {
      error: () => undefined,
    } as never,
  );

  provider.resolveWebviewView({
    visible: true,
    onDidChangeVisibility: () => ({ dispose: () => undefined }),
    webview: {
      cspSource: 'vscode-resource:',
      options: {},
      html: '',
      onDidReceiveMessage: (handler: (message: unknown) => Promise<void>) => {
        messageHandler = handler;
        return { dispose: () => undefined };
      },
      postMessage: async (message: { type: string; payload?: unknown }) => {
        outboundMessages.push(message);
        return true;
      },
    },
  } as never);

  assert.equal(typeof messageHandler, 'function');
  if (!messageHandler) {
    return;
  }

  await messageHandler({ type: 'ready' });

  assert.equal(outboundMessages[0]?.type, 'status');
  assert.equal(outboundMessages[1]?.type, 'settings');
  assert.deepEqual(outboundMessages[1]?.payload, createSettingsSnapshot());
});

test('ControlCenterViewProvider refreshes settings when notified', async () => {
  const outboundMessages: Array<{ type: string; payload?: unknown }> = [];
  let loadCalls = 0;

  const provider = new ControlCenterViewProvider(
    {
      subscriptions: [],
    } as never,
    {
      loadSettings: async () => {
        loadCalls += 1;
        return {
          ok: true,
          data: createSettingsSnapshot(),
        };
      },
    } as never,
    {
      error: () => undefined,
    } as never,
  );

  provider.resolveWebviewView({
    visible: true,
    onDidChangeVisibility: () => ({ dispose: () => undefined }),
    webview: {
      cspSource: 'vscode-resource:',
      options: {},
      html: '',
      onDidReceiveMessage: () => ({ dispose: () => undefined }),
      postMessage: async (message: { type: string; payload?: unknown }) => {
        outboundMessages.push(message);
        return true;
      },
    },
  } as never);

  provider.notifySettingsChanged();
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(loadCalls, 1);
  assert.equal(outboundMessages[0]?.type, 'settings');
});
