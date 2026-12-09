---
name: copy-check
description: The reviewer's copy step (the Copy Bouncer). Check a built email against the copy brief on its task, word for word, with the client's later comments (board, Figma, pasted Slack or email) layered on top as patches, newest wins. Stamps ADMIT, ADMIT WITH PATCHES or BOUNCE. Use for review jobs, "check the copy", "did they change anything in the comments".
---

# Copy check
Nothing gets into the email without being on the list. The list is the copy brief, word for word.

**Sources of truth, in this order**
1. **The literal brief**: the copy on the task or the copy doc it links to. Extracted verbatim and never edited.
2. **Client patches**: later client messages (board comments and replies, Figma comments, messages pasted in the app)
   that change copy or give design notes. A newer patch beats an older one; a patch beats the brief.
3. **Product pages**: only product names and prices from the linked product pages (`products.json`).
Everything else on the email is **not in the brief** and bounces. You report; you never rewrite copy or fix the email.

Run folder: `brands/<brand>/emails/<id>/review/`. The app already wrote `comments.json` (every comment, oldest first,
with `checked` and `notChecked` channels) and, with a Figma token, `review/design.json` (every text on the frame).

## 1 · Find the copy (open every asset)
A brief whose notes start with `--- Studio brief (fitted) ---` carries a layout aid made by the fit job: check the copy
against the client's own text under `--- Original brief ---` (extract the brief lines from there, never from both).

Read `task.json` (the description, attachments, subtasks) and `BRIEF.md` if the plan made one. The copy is either in the
task description or in a doc it links to or attaches (Google Doc, ClickUp doc, PDF, Word). You have no web access:
`node tools/copy.mjs fetch <brand> <id> <url>` downloads it (public Google Docs, ClickUp docs, task attachments; Word
becomes text) into `review/copy.md` or `copy.txt`. Copy in the task description itself: save it **exactly** (keep typos,
caps, punctuation, line breaks; markdown tables are fine) as `review/copy.md`. A PDF (saved as `review/source.pdf`), a
scanned page or an image: read it and transcribe it exactly into `review/copy.txt`. A doc you cannot open:
say so in `notChecked` and use the task description; if there is no copy anywhere, stop with verdict UNVERIFIED.
Then: `node tools/copy.mjs extract <brand> <id> brands/<brand>/emails/<id>/review/copy.md --label "<where it came from>"`.
Open `review/brief.json` and compare a few lines with the source. If a line is wrong, fix the saved text, never the brief.

## 2 · Patches from the comments
Read `comments.json`. Keep only messages from the client or someone BRAND.md allows to change copy. Write
`review/patches.json`:
```json
{"meta":{"checked_channels":["ClickUp comments + replies","Figma comments"],"not_opened":[]},
 "patches":[
  {"id":"P1","kind":"replace","target":"B6","from":"Shop the sale","to":"Shop the Winter Sale","source":"ClickUp","author":"…","at":"ISO","quote":"exact words"},
  {"id":"P2","kind":"add","section":"HERO","after":"B5","to":"Use code LAYERS30 at checkout.","source":"Figma","author":"…","at":"ISO","quote":"…"},
  {"id":"P3","kind":"remove","target":"B14","source":"Pasted · Slack","author":"…","at":"ISO","quote":"…"},
  {"id":"P4","kind":"note","text":"Headline bigger","verified":null,"source":"Figma","author":"…","at":"ISO","quote":"…"}],
 "sources":[{"label":"Product page","texts":["Product Name","$189"]}],
 "accepted":[], "brief_notes":{}, "missing_checked":{}}
```
- `to` is the client's exact words. A vague request ("make it punchier") is a `note`, never invented copy.
- A later message that cancels a patch: set `"status":"superseded"` with `why` on the old one.
- `sources`: the names and prices from `products.json`.
- `accepted`: deviations a person already accepted in the app for this email (in `review/accepted.json`): copy them in.
- Design notes (patches with kind `note`, and the brief's own design instructions): look at the email
  (`get_screenshot`) and set `verified` true or false; for the brief's instructions write `"brief_notes": {"B5": {"verified": true, "why": "…"}}`.

## 3 · The design's texts
If `review/design.json` is missing (no Figma token), read every visible text layer of the frame with the Figma MCP,
row by row, and write the same shape: `{frame:{id,name,fileKey,w,h}, rows:[{id,index,name,skip,images,texts:[{id,chars,textCase}]}]}`
(rows = the frame's top-level children; skip = footer, legal, logo, nav, social rows).

## 4 · Bounce
`node tools/copy.mjs bounce <brand> <id>` → `review/report.json`, the verdict and the findings.
- A brief line MISSING from every text layer but the row has images: look at the screenshot. If the copy is baked into
  the image, check it word for word and write `"missing_checked": {"B4": "baked into the hero image, matches"}`, then
  run bounce again.
- **BOUNCE**: anything altered, not in the brief, missing or partial. **ADMIT WITH PATCHES**: clean but relies on
  patches, product pages, accepted deviations, open notes or an order warning. **ADMIT**: the email is the brief.

## 5 · Write it down
`review/REVIEW.md`: the verdict, every blocking line (row, design text → brief text), the patches used with who and
where, the channels checked and not checked. Never edit the email to make it pass: the maker fixes it in a new version.
