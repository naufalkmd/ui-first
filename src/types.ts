export interface DesignFlowInput {
  prompt: string;
  imagePrompt?: string;
  replicateModel?: string;
}

export interface PromptEngineeringResult {
  engineeredPrompt: string;
  replicatePrompt: string;
  designNotes: string[];
}

export type PenpotDslNodeType = 'frame' | 'group' | 'rect' | 'text' | 'image';

export interface PenpotDslStyle {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  radius?: number;
  opacity?: number;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  color?: string;
}

export interface PenpotDslNode {
  id: string;
  type: PenpotDslNodeType;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  imageRef?: string;
  style?: PenpotDslStyle;
  children?: PenpotDslNode[];
}

export interface PenpotDslDocument {
  version: '1.0';
  name: string;
  frames: PenpotDslNode[];
}

export interface PenpotExportNode {
  id: string;
  type: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  className?: string;
  children?: PenpotExportNode[];
}

export interface PenpotExportFrame {
  frameId: string;
  frameName: string;
  width: number;
  height: number;
  nodes: PenpotExportNode[];
  metadata?: Record<string, unknown>;
}

export interface CodegenResult {
  outputPath: string;
  routes: string[];
}

export interface PenpotBridgeSessionState {
  sessionToken: string;
  hasPendingDesign: boolean;
  hasExport: boolean;
  lastDesignQueuedAt?: string;
  lastDesignConsumedAt?: string;
  lastExportReceivedAt?: string;
}

export interface ActiveFlowSummary {
  sessionToken: string;
  bridgeUrl: string;
  pluginManifestUrl: string;
  replicateModel: string;
  mockupPath?: string;
  mockupStatus?: string;
  sessionState?: PenpotBridgeSessionState;
}

export interface ActiveFlowState extends ActiveFlowSummary {
  workspacePath: string;
  engineeredPrompt: string;
  replicatePrompt: string;
  dsl: PenpotDslDocument;
}

export interface StartFlowResult {
  sessionToken: string;
  replicateModel: string;
  mockupPath?: string;
  mockupStatus?: string;
  engineeredPrompt: string;
  replicatePrompt: string;
  bridgeUrl: string;
  pluginManifestUrl: string;
}
