import type { DesignFlowInput } from '../types';
import type { StudioSettingsSnapshot } from '../ui/controlCenterActions';

export type ControlCenterInboundMessage =
  | { type: 'ready' }
  | { type: 'loadSettings' }
  | {
      type: 'saveSettings';
      payload: {
        penpotBaseUrl: string;
        penpotBridgePort: number;
        outputFramework: string;
        replicateModels: string[];
        replicateApiToken?: string;
      };
    }
  | {
      type: 'startFlow';
      payload: DesignFlowInput;
    }
  | { type: 'syncDesign' }
  | { type: 'convertToCode' }
  | { type: 'configureReplicateKey' }
  | { type: 'openExtensionSettings' }
  | { type: 'openPenpotEditor' };

export type ControlCenterOutboundMessage =
  | { type: 'settings'; payload: StudioSettingsSnapshot }
  | { type: 'busy'; payload: { busy: boolean; message?: string } }
  | { type: 'result'; payload: { action: string; message: string; data?: unknown } }
  | { type: 'error'; payload: { action: string; error: string } }
  | { type: 'status'; payload: { level: 'info' | 'warn' | 'error'; message: string } };

interface ParseFailure {
  ok: false;
  error: string;
}

interface ParseSuccess {
  ok: true;
  message: ControlCenterInboundMessage;
}

export type ParseInboundResult = ParseFailure | ParseSuccess;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parsePort(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value ?? 43138);
  if (!Number.isFinite(parsed)) {
    return 43138;
  }
  const asInt = Math.round(parsed);
  return Math.max(1024, Math.min(65535, asInt));
}

function parseStringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item, index, list) => item.length > 0 && list.indexOf(item) === index);
}

export function parseControlCenterInboundMessage(raw: unknown): ParseInboundResult {
  if (!isRecord(raw) || typeof raw.type !== 'string') {
    return {
      ok: false,
      error: 'Invalid message envelope.',
    };
  }

  switch (raw.type) {
    case 'ready':
      return {
        ok: true,
        message: { type: 'ready' },
      };
    case 'loadSettings':
      return {
        ok: true,
        message: { type: 'loadSettings' },
      };
    case 'saveSettings': {
      if (!isRecord(raw.payload)) {
        return { ok: false, error: 'Missing payload for saveSettings.' };
      }

      const penpotBaseUrl =
        typeof raw.payload.penpotBaseUrl === 'string' ? raw.payload.penpotBaseUrl.trim() : '';
      const outputFramework =
        typeof raw.payload.outputFramework === 'string' && raw.payload.outputFramework.trim()
          ? raw.payload.outputFramework.trim()
          : 'nextjs';
      const replicateApiToken =
        typeof raw.payload.replicateApiToken === 'string' && raw.payload.replicateApiToken.trim()
          ? raw.payload.replicateApiToken.trim()
          : undefined;
      return {
        ok: true,
        message: {
          type: 'saveSettings',
          payload: {
            penpotBaseUrl,
            penpotBridgePort: parsePort(raw.payload.penpotBridgePort),
            outputFramework,
            replicateModels: parseStringList(raw.payload.replicateModels),
            replicateApiToken,
          },
        },
      };
    }
    case 'startFlow': {
      if (!isRecord(raw.payload)) {
        return { ok: false, error: 'Missing payload for startFlow.' };
      }

      const prompt = typeof raw.payload.prompt === 'string' ? raw.payload.prompt.trim() : '';
      if (!prompt) {
        return { ok: false, error: 'Prompt is required.' };
      }

      const imagePrompt =
        typeof raw.payload.imagePrompt === 'string' && raw.payload.imagePrompt.trim()
          ? raw.payload.imagePrompt.trim()
          : undefined;
      const replicateModel =
        typeof raw.payload.replicateModel === 'string' && raw.payload.replicateModel.trim()
          ? raw.payload.replicateModel.trim()
          : undefined;

      return {
        ok: true,
        message: {
          type: 'startFlow',
          payload: {
            prompt,
            imagePrompt,
            replicateModel,
          },
        },
      };
    }
    case 'syncDesign':
      return { ok: true, message: { type: 'syncDesign' } };
    case 'convertToCode':
      return { ok: true, message: { type: 'convertToCode' } };
    case 'configureReplicateKey':
      return { ok: true, message: { type: 'configureReplicateKey' } };
    case 'openExtensionSettings':
      return { ok: true, message: { type: 'openExtensionSettings' } };
    case 'openPenpotEditor':
      return { ok: true, message: { type: 'openPenpotEditor' } };
    default:
      return {
        ok: false,
        error: `Unsupported message type: ${raw.type}`,
      };
  }
}
