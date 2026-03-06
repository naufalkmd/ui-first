import type * as vscode from 'vscode';
import { formatUnknownError, redactSecrets } from './redaction';

export class OutputLogger {
  constructor(private readonly output: vscode.OutputChannel) {}

  info(message: string): void {
    this.output.appendLine(`[info] ${message}`);
  }

  warn(message: string): void {
    this.output.appendLine(`[warn] ${message}`);
  }

  error(message: string, error?: unknown, secrets: string[] = []): void {
    const suffix = error ? ` | ${formatUnknownError(error)}` : '';
    const redacted = redactSecrets(`${message}${suffix}`, secrets);
    this.output.appendLine(`[error] ${redacted}`);
  }
}
