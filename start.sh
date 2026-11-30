#!/usr/bin/env bash
set -euo pipefail

run() { /usr/bin/time -p "$@"; }
PROJECT_DIR="${PROJECT_DIR:-$PWD}"
cd "$PROJECT_DIR"
PROJECT_DIR="$(pwd -P)"
STATIC_DIR="$PROJECT_DIR/dist"
PORT="${PORT:-${APP_PORT:-3000}}"
META_DIR="${OPENCODE_WEB_DIR:-/home/runner/work/_temp/omgithub-web}"

# Install/build only for package-based projects; this game is already a self-contained static build.
if [[ -f package.json ]]; then
  if [[ ! -d node_modules ]]; then
    if [[ -f package-lock.json ]]; then
      run npm ci --no-audit --no-fund
    else
      run npm install --no-audit --no-fund
    fi
  fi
  if [[ ! -f "$STATIC_DIR/index.html" ]]; then
    has_build="$(run node -e "const p=require('./package.json');process.stdout.write(p.scripts&&p.scripts.build?'yes':'no')")"
    if [[ "$has_build" == yes ]]; then run npm run build; fi
  fi
fi
[[ -f "$STATIC_DIR/index.html" ]] || { run bash -c 'echo "Missing built static output: dist/index.html" >&2'; exit 1; }
[[ "$PORT" =~ ^[0-9]+$ ]] || { run bash -c 'echo "PORT must be numeric" >&2'; exit 1; }
export PROJECT_DIR STATIC_DIR PORT META_DIR
run mkdir -p "$META_DIR"
run node -e 'const fs=require("node:fs"),path=require("node:path");fs.writeFileSync(path.join(process.env.META_DIR,"deployment-output.json"),JSON.stringify({project:process.env.PROJECT_DIR,directory:process.env.STATIC_DIR}))'

# Keep the preview server in the foreground so the controller owns its lifecycle.
/usr/bin/time -p node <<'NODE'
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(process.env.STATIC_DIR);
const mime = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp'};
const server = http.createServer((req, res) => {
  let requested;
  try { requested = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch { res.writeHead(400); return res.end('Bad request'); }
  const file = path.resolve(root, '.' + requested);
  if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
  let target = file;
  try { if (fs.statSync(target).isDirectory()) target = path.join(target, 'index.html'); }
  catch { if (!path.extname(target)) target = path.join(root, 'index.html'); }
  fs.readFile(target, (error, data) => {
    if (error) { res.writeHead(error.code === 'ENOENT' ? 404 : 500); return res.end('Not found'); }
    res.writeHead(200, {'Content-Type': mime[path.extname(target)] || 'application/octet-stream', 'Cache-Control':'no-store'});
    res.end(data);
  });
});
server.listen(Number(process.env.PORT), '0.0.0.0', () => console.log(`Serving ${root} on port ${process.env.PORT}`));
for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
NODE
