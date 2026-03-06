export interface EnvelopeValidationResult<T> {
  ok: true;
  data: T;
}

export interface EnvelopeValidationFailure {
  ok: false;
  error: string;
}

export type EnvelopeValidator<T> = (value: unknown) => EnvelopeValidationResult<T> | EnvelopeValidationFailure;

function findFencedCandidate(raw: string): string | undefined {
  const match = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (!match) {
    return undefined;
  }

  return match[1].trim();
}

function findFirstJsonObject(raw: string): string | undefined {
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaping = false;

  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];

    if (inString) {
      if (escaping) {
        escaping = false;
        continue;
      }

      if (char === '\\') {
        escaping = true;
        continue;
      }

      if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      continue;
    }

    if (char === '{') {
      if (depth === 0) {
        start = index;
      }
      depth += 1;
      continue;
    }

    if (char === '}') {
      if (depth === 0) {
        continue;
      }
      depth -= 1;
      if (depth === 0 && start >= 0) {
        return raw.slice(start, index + 1).trim();
      }
    }
  }

  return undefined;
}

function parseJsonCandidate(raw: string): unknown {
  return JSON.parse(raw) as unknown;
}

export function parseJsonEnvelope<T>(
  raw: string,
  stageName: string,
  validate: EnvelopeValidator<T>,
): T {
  const normalized = raw.trim();
  const candidates = [findFencedCandidate(normalized), normalized, findFirstJsonObject(normalized)].filter(
    (candidate): candidate is string => Boolean(candidate && candidate.trim()),
  );

  let parsed: unknown;
  let parsedOk = false;

  for (const candidate of candidates) {
    try {
      parsed = parseJsonCandidate(candidate);
      parsedOk = true;
      break;
    } catch {
      continue;
    }
  }

  if (!parsedOk) {
    throw new Error(`${stageName}: language model response is not valid JSON.`);
  }

  const validated = validate(parsed);
  if (!validated.ok) {
    throw new Error(`${stageName}: ${validated.error}`);
  }

  return validated.data;
}
