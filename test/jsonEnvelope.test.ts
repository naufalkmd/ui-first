import assert from 'node:assert/strict';
import test from 'node:test';
import { parseJsonEnvelope } from '../src/copilot/jsonEnvelope';

test('parseJsonEnvelope accepts fenced JSON', () => {
  const result = parseJsonEnvelope(
    '```json\n{"value":"ok"}\n```',
    'stage',
    (value) => ({ ok: true, data: value as { value: string } }),
  );

  assert.deepEqual(result, { value: 'ok' });
});

test('parseJsonEnvelope extracts the first JSON object from extra prose', () => {
  const result = parseJsonEnvelope(
    'Here you go:\n{"value":"ok"}\nThanks.',
    'stage',
    (value) => ({ ok: true, data: value as { value: string } }),
  );

  assert.deepEqual(result, { value: 'ok' });
});

test('parseJsonEnvelope throws when validation fails', () => {
  assert.throws(
    () =>
      parseJsonEnvelope('{"value":1}', 'stage', () => ({
        ok: false,
        error: 'value must be a string',
      })),
    /stage: value must be a string/,
  );
});
