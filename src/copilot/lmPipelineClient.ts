import * as vscode from 'vscode';
import type {
  DesignFlowInput,
  PenpotDslDocument,
  PenpotExportFrame,
  PromptEngineeringResult,
} from '../types';
import { parseJsonEnvelope } from './jsonEnvelope';
import { validatePenpotDslDocument } from '../penpot/validators';

interface TailwindConversionResult {
  routeSlug: string;
  pageTitle: string;
  bodyHtml: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function slugify(value: string): string {
  const normalized = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '');
  return normalized || 'design-page';
}

function validatePromptEngineeringResult(value: unknown): { ok: true; data: PromptEngineeringResult } | { ok: false; error: string } {
  if (!isRecord(value)) {
    return { ok: false, error: 'expected object envelope.' };
  }

  if (typeof value.engineeredPrompt !== 'string' || !value.engineeredPrompt.trim()) {
    return { ok: false, error: 'engineeredPrompt must be a non-empty string.' };
  }
  if (typeof value.replicatePrompt !== 'string' || !value.replicatePrompt.trim()) {
    return { ok: false, error: 'replicatePrompt must be a non-empty string.' };
  }
  if (!Array.isArray(value.designNotes) || value.designNotes.some((item) => typeof item !== 'string')) {
    return { ok: false, error: 'designNotes must be a string array.' };
  }

  return {
    ok: true,
    data: {
      engineeredPrompt: value.engineeredPrompt.trim(),
      replicatePrompt: value.replicatePrompt.trim(),
      designNotes: value.designNotes.map((item) => item.trim()).filter((item) => item.length > 0),
    },
  };
}

function validateTailwindConversionResult(value: unknown): { ok: true; data: TailwindConversionResult } | { ok: false; error: string } {
  if (!isRecord(value)) {
    return { ok: false, error: 'expected object envelope.' };
  }
  if (typeof value.pageTitle !== 'string' || !value.pageTitle.trim()) {
    return { ok: false, error: 'pageTitle must be a non-empty string.' };
  }
  if (typeof value.bodyHtml !== 'string' || !value.bodyHtml.trim()) {
    return { ok: false, error: 'bodyHtml must be a non-empty string.' };
  }

  const rawSlug = typeof value.routeSlug === 'string' ? value.routeSlug.trim() : '';
  const routeSlug = rawSlug ? slugify(rawSlug) : slugify(value.pageTitle);

  return {
    ok: true,
    data: {
      routeSlug,
      pageTitle: value.pageTitle.trim(),
      bodyHtml: value.bodyHtml.trim(),
    },
  };
}

async function collectText(response: vscode.LanguageModelChatResponse): Promise<string> {
  let output = '';
  for await (const chunk of response.text) {
    output += chunk;
  }
  return output.trim();
}

export class LmPipelineClient {
  private readonly selector: vscode.LanguageModelChatSelector = {
    vendor: 'copilot',
  };

  private async resolveModel(): Promise<vscode.LanguageModelChat> {
    const models = await vscode.lm.selectChatModels(this.selector);
    if (models.length === 0) {
      throw new Error('Copilot model unavailable. Install/enable Copilot chat models and retry.');
    }

    return models[0];
  }

  async engineerPrompt(input: DesignFlowInput): Promise<PromptEngineeringResult> {
    const model = await this.resolveModel();
    const response = await model.sendRequest(
      [
        vscode.LanguageModelChatMessage.User(
          [
            new vscode.LanguageModelTextPart(
              [
                'You are a senior UI prompt engineer.',
                'Rewrite the user prompt for high-fidelity UI generation and return strict JSON only.',
                'Required JSON keys:',
                '{ "engineeredPrompt": string, "replicatePrompt": string, "designNotes": string[] }',
                'No markdown. No code fences.',
                `User prompt: ${input.prompt}`,
                input.imagePrompt ? `Style hints: ${input.imagePrompt}` : 'Style hints: (none)',
              ].join('\n'),
            ),
          ],
        ),
      ],
      {
        justification:
          'Prompt engineering is required to transform user intent into structured visual generation prompts.',
      },
    );

    const raw = await collectText(response);
    return parseJsonEnvelope(raw, 'Prompt engineering', validatePromptEngineeringResult);
  }

  async convertMockupToPenpotDsl(args: {
    input: DesignFlowInput;
    promptEngineering: PromptEngineeringResult;
    mockupBytes: Uint8Array;
    mockupMime: string;
  }): Promise<PenpotDslDocument> {
    const model = await this.resolveModel();
    const response = await model.sendRequest(
      [
        vscode.LanguageModelChatMessage.User([
          new vscode.LanguageModelTextPart(
            [
              'Convert this UI mockup into a strict Penpot DSL JSON document.',
              'Return JSON only. No markdown.',
              'Required schema:',
              '{',
              '  "version": "1.0",',
              '  "name": string,',
              '  "frames": [{',
              '    "id": string, "type": "frame", "name": string, "x": number, "y": number, "width": number, "height": number,',
              '    "style"?: object,',
              '    "children"?: [nodes]',
              '  }]',
              '}',
              'Allowed node types: frame, group, rect, text, image.',
              `User prompt: ${args.input.prompt}`,
              `Engineered prompt: ${args.promptEngineering.engineeredPrompt}`,
              `Replicate prompt: ${args.promptEngineering.replicatePrompt}`,
              `Design notes: ${args.promptEngineering.designNotes.join(' | ') || '(none)'}`,
            ].join('\n'),
          ),
          vscode.LanguageModelDataPart.image(args.mockupBytes, args.mockupMime),
        ]),
      ],
      {
        justification:
          'The extension needs structured design JSON to populate Penpot via the local plugin bridge.',
      },
    );

    const raw = await collectText(response);
    return parseJsonEnvelope(raw, 'Mockup to Penpot DSL', validatePenpotDslDocument);
  }

  async convertPromptToPenpotDsl(args: {
    input: DesignFlowInput;
    promptEngineering: PromptEngineeringResult;
  }): Promise<PenpotDslDocument> {
    const model = await this.resolveModel();
    const response = await model.sendRequest(
      [
        vscode.LanguageModelChatMessage.User([
          new vscode.LanguageModelTextPart(
            [
              'Generate a strict Penpot DSL JSON document directly from the UI prompt and style notes.',
              'There is no reference mockup image available, so infer a practical high-fidelity layout from text alone.',
              'Return JSON only. No markdown.',
              'Required schema:',
              '{',
              '  "version": "1.0",',
              '  "name": string,',
              '  "frames": [{',
              '    "id": string, "type": "frame", "name": string, "x": number, "y": number, "width": number, "height": number,',
              '    "style"?: object,',
              '    "children"?: [nodes]',
              '  }]',
              '}',
              'Allowed node types: frame, group, rect, text, image.',
              'Prefer a coherent single-board composition unless the prompt clearly requires multiple boards.',
              `User prompt: ${args.input.prompt}`,
              `Engineered prompt: ${args.promptEngineering.engineeredPrompt}`,
              `Replicate prompt: ${args.promptEngineering.replicatePrompt}`,
              `Design notes: ${args.promptEngineering.designNotes.join(' | ') || '(none)'}`,
            ].join('\n'),
          ),
        ]),
      ],
      {
        justification:
          'The extension still needs structured design JSON when Replicate mockup generation is unavailable.',
      },
    );

    const raw = await collectText(response);
    return parseJsonEnvelope(raw, 'Prompt to Penpot DSL', validatePenpotDslDocument);
  }

  async convertPenpotFrameToTailwind(args: {
    frame: PenpotExportFrame;
    outputFramework: string;
  }): Promise<TailwindConversionResult> {
    const model = await this.resolveModel();
    const response = await model.sendRequest(
      [
        vscode.LanguageModelChatMessage.User([
          new vscode.LanguageModelTextPart(
            [
              'Generate production-ready Tailwind HTML from this Penpot frame export.',
              'Return strict JSON only (no markdown) with:',
              '{ "routeSlug": string, "pageTitle": string, "bodyHtml": string }',
              `Output framework: ${args.outputFramework}`,
              'bodyHtml must contain semantic HTML with Tailwind utility classes only (no <html> or <body>).',
              `Penpot frame export JSON:\n${JSON.stringify(args.frame)}`,
            ].join('\n'),
          ),
        ]),
      ],
      {
        justification:
          'The extension requires deterministic machine-readable code generation output from the selected Penpot frame.',
      },
    );

    const raw = await collectText(response);
    return parseJsonEnvelope(raw, 'Penpot frame to Tailwind', validateTailwindConversionResult);
  }
}
