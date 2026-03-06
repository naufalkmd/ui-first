# Batch 6 Local Signoff Checklist

Use this checklist to close the current Penpot-first local stabilization batch before Marketplace work.

## Metadata

- Build date:
- Tester:
- VS Code version:
- OS:
- Extension version: `0.1.0`
- Penpot URL under test:

## A. Automated Gate

Run:

```bash
npm run release:local
```

Expected:

- `lint` passes
- `build` passes
- `test` passes
- `.vsix` is generated
- isolated install/uninstall smoke test passes

Evidence:

- VSIX path: `ui-first-0.1.0.vsix`
- Last command output saved:

## B. Manual UX Gate

Launch Extension Development Host from this repo and validate the following.

### B1. Command Registration

- [ ] `UI First: Start Penpot Flow`
- [ ] `UI First: Open Penpot Editor`
- [ ] `UI First: Sync Design To Penpot`
- [ ] `UI First: Convert Selected Frame To Code`
- [ ] `UI First: Configure Replicate API Key`
- [ ] `UI First: Open Penpot Studio`

### B2. Penpot Studio Panel

- [ ] `UI First` icon appears in the Activity Bar
- [ ] `Penpot Studio` view is visible and interactive
- [ ] Settings load correctly for base URL, bridge port, output framework, and Replicate token status
- [ ] Saving settings updates `uiFirst.*` configuration values
- [ ] Starting a flow shows an active session block with session token, bridge URL, and plugin manifest URL

### B3. Embedded Penpot Editor

- [ ] `UI First: Open Penpot Editor` opens an in-panel Penpot iframe
- [ ] Toolbar shows current session information when a flow is active
- [ ] Blocked embed path shows an actionable error if Penpot headers prevent framing

### B4. End-To-End Flow

- [ ] Configure Replicate key through the command or panel
- [ ] Run `UI First: Start Penpot Flow`
- [ ] Confirm `.ui-first-flow/<session-token>/` is created
- [ ] Confirm `mockup.png`, `penpot.dsl.json`, `flow.meta.json`, and flow `README.md` exist
- [ ] Open the UI First Bridge plugin in Penpot
- [ ] Save the bridge URL and session token inside the plugin
- [ ] Click `Sync Design From Bridge` in the plugin
- [ ] Confirm Penpot board(s) are created from the queued DSL
- [ ] Edit the Penpot board manually
- [ ] Select exactly one board
- [ ] Click `Export Selected Board` in the plugin
- [ ] Run `UI First: Convert Selected Frame To Code`
- [ ] Confirm generated app folder is created

### B5. Generated App

- [ ] Generated app folder exists under the selected output root
- [ ] Generated app contains `package.json`, `app/layout.tsx`, `app/page.tsx`, and one route folder
- [ ] `npm install && npm run build` in the generated app succeeds
- [ ] Root page links to the generated route

### B6. Failure Paths

- [ ] Missing Replicate token fails with actionable guidance
- [ ] Missing Copilot model fails with actionable guidance
- [ ] Missing `uiFirst.penpotBaseUrl` fails with actionable guidance
- [ ] Penpot plugin without session token fails with actionable guidance
- [ ] Export without a selected board fails with actionable guidance
- [ ] Invalid export payload is rejected by the bridge
- [ ] No secrets appear in workspace files or logs

## C. Defect Triage

### P0 (release blocker)

- [ ] None

### P1 (must-fix before broader pilot)

- [ ] None

### P2+ (non-blocking)

- [ ] None

## D. Signoff Decision

- [ ] Pass local signoff
- [ ] Fail local signoff

Decision notes:

## E. Pilot Cadence

- Re-run `npm run release:local` before each pilot drop
- Re-run this checklist after each fix batch that changes flow orchestration, bridge behavior, plugin behavior, or code generation
