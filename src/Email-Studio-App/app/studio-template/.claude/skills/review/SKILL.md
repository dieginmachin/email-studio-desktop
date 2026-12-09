---
name: review
description: Apply a person's decisions from the Email Studio app in Figma: approved → move the email and its card to ✅ Approved; changes requested → hand the notes to a remix; keep the brand page tidy. Use for approve jobs, "sync approvals", "tidy the page".
---

# Review: approvals into Figma

The app stores decisions in `data/reviews.json` and queues one **approve** job per approved email and one **remix** job
per change request. You never decide an approval yourself.

## Approve
1. Read `brands/<brand>/emails/<id>/build.json` for the frame id and the brand's section ids in brand.json.
2. Move the email frame and its "Why this design" card into `✅ Approved` (figma-recipes.md, recipe 5, without the
   fade). Keep the version in the name.
3. Append to `ledger.json` `{date: <send date>, id, hero, modules, ground}` so the rotation rules see it.
4. Write one line to REPORT.md: `Approved by <name> on <date> at v<n>`.

## Tidy (when asked)
One page per brand. In review holds only the current version of each email; older versions sit faded in Superseded;
nothing is ever deleted.
