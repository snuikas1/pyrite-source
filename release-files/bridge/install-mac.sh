#!/bin/sh
# Installs the Pyrite bridge for Microsoft Edge and Google Chrome on macOS, for this user only. It records the
# absolute node and claude paths, creates the folder claude runs in, and registers the bridge for
# the one pinned extension. It writes only Pyrite's own files, none of them inside bridge/:
#   ~/Library/Application Support/Pyrite/config.json
#   ~/Library/Application Support/Pyrite/cwd
#   ~/Library/Application Support/Microsoft Edge/NativeMessagingHosts/com.pyrite.bridge.json
#   ~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.pyrite.bridge.json, only
#     when Chrome's folder is there
# There is no uninstaller yet (0.2.13: the uninstall-mac.sh this line used to name was never
# shipped). To remove Pyrite, delete the files above and remove the extension in the browser.
#
#   sh install-mac.sh             install
#   sh install-mac.sh --dry-run   check node and claude, and print what it would write; write nothing (0.3.6)
#   MODEL=... sh install-mac.sh   another model than the pinned one
set -eu

# Must equal EXTENSION_ID in pyrite-bridge.mjs; a unit test keeps the two equal.
EXTENSION_ID=hegfbajilkihmgclmnajpkhckogfplni
HOST=com.pyrite.bridge
# The pinned model: Sonnet 5.5 since 0.2.21 (was Opus 5.5 before). The deep check
# runs it at its own effort (DEEP_EFFORT in pyrite-bridge.mjs), so the config names no effort.
MODEL="${MODEL:-claude-sonnet-5-5}"

DRY=0
case "${1:-}" in
  --dry-run) DRY=1 ;;
  "") ;;
  *) echo "usage: sh install-mac.sh [--dry-run]" >&2; exit 2 ;;
esac

DIR="$(cd "$(dirname "$0")" && pwd -P)"
case "${HOME:-}" in /*) ;; *) echo "HOME is not an absolute path" >&2; exit 1 ;; esac

# Edge starts the bridge with no shell PATH, so both are recorded as absolute paths.
NODE="$(command -v node || true)"
CLAUDE="$(command -v claude || true)"
case "$NODE" in /*) ;; *) echo "node is not on PATH: install Node, then run this again" >&2; exit 1 ;; esac
case "$CLAUDE" in /*) ;; *) echo "claude is not on PATH: install Claude Code, then run this again" >&2; exit 1 ;; esac
"$NODE" --version >/dev/null 2>&1 || { echo "node at $NODE does not run" >&2; exit 1; }
"$CLAUDE" --version >/dev/null 2>&1 || { echo "claude at $CLAUDE does not run" >&2; exit 1; }

APP="$HOME/Library/Application Support/Pyrite"
CWD="$APP/cwd"
CONFIG="$APP/config.json"
MANIFEST="$HOME/Library/Application Support/Microsoft Edge/NativeMessagingHosts/$HOST.json"
# Chrome's own folder is looked for, never made: the Chrome manifest goes in only where Chrome runs.
CHROME="$HOME/Library/Application Support/Google/Chrome"
CHROME_MANIFEST="$CHROME/NativeMessagingHosts/$HOST.json"

# 0.3.6: a dry run writes nothing, not even under a temp folder: it says what it would write. There is no login step
# here, so nothing can wait on one: this script runs claude only as "claude --version" (the self-test it names at the
# end runs it, when run by hand).
write_file() { # path text
  if [ "$DRY" = 1 ]; then
    echo "would write $1"
  else
    echo "write  $1"
    mkdir -p "$(dirname "$1")"
    printf '%s\n' "$2" > "$1"
  fi
  printf '%s\n\n' "$2"
}

# node writes the JSON, so any character in a path is escaped correctly
CONFIG_JSON="$("$NODE" -e '
  const [node, claude, cwd, model] = process.argv.slice(1);
  process.stdout.write(JSON.stringify({ node, claude, cwd, model }, null, 2));
' "$NODE" "$CLAUDE" "$CWD" "$MODEL")"
MANIFEST_JSON="$("$NODE" -e '
  const [name, path, id] = process.argv.slice(1);
  process.stdout.write(JSON.stringify({ name, description: "Pyrite bridge", path, type: "stdio", allowed_origins: ["chrome-extension://" + id + "/"] }, null, 2));
' "$HOST" "$DIR/pyrite-bridge.sh" "$EXTENSION_ID")"

echo "Pyrite bridge install"
if [ "$DRY" = 1 ]; then echo "Dry run: nothing is written; the lines below say what would be"; fi
echo "node:   $NODE"
echo "claude: $CLAUDE"
echo

if [ "$DRY" = 1 ]; then
  echo "would create $CWD"
else
  echo "create $CWD"
  mkdir -p "$CWD"
fi

write_file "$CONFIG" "$CONFIG_JSON"
write_file "$MANIFEST" "$MANIFEST_JSON"
if [ -d "$CHROME" ]; then
  write_file "$CHROME_MANIFEST" "$MANIFEST_JSON"
fi

if [ "$DRY" = 1 ]; then
  echo "would run: chmod u+x $DIR/pyrite-bridge.sh"
  echo
  echo "dry run: nothing installed"
else
  chmod u+x "$DIR/pyrite-bridge.sh"
  echo "Done. Run the self-test next:"
  echo "  \"$DIR/pyrite-bridge.sh\" --selftest"
fi
