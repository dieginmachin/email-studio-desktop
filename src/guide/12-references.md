# 12 · References: what the studio can design from

**References** (in the menu, under Brands) is one board with every design the studio can work from: your brands'
approved emails, other Figma files, your Klaviyo templates, saved screenshots and the libraries you browse. It answers
one question: *what do I have, and what does that let me make?*

## What each reference is good for
Every reference carries one of four marks. The mark says how far the studio can go with it.

| Mark | What it is | What the studio does with it |
|---|---|---|
| ● **Build from it** | Your own approved email, as a Figma frame | Duplicates the frame and changes only what the brief asks. The least review. |
| ◐ **Lends its structure** | A Figma frame from another file, or a Klaviyo template (HTML) | Keeps the row order and layout, and rebuilds it from the brand's own approved parts. |
| ○ **Inspiration** | A picture: a screenshot, or a save from a library | Reads the pattern and rebuilds it from the brand's own parts. Nothing is copied from it. |
| ◌ **Waiting on the client** | Submitted, not approved yet | Nothing yet. It becomes a reference on the client's OK. |

Images, logos and words never come from a reference that isn't the brand's own. Only the layout travels.

## What this means for you
The band at the top reads the board for you:
- **Four counts** (build from, lend structure, inspiration, waiting). Click one to show only those.
- **Plain sentences**: which kinds of email you have a design of your own for, which you can only make from a borrowed
  structure or a picture (expect more review), and which have no reference at all. A brief of a kind with no reference
  starts from the closest other layout, so add one design of that kind to fix it.
- **By kind of email**: one bar per kind (Welcome, Abandoned cart, Browse abandonment, Post-purchase, Win-back, Sale,
  Launch, Holiday, Letter, Newsletter, Product). Green is your own, blue is borrowed structure, grey is inspiration.
  Click a kind to see its references.

**Hide the summary** gives the board the whole screen. Arrange the board by **Source**, **Kind of email** or **What you
can do**, search by name, pattern or note, and zoom with − and +.

## Sources
**+ Add a source** adds one of these. The studio checks every source again on each automation check (chapter 7) and
when you press **Check sources now**, so new designs show up by themselves. **References, live** on the right lists what
came in.

| Source | How it gets in | Checked again by itself |
|---|---|---|
| **Your brands** | Already there: every brand's learned library (chapter 4) | Yes, read live |
| **Figma file** | Paste a link to a file or a page. Every email frame in it is listed with a preview. Needs the Figma token (chapter 3). | Yes |
| **Klaviyo** | Connect it once (below). Every template is saved with its HTML and shown as a live preview. | Yes |
| **Screenshots** | Drop pictures anywhere on the board, or paste one (⌘V / Ctrl+V). PNG, JPG, WebP or GIF. | No: they are files you added |
| **Public library** | Name it and give its address. Save a design from it as a picture, then drop the picture on its lane. | No |
| **Private library** | The same, for libraries behind a login (TrendTrack, Panoramata and others). | No |

**About private libraries.** The studio does not log in to a paid library for you and does not scrape it: these services
have no connection for that, and their terms usually forbid it. The lane keeps the library's address one click away and
holds what you saved from it. If a library later offers an official connection, it will be added as a live source.

### Read new references
A picture arrives with only a file name. **Read N new references** has Claude look at each one and tag it: a title, the
kind of email, its layout patterns (Split hero, Product grid 2×2, Reviews / UGC and so on) and a one-line note. Tags are
what let the studio pick a picture for a brief. Pick a reference to correct its tags; **your tags always win** over
Claude's, also on later reads.

## The inspector
Pick a reference and the right side shows its **dossier**: what it is, where it came from, when it was sent or saved,
its patterns, **what you can do with it and what you can't**, which emails were **built from it**, and other references
of the same kind. **Open the original ↗** opens the Figma frame, the Klaviyo template or the library.

## Wireframes
Every design has a small wireframe: its layout as a picture, row by row (logo, wide picture, title and text, product
grid, button, footer…). It shows under a reference's picture, so a card is never blank while a preview loads or when
there is none, and next to every pattern name, so "Full-bleed hero" or "Product grid 2×2" is something you can see.
The inspector lists the same rows in words.

A wireframe is **exact** when the studio has read the design row by row (an email it built, or one studied in
detail). Otherwise it is a **likeness** drawn from the design's hero type, kind of email and length, and the card
says so. The same wireframes stand for emails in the Activity panel.

## Actions
⌘-click (Ctrl-click on Windows) or Shift-click picks several references.

### Remix
**Remix it** (or **Remix these N**) makes a new email from what you picked:
1. Choose the **brand**. The remix always belongs to one of your brands and uses its rule book and Figma file.
2. Name the email, and tick the **patterns to use** (the ones the references carry are ticked already; add any other).
3. Say anything else **in your words**: "hero like the second one, shorter, no reviews row".
4. Paste the copy, or leave it empty and the studio drafts it in the brand's voice, marked *needs client OK*.

**Build the remix** puts a brief on the board and builds it like any other email: layout matcher, build, copy check,
your review (chapter 5). If one of the picked references is a Figma frame, the build starts from it and takes patterns
from the others. If none is, the patterns are rebuilt from the brand's own approved rows; when the brand has no row for
a pattern, the build says so and uses the closest.

### Presentation
**Present it** (or **Present them**) turns the picked references into a deck for a client or your team: a cover, one
slide per design with a headline and three points (what works, what it suits, the decision to make), and a summary.
- It opens **in the app** first, full screen. Arrow keys move between slides.
- **Build it in Figma** draws the same deck as frames in the brand's Figma file and gives you the link.
- **Match a deck you already made**: paste the Figma link of a past presentation and the new one follows its slide
  layout, type and order.

### Dossier
The dossier is always in the app (the inspector). **Dossier in Figma** draws it as a frame beside the reference, for
references that are Figma frames in a file you can edit.

## Connecting Klaviyo
The studio reads Klaviyo. It never writes to it, never sends and never schedules.

1. In Klaviyo: your account name (bottom left) → **Settings → API keys → Create Private API Key**.
2. Choose **Read-only Key**. (A custom key works too: read access to **Accounts**, **Templates**, **Flows** and
   **Campaigns** is all the studio uses.)
3. In the studio: **Settings → Connections → Klaviyo**, or **References → + Add a source → Klaviyo**. Paste the key.

The studio checks the key, shows whose account it is, and adds **Klaviyo** as a source: every template with its HTML,
plus a count of your flows (how many are live) and campaigns. Like every token, the key is saved only on this computer
and the agents can't read it (chapter 9).

### Optional: Klaviyo inside Claude
Klaviyo also publishes its own connector for Claude, which lets you ask Claude about your Klaviyo account in a chat
(metrics, segments, flows). It is separate from the studio's connection and the studio doesn't need it. In a terminal:

```
claude mcp add --transport http klaviyo https://mcp.klaviyo.com/mcp
```

Then run `claude`, type `/mcp`, choose **klaviyo** and sign in to Klaviyo in your browser. That connector can do more
than read, depending on what you allow when you sign in: review the permissions it asks for.

## Where it's kept
`studio/references/`: `index.json` (sources, references, presentations), `files/` (saved pictures, Figma previews,
Klaviyo HTML) and `events.json` (the live list). Your brands' own libraries stay in `brands/<brand>/library.json`.
