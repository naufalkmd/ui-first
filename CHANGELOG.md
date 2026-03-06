# Change Log

All notable changes to this project will be documented in this file.

## [Unreleased]

- Reset the extension to a Penpot-first architecture.
- Replaced legacy command contributions with the Penpot Studio command surface.
- Added Copilot prompt engineering, mockup-to-Penpot DSL generation, and Penpot board-to-code conversion flow.
- Added local Penpot bridge server and companion Penpot plugin assets.
- Added embedded Penpot editor panel and active-session workflow guidance.
- Added Next.js + Tailwind generation from selected Penpot board export JSON.
- Reworked tests around the new bridge, message parsing, validator, and control-center behavior.
- Updated packaging so Penpot plugin assets are included in the VSIX.

## [0.1.2] - 2026-03-06

- Fixed Penpot Studio control-center startup handshake so settings status and model data reliably load.
- Added refresh triggers for configuration and secret changes while the panel is open.
- Fixed `Replicate model` dropdown fallback rendering so the prompt panel always shows a selectable default model.

## [0.1.0] - 2026-03-04

- Initial local-build-first scaffold and release scripts.
- VSIX packaging, smoke install/uninstall, and Marketplace helper scripts.
- Added extension icon and CI quality workflow.
