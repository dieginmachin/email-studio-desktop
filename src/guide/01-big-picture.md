# 1 · The big picture

## What it does
Email Studio turns the email briefs on your board into finished emails in your Figma file, ready for you to set the
links and export with your email plugin (Emailify or similar).

```
Board (Asana / ClickUp)          Figma (the brand's file)                                 You
  briefs ──► Sync (no AI) ──► Plan ──► Build ──► Gate ──► Copy check ──► 🟡 In review ──► Approve ──► ✅ Approved ──► links + export
                     │           │         │        │          │                         │
                 readiness   precedent   clone    checks   brief + every              Request changes ──► v2 (old one → 🗄 Superseded)
                                                            client comment
```

- **Sync** reads the board with plain code (free) and sorts every brief by its *status field*, not the column it sits in.
- **Plan** picks, for each ready brief, the approved email to build from (the *precedent*) and says why. It lists every
  question for the client, for you to send.
- **Build** clones the precedent in Figma and reshuffles it: reorders, resizes, flips rows, swaps in the brief's copy
  and the right product photos from the website.
- **The gate** measures the result: fonts, foreign images, copy that isn't in the brief, product names, prices, the
  footer, and whether every row came from an approved email.
- **The copy check** (the reviewer) reads every client comment about the email (the task's comments and replies,
  Figma comments on the frame, and messages you paste from Slack or email), applies the client's changes over the brief,
  newest first, and compares every word on the email with the result: **ADMIT**, **ADMIT WITH PATCHES** or **BOUNCE**.
- **You** approve or request changes. Every version is kept.

## What it never does
- It never writes copy. Every word comes from the brief or the product page.
- It never invents a style. It reuses rows the brand already approved, and remixes ideas from the brand's own
  campaigns and ads with those same parts. That's why it looks like the brand.
- It never posts, comments, moves a task, messages a client, or sends an email. Publishing stays yours.
- It never sees your passwords. You sign in to Claude and Figma yourself.

## Why "reshuffle only"
A brand's approved emails are its design system: every row in them passed the client once. Building only from those
rows keeps new emails on-brand and fast to approve, and it makes every decision checkable. The card next to each email
names the precedent and labels every row **Observed** (an exact copy), **Inferred** (an approved row reshuffled) or
**Substituted** (an approved row with a photo or copy swapped). A row with no label would be a new element, and the
gate stops it.

## Who does what
| Agent | Job |
|---|---|
| Sorter | Reads the board and the brief; checks products on the website |
| Librarian | Learns a brand: digests the approved emails into a library, sweeps the client's latest rules |
| Studio lead | Plans the week: readiness, precedents, rotation, questions |
| Maker | Builds and remixes in Figma, writes the card |
| Reviewer | Runs the gate, checks the copy against the brief and every client comment, writes the verdicts, moves approved emails |

Each agent step is one Claude Code session on your computer, on your own Claude plan, with only the tools that step
needs. Plain code does everything that doesn't need judgement (board sync, product checks, the gate, reading comments,
the word-by-word copy comparison, previews).
