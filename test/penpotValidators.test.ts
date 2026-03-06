import assert from 'node:assert/strict';
import test from 'node:test';
import { validatePenpotDslDocument, validatePenpotExportFrame } from '../src/penpot/validators';

test('validatePenpotDslDocument accepts a minimal valid document', () => {
  const result = validatePenpotDslDocument({
    version: '1.0',
    name: 'Dashboard',
    frames: [
      {
        id: 'frame-1',
        type: 'frame',
        name: 'Main',
        x: 0,
        y: 0,
        width: 1440,
        height: 900,
      },
    ],
  });

  assert.equal(result.ok, true);
});

test('validatePenpotDslDocument rejects empty frames arrays', () => {
  const result = validatePenpotDslDocument({
    version: '1.0',
    name: 'Dashboard',
    frames: [],
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.error, /frames must be a non-empty array/i);
  }
});

test('validatePenpotExportFrame rejects malformed nested nodes', () => {
  const result = validatePenpotExportFrame({
    frameId: 'frame-1',
    frameName: 'Main',
    width: 1440,
    height: 900,
    nodes: [
      {
        id: 'node-1',
        type: 'group',
        name: 'Wrapper',
        x: 0,
        y: 0,
        width: 200,
        height: 100,
        children: [
          {
            id: '',
            type: 'text',
            name: 'Broken',
            x: 1,
            y: 1,
            width: 10,
            height: 10,
          },
        ],
      },
    ],
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.error, /children\[0\]\.id must be a non-empty string/i);
  }
});
