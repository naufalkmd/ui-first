interface HeadersLike {
  get(name: string): string | null;
}

export class ReplicateRateLimitError extends Error {
  constructor(
    message: string,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'ReplicateRateLimitError';
  }
}

export function getReplicateRateLimitRetryAfterMs(error: unknown): number | undefined {
  if (error instanceof ReplicateRateLimitError) {
    return error.retryAfterMs;
  }

  if (!(error instanceof Error)) {
    return undefined;
  }

  const match =
    error.message.match(/retry_after["']?\s*:\s*(\d+)/i) ?? error.message.match(/resets in ~?(\d+)s/i);
  if (!match) {
    return undefined;
  }

  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return undefined;
  }

  return Math.max(1_000, Math.ceil(seconds * 1_000));
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterValue(raw: string | null | undefined): number | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return undefined;
  }

  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.max(1_000, Math.ceil(seconds * 1_000));
  }

  const absoluteTimeMs = Date.parse(trimmed);
  if (Number.isFinite(absoluteTimeMs)) {
    const delayMs = absoluteTimeMs - Date.now();
    if (delayMs > 0) {
      return Math.max(1_000, Math.ceil(delayMs));
    }
  }

  return undefined;
}

function parseRetryAfterFromBody(bodyText: string): number | undefined {
  try {
    const parsed = JSON.parse(bodyText) as { retry_after?: unknown };
    if (typeof parsed.retry_after === 'number' && Number.isFinite(parsed.retry_after) && parsed.retry_after > 0) {
      return Math.max(1_000, Math.ceil(parsed.retry_after * 1_000));
    }

    if (typeof parsed.retry_after === 'string') {
      return parseRetryAfterValue(parsed.retry_after);
    }
  } catch {
    // Ignore invalid JSON and fall through.
  }

  return undefined;
}

export function parseReplicateRetryAfterMs(
  status: number,
  bodyText: string,
  headers?: HeadersLike,
): number | undefined {
  if (status !== 429) {
    return undefined;
  }

  return parseRetryAfterValue(headers?.get('retry-after')) ?? parseRetryAfterFromBody(bodyText);
}

export function getReplicateRetryDelayMs(attempt: number, error: unknown): number {
  const retryAfterMs = getReplicateRateLimitRetryAfterMs(error);
  if (retryAfterMs) {
    return retryAfterMs;
  }

  return attempt * 500;
}

export async function withRetry<T>(
  maxAttempts: number,
  task: () => Promise<T>,
  options: {
    getDelayMs?: (attempt: number, error: unknown) => number;
    onRetry?: (attempt: number, error: unknown, delayMs: number) => void;
    sleep?: (delayMs: number) => Promise<void>;
  } = {},
): Promise<T> {
  let currentError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      currentError = error;
      if (attempt < maxAttempts) {
        const delayMs = Math.max(0, Math.ceil(options.getDelayMs?.(attempt, error) ?? attempt * 500));
        options.onRetry?.(attempt, error, delayMs);
        await (options.sleep ?? sleep)(delayMs);
      }
    }
  }

  throw currentError;
}
