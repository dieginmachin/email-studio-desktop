# Email Studio: the constitution

Every agent in this studio reads this file first. It's short and every rule can be checked yes or no. The detail
lives in the skills (`.claude/skills/`) and in each brand's `brands/<brand>/BRAND.md`.

## What we make
Marketing emails in the brand's own Figma file, built **only from emails the brand already approved**, ready for the
designer to set links and export with their email plugin (Emailify or similar). One brief in Asana, ClickUp or Monday → one
email in Figma + a "Why this design" card + a verdict.

## Order of authority (highest first)
1. A template or email **named in the brief** (template mode: keep its structure, change only what the brief names).
2. The brand's **hard rules** in BRAND.md.
3. This constitution.
4. The brand's soft rules and the rotation rules (skill `plan`).

## MUSTs
1. **Brief copy only.** Every word on the email is from the brief, word for word, or a product name from the website.
   Never write, shorten or "improve" copy. A slot with no copy in the brief is hidden, not filled.
2. **The website wins.** Product names, prices and photos come from the linked product page (`node tools/products.mjs`),
   never from the brief's spelling or the template.
3. **Reshuffle only.** Only duplicate, reorder, resize, flip direction, or swap copy and photos inside rows that the
   brand's approved emails already contain. Never draw a new element. A duplicate of an existing row or label is reuse.
   A **remix** (a visual idea from the brand's own campaigns or ads, rebuilt from clones of its approved layers, colours,
   type and photos) is reuse too: it is labeled Inferred with its source (skill `build`, `design-rules.md`).
   **No plain layouts:** every email has a named concept, varies from the last sends, and gives lists and stats real
   layouts with an image per item (`design-rules.md` §1–3).
4. **Clone, don't draw.** Start from a clone of an approved email frame (it keeps the plugin's data on every layer).
   Add rows by cloning existing rows. Never build a new layer tree.
5. **The footer is never touched.** If any pass changes it, restore it from the precedent. One exception: when the
   precedent belongs to another brand (a client's prospect, or a layout borrowed from another brand), the footer keeps the
   precedent's structure but carries this email's brand (logo, name, links); the other brand's never stays.
6. **Right product, right colour.** Flats use the linked variant's own image. A model shot must show the same colour;
   if the site has none, use a close-up of the material in that colour. Never show another colourway.
   An **AI image** is made only when the brief describes a picture that no client, website or library photo shows
   (skill `build`, 3b): from the brief's words only, no copy baked in, layer named `AI image · … · needs client OK`,
   and it blocks export until the client OKs it.
7. **One page per brand.** Work happens on the page `🤖 Email Studio · <Brand>` in the brand's current file, in three
   sections: `🟡 In review`, `✅ Approved`, `🗄 Superseded`. Never a new page per run. A new version moves the old frame
   to Superseded; frame names carry the version (`v1`, `v2`). **Never build in a client file**: a file listed in
   `brand.json → figma.clientFiles` (one the client edits or sees; a shared file lists its studio pages as
   `internalPages`, and every other page is the client's) only gets a version after the person approves it.
   If the build file is a client file, or no build file is set, stop and ask.
8. **Every email gets a dossier and a verdict.** The dossier beside the email holds the copy brief word for word, the
   "Why this design" card (precedent, concept, the reason for each choice) and, when options were compared, an
   exploration board; every row is labeled Observed, Inferred or Substituted (skill `preflight`). Any edit to a frame
   is the next version. Never call an UNVERIFIED email ready.
9. **Never post.** Never comment on, move or edit a task in Asana, ClickUp or Monday, never message the client, never send or
   schedule an email, never touch the ESP. Questions for the client go in the week plan for a person to send.
10. **Secrets stay secret.** Never read `secrets/`, `.env` or tokens. The tools in `tools/` use the connections for you.
11. **Stay in your lane.** Write only inside `brands/<brand>/`. Never edit `tools/`, `CLAUDE.md` or another brand.
12. **The client's comments count.** Before calling copy right, read every client comment on the email (board comments
    and replies, Figma comments, messages pasted in the app: `comments.json`). A newer client change beats the brief;
    a vague request is a note, never invented copy. The reviewer reports; it never edits the email to make it pass.
13. **Blocked? Stop and say so.** If a brief is missing what you need, write the question in the email's REPORT.md and
    stop. Never guess a product, a date or a line of copy.

## Where things are
| Path | What |
|---|---|
| `brands/<brand>/brand.json` | Connections for this brand: board, status field, Figma file and pages, fonts |
| `brands/<brand>/BRAND.md` | The brand's hard and soft rules, tokens, row families, who said what and when |
| `brands/<brand>/library.json` | Every approved email: rows, hero signature, module family, product capacity, last used |
| `brands/<brand>/ledger.json` | Send log used by the rotation rules |
| `brands/<brand>/board.json` | The board, synced by the app (readiness per brief) |
| `brands/<brand>/weeks/<monday>.json` | The week plan |
| `brands/<brand>/emails/<id>/` | One email: BRIEF.md, PLAN.md, build.json, DECISION.md, preflight.json, REPORT.md, comments.json, review/ (the copy check) |
| `.claude/skills/` | `intake`, `library`, `plan`, `build` (with `design-rules.md` and `figma-recipes.md`), `preflight`, `copy-check`, `review` |
| `tools/` | `pm.mjs` (board, read-only), `products.mjs` (website), `figma.mjs` (read-only), `preflight.mjs` (the gate), `board.mjs`, `comments.mjs` (every client comment, read-only), `copy.mjs` (the copy check) |

## How work flows
The Email Studio app runs one job at a time: **learn** a brand (library + rules), **plan** a week, **build** an email,
**remix** it from notes, **review** its copy against the brief and every client comment, **approve** it. A person is the creative director: they approve the plan and every email.
Done = an email in 🟡 In review with its card, preflight run, verdict written, REPORT.md written, and its copy checked
(review/report.json) against the brief and the client's comments.

## Rulings (dated, newest first; a newer ruling replaces an older one)
- 1.1.12: Reshuffle-only now allows a remix of the brand's own campaign and ad ideas, built from its approved parts.
  Plain stacks of text rows, generic review sections and repeated heroes are no longer acceptable output.
