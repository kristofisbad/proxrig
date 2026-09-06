#!/usr/bin/env bash
# Registers the ae-extendscript-wsl skill with Codex, which only reads skills
# from a user-level directory. The other two tools need no setup:
#   Claude Code  reads .claude/skills/ directly
#   Antigravity  reads .agents/skills/, where a committed relative symlink points
#                at the same source
# Run from anywhere: bash scripts/link-skill.sh
set -euo pipefail

SKILL="ae-extendscript-wsl"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$REPO/.claude/skills/$SKILL"
DEST_DIR="${CODEX_HOME:-$HOME/.codex}/skills"
DEST="$DEST_DIR/$SKILL"

if [ ! -f "$SRC/SKILL.md" ]; then
  echo "No skill here: $SRC/SKILL.md" >&2
  exit 1
fi

if [ -e "$DEST" ] && [ ! -L "$DEST" ]; then
  echo "$DEST exists and is not a symlink — refusing to overwrite." >&2
  echo "If it is a stale copy, remove it: rm -rf \"$DEST\"" >&2
  exit 1
fi

mkdir -p "$DEST_DIR"
ln -sfn "$SRC" "$DEST"

# ln also succeeds on a dangling link, so verify by reading, not with -L.
if [ ! -f "$DEST/SKILL.md" ]; then
  echo "Link created but the target is not readable: $DEST" >&2
  exit 1
fi

echo "OK: $DEST -> $SRC"
