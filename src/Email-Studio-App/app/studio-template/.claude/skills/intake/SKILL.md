---
name: intake
description: Read a brand's briefs from Asana, ClickUp or Monday, sort them by readiness (by the status field, not the board column), parse each brief's copy into slots, and flag what's missing or conflicting. Use when planning a week, before any build, or when asked "what's ready", "sort the board".
---

# Intake: from board to readiness

All reading goes through `node tools/pm.mjs` (read-only). Never comment on or move a task.

## 1. Pull the week
`node tools/pm.mjs week <brand> --week <monday>` lists the open briefs due that week with a first readiness guess
(the app computes it without AI). Treat it as a starting point and check every brief yourself.

## 2. Read each brief
`node tools/pm.mjs task <brand> <id>` gives the full text, custom fields, subtasks, attachments and parsed slots.
- **Sort by the status field named in `brand.json` (`pm.statusField`), never by the board column.** Briefs are often
  ready while sitting in a "missing info" column.
- Brief formats vary: an Asana form passthrough (labelled lines), or a structured copy doc with `--- SECTION ---` blocks
  (ClickUp). Read both. A linked doc you can't open is a question for the client, not a guess.

## 3. Readiness (one per brief)
| State | Means | Next |
|---|---|---|
| `designed` | already built or approved | skip |
| `ready` | names a send date, subject, preview, and products (links) or a template to reuse | plan + build |
| `edits` | "use template X" / "layout like X" with row-level changes, or a status like "Requires edits" | template mode: duplicate X and apply only the named changes |
| `missing` | no subject line (missing product links or template are warnings, not blocks) | write exactly what's missing as a client question |
| `waiting` | the status isn't ready yet | skip |

## 4. Flags (write each one, with the evidence)
- Date in the brief ≠ the task's due date; send hour mismatch; the same subject as another send this week.
- An attached image that looks AI-generated (file name or note): needs the client's OK before it's used.
- A product link that doesn't resolve (`node tools/products.mjs <url>`), a price already discounted on the site that
  the brief calls new, a variant that's out of stock.

## 5. Copy → slots
Parse the copy into: subject, preview, hero headline, subheadline, body, CTA label + URL, repeated blocks (one per
product), closing CTA. Rules learned from real briefs:
- The first text block of the showcase is the headline → body → CTA.
- Each product link gets its product **name from the website** plus a per-product CTA reusing the brief's CTA label.
  **No product descriptions** unless the brief writes them.
- The last CTA label + URL in the brief is the closing button.
- "Use template X" / "layout like X" = template mode: rotation rules don't apply.
- Never write copy that isn't in the brief. A slot with no copy is hidden.

Write the slots into `brands/<brand>/emails/<id>/BRIEF.md` (copy verbatim, each line tagged with its slot).
