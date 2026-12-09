# Design rules: what a creative director checks

Learned from real client runs (Nov 2026): every rule here is a correction a creative director made more than once, on
more than one brand. They apply to every build and remix unless the brand's BRAND.md says otherwise. BRAND.md and a
template named in the brief always win.

Read this after PLAN.md and before your first `use_figma` call. Say in the dossier which rules shaped the email.

## 1. Concept first: no plain layouts
- Before building, look at the brand's **campaigns and ads** (every page in `figma.sources`, the newsletter and ads
  pages, last year's set), not only the precedent email. Pick **one visual idea** from them for this email: a calendar
  grid, exploded product layers, glass cards with line icons, numbered step pills, rays or halftone, an outline + solid
  stacked headline, an eyebrow pill, a toggle list…
- Name the concept and where it came from in the dossier (`why`: "Concept: numbered step pills, from <email or ad>").
- A **remix** is that idea rebuilt with the brand's own parts: clones of approved text, button, image and badge layers,
  the brand's colours and type from BRAND.md, its own photos. It is never a new style. Label a remixed row
  **Inferred** with the note `Remix: <concept> from <source>`.
- Not allowed: a "safe" stack of text rows when the brand's own campaigns do better, a generic review or testimonial
  section, the same hero as the last sends.

## 2. Vary between sends
- List the openings and module families of the brand's **last 3 sends** (ledger.json, library.json). Pick a different
  opening (logo row + image, full-bleed photo with the logo on it, announcement bar + hero, wordmark hero…) and a module
  not used in the last 8 sends.
- Related sends (a sequence, a sale set) keep one theme but still vary hero and module per send.
- Repeat a layout only when the brief names the template or the brand's rules require a fixed format.

## 3. Lists, features, stats
- **Bullets, features, USPs, steps, specs:** try 2–3 layouts (pills or chips, icon + label rows, 2×2 icon tiles,
  check rows, numbered steps), keep the one that fits the brand's past rows, and say why in the dossier. Put the options
  you didn't pick on an exploration board beside the email (recipe: clone the block, one option per clone, label each).
  Never ship plain bulleted text because the precedent had it.
- **Feature, stat and benefit blocks** carry **one image per item** (approved photos from the brand's files first) and
  vary the card layout inside the block: photo on top with the number or title on a shade, side-by-side split,
  alignment flips. Plain text cards are not enough.
- **Product names listed in running text** become a listicle (one product per item) or a product grid / product cards
  that match the brand's past grids.

## 4. Heroes and rhythm
- **Model heroes are cropped short:** head to waist or upper thigh, never full legs and feet (on a 600 frame, about
  420–580 px tall for a group shot). Hero text starts right where the crop ends, with no empty band.
- **Tight ending:** the final headline sits close under the body copy and the button close under the headline. No
  stacked spacers. Content rows end with 40 px bottom padding.
- **Rows are always full width** (600). An inset lives in the column's padding, never in a narrower row.
- A **body CTA belongs inside the letter column**, not in a row of its own.
- A logo placed on an extended hero photo is one opening among several, not a default.

## 5. Colour, buttons, dynamic content
- **Buttons follow the colours of the section they sit in**, at a comfortable size. A black-and-white button on a
  coloured section needs the client's OK on record.
- **Countdowns, timers and other dynamic content** never sit on a designed background (gradient, photo, decoration).
  They go on a plain background, ideally right under the button they support, in their own image row.
- **The year is current** everywhere, the footer included.

## 6. Layers that survive editing and export
The email plugin (Emailify or similar) reads the layer tree, so build it flat and scalable:
`Email frame (vertical auto layout) → 🚣 Row → 🏛️ Column → ✍️ Text / 📷 Image / 🔗 Button / ➖ Divider / 📐 Spacer`.
- Every text is a live `✍️ Text` directly under a column or button. No generic wrappers ("Frame 60", "Container"), no
  absolutely positioned children, no text floating on an image frame.
- A hero over a photo: the row or column carries the photo as a background fill; padding places the text.
- Use hug and fill so changing a word, a code length or the language never breaks or shifts the layout.
- A precedent with composite heroes (text baked into a picture frame, groups): keep the look, but cut the row into
  horizontal bands. A photo-only band becomes an image row; a band with text becomes a row with a background image and
  the text live in its column. Decorations (wordmarks, price tags, background text, icons) may be baked into the band
  image; headlines, body and buttons stay live. Countdowns get their own image row.
- Fonts that can't load on this machine still move with the layer, but resize and hyperlink calls fail on them: guard
  those calls.

## 7. AI images match the brand's photos
Before `generate_image` (build 3b), pull 4–8 of the brand's past photos from its Figma files and describe what repeats:
the models' age, look and styling, the set and scenery, the light and colour grade, the crop. Write that into the
prompt; a generic "editorial lifestyle" prompt is not enough. Put the past photos beside the result on the exploration
board and make it again (within `images.maxPerEmail`) if it doesn't sit with them.

## 8. Show your reasoning: the dossier and the exploration board
Every email is delivered as a **dossier** beside it on the studio page (recipe 4), not a bare frame:
- Header: brand · send day and date · segment, the title, status chips, links to the task and the copy doc.
- **Brief panel:** subject, preview text, products, brief issues found (contradictions, typos, past dates).
- **Copy brief, word for word** (every row, every language the doc has). A linked doc can't be embedded live, so
  paste a snapshot and link the original.
- The email, every language side by side.
- **Why this design:** next actions and who does them, the precedent and the concept with their sources, what changed
  and why, client feedback applied, the preflight result, decisions a person must make.
- An **exploration board** when you compared options (list layouts, heroes, AI images): each option labeled, the
  picked one marked, one line on why.

## 9. Every change is a version
Any edit to an email frame, by you or by a person, is the next version (`· v<n+1>`), with the old frame in
`🗄 Superseded`. Never edit a delivered version in place.

## 10. Learning from a person's edits
When a person edits your build, diff it against your version (layer dump before and after) and log each change with
the reason you read in `brands/<brand>/REVISIONS.md` (a table: what changed, why). A pattern seen in **2 or more
emails** is proposed as a BRAND.md rule; a pattern seen once is logged only. If the person says the lesson is for every
client, say so in REPORT.md so a person can add it here.

## 11. Judging a designer's hand-in
Review a human designer's work against the PNG or link they handed in on the task, never against today's Figma (it may
have been edited since). Split findings into: the designer's, shared with the brief or the client, and not theirs.
