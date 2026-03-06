import type { PenpotDslDocument, PenpotDslNode, PenpotExportFrame, PenpotExportNode } from '../types';

interface ValidationSuccess<T> {
  ok: true;
  data: T;
}

interface ValidationFailure {
  ok: false;
  error: string;
}

export type ValidationResult<T> = ValidationSuccess<T> | ValidationFailure;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function validateNode(node: unknown, path: string): string | undefined {
  if (!isRecord(node)) {
    return `${path} must be an object.`;
  }

  if (typeof node.id !== 'string' || !node.id.trim()) {
    return `${path}.id must be a non-empty string.`;
  }
  if (typeof node.type !== 'string' || !node.type.trim()) {
    return `${path}.type must be a non-empty string.`;
  }
  if (typeof node.name !== 'string' || !node.name.trim()) {
    return `${path}.name must be a non-empty string.`;
  }

  for (const key of ['x', 'y', 'width', 'height'] as const) {
    if (!isFiniteNumber(node[key])) {
      return `${path}.${key} must be a finite number.`;
    }
  }

  if (node.text !== undefined && typeof node.text !== 'string') {
    return `${path}.text must be a string when provided.`;
  }

  if (node.children !== undefined) {
    if (!Array.isArray(node.children)) {
      return `${path}.children must be an array when provided.`;
    }

    for (let index = 0; index < node.children.length; index += 1) {
      const nestedError = validateNode(node.children[index], `${path}.children[${index}]`);
      if (nestedError) {
        return nestedError;
      }
    }
  }

  return undefined;
}

export function validatePenpotDslDocument(value: unknown): ValidationResult<PenpotDslDocument> {
  if (!isRecord(value)) {
    return { ok: false, error: 'DSL payload must be an object.' };
  }

  if (value.version !== '1.0') {
    return { ok: false, error: 'DSL version must be "1.0".' };
  }
  if (typeof value.name !== 'string' || !value.name.trim()) {
    return { ok: false, error: 'DSL name must be a non-empty string.' };
  }
  if (!Array.isArray(value.frames) || value.frames.length === 0) {
    return { ok: false, error: 'DSL frames must be a non-empty array.' };
  }

  for (let index = 0; index < value.frames.length; index += 1) {
    const error = validateNode(value.frames[index], `frames[${index}]`);
    if (error) {
      return { ok: false, error };
    }
  }

  return { ok: true, data: value as unknown as PenpotDslDocument };
}

function validateExportNode(value: unknown, path: string): string | undefined {
  if (!isRecord(value)) {
    return `${path} must be an object.`;
  }
  if (typeof value.id !== 'string' || !value.id.trim()) {
    return `${path}.id must be a non-empty string.`;
  }
  if (typeof value.type !== 'string' || !value.type.trim()) {
    return `${path}.type must be a non-empty string.`;
  }
  if (typeof value.name !== 'string' || !value.name.trim()) {
    return `${path}.name must be a non-empty string.`;
  }
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    if (!isFiniteNumber(value[key])) {
      return `${path}.${key} must be a finite number.`;
    }
  }

  if (value.children !== undefined) {
    if (!Array.isArray(value.children)) {
      return `${path}.children must be an array.`;
    }
    for (let index = 0; index < value.children.length; index += 1) {
      const nestedError = validateExportNode(value.children[index], `${path}.children[${index}]`);
      if (nestedError) {
        return nestedError;
      }
    }
  }

  return undefined;
}

export function validatePenpotExportFrame(value: unknown): ValidationResult<PenpotExportFrame> {
  if (!isRecord(value)) {
    return { ok: false, error: 'Penpot export payload must be an object.' };
  }
  if (typeof value.frameId !== 'string' || !value.frameId.trim()) {
    return { ok: false, error: 'frameId must be a non-empty string.' };
  }
  if (typeof value.frameName !== 'string' || !value.frameName.trim()) {
    return { ok: false, error: 'frameName must be a non-empty string.' };
  }
  if (!isFiniteNumber(value.width) || !isFiniteNumber(value.height)) {
    return { ok: false, error: 'width and height must be finite numbers.' };
  }
  if (!Array.isArray(value.nodes)) {
    return { ok: false, error: 'nodes must be an array.' };
  }

  for (let index = 0; index < value.nodes.length; index += 1) {
    const error = validateExportNode(value.nodes[index], `nodes[${index}]`);
    if (error) {
      return { ok: false, error };
    }
  }

  return { ok: true, data: value as unknown as PenpotExportFrame };
}

export function cloneDslDocument(document: PenpotDslDocument): PenpotDslDocument {
  return JSON.parse(JSON.stringify(document)) as PenpotDslDocument;
}

export function clonePenpotExportFrame(frame: PenpotExportFrame): PenpotExportFrame {
  return JSON.parse(JSON.stringify(frame)) as PenpotExportFrame;
}

export function flattenExportNodes(nodes: PenpotExportNode[]): PenpotExportNode[] {
  const output: PenpotExportNode[] = [];
  const stack = [...nodes];
  while (stack.length > 0) {
    const current = stack.shift();
    if (!current) {
      continue;
    }
    output.push(current);
    if (current.children?.length) {
      stack.unshift(...current.children);
    }
  }
  return output;
}

export function flattenDslNodes(nodes: PenpotDslNode[]): PenpotDslNode[] {
  const output: PenpotDslNode[] = [];
  const stack = [...nodes];
  while (stack.length > 0) {
    const current = stack.shift();
    if (!current) {
      continue;
    }
    output.push(current);
    if (current.children?.length) {
      stack.unshift(...current.children);
    }
  }
  return output;
}
