# 11 · Everything Email Studio does (v{{VERSION}})

All of Email Studio on one page: who does the work, the steps an email goes through, the rules it follows, what it
learned from real client work, and what you get at the end.

## The team inside the studio
Each job is one Claude run inside your `studio/` folder. It's given only the tools it needs and has no access to your
passwords or tokens.

| Role | Job in the app | What it does |
|---|---|---|
| **Librarian** | Learn / Extract a brand | Reads the brand's approved emails in Figma and its website, then writes the rule book (`BRAND.md`): identity, voice, colours and type by role, row families, imagery, concepts to remix, openings used lately, hard and soft rules with where each was seen. It also writes the library the maker builds from. |
| **Sorter** | Sync boards (no AI) | Reads Asana, ClickUp or Monday with plain code. Sorts every brief by its status field, reads linked docs, pulls every attached file, and flags what's missing. |
| **Sorter** | Add briefs, Fit to the studio brief | Takes briefs from a board, task or doc link, or pasted text (no board needed). A brief it can't read as it is, or a whole plan of emails, is laid out in the studio brief, copy word for word, one brief per email. |
| **Planner** | Plan a week | Picks the approved email each brief is built from and says why, varies openings and modules between sends, and lists the questions for the client. |
| **Maker** | Build / Remix | Clones the approved email in Figma and builds the new one: brief copy word for word, real product photos from the website, a concept remixed from the brand's own campaigns and ads, AI images only when the brief describes a picture nothing else shows. |
| **Librarian** | References | Keeps one board of every design you can work from (your brands, other Figma files, Klaviyo templates, saved pictures), tags new pictures by kind and pattern, writes presentations and reference dossiers. |
| **Gate** | Preflight (no AI) | Measures the real frame: fonts, foreign images, copy not in the brief, product names, prices, the footer, row labels, fallback fonts. |
| **Bouncer** | Review (copy) | Reads every client comment (board, Figma, pasted Slack or email), lays the newest changes over the brief, and checks every word on the email: **ADMIT**, **ADMIT WITH PATCHES** or **BOUNCE**. |
| **Reviewer** | Review (design) | Pins findings on the email (Fix it, Leave as is, Send to Pedro, Write my own) and keeps the timeline of every decision. |
| **You** | Approve | The creative director. Nothing goes out without your OK. |

## How an email moves through the studio
**Brief → Assets → Design → Build → Bouncer → Reviewer → Approved → Library**

1. **Brief.** Synced from your board, including linked docs, linked tasks and the same email on other boards.
2. **Assets.** Every file the client attached, plus the website's product photos (the linked colour first). Files over
   Figma's 10 MB limit get a copy that fits.
3. **Design.** Find a design: three suggestions from the brand's approved emails with previews, or paste any Figma link.
4. **Build.** A new frame on `🤖 Email Studio · <Brand>` in your internal file, never in a client's file. It comes with
   a dossier (below).
5. **Bouncer.** Copy checked live against the brief and every client comment.
6. **Reviewer.** Your calls, pinned on the email. Send changes makes the next version; Approve locks it.
7. **Approved.** Moved to ✅ Approved with a checklist to go through before export.
8. **Library.** When the client's final OK reaches the board, the email becomes a template and is split into parts
   (headers, heroes, grids, text + CTA, footers) for future builds.

Designers' hand-ins work too: a task moved to "internal review" is found, checked by the Bouncer against the brief,
and waits for your review. Send to designer posts your exact comment on the task, and only when you click it.

## Skills (the method, in `studio/.claude/skills/`)
| Skill | Use it for |
|---|---|
| `intake` | Reading briefs and sorting them by readiness |
| `library` | Learning a brand: library digest, rules sweep, concepts to remix |
| `plan` | The week plan and precedent picks (rotation rules) |
| `build` | Build and remix in Figma, with `design-rules.md` (the creative director's rules) and `figma-recipes.md` |
| `preflight` | The gate, the by-eye checks, row labels, the verdict |
| `copy-check` | The Bouncer |
| `review` | Approvals into Figma, keeping the brand page tidy |

**Chat commands in Claude Code** (same studio folder as the app): `/extract-brand`, `/learn-brand`, `/sync-board`,
`/plan-week`, `/build-email`, `/check-copy`.

## The creative director's rules (learned from real client work)
These came from corrections made on more than one brand. They're in `build/design-rules.md` and every build and
preflight follows them:
- **Concept first, no plain layouts.** Each email takes one visual idea from the brand's own campaigns and ads,
  rebuilt from its approved parts, and the dossier says where it came from.
- **Vary between sends.** The opening and modules differ from the last sends unless the brief names a template.
- **Lists and stats get real layouts.** Pills, icon rows, tiles or numbered steps instead of plain bullets, with 2–3
  options compared on an exploration board. Feature and stat blocks get one image per item and varied card layouts.
  Products named in running text become a listicle or product grid.
- **Heroes and rhythm.** Model heroes cropped head to waist, no empty band under the hero, a tight ending, 40 px under
  content rows, full-width rows, the body CTA inside the letter column.
- **Colour and dynamic content.** Buttons follow their section's colours. Countdowns go on a plain background under
  their button. The year is always current.
- **Layers that export cleanly.** Row › Column › live Text / Image / Button, no wrappers or absolutely positioned
  layers, so a word change or a new language never breaks the layout and the email plugin reads it right.
- **AI images that match the brand.** The prompt is based on 4–8 of the brand's past photos (models, scenery, colour
  grade), with the past photos and the result side by side.
- **Every change is a version.** It never overwrites an earlier version. Your own edits are logged, and a pattern seen
  in two or more emails becomes a brand rule.

## The rules it never breaks
Every word comes from the brief or the product page. The website wins on names, prices and photos. It builds only from
the brand's approved emails and their parts. The footer is never touched. It never builds in a client file. It never
posts, sends, schedules or touches your ESP. It never reads your secrets.

## What you get for each email
- **The email in Figma**, versioned (`v1`, `v2`…), on the brand's one studio page, every language side by side.
- **The dossier** beside it: brand, date, segment and status. It includes the brief panel (subject, preview, products,
  issues found in the brief), the copy brief word for word, and links to the task and doc. It also has "Why this
  design" (precedent, concept, what changed and why, client feedback applied, preflight, next actions and who does
  them, decisions you need to make) and an exploration board when options were compared.
- **A verdict**: NOT READY, UNVERIFIED, READY WITH SUBSTITUTIONS or READY. A fresh build is never more than UNVERIFIED
  until a person checks the links and export.
- **The copy report** from the Bouncer, line by line.
- **Files in `brands/<brand>/emails/<id>/`**: BRIEF.md, PLAN.md, build.json, DECISION.md, preflight.json, REPORT.md,
  comments.json, REVISIONS.md, review/.

## In the app
Studio (a calendar of every brand's emails with the 8-step track), Tasks (list, board or month calendar), Brands &
library (a zoomable map of every template and part), Requests (ask in your own words: "connect a brand to its ClickUp
list", "sync and tell me what designers handed in"), References (every design you can work from, with remix,
presentations and dossiers: chapter 12), a Help center (ask, guided tours on the real screens, this guide), Build & review with zoom and pinned calls, and an Approved tab
with the checklist to go through before export.

## Before export (always a person)
Links set in the email plugin, required link parameters, mobile stacking, dark mode, Gmail clipping, alt text, fallback
fonts swapped back with Figma's Replace fonts, AI images OK'd by the client.

## Coming next
- **Checked HTML export**: a separate step that tests links, mobile and dark mode before anything reaches Klaviyo.
  (Klaviyo is connected read-only since v1.2: chapter 12.)
- An updater and shared-repository setup for teams.
