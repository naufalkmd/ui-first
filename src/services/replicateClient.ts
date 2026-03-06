import * as vscode from 'vscode';
import { SECRET_KEYS } from '../constants';
import {
  getReplicateRetryDelayMs,
  parseReplicateRetryAfterMs,
  ReplicateRateLimitError,
  withRetry,
} from './replicateRetry';
import { buildReplicatePredictionRequest } from './replicateRequest';
import type { OutputLogger } from '../utils/logger';
import { formatUnknownError } from '../utils/redaction';

interface PredictionResponse {
  id: string;
  status: 'starting' | 'processing' | 'succeeded' | 'failed' | 'canceled';
  output?: string | string[];
  error?: string;
}

const REPLICATE_API = 'https://api.replicate.com/v1';
const REQUEST_RETRY_ATTEMPTS = 3;

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

function decodeBase64Image(dataUrl: string): Uint8Array {
  const base64 = dataUrl.substring(dataUrl.indexOf(',') + 1);
  const buffer = Buffer.from(base64, 'base64');
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

export class ReplicateClient {
  constructor(
    private readonly apiToken: string,
    private readonly logger: OutputLogger,
  ) {}

  static async configureApiToken(context: vscode.ExtensionContext): Promise<boolean> {
    const value = await vscode.window.showInputBox({
      title: 'UI First: Replicate API Token',
      prompt: 'Enter your Replicate API token (stored securely in VS Code SecretStorage).',
      password: true,
      ignoreFocusOut: true,
      placeHolder: 'r8_... or your Replicate token',
      validateInput: (input) => {
        if (!input.trim()) {
          return 'Token cannot be empty.';
        }
        return null;
      },
    });

    if (!value) {
      return false;
    }

    await context.secrets.store(SECRET_KEYS.replicateApiToken, value.trim());
    return true;
  }

  static async getConfiguredToken(context: vscode.ExtensionContext): Promise<string | undefined> {
    return context.secrets.get(SECRET_KEYS.replicateApiToken);
  }

  static async fromSecret(
    context: vscode.ExtensionContext,
    logger: OutputLogger,
  ): Promise<ReplicateClient | undefined> {
    const token = await this.getConfiguredToken(context);
    if (!token) {
      return undefined;
    }

    return new ReplicateClient(token, logger);
  }

  async generateImageToFile(options: {
    model: string;
    prompt: string;
    destinationUri: vscode.Uri;
    referenceImage?: string;
  }): Promise<void> {
    const prediction = await withRetry(REQUEST_RETRY_ATTEMPTS, async () => {
      const response = await fetchWithTimeout(
        `${REPLICATE_API}/predictions`,
        {
          method: 'POST',
          headers: {
            Authorization: `Token ${this.apiToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(
            buildReplicatePredictionRequest({
              model: options.model,
              prompt: options.prompt,
              referenceImage: options.referenceImage,
            }),
          ),
        },
        20_000,
      );

      if (!response.ok) {
        const text = await response.text();
        throw this.createResponseError('create prediction', response, text);
      }

      return (await response.json()) as PredictionResponse;
    }, this.getRetryOptions('create prediction'));

    const completed = await this.waitForPrediction(prediction.id);
    const output = Array.isArray(completed.output) ? completed.output[0] : completed.output;

    if (!output) {
      throw new Error('Replicate prediction returned no output image.');
    }

    const bytes = await withRetry(REQUEST_RETRY_ATTEMPTS, async () => {
      if (output.startsWith('data:image/')) {
        return decodeBase64Image(output);
      }

      const download = await fetchWithTimeout(
        output,
        {
          headers: {
            Authorization: `Token ${this.apiToken}`,
          },
        },
        20_000,
      );

      if (!download.ok) {
        const text = await download.text();
        throw this.createResponseError('output download', download, text);
      }

      const arrayBuffer = await download.arrayBuffer();
      return new Uint8Array(arrayBuffer);
    }, this.getRetryOptions('output download'));

    await vscode.workspace.fs.writeFile(options.destinationUri, bytes);
    this.logger.info(`Replicate image written to ${options.destinationUri.fsPath}`);
  }

  private async waitForPrediction(id: string): Promise<PredictionResponse> {
    const maxPolls = 40;

    for (let index = 0; index < maxPolls; index += 1) {
      const prediction = await withRetry(REQUEST_RETRY_ATTEMPTS, async () => {
        const response = await fetchWithTimeout(
          `${REPLICATE_API}/predictions/${id}`,
          {
            headers: {
              Authorization: `Token ${this.apiToken}`,
            },
          },
          20_000,
        );

        if (!response.ok) {
          const text = await response.text();
          throw this.createResponseError('status check', response, text);
        }

        return (await response.json()) as PredictionResponse;
      }, this.getRetryOptions('status check'));

      if (prediction.status === 'succeeded') {
        return prediction;
      }

      if (prediction.status === 'failed' || prediction.status === 'canceled') {
        throw new Error(prediction.error ?? `Replicate prediction ${prediction.status}`);
      }

      await sleep(1_500);
    }

    throw new Error('Replicate prediction timeout after 60 seconds.');
  }

  private createResponseError(context: string, response: Response, bodyText: string): Error {
    const detail = bodyText.trim() ? `: ${bodyText}` : '';
    const message = `Replicate ${context} failed (${response.status})${detail}`;
    const retryAfterMs = parseReplicateRetryAfterMs(response.status, bodyText, response.headers);
    if (retryAfterMs) {
      return new ReplicateRateLimitError(message, retryAfterMs);
    }

    return new Error(message);
  }

  private getRetryOptions(context: string): {
    getDelayMs: (attempt: number, error: unknown) => number;
    onRetry: (attempt: number, error: unknown, delayMs: number) => void;
  } {
    return {
      getDelayMs: getReplicateRetryDelayMs,
      onRetry: (attempt, error, delayMs) => {
        if (error instanceof ReplicateRateLimitError) {
          this.logger.warn(
            `Replicate ${context} rate limited on attempt ${attempt}/${REQUEST_RETRY_ATTEMPTS}; retrying in ${Math.ceil(
              delayMs / 1_000,
            )}s.`,
          );
        }
      },
    };
  }

  logSanitizedError(context: string, error: unknown): void {
    const normalized = formatUnknownError(error).split(this.apiToken).join('***REDACTED***');
    this.logger.error(context, normalized);
  }
}
