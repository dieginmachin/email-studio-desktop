---
name: preflight
description: Check a built email before anyone exports it: the gate (node tools/preflight.mjs) plus the checks only a person-like look can do, row provenance labels, the verdict, and the decision card. Use after every build or remix, "preflight", "check it".
---

# Preflight

## 1. Run the gate
`node tools/preflight.mjs <brand> <emailId>` measures the real frame (Figma REST): fonts, foreign images, copy not in
the brief, product names, prices, footer, row labels. It writes `preflight.json`. Exit code 2 = skipped (no Figma
token): then do the same checks yourself with the Figma MCP (`get_metadata`, `get_screenshot`) and write the same
`preflight.json` shape `{verdict, checks:[{id,label,result,detail}], blockers, evidence, substitutions}`.
Fix every FAIL at the source (in Figma), then run the gate again. At most 2 fix rounds, then stop and report.

## 2. Look at it (`get_screenshot` of the email at 600 wide)
Soft checks, written as WARN lines with a one-line reason: rhythm against the neighbouring sends, model shot in the
linked colour, whole garment visible, not too much in one email, the CTA stands out, mobile stacking will work.
From `build/design-rules.md`, each a WARN with the row it's on:
- No named concept, or the same opening as one of the last 3 sends.
- Plain bulleted text, text-only feature or stat cards, or product names listed in running text.
- Model hero showing legs to the floor, an empty band under the hero, or loose spacing before the final CTA.
- A row narrower than the frame, or a body CTA in its own row instead of the letter column.
- A button that ignores its section's colours; a countdown on a gradient, photo or decoration.
- A year that isn't the current one (footer included). This one is a **FAIL** when the send date is this year.
- Text inside an image frame, a generic wrapper ("Frame 12", "Container") or an absolutely positioned child.
- An AI image that doesn't match the brand's past models, scenery or colour grade.
- Links missing a parameter the brand requires (BRAND.md, e.g. `?vip=…`).
- No dossier with the copy brief beside the email.

## 3. Row provenance (every row gets one label)
- **Observed**: an exact copy of an approved row.
- **Inferred**: an approved row reshuffled: flipped, resized, reordered, or a hero rebuilt layer by layer.
- **Substituted**: the same row with a photo or copy swapped (brief copy, linked variant photo, a material close-up).
- **No label = a new element**: fails reshuffle-only. The verdict is NOT READY.

## 4. Verdict (worst wins)
**NOT READY** (any hard FAIL, an unlabeled row, an open blocker) › **UNVERIFIED** (no blockers, but a person hasn't
confirmed the links in the email plugin and the HTML export) › **READY WITH SUBSTITUTIONS** › **READY**.
An agent can never confirm the links or the export: a fresh build is at best UNVERIFIED. A person ticks those in the app.

## 5. Pre-export checklist (for the person, listed in REPORT.md)
Links set in the email plugin · mobile stacking · dark mode · Gmail clipping (size) · alt text · padding on spacers ·
saved as a template if the brand reuses it.
