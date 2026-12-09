---
name: build
description: Build or remix one email in Figma by cloning the approved precedent and its rows only (reorder, resize, flip, swap copy and photos), then write build.json, the decision card and REPORT.md. Use for "build", "remix", or a build/remix job from the app.
---

# Reshuffle build

Inputs: the email's folder `brands/<brand>/emails/<id>/` (BRIEF.md with slots; **match.json: the design to start from**,
chosen by the matcher from every brand in the studio, or by the person in pick.json; prospect.json when the client sends
for many brands: that brand's logo, colours and fonts), BRAND.md,
brand.json (file, pages, sections). Figma work uses the Figma MCP. **Before your first `use_figma` call, read the MCP
resource `skill://figma/figma-use/SKILL.md`** (the Figma server's own rules for its Plugin API sandbox). Recipes for
this studio are in `figma-recipes.md` next to this file. **Read `design-rules.md` (next to this file) before you
build**: concept first, vary between sends, list and stat layouts, hero crop and rhythm, layers, AI images, the
dossier. Build one email per `use_figma` call: big calls fail with intermittent server errors.

## 0. Where to work
- File: `brand.json → figma.fileKey`. If it's empty or listed in `figma.clientFiles`, stop and ask: never build in a
  client file (a version goes there only after the person approves it). A shared file is listed as
  `{"fileKey": "...", "internalPages": ["<pageId>"]}`: build only on those pages; every other page is the client's. Page: `figma.studioPageId` (`🤖 Email Studio · <Brand>`). If it doesn't exist yet,
  create it once with the three sections (recipe 1) and write their ids back into brand.json.
- Rows can't be copied between files. A precedent from another file (last year's, or any place in `figma.sources`) is **rebuilt** inside this year's file from this
  year's approved rows (hero compositions live inside one image layer: rebuild them layer by layer there).

## 0b. The starting design is already chosen
Every email starts from one of the studio's own designs: never from a blank frame and never from a layout you invent.
`match.json → chosen` is it (with `candidates` 2 and 3 as fallbacks when it truly can't hold the brief). When it comes
from another brand, take only its structure (rows, order, proportions, module types) and dress it in this email's own
brand: BRAND.md, or prospect.json for a client's prospect. Its colours, fonts, logo, photos and copy never come along.
From another file: recipe 2b. Name what you started from in build.json → precedent and in DECISION.md.

## 1. Clone
Clone the precedent frame into `🟡 In review` (recipe 2). Name it `YYMMDD (CODE) Title · v1` (from the send date and
the brief's title). Delete rows the precedent has hidden. To add rows, clone existing rows of this email or of another
approved email in the same file. Never draw a new row.

## 2. Copy (brief only)
Replace text in place, slot by slot, from BRIEF.md (recipe 3). Load every font on the layer first. For mixed-style
lockups (two weights in one line), replace word by word so the styles stay. Product names come from
`node tools/products.mjs <links...>`, never from the brief's spelling. Hide any slot with no copy.
Fonts: obey BRAND.md. If a font is missing on this machine, replace the text layer with a clone of an approved text layer
that uses the allowed font, never a new text layer. If `brand.json → fonts.fallbacks` names a fallback (`{"<brand font>": "<fallback>"}`), use that one for the whole run
(never two fallbacks for the same font) and tag every fallback layer `font: <brand font> (fallback <x>)`, so Replace
fonts finds it before export. An untagged fallback layer fails preflight.

## 3. Photos (the website wins)
For each product: `node tools/products.mjs <link>` → `variantImage` for the flat; for the model shot pick an image whose
alt text or position shows the same colour; if none, a close-up of the material in that colour (Substituted).
Order of photos: 1. the task's own files in `assets/` (`assets/index.json`): the client attached them, so use every image
they attached where the brief or its doc says (a hero, "model 3 use different image attached"…); use the `forFigma` copy
when there is one; an `ai: true` file only with the client's OK on record (else leave it out and say so). 2. the website's
photos in `images/` (`images/index.json`: product, colour, file; `-variant` files are the linked colour's own photos).
3. A specific image the brief asks for that is in neither (a showroom, a store, the founder, an event): search before substituting. First the client's own site, every page that could show it (stores/locations, about, contact), reading CSS `background-image` and `srcset` as well as `<img>` (a page's hero is often a background); then the web (maps and business listings, press). Name the layer with its source page and say it in REPORT.md. Substitute only when nothing real exists, and label it Substituted.
An attached file you didn't use: say why in REPORT.md. A file that couldn't be downloaded (`error` in the index): list it
under blockers. Upload each image once: call the Figma MCP `upload_assets` (target the layers); it answers with one upload link per image.
Send the files with `node tools/upload.mjs "<file>" "<upload link>" …` (never curl: it is blocked here). Record each
returned image hash in build.json → uploadedImages, and
reuse it. When a layer has stacked image fills, replace the whole fills array with one fill.
Crop model photos on the person: face and full garment in frame. Size flats to fill their tile.

### 3b. An AI image the brief asks for
Use it only when **all** of these are true:
- The brief, its doc or a client patch describes an image for a row: an "Image suggestion", a hero description, or a
  design note ("a family with the cargo bike in winter coats, soft winter sun").
- Nothing in steps 1–3 shows what it asks for. Check each concrete point: people, product, season, setting, mood.
- `brand.json → images.ai` is not `false`.

How:
1. **Prompt from the brief only.** Take the note's own words. Add the look from BRAND.md "## Imagery" (light, palette,
   people, setting, crop) and what repeats in 4–8 of the brand's past photos (models' age, look and styling, scenery,
   colour grade: `design-rules.md` §7) and the real product from products.json (its name, type and colour, described plainly). Then
   add the medium the note asks for ("photograph" for a lifestyle or hero shot, "flat illustration" for illustrated cards or icons) and "no text, no logos, no watermarks, no extra products". Never add a person, place or product
   the note doesn't ask for.
2. **Never bake copy into the picture.** Prices, stickers ("€250 korting"), headlines and badges stay live text or
   cloned badge layers from approved rows, placed over the image in the finishing pass.
3. **Make it in place.** Call the Figma MCP `generate_image` with `fileKey` = the build file and `nodeId` = the image
   layer of that row in your clone. This replaces the fill without resizing the layer. Set `width` and `height` to the
   layer's aspect ratio. Use `brand.json → images.model` if set, otherwise the default. Read the new fill's `imageHash`
   with use_figma.
4. **Look at it.** Take a `get_screenshot` of the row. If it misses a point of the note, or the product looks wrong
   (shape, colour, a second product), make it once more with a sharper prompt. At most `images.maxPerEmail` (default 2)
   calls per email in total. Still wrong: keep the best one and say what's off in REPORT.md.
5. **Mark it.**
   - Rename the layer `AI image · <brief line or note> · needs client OK`.
   - In build.json, add the hash to `uploadedImages` and add `{ "nodeId", "hash", "note", "prompt", "model" }` to `aiImages`.
   - Label the row `Substituted` with the note "AI image from the brief".
   - Add the blocker `AI image waiting for client OK: <row>`.
   - In the dossier's `next`, add `{ "who": "Client", "what": "OK the AI image in <row>" }`.
Never use an AI image for a product flat or for a photo the client attached or the website has. Those always win.

## 4. Finishing pass
- Walk `design-rules.md` §1–6 once more on the screenshot: a concept is visible, lists and stats have real layouts and
  an image per item, the hero is cropped short, the ending is tight, buttons match their section, timers sit on a plain
  ground, the year is current, the layer tree is Row › Column › content with live text.
- Hero title placed in the photo's open space, in the brand's past hero title treatment; aligned to the composition.
- A colour block, when used, takes a colour from the hero photo; dark grounds only per BRAND.md.
- Pair each flat with the lifestyle photo of the same product and colour in the same row when the module allows.
- Hide template leftovers: colour swatch strips, unused badges, placeholder images.
- Footer: compare with the precedent; restore it if anything changed.

## 5. Record: `build.json` (the gate reads it)
```json
{ "fileKey": "...", "pageId": "<the page you built on>", "nodeId": "<the new email frame id>", "version": 1,
  "precedent": { "fileKey": "...", "nodeId": "...", "name": "..." },
  "uploadedImages": ["<imageHash>", "..."],
  "briefCopy": ["every line of copy you placed, verbatim"],
  "products": [ { "link": "...", "title": "...", "price": "...", "compareAt": null, "colour": "..." } ],
  "rows": [ { "name": "Hero", "provenance": "Observed|Inferred|Substituted", "from": "<precedent row or email>", "note": "..." } ],
  "blockers": ["anything that must stop export, e.g. AI image waiting for client OK"],
  "dossier": {
    "next":    [ { "who": "You|Client|Pedro|Designer|Maker", "what": "the next action, one line" } ],
    "why":     [ "why each change, one line each, with where it came from (brief line, client comment, your pin)" ],
    "notDone": [ "what the brief or the notes asked that you did not do, and why" ],
    "signals": [ "what the team said on the task (designer, copy agent), one line each" ],
    "checks":  [ "what a person must check by eye before export" ] },
  "figmaUrl": "https://www.figma.com/design/<fileKey>/?node-id=<id with - instead of :>" }
```

## 6. Decision card + report
Place the "Why this design" card to the right of the email (recipe 4) as part of the dossier (`design-rules.md` §8):
the copy brief word for word, precedent, concept and alternatives, one line per decision, each row's provenance label,
flags, and the exploration board when you compared options. Write `DECISION.md` with the same content and `REPORT.md` (what was
built, deviations and why, what a person must check: links in the email plugin).

## Remix (a new version from notes)
Read the notes, PLAN.md, DECISION.md and the gate. Clone the current version, apply only what the notes ask, name it
`· v<n+1>`, move the old frame to `🗄 Superseded` (recipe 5), update build.json (`version`, `nodeId`) and append to the
email's `REVISIONS.md`: date, notes, what changed. If notes are ambiguous, pick the most sensible reading and say so
("Assumption: …") in REPORT.md.
A note or a Bouncer call saying a picture doesn't show what the brief asks for ("the hero shows only the bike, no
family") is fixed with section 3b on that row's image layer, never by changing copy.

## Learn from human edits
When a person edits a build themselves, diff it against your build (layer dump before/after), log what changed and
why in `brands/<brand>/REVISIONS.md`, and propose (in REPORT.md) any change seen in 2 or more emails as a BRAND.md rule
(`design-rules.md` §10). Their edit is saved as the next version, never over yours.
