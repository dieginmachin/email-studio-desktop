---
description: Check one email's copy by hand (the Copy Bouncer, what the app's review job does)
argument-hint: <brand> <emailId>
---
Check the copy of email $ARGUMENTS (`brands/<brand>/emails/<emailId>/`) with the `copy-check` skill. Follow CLAUDE.md.

1. `node tools/comments.mjs <brand> <emailId>`: every client comment (board comments and replies, Figma comments, pasted messages) → `comments.json`.
2. With a Figma token: `node tools/copy.mjs design <brand> <emailId>` → `review/design.json` (every text on the frame, row by row). Without one, the skill's step 3 reads the frame with the Figma MCP.
3. Run the `copy-check` skill from step 1 (find the copy, open every asset) to step 5 (`review/REVIEW.md`).

End with the verdict (ADMIT, ADMIT WITH PATCHES, BOUNCE or UNVERIFIED), every blocking line as row · design text → brief text, the patches used (who, where), and the channels checked and not checked.

You report; you never edit the email or rewrite copy. Post nothing to the board or the client.
