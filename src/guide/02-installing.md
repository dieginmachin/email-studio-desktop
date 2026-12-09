# 2 · Installing

## Before you start
- A computer running **macOS 13 or later**, **Windows 10/11 (64-bit)** or **Linux x86-64**, with about **800 MB** free.
- A **Claude Pro, Max or Team plan** (or an Anthropic Console account with API billing).
- A **Figma** account that can edit the brand's file of approved emails. A paid seat is recommended for the Figma
  connection Claude uses.
- **Asana or ClickUp** with the email briefs.

Unzip the download somewhere permanent, ideally a path without spaces: `~/email-studio` or
`C:\Users\you\email-studio`. Avoid OneDrive and don't leave it in Downloads: your studio folder lives inside it.

## Mac
1. Double-click **Install Email Studio.command**. If macOS says it "can't be opened because it is from an unidentified
   developer": right-click it → **Open** → **Open**. (Or in Terminal: `xattr -dr com.apple.quarantine <the folder>`.)
2. Follow the steps in the window. At step 4 your browser opens claude.ai: sign in. At step 5 it opens figma.com:
   press **Allow**.
3. The Email Studio opens in your browser. Keep the Terminal window open while you work.

Next time: double-click **Start Email Studio.command**.

## Windows
1. Double-click **Install Email Studio.bat**. If SmartScreen says "Windows protected your PC": **More info → Run
   anyway**.
2. Follow the steps (sign in to Claude, allow Figma).
3. The Email Studio opens in your browser. Keep the black window open while you work.

Next time: double-click **Start Email Studio.bat**.

## Linux
```
cd ~/email-studio/Email-Studio-App
./install.sh
```
Next time: `./start-email-studio.sh`.

## What the installer does
| Step | What | Where |
|---|---|---|
| 1 | Checks the system, disk space and internet | — |
| 2 | Node.js 22, only if you don't have Node 20+; the download is checked against nodejs.org's SHA-256 list | `.runtime/` in this folder |
| 3 | Claude Code, with Anthropic's official installer | `~/.local/bin` |
| 4 | Your Claude sign-in (in your browser) | — |
| 5 | Figma's official connection for Claude Code (`mcp.figma.com`), and your Allow in the browser | Claude Code's user settings |
| 6 | Your studio folder and the Start launcher; opens the app | this folder |

No administrator password, nothing installed system-wide, and every command it runs is written to `install.log`. You
can run it again at any time: finished steps are skipped. You can skip the sign-ins and do them later from the app.
