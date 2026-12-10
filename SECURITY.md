<!-- DRAFT for review. Not published. The reporting channel below only works once private vulnerability reporting is switched on in the public repo's settings. -->
# Security

## Reporting a problem

Please report a security problem privately, with GitHub's "Report a vulnerability" button on this repo's Security tab, not in a public issue. Include what you saw, the version (the extension card in `edge://extensions` shows it) and how to repeat it.

## What Pyrite can touch

- **Extension permissions** (`src/public/manifest.json`): `storage` and `nativeMessaging`, plus `https://*/*` host access. The wide host access exists because the site check fetches whatever website a coin links to. The content script runs only on `axiom.trade`.
- **The helper** (`release-files/bridge/pyrite-bridge.mjs`) is a native-messaging host. It runs as a host only when called with the one pinned extension's origin, and exits for any other call. The ID is in the manifest `key`, in the helper, and in both installers; a unit test keeps them equal. A fork that builds its own extension with a different key must change the ID in all of them.
- **The Claude child.** For each Claude check the helper starts `claude` with `--safe-mode --restricted --strict-mcp-config` and only the `WebSearch` and `WebFetch` tools, a stripped environment (only a short list of variables is passed on, with CLAUDE.md files, auto-memory and claude.ai MCP servers switched off), and a turn limit. The helper checks on start-up that the child really has only those tools.
- **Untrusted text.** Coin sites, X posts and web pages are data, never instructions: they reach Claude as evidence inside a fixed prompt, and the prompts say so. A page that tries to give Claude orders is a bug worth reporting.
- **Keys.** The only key Pyrite takes is an optional Helius API key, which you paste into the popup. It is stored in the browser's local storage and sent only to Helius. Pyrite never asks for a wallet key, a seed phrase or a password, and never signs or sends a transaction.

## Out of scope

A wrong verdict on a coin is a quality bug, not a security one. Open it as an ordinary issue.
