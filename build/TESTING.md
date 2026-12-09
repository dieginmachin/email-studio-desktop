# Release testing (internal, never shipped)

`node build/package.mjs` already runs the leak check and 18 self-tests (stand-in Asana + stand-in Claude, through the
real server). These are the checks only a real machine and real accounts can do. Tick each before selling a version.

## Verified on 2026-11-09 (Diego's Mac, macOS 26, Apple silicon)
- [x] `install.sh` from a fresh copy, with the Node download forced: checksum verified, Node 22.12.0 into `.runtime/`
- [x] Re-run: every step skipped, ~2 s
- [x] The launcher still works after the folder is moved
- [x] The app → headless `claude -p` → Figma MCP (`whoami`) through `studio/mcp.json` with `--strict-mcp-config`:
      the user-scope OAuth sign-in is reused (~$0.01)
- [x] Setup wizard screen by screen; brand form against the stand-in board; week board; review panel; verdict update

## Still to do
### A. A real brand, end to end (Mac) — uses plan usage and writes to a Figma file
- [ ] Use a **copy** of a client's Figma file (or a test brand), a real Asana or ClickUp project, real tokens
- [ ] Learn: library.json lists the approved emails; BRAND.md has dated hard/soft rules; fonts.allowed set if a font rule exists
- [ ] Plan: readiness matches the board's status field; precedents make sense; client questions are useful
- [ ] Build one email: the page `🤖 Email Studio · <Brand>` with three sections; the clone keeps the plugin's layer data;
      copy is verbatim; product names, prices and photos match the site; card next to the email; build.json complete
- [ ] Gate with a Figma token: preflight.json checks are right (try a deliberate wrong font and a foreign image)
- [ ] Request changes → v2, v1 faded in Superseded; Approve → moved to Approved, ledger.json appended
- [ ] Note time and usage per job (Usage page) and update the table in guide chapter 9 if it's far off
- [ ] Automation on, a brief moved to "ready" on the board → planned within one interval
- [ ] Start at login on → log out and in → studio running (`curl localhost:4545/api/ping`) → turn it off

### B. Windows 10/11 (fresh user account)
- [ ] `Install Email Studio.bat`: SmartScreen text matches the guide; Node download + checksum; Claude Code official installer;
      `claude auth login`; `claude mcp add` + `claude mcp login figma`; studio created; `Start Email Studio.bat` created
- [ ] The installer's text shows correctly (UTF-8 BOM on install.ps1)
- [ ] App: Sign in / Connect Figma buttons open a PowerShell window (`openTerminal` on win32)
- [ ] A ping job and a build job run (`claude.exe` found; `--allowedTools` patterns work in PowerShell)
- [ ] Stop on a running job kills the process tree (taskkill)
- [ ] Start at login writes the Startup .cmd and starts minimized

### C. Linux (Ubuntu 22.04+)
- [ ] `./install.sh`, `./start-email-studio.sh`, the Terminal-opening buttons (x-terminal-emulator / gnome-terminal)

### D. Before each release
- [ ] `build/private-terms.txt` up to date with every client name, file key and project ID in use
- [ ] Version in `build/product.json` and `src/Email-Studio-App/app/VERSION`; CHANGELOG entry; support address right
