// Workflows: recipes you install once and run with one form. A recipe is a list of steps; each step is done by the app
// (plain code: read a website, gather pictures, open a folder), by you (Pomelli in the browser, picking pictures), or by
// Claude (a chat turn you can open and follow). The run waits at your steps and goes on by itself after the others.
//
//   app/workflows/<id>.json              the library that ships with the app
//   studio/workflows/installed/<id>.json what you installed (your copy: steps you turned off, numbers you changed)
//   studio/workflows/runs/<run>.json     every run, step by step, with what each step left
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { APP_DIR, STUDIO_DIR } from './paths.mjs';
import { readJson, writeJson } from './store.mjs';

const LIB = join(APP_DIR, 'workflows');
const MINE = join(STUDIO_DIR, 'workflows', 'installed');
const RUNS = join(STUDIO_DIR, 'workflows', 'runs');
const SAFE = /^[a-z0-9-]{1,50}$/;
export const WHO = { lead: 'app', board: 'app', pinterest: 'app', pomelli: 'you', pick: 'you', claude: 'claude', brand: 'app', refs: 'claude', mine: 'you', make: 'claude', doc: 'app' };
const CLAUDE_KINDS = new Set(['claude', 'refs', 'make']);
const PENDING = new Set(['queued', 'running']);
let D = null; // { bus, startLead, readLead, sendChat, gatherBoard, pomelliBrief, watchDownloads, watchState, stopWatch, openFolder, boardSummary }

export function initWorkflows(deps) {
  D = deps;
  // a Claude step is done when its chat turn is
  D.bus.on('chat', (e) => {
    if (e?.kind !== 'done') return;
    for (const r of activeRuns()) {
      const s = r.steps[r.at];
      if (CLAUDE_KINDS.has(s?.kind) && s.state === 'running' && s.chat === e.id) { finish(r, { note: s.kind === 'refs' ? refsNote(r) : 'Claude finished: open the chat to see what it did.' }); advance(r); }
    }
  });
  // the lead doc waits for the lead's builds; when one finishes, the run goes on (and a doc already made is made again)
  D.bus.on('job', (e) => {
    if (!e || PENDING.has(e.status) || !['build', 'remix'].includes(e.type)) return;
    for (const r of activeRuns()) if (r.steps[r.at]?.kind === 'doc' && r.ctx.ws === e.brand) advance(r);
    try {
      const slug = D.emailLead?.(e.brand, e.target);
      if (slug && D.docState(e.brand, slug)) D.buildLeadDoc(e.brand, slug, { run: listRuns().find((r) => r.ctx?.ws === e.brand && r.ctx?.lead === slug) || null });
    } catch {}
  });
  // Pomelli: the step closes itself when the pictures asked for are in
  D.bus.on('inspo', (e) => {
    for (const r of activeRuns()) {
      const s = r.steps[r.at];
      // the brand step: your browser's capture came in
      if (s?.kind === 'brand' && s.state === 'waiting' && r.ctx.ws === e?.ws && r.ctx.lead === e?.lead && D.readCard(r.ctx.ws, r.ctx.lead)?.captured) {
        finish(r, { note: brandNote(r) });
        r.state = r.state === 'done' ? 'done' : 'running';
        advance(r);
        continue;
      }
      if (s?.kind === 'pomelli' && s.state === 'waiting' && r.ctx.ws === e?.ws && r.ctx.lead === e?.lead) {
        const w = D.watchState(r.ctx.ws, r.ctx.lead);
        s.note = w.watching ? `${w.got} of ${w.want} Pomelli images in` : s.note;
        save(r);
        if (w.watching && w.got >= w.want) { finish(r, { note: `${w.got} Pomelli images on the board` }); advance(r); }
      }
    }
  });
}

// ---- the library ---------------------------------------------------------------------------------------------------------------
const readDir = (d) => (existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => readJson(join(d, f), null)).filter((w) => w?.id && SAFE.test(w.id)) : []);
export function library() {
  const mine = Object.fromEntries(readDir(MINE).map((w) => [w.id, w]));
  const lib = readDir(LIB);
  return {
    library: lib.map((w) => ({ ...w, installed: !!mine[w.id] })),
    installed: Object.values(mine).map((w) => ({ ...w, steps: w.steps.map((s) => ({ ...s, who: WHO[s.kind] || 'app' })), fromLibrary: lib.some((x) => x.id === w.id) })),
    runs: listRuns().slice(0, 12),
  };
}
export function install(id) {
  if (!SAFE.test(String(id))) throw new Error('Bad workflow.');
  const w = readJson(join(LIB, `${id}.json`), null);
  if (!w) throw new Error(`No workflow "${id}" in the library.`);
  mkdirSync(MINE, { recursive: true });
  writeJson(join(MINE, `${id}.json`), { ...w, installedAt: new Date().toISOString() });
  return library();
}
export function uninstall(id) {
  if (!SAFE.test(String(id))) throw new Error('Bad workflow.');
  rmSync(join(MINE, `${id}.json`), { force: true });
  return library();
}
// your copy: turn steps off and change their numbers (Pomelli images, how many emails)
export function tune(id, { off = [], settings = {} } = {}) {
  const f = join(MINE, `${id}.json`);
  const w = SAFE.test(String(id)) ? readJson(f, null) : null;
  if (!w) throw new Error('Install it first.');
  w.steps = w.steps.map((s) => ({ ...s, off: off.includes(s.id) && s.kind !== 'lead', settings: { ...(s.settings || {}), ...(settings[s.id] || {}) } }));
  writeJson(f, w);
  return library();
}

// ---- runs ----------------------------------------------------------------------------------------------------------------------
const runFile = (id) => join(RUNS, `${id}.json`);
const save = (r) => { mkdirSync(RUNS, { recursive: true }); r.updatedAt = new Date().toISOString(); writeJson(runFile(r.id), r); D?.bus.emit('workflow', { id: r.id, state: r.state, at: r.at }); return r; };
export function listRuns() {
  return existsSync(RUNS) ? readdirSync(RUNS).filter((f) => f.endsWith('.json')).map((f) => readJson(join(RUNS, f), null)).filter(Boolean).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt))) : [];
}
const activeRuns = () => listRuns().filter((r) => r.state === 'running' || r.state === 'waiting');
export function getRun(id) {
  const r = /^w[a-z0-9]+$/.test(String(id)) ? readJson(runFile(id), null) : null;
  if (!r) throw new Error('No such run.');
  return r;
}

export async function startRun(id, inputs = {}) {
  const w = SAFE.test(String(id)) ? readJson(join(MINE, `${id}.json`), null) : null;
  if (!w) throw new Error('Install the workflow first.');
  for (const i of w.inputs || []) if (i.required && !String(inputs[i.key] || '').trim()) throw new Error(`${i.label}: needed.`);
  if (inputs.url && !/^https?:\/\//i.test(inputs.url)) inputs.url = `https://${String(inputs.url).trim()}`;
  const r = {
    id: `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, workflow: w.id, name: w.name, inputs, state: 'running', at: 0,
    startedAt: new Date().toISOString(), ctx: {},
    steps: w.steps.filter((s) => !s.off).map((s) => ({ id: s.id, kind: s.kind, label: s.label, who: WHO[s.kind] || 'app', settings: s.settings || {}, state: 'todo' })),
  };
  save(r);
  advance(r);
  return r;
}

function finish(r, patch = {}) {
  const s = r.steps[r.at];
  Object.assign(s, { state: 'done', endedAt: new Date().toISOString() }, patch);
  r.at++;
  if (r.at >= r.steps.length) { r.state = 'done'; r.endedAt = new Date().toISOString(); }
  save(r);
}
function fail(r, e) {
  Object.assign(r.steps[r.at], { state: 'failed', error: e.message || String(e), endedAt: new Date().toISOString() });
  r.state = 'failed';
  save(r);
}

// run the steps the app can do, until one needs you or Claude
async function advance(r) {
  while (r.state === 'running' && r.at < r.steps.length) {
    const s = r.steps[r.at];
    s.startedAt = new Date().toISOString();
    s.state = s.who === 'you' ? 'waiting' : 'running';
    r.state = s.who === 'you' ? 'waiting' : 'running';
    save(r);
    try {
      if (s.kind === 'lead') {
        // a website that can't be read stops the run here, before anything is filed
        const site = await D.readLead(r.inputs.url);
        if (site?.error && !(s.settings.blocked === 'browser' && D.isBlocked(site))) throw new Error(`${site.error} Check the address and try the step again.`);
        const settings = { ...s.settings, from: r.inputs.from || s.settings.from || 'closest' };
        const out = await D.startLead({ url: r.inputs.url, settings, text: r.inputs.idea ? `Idea: ${r.inputs.idea}` : '' });
        r.ctx = { ws: out.workspace.slug, wsName: out.workspace.name, lead: out.prospect.slug, name: out.prospect.name, display: out.display, hidden: out.hidden };
        finish(r, { note: `${out.prospect.name} filed in ${out.workspace.name}` });
      } else if (s.kind === 'board') {
        const b = await D.gatherBoard(r.ctx.ws, r.ctx.lead, { readLead: D.readLead });
        finish(r, { note: `${b.items.length} pictures on the board (${b.items.filter((x) => x.pick).length} chosen)` });
      } else if (s.kind === 'pomelli') {
        const count = Number(s.settings.count) || 6;
        s.brief = D.pomelliBrief(r.ctx.ws, r.ctx.lead, { count, idea: r.inputs.idea || '' });
        s.note = `Waiting for ${count} images from Pomelli`;
        save(r);
        return; // you open Pomelli from the run (the app copies the brief and watches Downloads)
      } else if (s.kind === 'pick') {
        const b = D.boardSummary(r.ctx.ws, r.ctx.lead);
        s.note = b ? `${b.picked} of ${b.items} pictures chosen` : 'Open the board and pick';
        save(r);
        return;
      } else if (s.kind === 'claude') {
        const b = D.boardSummary(r.ctx.ws, r.ctx.lead);
        const extra = b?.picked ? `\n- The lead's board has ${b.picked} pictures picked for the emails (the builds get them as "lead-…" files in assets/). Plan the emails around them; name in each brief which picture goes where.` : '';
        const c = D.sendChat({ text: r.ctx.display, hidden: `${r.ctx.hidden}${extra}`, lead: false, auto: true });
        s.chat = c.id;
        s.note = 'Claude is working in a chat';
        save(r);
        return; // the chat's "done" event finishes it
      } else if (s.kind === 'brand') {
        // brand basics from the website; a site that blocks automated readers is read in your browser instead
        const card = D.readCard(r.ctx.ws, r.ctx.lead);
        if (!card?.captured && D.isBlocked(card)) {
          const cap = D.startCapture(r.ctx.ws, r.ctx.lead);
          Object.assign(s, { state: 'waiting', capture: { site: cap.site, file: cap.file }, note: `${card.host} blocks automated readers: read it in your browser (copy the capture script, run it on the site)` });
          r.state = 'waiting';
          save(r);
          return; // the capture file coming in finishes it (the "inspo" event)
        }
        if (!card?.captured) await D.gatherBoard(r.ctx.ws, r.ctx.lead, { readLead: D.readLead });
        finish(r, { note: brandNote(r) });
      } else if (s.kind === 'refs') {
        const c = D.sendChat({ text: `Gather references for ${r.ctx.name}: its socials, competitors, lookalike sites, Pinterest and email references, onto its board.`, hidden: refsPrompt(r), lead: false, auto: true });
        Object.assign(s, { chat: c.id, note: 'Claude is gathering references in a chat' });
        save(r);
        return;
      } else if (s.kind === 'mine') {
        const b = D.boardSummary(r.ctx.ws, r.ctx.lead);
        s.note = `${b?.items || 0} on the board: add your own pictures and links, then carry on`;
        save(r);
        return;
      } else if (s.kind === 'make') {
        const out = await D.startLead({ url: r.inputs.url, settings: { ...s.settings, workspace: r.ctx.ws, from: r.inputs.from || s.settings.from || 'closest', name: r.ctx.name }, text: r.inputs.idea ? `Idea: ${r.inputs.idea}` : '' });
        const b = D.boardSummary(r.ctx.ws, r.ctx.lead);
        const c = D.sendChat({ text: out.display, hidden: `${out.hidden}${b?.picked ? `\n- The lead's board has ${b.picked} pictures picked for the emails (the builds get them as "lead-…" files in assets/). Plan the emails around them; name in each brief which picture goes where.` : ''}${docPrompt(r)}`, lead: false, auto: true });
        Object.assign(s, { chat: c.id, note: 'Claude is planning in a chat' });
        save(r);
        return;
      } else if (s.kind === 'doc') {
        const ids = D.leadEmails(r.ctx.ws, r.ctx.lead).map((x) => x.id);
        const waiting = D.jobs().filter((j) => j.brand === r.ctx.ws && ids.includes(j.target) && PENDING.has(j.status) && ['build', 'remix'].includes(j.type));
        if (waiting.length && !s.now) { s.note = `Waiting for ${waiting.length} build${waiting.length > 1 ? 's' : ''} to finish (or make the doc now)`; save(r); return; }
        const doc = D.buildLeadDoc(r.ctx.ws, r.ctx.lead, { run: r });
        r.ctx.doc = doc.url;
        finish(r, { note: `The lead doc: ${doc.built} of ${doc.emails} email${doc.emails === 1 ? '' : 's'} built, ${doc.ads} ad concepts, ${doc.pictures} pictures and links${doc.built < doc.emails ? '. It is made again by itself when a build finishes.' : ''}`, doc: doc.url });
      } else if (s.kind === 'pinterest') {
        if (s.settings.open) D.openFolder(r.ctx.ws, r.ctx.lead);
        finish(r, { note: 'The board’s folder holds every picture: drag them onto a Pinterest board' });
      } else finish(r, { note: 'Nothing to do' });
    } catch (e) {
      fail(r, e);
      return;
    }
  }
}

// what you do on a run: carry on after your step, skip it, start Pomelli, stop the run
export async function runAction(id, action) {
  const r = getRun(id);
  const s = r.steps[r.at];
  if (action === 'stop') {
    if (s?.kind === 'pomelli' && r.ctx.ws) D.stopWatch(r.ctx.ws, r.ctx.lead);
    r.state = 'stopped';
    if (s && s.state !== 'done') s.state = 'skipped';
    return save(r);
  }
  if (action === 'retry' && r.state === 'failed') { s.state = 'todo'; delete s.error; r.state = 'running'; save(r); advance(r); return r; }
  if (!s || r.state !== 'waiting') throw new Error('Nothing is waiting on you in this run.');
  if (action === 'pomelli' && s.kind === 'pomelli') {
    const out = D.startPomelli(r.ctx.ws, r.ctx.lead, { count: s.settings.count, idea: r.inputs.idea || '' });
    s.watching = true;
    save(r);
    return { ...r, brief: out.brief };
  }
  if (action === 'capture' && s.kind === 'brand') return { ...r, ...D.startCapture(r.ctx.ws, r.ctx.lead) };
  if (action === 'now' && s?.kind === 'doc') { s.now = true; r.state = 'running'; save(r); await advance(r); return getRun(id); }
  if (action === 'continue' && s.kind === 'brand' && !D.readCard(r.ctx.ws, r.ctx.lead)?.captured) throw new Error('Nothing came in from your browser yet: run the capture script on the site (it saves one file to Downloads), or skip this step.');
  if (action === 'continue' || action === 'skip') {
    if (s.kind === 'pomelli' && r.ctx.ws) D.stopWatch(r.ctx.ws, r.ctx.lead);
    if (action === 'skip') { s.state = 'skipped'; r.at++; if (r.at >= r.steps.length) r.state = 'done'; else r.state = 'running'; save(r); }
    else { const b = D.boardSummary(r.ctx.ws, r.ctx.lead); finish(r, { note: s.kind === 'pick' && b ? `${b.picked} pictures chosen` : s.kind === 'mine' && b ? `${b.items} on the board after your additions` : s.kind === 'brand' ? brandNote(r) : s.note }); if (r.state !== 'done') r.state = 'running'; }
    advance(r);
    return getRun(id);
  }
  throw new Error('Unknown action.');
}

// ---- what the new-lead steps say, and what Claude is told ----------------------------------------------------------------------
function brandNote(r) {
  const c = D.readCard(r.ctx.ws, r.ctx.lead) || {};
  const b = D.boardSummary(r.ctx.ws, r.ctx.lead);
  D.writeGuidelines(r.ctx.ws, r.ctx.lead);
  return `${c.captured ? 'Read in your browser' : 'Read from the website'}: ${(c.colours || []).length} colours, ${(c.fonts || []).length} fonts, ${(c.products || []).length} products, ${c.about?.text ? 'its story' : 'no story page'}; ${b?.items || 0} pictures on the board; guidelines written`;
}
function refsNote(r) {
  const b = D.boardSummary(r.ctx.ws, r.ctx.lead);
  return `Claude finished: ${b?.items || 0} pictures and links on the board now`;
}
export function refsPrompt(r) {
  const { ws, lead, name } = r.ctx;
  const c = D.readCard(ws, lead) || {};
  const soc = Object.entries(c.contact || {}).filter(([k, v]) => v && k !== 'whatsapp').map(([k, v]) => `${k}: ${v}`).join(', ');
  return `

REFERENCES FOR A NEW LEAD. This runs by itself inside a workflow: do not ask the person anything; do the work and answer short.
- Lead: ${name} · ${c.website} · brand card brands/${ws}/prospects/${lead}.json, guidelines brands/${ws}/prospects/${lead}.guidelines.md. Read the guidelines first (Read), for what it sells, where and how it talks.${c.captured ? ` The site blocks automated readers (WebFetch gets a 403): don't fetch ${c.host}; the card has what it shows.` : ''}
- Put everything on the lead's board with studio_api POST /api/inspo/${ws}/${lead} { "items": [ … ] }, up to 10 items per call. Each item: { "kind": "<kind>", "page": "<the page it is on>", "url": "<the picture file, when you have one>", "title": "<what it is, in a few words>", "note": "<why it is useful as an email reference, one line>" }. A page without a picture is fine: the app takes the page's own picture, or keeps the link.
- Gather, in this order (about 20 to 28 items in all):
  1. kind "social": ${name}'s own social pages${soc ? ` (${soc})` : ' (search for them)'}: the profile, and up to 6 public posts whose layout would make a good email (a product grid, a before/after, a promo card, a launch). Public pages only: never log in. If a page asks for a login, keep it as a link.
  2. kind "competitor": 3 to 5 stores that sell the same in the same country or region (search). Their home page, and a promo or product page if it shows how they sell.
  3. kind "lookalike": 3 or 4 stores elsewhere that are what ${name} could look like at its best (same category, strong brand and email).
  4. kind "pinterest": 4 to 6 public pins of email or promo designs for this category (search "site:pinterest.com <category> email design" and similar). The pin's page as "page".
  5. kind "emailref": 4 to 6 emails from reallygoodemails.com (and milled.com) by brands in this category or a close one: the email's page as "page".
- Never TrendTrack, Panoramata or any page behind a login. Never a picture you can't name the page of.
- Then save 6 to 10 plain lines of what you learned (who the competitors are, what they promise, prices you saw, what their emails do) with studio_api POST /api/lead/research { "brand": "${ws}", "slug": "${lead}", "research": "…" }.
- Answer in 3 lines: how many of each kind went on the board, and the one reference you'd build the first email from.`;
}
function docPrompt(r) {
  const { ws, lead, name } = r.ctx;
  return `

THE LEAD DOC. Everything for ${name} ends up in one doc the app makes (brand, references, ad concepts, emails, presentation). Besides the plan above, write its words, in the language of ${name}'s website, and save them with studio_api POST /api/lead-doc/${ws}/${lead} with this body:
{ "diagnosis": { "eyebrow": "<what you read, e.g. Lo que vimos en ${D.readCard(ws, lead)?.host || 'su sitio'}>", "headline": "<one sentence: what they have and what email would add>", "findings": [4 × { "t": "<short title>", "s": "<one or two sentences, a real fact from the card, the board or the research>", "source": "<the page it comes from>" }], "idea": { "title": "<the idea in a few words>", "body": "<two sentences>" } },
  "ads": [3 × { "angle": "<the angle>", "hook": "<3 to 6 words>", "headline": "<max 6 words>", "body": "<the ad's primary text, 1 to 3 sentences>", "cta": "<button>", "format": "9:16" or "1:1", "picture": "<the id of a board picture of ${name}'s own (i1, i2 …), from GET /api/inspo/${ws}/${lead}>", "why": "<one line>" }],
  "pitch": { "title": "<the one line the presentation opens with>", "intro": "<two sentences>", "points": [3 × { "t": "<point>", "s": "<one sentence>" }] },
  "plan": { "title": "<90 days in one line>", "months": [3 × { "name": "<month: focus>", "items": ["…"] }] },
  "next": ["<what is left for the call>", "…"] }
Real facts only: products, prices, offers and dates from the card, the board or the research. Never invent a result, a number or a review; where one would be needed, leave it for the call in "next". Save it before you answer.`;
}
