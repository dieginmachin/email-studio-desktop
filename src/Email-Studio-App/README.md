# Email Studio: the app

One installer sets everything up and opens the **Email Studio** in your browser. It reads the email briefs on your
Asana, ClickUp or Monday board and builds each email in your Figma file, **only from emails the brand already approved**.
You review and approve every one. It never posts, comments or sends anything for you.

The full guide is next to this folder: **Email-Studio-Guide.html**, and inside the app under **Help**, where you can
also ask questions and watch guided tours. This page is the short version.

## What you need

- **macOS 13+** (Apple silicon or Intel), **Windows 10/11 64-bit**, or **Linux x86-64**. About 800 MB free.
- A **Claude Pro, Max or Team plan** (or an Anthropic Console account). The free plan doesn't include Claude Code.
- **Figma**, signed in with an account that can **edit** the brand's file of approved emails.
- **Asana, ClickUp or Monday**, where the email briefs live (optional: briefs can also come in by link or text).
- Optional: a **Klaviyo read-only key**, to see your templates, flows and campaigns in References.
- Your email plugin in Figma (Emailify or similar): you still set links and export with it.

## Install

Unzip somewhere permanent, ideally a path without spaces: `~/email-studio` or `C:\Users\you\email-studio`
(not inside OneDrive, and not left in Downloads). Your studio folder will live inside it.

**Mac:** double-click **Install Email Studio.command**. If macOS says it's from an unidentified developer:
right-click it → **Open** → **Open**. Next time: **Start Email Studio.command**.

**Windows:** double-click **Install Email Studio.bat**. If SmartScreen says "Windows protected your PC": **More info →
Run anyway** (the scripts are plain text; you can read them first). Next time: **Start Email Studio.bat**.

**Linux:** `./install.sh`, next time `./start-email-studio.sh`.

| Step | What happens | Where |
|---|---|---|
| 1 | Checks your system, disk space and internet | — |
| 2 | **Node.js 22**, only if you don't already have Node 20+, verified with nodejs.org's SHA-256 checksums | this folder, `.runtime/` |
| 3 | **Claude Code**, with Anthropic's official installer | your home folder (`~/.local/bin`) |
| 4 | You **sign in to Claude** yourself, in your browser | — |
| 5 | Adds **Figma's official connection** (mcp.figma.com) to Claude Code; you press Allow in your browser | Claude Code's settings |
| 6 | Creates your **studio** folder and the **Start Email Studio** launcher, opens the app | this folder |

No administrator password, nothing system-wide. Run it again any time: finished steps are skipped. Everything is in
`install.log`.

## First run (about 5 minutes, in the app)

The app opens on a setup that walks you through: your name → Claude (signed in?) → Figma (connected? optional
Figma token for free previews and checks) → your board (a personal access token for Asana, ClickUp or Monday) → Klaviyo (optional, a read-only key) → your first
brand (board project or list, the field that says "ready", the Figma file) → **Learn the brand** (the studio studies
every approved email and the client's latest rules) → how it runs (review or autopilot, automation).

## A week

1. **This week** → **Sync board** (free) → **Plan this week**. The plan picks an approved precedent for every ready
   brief and lists questions for the client (copy them and send them yourself).
2. **Build** the planned emails. Each one lands in your Figma file on the page `🤖 Email Studio · <Brand>`, section
   `🟡 In review`, with a "Why this design" card. The reviewer then checks its copy word for word against the brief and
   every client comment (task comments and replies, Figma comments, messages you paste).
3. **References** shows every design the studio can work from (your brands, other Figma files, Klaviyo templates, saved
   pictures) and what each one lets you make. Remix them, present them, or open a reference's dossier.
4. **Review** each one: **Approve** (it moves to `✅ Approved`) or **Request changes** (a new version; the old one moves
   to `🗄 Superseded`).
5. In Figma, set the links with your email plugin and export. Tick the two checks in the review panel.

## Where your files are

| What | Where |
|---|---|
| Your studio (rules, brands, emails, history) | `studio/`: in your home folder under `Email Studio/` (installs before v1.1.1: next to the app). Settings → **Open studio folder** shows it. |
| A brand's rule book, library, plans, emails | `studio/brands/<brand>/` |
| Connection tokens (only on this computer; Claude can't read them) | `studio/secrets/` |
| Every agent's full log | `studio/logs/` |
| Settings and job history | `studio/data/` |
| References: sources, saved pictures, Klaviyo templates | `studio/references/` |

Back up `studio/` and you have everything. You can also open `studio/` in Claude Code and work by hand
(`/extract-brand`, `/sync-board`, `/plan-week`, `/build-email`, `/check-copy`, `/learn-brand`). The app and the chat share
the same folder, so work done in either shows up in both.

## Updating

Unzip the new version anywhere and start it. The app remembers where your studio is (per person, on this computer),
so it opens with your brands, rules, emails, settings and connections exactly as you left them: nothing to move. On
first start it refreshes the tools and skills (old copies kept in `studio/archive/`); `CLAUDE.md` stays as it is.
Coming from v1.0.x or v1.1.0 (one time only): move your `studio/` folder into the new app folder before you start it.
From then on it's remembered. Each person has their own studio and settings on their own computer; nothing personal
is in the app itself, so updating the app never changes them.

## Uninstall

Turn off Settings → "Start the studio when I log in" (if you turned it on), then delete this folder. Optionally remove
Claude Code (Anthropic's docs) and the Figma connection (`claude mcp remove figma -s user`).

## Privacy and safety

- The app listens only on your own computer (`127.0.0.1`) and refuses requests from other sites.
- It never asks for, stores or sends passwords. You sign in to Claude and Figma yourself.
- Tokens stay in `studio/secrets/` (readable only by your user). The agents are blocked from reading it.
- The agents can only use the studio's own tools: no `curl`, no `sudo`, no `git push`, no web browsing, and the board
  tools have no write commands at all. Nothing is ever posted or sent for you.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Installer stops with ✗ | Read the message and the lines of `install.log` it prints. Fix, run it again. |
| "Claude: not signed in" | Settings → Connections → Sign in (a Terminal window opens), or type `claude` in a terminal. |
| Figma "needs authentication" | Settings → Connections → Figma for Claude → Connect, then Test. |
| Claude bills an API key, not your plan | `ANTHROPIC_API_KEY` is set on your computer. Remove it, open a new terminal, sign in again. |
| Browser didn't open | Open the address the launcher window prints (usually `http://localhost:4545`). |
| A job failed | Activity shows why in one line; press Retry. The full log is in `studio/logs/`. |
| "usage limit" | Your Claude plan's limit: the job waits a minute and continues (twice). Otherwise wait for the reset and Retry. |

Licence: see `LICENSE.txt` next to this folder. Third-party tools are installed from their official sources under their
own licences: Node.js (MIT), Claude Code (Anthropic's terms), Figma's MCP server (Figma's terms).
