import assert from 'node:assert/strict';
import test from 'node:test';
import { parseControlCenterInboundMessage } from '../src/webview/controlCenterMessages';

test('parseControlCenterInboundMessage parses startFlow payload', () => {
  const parsed = parseControlCenterInboundMessage({
    type: 'startFlow',
    payload: {
      prompt: 'dashboard app',
      imagePrompt: 'blue gradient',
      replicateModel: 'black-forest-labs/flux-schnell',
    },
  });

  assert.equal(parsed.ok, true);
  if (!parsed.ok) {
    return;
  }

  assert.equal(parsed.message.type, 'startFlow');
  if (parsed.message.type !== 'startFlow') {
    return;
  }

  assert.equal(parsed.message.payload.prompt, 'dashboard app');
  assert.equal(parsed.message.payload.imagePrompt, 'blue gradient');
  assert.equal(parsed.message.payload.replicateModel, 'black-forest-labs/flux-schnell');
});

test('parseControlCenterInboundMessage parses loadSettings payload-less message', () => {
  const parsed = parseControlCenterInboundMessage({
    type: 'loadSettings',
  });

  assert.equal(parsed.ok, true);
  if (!parsed.ok) {
    return;
  }

  assert.equal(parsed.message.type, 'loadSettings');
});

test('parseControlCenterInboundMessage parses ready message', () => {
  const parsed = parseControlCenterInboundMessage({
    type: 'ready',
  });

  assert.equal(parsed.ok, true);
  if (!parsed.ok) {
    return;
  }

  assert.equal(parsed.message.type, 'ready');
});

test('parseControlCenterInboundMessage parses saveSettings payload', () => {
  const parsed = parseControlCenterInboundMessage({
    type: 'saveSettings',
    payload: {
      penpotBaseUrl: 'http://localhost:9001/',
      penpotBridgePort: '43138',
      outputFramework: 'nextjs',
      replicateModels: ['black-forest-labs/flux-schnell', 'recraft-ai/recraft-v3'],
      replicateApiToken: 'r8_test_token',
    },
  });

  assert.equal(parsed.ok, true);
  if (!parsed.ok) {
    return;
  }

  assert.equal(parsed.message.type, 'saveSettings');
  if (parsed.message.type !== 'saveSettings') {
    return;
  }

  assert.equal(parsed.message.payload.penpotBaseUrl, 'http://localhost:9001/');
  assert.equal(parsed.message.payload.penpotBridgePort, 43138);
  assert.equal(parsed.message.payload.outputFramework, 'nextjs');
  assert.deepEqual(parsed.message.payload.replicateModels, [
    'black-forest-labs/flux-schnell',
    'recraft-ai/recraft-v3',
  ]);
  assert.equal(parsed.message.payload.replicateApiToken, 'r8_test_token');
});

test('parseControlCenterInboundMessage rejects empty startFlow prompt', () => {
  const parsed = parseControlCenterInboundMessage({
    type: 'startFlow',
    payload: {
      prompt: '   ',
    },
  });

  assert.equal(parsed.ok, false);
});

test('parseControlCenterInboundMessage parses action-only envelopes', () => {
  const parsed = parseControlCenterInboundMessage({
    type: 'convertToCode',
  });

  assert.equal(parsed.ok, true);
  if (!parsed.ok) {
    return;
  }

  assert.equal(parsed.message.type, 'convertToCode');
});

test('parseControlCenterInboundMessage parses openExtensionSettings message', () => {
  const parsed = parseControlCenterInboundMessage({
    type: 'openExtensionSettings',
  });

  assert.equal(parsed.ok, true);
  if (!parsed.ok) {
    return;
  }

  assert.equal(parsed.message.type, 'openExtensionSettings');
});

test('parseControlCenterInboundMessage rejects unsupported message types', () => {
  const parsed = parseControlCenterInboundMessage({
    type: 'runMcp',
  });

  assert.equal(parsed.ok, false);
});
