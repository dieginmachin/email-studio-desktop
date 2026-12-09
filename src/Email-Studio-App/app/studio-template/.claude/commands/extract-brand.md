---
description: Extract a brand by hand from its Figma file(s), website and board (what the app's Extract a brand does)
argument-hint: <brand name> <website> <figma link> [more figma links] [board link]
---
Extract the brand from: $ARGUMENTS. Follow CLAUDE.md. Everything you write must come from these sources.

## 0 · The brand folder
- The slug is the name in lowercase, with dashes (`Northwind Bikes` → `northwind-bikes`).
- If `brands/<slug>/` already exists, stop and ask before going on: this rewrites its rule book and library.
- Otherwise copy `brands/_TEMPLATE/` to `brands/<slug>/`, replace `{{BRAND}}` in `BRAND.md` with the name, and set in `brand.json`: `slug`, `name`, `website`, `createdAt` (now), and `figma.fileUrl` (the first link), `figma.fileKey`, `figma.extractFrom` (every Figma link).

## 1 · Website (code, no AI)
`node tools/site.mjs <website>` → save the output as `brands/<slug>/site.json`. If it reports an error, say so and go on.

## 2 · Figma (code, needs the Figma token)
`node tools/scan.mjs <figma link> [more links]` → save the output as `brands/<slug>/scan.json`.
- **No `main` in the output: stop.** Show its `note`. The links hold no approved emails outside the studio's own pages (🤖, archive, tests, variations). Ask for the page or file with the brand's approved emails.
- Otherwise update `brand.json`: `figma.fileKey`, `figma.fileName`, `figma.brandPageId` from `main`; `figma.sources` from `sources` (fileKey, fileName, pages: [{id: pageId, name: pageName}]); `code` from `code` if the brand has none; `frame.width` from `width`.
- If scan.mjs says there is no Figma token (never open `secrets/` yourself), skip this step. In step 4 find the email frames with the Figma MCP (`get_metadata` on the pages), only on pages whose frame names carry the brand's code. Never use agent, archive, test or variation pages.

## 3 · Board (optional)
If a board link was given: find it with `node tools/pm.mjs boards clickup --find "<name>"` (or `asana`, or `monday`). If nothing is found (a list shared by several brands is often named after the agency), run it again without `--find` and match the link's id. Set `pm.tool` and `pm.clickup.listId`, `pm.asana.projectGid` or `pm.monday.boardId` (with `boardName`) in `brand.json`. If the board is shared by several brands, set `pm.nameFilter` to the brand name. A link to a single task is an example brief: read it with `node tools/pm.mjs task <slug> <taskId>` and keep what you learn for step 4.6.

## 4 · Rule book and library (the librarian)
1. Read CLAUDE.md, `.claude/skills/library/SKILL.md`, `brand.json`, `BRAND.md` (a template), `site.json` and `scan.json`.
2. Library digest (skill section A) over every place in `brand.json` → `figma` (main page and `figma.sources`): write `library.json` and `ledger.json`. Look at 8–12 recent emails with `get_screenshot` before you describe anything.
3. Write `BRAND.md` as this brand's rule book. Keep the template's sections and hard rules, and fill:
   - `## Identity` (first): what the brand is and sells and for whom (from `site.json`), its voice as seen in its approved emails (describe, never write new copy), the logo, the website's fonts and colours.
   - Tokens: colours and how often they appear, type per role (hero, section title, product title, body, button) from the emails, buttons, row padding. Where the emails and the website differ, the emails win: say so.
   - Row families and rotation, imagery, special sends (sale sets, letters) as observed.
   - Hard rules only from what every email does (footer, logo, grounds). Everything else is soft. Each line says where you saw it.
4. `brand.json`: set `fonts.allowed` to the fonts the emails really use (body and headings).
5. With a board and a token: rules sweep (skill section B) with `node tools/pm.mjs recent <slug> --days 30`. Without: skip it and list it under questions.
6. If you read example briefs, add `## How briefs arrive` to `BRAND.md`: where the copy lives (task text, linked doc, table, attachments), which field means ready, and the client's own labels.

End with: approved emails in the library, the number of hard and soft rules, the pages used and skipped (from `scan.json`), and one line per open question. The app shows the brand on its next refresh.

Read only in Figma and on the board. Post nothing to the board or the client.
