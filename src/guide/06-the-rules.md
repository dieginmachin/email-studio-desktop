# 6 · The rules

Every agent reads the studio's constitution (`studio/CLAUDE.md`) before it does anything. Each rule can be checked yes
or no.

## Order of authority
1. A template or email **named in the brief** (template mode: keep its structure, change only what the brief names)
2. The brand's **hard rules** (`BRAND.md`)
3. The constitution
4. The brand's soft rules and the rotation rules

## The MUSTs
1. **Brief copy only.** Word for word. A slot with no copy is hidden, not filled.
2. **The website wins.** Product names, prices and photos come from the product page.
3. **Reshuffle only.** Duplicate, reorder, resize, flip, or swap copy and photos inside approved rows. Never a new
   element.
4. **Clone, don't draw.** Start from a clone of an approved frame, which keeps the email plugin's data on every layer.
5. **The footer is never touched.**
6. **Right product, right colour.** Never another colourway.
7. **One page per brand**, three sections: In review, Approved, Superseded. A new version moves the old one.
8. **Every email gets a card and a verdict.** Never call an UNVERIFIED email ready.
9. **Never post.** No comments, no task changes, no messages, no sends.
10. **Secrets stay secret.** The agents can't read the studio's secrets folder.
11. **Stay in your lane.** Write only inside the brand's folder.
12. **Blocked? Stop and say so.** Never guess a product, a date or a line of copy.

## Rotation rules (free mode)
- **R1** The hero composition differs from the 3 sends before and the 2 scheduled after.
- **R2** The product module hasn't been used in the last 8 sends.
- **R3** Never 3 identical rows in a row: mirror (zig-zag) or mix modules.
- **R4** The body ground alternates with the previous send, unless the brand's rules say otherwise.
- **R5** The strong button style only for the brief's CTAs; per-product buttons use the secondary style.
- **R6–R8** Products are the brief's links in the brief's order; copy is verbatim; imagery follows the constitution.

## Row labels (on every card)
| Label | Means |
|---|---|
| Observed | An exact copy of an approved row |
| Inferred | An approved row reshuffled: flipped, resized, reordered, or a hero rebuilt layer by layer |
| Substituted | The same row with a photo or copy swapped |
| (no label) | A new element: fails reshuffle-only, verdict NOT READY |

## The gate
`tools/preflight.mjs` measures the real Figma frame with plain code (it needs the optional Figma token; without it the
maker runs the same checks itself through the Figma connection):

| Check | Fails when |
|---|---|
| Fonts | A text layer outside the header and footer uses a font the brand doesn't allow |
| Images | A visible image outside the header, footer and logo isn't one uploaded for this brief |
| Copy | A visible text isn't in the brief, a product name, or an approved label |
| Names | A linked product's name from the website isn't on the email |
| Prices | A price on the email isn't the product's price on the site |
| Footer | The footer's text or images differ from the precedent's |
| Rows | A row has no Observed / Inferred / Substituted label |

Add your own dated rulings at the bottom of `CLAUDE.md` (newest first). A newer ruling replaces an older one.
