import * as vscode from 'vscode';

export async function pathExists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

export async function ensureDirectory(uri: vscode.Uri): Promise<void> {
  await vscode.workspace.fs.createDirectory(uri);
}

export async function readTextFile(uri: vscode.Uri): Promise<string> {
  const bytes = await vscode.workspace.fs.readFile(uri);
  return new TextDecoder().decode(bytes);
}

export async function writeTextFile(uri: vscode.Uri, content: string): Promise<void> {
  await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(content));
}

export async function readDirectoryNames(
  uri: vscode.Uri,
  type: vscode.FileType,
): Promise<string[]> {
  try {
    const entries = await vscode.workspace.fs.readDirectory(uri);
    return entries.filter(([, fileType]) => fileType === type).map(([name]) => name);
  } catch {
    return [];
  }
}

export async function isDirectoryEmpty(uri: vscode.Uri): Promise<boolean> {
  const entries = await readDirectoryNames(uri, vscode.FileType.Directory);
  const files = await readDirectoryNames(uri, vscode.FileType.File);
  return entries.length === 0 && files.length === 0;
}
