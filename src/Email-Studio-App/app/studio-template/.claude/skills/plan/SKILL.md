---
name: plan
description: Plan a brand's week: readiness for every brief, the approved precedent for each send (with reasons), the rotation rules, client questions, and the week plan JSON the app shows. Use Fridays, "plan next week", "pre-week", or before building.
---

# Week plan + precedent picker

Run `intake` for every brief due that week, then pick a precedent for each buildable one.

## Order of authority for the precedent
1. The brief names a template or email → use it (template mode; rotation off).
2. Sale set (Black Friday, Cyber Monday, an "early access" series) → last year's matching send in that set. Keep one
   theme across the set; vary hero and module per send.
3. Founder note / letter → the brand's approved letter.
4. "Feature in a grid" → the brand's tile grid.
5. Otherwise free mode, with the rotation rules.

## Rotation rules (free mode; read `ledger.json`)
- **R1** Hero composition ≠ the 3 sends before and the 2 already scheduled after.
- **R2** Product module unused in the last 8 sends.
- **R3** Never 3 identical rows in a row: mirror (zig-zag) or mix modules.
- **R4** Body ground alternates with the previous send (e.g. white ↔ cream), unless BRAND.md says otherwise.
- **R5** The strong button style only for the brief's CTAs; per-product buttons use the secondary style.
- **R6** Products = the brief's links, in the brief's order. **R7** Copy verbatim. **R8** Imagery per the constitution.
- A hero family unused for 90+ days counts as fresh; prefer a body layout from a template older than 90 days.

## Score (shown on the card)
For each library email: named in brief +100 · kind matches the brief +30 · product capacity fits +20 · used in the
last 21 days −25 · not used for 90+ days +8. Show the top 3 with one line of reasons each, then a slot map
(copy line → row of the precedent).

## Output: `brands/<brand>/weeks/<monday>.json`
```json
{ "brand": "...", "week": "YYYY-MM-DD", "madeAt": "ISO",
  "emails": [ { "id": "<taskId>", "title": "...", "send": "YYYY-MM-DD", "state": "ready|edits|missing|waiting|designed",
                "mode": "template|sale-set|letter|grid|free", "precedent": { "nodeId": "...", "name": "...", "fileKey": "..." },
                "alternatives": [ { "nodeId": "...", "name": "...", "why": "..." } ],
                "why": ["one line per decision"], "flags": ["..."], "questions": ["..."], "slots": { "hero": "...", "...": "..." } } ],
  "questions": [ { "to": "client", "text": "one message per client with every open question, never sent by you" } ] }
```
Also write the same reasons into each email's `PLAN.md`.
