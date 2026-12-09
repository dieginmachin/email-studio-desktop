# 5 · A week in the studio

## The Studio canvas (home)
Every brief is a card on one board, grouped by brand. Drag the board to move around, scroll or use **− +** and **Fit**
to zoom; drag a card or a brand's area to arrange them. A card's color line and pill say where it stands. Click it to
see the brief, the design and the client's comments, with the next step as one button:
- **Find a design**: search the brand's approved emails (with previews), or **Let the studio suggest 3** (one short AI
  run). **Pick** one, then **Build**.
- **See why** on a blocked email, **Open review** when a version is ready.
Every card walks the same steps: **Brief → Find a design → Build → Reviewer → Your review → Approved**. The reviewer
step is automatic: the card says "Reviewer checking…", then shows its copy verdict; the card's **Reviewer** section lists
the first lines to fix and how many client comments it read.
**This week** shows the same briefs as a list.

## Getting briefs in
The studio reads briefs with plain code (no AI). They can come from three places, mixed as you like:

| You have | Do this | What happens |
|---|---|---|
| A board (Asana, ClickUp, Monday) | Connect it in setup, or paste the board's link in **＋ Add briefs** | Every brief on it shows up and stays in sync |
| One task, or a doc (Google Doc, ClickUp doc, Monday doc) | Paste its link in **＋ Add briefs** | That brief shows up and is read again on every sync |
| Copy in an email, a chat, a file | Paste the text in **＋ Add briefs** | It becomes a brief |

**＋ Add briefs** is at the top of the Studio and next to each brand. Task and board links need that tool's token
(Settings → Connections). A Google Doc only needs sharing set to "anyone with the link can view".

### The studio brief
The format the studio reads perfectly: the email's details (send date, audience, offer, template), the subject and
preview, then the email section by section (announcement bar, hero, body, products, blocks, closing, footer), each with
its design note, title, text and CTA. `Studio-Brief-Template.md` in the download folder is the full version.

### The brief vault
**＋ Add briefs → Brief vault** holds a studio brief for every kind of email found in real client work. That covers sales
(teaser, early access, launch, reminder, deal spotlight, bundle, free gift, last chance…), launches and restocks,
content (bestsellers, tips, buyer's guides, behind the scenes), seasonal sends (gift guide, last shipping day),
trust (reviews, comparison, guarantee), messages (plain-text founder email, WhatsApp, SMS, two languages), flows
(welcome, abandoned cart, post-purchase, win-back…) and trade (B2B) emails. Each one lists:
- **Use when**: the moment it fits
- **Angles**: copy ideas with an example line. **Copy as a prompt for your AI** gives the client's AI or copywriter the
  angles plus the brief to fill in.
- **Blocks that work**: the rows it's usually built from
- **The brief**: ready to copy or download, and it reads perfectly in the studio

Give clients the one that fits as their brief template. `Brief-Vault/` in the download folder holds the same files.
Labels can be in their language, dates in their format, and every word of copy is used exactly as written.

### Fit to the studio brief
Briefs don't have to be rewritten by hand. When a brief can't be read as it is (no subject found, copy in an unusual
layout), the Brief tab shows **Fit to the studio brief**. One short AI run matches the client's brief to the closest vault
template, lays it out in that template's format (copy word for word), and lists what's missing plus the questions to ask the
client. The card shows which template it matched, so the client can use it next time. Briefs added with ＋ Add briefs are fitted automatically when they
need it (untick the box to skip it).
- **A whole plan** (a campaign calendar, a strategy doc with several emails) is split into one brief per email, each
  its own card.
- The client's original stays the source of truth: the Bouncer checks the copy against it. If the client edits the
  original later, the card says so: **Fit again**. **Undo fit** goes back to the original alone.

## Friday: plan next week
**This week → →** (next week) → **Plan this week**, or let the Friday job do it (chapter 7).

The plan shows every brief due that week:

| State | Means |
|---|---|
| Ready | Names a send date, subject, preview, and products or a template |
| Template + edits | "Use template X" with row-level changes: the studio duplicates X and changes only what's named |
| Missing info | No products and no template, or no subject. The plan lists exactly what's missing |
| Not ready yet | The status field isn't ready |
| Done | Already designed or approved |

Flags show conflicts: a date in the brief that isn't the due date, a duplicated subject, a product link that doesn't
resolve, an attached image that looks AI-generated (it needs the client's OK).

Each buildable brief gets a **precedent** (the approved email it will be built from) and the reasons. The order of
authority: a template named in the brief → last year's matching send for sale sets → the brand's letter for founder
notes → the client's grid when a grid is asked for → otherwise a fresh hero and module by the rotation rules (chapter 6).

**Questions for the client** collects every open question into one message. Press **Copy** and send it yourself.

## Build
In review mode press **Build N planned emails** (or **Build** on one row). Each build:
1. reads the brief and checks each product on the website (plain code)
2. clones the precedent into **🟡 In review** on the page `🤖 Email Studio · <Brand>` in the brand's file
3. swaps in the brief's copy, product names from the website, and the right photos (the linked colour; a close-up of
   the material in that colour when the site has no model shot of it)
4. runs the finishing pass: the hero title in the photo's open space, flats sized to their tiles, template leftovers
   hidden, the footer checked against the precedent
5. writes the **Why this design** card next to the email
6. runs the gate, fixes any hard failure once (Settings → fix rounds), and saves a preview
7. hands it to the reviewer for the **copy check** (below), unless you turned that off in Settings

A build typically takes 8–20 minutes. Follow it live in **Activity**.

## Activity: what the studio is doing, from any page
The card in the menu is always in view. It shows the job running this second (the email as a small wireframe, the
step it is on, how far it is against how long that job usually takes here), what waits in line behind it, when your
boards and sources are checked next, and today's runs and usage. Click it on any page and the **Activity** panel
opens over what you were doing:

- **Now**: each thing in motion on its own card. The job with its steps (which ones are Claude, how long each took,
  what it cost), what the agent just said, and **Stop**. Under it, **Watching**: every board, Slack and your
  reference sources, with what the last check found and a countdown to the next one.
- **Up next**: the queue in order with when each job should start, then everything that **waits on you**, most
  urgent first (the closest send date on top; late ones in red).
- **Done**: what ended, how long it took and what it used. A failed job says why in one line and has **Retry**.
- On top: live numbers (running, in line, waiting on you, runs and usage today) and two small charts, today by hour
  and the last seven days. **Everything caught** lists every request the studio picked up and what it ran for it.

Jobs run one at a time. Several builds asked for together simply wait in line; there is no separate Batches page any
more.

## Where it came from
Every built email can show where each part came from: "Sources" on the Next up card, or "Where it came from" in the
reviewer. It lists the layout it borrowed (with the rows taken from it), every picture with the page it was found
on and the rows that show it (AI pictures are marked), and every price or offer with the page that says it. A
picture with no page, or a price marked "no page", is the one to check before it goes out.

While you chat with Claude, the Next up card folds to one line so the conversation has the room; "More" opens it.

## Review
**Review** opens the panel: the preview, the verdict, the gate's checks, the card, the report.

| Verdict | Means |
|---|---|
| NOT READY | A hard rule failed, a row has no label, or there's an open blocker |
| UNVERIFIED | No failures, but you haven't confirmed the links and the HTML export yet |
| READY WITH SUBSTITUTIONS | All good; some photos or copy were swapped (listed) |
| READY | All good |

## The copy check (the reviewer)
After every build and every new version the reviewer:
1. reads **every client comment** about the email: the task's comments **and their threaded replies** (ClickUp), the
   comments on tasks **linked** to it (such as the client's submission task), or the task's comments (Asana), the **Figma comments** pinned on the email's frame (any version; needs the Figma token
   with the comments scope), and any message you **pasted** in the review panel
2. opens the copy doc on the task (the description, a Google Doc shared by link, a ClickUp doc, a Word file or a PDF)
   and saves it word for word
3. applies the client's changes over the brief, newest first (a vague request like "make it punchier" is a note, never
   new copy), then compares every word on the email with the result

| Copy verdict | Means |
|---|---|
| BOUNCE | Some copy differs from the brief, isn't in it, or a brief line is missing |
| ADMIT WITH PATCHES | Matches, but relies on client changes, product pages, or a design note to look at |
| ADMIT | The email is the brief, word for word |

In the review panel, **Copy check** lists each line to fix (what the email says, what the brief says).
- **Add these to my notes for the maker** puts them in your change request, ready for **Request changes**.
- **Leave as is** accepts that one difference for this email: it stops counting and is never raised again for it.
- **Client comments** shows everything the reviewer read, newest first, and lists anything it could *not* read (for
  example Figma comments without a token). The studio can't read Slack or email itself: **Paste a message** adds one,
  and **Check again** runs the check with it.

Approving a bounced email asks you to confirm first.

## Your decision
- **Approve** moves the email and its card to **✅ Approved** and logs the send in the ledger.
- **Request changes** with a note makes the next version. The old one moves to **🗄 Superseded**, faded, never deleted.
  The studio applies only what your note asks, still reshuffle-only and still brief copy only. If a note asks for
  something the rules forbid, it says so in the report instead.

## Export (yours)
In Figma, set the links with your email plugin and export the HTML. Then tick the two checks in the review panel:
**links are set** and **the HTML export looks like the Figma frame at 600 px**. The verdict updates. Before sending,
the report lists the rest of the pre-export checklist: mobile stacking, dark mode, Gmail clipping, alt text, padding.
