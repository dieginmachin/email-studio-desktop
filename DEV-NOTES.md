# Email Studio: developer notes (not part of the download)

For Diego and the Emaily team. The buyer gets `dist/Email-Studio-v<version>.zip`, which is built from `src/` by
`node build/package.mjs`. Nothing else in this folder ships.

## This repository is public
`github.com/dieginmachin/email-studio-desktop` is public and starts at v1.2.1 with a clean history. The earlier history
(v1.0–v1.2.0 development) stays in the private `email-studio-app` repository and must never be pushed here: it holds
client titles and IDs in old test files. In a local checkout the public remote is called `public` and only the
`public-main` branch goes to it. `node build/package.mjs` now checks every tracked file against the private terms and
refuses tracked pictures outside the app's icons.

## Private vs. product

| Private (Emaily only) | Product (every buyer) |
|---|---|
| Client brands, Figma file keys, Asana/ClickUp IDs, client emails and images, REVISIONS from client work, the hub artifact, funnel copy | The method (constitution + skills), the tools, the local app, installers, the guide |
| Lives in Emaily's own `studio/` (created by the installer like any buyer's) and in the old `email-studio` repo | Lives in `src/` |

`build/package.mjs` refuses to build if any term in `build/private-terms.txt` appears in `src/` (that file is
git-ignored and stays on Emaily machines). It also refuses anything that looks like a token (Asana `1/…`, `2/…`,
ClickUp `pk_…`, Figma `figd_…`, `sk-ant-…`, Klaviyo `pk_…`/`sk_…`).

## Architecture (one line each)

- `install.sh` / `install.ps1`: Node 22 (pinned, checked with SHASUMS256) into `.runtime/` if the computer has no
  Node ≥ 20; Claude Code with Anthropic's official installer; buyer signs in; Figma MCP added at user scope and
  authenticated with `claude mcp login figma`; creates `studio/`; writes the Start launcher; opens the app.
- `app/server/server.mjs`: plain Node HTTP on 127.0.0.1:4545 (next free port), JSON API, SSE `/api/events`, static GUI.
  Mutating requests need the `x-studio: 1` header (blocks cross-site form posts).
- `lib/claude.mjs`: every AI step is one `claude -p --output-format stream-json` run inside `studio/`, prompt on stdin,
  narrow `--tools`, explicit `--allowedTools`, deny-list, `--json-schema` for the answer, `--max-budget-usd`,
  `--strict-mcp-config --mcp-config studio/mcp.json` (Figma only, and only for jobs that need it). Verified
  2026-11-09: the OAuth token from the user-scope `figma` server is reused when the config has the same name + URL.
- `lib/pipeline.mjs`: one job at a time. Jobs: `learn` (library digest + rules sweep), `plan` (week plan), `build`
  (one email), `remix` (new version from notes), `review` (the copy check: `tools/comments.mjs` reads every client
  comment, `tools/copy.mjs` reads the frame's texts, the reviewer extracts the brief literally and writes patches from
  the comments, then `copy.mjs bounce` scores it; queued after every build/remix when `autoReview` is on), `approve`
  (move to ✅ Approved in Figma), `ping` (health check).
- `tools/copy.mjs` is a line-for-line port of the plugin's Copy Bouncer (`bounce.py`, `extract.py`): the self-test runs
  both on `build/fixtures/copy-check/` and requires the same verdict and the same status for every line. Change one,
  change the other, regenerate the fixture's report.json with the Python version. Since v1.1.2 the Node version also
  skips footers by content and reads form questions / link lines as notes; the plugin's bounce.py doesn't yet.
- `lib/board.mjs` + `studio/tools/pm.mjs`: Asana/ClickUp REST with the buyer's personal token. 0 tokens of AI. The
  scheduler syncs boards every N minutes and only calls Claude when there's work.
- `studio/tools/`: deterministic helpers the agents call (`pm`, `products`, `figma`, `preflight`, `board`). Agents
  never see tokens: they're read from `studio/secrets/` by the tools, and agents are denied `Read(./secrets/**)`.
- Agents can't post to the PM tool: `pm.mjs` has no write commands, by design. The one write path is
  `app/server/lib/pmwrite.mjs` (comment + status), reached only from the person's "Send to designer" click.

- `lib/refs.mjs` + `gui/refs.js`: the References board. `studio/references/index.json` holds sources, items and
  presentations; brand libraries are read live from `brands/<slug>/library.json`, never copied. Sources: `library`
  (live), `figma` (`tools/scan.mjs` + previews), `klaviyo` (`tools/klaviyo.mjs`, read-only REST, HTML saved and served
  sandboxed from `/refs/file/`), `shots` / `public` / `private` (pictures the person added). The scheduler tick calls
  `syncRefs()`, plain code. Jobs: `reftag` (Claude tags new pictures; a person's tags are never overwritten), `present`
  (words for a deck, Figma only when asked), `refdossier` (a dossier frame in Figma). A remix is `remixPlan()` →
  `quickDesign()`: a normal brief with `pick` (the Figma frame among the picked) and notes.
- `lib/help.mjs` + `gui/help.js`: the Help center. The guide is read from `app/guide` (written by `package.mjs`) or
  `src/guide` in a checkout, split by `##` into sections. Search is plain code on both sides. `POST /api/help/ask` runs
  `claude -p --tools ""` (no tools, model `settings.models.help`, default haiku) with the best-matching sections in the
  prompt and streams the answer as `help` events; `[[ch:…]]`, `[[tour:…]]`, `[[go:…]]` markers become buttons. Tours
  live in `gui/help.js` (`TOURS`): each step has a `find()` for the real element, so a renamed class only dims a step,
  it never breaks the tour. Keep `TOURS` and the tour list in `lib/help.mjs` in step.
- `lib/activity.mjs` + `gui/activity.js`: the activity command. `GET /api/activity` is one plain-code answer (running
  job with steps, queue with start estimates, groups on hold, what is watched, today by hour, seven days, what waits
  on the person, recent jobs); the card in the menu (`sideCard()`) and the panel (`openActivity()`) draw from it and
  follow `job` / `step` / `feed` / `scheduler` events. Clocks and bars move on a one-second ticker through `data-ac-*`
  attributes, with no redraw. `go('activity')` and the old tab names open the panel. The Batches screens are gone;
  the batch engine in `lib/batches.mjs` stays (the chat's `studio_batch` tool and the usage-limit hold use it).
- `gui/wire.js`: wireframes. `wireBlocks(info)` turns rows (exact) or signature / patterns / kind / length (a
  likeness) into row types; each row is one element drawn with CSS backgrounds (`.wf-*` in styles.css). Add a row
  type in three places: `U`, `WIRE_NAMES`, and a `.wf-<type>` rule. `activity.mjs` `wireOf(brand, id)` gathers the
  info for an email. Check GUI files with `node --input-type=module --check < file` (plain `--check` misses errors).
- `lib/lead.mjs` + `gui/lead.js`: a brand the studio doesn't know, from the chat. `spot(text)` finds the websites in a
  message and which are known (brand.json website, prospect cards); `readLead(url)` reads the site by code into a
  card (cached 6 h in `data/leads/`); `startLead()` files it (prospects workspace or new brand), saves the card in
  `brands/<ws>/prospects/<slug>.json` and writes the "LEAD SETUP" block Claude gets. The chat holds the message
  (`holdChat`) until the card is used: `POST /api/lead/<chat>/start|skip`. Every chat message also gets
  `leadLines()`. A card's `layoutsFrom` limits the matcher (layouts.mjs) to that brand.
- `lib/capture.mjs`: a site that blocks automated readers (Cloudflare, 403). `startCapture()` gives a one-time token and a
  plain-JS script the person (or Claude in Chrome) runs on the site; it reads what the browser sees and saves ONE file to
  Downloads (`email-studio-capture-<token>.json`, so Chrome never asks about multiple downloads). The app watches Downloads,
  and `importCapture()` turns it into the brand card, the reader's cache (`captured` cards are never overwritten by a blocked
  re-read), board pictures with their page, and `prospects/<lead>.guidelines.md`. No network path from the site to the app.
- `lib/leaddoc.mjs`: one doc per lead at `prospects/<lead>.doc/` (index.html + img/, works on its own), served at
  `/lead-doc/<ws>/<lead>/`. Plain code from the card, the board, the lead's emails (`status.json` prospect, or the brief's
  name) and the workflow run; Claude's words (diagnosis, ads, pitch, plan, next) come in through `POST /api/lead-doc/<ws>/<lead>`.
  The `lead-doc` workflow runs lead → brand → refs (Claude) → mine (you) → make (Claude, plan first) → doc; a finished build
  of the lead remakes the doc.
- `lib/inspo.mjs` + `gui/inspo.js`: where things came from. `sourcesOf(brand, id)` reads pick.json, build.json rows
  (`from`, `asset`), assets/index.json and the prospect card into {inspiration, rows, pictures, claims, copy, lead}
  (GET /api/emails/<b>/<id>/sources); `openSources()` shows it (reviewer, Next up card, the email card's Design tab).
  A lead's board lives at brands/<ws>/prospects/<lead>.board/ (index.json + files, served at /inspo/<ws>/<lead>/<f>):
  `gatherBoard` (website, products, about pictures, reference designs of `layoutsFrom`), `addToBoard` (uploads,
  links; Claude posts its finds to POST /api/inspo/<ws>/<lead>), `changeBoard` (pick/remove; references can never be
  picked). `tools/assets.mjs collectAssets` copies the picked pictures into the email's assets as "lead-…" files
  with `from: 'lead board'`, `board`, `page`. Pomelli has no API: `pomelliBrief` + `watchDownloads` (polls
  ~/Downloads for 30 min, stops at the count) + `open` of labs.google.com/pomelli. Live: bus event `inspo`.
- `lib/workflows.mjs` + `gui/workflows.js`: recipes in app/workflows/*.json (shipped), installed copies in
  studio/workflows/installed, runs in studio/workflows/runs. Step kinds: lead, board, pinterest (app), pomelli, pick
  (you: the run waits, POST …/runs/<id>/continue|skip|pomelli), claude (a chat turn via sendChat; finished by the
  chat's `done` event). A lead step stops the run when the website can't be read. Live: bus event `workflow`.
- `gui/whatsnew.js`: the What's new card and its window. `NEWS` is plain data, newest first: add an entry with every
  release (tag, title, text, `where` = the path of clicks, `act` = a page, `activity`, or `tour:<id>`). The self-test
  fails when the top entry is not the version in `build/product.json`. Seen state is `localStorage` `es.newsSeen`.
- `FAKE_CLAUDE_SLOW_MS=40000 PORT=4870 node build/demo.mjs` holds each job open, to see Activity with a job running.
- Stand-ins for tests and the demo: `build/mock-klaviyo.mjs` (`EMAIL_STUDIO_KLAVIYO_API`), next to the Asana and Slack
  ones. The real Klaviyo API has not been exercised from this repo: test with a real read-only key before a release.

- `lib/find.mjs` + `gui/find.js` (1.2.4): Find references. Sources: the studio's own references, Pinterest's public
  search endpoint (`/resource/BaseSearchResource/get/`, no sign-in, ~1 s; an unofficial endpoint, so a changed shape
  shows a plain error), and Instagram hashtags + Meta Ad Library through Apify with the person's token (Settings →
  Connections). Milled, Email Love and Meta's library refuse a plain fetch (403); they are reached as Pinterest pins.
  Results are cached 1 hour in memory. `/find/img` proxies pictures from allow-listed hosts only. The Apify answers
  were never seen live (account over its limit on 2026-12-10): check the two normalizers on the first real run.
- `lib/blend.mjs` + `gui/blend.js` (1.2.4): shares that add up to 100; a share = rows out of 8 (largest remainder,
  at least one row per non-zero share); highest leads and wins ties; 0% = look only. Goes into the remix brief
  (`remixPlan` weights/takes) and into lead builds (`boardBlendNotes` in `prospectLine`).
- `lib/shots.mjs` (1.2.4): the 12 standard product shots, `genPrompt` (base picture), `editPrompt` (placement in %
  from boxes drawn over a reference), `runSheet` (steps for Claude in Chrome). Pictures come back through the
  Downloads watch, tagged with shot + stage (base/edit). Lead boards only; client brands have no kit yet.
- Self-test stand-in for Pinterest: `EMAIL_STUDIO_PINTEREST_API` (also `EMAIL_STUDIO_APIFY_API`).

## Release checklist

1. Bump `src/Email-Studio-App/app/VERSION` and `CHANGELOG.txt`.
2. `node build/package.mjs` (runs the leak check and the self-tests, writes `dist/`).
3. The real-machine checklist in `build/TESTING.md` (Mac with a real brand, Windows, Linux).
