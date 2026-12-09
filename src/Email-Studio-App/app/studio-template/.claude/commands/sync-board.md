---
description: Sync a brand's board by hand (what the app's Sync boards does). Free, no AI.
argument-hint: [brand]
---
Sync the board for brand $ARGUMENTS. With no brand, sync every brand in `brands/` (skip `_TEMPLATE`) whose `brand.json` has a board (`pm.tool` set).

For each brand, run `node tools/board.mjs <brand>`. It writes `brands/<brand>/board.json` and prints the open briefs with their state.

Then answer in a short table per brand: the number of open briefs, which became ready since the last sync, which are blocked (and why, from the flags), and which tasks sit in a review status (designer hand-ins). If a brand has no token or no board, say so in one line and go on.

Read only. Post nothing to the board or the client.
