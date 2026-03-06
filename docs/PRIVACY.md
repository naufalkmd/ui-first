# Privacy Notes

## Data Handling

- Replicate API tokens are stored in VS Code SecretStorage under `uiFirst.replicateApiToken`.
- Tokens are not written into workspace files by extension logic.
- Flow artifacts written into `.ui-first-flow/<session-token>/` can include prompts, generated DSL, bridge metadata, and mockup images.
- Selected Penpot board export payloads can contain text, layout, and plugin-generated metadata such as HTML or CSS snapshots.

## Network Calls

- Copilot requests are sent through the VS Code Language Model API when prompt engineering, Penpot DSL generation, and board-to-code conversion are executed.
- Replicate requests send prompt content and receive mockup image output.
- The embedded Penpot editor loads your configured `uiFirst.penpotBaseUrl`.
- The Penpot plugin communicates with the extension through a local HTTP bridge on `uiFirst.penpotBridgePort`.
- No hosted UI First backend is required in the current architecture.

## Local Bridge Scope

- The bridge listens on `127.0.0.1` only.
- Bridge sessions are token-scoped per started flow.
- The Penpot plugin must provide the active session token before it can pull queued DSL or push a selected board export.

## Telemetry

- This extension does not implement custom telemetry events.

## User Responsibility

- Review prompts, mockups, and design content before sending them to third-party AI APIs.
- Treat generated flow artifacts as workspace content that may contain sensitive design information.
- Use local Penpot deployment and workspace policies that match your organization's data handling requirements.
