# 3 · Setup: connections and your first brand

The first time the app opens, a setup walks you through seven short screens. You can run it again any time from
Settings → Setup, and change every answer in Settings or Brands.

## Claude
The app checks that Claude Code is installed and signed in, and shows your plan. If you aren't signed in, **Sign in**
opens a Terminal window and your browser on claude.ai. If it warns that `ANTHROPIC_API_KEY` is set, Claude Code may
bill that API key instead of your plan: remove it from your shell profile if that's not what you want.

## Figma
Two separate connections:

1. **Figma for Claude (required).** This is Figma's official connection for Claude Code. It lets the agents clone and
   edit frames in your files. **Connect Figma** adds it and opens your browser; sign in with the account that can edit
   your brands' files and press **Allow**. **Test from the studio** runs a tiny check (about a cent of usage) from
   the same kind of session the builds use.
2. **Figma token (optional, recommended).** A personal access token lets the app show email previews and run the
   gate's checks with plain code, for free, and lets the reviewer read the client's **Figma comments** on each email.
   In Figma: your avatar → **Settings → Security → Personal access tokens → Generate new token**, with the scopes
   **File content: Read-only**, **File comments: Read-only** and **Current user: Read**. (A token made before v1.1
   without the comments scope still works for everything else: make a new one to read Figma comments.)

## Your board
Pick **Asana**, **ClickUp** or **Monday** and paste a personal access token:
- **Asana:** open `app.asana.com/0/my-apps` → **Create new token**.
- **ClickUp:** your avatar → **Settings → Apps → API Token → Generate**. It starts with `pk_`.
- **Monday:** your avatar (top right) → **Developers → My access tokens → Show**, and copy it. Admins also find it under
  **Administration → Connections → API**. The token is yours: the studio sees the boards you can see.

The app checks the token and shows whose it is. It only ever *reads* the board: the studio's board tools have no
write commands at all.

## Doing the setup again
**Settings → Setup → Run setup again** walks through every step once more (Claude, Figma, your board, Klaviyo, a brand).
Nothing is lost: your brands, rules and connections stay as they are, and every step can be skipped.

## Klaviyo (optional)
A read-only Klaviyo key brings your templates into **References** and counts your flows and campaigns. The studio
never writes to Klaviyo. Steps in chapter 12.

**No project tool, or not ready to connect it?** Press **Skip: I'll add briefs by link or text**. In the brand form, tick
**No board for this brand yet**. Briefs then come in with **＋ Add briefs** (chapter 5), and you can connect a board any time.

## Your first brand
| Field | What to enter |
|---|---|
| Brand name, short code | The code goes into frame names: `261118 (NW) Winter Layers` |
| Website | The source for product names, prices and photos |
| Board | Workspace → the project (Asana), list (ClickUp) or board (Monday) with this brand's email briefs |
| Which field says a brief is ready | A status field is best. Briefs often sit in the wrong column, so the studio reads the field, not the column. On Monday, pick the status column (the group an item sits in works too). |
| Ready / needs edits / done | Pick the field's values for each. "Needs edits" means "use template X with these changes". |
| Figma file | The link to this year's file with the brand's approved emails, then the page that holds them |
| Allowed fonts (optional) | The gate fails any other font outside the header and footer. You can leave it empty; the Learn step fills it in when the client has a font rule. |

## Learn the brand
The last step before your first week. See chapter 4.

## How it runs
- **Review mode** (recommended to start): the studio plans the week, you read the plan and press Build.
- **Autopilot**: ready briefs are built as soon as they're planned.

Either way, **every email waits for your approval**. Automation (chapter 7) is off until you switch it on.
