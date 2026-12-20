#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

: "${CAPTURE_URL:?CAPTURE_URL is required}"
: "${CAPTURE_DIR:?CAPTURE_DIR is required}"
mkdir -p "$CAPTURE_DIR"
export RUNTIME_DIR="${RUNTIME_DIR:-/home/runner/work/_temp/omgithub-runtime}"

cleanup() {
  # Browser lifecycle is handled by default-capture.mjs; this hook guarantees
  # shell failures do not terminate the app server.
  true
}
trap cleanup EXIT

set +e
/usr/bin/time -f 'capture elapsed=%E user=%U sys=%S' -p node "$RUNTIME_DIR/scripts/default-capture.mjs"
status=$?
set -e

if [[ $status -ne 0 ]]; then
  # Navigation/browser launch failures are temporary infrastructure failures.
  exit 75
fi

for image in final-desktop.png final-mobile.png; do
  if [[ ! -s "$CAPTURE_DIR/$image" ]]; then
    echo "Capture defect: missing or empty $image" >&2
    exit 1
  fi
done
exit 0
