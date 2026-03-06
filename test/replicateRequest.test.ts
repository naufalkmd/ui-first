import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReplicatePredictionRequest, DEFAULT_MODEL_VERSION } from '../src/services/replicateRequest';

test('buildReplicatePredictionRequest uses version instead of model', () => {
  const payload = buildReplicatePredictionRequest({
    model: 'recraft-ai/recraft-v3',
    prompt: 'A dashboard with KPI cards',
    referenceImage: 'https://example.com/reference.png',
  });

  assert.equal(payload.version, 'recraft-ai/recraft-v3');
  assert.deepEqual(payload.input, {
    prompt: 'A dashboard with KPI cards',
    image: 'https://example.com/reference.png',
  });
  assert.equal(Object.prototype.hasOwnProperty.call(payload, 'model'), false);
});

test('buildReplicatePredictionRequest falls back to the default model', () => {
  const payload = buildReplicatePredictionRequest({
    model: '',
    prompt: 'A dashboard with KPI cards',
  });

  assert.equal(payload.version, DEFAULT_MODEL_VERSION);
});
