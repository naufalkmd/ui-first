export const COMMANDS = {
  startPenpotFlow: 'uiFirst.startPenpotFlow',
  openPenpotEditor: 'uiFirst.openPenpotEditor',
  syncDesignToPenpot: 'uiFirst.syncDesignToPenpot',
  convertSelectedFrameToCode: 'uiFirst.convertSelectedFrameToCode',
  configureReplicateKey: 'uiFirst.configureReplicateKey',
  focusControlCenter: 'uiFirst.focusControlCenter',
} as const;

export const SETTINGS = {
  penpotBaseUrl: 'uiFirst.penpotBaseUrl',
  penpotBridgePort: 'uiFirst.penpotBridgePort',
  outputFramework: 'uiFirst.outputFramework',
  replicateModels: 'uiFirst.replicateModels',
} as const;

export const SECRET_KEYS = {
  replicateApiToken: 'uiFirst.replicateApiToken',
} as const;

export const OUTPUT_CHANNEL = 'UI First';
export const FLOW_DIR = '.ui-first-flow';
export const DEFAULT_OUTPUT_FOLDER = 'generated-app';
export const TAILWIND_EXPORT_FILE = 'tailwind.export.html';
export const DEFAULT_REPLICATE_MODEL = 'black-forest-labs/flux-schnell';

export const VIEWS = {
  container: 'uiFirst',
  controlCenter: 'uiFirst.controlCenter',
  penpotEditorPanel: 'uiFirst.penpotEditor',
} as const;
