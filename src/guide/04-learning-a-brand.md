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

## A brand that's new to the studio (a lead, or a client you haven't added)
Paste its website into the chat (⌘K), with what you want: "a welcome series for freshpasta.example", "5 concepts
for this shop", or a Figma deck to replicate. When the website isn't one of your brands or leads, a **setup card**
comes first, before Claude is asked anything:

- **What the app read from the site**, by code, in seconds: logo, colours, main font, language, platform, products
  with their real prices and photos, offers on the page, and the brand's own story (from its "About" / "Quiénes
  somos" page; when the story is typed inside pictures, the pictures are kept for Claude to read).
- **Who is it**: a lead (a pitch, filed in a prospects workspace) or a new client (a place of its own in Brands).
- **Make**: one email, a welcome series, campaign concepts (with a count), or a replica of the Figma deck you linked.
  It opens on what your message asked for.
- **Start layouts from**: the closest of all your designs (the matcher, as for every build), or only one brand's.
  Only the structure is borrowed; colours, fonts, logo, photos and words are always the new brand's.
- **Research**: the website only, or also a short web search (reviews, press, how similar brands email). What Claude
  learns is kept on the brand card for every later email.
- **Copy**: drafted by the studio in the brand's language and voice (offers, dates and numbers it can't confirm are
  marked for the client), or yours.

**Build now** queues the builds; **Plan first** has Claude show the emails before anything is built. **Skip, just ask
Claude** sends your message as you wrote it. A website the studio already knows never shows the card: Claude is told
which brand or lead it is.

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
