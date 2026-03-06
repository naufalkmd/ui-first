# Marketplace Prep (Deferred Publish)

This project is currently in local-build-first mode. Use this checklist before a public Marketplace release.

## 1. Local Release Gate

Run and pass:

```bash
npm run release:local
```

Recommended strict gate:

```bash
npm run release:strict
```

## 2. Metadata Preflight

Run:

```bash
npm run marketplace:preflight
```

For hard enforcement:

```bash
npm run marketplace:preflight:strict
```

## 3. Product Metadata

- `package.json.repository.url` points at the public repo
- Publisher matches a real Marketplace publisher id
- `displayName`, `description`, `keywords`, and `categories` match the Penpot-first workflow
- `icon` is final branding
- README and changelog describe the current Penpot Studio flow, not legacy spec generation

## 4. Compliance And Packaging

- `README.md`, `CHANGELOG.md`, `LICENSE`, `docs/PRIVACY.md` are current
- No secrets are bundled in the VSIX
- VSIX includes `src/penpot-plugin/manifest.json`, `src/penpot-plugin/main.js`, and `src/penpot-plugin/ui.html`
- Packaged manifest exposes only the Penpot-first commands and settings

## 5. Publish Commands

Dry run:

```bash
npm run publish:dry-run
```

Pre-release:

```bash
npm run publish:pre-release
```

Stable:

```bash
npm run publish:stable
```

Direct `vsce` alternatives:

```bash
npx @vscode/vsce publish -p <VSCE_PAT>
```

Pre-release channel:

```bash
npx @vscode/vsce publish --pre-release -p <VSCE_PAT>
```

## 6. Post-Publish Verification

- Install from Marketplace in a clean VS Code profile
- Validate activation and all contributed commands
- Validate Penpot Studio loads in the Activity Bar
- Validate `start flow -> Penpot plugin sync -> selected board export -> codegen`
- Validate missing-token, blocked-embed, and missing-plugin-session errors are actionable
