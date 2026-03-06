## Penpot-First Full Reset (Prompt Engineer → Replicate Mockup → Copilot Penpot DSL → In-VSCode Penpot Edit → Codegen)

### Summary
Rebuild `ui-first` as a Penpot-first product and remove the legacy layout-model/live-preview/MCP architecture.

Target workflow:
1. User enters prompt in VS Code.
2. Copilot performs prompt engineering.
3. Replicate generates visual mockup.
4. Copilot converts prompt+mockup into a strict Penpot DSL payload.
5. Embedded local Penpot editor (inside VS Code webview) applies DSL into actual Penpot canvas via companion plugin bridge.
6. User edits design in Penpot.
7. User selects a Penpot frame/board and clicks Convert to Code.
8. Extension exports selected frame JSON from Penpot plugin and generates Next.js + Tailwind code.

Chosen constraints:
- Full replace (not additive)
- Strict in-panel Penpot embedding only
- Codegen source is Penpot export JSON (selected frame)
- Companion Penpot plugin bridge
- Workspace-level Penpot URL setting
- Minimal new command surface

### Important API / Interface Changes
1. Update settings in [package.json](C:/Users/naufalkmd/Documents/GithubProjects/ui-first/package.json):
- Add `uiFirst.penpotBaseUrl` (workspace setting, required)
- Add `uiFirst.penpotBridgePort` (optional, default fixed port)
- Remove legacy settings:
  - `uiFirst.defaultTheme`
  - `uiFirst.enableMcp`
- Keep `uiFirst.outputFramework` only if still needed for future multi-targets (default `nextjs`)

2. Replace command surface in [src/constants.ts](C:/Users/naufalkmd/Documents/GithubProjects/ui-first/src/constants.ts) and package contributions:
- Keep:
  - `uiFirst.configureReplicateKey`
  - `uiFirst.focusControlCenter` (repurposed to Penpot Studio panel)
- Add:
  - `uiFirst.startPenpotFlow`
  - `uiFirst.openPenpotEditor`
  - `uiFirst.syncDesignToPenpot`
  - `uiFirst.convertSelectedFrameToCode`
- Remove:
  - `uiFirst.openLivePreview`
  - `uiFirst.runMcpTool`
  - `uiFirst.generateAppFromSpecs` (replaced by selected-frame conversion)

3. Replace data contracts in [src/types.ts](C:/Users/naufalkmd/Documents/GithubProjects/ui-first/src/types.ts):
- Remove/retire layout-model-centric creation contracts (`CreatePageSpecInput` semantics and `GeneratedPageSpec` as current ui-spec files)
- Add new contracts:
  - `DesignFlowInput` `{ prompt, imagePrompt? }`
  - `PromptEngineeringResult`
  - `PenpotDslDocument` (strict JSON schema for frames/nodes/styles)
  - `PenpotExportFrame` (selected frame export payload from plugin)
  - `CodegenResult` `{ outputPath, routes }`

### Remove / Keep Matrix (Start-Over Cleanup)
1. Remove legacy modules:
- [src/layout](C:/Users/naufalkmd/Documents/GithubProjects/ui-first/src/layout)
- [src/specGenerator](C:/Users/naufalkmd/Documents/GithubProjects/ui-first/src/specGenerator)
- [src/webview/livePreviewView.ts](C:/Users/naufalkmd/Documents/GithubProjects/ui-first/src/webview/livePreviewView.ts)
- [src/webview-client/liveEditor](C:/Users/naufalkmd/Documents/GithubProjects/ui-first/src/webview-client/liveEditor)
- [src/mcp](C:/Users/naufalkmd/Documents/GithubProjects/ui-first/src/mcp)
- [src/copilot/chatParticipant.ts](C:/Users/naufalkmd/Documents/GithubProjects/ui-first/src/copilot/chatParticipant.ts)

2. Keep and adapt:
- [src/services/replicateClient.ts](C:/Users/naufalkmd/Documents/GithubProjects/ui-first/src/services/replicateClient.ts)
- [src/codegen](C:/Users/naufalkmd/Documents/GithubProjects/ui-first/src/codegen) (refactor input source from Penpot export JSON)
- Control center webview files (repurpose as Penpot flow orchestrator)

3. Clean partial interrupted artifacts before rebuild:
- Re-evaluate and either integrate or remove current partial additions:
  - [src/copilot/jsonEnvelope.ts](C:/Users/naufalkmd/Documents/GithubProjects/ui-first/src/copilot/jsonEnvelope.ts)
  - new constants/types fields introduced during aborted attempt
- Goal: one coherent architecture, no mixed legacy/new dead code.

### New Architecture (Implementation-Complete)
1. Copilot orchestration layer
- New: `src/copilot/lmPipelineClient.ts`
- Responsibilities:
  - Prompt engineering request via VS Code LM API (`vendor: copilot`)
  - Prompt+mockup → strict Penpot DSL generation
  - Penpot export JSON → Next.js+Tailwind generation prompting
- Enforce strict JSON envelopes and schema checks (no free-form parsing).

2. Penpot bridge server
- New: `src/penpot/bridgeServer.ts`
- Local HTTP server launched by extension on activation or first use.
- Endpoints:
  - `POST /session/start` (bind VS Code flow run)
  - `POST /design/apply` (queue DSL to plugin session)
  - `POST /export/frame` (plugin pushes selected frame export JSON)
  - `GET /health`
- Session token required for all plugin calls (generated per run).

3. Companion Penpot plugin (actual canvas manipulator)
- New folder: `src/penpot-plugin/`
  - `manifest.json`
  - `main.js` (Penpot plugin API calls)
  - optional UI bridge script
- Plugin capabilities:
  - Pull/apply DSL payload into current Penpot file/page
  - Export selected frame JSON back to bridge server
- Installation flow:
  - One-time plugin registration in local Penpot using extension-served manifest URL.
  - Strict in-panel mode: if plugin is not reachable/active, flow fails fast with actionable error.

4. Embedded Penpot editor in VS Code
- New webview: `src/webview/penpotEditorView.ts`
- Contains iframe pointed to `uiFirst.penpotBaseUrl`.
- Strict embed checks:
  - If iframe blocked by headers/CSP, hard fail (per your choice), no external fallback.
- Surface plugin/session status and actions:
  - Start Flow
  - Sync to Penpot
  - Convert Selected Frame to Code

5. Flow orchestrator
- New: `src/flow/designFlowService.ts`
- End-to-end sequence:
  - Run prompt engineering
  - Generate Replicate mockup
  - Generate Penpot DSL
  - Send DSL to bridge/plugin
  - Wait for plugin ack
  - On convert: receive selected frame export JSON
  - Invoke codegen service

6. Code generation refactor
- Update [src/codegen](C:/Users/naufalkmd/Documents/GithubProjects/ui-first/src/codegen):
  - Input source becomes `PenpotExportFrame` JSON
  - Output target remains Next.js + Tailwind
  - Remove dependency on `ui-specs/layout.model.json/live-preview.html`
- Generated app path stays under chosen folder (existing folder picker behavior can be retained).

7. Extension wiring
- Update [src/extension.ts](C:/Users/naufalkmd/Documents/GithubProjects/ui-first/src/extension.ts):
  - Register only new minimal command set
  - Instantiate:
    - Replicate client
    - LM pipeline client
    - design flow service
    - Penpot bridge server
    - Penpot editor webview provider
  - Remove MCP/chat participant and legacy preview wiring.

### UI/UX Changes
1. Repurpose Control Center to “Penpot Studio”
- Prompt input
- Optional style hints
- Penpot embed status
- Plugin bridge status
- Flow buttons (start/sync/convert)
- Output logs

2. Remove old sections
- Live Preview list/open
- MCP tool runner
- Legacy create-spec page list

### Testing Plan
1. Unit tests
- LM JSON envelope parser:
  - valid strict JSON
  - malformed JSON
  - missing required keys
- Penpot DSL schema validator:
  - valid DSL
  - unknown node/style fields
- Bridge auth/session checks:
  - reject missing token
  - reject stale session
  - accept valid session

2. Integration-like tests (mocked adapters)
- Flow service happy path:
  - prompt engineering → replicate → DSL → plugin ack → export → codegen
- Fail-fast scenarios:
  - no Copilot model
  - Replicate token missing
  - plugin unreachable
  - blocked embed state
  - invalid Penpot export JSON

3. Command wiring tests
- New command registration and handler routing
- Legacy commands removed from contributions

4. Codegen tests
- Penpot selected frame export JSON to Next.js+Tailwind output
- frame selection scoping (only selected frame converted)

5. Manual scenarios
- Local Penpot embedded in VS Code panel
- Apply generated DSL to actual Penpot canvas
- Edit manually in Penpot
- Convert selected frame to code
- Open generated app and verify output fidelity

### Rollout / Migration
1. Version as breaking change (minor/major bump recommended) because command/settings/features are removed.
2. Update docs:
- [README.md](C:/Users/naufalkmd/Documents/GithubProjects/ui-first/README.md) full workflow rewrite
- [docs/PRIVACY.md](C:/Users/naufalkmd/Documents/GithubProjects/ui-first/docs/PRIVACY.md): Copilot + Replicate + local Penpot bridge data flow
3. Keep release workflow file as-is initially; update gating scripts only after tests reflect new architecture.

### Assumptions and Defaults
- Penpot local deployment is accessible from VS Code webview via configured `uiFirst.penpotBaseUrl`.
- Strict in-panel requirement means no external-browser fallback is implemented.
- Companion Penpot plugin is mandatory for DSL apply/export bridge.
- Copilot model selection uses first available `vendor: copilot` model.
- Replicate remains the mockup generator.
- First production code target is Next.js + Tailwind.
- Conversion scope is selected Penpot frame/board only.
