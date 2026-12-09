---
name: email-studio
description: Install, update or open Email Studio, the desktop studio that designs and reviews marketing emails in Figma with Claude. Use when someone says "install Email Studio", "update Email Studio", "get the latest Email Studio", "open Email Studio", or asks how to set it up.
---

# Email Studio: install, update, open

Email Studio is a local app (a Node server and a browser window) published at
https://github.com/dieginmachin/email-studio-desktop. Each version is a zip under Releases. This skill fetches the
latest one and hands the person to its installer. The person's studio (brands, emails, settings, tokens) lives
outside the app folder and is always kept: never delete or move anything.

## 1. What is on this computer

- Read `~/.email-studio/location.json` if it exists: `app` is the installed app folder, `studio` the person's studio,
  `version` the version that last ran. No file means Email Studio was never installed here.
- The latest version: `curl -fsSL https://api.github.com/repos/dieginmachin/email-studio-desktop/releases/latest`
  (its `tag_name`, e.g. `v1.2.2`, and the `.zip` asset).

Say in one line what you found: "Not installed yet", "You have 1.2.1, the latest is 1.2.2", or "You're on the latest
(1.2.2)". If they're on the latest and asked to open it, go to step 4.

## 2. Download and unzip (no questions needed)

macOS or Linux:
```bash
EMAIL_STUDIO_NO_INSTALL=1 bash -c "$(curl -fsSL https://raw.githubusercontent.com/dieginmachin/email-studio-desktop/main/get.sh)"
```
Windows (PowerShell):
```powershell
$env:EMAIL_STUDIO_NO_INSTALL='1'; irm https://raw.githubusercontent.com/dieginmachin/email-studio-desktop/main/get.ps1 | iex
```
It unzips into `~/email-studio/Email-Studio-v<version>/` and prints `READY <app folder>`. An older version's folder
stays where it is.

## 3. Run the installer in its own window

The installer has steps the person does themselves (signing in to Claude, pressing Allow for Figma in the browser),
so open it where they can see it rather than running it in this session:

- macOS: `open "<app folder>/Install Email Studio.command"`
- Windows: `start "" "<app folder>\Install Email Studio.bat"`
- Linux: tell them to run `./install.sh` in `<app folder>`.

Tell them, briefly: a window opens with 6 steps (about 3 to 8 minutes, no administrator password). Steps already done
are skipped: Claude Code is already here, and they may already be signed in. At the Figma step their browser opens:
press **Allow**. When it finishes, Email Studio opens in the browser. Updating keeps their brands, emails and settings.
Never type passwords, keys or codes for them.

## 4. Open it

If it's installed and up to date: on macOS open `<app folder>/Start Email Studio.command` (or the Email Studio app
in Applications if they have one); on Windows `Start Email Studio.bat`. It opens at http://localhost:4545.

## If something fails

The installer writes `install.log` in the app folder: read its last lines and explain the fix in plain words. It can
be run again at any time; finished steps are skipped. Release notes for every version:
https://github.com/dieginmachin/email-studio-desktop/releases
