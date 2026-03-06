import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { PenpotBridgeServer } from '../src/penpot/bridgeServer';
import type { PenpotDslDocument, PenpotExportFrame } from '../src/types';

async function getFreePort(): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Unable to determine free port.'));
        return;
      }

      const { port } = address;
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(port);
      });
    });
  });
}

function createLogger() {
  return {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
}

function sampleDsl(): PenpotDslDocument {
  return {
    version: '1.0',
    name: 'Sample',
    frames: [
      {
        id: 'frame-1',
        type: 'frame',
        name: 'Dashboard',
        x: 0,
        y: 0,
        width: 1440,
        height: 900,
        children: [
          {
            id: 'text-1',
            type: 'text',
            name: 'Headline',
            x: 40,
            y: 40,
            width: 240,
            height: 48,
            text: 'Revenue overview',
          },
        ],
      },
    ],
  };
}

function sampleFrame(): PenpotExportFrame {
  return {
    frameId: 'frame-1',
    frameName: 'Dashboard',
    width: 1440,
    height: 900,
    nodes: [
      {
        id: 'node-1',
        type: 'text',
        name: 'Headline',
        x: 40,
        y: 40,
        width: 240,
        height: 48,
        text: 'Revenue overview',
      },
    ],
  };
}

test('bridge server serves plugin manifest and assets', async () => {
  const port = await getFreePort();
  const bridge = new PenpotBridgeServer({
    pluginRootDir: path.join(process.cwd(), 'src', 'penpot-plugin'),
    logger: createLogger(),
  });

  await bridge.start(port);

  try {
    const session = bridge.startSession();
    const manifestResponse = await fetch(session.pluginManifestUrl);
    assert.equal(manifestResponse.status, 200);
    const manifest = await manifestResponse.json();
    assert.match(String(manifest.code), /main\.js\?sessionToken=/);
    assert.match(String(manifest.code), /bridgeUrl=/);

    const uiResponse = await fetch(`${bridge.baseUrl}/plugin/ui.html`);
    assert.equal(uiResponse.status, 200);
    assert.match(await uiResponse.text(), /UI First Penpot Bridge/);

    const healthResponse = await fetch(`${bridge.baseUrl}/health`);
    assert.equal(healthResponse.status, 200);
    const health = await healthResponse.json();
    assert.equal(health.data.port, port);
  } finally {
    await bridge.stop();
  }
});

test('bridge server queues DSL and accepts selected frame export', async () => {
  const port = await getFreePort();
  const bridge = new PenpotBridgeServer({
    pluginRootDir: path.join(process.cwd(), 'src', 'penpot-plugin'),
    logger: createLogger(),
  });

  await bridge.start(port);

  try {
    const session = bridge.startSession();

    const applyResponse = await fetch(`${bridge.baseUrl}/design/apply`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sessionToken: session.sessionToken,
        dsl: sampleDsl(),
      }),
    });
    assert.equal(applyResponse.status, 200);

    const nextResponse = await fetch(
      `${bridge.baseUrl}/design/next?${new URLSearchParams({ sessionToken: session.sessionToken }).toString()}`,
    );
    assert.equal(nextResponse.status, 200);
    const nextPayload = await nextResponse.json();
    assert.equal(nextPayload.data.hasDesign, true);
    assert.equal(nextPayload.data.dsl.frames[0].name, 'Dashboard');

    const exportPromise = bridge.waitForExport(session.sessionToken, 2_000);
    const exportResponse = await fetch(`${bridge.baseUrl}/export/frame`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sessionToken: session.sessionToken,
        frame: sampleFrame(),
      }),
    });
    assert.equal(exportResponse.status, 200);

    const exported = await exportPromise;
    assert.equal(exported.frameName, 'Dashboard');
    assert.equal(exported.nodes.length, 1);
  } finally {
    await bridge.stop();
  }
});

test('bridge server session state tracks queue, consume, export, and export reset', async () => {
  const port = await getFreePort();
  const bridge = new PenpotBridgeServer({
    pluginRootDir: path.join(process.cwd(), 'src', 'penpot-plugin'),
    logger: createLogger(),
  });

  await bridge.start(port);

  try {
    const session = bridge.startSession();

    const queuedResponse = await fetch(`${bridge.baseUrl}/design/apply`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sessionToken: session.sessionToken,
        dsl: sampleDsl(),
      }),
    });
    assert.equal(queuedResponse.status, 200);

    const afterQueueResponse = await fetch(
      `${bridge.baseUrl}/session/state?${new URLSearchParams({ sessionToken: session.sessionToken }).toString()}`,
    );
    assert.equal(afterQueueResponse.status, 200);
    const afterQueue = await afterQueueResponse.json();
    assert.equal(afterQueue.data.hasPendingDesign, true);
    assert.equal(afterQueue.data.hasExport, false);
    assert.match(String(afterQueue.data.lastDesignQueuedAt), /T/);

    const consumeResponse = await fetch(
      `${bridge.baseUrl}/design/next?${new URLSearchParams({ sessionToken: session.sessionToken }).toString()}`,
    );
    assert.equal(consumeResponse.status, 200);

    const afterConsumeResponse = await fetch(
      `${bridge.baseUrl}/session/state?${new URLSearchParams({ sessionToken: session.sessionToken }).toString()}`,
    );
    const afterConsume = await afterConsumeResponse.json();
    assert.equal(afterConsume.data.hasPendingDesign, false);
    assert.match(String(afterConsume.data.lastDesignConsumedAt), /T/);

    const exportResponse = await fetch(`${bridge.baseUrl}/export/frame`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sessionToken: session.sessionToken,
        frame: sampleFrame(),
      }),
    });
    assert.equal(exportResponse.status, 200);

    const afterExportResponse = await fetch(
      `${bridge.baseUrl}/session/state?${new URLSearchParams({ sessionToken: session.sessionToken }).toString()}`,
    );
    const afterExport = await afterExportResponse.json();
    assert.equal(afterExport.data.hasExport, true);
    assert.match(String(afterExport.data.lastExportReceivedAt), /T/);

    const requeueResponse = await fetch(`${bridge.baseUrl}/design/apply`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sessionToken: session.sessionToken,
        dsl: sampleDsl(),
      }),
    });
    assert.equal(requeueResponse.status, 200);

    const afterRequeueResponse = await fetch(
      `${bridge.baseUrl}/session/state?${new URLSearchParams({ sessionToken: session.sessionToken }).toString()}`,
    );
    const afterRequeue = await afterRequeueResponse.json();
    assert.equal(afterRequeue.data.hasPendingDesign, true);
    assert.equal(afterRequeue.data.hasExport, false);
  } finally {
    await bridge.stop();
  }
});

test('bridge server rejects malformed selected frame export payloads', async () => {
  const port = await getFreePort();
  const bridge = new PenpotBridgeServer({
    pluginRootDir: path.join(process.cwd(), 'src', 'penpot-plugin'),
    logger: createLogger(),
  });

  await bridge.start(port);

  try {
    const session = bridge.startSession();
    const response = await fetch(`${bridge.baseUrl}/export/frame`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sessionToken: session.sessionToken,
        frame: {
          frameId: '',
          frameName: 'Broken',
          width: 1200,
          height: 800,
          nodes: [],
        },
      }),
    });

    assert.equal(response.status, 400);
    const payload = await response.json();
    assert.match(payload.error, /frameId must be a non-empty string/i);
  } finally {
    await bridge.stop();
  }
});
