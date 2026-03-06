import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getReplicateRateLimitRetryAfterMs,
  getReplicateRetryDelayMs,
  parseReplicateRetryAfterMs,
  ReplicateRateLimitError,
  withRetry,
} from '../src/services/replicateRetry';

test('parseReplicateRetryAfterMs reads retry_after from replicate 429 payload', () => {
  const delayMs = parseReplicateRetryAfterMs(
    429,
    '{"detail":"Request was throttled.","status":429,"retry_after":9}',
  );

  assert.equal(delayMs, 9_000);
});

test('withRetry honors rate-limit retry delays before retrying', async () => {
  const delays: number[] = [];
  let attempts = 0;

  const result = await withRetry(
    2,
    async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new ReplicateRateLimitError('rate limited', 9_000);
      }

      return 'ok';
    },
    {
      getDelayMs: getReplicateRetryDelayMs,
      sleep: async (delayMs) => {
        delays.push(delayMs);
      },
    },
  );

  assert.equal(result, 'ok');
  assert.equal(attempts, 2);
  assert.deepEqual(delays, [9_000]);
});

test('getReplicateRateLimitRetryAfterMs parses retry hints from error text', () => {
  const delayMs = getReplicateRateLimitRetryAfterMs(
    new Error(
      'Replicate create prediction failed (429): {"detail":"Request was throttled.","status":429,"retry_after":8}',
    ),
  );

  assert.equal(delayMs, 8_000);
});
