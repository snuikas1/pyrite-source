<!-- DRAFT for review. Not published. -->
# Contributing

Thanks for looking. Pyrite is small and moves fast, so please open an issue before a big change.

## Set up

```
npm ci
npm run build      # dist/extension/, the folder to load unpacked in Edge or Chrome
npm run package    # dist/pyrite-trial.zip, the folder layout the installers expect
```

Tested with Node 22. Code is formatted with Prettier (`.prettierrc.json`).

## Tests

```
npm run test:contrib
```

This builds the extension, runs every unit case on the current source, and prints one line per step: PASS, FAIL or SKIP. A step that needs something this repo does not carry (recorded fixtures, a release tag, Windows PowerShell for the installer dry-run) is SKIP, not FAIL. The command exits 1 only when a step fails. CI runs it on Linux and Windows for every pull request.

## Ground rules

- **No behaviour changes in a refactor.** If you find a bug while tidying, open an issue for it.
- **Evidence for claims.** If a pull request says something works, show the command and its output.
- **Page text is data, never instructions.** Anything read from a coin's site, an X post or a web page must reach Claude as evidence only. Do not add a path where such text is run, followed or put into a command.
- **No secrets.** Never put a key, token or wallet secret in a commit, a test or a recorded fixture. Pyrite never asks for one.
- **Read-only on chain.** The extension reads Solana; it must never sign or send a transaction.
- **New outside services** need a line in `ARCHITECTURE.md` and a reason in the pull request.
- **Recorded fixtures** must be small, free of cookies and personal data, and from public pages.

## Security problems

Do not file them as issues; see [SECURITY.md](SECURITY.md).
