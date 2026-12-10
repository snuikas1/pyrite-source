<!-- DRAFT for review. Not published. Check every line against the version it ships with before this goes public. -->
# Pyrite

Pyrite checks whether a memecoin's story is true while you look at the coin on [axiom.trade](https://axiom.trade). It is a Chrome/Edge extension plus a small helper that runs on your own computer and uses your own [Claude Code](https://code.claude.com).

> **Status: early, small, and not financial advice.** Pyrite is a reading aid. Its verdicts are an AI's reading of public pages and can be wrong. You trade at your own risk.

## What it does

Open a coin on axiom.trade and a small pill appears near the top of the page. Click it to open the panel.

- **Free checks** (no Claude needed): how old the coin's site and domain are, whether the site shows a different contract address than the coin, what the coin's X account and posts say, and a set of on-chain facts such as mint and liquidity state. Each finding links to where it came from.
- **Story check** (uses Claude): one question, whether the coin's story is true. The answer is True, Partly true, False, No proof yet or Shady sources only, with links to the pages that back it.
- **Name check** (uses Claude): whether the animal, person or mascot in the coin's picture is really called that.
- **Launchpad check** (uses Claude): whether a launchpad does what its own site says it does.

## How it works

Three parts, all in this repo: the extension in `src/`, a native-messaging helper in `release-files/bridge/`, and the prompts in `release-files/utils/claude/`. The extension does the free checks itself. For a Claude check it hands the evidence to the helper, which starts `claude` on your machine with web search and page reading only, and sends the answer back. There is no Pyrite server and no analytics in the source. The sites the extension reads are listed in [ARCHITECTURE.md](ARCHITECTURE.md).

## Using your Claude account

Pyrite never sees your Claude login. It starts the Claude Code you installed and signed in to yourself, the same way you would from a terminal. Whatever Anthropic's terms, limits and billing say about that apply to you: for example, programmatic use of a subscription can be metered separately from interactive use. Read Anthropic's [current terms](https://code.claude.com/docs/en/legal-and-compliance) before you rely on it. Without Claude, the free checks still work.

## Install

You need Edge or Chrome, and Claude Code installed and signed in. Get a package first: download a release zip, or build one with `npm run package` (below) and extract `dist/pyrite-trial.zip`. The installers run from inside the extracted folder, which holds `extension/`, `bridge/` and `utils/`.

- **Windows:** run `Install Pyrite.cmd`, or open the extracted folder in a terminal with Claude Code and say "set up Pyrite". It copies the app to `%LOCALAPPDATA%\Pyrite\app`, downloads a pinned Node.js and checks its SHA-256, registers the helper for Edge and Chrome, and runs a self-test. Load the extension from `%LOCALAPPDATA%\Pyrite\app\extension`.
- **macOS:** `sh bridge/install-mac.sh` (needs Node.js on your PATH). The helper runs from the extracted folder, so keep it where it is. `--dry-run` shows what the script would write and writes nothing. Load the extension from that folder's `extension/`.
- To load it: open `edge://extensions` (or `chrome://extensions`), turn on Developer mode, click Load unpacked, and pick the `extension` folder.

An optional free [Helius](https://dashboard.helius.dev) key, pasted into the extension's popup, turns on more on-chain detail. It stays in your browser's local storage.

## Build

```
npm ci
npm run build      # writes dist/extension/, the folder to load unpacked
npm run package    # writes dist/pyrite-trial.zip
```

Tested with Node 22. See [CONTRIBUTING.md](CONTRIBUTING.md) for tests.

## Security

See [SECURITY.md](SECURITY.md). To report a problem privately, use GitHub's private vulnerability reporting on this repo.

## Licence

MIT. See [LICENSE](LICENSE). Third-party code that ships inside the extension is listed in [release-files/THIRD-PARTY-NOTICES.md](release-files/THIRD-PARTY-NOTICES.md).
