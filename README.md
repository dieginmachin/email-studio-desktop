# Email Studio

A local app that reads your email briefs (Asana, ClickUp, Monday, or pasted) and builds each email in your own Figma
file, only from designs the brand already approved. You review and approve every one. It runs on your computer, on your
own Claude plan, and never posts, sends or schedules anything for you.

## Install

**From Claude Code** (like any plugin). Paste this in Claude Code:
```
/plugin install email-studio-desktop --marketplace dieginmachin/email-studio-desktop
```
Then say *"install Email Studio"*. Claude downloads the latest release from here, opens the installer in its own
window, and walks you through it. The same words later update it (*"update Email Studio"*) or open it.

On an older Claude Code, add the marketplace first:
```
/plugin marketplace add dieginmachin/email-studio-desktop
/plugin install email-studio-desktop@email-studio-desktop
```

**One line in Terminal** (Mac, Linux):
```
bash -c "$(curl -fsSL https://raw.githubusercontent.com/dieginmachin/email-studio-desktop/main/get.sh)"
```
**One line in PowerShell** (Windows):
```
irm https://raw.githubusercontent.com/dieginmachin/email-studio-desktop/main/get.ps1 | iex
```
Both download the latest release into `~/email-studio`, unzip it and start the installer. Nothing is deleted, and
your studio is kept.

**By hand:**

1. Open **[Releases](../../releases/latest)** and download `Email-Studio-v<version>.zip`.
2. Unzip it somewhere permanent (for example `~/email-studio`).
3. Open the `Email-Studio-App` folder and double-click **Install Email Studio** (`.command` on a Mac, `.bat` on
   Windows; `./install.sh` on Linux). About 3–8 minutes, no administrator password.
4. Sign in to Claude and allow Figma when the installer asks. The app opens in your browser.

`START-HERE.html` in the zip is the three-step version of this. `Email-Studio-Guide.html` is the full guide.

**What you need:** macOS 13+, Windows 10/11 64-bit or Linux x86-64 · a Claude Pro, Max or Team plan · Figma with edit
access to the brand's file · optional: an Asana, ClickUp or Monday token, a Figma token, a Klaviyo read-only key.

## Updating, and older versions

Download the newer zip, unzip it anywhere and start it: the app remembers where your studio is and opens with your
brands, rules and settings as you left them.

Every version stays available under **[Releases](../../releases)**, each with its own zip and notes, and as a tag
(`v1.1.14`, `v1.1.13`, …) if you want the source of that exact version.

## What's in this repository

| Folder | What it is |
|---|---|
| `src/Email-Studio-App/` | The app: installers, the local server and screen, the studio template (rules, skills, tools) |
| `src/guide/` | The guide, one Markdown file per chapter (chapter 12 covers References and Klaviyo) |
| `src/CHANGELOG.txt` | What changed in every version |
| `build/` | Packaging, self-tests and the demo studio (`node build/demo.mjs`): see `build/TESTING.md` |
| `DEV-NOTES.md` | How it's built |

`main` is always the latest released version. Run from source with `node src/Email-Studio-App/app/server/server.mjs`
(Node 20+), or try it with stand-in data and no accounts: `node build/demo.mjs`.

## Licence

Email Studio is a paid product. The source is published here so that people with a seat can install it, read what it
does and update it; reading or downloading it is not a licence to use it. See [`src/LICENSE.txt`](src/LICENSE.txt). Third-party tools are installed from their official sources under their own
licences: Node.js (MIT), Claude Code (Anthropic's terms), Figma's MCP server (Figma's terms).
