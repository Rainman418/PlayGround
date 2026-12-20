#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

export PORT="${PORT:-3000}"
export RUNTIME_DIR="${RUNTIME_DIR:-/home/runner/work/_temp/omgithub-runtime}"
export OPENCODE_WEB_DIR="${OPENCODE_WEB_DIR:-/home/runner/work/_temp/omgithub-web}"
mkdir -p "$OPENCODE_WEB_DIR"
printf '%s\n' '{"project":"/home/runner/work/PlayGround/PlayGround","directory":"/home/runner/work/PlayGround/PlayGround"}' > "$OPENCODE_WEB_DIR/deployment-output.json"

/usr/bin/time -f 'start elapsed=%E user=%U sys=%S' -p node "$RUNTIME_DIR/scripts/default-start.mjs"
