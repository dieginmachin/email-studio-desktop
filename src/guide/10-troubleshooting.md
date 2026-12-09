# 10 · Troubleshooting

## Ask the Help center first
**Help** (bottom of the menu) answers questions from this guide. Type the symptom in your own words: the matching parts
of the guide show as you type, and Claude writes a short answer with the steps, a tour to watch when there is one, and
the page to open. It reads only the guide. For a question about your own emails, brands or jobs ("why is this brief
blocked?"), ask the studio's Claude with ⌘K: that one can look at them.

| Symptom | Fix |
|---|---|
| The installer stops with ✗ | Read its message and the last lines of `install.log`. Fix it and run the installer again: finished steps are skipped. |
| Mac: "Apple could not verify… is free of malware" | Click **Done** (never Move to Trash). Open **System Settings → Privacy & Security**, scroll to Security, click **Open Anyway**, then **Open Anyway** again and your Mac password. Once only. Already in the Trash? Open the Trash, right-click the file → **Put Back**. |
| "The brief isn't ready" (no subject line, no send date…) | Open the card's Brief tab: **Fit to the studio brief** lays it out in the studio's format (copy word for word). Or fix the task or its doc and **Read it again**. Chapter 5 shows the format. |
| "Doc not opened" on a brief | A Google Doc must be shared as "anyone with the link can view"; a ClickUp or Monday doc needs that tool's token. |
| Windows: "Windows protected your PC" | More info → Run anyway. |
| The browser didn't open | Open the address the launcher window prints (usually `http://localhost:4545`). |
| "Claude: not signed in" | Settings → Connections → Sign in. Or open a terminal, type `claude` and follow it. |
| It bills an API key, not my plan | `ANTHROPIC_API_KEY` is set. Remove it from your shell profile, open a new terminal, sign in again. |
| Figma "needs authentication" | Settings → Connections → Figma for Claude → Connect; press Allow in the browser; then Test. |
| Figma test fails with "permission" | The Figma account you allowed can't edit the brand's file. Ask for edit access, or Connect again with the right account. |
| "Asana/ClickUp didn't accept that token" | Copy the whole token again. Tokens can be revoked: make a new one. |
| A brief shows "Not ready yet" but it is ready | Brands → the brand → the "ready" values: add the value the brief's status field has. |
| A build is BLOCKED | Its report lists what's missing in the brief. Fix the brief on the board, Sync, Build again. |
| A job failed | Activity shows why in one line. Retry. Full logs are in `studio/logs/`. |
| "usage limit" | The job waits a minute and continues (twice). Otherwise wait for your plan to reset, then Retry. |
| The studio was closed mid-job | The job shows "stopped". Retry. |
| No previews | Add the optional Figma token (Settings → Connections). |
| Start at login stopped working | You moved the folder: turn the setting off and on again. |

Still stuck? Email the support address in START-HERE with your OS, what you did, and `install.log` (or the job's log
from `studio/logs/`).
