<!-- DRAFT for review. Not published. Written from the source layout and file headers on 2026-12-10; the code is the authority. -->
# Architecture

Pyrite is three parts that talk to each other:

```
 axiom.trade page ──(port)──► background service worker ──(native messaging)──► bridge (Node) ──► claude (your Claude Code)
   content script               free checks + scan state       4-byte length + JSON          one locked-down child per check
   pill + panel                 storage, popup state           frames over stdin/stdout
```

## The extension (`src/`)

Manifest V3, built to three bundles by `scripts/build.mjs` (esbuild; the WXT start-up wrappers it needs are copied unchanged into `vendor/`).

| Folder | What it holds |
|---|---|
| `src/content/` | Runs on axiom.trade only. Finds which coin is on screen (`coin-detect.js`), draws the pill and panel in a shadow DOM (`overlay.js`), and passes presses to the background over a port (`scan-controller.js`, `messages.js`). |
| `src/background/scan/` | The scan of one coin: `run-scan.js` runs the free checks as separate "facts" (each cached in `fact-cache.js`) and hands the results to `checks/` for findings. |
| `src/background/chain/` | Read-only Solana reads over RPC (publicnode by default, Helius if you add a key): mint, liquidity, creator fees, pump.fun and other launchpad accounts. Nothing is ever signed or sent. |
| `src/background/site/`, `web/` | Fetches and reads a coin's site (HTML and scripts), through a safe-fetch that reads only https sites on public domain names (no IP addresses, odd ports or logins in the address) and caps what it reads, and classifies a site as the coin's own or not. |
| `src/background/x/` | Reads a coin's X account and posts through fxtwitter and X's syndication feed, and follows handle history. |
| `src/background/services/` | One small client per outside service (DexScreener, Jupiter, RDAP, DNS, CertSpotter, launch pads). |
| `src/background/checks/`, `claims/`, `facts/` | The rules that turn facts into findings, and the shape of a fact. |
| `src/background/deep/` | The story check: builds the evidence block, sends it to the bridge, reads the streamed answer, and applies the rule that a verdict is False only with proof. |
| `src/background/name/` | The name check: reads the coin's picture, asks Yandex's reverse image search, and sends both to the bridge. |
| `src/background/launchpad/` | The launchpad check: reads a launchpad's pages and code, checks the programs and wallets it uses on chain, and sends it all to the bridge. |
| `src/background/bridge/` | The extension's end of the native-messaging protocol. |
| `src/popup/` | The toolbar popup: Claude on/off, model and effort, the optional Helius key, Copy report. |
| `src/shared/` | Code both the pages and the worker use: message and storage keys, the pill's text and priority, the panel's view models, themes. |

## The bridge (`release-files/bridge/pyrite-bridge.mjs`)

A native-messaging host. The browser starts it with the extension's origin as its first argument and talks to it over stdin and stdout, each message a 4-byte little-endian length and then JSON. For each Claude check it starts one `claude` child (a story check, a name check or a launchpad check), keeps a few children warm ahead of a press, limits how many run at once, and staggers their start so they do not fight over Claude Code's own config file. It approves only `WebSearch` and `WebFetch` lookups, up to a limit, and checks that the child's start-up event shows no other tool and no MCP server. `--selftest` prints PASS or FAIL lines for the machine it runs on.

The prompts and JSON schemas for each check are plain files in `release-files/utils/claude/`. The extension decides what counts as a verdict; Claude gives an opinion with sources, and the extension applies its own rules on top.

## Installers (`release-files/`)

`bridge/install-windows.ps1` copies the app to `%LOCALAPPDATA%\Pyrite\app`, downloads a pinned Node.js and checks its SHA-256, checks the Claude login, registers the helper for Edge and Chrome under the current user, and runs the self-test. `bridge/install-mac.sh` records the absolute Node and Claude paths and registers the helper for Edge and Chrome. Both accept a dry-run flag that changes nothing.

## Sites the extension reads

Hosts named in `src/` (a few are only link targets or data sources; read the code before relying on this list): api.fxtwitter.com, syndication.twitter.com, x.com, api.dexscreener.com, api.geckoterminal.com, lite-api.jup.ag, launch-mint-v1.raydium.io, api-v3.raydium.io, pump.fun, solana-rpc.publicnode.com, mainnet.helius-rpc.com, rdap servers (identitydigital, nic.us, nic.so, registry.co), dns.google, api.certspotter.com, yandex.com, www.reddit.com, www.youtube.com, a.4cdn.org, ipfs and arweave gateways for coin metadata, and the stock-list sources xstocks.fi, app.sunrise.xyz and prestocks.com. There is no Pyrite server.

## Things a change usually has to keep in step

- The extension ID: the manifest `key`, `EXTENSION_ID` in the bridge, and both installers.
- The bridge protocol: `src/background/bridge/protocol.js` and the bridge's own message types.
- The stock list in `src/background/checks/pairs.js` is generated by `scripts/stocks.mjs`.
