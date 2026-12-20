#!/usr/bin/env bash
set -Eeuo pipefail

PROJECT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"
PORT="${PORT:-3000}"
[[ "$PORT" =~ ^[0-9]{1,5}$ ]] && (( PORT > 0 && PORT < 65536 )) || { echo "PORT must be between 1 and 65535." >&2; exit 1; }
export PORT PROJECT_DIR

run() {
  printf '[command]'
  printf ' %q' "$@"
  printf '\n'
  /usr/bin/time -p "$@"
}

has_build_script=false
if [[ -f package.json ]]; then
  # Inspect the package scripts without installing or modifying package metadata.
  has_build_script="$(/usr/bin/time -p node -e "const p=require('./package.json'); process.stdout.write(String(Boolean(p.scripts && p.scripts.build)))")"
  if [[ -f package-lock.json ]]; then
    run npm ci --no-audit --no-fund
  else
    run npm install --no-audit --no-fund
  fi
  if [[ "$has_build_script" == true ]]; then
    run npm run build
    if [[ ! -f "$PROJECT_DIR/dist/index.html" ]]; then
      echo 'Build completed, but dist/index.html is missing; configure the project build output as dist/.' >&2
      exit 1
    fi
  elif [[ ! -f "$PROJECT_DIR/index.html" && ! -f "$PROJECT_DIR/dist/index.html" ]]; then
    echo 'package.json has no build script and there is no root index.html or dist/index.html to serve.' >&2
    exit 1
  fi
fi

if [[ "$has_build_script" == true ]]; then
  STATIC_DIR="$PROJECT_DIR/dist"
elif [[ -f "$PROJECT_DIR/index.html" ]]; then
  STATIC_DIR="$PROJECT_DIR"
elif [[ -f "$PROJECT_DIR/dist/index.html" ]]; then
  STATIC_DIR="$PROJECT_DIR/dist"
else
  # Keep a visible, useful response when this repository has setup files but no app source yet.
  STATIC_DIR="$PROJECT_DIR/dist"
  run mkdir -p "$STATIC_DIR"
  if [[ ! -f "$STATIC_DIR/index.html" ]]; then
    cat > "$STATIC_DIR/index.html" <<'HTML'
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#101a19">
  <title>PlayGround · Project ready</title>
  <style>
    :root{color-scheme:dark;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#101a19;color:#eff4e9}
    *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:radial-gradient(ellipse at 75% 15%,#345246 0,transparent 36%),radial-gradient(ellipse at 15% 90%,#263d35 0,transparent 35%),#101a19}
    main{width:min(720px,100%);border:1px solid #718b6c66;border-radius:22px;padding:clamp(24px,6vw,52px);background:#14211ee8;box-shadow:0 24px 90px #0008}
    .eyebrow{color:#b4cf91;font-size:.78rem;font-weight:750;letter-spacing:.16em;text-transform:uppercase}h1{font-size:clamp(2rem,7vw,4.4rem);line-height:1.02;letter-spacing:-.055em;margin:16px 0}p{color:#c3d0c2;line-height:1.7;font-size:1.04rem}.status{display:inline-flex;align-items:center;gap:9px;border:1px solid #73876a66;border-radius:999px;padding:9px 13px;color:#d9e7ce;font-size:.9rem}.dot{width:9px;height:9px;border-radius:50%;background:#a5d777;box-shadow:0 0 16px #a5d777}.note{border-left:2px solid #a5d777;padding:2px 0 2px 16px;margin-top:28px;font-size:.93rem}
  </style>
</head>
<body><main>
  <div class="eyebrow">PlayGround · deployment check</div>
  <h1>The world is waiting.</h1>
  <div class="status"><span class="dot"></span> Static preview is running</div>
  <p>The project server and deployment output are configured. This checkout does not contain application source files yet, so this page is a small startup fallback rather than the RPG itself.</p>
  <p class="note">Add the game entry point or a package build to replace this page. The preview serves the project’s built static directory on this port.</p>
</main></body>
</html>
HTML
  fi
fi

# Resolve and constrain deployable output to the project tree.
STATIC_DIR="$(realpath "$STATIC_DIR")"
case "$STATIC_DIR/" in
  "$PROJECT_DIR/"*) ;;
  *) echo "Static output must stay inside PROJECT_DIR: $STATIC_DIR" >&2; exit 1 ;;
esac
[[ -f "$STATIC_DIR/index.html" ]] || { echo "No index.html found in $STATIC_DIR." >&2; exit 1; }
export STATIC_DIR

WEB_META_DIR="${OPENCODE_WEB_DIR:-${RUNNER_TEMP:-/tmp}/omgithub-web}"
run mkdir -p "$WEB_META_DIR"
run node -e 'const fs=require("node:fs"),path=require("node:path"); const project=path.resolve(process.env.PROJECT_DIR),directory=path.resolve(process.env.STATIC_DIR); if(directory!==project&&!directory.startsWith(project+path.sep)) throw Error("deployment directory escapes project"); const file=path.join(process.env.OPENCODE_WEB_DIR||path.join(process.env.RUNNER_TEMP||"/tmp","omgithub-web"),"deployment-output.json"); fs.writeFileSync(file,JSON.stringify({project,directory})); console.log(`Wrote ${file}`)'

echo "Serving $STATIC_DIR on 0.0.0.0:$PORT (foreground)."
/usr/bin/time -p node --input-type=module <<'NODE'
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, resolve, sep, join } from 'node:path'

const root = resolve(process.env.STATIC_DIR)
const port = Number(process.env.PORT || 3000)
const mime = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'], ['.mjs', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'], ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'], ['.ico', 'image/x-icon'], ['.wasm', 'application/wasm'],
  ['.glb', 'model/gltf-binary'], ['.gltf', 'model/gltf+json'], ['.mp3', 'audio/mpeg'],
  ['.ogg', 'audio/ogg'], ['.mp4', 'video/mp4']
])

const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end('Method not allowed')
    return
  }
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    let target = resolve(root, `.${pathname}`)
    if (target !== root && !target.startsWith(root + sep)) {
      res.writeHead(403).end('Forbidden')
      return
    }
    let info
    try { info = await stat(target) } catch { info = null }
    if (info?.isDirectory()) target = join(target, 'index.html')
    try { info = await stat(target) } catch { info = null }
    // Support client-side routes without hiding missing asset requests.
    if (!info?.isFile()) {
      const last = pathname.split('/').pop() || ''
      if (last.includes('.')) { res.writeHead(404).end('Not found'); return }
      target = join(root, 'index.html')
      info = await stat(target)
    }
    const body = await readFile(target)
    res.writeHead(200, {
      'Content-Type': mime.get(extname(target).toLowerCase()) || 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff'
    })
    res.end(req.method === 'HEAD' ? undefined : body)
  } catch (error) {
    console.error('Request failed:', error)
    if (!res.headersSent) res.writeHead(500)
    res.end('Internal server error')
  }
})

server.on('error', error => { console.error(error); process.exitCode = 1 })
server.listen(port, '0.0.0.0', () => console.log(`HTTP server ready on port ${port}`))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)))
NODE
