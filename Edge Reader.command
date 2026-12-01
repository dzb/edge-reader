#!/bin/bash
# macOS one-click launcher for the browser-shell version of Edge Reader.
# Double-click this file in Finder. It starts the local static server and opens
# a chromeless Edge/Chrome window. A native build is preferred when present.

set -u
# Finder launches .command files with a minimal PATH. Include the usual
# Homebrew locations so Node/pnpm installed there are found.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"
PORT="${PORT:-5199}"
URL="http://127.0.0.1:${PORT}"

alert() {
  /usr/bin/osascript -e "display alert \"Edge Reader\" message \"$1\" as critical" >/dev/null 2>&1 || true
}

fail() {
  alert "$1"
  printf 'Edge Reader: %s\n' "$1" >&2
  exit 1
}

# If a Tauri .app has already been built, launch it directly. It does not need
# Node or the local static server.
NATIVE_APP="$ROOT/src-tauri/target/release/bundle/macos/Edge Reader.app"
if [ -d "$NATIVE_APP" ]; then
  open "$NATIVE_APP"
  exit 0
fi
INSTALLED_APP="/Applications/Edge Reader.app"
if [ -d "$INSTALLED_APP" ]; then
  open "$INSTALLED_APP"
  exit 0
fi

if ! command -v node >/dev/null 2>&1; then
  fail "未找到 Node.js。请先安装 Node.js，或运行 pnpm tauri build 构建原生应用。"
fi

# The source tree does not include dist/. Build it on first launch if needed.
if [ ! -f "$ROOT/dist/index.html" ]; then
  if [ ! -d "$ROOT/node_modules" ]; then
    if command -v pnpm >/dev/null 2>&1; then
      (cd "$ROOT" && pnpm install) || true
    elif command -v npm >/dev/null 2>&1; then
      (cd "$ROOT" && npm install) || true
    else
      fail "未找到 pnpm 或 npm。请安装依赖并运行 pnpm build，或构建原生应用。"
    fi
  fi
  if command -v pnpm >/dev/null 2>&1; then
    (cd "$ROOT" && pnpm build) || fail "构建失败，请在终端运行 pnpm build 查看详细信息。"
  elif command -v npm >/dev/null 2>&1; then
    (cd "$ROOT" && npm run build) || fail "构建失败，请在终端运行 npm run build 查看详细信息。"
  else
    fail "未找到 pnpm 或 npm，无法构建前端资源。"
  fi
fi

[ -f "$ROOT/dist/index.html" ] || fail "dist/index.html 不存在，请先运行 pnpm build。"

# Reuse an existing server on the port; otherwise start our helper.
if ! /usr/bin/curl -fsS --max-time 1 "$URL/" >/dev/null 2>&1; then
  nohup node "$ROOT/server.cjs" >"$ROOT/.edge-reader-server.log" 2>&1 &
  for _ in $(seq 1 30); do
    /usr/bin/curl -fsS --max-time 1 "$URL/" >/dev/null 2>&1 && break
    sleep 0.2
  done
  /usr/bin/curl -fsS --max-time 1 "$URL/" >/dev/null 2>&1 || \
    fail "本地服务未能启动，请查看 .edge-reader-server.log。"
fi

PROFILE="$HOME/Library/Application Support/EdgeReader/Window"
mkdir -p "$PROFILE"

# Chromium-based browsers support the chromeless --app window used by the
# Windows launcher. Edge is preferred, with Chrome/Chromium as fallbacks.
BROWSER=""
for candidate in \
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" \
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  "/Applications/Chromium.app/Contents/MacOS/Chromium" \
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" \
  "/Applications/Vivaldi.app/Contents/MacOS/Vivaldi"
do
  if [ -x "$candidate" ]; then
    BROWSER="$candidate"
    break
  fi
done

if [ -n "$BROWSER" ]; then
  nohup "$BROWSER" \
    --app="$URL" \
    --window-size=1440,900 \
    --user-data-dir="$PROFILE" \
    --no-first-run \
    --no-default-browser-check \
    >/dev/null 2>&1 &
else
  # Last resort: open in the default browser without a chromeless window.
  open "$URL"
fi
