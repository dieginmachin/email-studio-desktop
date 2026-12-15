// The prompt and the answer schema of every AI job. Agents read the constitution and the skills by path
// (slash commands and other MCP servers are off in these sessions, which keeps each step small).

import { boardBlendNotes } from './inspo.mjs';
const HEAD = (role) => `You are the ${role} of this Email Studio, working headless for the studio's owner.
Read CLAUDE.md first and follow it exactly. The owner is not watching this session: never ask a question here,
write questions into the files named below. Never post, comment, message, publish or send anything.`;

const str = { type: 'string' };
const arr = (items) => ({ type: 'array', items });
const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });

// more places with approved emails (Brands → Figma → More approved emails): every one goes into library.json, each entry
// tagged with its fileKey so the maker can clone from any of them
function sourcesLine(brand) {
  const src = brand.figma?.sources || [];
  if (!src.length) return '';
  return `   Also read these places (approved emails too; tag each library entry with its fileKey):\n${src.map((x) => `   - file ${x.fileKey}${x.fileName ? ` (${x.fileName})` : ''}: ${x.pages?.length ? x.pages.map((p) => `page ${p.id}${p.name ? ` "${p.name}"` : ''}`).join(', ') : 'every page that holds emails'} → \`node tools/figma.mjs frames ${brand.slug} --file ${x.fileKey}${x.pages?.length === 1 ? ` --page ${x.pages[0].id}` : ' --page <pageId>'}\``).join('\n')}`;
}

// ---- learn: library digest + rules sweep ------------------------------------------------------------------------
export const learnSchema = obj({ emails: { type: 'number' }, hardRules: { type: 'number' }, softRules: { type: 'number' }, summary: str, questions: arr(str) });
export function learnPrompt({ brand, figmaToken }) {
  return `${HEAD('librarian')}

Task: learn the brand "${brand.name}" (folder brands/${brand.slug}/).
1. Read .claude/skills/library/SKILL.md and brands/${brand.slug}/brand.json and BRAND.md.
2. Library digest: list the approved email frames ${figmaToken ? `with \`node tools/figma.mjs frames ${brand.slug}\` and read rows with \`node tools/figma.mjs dump ${brand.slug} <nodeId>\`` : 'with the Figma MCP (get_metadata on the brand page; there is no Figma token, so the REST tools are off)'}.
   Figma file: ${brand.figma.fileKey}${brand.figma.brandPageId ? `, brand page ${brand.figma.brandPageId}` : ' (find the page with the approved emails)'}${(brand.figma.referenceFiles || []).length ? `; last year's: ${brand.figma.referenceFiles.map((f) => f.key).join(', ')}` : ''}.
${sourcesLine(brand)}
   Look at 6–10 recent emails with get_screenshot. Write brands/${brand.slug}/library.json and ledger.json.
3. Rules sweep: \`node tools/pm.mjs recent ${brand.slug} --days 30\`. Write the rules into BRAND.md (hard / soft, who + when),
   and the tokens and rotation reality you observed. If a hard rule names fonts, set fonts.allowed in brand.json.
4. Anything you couldn't find or decide: one line each in "questions".
Answer with the JSON schema: how many emails you digested, how many hard and soft rules BRAND.md now has, a 2–3 sentence summary.`;
}

// ---- plan: the week ------------------------------------------------------------------------------------------------
export const planSchema = obj({
  week: str,
  summary: str,
  emails: arr(obj({ id: str, title: str, send: str, state: { type: 'string', enum: ['ready', 'edits', 'missing', 'waiting', 'designed'] }, mode: str, precedent: str, why: str })),
  questions: arr(str),
});
export function planPrompt({ brand, monday, only }) {
  return `${HEAD('studio lead')}

Task: plan the week of ${monday} for "${brand.name}" (folder brands/${brand.slug}/).
1. Read .claude/skills/intake/SKILL.md and .claude/skills/plan/SKILL.md, then BRAND.md, library.json and ledger.json.
   If library.json is missing or empty, stop and say in "summary" that the brand must be learned first.
2. \`node tools/pm.mjs week ${brand.slug} --week ${monday}\`, then \`node tools/pm.mjs task ${brand.slug} <id>\` for each brief${only?.length ? ` (only these: ${only.join(', ')}; keep the other emails already in the plan as they are)` : ''}.
   Check product links with \`node tools/products.mjs <links...>\`.
3. Pick a precedent for every ready / edits brief. Write brands/${brand.slug}/weeks/${monday}.json (the skill's shape),
   and for each email brands/${brand.slug}/emails/<taskId>/BRIEF.md (copy verbatim, tagged by slot) and PLAN.md.
4. Answer with the JSON schema: one entry per brief due that week (precedent = its name, or "" if none), plus every
   question for the client.`;
}

// ---- build / remix ---------------------------------------------------------------------------------------------------
export const buildSchema = obj({ nodeId: str, figmaUrl: str, verdict: { type: 'string', enum: ['NOT READY', 'UNVERIFIED', 'READY WITH SUBSTITUTIONS', 'READY', 'BLOCKED'] }, summary: str, blockers: arr(str) });
export function buildPrompt({ brand, emailId, monday, figmaToken, products, picked = null, version = 1, prospect = null, draftCopy = false }) {
  return `${HEAD('maker')}

Task: build the email for brief ${emailId} of "${brand.name}" in Figma.
The send date for the frame name is task.json → parsed.sendDate when the brief states one (the task's due date is often only
the design deadline). Folder: brands/${brand.slug}/emails/${emailId}/ (task.json = the brief from the board: its "notes" end with the full text of
every ClickUp doc, Monday doc or Google Doc the task links to, already opened by code; that doc is usually the real brief;
If the notes start with "--- Studio brief (fitted) ---", that block is the client's brief re-laid into the studio's labels (same words); use it to find each section, but the client's words in "--- Original brief ---" below it win wherever the two differ.
 products.json = the linked products;
assets/ = EVERY file the client attached to the task (and its linked tasks, and the same email on other boards), already
downloaded by code (assets/index.json: name, where it came from, kind, "forFigma" = a copy under Figma's 10 MB limit, "ai" =
AI-generated, needs client OK). The task's own images come FIRST: the client chose them. images/ = the linked products'
website photos (images/index.json), for flats and colours the task doesn't cover. Upload: call upload_assets (it returns one upload link per image), then send the files with
\`node tools/upload.mjs "<file>" "<upload link>" …\` (curl is blocked here); record the hashes in build.json uploadedImages. Never try
to download anything yourself. In build.json, give every row that shows a photo an "asset" (the file you used),
already read from the website; BRIEF.md and PLAN.md if the week plan made them). Week plan: brands/${brand.slug}/weeks/${monday}.json.
Figma file ${brand.figma.fileKey}; studio page ${brand.figma.studioPageId || '(not made yet: make it with recipe 1 and write the ids into brand.json)'}; sections ${JSON.stringify(brand.figma.sections || {})}.

${version > 1 ? `This is a fresh build of an email that already has v${version - 1}: name the new frame "· v${version}", write version ${version} in build.json, move the older frame(s) to 🗄 Superseded, and append a line to REVISIONS.md.\n` : ''}${picked ? precedentLine(brand, picked) : ''}${prospect ? prospectLine(prospect, emailId, brand) : ''}1. Read .claude/skills/build/SKILL.md, .claude/skills/build/design-rules.md, .claude/skills/build/figma-recipes.md, .claude/skills/preflight/SKILL.md, BRAND.md.
   If BRIEF.md is missing, do intake first (.claude/skills/intake). ${picked ? 'The precedent is already chosen (above, and match.json): don\'t pick another.' : 'The studio has no designs indexed yet: pick the precedent from the brand\'s Figma page yourself (.claude/skills/plan).'}
2. Read the MCP resource skill://figma/figma-use/SKILL.md before your first use_figma call.
3. Build it (clone, copy, photos, finishing pass). An image the brief describes that no photo shows: skill section 3b (AI image, held for client OK). ${products ? `${products} product(s) are in products.json.` : ''}
4. Write build.json exactly as the skill says (the gate reads it, the app keeps its "dossier" for this version), the decision card in Figma, DECISION.md and REPORT.md.
5. ${figmaToken ? `Run \`node tools/preflight.mjs ${brand.slug} ${emailId}\` and fix every FAIL in Figma (at most 2 rounds).` : 'There is no Figma token: run the preflight checks yourself with the Figma MCP and write preflight.json.'}
${draftCopy ? `The person asked the studio to draft the copy (New design): this brief has a goal, an offer and products but little or no copy. Write every missing line in ${brand.name}'s own voice (BRAND.md, VOICE.md if present, and the copy of its approved emails), short and specific to the offer; never invent prices, discounts, dates or claims the brief doesn't state. Write the copy you drafted into BRIEF.md under "## Drafted copy" and say "Copy drafted by the studio: needs client OK" in DECISION.md. Missing copy is never a reason to block this one.\n` : ''}If the brief can't be built (missing products, copy, or precedent), build nothing, write the questions into REPORT.md and answer verdict "BLOCKED".
Answer with the JSON schema: the new email frame's node id, its Figma URL, the verdict, a 2–3 sentence summary, blockers.`;
}


// the layout the matcher (or the person) chose: every build starts from one of the studio's own designs
function precedentLine(brand, p) {
  const other = p.brand && p.brand !== brand.slug;
  const sameFile = !p.fileKey || p.fileKey === brand.figma?.fileKey;
  return `Start from this design (${p.by === 'person' ? 'the person picked it' : 'the matcher chose it from the studio’s designs; match.json has the reasons'}): "${p.name}" (node ${p.id}${p.fileKey ? `, file ${p.fileKey}` : ''}${other ? `, from ${p.brandName || p.brand}` : ''}).
${sameFile ? 'Clone it (recipe 2).' : 'It lives in another Figma file: read it there (get_metadata, get_screenshot) and rebuild the same rows, order, sizes and spacing on the studio page (recipe 2b, "Rebuild from another file"); photos and logos come from this email\'s own assets.'}
${other ? `It's another brand's email: take its layout only (rows, order, proportions, module types). Its colours, fonts, logo, photos and copy never come along.` : ''}${(p.alternatives || []).length ? `\nIf it truly can't hold this brief (row count, products), use the next one and say why in DECISION.md: ${p.alternatives.map((a) => `"${a.name}" (node ${a.id}${a.fileKey ? `, file ${a.fileKey}` : ''})`).join('; ')}.` : ''}
Name the design you started from in build.json → precedent {nodeId, name, fileKey} and in DECISION.md.
`;
}

// a client that sends for many brands: this email's look comes from its own brand card
function prospectLine(c, emailId, brand) {
  return `This email is for ${c.name}${c.website ? ` (${c.website})` : ''}, one of ${brand.name}'s brands. Its look comes from brands/${brand.slug}/emails/${emailId}/prospect.json (logo, colours, fonts, read from its website): use ${c.name}'s logo, colours and the closest Figma font to ${c.fonts?.[0]?.value || 'its web font'}${c.error ? ` (the website couldn't be read: ${c.error}; take the look from the photos and the brief, and say so in DECISION.md)` : ''}. ${brand.name}'s rules in BRAND.md still apply to everything.${c.products?.length || c.about || c.research ? `
The same file also holds what the app read about ${c.name}: ${[c.products?.length ? `its products with real names, prices and photos (products)` : null, c.about?.text ? 'its own story (about.text)' : c.about?.pictures?.length ? `its story, typed inside pictures (${c.about.pictures.map((x) => x.file).join(', ')}: open them)` : null, c.offers?.length ? 'the offers on its site (offers)' : null, c.language?.name ? `its language (${c.language.name})` : null, c.research?.text ? 'research notes from the web (research.text)' : null].filter(Boolean).join(', ')}. Use them for photos and wording; never show a price, offer or claim that is not in the brief or in that file.
Pictures chosen on the lead's board are already in assets/ as "lead-…" files (assets/index.json: from "lead board", board = where it was found, page = the page it came from). Use those before anything else, and only those or the brief's files: never a picture from another brand. The person checks where every part came from, so in build.json write for every row "from" (the design and row its layout was borrowed from) and "asset" (the assets/ file it shows, or None).` : ''}${boardBlendNotes(brand.slug, c.slug)}
`;
}

export function remixPrompt({ brand, emailId, notes, version }) {
  return `${HEAD('maker')}

Task: make version ${version + 1} of email ${emailId} of "${brand.name}" from a person's review notes.
Folder: brands/${brand.slug}/emails/${emailId}/ (build.json, DECISION.md, preflight.json, REPORT.md, REVISIONS.md).
The notes, verbatim:
"""
${notes}
"""
1. Read .claude/skills/build/SKILL.md (section "Remix"), design-rules.md, figma-recipes.md, .claude/skills/preflight/SKILL.md, BRAND.md.
2. Read the MCP resource skill://figma/figma-use/SKILL.md before your first use_figma call.
3. Clone the current version, apply ONLY what the notes ask (still reshuffle only, still brief copy only), name it "· v${version + 1}",
   move v${version} to 🗄 Superseded, update build.json (version ${version + 1}, the new nodeId) and DECISION.md, append to REVISIONS.md.
4. Run \`node tools/preflight.mjs ${brand.slug} ${emailId}\` (exit 2 = no token: check with the MCP yourself) and fix FAILs.
If a note asks for something the constitution forbids (new elements, copy not in the brief), don't do it: say so in REPORT.md.
Answer with the JSON schema.`;
}

export function fixPrompt({ brand, emailId, fails }) {
  return `The gate found these hard failures on email ${emailId}:
${fails.map((f) => `- ${f}`).join('\n')}
Fix each one at the source in Figma (reshuffle only, brief copy only), update build.json if images or rows changed, then run
\`node tools/preflight.mjs ${brand.slug} ${emailId}\` again. Answer with the JSON schema.`;
}

// ---- review: the copy check, with every client comment ------------------------------------------------------------------
export const reviewSchema = obj({ copyVerdict: { type: 'string', enum: ['ADMIT', 'ADMIT WITH PATCHES', 'BOUNCE', 'UNVERIFIED'] }, summary: str, copySource: str, patches: { type: 'number' }, notChecked: arr(str) });
export function reviewPrompt({ brand, emailId, version, figmaToken, design }) {
  return `${HEAD('reviewer')}

Task: check the copy of email ${emailId} of "${brand.name}" (version ${version}) against its brief and every client comment.
Folder: brands/${brand.slug}/emails/${emailId}/ (task.json, BRIEF.md, products.json, build.json, comments.json; work in review/).
1. Read .claude/skills/copy-check/SKILL.md and BRAND.md (who may change copy).
   A fitted studio brief at the top of task.json's notes is a layout aid only: check the copy against the "--- Original brief ---" (the client's own text).
2. comments.json is already collected (\`checked\` and \`notChecked\` say which channels were read). Read every comment.
3. Find and save the copy verbatim, run \`node tools/copy.mjs extract ...\`, write review/patches.json.
4. ${design ? 'review/design.json is ready (read from Figma by code).' : `Write review/design.json yourself with the Figma MCP (${figmaToken ? 'the code read failed' : 'there is no Figma token'}). Read the MCP resource skill://figma/figma-use/SKILL.md before your first use_figma call.`}
   Look at the email with get_screenshot (frame in build.json) to verify design notes and copy baked into images.
5. \`node tools/copy.mjs bounce ${brand.slug} ${emailId}\`, then write review/REVIEW.md.
Never edit the email in Figma. Answer with the JSON schema: copyVerdict (UNVERIFIED only if there is no copy anywhere),
a 2–3 sentence summary naming the blocking lines, where the copy came from, how many patches you used, and every
channel or asset you could not open.`;
}

// ---- fit: any brief (or a whole plan of emails) re-laid into the studio brief, the copy word for word -------------------------
export const fitSchema = obj({
  summary: str,
  briefs: arr(obj({ name: str, vault: str, markdown: str, missing: arr(str) })),
  questions: arr(str),
});
export function fitPrompt({ brand, source, count, ask }) {
  return `${HEAD('intake sorter')}

Task: fit a brief written in the client's own format into the studio brief, so the studio reads it the same way every time.
1. Read briefs/STUDIO-BRIEF.md (the format) and briefs/vault/INDEX.md (one studio brief per kind of email). Then read the
   brief as written: ${source}
   ${count > 1 ? `It looks like a plan of about ${count} emails: write ONE studio brief per email, in send order.` : 'If it holds more than one email (a campaign plan, a calendar, a strategy doc), write ONE studio brief per email, in send order.'}
2. For each email, pick the closest vault template (its id in INDEX.md; read that file in briefs/vault/) and write the studio
   brief in markdown: that template's labels and section headings, in its order (sections the client gave no copy for are
   left out). vault = the template's id ("" if none fits; then use briefs/STUDIO-BRIEF.md). Never copy the template's
   example copy or its angles into the brief: they are examples, not the client's words.
   - Every word of copy (subject, preview, headlines, body, CTA labels, footer lines) is copied EXACTLY as the client wrote
     it: same words, spelling, punctuation, emoji, merge tags and language. Never translate, shorten, fix or invent copy.
   - Design notes, image ideas, layout notes and links go on their own labelled lines ("Design note:", "Layout:", URLs).
   - An instruction about the email ("we want to say hi and give 10% off", "show bestsellers") is not copy: put it under
     "## Notes for the designer", and list the copy it asks for under "missing". Only words the client wrote to appear in
     the email are copy.
   - A brief in two languages: one studio brief per language, unless the client asked for one bilingual email.
   - A value the client didn't give: leave the label out (never write a guess). Add what's missing to "missing", in a few plain words.
   - Send date: from the brief, else from the doc's or task's name ("Brand - 23/11 - Topic" = 23 November). Day/month
     unless the brief is clearly US. Write it as DD/MM/YYYY plus the time if given.
   - "Template:" only when the client named an existing email or layout to reuse; otherwise "Template: none".
   - Products: their URLs, one per line, under "## Products" (with "Layout:" if the client described the grid). A product
     the client named without a link: its name alone on its own line there, exactly as written (the studio looks up
     its page on the website after you answer). Don't list a named product under "missing" just for its link.
3. name = a short name for the email ("Black Friday launch", "Welcome 1"). summary = one plain sentence for the owner:
   how many emails, and what's missing overall. questions = what to ask the client (empty if nothing).
Brand: ${brand.name} (${brand.slug}). Don't open Figma or the web. Don't write files: answer with the JSON schema only.${ask ? `\nThe owner adds: "${ask}"` : ''}`;
}

// ---- suggest: three approved emails to build a brief from (the person picks) ------------------------------------------------
export const suggestSchema = obj({ summary: str, suggestions: arr(obj({ id: str, name: str, fileKey: str, why: str })) });
export function suggestPrompt({ brand, emailId, ask }) {
  return `${HEAD('studio lead')}

Task: suggest the three best approved emails of "${brand.name}" to build brief ${emailId} from. A person will pick one.
1. Read brands/${brand.slug}/emails/${emailId}/task.json (the brief; its notes include any linked doc), BRAND.md, library.json
   and ledger.json, and .claude/skills/plan/SKILL.md (precedent and rotation rules).
2. If the brief names a template, that email is suggestion 1 (find it in library.json by name).
3. Pick three different library entries that fit the brief's kind, product count and send date, best first. Respect the
   rotation rules (don't suggest the hero used in the last sends).${ask ? `\nThe person adds: "${ask}"` : ''}
Do not open Figma. Answer with the JSON schema: each suggestion's library id, its exact name, its fileKey ("" = the brand's
main file) and one sentence on why it fits this brief.`;
}

// ---- extract: a whole brand from its Figma files and its website ----------------------------------------------------------
export const extractSchema = obj({ emails: { type: 'number' }, hardRules: { type: 'number' }, softRules: { type: 'number' }, summary: str, questions: arr(str) });
export function extractPrompt({ brand, figmaToken, board }) {
  return `${HEAD('librarian')}

Task: extract the brand "${brand.name}" (folder brands/${brand.slug}/) from what the person gave: its Figma file(s) of approved
emails and its website. Everything you write must come from those sources, the way this studio understands a brand and
builds emails (reshuffle only approved rows, brief copy only, the website wins for products).
Already read by code: brands/${brand.slug}/site.json (the website: name, what it sells, fonts and colours in its CSS, navigation)
and brands/${brand.slug}/scan.json (every Figma page that holds this brand's emails, the brand code, dates, fonts used).
${figmaToken ? '' : 'There is no Figma token: scan.json may be empty. Find the email frames with the Figma MCP (get_metadata on the pages), only on pages whose frame names carry this brand\'s code; skip agent, test and archive pages.\n'}
1. Read CLAUDE.md, .claude/skills/library/SKILL.md, brand.json, BRAND.md (a template), site.json and scan.json.
2. Library digest (skill section A) over every place in brand.json → figma (main page + figma.sources): library.json, ledger.json.
   Look at 8–12 recent emails with get_screenshot before you describe anything.
3. Write BRAND.md as this brand's rule book. Keep the template's sections and hard rules, and fill:
   - "## Identity" (add it first): what the brand is and sells and for whom (site.json description and navigation), its
     voice as seen in its approved emails (how headlines and CTAs are written: describe, never write new copy), the logo
     and the website's own fonts and colours.
   - Tokens: colours with how often, type per role (hero, section title, product title, body, button) from the emails
     (scan.json fonts), buttons, row padding. Where the emails and the website differ, the emails win: say so.
   - Row families and rotation reality, Imagery, Special sends (sale sets, STORE twins, letters) as observed.
   - Hard rules only from what every email does (footer, logo, grounds); everything else soft. Each line says where you saw it.
4. brand.json: set frame.width, and fonts.allowed to the fonts the emails really use (body + headings).
5. ${board ? `Rules sweep (skill section B): \`node tools/pm.mjs recent ${brand.slug} --days 30\`.` : 'No board is connected yet: skip the rules sweep and say so in "questions".'}
6. If brands/${brand.slug}/examples.json exists (example briefs the person gave), add "## How briefs arrive" to BRAND.md: where the
   copy lives (task text, a linked doc, a table, attachments), which field or column means ready, and the labels this client uses.
Anything you couldn't find or decide: one line each in "questions". Answer with the JSON schema.`;
}

// ---- approve ------------------------------------------------------------------------------------------------------
export const approveSchema = obj({ ok: { type: 'boolean' }, summary: str });
export function approvePrompt({ brand, emailId, by, version }) {
  return `${HEAD('reviewer')}

Task: ${by || 'The owner'} approved email ${emailId} of "${brand.name}" at version ${version}.
Read .claude/skills/review/SKILL.md and brands/${brand.slug}/emails/${emailId}/build.json, then move the email and its card into
✅ Approved (sections in brands/${brand.slug}/brand.json), append it to ledger.json and add the approval line to REPORT.md.
Read the MCP resource skill://figma/figma-use/SKILL.md before your first use_figma call. Answer with the JSON schema.`;
}

// ---- ping: is everything connected? (cheap) -----------------------------------------------------------------------------
export const pingSchema = obj({ figmaUser: str, ok: { type: 'boolean' }, note: str });
export const pingPrompt = () => `Health check for the Email Studio. Call the Figma MCP tool whoami once. Answer with the JSON schema:
figmaUser = the name or email it returns ("" if it failed), ok = whether it worked, note = the error if it failed. Do nothing else.`;

// ---- ask: a request in the person's words (Requests) ---------------------------------------------------------------------
// The agent does what it can in the studio folder (read, run tools, edit a brand's files) and names the app's own actions
// (sync, learn, plan, library, new brand) in "actions": the app runs those after it answers. It never touches a board.
export const askSchema = obj({
  reply: str,
  actions: arr(obj({ do: { type: 'string', enum: ['sync', 'learn', 'plan', 'library', 'new-brand'] }, brand: str, week: str, name: str, website: str, figma: arr(str), boards: arr(str), agency: str })),
  needs: arr(obj({ what: { type: 'string', enum: ['token-clickup', 'token-asana', 'token-monday', 'token-figma', 'answer'] }, text: str })),
});
export function askPrompt({ text, brand, brands, today, resumed = false }) {
  if (resumed) return `The person answered in the same thread:\n"""\n${text}\n"""\nSame rules as before. Answer with the JSON schema.`;
  return `You are the studio assistant of this Email Studio. The person typed a request in the Studio's Requests space; the app
shows your "reply" to them. Read CLAUDE.md first. Today is ${today}.

The request${brand ? ` (about the brand "${brand.name}", folder brands/${brand.slug}/)` : ''}:
"""
${text}
"""

The brands (agency → brand · board · Figma):
${brands.map((b) => `- ${b.agency || 'No agency'} → ${b.name} (brands/${b.slug}) · ${b.board || 'no board'} · ${b.figma ? 'Figma file set' : 'no Figma file'}`).join('\n') || '- none yet'}

What you can do yourself:
- Read anything in the studio folder (never secrets/). Edit brands/<slug>/brand.json and BRAND.md. Never edit tools/ or CLAUDE.md.
- Boards, read-only: \`node tools/pm.mjs boards clickup --find <text>\` (every list the token sees, with ids; "asana" for projects,
  "monday" for boards),
  \`node tools/pm.mjs statuses <brand>\`, \`week|task|comments|recent <brand> …\`.
- Connect a brand to a board: in brand.json → pm set tool ("clickup"/"asana"/"monday"), clickup {teamId, listId, listName} (or asana
  {workspaceGid, projectGid, projectName}, or monday {boardId, boardName, workspaceName}), statusField "(status)" (Monday: the
  status column's title, or "(status)" for its first status column), ready / edits / designed (status names from \`statuses\`),
  review (the statuses that mean a designer handed an email in for internal review, e.g. ["internal review"]),
  toDesigner {changes, approved} (where the task goes when the person sends changes / approves), and nameFilter when the
  list holds several brands' tasks (a word in their task names). Then put {"do":"sync","brand":slug} in actions.
- Brands' agency: brand.json → agency {name, code}.
- Figma: the Figma MCP tools (read only unless the request is clearly about changing a file).

What the app does after you answer (list them in "actions"; fill unused fields with ""/[]):
- sync: read the brand's board again (new briefs, client approvals, designers' hand-ins). brand "" = every brand.
- learn: build the brand's library and rule book. plan: plan a week (week = its Monday, YYYY-MM-DD). library: sort its templates.
- new-brand: set up a new client brand: name, website, figma (Figma file links, at least one), boards (ClickUp/Asana/Monday links), agency.

Rules:
- Tokens: you can't see or set them. If one is missing, add a need (token-clickup / token-asana / token-monday / token-figma) and say so.
- Never post, comment, move or edit anything on a board, and never message anyone. Reviews go to designers only when the
  person clicks "Send to designer" in the Studio.
- If you need a choice or a fact from the person, ask it in "reply" and add a need {what:"answer"}. Don't guess ids.
- reply: plain, short words to the person: what you did, what the app will do now, what's left. No file paths unless asked.
Answer with the JSON schema.`;
}

// ---- References: read new pictures, write a presentation, draw a dossier ------------------------------------------------------
export const refTagSchema = obj({ items: arr(obj({ id: str, title: str, kind: str, patterns: arr(str), note: str })) });
export function refTagPrompt({ items, kinds, patterns }) {
  return `${HEAD('librarian')}

Task: read the new references. Each one is a picture of an email design someone saved as a reference.
For each file below, open it with Read (it is an image) and answer what it is. Do not open anything else.
${items.map((i) => `- id ${i.id} · ${i.file}${i.title ? ` · named "${i.title}"` : ''}`).join('\n')}

For every id return:
- title: a short plain name for the design (brand if you can read it, then what the email is), at most 8 words
- kind: exactly one of: ${kinds.join(' | ')}
- patterns: the 1 to 5 layout patterns it uses, picked from this list when one fits: ${patterns.join('; ')}. Name a pattern not on the list only when none fits.
- note: one sentence on what makes the layout work (structure, not taste)
A picture that is not an email design: kind "Product", patterns [], note "Not an email design."`;
}

export const presentSchema = obj({ summary: str, figmaUrl: str, slides: arr(obj({ ref: str, headline: str, points: arr(str) })) });
export function presentPrompt({ p, figma, fileKey }) {
  return `${HEAD('reviewer')}

Task: write the presentation "${p.title}"${p.brandName ? ` for "${p.brandName}"` : ''}. It walks a client or a team through ${p.slides.length} email design${p.slides.length === 1 ? '' : 's'}.
The designs, in order:
${p.slides.map((s, i) => `${i + 1}. ref ${s.ref} · ${s.title} · ${s.kind} · from ${s.source}${s.patterns.length ? ` · patterns: ${s.patterns.join(', ')}` : ''}${s.img?.startsWith('/refs/file/') ? ` · picture: references/files/${decodeURIComponent(s.img.slice(11))}` : ''}${s.link ? ` · ${s.link}` : ''}`).join('\n')}
${p.notes ? `What the person wants it to say:\n<<<\n${p.notes}\n>>>\n` : ''}
For every design write a headline (what this email is for, at most 10 words) and 2 to 4 points: what the layout does, why it
fits this brand or this kind of email, and what to decide. Plain words, no praise, only what can be seen in the design${p.brand ? ` or read in brands/${p.brand}/BRAND.md` : ''}.
Return them with the same ref ids, plus a summary of at most 3 sentences for the last slide.
${figma ? `Then build it in Figma, file ${fileKey}:
1. Read the MCP resource skill://figma/figma-use/SKILL.md before your first use_figma call.
${p.model ? `2. Open ${p.model} first: it is a presentation this studio already made. Match its slide size, order, type sizes and spacing; never copy its words or images.` : '2. Slides are 1920 × 1080 frames in one row, 120 apart, on a page named "🎤 Presentations" (create it when missing).'}
3. Slides: a cover (title, brand, date), one slide per design (the design placed at the left as a copy of its frame, scaled to fit; the headline and points at the right), a last slide with the summary and next steps.
4. Use the brand's own text styles and colours when the file has them. Never edit the designs themselves.
Return figmaUrl = the link to the cover slide.` : 'Do not open Figma. Return figmaUrl as an empty string.'}`;
}

export const refDossierSchema = obj({ ok: { type: 'boolean' }, figmaUrl: str, summary: str });
export function refDossierPrompt({ dz }) {
  const i = dz.item;
  return `${HEAD('reviewer')}

Task: draw the dossier of the reference "${i.title}" in Figma, next to its frame (file ${i.figma.fileKey}, frame ${i.figma.nodeId}).
1. Read the MCP resource skill://figma/figma-use/SKILL.md before your first use_figma call.
2. Never change the frame itself. Create one new frame named "📋 Dossier · ${String(i.title).replace(/"/g, '')}" 80 px to the right of it, 720 wide, auto height.
3. On it, as plain text blocks in this order:
   - What it is: ${dz.facts.map(([k, v]) => `${k}: ${v}`).join(' · ')}
   - What you can do with it: ${dz.can.join(' ')}
   - What it can't do: ${dz.cannot.join(' ') || 'nothing noted'}
   - Row by row: read the frame's top-level layers and write one line per row (its name, what it holds, its height)
   - Built from it: ${dz.builtFromIt.length ? dz.builtFromIt.map((c) => c.title).join('; ') : 'nothing yet'}
4. Use the file's own text styles when it has them; otherwise 14 px regular for lines and 20 px semibold for headings.
Return figmaUrl = the link to the dossier frame, and a one-sentence summary.`;
}
