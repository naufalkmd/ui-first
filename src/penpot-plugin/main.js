(function () {
  const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:43138';
  const MANAGED_FLAG = 'ui-first.managed';
  const SESSION_KEY = 'ui-first.sessionToken';
  const FRAME_KEY = 'ui-first.frameId';
  const NODE_KEY = 'ui-first.nodeId';
  const LOG_LIMIT = 40;

  function safeUrl(raw, fallback) {
    try {
      return new URL(raw);
    } catch {
      return new URL(fallback);
    }
  }

  function currentScriptUrl() {
    if (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) {
      return document.currentScript.src;
    }
    if (typeof location !== 'undefined' && location.href) {
      return location.href;
    }
    return `${DEFAULT_BRIDGE_URL}/plugin/main.js`;
  }

  function normalizeBridgeUrl(value) {
    const trimmed = String(value || '').trim().replace(/\/+$/, '');
    return trimmed || DEFAULT_BRIDGE_URL;
  }

  function isBoard(shape) {
    return Boolean(shape && penpot.utils && penpot.utils.types && typeof penpot.utils.types.isBoard === 'function' && penpot.utils.types.isBoard(shape));
  }

  function isGroup(shape) {
    return Boolean(shape && penpot.utils && penpot.utils.types && typeof penpot.utils.types.isGroup === 'function' && penpot.utils.types.isGroup(shape));
  }

  function isText(shape) {
    return Boolean(shape && penpot.utils && penpot.utils.types && typeof penpot.utils.types.isText === 'function' && penpot.utils.types.isText(shape));
  }

  function pluginData(shape, key) {
    return typeof shape?.getPluginData === 'function' ? shape.getPluginData(key) : '';
  }

  function setPluginData(shape, key, value) {
    if (typeof shape?.setPluginData === 'function') {
      shape.setPluginData(key, value);
    }
  }

  const runtimeUrl = safeUrl(currentScriptUrl(), `${DEFAULT_BRIDGE_URL}/plugin/main.js`);

  const state = {
    bridgeUrl: normalizeBridgeUrl(runtimeUrl.searchParams.get('bridgeUrl') || runtimeUrl.origin || DEFAULT_BRIDGE_URL),
    sessionToken: (runtimeUrl.searchParams.get('sessionToken') || '').trim(),
    busy: false,
    statusLevel: 'info',
    statusMessage: 'Plugin initialized.',
    logs: [],
  };

  function setBusy(busy) {
    state.busy = Boolean(busy);
    postState();
  }

  function log(level, message) {
    const line = `[${new Date().toLocaleTimeString()}] ${String(level || 'info').toUpperCase()}: ${message}`;
    state.logs.unshift(line);
    state.logs = state.logs.slice(0, LOG_LIMIT);
    state.statusLevel = level;
    state.statusMessage = message;
    postState();
  }

  function selectionSummary() {
    const selected = Array.isArray(penpot.selection) ? penpot.selection : [];
    if (selected.length === 0) {
      return 'No layer selected. Select a Penpot board before exporting.';
    }

    const names = selected
      .slice(0, 3)
      .map((shape) => (shape && typeof shape.name === 'string' && shape.name.trim() ? shape.name.trim() : shape.id))
      .join(', ');
    const suffix = selected.length > 3 ? ` +${selected.length - 3} more` : '';

    if (selected.length === 1 && isBoard(selected[0])) {
      return `Selected board: ${names}`;
    }

    return `${selected.length} selected layer(s): ${names}${suffix}. Export requires exactly one board selection.`;
  }

  function postState() {
    penpot.ui.sendMessage({
      type: 'state',
      payload: {
        bridgeUrl: state.bridgeUrl,
        sessionToken: state.sessionToken,
        busy: state.busy,
        statusLevel: state.statusLevel,
        statusMessage: state.statusMessage,
        logs: state.logs.slice(),
        selectionSummary: selectionSummary(),
      },
    });
  }

  function applyIncomingConfig(payload) {
    state.bridgeUrl = normalizeBridgeUrl(payload && payload.bridgeUrl ? payload.bridgeUrl : state.bridgeUrl);
    state.sessionToken = String(payload && payload.sessionToken ? payload.sessionToken : state.sessionToken).trim();
  }

  async function requestJson(url, init) {
    let response;
    try {
      response = await fetch(url, init);
    } catch (error) {
      const bridgeOrigin = safeUrl(url, `${state.bridgeUrl}/`).origin;
      throw new Error(
        `Unable to reach UI First bridge at ${bridgeOrigin}. Ensure the VS Code extension is running and the bridge URL is correct.`,
      );
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data || data.ok === false) {
      const error = data && typeof data.error === 'string' ? data.error : `Bridge request failed (${response.status}).`;
      throw new Error(error);
    }
    return data.data;
  }

  async function configureSession(payload) {
    applyIncomingConfig(payload);
    if (!state.sessionToken) {
      log('warn', 'Session saved without a token. Start a UI First flow in VS Code before syncing.');
      return;
    }

    try {
      const health = await requestJson(`${state.bridgeUrl}/health`);
      const sessionState = await requestJson(
        `${state.bridgeUrl}/session/state?${new URLSearchParams({ sessionToken: state.sessionToken }).toString()}`,
      );
      log(
        'info',
        `Bridge connected on port ${health.port}. Session ${state.sessionToken} saved. Pending design: ${
          sessionState.hasPendingDesign ? 'yes' : 'no'
        }, export available: ${sessionState.hasExport ? 'yes' : 'no'}.`,
      );
    } catch (error) {
      log('warn', error instanceof Error ? error.message : String(error));
    }
  }

  function clampOpacity(value) {
    if (typeof value !== 'number' || Number.isNaN(value)) {
      return undefined;
    }
    return Math.max(0, Math.min(1, value));
  }

  function setPosition(shape, x, y) {
    try {
      shape.x = x;
      shape.y = y;
    } catch {
      // Best effort. Position fields are writable in current Penpot plugin docs.
    }
  }

  function setSize(shape, width, height) {
    if (typeof shape.resize === 'function') {
      shape.resize(Math.max(1, width), Math.max(1, height));
    }
  }

  function applyStyle(shape, node) {
    const style = node && node.style && typeof node.style === 'object' ? node.style : {};
    const opacity = clampOpacity(style.opacity);
    if (opacity !== undefined) {
      shape.opacity = opacity;
    }

    if (typeof style.radius === 'number') {
      shape.borderRadius = style.radius;
    }

    if (style.fill) {
      shape.fills = [
        {
          fillColor: style.fill,
          fillOpacity: 1,
        },
      ];
    }

    if (style.stroke) {
      shape.strokes = [
        {
          strokeColor: style.stroke,
          strokeStyle: 'solid',
          strokeWidth: typeof style.strokeWidth === 'number' ? style.strokeWidth : 1,
          strokeAlignment: 'center',
          strokeOpacity: 1,
        },
      ];
    }
  }

  function textContent(shape) {
    if (typeof shape.characters === 'string') {
      return shape.characters;
    }

    if (Array.isArray(shape.ranges) && shape.ranges.length > 0 && typeof shape.ranges[0].characters === 'string') {
      return shape.ranges[0].characters;
    }

    return undefined;
  }

  function shapeChildren(shape) {
    return Array.isArray(shape && shape.children) ? shape.children : [];
  }

  function walkShapes(shape, visitor) {
    if (!shape) {
      return;
    }

    visitor(shape);
    for (const child of shapeChildren(shape)) {
      walkShapes(child, visitor);
    }
  }

  function removeManagedBoards(sessionToken, frameIds) {
    if (!penpot.root) {
      return;
    }

    const targets = [];
    walkShapes(penpot.root, (shape) => {
      const isManaged = pluginData(shape, MANAGED_FLAG) === '1';
      if (!isManaged) {
        return;
      }

      const sameSession = !sessionToken || pluginData(shape, SESSION_KEY) === sessionToken;
      const sameFrame = frameIds.size === 0 || frameIds.has(pluginData(shape, FRAME_KEY));
      if (sameSession || sameFrame) {
        targets.push(shape);
      }
    });

    for (const shape of targets) {
      try {
        shape.remove();
      } catch {
        // Ignore cleanup failures and continue.
      }
    }
  }

  async function createImageFill(node, rectangle) {
    if (!node.imageRef || !/^https?:\/\//i.test(node.imageRef)) {
      return false;
    }

    try {
      const imageData = await penpot.uploadMediaUrl(node.name || 'image', node.imageRef);
      rectangle.fills = [{ fillImage: imageData, fillOpacity: 1 }];
      return true;
    } catch {
      return false;
    }
  }

  async function appendNodes(parent, nodes, offsetX, offsetY) {
    for (const node of Array.isArray(nodes) ? nodes : []) {
      if (!node || typeof node !== 'object') {
        continue;
      }

      if (node.type === 'group' || node.type === 'frame') {
        await appendNodes(parent, node.children || [], offsetX + (node.x || 0), offsetY + (node.y || 0));
        continue;
      }

      let shape;
      if (node.type === 'text') {
        shape = penpot.createText(typeof node.text === 'string' && node.text ? node.text : node.name || 'Text');
        if (!shape) {
          log('warn', `Penpot could not create text node "${node.name || node.id || 'text'}".`);
          continue;
        }
        shape.growType = 'auto-height';
        if (node.style && typeof node.style.fontFamily === 'string') {
          shape.fontFamily = node.style.fontFamily;
        }
        if (node.style && node.style.fontSize !== undefined) {
          shape.fontSize = String(node.style.fontSize);
        }
        if (node.style && node.style.fontWeight !== undefined) {
          shape.fontWeight = String(node.style.fontWeight);
        }
        if (node.style && typeof node.style.color === 'string') {
          shape.fills = [{ fillColor: node.style.color, fillOpacity: 1 }];
        }
      } else {
        shape = penpot.createRectangle();
        if (!shape) {
          log('warn', `Penpot could not create rectangle node "${node.name || node.id || 'shape'}".`);
          continue;
        }
        if (node.type === 'image') {
          const imageApplied = await createImageFill(node, shape);
          if (!imageApplied) {
            shape.fills = [{ fillColor: '#94a3b8', fillOpacity: 1 }];
          }
        }
      }

      shape.name = node.name || node.type || 'Layer';
      setPosition(shape, (node.x || 0) + offsetX, (node.y || 0) + offsetY);
      setSize(shape, Number(node.width) || 1, Number(node.height) || 1);
      applyStyle(shape, node);
      setPluginData(shape, NODE_KEY, node.id || '');
      parent.appendChild(shape);
    }
  }

  async function applyDesignDocument(dsl) {
    if (!dsl || !Array.isArray(dsl.frames) || dsl.frames.length === 0) {
      throw new Error('Penpot DSL payload is missing frames.');
    }

    removeManagedBoards(state.sessionToken, new Set(dsl.frames.map((frame) => String(frame.id || ''))));

    let boardCount = 0;
    for (const frame of dsl.frames) {
      const board = penpot.createBoard();
      if (!board) {
        throw new Error(`Penpot could not create board "${frame.name || frame.id || 'board'}".`);
      }
      board.name = frame.name || 'UI First Frame';
      setPosition(board, Number(frame.x) || 0, Number(frame.y) || 0);
      setSize(board, Number(frame.width) || 1, Number(frame.height) || 1);
      board.clipContent = true;
      applyStyle(board, frame);
      setPluginData(board, MANAGED_FLAG, '1');
      setPluginData(board, SESSION_KEY, state.sessionToken);
      setPluginData(board, FRAME_KEY, frame.id || '');
      await appendNodes(board, frame.children || [], 0, 0);
      boardCount += 1;
    }

    log('info', `Applied ${boardCount} board(s) from queued UI First DSL.`);
  }

  function exportNodeType(shape) {
    if (isBoard(shape)) {
      return 'frame';
    }
    if (isGroup(shape)) {
      return 'group';
    }
    if (isText(shape)) {
      return 'text';
    }
    if (shape.type === 'image') {
      return 'image';
    }
    return 'rect';
  }

  function serializeShape(shape) {
    const node = {
      id: shape.id,
      type: exportNodeType(shape),
      name: typeof shape.name === 'string' && shape.name.trim() ? shape.name.trim() : exportNodeType(shape),
      x: Number(shape.x) || 0,
      y: Number(shape.y) || 0,
      width: Number(shape.width) || 0,
      height: Number(shape.height) || 0,
    };

    if (isText(shape)) {
      const text = textContent(shape);
      if (text) {
        node.text = text;
      }
    }

    const className = pluginData(shape, 'ui-first.className');
    if (className) {
      node.className = className;
    }

    const children = shapeChildren(shape);
    if (children.length > 0) {
      node.children = children.map(serializeShape);
    }

    return node;
  }

  function selectedBoard() {
    const selected = Array.isArray(penpot.selection) ? penpot.selection : [];
    if (selected.length !== 1 || !isBoard(selected[0])) {
      throw new Error('Select exactly one Penpot board before exporting.');
    }
    return selected[0];
  }

  function buildExportMetadata(board) {
    const metadata = {
      exportedAt: new Date().toISOString(),
    };

    try {
      if (typeof penpot.generateMarkup === 'function') {
        metadata.markup = penpot.generateMarkup([board], { type: 'html' });
      }
    } catch {
      log('warn', 'Penpot HTML markup generation failed. Exporting node tree without markup metadata.');
    }

    try {
      if (typeof penpot.generateStyle === 'function') {
        metadata.styles = penpot.generateStyle([board], { type: 'css', includeChildren: true });
      }
    } catch {
      log('warn', 'Penpot CSS generation failed. Exporting node tree without style metadata.');
    }

    return metadata;
  }

  async function syncDesign() {
    if (!state.sessionToken) {
      throw new Error('Missing session token. Paste the current UI First session token first.');
    }

    const payload = await requestJson(
      `${state.bridgeUrl}/design/next?${new URLSearchParams({ sessionToken: state.sessionToken }).toString()}`,
    );

    if (!payload.hasDesign || !payload.dsl) {
      log('warn', 'No queued design is waiting on the bridge for this session.');
      return;
    }

    await applyDesignDocument(payload.dsl);
  }

  async function exportSelection() {
    if (!state.sessionToken) {
      throw new Error('Missing session token. Paste the current UI First session token first.');
    }

    const board = selectedBoard();
    const frame = {
      frameId: board.id,
      frameName: typeof board.name === 'string' && board.name.trim() ? board.name.trim() : 'Selected Board',
      width: Number(board.width) || 0,
      height: Number(board.height) || 0,
      nodes: shapeChildren(board).map(serializeShape),
      metadata: buildExportMetadata(board),
    };

    await requestJson(`${state.bridgeUrl}/export/frame`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sessionToken: state.sessionToken,
        frame,
      }),
    });

    log('info', `Exported selected board "${frame.frameName}" back to UI First.`);
  }

  async function runAction(action) {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      log('error', error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  penpot.ui.open('UI First Bridge', new URL('ui.html', runtimeUrl).toString(), {
    width: 420,
    height: 620,
  });

  penpot.ui.onMessage((message) => {
    if (!message || typeof message.type !== 'string') {
      return;
    }

    switch (message.type) {
      case 'ui-ready':
        postState();
        break;
      case 'configure':
        void runAction(async () => {
          await configureSession(message.payload || {});
        });
        break;
      case 'sync-design':
        void runAction(async () => {
          applyIncomingConfig(message.payload || {});
          await syncDesign();
        });
        break;
      case 'export-selection':
        void runAction(async () => {
          applyIncomingConfig(message.payload || {});
          await exportSelection();
        });
        break;
      default:
        log('warn', `Unsupported plugin UI action: ${message.type}`);
        break;
    }
  });

  penpot.on('selectionchange', () => {
    postState();
  });

  log('info', 'UI First bridge ready. Save the active session, then sync or export.');
})();
