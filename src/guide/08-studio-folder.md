# 8 · The studio folder (and working by hand)

Everything the studio knows is plain files in `Email-Studio-App/studio/`:

```
studio/
  CLAUDE.md                      the constitution every agent reads
  .claude/skills/                intake · library · plan · build (+ figma-recipes.md) · preflight · review
  .claude/commands/              /extract-brand · /sync-board · /plan-week · /build-email · /check-copy · /learn-brand
  .claude/settings.json          what agents may and may not do
  mcp.json                       the Figma connection the builds use
  tools/                         pm.mjs · products.mjs · figma.mjs · preflight.mjs · board.mjs
  brands/<brand>/
    brand.json                   connections: board, status field, Figma file and pages, fonts
    BRAND.md                     the rule book
    library.json · ledger.json   the digest and the send log
    board.json                   the synced board
    weeks/<monday>.json          week plans
    emails/<id>/                 BRIEF.md · PLAN.md · build.json · DECISION.md · preflight.json · REPORT.md · REVISIONS.md
  data/                          settings, job history, reviews
  logs/                          every agent session, in full
  secrets/                       connection tokens (agents can't read this)
```

## By hand in Claude Code
Open a terminal in `studio/` and run `claude`. The first time, Claude Code asks whether you trust this folder: say yes,
so the studio's own permissions apply (its tools run without asking, `secrets/` stays closed). The same rules and skills apply:

```
/extract-brand Northwind https://northwind.com https://www.figma.com/design/AbC123/Northwind-Emails
/sync-board northwind
/plan-week northwind 2026-11-16
/build-email northwind 1203456789
/check-copy northwind 1203456789
/learn-brand northwind
```

| Command | What it does (the same as in the app) |
|---|---|
| `/extract-brand <name> <website> <figma link…> [board link]` | Sets up a new brand from its approved emails and website: rule book + library (Extract a brand) |
| `/sync-board [brand]` | Reads the board(s): open briefs, newly ready, blocked, designer hand-ins (Sync boards). Free |
| `/plan-week <brand> [monday]` | Picks a precedent for each ready brief (Plan this week) |
| `/build-email <brand> <task>` | Builds one email in Figma, then the checks (Build) |
| `/check-copy <brand> <email>` | The Bouncer: copy against the brief and every client comment (Check copy) |
| `/learn-brand <brand>` | Studies an existing brand again: library + rules (Learn the brand) |

The chat and the app share this folder, so whatever you do in chat shows up in the app, and the other way round.
Nothing is posted to a board or a client from the chat either.

## The tools (any terminal, inside `studio/`)
| Command | What |
|---|---|
| `node tools/pm.mjs week <brand> --week YYYY-MM-DD` | Briefs due that week, with readiness |
| `node tools/pm.mjs task <brand> <id>` | One brief, parsed into slots |
| `node tools/pm.mjs recent <brand> --days 30` | Recent tasks with their comments (rules sweep) |
| `node tools/products.mjs <url> …` | Name, price, variant image and colour from the website |
| `node tools/figma.mjs frames <brand>` | Email frames on the brand's page (needs the Figma token) |
| `node tools/preflight.mjs <brand> <id>` | The gate on a built email |
| `node tools/board.mjs <brand>` | Sync the board |
| `node tools/comments.mjs <brand> <id>` | Every client comment on one email: task comments and replies, Figma comments, pasted messages |
| `node tools/copy.mjs fetch <brand> <id> <url>` | Save a copy doc as text (public Google Doc, ClickUp doc, Word, text) |
| `node tools/copy.mjs extract <brand> <id> <file>` | The copy doc, line by line, with sections and labels |
| `node tools/copy.mjs bounce <brand> <id>` | The copy check: the email vs the brief and the client's changes |

Back up `studio/` and you have everything.
