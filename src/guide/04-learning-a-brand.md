# 4 · Learning a brand

Before it builds anything, the studio studies the brand. **Learn** runs two passes and takes 10–25 minutes.

## The fastest start: Extract a brand
**Brands → Extract a brand** needs only two things: the Figma file(s) with the brand's approved emails, and its website.
- The studio reads the **website** by code: the brand's name, what it sells, its navigation, the fonts and colours in
  its stylesheets.
- It scans **Figma** for every page holding this brand's emails, using the brand code in the frame names
  (`YYMMDD (CODE) Title`). In a file shared by several clients it uses only this brand's pages and skips work pages
  (agents, tests, archives). It sets the brand code, the email width and every page it found.
- Then the librarian writes the **rule book** (identity, voice as seen in the emails, tokens per role, row families,
  imagery, special sends, hard and soft rules, each with where it was seen) and the **library** below.
Connect the brand's board afterwards (Brands → the brand) and press **Learn again** to add the client's latest rules.

## The library digest
The librarian lists every approved email frame on the brand's page (and in last year's file, if you add it in the
brand's settings), reads each one row by row, and looks at a sample. For each email it records:

- the **row sequence** (`HERO · TEXT · PRODUCT×4 · CTA · FOOTER`)
- the **hero signature**: full-bleed photo, framed on white, colour panel, logo on photo; its height and headline
  treatment
- the **module family** of the products: lookbook, 2×2 grid, trio, pair, double, split, stacked, numbered, letter,
  sale
- how many products it can hold, the ground (body colour), when it was sent, and what kinds of briefs it suits

It writes `library.json` (one entry per approved email) and `ledger.json` (the send log the rotation rules read),
plus the brand's observed tokens: colours, type per role, buttons, row padding, and the "rotation reality" (what the
brand's emails usually look like, so the studio knows what counts as fresh).

## The rules sweep
The librarian then reads the last 30 days of the board: comments, proofing notes, and tasks in feedback,
requires-edits, approved-with-edits and done. Frames the client edited themselves are treated as the newest spec. Each
rule goes into the brand's **rule book** as **hard** (blocks export) or **soft** (warns), with who said it and when:

```
## Hard rules
- Only <font> for headlines and body (client, 2026-11-05, on "Fall Outerwear")
## Soft rules
- Show the whole garment on model shots (client, 2026-10-28)
```

A soft rule the client repeats becomes hard. A newer rule replaces an older one (the old one is struck through, not
deleted).

## The rule book is yours
**Brands → <brand> → Settings + rules** shows `BRAND.md`. Edit it any time: new builds use it at once. Learn again
whenever the brand changes (a new season's file, a new font rule); your own edits are kept.
