---
name: library
description: Learn a brand: digest its approved emails in Figma into a template library (rows, hero signature, module family, product capacity, last used) and sweep the client's latest hard and soft rules from comments, proofing notes and client-edited frames. Use for a new brand, a weekly refresh, "digest the library", "check the rules".
---

# Library digest + rules sweep

## A. Library digest → `library.json` and `ledger.json`
1. List the approved email frames on the brand's page (`node tools/figma.mjs frames <brand>`; without a Figma token use
   the Figma MCP `get_metadata` on the page). Email frames are about `frame.width` wide (usually 600) and are named
   like `YYMMDD (CODE) Title`. Include every place in `figma.sources` (other pages of this file, other files: "More approved emails" in the app) and `figma.referenceFiles` when listed. Tag every library entry with its `fileKey` (and `pageId`).
2. For each email, read its rows top to bottom (`node tools/figma.mjs dump <brand> <nodeId>` or MCP `get_metadata`)
   and, for a sample of 6–10 recent ones, look at it (`get_screenshot`). Record:
   - `id`, `name`, `date` (from the YYMMDD prefix), `height`, `ground` (body background)
   - `rows`: the sequence of row families, e.g. `HERO · TXT · PRODUCT×4 · CTA · FOOTER`
   - `hero`: its signature: full-bleed photo / framed on white / colour panel / logo on photo; height; text overlay;
     headline font and treatment
   - `modules`: product module families used: lookbook IMG/TXT, 2×2 GRID, TRIO, PAIR, DOUBLE, SPLIT, stacked
     full-length, numbered, letter, sale
   - `capacity`: how many products it shows (min–max if rows repeat)
   - `fits`: what briefs it suits (letter, sale, single product, multi-product, grid, message-led)
3. `ledger.json`: one entry per send in date order `{date, id, hero, modules, ground}`: the rotation rules read it.
4. Look through the brand's **campaign and ad pages** too (any page in its files named for ads, campaigns, socials or
   newsletters) and write BRAND.md → "Concepts to remix": the visual ideas this brand already uses (calendar grid,
   step pills, glass cards, stacked outline + solid headline…), each with where it was seen. Write the openings of the
   last sends under "Openings used lately".
5. Write tokens you observed into BRAND.md → Tokens (colours with how often, type per role, buttons, row padding) and
   the "rotation reality" (e.g. "since August almost every hero is a full-bleed photo; anything else counts as fresh").

## B. Rules sweep → BRAND.md
1. `node tools/pm.mjs recent <brand> --days 30`: every task touched in the last 30 days with its comments. Read the
   proofing notes (often subtasks made from image annotations), and comments on tasks in feedback, requires-edits,
   approved-with-edits and completed states.
2. Frames the client edited themselves ("I made these edits", "I designed this in Figma") are the **newest spec**: read
   their type, spacing and buttons straight from Figma.
3. Write each rule under **Hard** (blocks export) or **Soft** (warns), each with who said it and when:
   `- Only <font> for headlines and body (client, 2026-11-05, on "<task name>")`.
   A soft rule that repeats becomes hard. A newer rule replaces an older one: strike the old one, don't delete it.
4. If a hard rule names fonts, also set `fonts.allowed` in brand.json (the gate enforces it).

Never paste a client's comment wholesale into BRAND.md: one line per rule, in your words, with the source.
