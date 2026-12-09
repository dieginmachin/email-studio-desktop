#!/bin/bash
# =============================================================================
#  Email Studio: installer for macOS and Linux
#
#  Run it from this folder:  ./install.sh   (on a Mac, double-click "Install Email Studio.command")
#
#  6 steps, each skipped when it's already done:
#    1. checks your computer
#    2. Node.js 22 (only if this computer has no Node 20+), into this folder, checked against nodejs.org's checksums
#    3. Claude Code, with Anthropic's official installer (into your home folder)
#    4. you sign in to Claude yourself, in your browser
#    5. connects Figma to Claude Code (you allow it yourself, in your browser)
#    6. creates your studio folder and the "Start Email Studio" launcher, then opens the studio
#
#  No sudo, no administrator password, no system settings changed. Everything is logged to install.log.
# =============================================================================
set -u
cd "$(dirname "$0")" || exit 1
HERE="$(pwd)"
LOG="$HERE/install.log"
NODE_VERSION="22.12.0"
RUNTIME="$HERE/.runtime"
TOTAL=6
: >"$LOG"
echo "Email Studio installer · $(date) · $(uname -a)" >>"$LOG"

if [ -t 1 ]; then B=$'\033[1m'; D=$'\033[2m'; G=$'\033[32m'; Y=$'\033[33m'; R=$'\033[31m'; N=$'\033[0m'; else B=; D=; G=; Y=; R=; N=; fi
step() { printf '\n%s[%s/%s] %s%s\n' "$B" "$1" "$TOTAL" "$2" "$N"; echo "== step $1: $2" >>"$LOG"; }
ok() { printf '  %s✓%s %s\n' "$G" "$N" "$1"; echo "ok: $1" >>"$LOG"; }
info() { printf '  %s\n' "$1"; }
warn() { printf '  %s!%s %s\n' "$Y" "$N" "$1"; echo "warn: $1" >>"$LOG"; }
fail() {
  printf '\n  %s✗ %s%s\n' "$R" "$1" "$N"
  [ -n "${2:-}" ] && printf '    %s\n' "$2"
  printf '\n  %sThe last lines of install.log:%s\n' "$D" "$N"
  tail -n 8 "$LOG" | sed 's/^/    /'
  printf '\n  Fix it and run the installer again: finished steps are skipped.\n'
  echo "FAIL: $1" >>"$LOG"
  exit 1
}
# run "message" cmd args…   (output to install.log, a spinner meanwhile)
run() {
  local msg="$1"; shift
  echo "\$ $*" >>"$LOG"
  "$@" >>"$LOG" 2>&1 &
  local pid=$! i=0 frames='|/-\'
  while kill -0 "$pid" 2>/dev/null; do
    [ -t 1 ] && printf '\r  %s %s' "${frames:i++%4:1}" "$msg"
    sleep 0.2
  done
  wait "$pid"
  local code=$?
  [ -t 1 ] && printf '\r\033[K'
  return $code
}
download() { curl -fsSL --retry 3 --connect-timeout 20 -o "$2" "$1"; }
have_tty() { [ -t 0 ] || [ -r /dev/tty ]; }
ask() { # ask "question" → $REPLY
  printf '%s' "$1"
  if [ -t 0 ]; then read -r REPLY; elif [ -r /dev/tty ]; then read -r REPLY </dev/tty; else REPLY=""; fi
}
# Claude Code on macOS fails with a "kqueue" error if its stdin is redirected from /dev/tty: run it directly when we can
interactive() { if [ -t 0 ]; then "$@"; else "$@" </dev/tty; fi; }

printf '\n%s  ✉  Email Studio installer%s\n' "$B" "$N"
printf '  %sYour week of emails, built in Figma from the emails your brands already approved.%s\n' "$D" "$N"

# =============================================================================
step 1 "Checking your computer"
OS="$(uname -s)"; ARCH="$(uname -m)"
case "$OS" in
  Darwin) PLATFORM=darwin; ok "macOS $(sw_vers -productVersion 2>/dev/null) on $ARCH" ;;
  Linux) PLATFORM=linux; ok "Linux on $ARCH" ;;
  *) fail "This installer is for macOS and Linux." "On Windows, double-click \"Install Email Studio.bat\"." ;;
esac
case "$ARCH" in x86_64|amd64) NARCH=x64 ;; arm64|aarch64) NARCH=arm64 ;; *) fail "Unsupported processor: $ARCH" ;; esac
command -v curl >/dev/null || fail "curl is missing." "Install curl, then run this again."
command -v tar >/dev/null || fail "tar is missing." "Install tar, then run this again."
FREE_MB=$(df -Pm "$HERE" | awk 'NR==2 {print $4}')
[ "${FREE_MB:-0}" -lt 800 ] && fail "Not enough free disk space (${FREE_MB} MB)." "Email Studio needs about 800 MB (Node.js and Claude Code)."
ok "${FREE_MB} MB free"
case "$HERE" in *" "*) warn "This folder's path has spaces. It works, but a path without spaces (e.g. ~/email-studio) avoids trouble." ;; esac
case "$HERE" in *Downloads*) warn "You're running it inside Downloads. Consider moving the folder somewhere permanent first (e.g. ~/email-studio): the studio lives next to it." ;; esac
curl -fsS --connect-timeout 10 -o /dev/null https://nodejs.org >/dev/null 2>&1 || warn "Couldn't reach nodejs.org. If a step below fails, check your internet connection."

# =============================================================================
step 2 "Node.js (the engine the studio runs on)"
node_ok() { "$1" -e 'process.exit(Number(process.versions.node.split(".")[0])>=20?0:1)' 2>/dev/null; }
NODE=""
if [ -x "$RUNTIME/node/bin/node" ] && node_ok "$RUNTIME/node/bin/node"; then
  NODE="$RUNTIME/node/bin/node"; ok "Node.js $("$NODE" -v) (in this folder)"
elif [ -z "${ES_FORCE_NODE_DOWNLOAD:-}" ] && command -v node >/dev/null && node_ok "$(command -v node)"; then
  NODE="$(command -v node)"; ok "Node.js $("$NODE" -v) is already on this computer"
else
  NAME="node-v${NODE_VERSION}-${PLATFORM}-${NARCH}"
  TMP="$(mktemp -d)"
  run "Downloading Node.js ${NODE_VERSION} from nodejs.org…" download "https://nodejs.org/dist/v${NODE_VERSION}/${NAME}.tar.gz" "$TMP/node.tgz" || fail "Couldn't download Node.js." "Check your internet connection."
  run "Downloading its checksums…" download "https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt" "$TMP/SHASUMS256.txt" || fail "Couldn't download the Node.js checksums."
  WANT=$(grep " ${NAME}.tar.gz\$" "$TMP/SHASUMS256.txt" | awk '{print $1}')
  if command -v shasum >/dev/null; then GOT=$(shasum -a 256 "$TMP/node.tgz" | awk '{print $1}'); else GOT=$(sha256sum "$TMP/node.tgz" | awk '{print $1}'); fi
  [ -n "$WANT" ] && [ "$WANT" = "$GOT" ] || fail "The Node.js download doesn't match nodejs.org's checksum." "Run the installer again. If it keeps failing, your network may be changing downloads."
  ok "Download verified (SHA-256)"
  rm -rf "$RUNTIME/node"; mkdir -p "$RUNTIME"
  run "Unpacking…" tar -xzf "$TMP/node.tgz" -C "$RUNTIME" || fail "Couldn't unpack Node.js."
  mv "$RUNTIME/$NAME" "$RUNTIME/node"
  rm -rf "$TMP"
  NODE="$RUNTIME/node/bin/node"
  ok "Node.js $("$NODE" -v) installed into this folder"
fi
echo "node: $NODE" >>"$LOG"

# =============================================================================
step 3 "Claude Code (Anthropic's official installer)"
find_claude() {
  for c in "$(command -v claude 2>/dev/null)" "$HOME/.local/bin/claude" "$HOME/.claude/local/claude"; do
    [ -n "$c" ] && [ -x "$c" ] && { echo "$c"; return 0; }
  done
  return 1
}
if CLAUDE=$(find_claude); then
  ok "Claude Code is already installed: $("$CLAUDE" --version 2>/dev/null)"
else
  TMP_SH=$(mktemp)
  run "Downloading the official installer from claude.ai…" download https://claude.ai/install.sh "$TMP_SH" || fail "Couldn't download the Claude Code installer." "Check your internet connection."
  run "Installing Claude Code into your home folder…" bash "$TMP_SH" || fail "Claude Code couldn't be installed." "See install.log. You can also install it by hand: curl -fsSL https://claude.ai/install.sh | bash"
  rm -f "$TMP_SH"
  CLAUDE=$(find_claude) || fail "Claude Code was installed but can't be found." "Open a new Terminal window and run the installer again."
  ok "Claude Code installed: $("$CLAUDE" --version 2>/dev/null)"
fi
# make "claude" work in new Terminal windows too (the official installer uses ~/.local/bin)
case "$CLAUDE" in "$HOME/.local/bin/"*)
  for rc in "$HOME/.zprofile" "$HOME/.bash_profile"; do
    { [ -f "$rc" ] && grep -q '.local/bin' "$rc"; } || printf '\n# added by the Email Studio installer\nexport PATH="$HOME/.local/bin:$PATH"\n' >>"$rc"
  done ;;
esac
[ -n "${ANTHROPIC_API_KEY:-}" ] && warn "ANTHROPIC_API_KEY is set: Claude Code may bill that API key instead of your Claude plan. Remove it from your shell profile if that's not what you want."

# =============================================================================
step 4 "Signing in to Claude"
signed_in() { "$CLAUDE" auth status --json 2>/dev/null | grep -q '"loggedIn": *true'; }
if signed_in; then
  ok "You're signed in to Claude ($("$CLAUDE" auth status --json 2>/dev/null | grep -oE '"subscriptionType": *"[^"]*"' | cut -d'"' -f4) plan)"
else
  info "You need a Claude Pro, Max or Team plan (or an Anthropic Console account)."
  info "Your browser opens on claude.ai: sign in there yourself. This installer never sees your password."
  if have_tty; then
    ask "  Press Enter to sign in (or type s and Enter to do it later in the studio): "
    [ "$REPLY" != s ] && { interactive "$CLAUDE" auth login || warn "The sign-in didn't finish."; }
  fi
  signed_in && ok "Signed in" || warn "Not signed in yet. The studio's setup has a Sign in button for later."
fi

# =============================================================================
step 5 "Connecting Figma to Claude Code"
FIG="$("$CLAUDE" mcp get figma 2>&1 || true)"
echo "$FIG" >>"$LOG"
if ! echo "$FIG" | grep -q "URL:"; then
  run "Adding Figma's official connection (mcp.figma.com)…" "$CLAUDE" mcp add --transport http --scope user figma https://mcp.figma.com/mcp || warn "Couldn't add the Figma connection. The studio's setup can try again."
  FIG="$("$CLAUDE" mcp get figma 2>&1 || true)"
fi
if echo "$FIG" | grep -q "Connected" && ! echo "$FIG" | grep -qi "needs auth"; then
  ok "Figma is connected"
else
  info "Your browser opens on figma.com: sign in and press Allow. Use the Figma account that can edit your brands' files."
  if have_tty; then
    ask "  Press Enter to connect Figma (or type s and Enter to do it later in the studio): "
    [ "$REPLY" != s ] && { interactive "$CLAUDE" mcp login figma || warn "The Figma sign-in didn't finish."; }
  fi
  "$CLAUDE" mcp get figma 2>&1 | grep -q "Connected" && ok "Figma is connected" || warn "Figma isn't connected yet. The studio's setup has a Connect Figma button for later."
fi

# Claude <-> the studio: lets any Claude chat see what the studio is doing and act in it (studio_status, studio_run...).
# Registered once at a fixed path; the app copies its newest connector there every time it starts.
mkdir -p "$HOME/.email-studio" && cp "$HERE/app/server/mcp.mjs" "$HOME/.email-studio/mcp.mjs"
if "$CLAUDE" mcp get email-studio >/dev/null 2>&1; then
  ok "Claude is connected to the studio"
else
  "$CLAUDE" mcp add --scope user email-studio -- "$NODE" "$HOME/.email-studio/mcp.mjs" >>"$LOG" 2>&1 && ok "Claude is connected to the studio (ask Claude: what is the studio doing?)" || warn "Couldn't connect Claude to the studio. The studio still works on its own."
fi

# =============================================================================
step 6 "Creating your studio and the Start Email Studio launcher"
run "Preparing your studio folder…" "$NODE" "$HERE/app/server/server.mjs" --init || fail "Couldn't create the studio folder." "See install.log."
ok "Your studio is ready (its folder is shown in the app: Settings → Open studio folder). Your brands, rules and emails live there: back it up."
if [ "$PLATFORM" = darwin ]; then LAUNCH="$HERE/Start Email Studio.command"; else LAUNCH="$HERE/start-email-studio.sh"; fi
cat >"$LAUNCH" <<'EOF'
#!/bin/bash
# Opens the Email Studio (no installation). Keep this window open while you work.
# Works from wherever this folder is (you can move it): it uses the Node.js in .runtime/ if there is one.
cd "$(dirname "$0")" || exit 1
export PATH="$(pwd)/.runtime/node/bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
command -v node >/dev/null || { echo "Node.js is missing: run the installer again (Install Email Studio)."; read -r -p "Press Enter to close." _; exit 1; }
exec node "app/server/server.mjs" "$@"
EOF
chmod +x "$LAUNCH"
ok "Created \"$(basename "$LAUNCH")\": next time, open that instead of the installer"

# the desktop app: "Email Studio" in Applications (Dock, Launchpad, Spotlight), its own window
"$NODE" "$HERE/app/desktop/make-app.mjs" >>"$LOG" 2>&1 && ok "Added Email Studio to your Applications: open it from there next time" || warn "Couldn't add the Email Studio app to Applications. Start Email Studio still works."

printf '\n%s  All set.%s The Email Studio opens in your browser and walks you through the rest (about 5 minutes).\n' "$G$B" "$N"
printf '  %sKeep this window open while you work. Close it to stop the studio.%s\n\n' "$D" "$N"
[ -n "${ES_INSTALL_NO_START:-}" ] && exit 0
exec "$LAUNCH"
