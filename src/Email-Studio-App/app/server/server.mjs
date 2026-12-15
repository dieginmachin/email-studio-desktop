#!/usr/bin/env node
// The Email Studio app: a small web server on this computer only (127.0.0.1), the job queue and the scheduler.
//   node app/server/server.mjs [--port 4545] [--background] [--no-open]
import { homeFeed } from './lib/home.mjs';
import { focus, option, overview, review, task, turnarounds } from './lib/overview.mjs';
import { contextIndex } from './lib/context.mjs';
import { gallery, replicaNotes } from './lib/vaultgallery.mjs';
import { createServer } from 'node:http';
import { cpSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { spawn } from 'node:child_process';
import { platform } from 'node:os';
import { pathToFileURL } from 'node:url';
import { askHelp, guide, initHelp, stopHelp } from './lib/help.mjs';
import { activity } from './lib/activity.mjs';
import { REF_FILES, addFound, addShots, addSource, createPresentation, presentation, refDossier, refsData, remixPlan, removeItem, removePresentation, removeSource, syncRefs, syncSource, untagged, updateItem } from './lib/refs.mjs';
import { BRANDS_DIR, DATA_DIR, GUI_DIR, ROOT_DIR, STUDIO_DIR, STUDIO_FROM, TEMPLATE_DIR, VERSION, brandSlugs, ensureStudio } from './lib/paths.mjs';
import { homedir } from 'node:os';
import { dirname as dirOf } from 'node:path';
import { loadJobs, loadReviews, loadSettings, metrics, publicConnections, readJson, saveReview, saveSettings, setSecret, tokenOf, writeJson } from './lib/store.mjs';
import { addFigmaMcp, claudeStatus, figmaMcpStatus, openTerminal } from './lib/claude.mjs';
import { HOOKS, batches, batchAction, batchView, createBatch, recordEdits, designerHandIns, sendToDesigner, acceptFinding, adoptDesign, addDecision, addPasted, brandOf, clientApprovals, timeline, loadDecisions, pickPrecedent, removeDecision, sendChanges, bus, cancel, emailFiles, emailStatus, enqueue, listEmails, recover, removePasted, retry, setEvidence, snapshot } from './lib/pipeline.mjs';
import { schedulerState, startScheduler, tick } from './lib/scheduler.mjs';
import { deskAfter, deskApproveMessage, deskBatchDir, deskBatches, deskCollection, deskEmail, deskMarkApproved, deskRequest, deskSave, taskFromUrl } from './lib/desk.mjs';
import { autostartStatus, setAutostart } from './lib/autostart.mjs';
import { stageDiscard, stageQueue, stageRestore } from './lib/stage.mjs';
import { STUDIO_BATCH, parseStudioDeskId, syncStudioDesk, syncStudioRuns } from './lib/studiodesk.mjs';
import { layout as orgLayout, moveEmails } from './lib/organize.mjs';
import { cardChat, deleteChat, getChat, heldLead, holdChat, initChat, listChats, mirrorChat, saveUpload, sendChat, stopChat, uploadPath } from './lib/chat.mjs';
import { POMELLI_URL, addToBoard, boardFile, boardSummary, changeBoard, gatherBoard, getBoard, pomelliBrief, shotEdit, shotPrompt, shotSheet, sourcesOf, stopWatch, watchDownloads, watchState } from './lib/inspo.mjs';
import { fetchPicture, findRefs, findSetup, keepable } from './lib/find.mjs';
import { STANDARD_SHOTS, shotOf } from './lib/shots.mjs';
import { TAKES } from './lib/blend.mjs';
import { captureWatching, importCapture, isBlocked, startCapture, writeGuidelines } from './lib/capture.mjs';
import { buildLeadDoc, docDir, docState, leadEmails, saveDocParts } from './lib/leaddoc.mjs';
import { chatCommands, create as createWorkflow, getRun, hook as workflowHook, initWorkflows, listRuns as workflowRuns, install as installWorkflow, library as workflowLibrary, nextRun, reset as resetWorkflow, runAction, saveDef, startFromChat, startRun, tune as tuneWorkflow, uninstall as uninstallWorkflow } from './lib/workflows.mjs';
import { guessMake, initLead, leadOptions, readLead, saveResearch, spot as spotLead, startLead } from './lib/lead.mjs';
import { MANIFEST, actOnItem, checkSlack, inbox, setWatch, slackApi, slackChannels, slackState, startSlack } from './lib/slack.mjs';

const argv = process.argv.slice(2);
const flag = (f) => argv.includes(f);
const PORT0 = Number(argv[argv.indexOf('--port') + 1]) || Number(process.env.EMAIL_STUDIO_PORT) || 4545;
const BACKGROUND = flag('--background');
const tool = async (name) => import(pathToFileURL(join(STUDIO_DIR, 'tools', `${name}.mjs`)).href);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.csv': 'text/plain; charset=utf-8', '.json': 'application/json', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };

function send(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise((res, rej) => {
    let b = '';
    req.on('data', (d) => {
      b += d;
      if (b.length > 4e7) req.destroy(); // room for a dropped photo (base64)
    });
    req.on('end', () => {
      try {
        res(b ? JSON.parse(b) : {});
      } catch {
        rej(new Error('Bad JSON'));
      }
    });
  });
}
function safeJoin(root, rel) {
  const p = normalize(join(root, decodeURIComponent(rel)));
  return p === root || p.startsWith(root + sep) ? p : null;
}
function serveFile(res, file) {
  if (!file || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, { error: 'Not found' });
  res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-cache' });
  createReadStream(file).pipe(res);
}
function openPath(p) {
  const cmd = platform() === 'darwin' ? 'open' : platform() === 'win32' ? 'explorer' : 'xdg-open';
  spawn(cmd, [p], { detached: true, stdio: 'ignore' }).unref();
}

const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

// a brand from its Figma file(s), its website and its board links: made now, the extract job fills it in
async function extractBrand(body) {
  const links = [].concat(body.figma || []).map((x) => String(x).trim()).filter(Boolean);
  const f = await tool('figma');
  if (!links.length || !links.every((l) => f.parseFigmaUrl(l))) throw new Error('Paste at least one Figma file link (figma.com/design/…), one per line.');
  const website = String(body.website || '').trim();
  if (website && !/^https?:\/\//i.test(website)) throw new Error('Give the website as a full link (https://…).');
  let name = String(body.name || '').trim();
  if (!name && website) name = (await (await tool('site')).siteFacts(website).catch(() => ({}))).name || '';
  if (!name) throw new Error('Give the brand a name (the website didn’t say it).');
  const first = f.parseFigmaUrl(links[0]);
  // where the briefs live: boards to watch (the first is the main board, the rest are more boards) and example briefs
  const { parsePmLink, boardPm, previewLink } = await tool('pmlinks');
  const boards = [];
  const examples = [];
  for (const x of [].concat(body.boards || [])) {
    const p = parsePmLink(x.url || x);
    if (!p.tool) continue;
    const role = x.role || (p.kind === 'board' ? 'watch' : 'example');
    if (role === 'watch' && p.kind === 'board') {
      const pv = await previewLink(p.url, name).catch(() => ({}));
      boards.push({ ...boardPm({ ...p, name: pv.name, workspace: pv.workspace }), ...(pv.shared ? { nameFilter: name } : {}) });
    } else examples.push({ tool: p.tool, id: p.id, url: p.url });
  }
  const pm = boards.length ? { ...boards[0], sources: boards.slice(1), examples } : { examples };
  const b = createBrand({ name, website, pm, figma: { fileUrl: links[0], fileKey: first.fileKey, brandPageId: first.nodeId || '', extractFrom: links } });
  if (body.agency?.name) writeJson(join(BRANDS_DIR, b.slug, 'brand.json'), { ...brandOf(b.slug), agency: { ...(brandOf(b.slug).agency || {}), name: String(body.agency.name), code: String(body.agency.code || '') } });
  const job = enqueue({ type: 'extract', brand: b.slug, title: `Extract · ${b.name}` });
  return { brand: b.slug, name: b.name, job: job.id };
}
// read a brand's boards again: client approvals and designers' hand-ins come with it
async function syncBrand(slug) {
  const r = await (await tool('board')).syncBoard(slug);
  clientApprovals(slug, r.tasks);
  const handIns = await designerHandIns(slug, r.tasks);
  return { count: r.count, becameReady: r.becameReady, handIns };
}
HOOKS.extractBrand = extractBrand;
HOOKS.syncBrand = syncBrand;

function createBrand(body) {
  const name = String(body.name || '').trim();
  if (!name) throw new Error('Give the brand a name.');
  let slug = slugify(body.slug || name) || 'brand';
  if (brandSlugs().includes(slug) && !body.overwrite) throw new Error(`There is already a brand "${slug}".`);
  const dir = join(BRANDS_DIR, slug);
  cpSync(join(BRANDS_DIR, '_TEMPLATE'), dir, { recursive: true, force: false, errorOnExist: false });
  const tpl = readJson(join(dir, 'brand.json'), {});
  const b = mergeBrand(tpl, { ...body, slug, name, createdAt: new Date().toISOString() });
  writeJson(join(dir, 'brand.json'), b);
  const md = join(dir, 'BRAND.md');
  writeFileSync(md, readFileSync(md, 'utf8').replaceAll('{{BRAND}}', name));
  return b;
}
function mergeBrand(base, patch) {
  const b = { ...base, ...patch, pm: { ...base.pm, ...(patch.pm || {}) }, figma: { ...base.figma, ...(patch.figma || {}) }, fonts: { ...base.fonts, ...(patch.fonts || {}) }, copy: { ...base.copy, ...(patch.copy || {}) } };
  b.pm.asana = { ...(base.pm?.asana || {}), ...(patch.pm?.asana || {}) };
  b.pm.clickup = { ...(base.pm?.clickup || {}), ...(patch.pm?.clickup || {}) };
  b.pm.monday = { ...(base.pm?.monday || {}), ...(patch.pm?.monday || {}) };
  b.figma.sections = { ...(base.figma?.sections || {}), ...(patch.figma?.sections || {}) };
  for (const k of ['ready', 'edits', 'designed']) if (typeof b.pm[k] === 'string') b.pm[k] = b.pm[k].split(',').map((x) => x.trim()).filter(Boolean);
  if (typeof b.fonts.allowed === 'string') b.fonts.allowed = b.fonts.allowed.split(',').map((x) => x.trim()).filter(Boolean);
  if (typeof b.copy.allowedLabels === 'string') b.copy.allowedLabels = b.copy.allowedLabels.split(',').map((x) => x.trim()).filter(Boolean);
  if (b.figma.fileUrl && !b.figma.fileKey) b.figma.fileKey = String(b.figma.fileUrl).match(/figma\.com\/(?:design|file)\/([A-Za-z0-9]+)/)?.[1] || '';
  delete b.overwrite;
  return b;
}

function brandSummary(slug) {
  const b = brandOf(slug);
  const lib = readJson(join(BRANDS_DIR, slug, 'library.json'), null);
  const board = readJson(join(BRANDS_DIR, slug, 'board.json'), null);
  const learned = readJson(join(BRANDS_DIR, slug, 'learned.json'), null);
  const emails = listEmails(slug);
  const libCount = Array.isArray(lib) ? lib.length : Array.isArray(lib?.emails) ? lib.emails.length : lib ? Object.keys(lib).length : 0;
  return {
    ...b,
    library: libCount,
    learnedAt: learned?.at || null,
    board: board ? { syncedAt: board.syncedAt, open: board.tasks.length, ready: board.tasks.filter((t) => ['ready', 'edits'].includes(t.state)).length } : null,
    emails: { total: emails.length, review: emails.filter((e) => e.state === 'in-review').length, approved: emails.filter((e) => e.state === 'approved').length },
    connected: { board: !!(b.pm?.tool && tokenOf(b.pm.tool) && (b.pm.asana?.projectGid || b.pm.clickup?.listId || b.pm.monday?.boardId)), figma: !!b.figma?.fileKey },
  };
}

async function setupState(fresh) {
  const [claude, figma] = await Promise.all([claudeStatus(), figmaMcpStatus({ fresh })]);
  return { version: VERSION, claude, figmaMcp: figma, slack: slackState(), connections: publicConnections(), brands: brandSlugs().map(brandSummary), settings: loadSettings(), studioDir: STUDIO_DIR, platform: platform() };
}

async function weekView(slug, week) {
  const { mondayOf, addDays } = await tool('lib');
  const mon = week ? mondayOf(new Date(`${week}T12:00:00`)) : mondayOf();
  const sun = addDays(mon, 6);
  const board = readJson(join(BRANDS_DIR, slug, 'board.json'), { tasks: [] });
  const plan = readJson(join(BRANDS_DIR, slug, 'weeks', `${mon}.json`), null);
  const emails = Object.fromEntries(listEmails(slug).map((e) => [e.id, e]));
  const ids = new Set([...(board.tasks || []).filter((t) => t.due && t.due >= mon && t.due <= sun).map((t) => t.id), ...(plan?.emails || []).map((e) => e.id), ...Object.values(emails).filter((e) => e.send && e.send >= mon && e.send <= sun).map((e) => e.id)]);
  const items = [...ids].map((id) => {
    const t = (board.tasks || []).find((x) => x.id === id) || {};
    const p = (plan?.emails || []).find((x) => x.id === id) || {};
    const e = emails[id] || {};
    return { id, title: e.title || t.name || p.title || id, send: e.send || t.due || p.send || null, url: t.url || null, board: t.state || null, flags: [...new Set([...(t.flags || []), ...(p.flags || [])])], plan: p.id ? { mode: p.mode, precedent: p.precedent?.name || p.precedent || null, why: p.why || [], questions: p.questions || [] } : null, email: e.state ? e : null };
  });
  items.sort((a, b) => String(a.send || '9').localeCompare(String(b.send || '9')));
  return { brand: slug, week: mon, prev: addDays(mon, -7), next: addDays(mon, 7), syncedAt: board.syncedAt || null, plan: plan ? { madeAt: plan.madeAt, questions: plan.questions || [] } : null, items };
}

// ---- the canvas: every brand's briefs and emails as cards, where they stand, and what's next ----------------------------
// stage: brief (waiting on the client) · design (find a design) · build (a design is picked) · designing · blocked ·
// checking (the reviewer is on it) · review (yours) · approved · done
function stageOf(t, e, planned) {
  if (['queued', 'building'].includes(e?.state)) return 'designing';
  // the board is ahead of the studio (approved, loaded, sent): the board wins
  if (e?.version && t?.phase === 'shipped') return 'done';
  if (e?.state === 'approved' || (e?.version && t?.phase === 'approved')) return 'approved';
  if (e?.state === 'in-review') return ['queued', 'checking'].includes(e.copyState) ? 'checking' : 'review';
  if (['blocked', 'failed'].includes(e?.state) && !e?.version) return 'blocked';
  if (t?.state === 'designed') return 'done';
  if (e?.picked || planned) return 'build';
  if (['ready', 'edits'].includes(t?.state) || ['planned'].includes(e?.state)) return 'design';
  return 'brief';
}
// the 8 stages of one email, each a cell on its row: done · live (the studio is on it) · needs (you) · blocked · todo
// Brief → Assets → Design → Build → Bouncer → Reviewer → Approved → Library
function cellsOf(t, e, planned, assets, job) {
  const live = (type) => job && job.type === type;
  // a designer handed it in but the studio found no Figma link: the person adds it
  if (e?.state === 'hand-in') return [{ s: 'done' }, { s: 'todo', text: 'In the designer’s frame' }, { s: 'done', text: `Designer${e.handIn?.designer ? ` · ${e.handIn.designer}` : ''}` }, { s: 'needs', text: 'Handed in · add the Figma link' }, { s: 'todo' }, { s: 'todo' }, { s: 'todo' }, { s: 'todo' }];
  // designed, approved or sent outside the studio: the board says it's past design
  if (t?.state === 'designed' && !e?.version) return [{ s: 'done' }, { s: 'done', text: 'Outside the studio' }, { s: 'done' }, { s: 'done', text: 'Done on the board' }, { s: 'todo' }, { s: 'done' }, { s: 'done', text: t.status || 'Done' }, { s: 'todo' }];
  const c = [];
  const briefBad = !t?.accepted && (t?.flags || []).some((f) => /^no subject|linked doc not opened/.test(f));
  if (live('fit')) c.push({ s: 'live', text: job?.now || 'Fitting to the studio brief…' });
  else if (t?.plan > 1 && !e?.version) c.push({ s: 'blocked', text: `A plan of ${t.plan} emails: fit it to split it` });
  else c.push(t?.state === 'designed' || e?.version ? { s: 'done' } : (['missing', 'waiting'].includes(t?.state) && !t?.accepted) || briefBad ? { s: 'blocked', text: (t?.flags || [])[0] || 'Not ready on the board' } : t ? { s: 'done', flag: (t.flags || []).length ? t.flags.join(' · ') : null, text: t.accepted && ['missing', 'waiting'].includes(t.state) ? 'Building anyway' : undefined } : { s: 'todo' });
  c.push(assets ? { s: 'done', text: `${assets.saved} pulled`, flag: assets.failed || assets.ai ? `${assets.failed ? `${assets.failed} not downloaded` : ''}${assets.failed && assets.ai ? ' · ' : ''}${assets.ai ? `${assets.ai} AI: needs client OK` : ''}` : null } : live('build') ? { s: 'live', text: 'Pulling…' } : { s: c[0].s === 'done' ? 'todo' : 'todo', text: 'At build' });
  const precedent = e?.picked?.name || planned;
  c.push(precedent ? { s: 'done', text: precedent } : live('suggest') ? { s: 'live', text: 'Suggesting 3…' } : c[0].s === 'done' && !e?.version ? { s: 'needs', text: e?.suggestState === 'done' ? 'Pick one · 3 suggested' : 'Pick a design' } : e?.version ? { s: 'done' } : { s: 'todo' });
  c.push(['queued', 'building'].includes(e?.state) || live('build') || live('remix') ? { s: 'live', text: job?.now || `Building v${(e?.version || 0) + 1}` } : ['blocked', 'failed'].includes(e?.state) && !e?.version ? { s: 'blocked', text: e.state === 'blocked' ? 'Blocked: see why' : 'Failed' } : e?.version ? { s: 'done', text: `v${e.version}${e.handIn ? ` · by ${e.handIn.designer || 'the designer'}` : e.verdict ? ` · ${e.verdict}` : ''}`, flag: e.verdict === 'NOT READY' ? (e.blockers || [])[0] || 'NOT READY' : null } : precedent ? { s: 'needs', text: 'Ready to build' } : { s: 'todo' });
  c.push(['queued', 'checking'].includes(e?.copyState) || live('review') ? { s: 'live', text: job?.now || 'Reading comments…' } : e?.copyVerdict ? { s: e.copyVerdict === 'BOUNCE' ? 'blocked' : 'done', text: e.copyVerdict === 'BOUNCE' ? `BOUNCE · ${e.copyFindings} line${e.copyFindings === 1 ? '' : 's'}` : e.copyVerdict } : e?.version ? { s: 'todo', text: 'Not checked' } : { s: 'todo' });
  c.push(e?.state === 'approved' ? { s: 'done' } : e?.state === 'with-designer' ? { s: 'done', text: 'Changes sent · with the designer' } : e?.state === 'in-review' && !['queued', 'checking'].includes(e?.copyState) ? { s: 'needs', text: e.copyVerdict === 'BOUNCE' ? 'Your call · BOUNCE' : 'Your review' } : { s: 'todo' });
  c.push(e?.state === 'approved' ? { s: 'done', text: 'Approved' } : live('approve') ? { s: 'live', text: 'Moving to ✅' } : { s: 'todo' });
  c.push(e?.library ? { s: 'done', text: e.library } : e?.state === 'approved' ? { s: 'done', text: 'Sorted · parts on client OK' } : { s: 'todo' });
  // the board is ahead of the studio: someone approved, loaded or sent it there. The card follows the board, and a
  // bounce or a pending review no longer asks for anything (the bounce stays as a note)
  if (e?.version && t?.phase && !['queued', 'building', 'hand-in'].includes(e?.state) && !live('build') && !live('remix')) {
    if (c[4].s === 'blocked' || c[4].s === 'todo') c[4] = { s: 'done', text: c[4].s === 'blocked' ? `${c[4].text} · passed on the board` : 'Not checked · passed on the board', flag: c[4].s === 'blocked' ? c[4].text : null };
    if (c[5].s !== 'done') c[5] = { s: 'done', text: 'Past review on the board' };
    c[6] = { s: 'done', text: t.status || (t.phase === 'shipped' ? 'Sent' : 'Approved') };
  }
  return c;
}
const STAGE_KEYS = ['brief', 'assets', 'design', 'build', 'bouncer', 'reviewer', 'approved', 'library'];

// the Brands & library canvas: brands with their look, templates by group, parts by shelf, the live feed
async function libraryData() {
  const L = await tool('library');
  const brands = brandSlugs().map((slug) => {
    const b = brandOf(slug);
    let d = L.loadLibrary(slug);
    if (!d.templates?.length) { try { d = L.refreshLibrary(slug); } catch {} }
    const site = readJson(join(BRANDS_DIR, slug, 'site.json'), {}) || {};
    const scan = readJson(join(BRANDS_DIR, slug, 'scan.json'), {}) || {};
    const thumbsDir = join(BRANDS_DIR, slug, 'thumbs');
    const have = new Set(existsSync(thumbsDir) ? readdirSync(thumbsDir) : []);
    const tf = (id) => `${String(id).replace(/[^0-9A-Za-z-]/g, '-')}.png`;
    return {
      slug, name: b.name, code: b.code, agency: b.agency || null, website: b.website || site.url || null,
      colours: (site.colours || []).slice(0, 6).map((c) => c.value), fonts: [...new Set([...(b.fonts?.allowed || []), ...(scan.fonts || []).slice(0, 3).map((f) => f.value)])].slice(0, 4),
      templates: (d.templates || []).map((t) => ({ ...t, thumb: have.has(tf(t.id)) ? `/thumbs/${slug}/${tf(t.id)}` : t.thumb ? `/thumbs/${slug}/${String(t.thumb).split('/').pop()}` : null })),
      parts: (d.parts || []).map((p) => ({ ...p, thumb: p.thumb && have.has(p.thumb) ? `/thumbs/${slug}/${p.thumb}` : null })),
    };
  });
  return { brands, events: L.libraryEvents().slice(0, 40) };
}

function planned(slug) {
  const dir = join(BRANDS_DIR, slug, 'weeks');
  const out = {};
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) for (const e of readJson(join(dir, f), {})?.emails || []) {
    // a precedent is a name, or {name, nodeId}; an empty one means the plan didn't pick any
    const name = typeof e.precedent === 'string' ? e.precedent : e.precedent?.name || e.precedent?.title || '';
    if (name) out[e.id] = name;
  }
  return out;
}
function canvasData() {
  const layout = readJson(join(DATA_DIR, 'canvas.json'), { areas: {}, cards: {} }) || { areas: {}, cards: {} };
  const all = loadJobs().jobs;
  const running = all.find((j) => j.status === 'running');
  // how long each kind of job usually takes (median of the last 12 that finished), for "about N min left"
  const typical = {};
  for (const t of new Set(all.map((j) => j.type))) {
    const d = all.filter((j) => j.type === t && j.status === 'done' && j.startedAt && j.endedAt).slice(-12).map((j) => Date.parse(j.endedAt) - Date.parse(j.startedAt)).filter((x) => x > 0).sort((a, b) => a - b);
    typical[t] = d.length ? d[Math.floor(d.length / 2)] : { build: 9 * 60e3, remix: 8 * 60e3, review: 3 * 60e3, suggest: 90e3 }[t] || 3 * 60e3;
  }
  const leftOf = (j) => Math.max(45e3, typical[j.type] - (Date.now() - Date.parse(j.startedAt || j.createdAt || new Date().toISOString())));
  const queue = all.filter((j) => j.status === 'queued').sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const etaOf = (j) => {
    if (j.status === 'running') return leftOf(j);
    let ms = running ? leftOf(running) : 0;
    for (const q of queue) { ms += typical[q.type]; if (q.id === j.id) break; }
    return ms;
  };
  const brands = brandSlugs().map((slug) => {
    const b = brandOf(slug);
    const board = readJson(join(BRANDS_DIR, slug, 'board.json'), { tasks: [] });
    const emails = Object.fromEntries(listEmails(slug).map((e) => [e.id, e]));
    const plans = planned(slug);
    // briefs the owner chose to build anyway ("Build anyway" on the Brief tab): { <task id>: { at } }
    const accepted = readJson(join(BRANDS_DIR, slug, 'accepted.json'), {}) || {};
    const tpls = readJson(join(BRANDS_DIR, slug, 'templates.json'), { templates: [] })?.templates || [];
    const thumbsDir = join(BRANDS_DIR, slug, 'thumbs');
    const haveThumb = new Set(existsSync(thumbsDir) ? readdirSync(thumbsDir) : []);
    const tf = (nid) => `${String(nid).replace(/[^0-9A-Za-z-]/g, '-')}.png`;
    // the picture on a card: the built email, else the client's first attached image, else the design it will be built from
    const previewOf = (id, e, precedent, assets) => {
      if (e?.thumb) return { url: `/thumbs/${slug}/${String(e.thumb).split('/').pop()}?v=${encodeURIComponent(e.updatedAt || '')}`, kind: `v${e.version || 1} in Figma` };
      const img = (assets?.assets || []).find((a) => a.file && a.kind === 'image');
      if (img) return { url: `/assets/${slug}/${id}/${encodeURIComponent(String(img.forFigma || img.file).replace(/^assets\//, ''))}`, kind: 'from the task' };
      const t = precedent && tpls.find((x) => x.name === precedent || x.title === precedent);
      if (t && haveThumb.has(tf(t.id))) return { url: `/thumbs/${slug}/${tf(t.id)}`, kind: `design: ${precedent}` };
      return null;
    };
    const ids = new Set([...(board.tasks || []).map((t) => t.id), ...Object.keys(emails)]);
    const cards = [...ids].map((id) => {
      const t0 = (board.tasks || []).find((x) => x.id === id) || null;
      const t = t0 && accepted[id] ? { ...t0, accepted: true } : t0;
      const e = emails[id] || null;
      const jr = running && running.brand === slug && running.target === id ? running : all.find((j) => j.status === 'queued' && j.brand === slug && j.target === id);
      const job = jr ? { type: jr.type, status: jr.status, now: jr.status === 'running' ? (jr.steps || []).slice(-1)[0]?.now || (jr.steps || []).slice(-1)[0]?.label : 'Queued', etaMs: etaOf(jr), startedAt: jr.startedAt || null, step: (jr.steps || []).length } : null;
      const assets = readJson(join(BRANDS_DIR, slug, 'emails', id, 'assets', 'index.json'), null);
      const comments = readJson(join(BRANDS_DIR, slug, 'emails', id, 'comments.json'), null);
      const cells = cellsOf(t, e, plans[id], assets && { saved: assets.saved, failed: assets.failed, ai: (assets.ai || []).length }, job).map((x, i) => ({ key: STAGE_KEYS[i], ...x }));
      const current = Math.max(0, cells.findIndex((x) => ['live', 'needs', 'blocked'].includes(x.s)));
      return {
        pic: previewOf(id, e, e?.picked?.name || plans[id], assets), counts: { assets: assets?.saved ?? null, assetsMissing: assets?.failed || 0, ai: (assets?.ai || []).length, comments: comments?.comments?.length ?? null },
        recent: timeline(slug, id).slice(0, 6).map((x) => ({ at: x.at, kind: x.kind, who: x.who, text: String(x.text || '').slice(0, 140) })),
        cells, current: cells.some((x) => ['live', 'needs', 'blocked'].includes(x.s)) ? current : cells.findLastIndex((x) => x.s === 'done'), job, decisionsOpen: (readJson(join(BRANDS_DIR, slug, 'emails', id, 'decisions.json'), []) || []).filter((d) => !d.sent && ['fix', 'pin'].includes(d.call)).length,
        id, brand: slug, title: e?.title || t?.name || id, send: t?.send || e?.send || t?.due || null, due: t?.due || e?.due || null, url: t?.url || null,
        board: t?.state || null, also: t?.alsoIn || [], flags: t?.flags || [], subject: t?.subject || null, preview: t?.preview || null, template: t?.template || null, products: t?.products ?? null, docs: t?.docs || [], byHand: !!t?.byHand, source: t?.source || null, plan: t?.plan || 0, fitted: t?.fitted || null, accepted: !!t?.accepted,
        precedent: e?.picked?.name || plans[id] || e?.match?.chosen?.name || null, stage: stageOf(t, e, plans[id]),
        email: e ? { state: e.state, version: e.version || null, verdict: e.verdict || null, copyVerdict: e.copyVerdict || null, copyState: e.copyState || null, copyFindings: e.copyFindings ?? null, copySummary: e.copySummary || null, copyVersion: e.copyVersion || null, comments: e.comments ?? null, notChecked: e.notChecked || [], thumb: e.thumb || null, versions: e.versions || [], blockers: e.blockers || [], assetsSummary: e.assets || null, figmaUrl: e.figmaUrl || null, summary: e.summary || null, suggestState: e.suggestState || null, updatedAt: e.updatedAt || null, handIn: e.handIn || null } : null,
      };
    });
    cards.sort((x, y) => String(x.send || '9').localeCompare(String(y.send || '9')));
    return { slug, name: b.name, code: b.code, agency: b.agency || null, syncedAt: board.syncedAt || null, errors: board.errors || [], library: libEmails(slug).length, cards };
  });
  return { brands, layout };
}
// library.json is {emails:[…]} (older studios: a plain array)
function libEmails(slug) {
  const lib = readJson(join(BRANDS_DIR, slug, 'library.json'), null);
  return Array.isArray(lib) ? lib : lib?.emails || [];
}
// search a brand's approved emails (library.json, every Figma source), no AI
function librarySearch(slug, q = '', kind = '') {
  const b = brandOf(slug);
  const all = libEmails(slug);
  // plain words work: "the latest email designed in the file" → newest first, filler words ignored
  const STOP = new Set('a an the of in on for to from with and or by me my our its it this that what which show find search look looking latest newest recent recently last email emails design designs designed file figma one ones template templates please'.split(' '));
  const raw = String(q).toLowerCase().replace(/[“”"'.,!?]/g, ' ').split(/\s+/).filter(Boolean);
  const words = raw.filter((w) => !STOP.has(w));
  let list = all.map((e) => ({ ...e, fileKey: e.fileKey || b.figma?.fileKey || '' }));
  if (kind === 'store') list = list.filter((e) => e.store);
  if (kind === 'email') list = list.filter((e) => !e.store);
  const hayOf = (e) => `${e.name} ${e.section || ''} ${e.date || ''} ${(e.rows || []).join?.(' ') || e.rows || ''} ${e.hero || ''} ${e.module || ''}`.toLowerCase();
  const scoreOf = (e) => { const hay = hayOf(e); return words.filter((w) => hay.includes(w)).length; };
  if (words.length) {
    const strict = list.filter((e) => scoreOf(e) === words.length);
    list = strict.length ? strict : list.filter((e) => scoreOf(e) > 0).sort((x, y) => scoreOf(y) - scoreOf(x));
  }
  list.sort((x, y) => (words.length ? scoreOf(y) - scoreOf(x) : 0) || String(y.date || '').localeCompare(String(x.date || '')));
  const lib = readJson(join(BRANDS_DIR, slug, 'library.json'), null);
  return { total: all.length, results: list.slice(0, 60), indexedAt: lib?.indexedAt || null };
}
// Index where a brand's designs are, no AI (Figma token): the brand's page, every source in brand.json, and a link
// someone pastes on the spot (a file, page, section or one email). Every email frame found goes into library.json
// (kept, never removed), a pasted place is remembered as a source, and the library canvas is refreshed.
const indexing = {};
async function indexDesigns(slug, link) {
  if (!tokenOf('figma')) throw new Error('Add your Figma token first (Settings → Connections): the studio reads the Figma files with it.');
  if (indexing[slug] && !link) return indexing[slug];
  const run = (async () => {
    const S = await tool('scan');
    const F = await tool('figma');
    const b = brandOf(slug);
    const places = [];
    let pasted = null;
    if (link) {
      pasted = F.parseFigmaUrl(link);
      if (!pasted) throw new Error('That isn’t a Figma link. Paste the link of a Figma file, a page, or one email.');
      places.push({ fileKey: pasted.fileKey, nodeId: pasted.nodeId, pasted: true });
    } else {
      if (b.figma?.fileKey) places.push({ fileKey: b.figma.fileKey, nodeId: b.figma.brandPageId || null });
      for (const src of b.figma?.sources || []) for (const pg of src.pages?.length ? src.pages : [{ id: null }]) places.push({ fileKey: src.fileKey, nodeId: pg.id });
      for (const r of b.figma?.referenceFiles || []) if (r?.fileKey) places.push({ fileKey: r.fileKey, nodeId: r.pageId || null });
    }
    const found = [];
    const report = [];
    for (const pl of places) {
      try {
        const r = await S.emailsAt(pl.fileKey, pl.nodeId);
        found.push(...r.emails);
        report.push({ fileKey: pl.fileKey, file: r.file, kind: r.kind, place: r.place, emails: r.emails.length, note: r.note || null, pasted: !!pl.pasted });
      } catch (e) {
        report.push({ fileKey: pl.fileKey, error: /403|404|not found/i.test(e.message) ? `The Figma account connected here (${publicConnections().figma?.name || 'your token'}) can’t open this file: it isn’t shared with that account. Ask the file’s owner to share it (view is enough), or duplicate it into a team you’re in and paste that link, or connect a token from the account that can open it (Settings → Connections).` : e.message, pasted: !!pl.pasted });
      }
    }
    const file = join(BRANDS_DIR, slug, 'library.json');
    const lib = readJson(file, null);
    const emails = Array.isArray(lib) ? lib : lib?.emails || [];
    const key = (e) => `${e.fileKey || b.figma?.fileKey || ''}|${e.id}`;
    const have = new Set(emails.map(key));
    const fresh = found.filter((e) => !have.has(key(e)) && (have.add(key(e)), true)).map((e) => ({ id: e.id, name: e.name, date: e.date, height: e.height, rowCount: e.rowCount, section: e.section || e.pageName || null, fileKey: e.fileKey, store: /\bstore\b|shopify|landing/i.test(e.name), indexed: true }));
    writeJson(file, Array.isArray(lib) ? [...emails, ...fresh] : { ...(lib || {}), emails: [...emails, ...fresh], indexedAt: new Date().toISOString() });
    // remember a pasted place as one of the brand's sources
    const rep = report[0];
    if (pasted && rep && !rep.error && rep.emails) {
      const cur = brandOf(slug);
      const fig = cur.figma || {};
      const pageIds = [...new Set(found.map((e) => e.pageId).filter(Boolean))];
      const isMain = fig.fileKey === pasted.fileKey && pageIds.every((id) => id === fig.brandPageId);
      if (!isMain) {
        const sources = [...(fig.sources || [])];
        let s0 = sources.find((x) => x.fileKey === pasted.fileKey);
        if (!s0) sources.push((s0 = { fileKey: pasted.fileKey, fileName: rep.file, pages: [] }));
        if (rep.kind === 'file') s0.pages = [];
        else for (const id of pageIds) if (!s0.pages.some((p) => p.id === id)) s0.pages.push({ id, name: found.find((e) => e.pageId === id)?.pageName || id });
        writeJson(join(BRANDS_DIR, slug, 'brand.json'), { ...cur, figma: { ...fig, sources } });
      }
    }
    try { (await tool('library')).refreshLibrary(slug); } catch {}
    return { added: fresh.length, total: emails.length + fresh.length, report, emails: link ? found : undefined };
  })();
  if (!link) indexing[slug] = run;
  try { return await run; } finally { if (!link) delete indexing[slug]; }
}

// previews of library emails (Figma token; cached in brands/<brand>/thumbs)
async function libraryThumbs(slug, items) {
  const out = {};
  const dir = join(BRANDS_DIR, slug, 'thumbs');
  const fileOf = (id) => `${String(id).replace(/[^0-9A-Za-z-]/g, '-')}.png`;
  const need = {};
  for (const it of (items || []).slice(0, 60)) {
    if (!it?.id || !it?.fileKey) continue;
    if (existsSync(join(dir, fileOf(it.id)))) out[it.id] = `/thumbs/${slug}/${fileOf(it.id)}`;
    else (need[it.fileKey] ||= []).push(it.id);
  }
  if (!tokenOf('figma')) return { thumbs: out, token: false };
  const { thumbs } = await tool('figma');
  for (const [fileKey, ids] of Object.entries(need)) {
    try {
      const saved = await thumbs(slug, fileKey, ids, { scale: 0.5 });
      for (const id of Object.keys(saved)) out[id] = `/thumbs/${slug}/${fileOf(id)}`;
    } catch {}
  }
  return { thumbs: out, token: true };
}

async function addBriefs(slug, body) {
  const r = await (await tool('intake')).addBrief(slug, body);
  const synced = await syncBrand(slug).catch((e) => ({ error: e.message }));
  const board = readJson(join(BRANDS_DIR, slug, 'board.json'), { tasks: [] });
  const jobs = [];
  if (body.fit !== false) {
    for (const id of r.added || []) {
      const t = board.tasks.find((x) => x.id === id);
      if (r.plan || !t || ['missing', 'waiting'].includes(t.state) || (t.flags || []).some((f) => /^no (subject|preview|send)|^products not linked/.test(f))) jobs.push(enqueue({ type: 'fit', brand: slug, target: id, title: `Fit to the studio brief · ${t?.name || 'brief'}` }));
    }
  }
  return { ...r, synced, fitting: jobs.map((j) => j.id) };
}

// New design: a short form (what, when, the offer, the products, any copy) written as a studio brief, put on the
// brand's board and built right away. With "write the copy" the maker drafts it in the brand's voice and says so.
const KIND_NOTE = {
  sale: 'A sale / promo email: lead with the offer, show the products with prices, one clear deadline.',
  launch: 'A launch / new arrival: lead with the new product, show it big, then the details.',
  content: 'A content / story email: an editorial hero, a short story, then one or two products.',
  seasonal: 'A seasonal / holiday email: the moment first (gift guide, holiday), then the products.',
  trust: 'A trust email: reviews, press, founder or how it is made, then one call to action.',
  message: 'A plain message / letter from the founder: mostly text, little design.',
  flow: 'An automated flow email (welcome, abandoned cart, post-purchase): evergreen, no dates.',
};
async function quickDesign(b = {}) {
  const slug = String(b.brand || '');
  if (!slug || !brandSlugs().includes(slug)) throw new Error('Pick a brand first.');
  const name = String(b.name || '').trim();
  if (!name) throw new Error('Give the email a name (what it is about).');
  const links = String(b.products || '').split(/[\s,]+/).map((x) => x.trim()).filter((x) => /^https?:\/\//.test(x));
  const draft = !!b.draftCopy;
  const L = (k, v) => (String(v || '').trim() ? `${k}: ${String(v).trim()}` : null);
  const text = [
    '# Studio brief', '', '## The email', '',
    L('Email', name), L('Send date', b.send), L('Audience', b.audience), L('Goal', b.goal), L('Offer', b.offer), L('Language', b.language),
    L('Subject', b.subject), L('Preview', b.preview),
    String(b.copy || '').trim() ? ['', '## Body', '', String(b.copy).trim()].join('\n') : null,
    links.length ? ['', '## Products', '', L('Layout', b.layout || (links.length >= 4 ? '2 x 2 grid with prices' : 'one row per product')), ...links].join('\n') : null,
    '', '## Notes for the designer', '',
    KIND_NOTE[b.kind] ? `Kind: ${KIND_NOTE[b.kind]}` : null,
    L('Look', b.look),
    draft ? 'Copy: the studio drafts it. Write every line (subject, preview, headline, body, CTAs) in the brand\'s own voice from BRAND.md / VOICE.md, from the goal and offer above. Mark it in DECISION.md as "Copy drafted by the studio: needs client OK".' : null,
    String(b.replicate || '').trim() ? ['', '## Replicate', '', String(b.replicate).trim()].join('\n') : null,
    'Made with New design in the app.',
  ].filter((x) => x !== null).join('\n');
  const r = await addBriefs(slug, { text, fit: false });
  const id = (r.added || [])[0];
  if (!id) throw new Error(r.message || 'That brief is already on the board.');
  // a design to start from (the vault's "Use it for another brand"): the build takes it as its precedent
  if (b.pick?.id) {
    pickPrecedent(slug, id, b.pick);
    writeJson(join(BRANDS_DIR, slug, 'emails', id, 'pick.json'), { id: String(b.pick.id), name: String(b.pick.name).slice(0, 200), fileKey: b.pick.fileKey || '', why: String(b.pick.why || '').slice(0, 500), brand: b.pick.brand || slug, brandName: b.pick.brandName || null, at: new Date().toISOString() });
  }
  const job = b.build === false ? null : enqueue({ type: 'build', brand: slug, target: id, title: `Build · ${name}`, notes: ['force', draft ? 'draft-copy' : null].filter(Boolean).join(' ') });
  return { ok: true, brand: slug, id, jobId: job?.id || null, message: job ? 'On the board and building now.' : 'On the board.' };
}

// a lead board's folder in Finder (to drag onto Pinterest), and Pomelli opened with its brief and a watch on Downloads
const opener = (target) => spawn(process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open', [target], { detached: true, stdio: 'ignore' }).unref();
function openFolder(ws, lead) {
  const dir = getBoard(ws, lead).folder;
  mkdirSync(dir, { recursive: true });
  opener(dir);
  return dir;
}
function startPomelli(ws, lead, b = {}) {
  const brief = pomelliBrief(ws, lead, b);
  const watch = watchDownloads(ws, lead, { count: b.count, onAdd: () => bus.emit('inspo', { ws, lead }) });
  if (b.open !== false) opener(POMELLI_URL);
  bus.emit('inspo', { ws, lead });
  return { brief, url: POMELLI_URL, watch };
}

// one standard product shot: its prompt, Pomelli opened, and the next picture downloaded lands on the board as that shot
function startShot(ws, lead, shot, b = {}) {
  if (!shotOf(shot)) throw new Error('That shot is not on the standard list.');
  const prompt = shotPrompt(ws, lead, shot, b);
  const watch = watchDownloads(ws, lead, { count: 1, onAdd: () => bus.emit('inspo', { ws, lead }), tag: { shot, stage: 'base', prompt, note: `${shotOf(shot).name}: made in Pomelli from the prompt the app wrote` } });
  if (b.open !== false) opener(POMELLI_URL);
  bus.emit('inspo', { ws, lead });
  return { prompt, url: POMELLI_URL, watch };
}
// the edit that places the product like a reference: its prompt, the base picture shown in its folder (to drop into
// Pomelli), and the next download lands on the board as the edited shot
function startShotEdit(ws, lead, b = {}) {
  const e = shotEdit(ws, lead, b);
  if (b.preview) return { prompt: e.prompt, base: e.base };
  const watch = watchDownloads(ws, lead, { count: 1, onAdd: () => bus.emit('inspo', { ws, lead }), tag: { shot: e.shot, stage: 'edit', of: e.base, ref: e.ref, prompt: e.prompt, note: 'Edited in Pomelli to sit like the reference' } });
  if (b.open !== false) {
    if (process.platform === 'darwin') spawn('open', ['-R', e.baseFile], { detached: true, stdio: 'ignore' }).unref(); else openFolder(ws, lead);
    opener(POMELLI_URL);
  }
  bus.emit('inspo', { ws, lead });
  return { prompt: e.prompt, url: POMELLI_URL, watch, base: e.base };
}
// what was picked in Find references, kept: in References (a picture with its page), or on a lead's board as inspiration
async function keepFound(b = {}) {
  const list = (Array.isArray(b.items) ? b.items : []).map(keepable).filter(Boolean).slice(0, 30);
  if (!list.length) throw new Error('Pick the pictures to keep first.');
  if (b.to?.ws && b.to?.lead) {
    const kind = (x) => (x.lens === 'email' ? 'emailref' : x.lens === 'ad' || x.source === 'metaads' ? 'adref' : x.source === 'pinterest' ? 'pinterest' : 'link');
    const r = await addToBoard(b.to.ws, b.to.lead, { items: list.map((x) => ({ url: x.img, page: x.page, title: x.title, kind: kind(x), by: x.by, note: `Found with “${x.q}”` })) });
    bus.emit('inspo', { ws: b.to.ws, lead: b.to.lead });
    return { added: r.added, failed: r.failed, board: true, items: r.items.map((i) => ({ id: i.id, src: i.src })) };
  }
  const got = [], failed = [];
  for (const x of list) {
    try { const pic = await fetchPicture(x.img); got.push({ ...pic, fid: x.fid, key: x.img.split('?')[0].slice(-120), title: x.title, page: x.page, source: x.source, by: x.by, lens: x.lens, q: x.q }); }
    catch (e) { failed.push({ title: x.title, error: e.message }); }
  }
  if (!got.length) throw new Error(failed[0]?.error || 'None of them could be kept.');
  return { ...addFound(got), failed };
}

// ---- API ---------------------------------------------------------------------------------------------------------------
async function api(req, res, url) {
  const p = url.pathname;
  const m = req.method;
  const q = Object.fromEntries(url.searchParams);
  let mm;

  if (p === '/api/ping') return send(res, 200, { ok: true, app: 'email-studio', version: VERSION });
  if (p === '/api/events' && m === 'GET') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    const push = (type) => (data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    const subs = ['job', 'feed', 'step', 'email', 'scheduler', 'notify', 'batch', 'chat', 'slack', 'studio', 'help', 'inspo', 'workflow'].map((t) => [t, push(t)]);
    for (const [t, f] of subs) bus.on(t, f);
    push('hello')({ version: VERSION });
    const keep = setInterval(() => res.write(': keep\n\n'), 25000);
    req.on('close', () => {
      clearInterval(keep);
      for (const [t, f] of subs) bus.off(t, f);
    });
    return;
  }
  if (p === '/api/setup' && m === 'GET') return send(res, 200, await setupState(q.fresh === '1'));
  if (p === '/api/activity' && m === 'GET') return send(res, 200, activity());
  if (p === '/api/home' && m === 'GET') return send(res, 200, homeFeed());
  if (p === '/api/overview' && m === 'GET') return send(res, 200, overview());
  if (p === '/api/context' && m === 'GET') return send(res, 200, await contextIndex());
  if (p === '/api/overview/focus' && m === 'GET') return send(res, 200, await focus(q.brand, q.id));
  if (p === '/api/overview/task' && m === 'GET') return send(res, 200, await task(q.brand, q.id));
  if (p === '/api/overview/review' && m === 'GET') return send(res, 200, await review(q.brand, q.id));
  if (p === '/api/turnarounds' && m === 'GET') return send(res, 200, turnarounds());
  if (p === '/api/overview/option' && m === 'GET') return send(res, 200, await option(Number(q.skip) || 0));
  if (p === '/api/quick-design' && m === 'POST') return send(res, 200, await quickDesign(await readBody(req)));
  if (p === '/api/vault/gallery' && m === 'GET') return send(res, 200, { emails: gallery() });
  if (p === '/api/vault/replicate' && m === 'POST') {
    const b = await readBody(req);
    const src = gallery().find((x) => x.brand === b.from?.brand && x.id === b.from?.id);
    if (!src) throw new Error('That email isn’t in the vault any more.');
    return send(res, 200, await quickDesign({ ...b, kind: b.kind || null, replicate: replicaNotes(src), draftCopy: b.draftCopy !== false && !String(b.copy || '').trim(),
      pick: { id: src.frame.id, name: `${src.brandName} · ${src.title} (v${src.version})`, fileKey: src.frame.fileKey, why: 'Replicated from the brief vault', brand: src.brand, brandName: src.brandName } }));
  }
  if (p === '/api/state' && m === 'GET') return send(res, 200, { ...snapshot(), scheduler: schedulerState(), autostart: autostartStatus() });

  // Claude Code + Figma MCP
  if (p === '/api/claude/login' && m === 'POST') return send(res, 200, { opened: openTerminal('claude auth login', 'Sign in to Claude (your Pro, Max or Team plan)') });
  if (p === '/api/figma/connect' && m === 'POST') {
    const st = await addFigmaMcp();
    const opened = st.connected ? false : openTerminal('claude mcp login figma', 'Connect Figma to Claude Code: sign in to Figma in your browser and allow access');
    return send(res, 200, { ...st, opened });
  }
  if (p === '/api/figma/check' && m === 'POST') return send(res, 200, enqueue({ type: 'ping' }));

  // connections (tokens are written to studio/secrets and never sent back)
  if ((mm = p.match(/^\/api\/connections\/(asana|clickup|monday|figma|slack|klaviyo|apify)$/))) {
    const t = mm[1];
    if (m === 'DELETE') {
      setSecret(t, null);
      return send(res, 200, publicConnections());
    }
    if (m === 'PUT') {
      const { token } = await readBody(req);
      const tok = String(token || '').trim();
      if (!tok) throw new Error('Paste the token first.');
      let who;
      try {
        if (t === 'figma') who = await (await tool('figma')).me(tok);
        else if (t === 'klaviyo') who = await (await tool('klaviyo')).me(tok);
        else if (t === 'apify') {
          const r = await fetch(`${process.env.EMAIL_STUDIO_APIFY_API || 'https://api.apify.com/v2'}/users/me`, { headers: { authorization: `Bearer ${tok}` }, signal: AbortSignal.timeout(15000) });
          if (!r.ok) throw Object.assign(new Error(`Apify answered ${r.status}`), { status: r.status });
          const u = (await r.json()).data || {};
          who = { name: u.username || 'Apify', email: u.email || null, workspaces: [] };
        }
        else if (t === 'slack') { const a = await slackApi('auth.test', {}, tok); who = { name: `${a.user} · ${a.team}`, email: null, workspaces: [{ name: a.team }] }; }
        else who = await (await tool('pm-client')).whoami(t, tok);
      } catch (e) {
        const name = { asana: 'Asana', clickup: 'ClickUp', monday: 'Monday', figma: 'Figma', slack: 'Slack', klaviyo: 'Klaviyo', apify: 'Apify' }[t];
        throw new Error(e.status === 401 || e.status === 403 ? `${name} didn't accept that token. Copy it again (the whole thing) and paste it here.` : `Couldn't reach ${name}: ${e.message}`);
      }
      setSecret(t, { token: tok, name: who.name, email: who.email });
      if (t === 'slack') startSlack();
      // Klaviyo becomes a source on the References canvas the moment it is connected
      if (t === 'klaviyo') await addSource({ kind: 'klaviyo' }).catch(() => {});
      return send(res, 200, { who: { name: who.name, email: who.email, workspaces: who.workspaces }, connections: publicConnections() });
    }
  }
  if (p === '/api/pm/workspaces' && m === 'GET') return send(res, 200, (await (await tool('pm-client')).whoami(q.tool)).workspaces);
  if (p === '/api/pm/projects' && m === 'GET') return send(res, 200, await (await tool('pm-client')).listProjects(q.tool, q.workspace));
  if (p === '/api/pm/fields' && m === 'GET') return send(res, 200, await (await tool('pm-client')).listFields(q.tool, q.project));
  if (p === '/api/figma/file' && m === 'GET') {
    const f = await tool('figma');
    const parsed = f.parseFigmaUrl(q.url);
    if (!parsed) throw new Error('That is not a Figma file link (it should look like figma.com/design/…).');
    if (!tokenOf('figma')) return send(res, 200, { ...parsed, pages: null, name: null });
    const pg = await f.pages(parsed.fileKey);
    return send(res, 200, { ...parsed, ...pg });
  }

  // brands
  if (p === '/api/brands' && m === 'GET') return send(res, 200, brandSlugs().map(brandSummary));
  if (p === '/api/brands' && m === 'POST') return send(res, 200, createBrand(await readBody(req)));
  // organize: what is where, make a new brand / client workspace, move emails (and their prospects) between brands
  if (p === '/api/organize' && m === 'GET') return send(res, 200, orgLayout());
  if (p === '/api/organize' && m === 'POST') {
    const body = await readBody(req);
    if (body.action === 'create') {
      // "like": start from another brand's Figma file, frame and image settings (a second prospects workspace, say)
      const like = body.like ? brandOf(body.like) : null;
      const base = like ? { figma: like.figma, frame: like.frame, images: like.images, fonts: like.fonts } : {};
      const b = createBrand({ ...base, name: body.name, code: body.code || '', website: body.website || '', ...(body.prospects ? { prospects: true } : {}), ...(body.agency ? { agency: { name: body.agency } } : {}) });
      if (body.rules) writeFileSync(join(BRANDS_DIR, b.slug, 'BRAND.md'), String(body.rules).trim() + '\n');
      return send(res, 200, { created: b.slug, name: b.name });
    }
    if (body.action === 'move') {
      const r = moveEmails({ from: body.from, to: body.to, ids: body.ids || [], prospect: body.prospect || null, dryRun: !!body.dryRun });
      if (!r.dryRun) for (const e of r.emails) bus.emit('email', { brand: r.to, id: e.id, status: emailStatus(r.to, e.id) });
      return send(res, 200, r);
    }
    throw new Error('action is create or move.');
  }
  // extract a brand from its Figma file(s) and its website: the brand is made now, the extract job fills it in
  if (p === '/api/brands/extract/preview' && m === 'POST') {
    const { links = [], name = '' } = await readBody(req);
    const { previewLink } = await tool('pmlinks');
    const out = [];
    for (const l of [].concat(links).map((x) => String(x).trim()).filter(Boolean).slice(0, 10)) out.push(await previewLink(l, name));
    return send(res, 200, out);
  }
  if (p === '/api/brands/extract' && m === 'POST') {
    const b = await extractBrand(await readBody(req));
    return send(res, 200, b);
  }
  if ((mm = p.match(/^\/api\/brands\/([a-z0-9-]+)$/))) {
    const slug = mm[1];
    if (m === 'GET') return send(res, 200, { ...brandSummary(slug), rules: readFileSync(join(BRANDS_DIR, slug, 'BRAND.md'), 'utf8') });
    if (m === 'PUT') {
      const next = mergeBrand(brandOf(slug), await readBody(req));
      next.slug = slug;
      writeJson(join(BRANDS_DIR, slug, 'brand.json'), next);
      return send(res, 200, brandSummary(slug));
    }
  }
  if ((mm = p.match(/^\/api\/brands\/([a-z0-9-]+)\/rules$/)) && m === 'PUT') {
    const { text } = await readBody(req);
    writeFileSync(join(BRANDS_DIR, mm[1], 'BRAND.md'), String(text || ''));
    return send(res, 200, { ok: true });
  }
  // the brand's latest emails (client file first) for "Compare with latest"
  if ((mm = p.match(/^\/api\/brands\/([a-z0-9-]+)\/recent(\/refresh)?$/))) {
    const { recent } = await tool('recent');
    if (m === 'GET' && !mm[2]) return send(res, 200, await recent(mm[1]));
    if (m === 'POST' && mm[2]) return send(res, 200, await recent(mm[1], { refresh: true }));
  }
  if ((mm = p.match(/^\/api\/brands\/([a-z0-9-]+)\/sync$/)) && m === 'POST') {
    return send(res, 200, await syncBrand(mm[1]));
  }
  // Add briefs: a board, task or doc link, or pasted text. A brief that can't be read as it is (or a plan of several
  // emails) is fitted to the studio brief right away, unless the person unticked it.
  if ((mm = p.match(/^\/api\/brands\/([a-z0-9-]+)\/briefs$/)) && m === 'POST') return send(res, 200, await addBriefs(mm[1], await readBody(req)));
  if ((mm = p.match(/^\/api\/brands\/([a-z0-9-]+)\/briefs\/([A-Za-z0-9_.-]+)$/)) && m === 'GET') {
    const x = (await tool('intake')).getBrief(mm[1], mm[2]);
    if (!x) throw new Error('No brief with that id was added by hand.');
    const f = (await tool('fitted')).fittedOf(mm[1], mm[2]);
    return send(res, 200, { id: x.id, name: x.name, source: x.source?.kind || null, fitted: !!f, editText: f ? f.text : x.notes || '' });
  }
  if ((mm = p.match(/^\/api\/brands\/([a-z0-9-]+)\/briefs\/([A-Za-z0-9_.-]+)$/)) && m === 'PUT') {
    const out = (await tool('intake')).editBrief(mm[1], mm[2], (await readBody(req)).notes);
    await syncBrand(mm[1]).catch(() => {});
    return send(res, 200, out);
  }
  if ((mm = p.match(/^\/api\/brands\/([a-z0-9-]+)\/briefs\/([A-Za-z0-9_.-]+)$/)) && m === 'DELETE') {
    const out = (await tool('intake')).removeBrief(mm[1], mm[2]);
    await syncBrand(mm[1]).catch(() => {});
    return send(res, 200, out);
  }
  if ((mm = p.match(/^\/api\/brands\/([a-z0-9-]+)\/briefs\/([A-Za-z0-9_.-]+)\/fit$/)) && m === 'POST') {
    const { notes } = await readBody(req);
    const t = (readJson(join(BRANDS_DIR, mm[1], 'board.json'), { tasks: [] }).tasks || []).find((x) => x.id === mm[2]);
    return send(res, 200, enqueue({ type: 'fit', brand: mm[1], target: mm[2], notes: notes || null, title: `Fit to the studio brief · ${t?.name || mm[2]}` }));
  }
  // "Build anyway": the owner accepts a brief the studio flagged (missing links, a board status that isn't ready yet).
  // POST sets it, DELETE takes it back. The flags still show as warnings; nothing changes on the board.
  if ((mm = p.match(/^\/api\/brands\/([a-z0-9-]+)\/briefs\/([A-Za-z0-9_.-]+)\/accept$/)) && (m === 'POST' || m === 'DELETE')) {
    const file = join(BRANDS_DIR, mm[1], 'accepted.json');
    const all = readJson(file, {}) || {};
    if (m === 'POST') all[mm[2]] = { at: new Date().toISOString() };
    else delete all[mm[2]];
    writeJson(file, all);
    return send(res, 200, { ok: true, accepted: m === 'POST' });
  }
  if ((mm = p.match(/^\/api\/brands\/([a-z0-9-]+)\/briefs\/([A-Za-z0-9_.-]+)\/fitted$/)) && m === 'GET') {
    const f = (await tool('fitted')).fittedOf(mm[1], mm[2]);
    // what the fit found missing: on the fitted brief, or (a brief split from a plan) on the brief itself
    const hand = (readJson(join(BRANDS_DIR, mm[1], 'briefs-by-hand.json'), []) || []).find((x) => String(x.id) === mm[2]);
    return send(res, 200, f ? { text: f.text, at: f.at, missing: f.missing || [], questions: f.questions || [], vault: f.vault || null } : { text: null, missing: hand?.missing || [], questions: [], vault: hand?.vault || null });
  }
  if ((mm = p.match(/^\/api\/brands\/([a-z0-9-]+)\/briefs\/([A-Za-z0-9_.-]+)\/fitted$/)) && m === 'DELETE') {
    (await tool('fitted')).dropFitted(mm[1], mm[2]);
    await syncBrand(mm[1]).catch(() => {});
    return send(res, 200, { ok: true });
  }
  // the studio brief template and its examples by email type, to copy or download
  if (p === '/api/brief-template' && m === 'GET') {
    const base = existsSync(join(STUDIO_DIR, 'briefs', 'STUDIO-BRIEF.md')) ? join(STUDIO_DIR, 'briefs') : join(TEMPLATE_DIR, 'briefs');
    // the vault: one studio brief per kind of email, with its angles and blocks (tools/vault.mjs)
    const { loadVault } = await import(pathToFileURL(join(base, '..', 'tools', 'vault.mjs')).href);
    return send(res, 200, { main: readFileSync(join(base, 'STUDIO-BRIEF.md'), 'utf8'), vault: loadVault(join(base, 'vault')) });
  }
  if (p === '/api/week' && m === 'GET') return send(res, 200, await weekView(q.brand, q.week));

  // emails
  if ((mm = p.match(/^\/api\/emails\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)$/)) && m === 'GET') return send(res, 200, await emailFiles(mm[1], mm[2]));
  if ((mm = p.match(/^\/api\/emails\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\/review$/)) && m === 'POST') {
    const [, slug, id] = mm;
    const { decision, note } = await readBody(req);
    const st = emailStatus(slug, id) || {};
    const by = loadSettings().reviewer || 'Owner';
    saveReview(`${slug}/${id}`, { decision, note: note || '', version: st.version || 1, by, at: new Date().toISOString() });
    if (decision === 'approve') return send(res, 200, enqueue({ type: 'approve', brand: slug, target: id, by, title: `Approve · ${st.title || id}` }));
    if (decision === 'changes') {
      if (!String(note || '').trim()) throw new Error('Write what should change.');
      return send(res, 200, enqueue({ type: 'remix', brand: slug, target: id, notes: note, title: `v${(st.version || 1) + 1} · ${st.title || id}` }));
    }
    throw new Error('decision must be approve or changes');
  }
  if ((mm = p.match(/^\/api\/emails\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\/evidence$/)) && m === 'PUT') return send(res, 200, await setEvidence(mm[1], mm[2], await readBody(req)));
  // the reviewer: copy check + client comments
  if ((mm = p.match(/^\/api\/emails\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\/copy-check$/)) && m === 'POST') {
    const st = emailStatus(mm[1], mm[2]) || {};
    return send(res, 200, enqueue({ type: 'review', brand: mm[1], target: mm[2], title: `Check copy · ${st.title || mm[2]}` }));
  }
  if ((mm = p.match(/^\/api\/emails\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\/comments$/)) && m === 'POST') return send(res, 200, await (await tool('comments')).collect(mm[1], mm[2]));
  if ((mm = p.match(/^\/api\/emails\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\/pasted$/)) && m === 'POST') return send(res, 200, addPasted(mm[1], mm[2], await readBody(req)));
  if ((mm = p.match(/^\/api\/emails\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\/pasted\/(\d+)$/)) && m === 'DELETE') return send(res, 200, removePasted(mm[1], mm[2], mm[3]));
  if ((mm = p.match(/^\/api\/emails\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\/accept$/)) && m === 'POST') {
    const body = await readBody(req);
    return send(res, 200, await acceptFinding(mm[1], mm[2], { ...body, by: loadSettings().reviewer || 'Owner' }));
  }
  if (p === '/api/reviews' && m === 'GET') return send(res, 200, loadReviews());

  // the Brands & library canvas
  if ((mm = p.match(/^\/api\/brands\/([a-z0-9-]+)\/emails$/)) && m === 'GET') return send(res, 200, listEmails(mm[1]).map((e) => ({ id: e.id, title: e.title || e.name || e.id, state: e.state, version: e.version || 0 })));

  // ---- References: every design the studio can work from, what each is good for, and what to do with them ----
  if (p === '/api/refs' && m === 'GET') return send(res, 200, await refsData());
  if (p === '/api/refs/sources' && m === 'POST') return send(res, 200, await addSource(await readBody(req)));
  if (p === '/api/refs/check' && m === 'POST') return send(res, 200, await syncRefs());
  if ((mm = p.match(/^\/api\/refs\/sources\/([a-z0-9]+)$/)) && m === 'DELETE') return send(res, 200, removeSource(mm[1]));
  if ((mm = p.match(/^\/api\/refs\/sources\/([a-z0-9]+)\/check$/)) && m === 'POST') return send(res, 200, await syncSource(mm[1]));
  if (p === '/api/refs/shots' && m === 'POST') return send(res, 200, addShots(await readBody(req)));
  if ((mm = p.match(/^\/api\/refs\/items\/([a-z0-9]+)$/)) && m === 'PUT') return send(res, 200, updateItem(mm[1], await readBody(req)));
  if ((mm = p.match(/^\/api\/refs\/items\/([a-z0-9]+)$/)) && m === 'DELETE') return send(res, 200, removeItem(mm[1]));
  if (p === '/api/refs/dossier' && m === 'GET') return send(res, 200, await refDossier(q.id));
  if (p === '/api/refs/read' && m === 'POST') {
    if (!untagged(1).length) throw new Error('Every picture is already read.');
    return send(res, 200, enqueue({ type: 'reftag', title: 'Read new references' }));
  }
  // Find references: one question, one source at a time (the page asks them side by side and shows the quick ones first)
  if (p === '/api/find/setup' && m === 'GET') return send(res, 200, { ...findSetup(), takes: TAKES });
  if (p === '/api/find' && m === 'GET') return send(res, 200, await findRefs({ q: q.q, lens: q.lens, source: q.source, more: q.more || null, studio: q.source === 'studio' ? await refsData() : null }));
  if (p === '/api/find/keep' && m === 'POST') return send(res, 200, await keepFound(await readBody(req)));
  if (p === '/api/refs/remix' && m === 'POST') {
    const b = await readBody(req);
    const plan = await remixPlan(b);
    return send(res, 200, await quickDesign({ brand: b.brand, name: b.name || `Remix · ${plan.chosen[0].title}`.slice(0, 120), send: b.send, goal: b.goal, offer: b.offer, copy: b.copy, products: b.products, kind: b.kind || null, look: (b.patterns || []).join(', '), replicate: plan.notes, draftCopy: !String(b.copy || '').trim(), pick: plan.pick }));
  }
  if (p === '/api/refs/presentations' && m === 'POST') {
    const b = await readBody(req);
    const pres = await createPresentation({ ...b, by: loadSettings().reviewer || null });
    const job = b.write === false && !b.figma ? null : enqueue({ type: 'present', brand: pres.brand, target: pres.id, title: `Presentation · ${pres.title}`, notes: b.figma ? 'figma' : '' });
    return send(res, 200, { presentation: pres, jobId: job?.id || null });
  }
  if ((mm = p.match(/^\/api\/refs\/presentations\/([a-z0-9]+)$/)) && m === 'GET') return send(res, 200, presentation(mm[1]));
  if ((mm = p.match(/^\/api\/refs\/presentations\/([a-z0-9]+)$/)) && m === 'DELETE') return send(res, 200, removePresentation(mm[1]));
  if ((mm = p.match(/^\/api\/refs\/presentations\/([a-z0-9]+)\/figma$/)) && m === 'POST') { const pres = presentation(mm[1]); return send(res, 200, enqueue({ type: 'present', brand: pres.brand, target: pres.id, title: `Presentation in Figma · ${pres.title}`, notes: 'figma' })); }
  if (p === '/api/refs/dossier/figma' && m === 'POST') {
    const b = await readBody(req);
    const dz = await refDossier(b.id);
    if (!dz.item.figma?.nodeId || !dz.item.figma?.fileKey) throw new Error('This reference has no Figma frame, so its dossier stays in the app.');
    return send(res, 200, enqueue({ type: 'refdossier', brand: dz.item.brand || null, target: b.id, title: `Dossier in Figma · ${dz.item.title}` }));
  }
  // the Help center: the guide, and questions answered from it by Claude (streamed as 'help' events)
  if (p === '/api/help' && m === 'GET') return send(res, 200, guide());
  if (p === '/api/help/ask' && m === 'POST') { const b = await readBody(req); return send(res, 200, askHelp({ q: b.q, page: b.page })); }
  if (p === '/api/help/stop' && m === 'POST') { const b = await readBody(req); return send(res, 200, stopHelp(String(b.id || ''))); }
  if (p === '/api/library' && m === 'GET') return send(res, 200, await libraryData());
  if ((mm = p.match(/^\/api\/library\/([a-z0-9-]+)\/split$/)) && m === 'POST') return send(res, 200, enqueue({ type: 'library', brand: mm[1], only: (await readBody(req)).count || 12, title: `Library · split approved emails into parts` }));
  // the canvas
  if (p === '/api/canvas' && m === 'GET') return send(res, 200, canvasData());
  // Design stage: every new design waiting for a review (studio emails + Review Desk designs), and discarding one
  if (p === '/api/stage' && m === 'GET') { const cv = canvasData(); await syncStudioDesk(cv, emailFiles); return send(res, 200, stageQueue(cv, snapshot())); }
  if (p === '/api/stage/discard' && m === 'POST') { const b = await readBody(req); return send(res, 200, stageDiscard({ ...b, by: loadSettings().reviewer || 'Owner' })); }
  if (p === '/api/stage/restore' && m === 'POST') return send(res, 200, stageRestore(await readBody(req)));
  if (p === '/api/canvas/layout' && m === 'PUT') {
    const patch = await readBody(req);
    const cur = readJson(join(DATA_DIR, 'canvas.json'), { areas: {}, cards: {} }) || { areas: {}, cards: {} };
    const num = (v) => ({ x: Math.round(Number(v?.x) || 0), y: Math.round(Number(v?.y) || 0) });
    for (const [k, v] of Object.entries(patch.areas || {})) cur.areas[k] = num(v);
    for (const [k, v] of Object.entries(patch.cards || {})) if (v === null) delete cur.cards[k]; else cur.cards[k] = num(v);
    if (patch.view) cur.view = { x: Number(patch.view.x) || 0, y: Number(patch.view.y) || 0, z: Math.max(0.2, Math.min(2, Number(patch.view.z) || 1)) };
    writeJson(join(DATA_DIR, 'canvas.json'), cur);
    return send(res, 200, { ok: true });
  }
  if ((mm = p.match(/^\/api\/brands\/([a-z0-9-]+)\/library$/)) && m === 'GET') return send(res, 200, librarySearch(mm[1], q.q, q.kind));
  if ((mm = p.match(/^\/api\/emails\/([a-z0-9-]+)\/([^/]+)\/new-version$/)) && m === 'POST') {
    try { return send(res, 200, await recordEdits(mm[1], decodeURIComponent(mm[2]), await readBody(req))); } catch (e) { return send(res, 400, { error: e.message }); }
  }
  if ((mm = p.match(/^\/api\/emails\/([a-z0-9-]+)\/([^/]+)\/adopt$/)) && m === 'POST') {
    try { return send(res, 200, await adoptDesign(mm[1], decodeURIComponent(mm[2]), await readBody(req))); } catch (e) { return send(res, 400, { error: e.message }); }
  }
  if ((mm = p.match(/^\/api\/brands\/([a-z0-9-]+)\/library\/index$/)) && m === 'POST') {
    try { return send(res, 200, await indexDesigns(mm[1], (await readBody(req)).link || null)); } catch (e) { return send(res, 400, { error: e.message }); }
  }
  if ((mm = p.match(/^\/api\/brands\/([a-z0-9-]+)\/thumbs$/)) && m === 'POST') return send(res, 200, await libraryThumbs(mm[1], (await readBody(req)).items));
  // where every part of an email came from: layout, rows, pictures, prices
  if ((mm = p.match(/^\/api\/emails\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\/sources$/)) && m === 'GET') return send(res, 200, sourcesOf(mm[1], mm[2]));
  // a lead's board: what the studio found for it, with where; you pick what the emails may use
  if ((mm = p.match(/^\/api\/inspo\/([a-z0-9-]+)\/([a-z0-9-]+)$/))) {
    if (m === 'GET') {
      // a workflow waiting on you for this lead (your references, or the capture), so the board can say so
      const run = workflowRuns().find((r) => r.state === 'waiting' && r.ctx?.ws === mm[1] && r.ctx?.lead === mm[2] && ['mine', 'brand', 'pick', 'pomelli'].includes(r.steps[r.at]?.kind));
      const card = readCard(mm[1], mm[2]);
      return send(res, 200, { ...getBoard(mm[1], mm[2]), waiting: run ? { run: run.id, kind: run.steps[run.at].kind, label: run.steps[run.at].label, name: run.name } : null, blocked: !card?.captured && isBlocked(card) ? card.error : null, captured: card?.captured || null, capturing: captureWatching(mm[1], mm[2]), doc: docState(mm[1], mm[2]) ? `/lead-doc/${mm[1]}/${mm[2]}/` : null });
    }
    if (m === 'POST') return send(res, 200, await addToBoard(mm[1], mm[2], await readBody(req)));
  }
  // a site that blocks automated readers: your browser reads it (a script that saves one file to Downloads)
  if ((mm = p.match(/^\/api\/inspo\/([a-z0-9-]+)\/([a-z0-9-]+)\/capture$/)) && m === 'POST') return send(res, 200, captureFor(mm[1], mm[2]));
  if ((mm = p.match(/^\/api\/inspo\/([a-z0-9-]+)\/([a-z0-9-]+)\/capture\/import$/)) && m === 'POST') {
    const r = await importCapture(mm[1], mm[2], await readBody(req), { addToBoard });
    bus.emit('inspo', { ws: mm[1], lead: mm[2] });
    return send(res, 200, r);
  }
  // the lead doc: Claude's words for it, and the doc made from everything the lead has
  if ((mm = p.match(/^\/api\/lead-doc\/([a-z0-9-]+)\/([a-z0-9-]+)$/))) {
    if (m === 'GET') return send(res, 200, { doc: docState(mm[1], mm[2]), url: `/lead-doc/${mm[1]}/${mm[2]}/` });
    if (m === 'POST') return send(res, 200, saveDocParts(mm[1], mm[2], await readBody(req)));
  }
  if ((mm = p.match(/^\/api\/lead-doc\/([a-z0-9-]+)\/([a-z0-9-]+)\/build$/)) && m === 'POST') return send(res, 200, buildLeadDoc(mm[1], mm[2], { run: runFor(mm[1], mm[2]) }));
  if ((mm = p.match(/^\/api\/inspo\/([a-z0-9-]+)\/([a-z0-9-]+)\/gather$/)) && m === 'POST') {
    const r = await gatherBoard(mm[1], mm[2], { readLead });
    bus.emit('inspo', { ws: mm[1], lead: mm[2] });
    return send(res, 200, r);
  }
  // workflows: the library, what you installed, runs
  if (p === '/api/workflows' && m === 'GET') { const lib = workflowLibrary(); for (const w of lib.installed) w.next = nextRun(w.trigger.schedule); return send(res, 200, { ...lib, port }); }
  if (p === '/api/workflows' && m === 'POST') return send(res, 200, createWorkflow(await readBody(req)));
  if (p === '/api/workflows/commands' && m === 'GET') return send(res, 200, chatCommands());
  if (p === '/api/workflows/chat' && m === 'POST') { const b = await readBody(req); return send(res, 200, await startFromChat({ text: b.text, chat: b.chat || null, inputs: b.inputs || {}, details: b.details || null })); }
  if ((mm = p.match(/^\/api\/workflows\/runs\/(w[a-z0-9]+)$/)) && m === 'GET') return send(res, 200, getRun(mm[1]));
  if ((mm = p.match(/^\/api\/workflows\/runs\/(w[a-z0-9]+)\/(continue|skip|stop|retry|pomelli|capture|now|start)$/)) && m === 'POST') return send(res, 200, await runAction(mm[1], mm[2]));
  if ((mm = p.match(/^\/api\/workflows\/([a-z0-9-]+)\/install$/)) && m === 'POST') return send(res, 200, installWorkflow(mm[1]));
  if ((mm = p.match(/^\/api\/workflows\/([a-z0-9-]+)\/reset$/)) && m === 'POST') return send(res, 200, resetWorkflow(mm[1]));
  if ((mm = p.match(/^\/api\/workflows\/([a-z0-9-]+)\/hook\/([a-f0-9]{16,40})$/)) && m === 'POST') { const b = await readBody(req); const r = await workflowHook(mm[1], mm[2], b.inputs || b); return send(res, 200, { id: r.id, state: r.state }); }
  if ((mm = p.match(/^\/api\/workflows\/([a-z0-9-]+)\/run$/)) && m === 'POST') { const b = await readBody(req); return send(res, 200, await startRun(mm[1], b.inputs || {}, { at: b.at || null, details: b.details || null, chat: b.chat || null, how: b.chat ? 'chat' : 'manual' })); }
  if ((mm = p.match(/^\/api\/workflows\/([a-z0-9-]+)$/)) && m === 'PUT') { const b = await readBody(req); return send(res, 200, b.workflow ? saveDef(mm[1], b.workflow) : tuneWorkflow(mm[1], b)); }
  if ((mm = p.match(/^\/api\/workflows\/([a-z0-9-]+)$/)) && m === 'DELETE') return send(res, 200, uninstallWorkflow(mm[1]));
  // Pomelli: the brief to paste, Pomelli opened in the browser, and every picture downloaded meanwhile brought onto the board
  if ((mm = p.match(/^\/api\/inspo\/([a-z0-9-]+)\/([a-z0-9-]+)\/pomelli$/))) {
    const [, ws, lead] = mm;
    if (m === 'DELETE') return send(res, 200, stopWatch(ws, lead));
    if (m === 'GET') return send(res, 200, { brief: pomelliBrief(ws, lead, Object.fromEntries(url.searchParams)), url: POMELLI_URL });
    return send(res, 200, startPomelli(ws, lead, await readBody(req)));
  }
  // product shots: the standard list, one shot's prompt, one shot started in Pomelli, the placing edit, the run sheet
  if (p === '/api/shots/standard' && m === 'GET') return send(res, 200, { shots: STANDARD_SHOTS });
  if ((mm = p.match(/^\/api\/inspo\/([a-z0-9-]+)\/([a-z0-9-]+)\/shots\/sheet$/)) && m === 'GET') return send(res, 200, shotSheet(mm[1], mm[2], { product: q.product || '' }));
  if ((mm = p.match(/^\/api\/inspo\/([a-z0-9-]+)\/([a-z0-9-]+)\/shots\/sheet$/)) && m === 'POST') {
    // the run sheet handed to Claude in Chrome (or a person): the downloads that follow are filed as its shots, in order
    const [, ws, lead] = mm;
    const sheet = shotSheet(ws, lead, await readBody(req));
    if (!sheet.count) return send(res, 200, sheet);
    const watch = watchDownloads(ws, lead, { count: sheet.count, minutes: 90, onAdd: () => bus.emit('inspo', { ws, lead }), tag: sheet.shots.map((s) => ({ shot: s, stage: 'base', note: `${shotOf(s).name}: made in Pomelli from the run sheet` })) });
    bus.emit('inspo', { ws, lead });
    return send(res, 200, { ...sheet, watch });
  }
  if ((mm = p.match(/^\/api\/inspo\/([a-z0-9-]+)\/([a-z0-9-]+)\/shots\/edit$/)) && m === 'POST') return send(res, 200, startShotEdit(mm[1], mm[2], await readBody(req)));
  if ((mm = p.match(/^\/api\/inspo\/([a-z0-9-]+)\/([a-z0-9-]+)\/shots\/([a-z]+)$/))) {
    if (m === 'GET') return send(res, 200, { prompt: shotPrompt(mm[1], mm[2], mm[3], { product: q.product || '' }), url: POMELLI_URL });
    if (m === 'POST') return send(res, 200, startShot(mm[1], mm[2], mm[3], await readBody(req)));
  }
  if ((mm = p.match(/^\/api\/inspo\/([a-z0-9-]+)\/([a-z0-9-]+)\/open$/)) && m === 'POST') {
    return send(res, 200, { opened: openFolder(mm[1], mm[2]) });
  }
  if ((mm = p.match(/^\/api\/inspo\/([a-z0-9-]+)\/([a-z0-9-]+)\/(i\d+)$/)) && ['PUT', 'DELETE'].includes(m)) {
    const body = m === 'PUT' ? await readBody(req) : { remove: true };
    return send(res, 200, changeBoard(mm[1], mm[2], mm[3], body));
  }
  // the floating card's actions
  if ((mm = p.match(/^\/api\/emails\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\/assets$/)) && m === 'POST') {
    const a = await (await tool('assets')).collectAssets(mm[1], mm[2]);
    bus.emit('email', { brand: mm[1], id: mm[2], status: emailStatus(mm[1], mm[2]) });
    return send(res, 200, a);
  }
  // a file the person adds to an email's assets (drop or pick): saved with "you" as its source
  if ((mm = p.match(/^\/api\/emails\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\/assets\/add$/)) && m === 'POST') {
    const { name, data, from } = await readBody(req);
    const buf = Buffer.from(String(data || ''), 'base64');
    if (!buf.length) throw new Error('Empty file.');
    const dir = join(BRANDS_DIR, mm[1], 'emails', mm[2], 'assets');
    mkdirSync(dir, { recursive: true });
    const idx = readJson(join(dir, 'index.json'), { assets: [], saved: 0, failed: 0, images: 0, ai: [], errors: [] }) || {};
    const n = (idx.assets || []).length + 1;
    const file = `you-${String(n).padStart(2, '0')} ${String(name || 'file').replace(/[^\w.\- ()]+/g, '_').slice(0, 90)}`;
    writeFileSync(join(dir, file), buf);
    const kind = /\.(jpe?g|png|gif|webp)$/i.test(file) ? 'image' : /\.pdf$/i.test(file) ? 'pdf' : 'other';
    idx.assets = [...(idx.assets || []), { n, name, from: from ? String(from).slice(0, 80) : 'you', byHand: true, kind, file: `assets/${file}`, bytes: buf.length, at: new Date().toISOString() }];
    idx.saved = idx.assets.filter((x) => x.file).length;
    idx.images = idx.assets.filter((x) => x.file && x.kind === 'image').length;
    writeJson(join(dir, 'index.json'), idx);
    return send(res, 200, idx);
  }
  if ((mm = p.match(/^\/api\/emails\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\/decisions$/))) {
    if (m === 'GET') return send(res, 200, loadDecisions(mm[1], mm[2]));
    if (m === 'POST') {
      const body = await readBody(req);
      // "Leave as is" is also an accepted line for the bouncer (re-scored at once, no AI)
      if (body.call === 'leave' && body.finding) await acceptFinding(mm[1], mm[2], { units: body.finding.units || [], design: body.finding.design || '', by: loadSettings().reviewer || 'Owner', why: body.note || '' });
      return send(res, 200, addDecision(mm[1], mm[2], body));
    }
  }
  if ((mm = p.match(/^\/api\/emails\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\/decisions\/(\d+)$/)) && m === 'DELETE') return send(res, 200, removeDecision(mm[1], mm[2], mm[3]));
  if ((mm = p.match(/^\/api\/emails\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\/to-designer$/)) && m === 'POST') return send(res, 200, await sendToDesigner(mm[1], mm[2], await readBody(req)));
  if ((mm = p.match(/^\/api\/emails\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\/send-changes$/)) && m === 'POST') return send(res, 200, sendChanges(mm[1], mm[2], (await readBody(req)).note));
  if ((mm = p.match(/^\/api\/emails\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\/pick$/)) && m === 'POST') return send(res, 200, pickPrecedent(mm[1], mm[2], await readBody(req)));

  // jobs
  // Requests: the person asks in words; each request is an "ask" job, a reply continues the same conversation
  if (p === '/api/requests' && m === 'GET') return send(res, 200, loadJobs().jobs.filter((j) => j.type === 'ask').sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 60).map((j) => ({ id: j.id, parent: j.parent || null, brand: j.brand, text: j.notes, status: j.status, createdAt: j.createdAt, endedAt: j.endedAt || null, now: j.status === 'running' ? (j.steps || []).slice(-1)[0]?.now || null : null, result: j.result || null, error: j.error || null })));
  if (p === '/api/requests' && m === 'POST') {
    const { text, brand, parent } = await readBody(req);
    const t = String(text || '').trim();
    if (!t) throw new Error('Write what you need first.');
    return send(res, 200, enqueue({ type: 'ask', brand: brand || null, notes: t.slice(0, 4000), parent: parent || null, title: `Request · ${t.replace(/\s+/g, ' ').slice(0, 60)}` }));
  }
  // the Claude chat (a real Claude Code session that drives the studio through its connector)
  if (p === '/api/chats' && m === 'GET') return send(res, 200, listChats());
  if (p === '/api/chats' && m === 'POST') { const b = await readBody(req); return send(res, 200, sendChat({ id: b.id || null, text: b.text, page: b.page, context: b.context, files: b.files })); }
  // a brand the studio doesn't know yet, named in the chat: spot it, read its website by code, set it up in one card
  if (p === '/api/lead/spot' && m === 'POST') { const b = await readBody(req); const s = spotLead(b.text); return send(res, 200, s.lead && !s.lead.known ? { ...s, options: await leadOptions() } : s); }
  if (p === '/api/lead/read' && m === 'POST') { const b = await readBody(req); return send(res, 200, await readLead(b.url, { force: !!b.force })); }
  if (p === '/api/lead/research' && m === 'POST') return send(res, 200, saveResearch(await readBody(req)));
  if (p === '/api/lead/open' && m === 'POST') {
    const b = await readBody(req);
    const s = spotLead(b.text);
    if (!s.lead || s.lead.known) throw new Error('No new brand in that message.');
    readLead(s.lead.url).catch(() => {}); // start reading its website now: the card asks for it next
    return send(res, 200, holdChat({ id: b.id || null, text: b.text, page: b.page, context: b.context, files: b.files, lead: { url: s.lead.url, host: s.lead.host, figma: s.figma || [], guess: guessMake(b.text) } }));
  }
  if ((mm = p.match(/^\/api\/lead\/([a-z0-9]+)\/(start|skip)$/)) && m === 'POST') {
    const b = await readBody(req);
    const held = heldLead(mm[1]);
    const files = held.files.map(({ id, name }) => ({ id, name }));
    if (mm[2] === 'skip') {
      held.drop();
      return send(res, 200, { ...sendChat({ id: mm[1], text: held.text, page: held.page, context: held.context, files }), display: held.text });
    }
    const r = await startLead({ url: held.lead.url, settings: b.settings || {}, text: held.text, figma: held.lead.figma || [] });
    // the lead's board fills while Claude writes the briefs: the builds that follow take the pictures picked on it
    gatherBoard(r.workspace.slug, r.prospect.slug, { readLead }).then(() => bus.emit('inspo', { ws: r.workspace.slug, lead: r.prospect.slug })).catch(() => {});
    held.done({ state: 'started', name: r.prospect.name, workspace: r.workspace, prospect: r.prospect, make: r.make, go: r.go, settings: b.settings || {} });
    return send(res, 200, { ...sendChat({ id: mm[1], text: r.display, page: held.page, context: held.context, files, hidden: r.hidden, lead: false, auto: true }), display: r.display, workspace: r.workspace, prospect: r.prospect });
  }
  if (p === '/api/chats/mirror' && m === 'POST') return send(res, 200, mirrorChat(await readBody(req)));
  if (p === '/api/chats/upload' && m === 'POST') return send(res, 200, saveUpload(await readBody(req)));
  if ((mm = p.match(/^\/api\/chats\/([a-z0-9]+)$/)) && m === 'GET') return send(res, 200, getChat(mm[1]));
  if ((mm = p.match(/^\/api\/chats\/([a-z0-9]+)$/)) && m === 'DELETE') return send(res, 200, deleteChat(mm[1]));
  if ((mm = p.match(/^\/api\/chats\/([a-z0-9]+)\/stop$/)) && m === 'POST') return send(res, 200, stopChat(mm[1]));
  // Slack: the channels the studio watches, and the messages it caught
  if (p === '/api/slack' && m === 'GET') return send(res, 200, { ...slackState(), manifest: MANIFEST });
  if (p === '/api/slack' && m === 'PUT') return send(res, 200, setWatch(await readBody(req)));
  if (p === '/api/slack/channels' && m === 'GET') return send(res, 200, await slackChannels());
  if (p === '/api/slack/check' && m === 'POST') return send(res, 200, await checkSlack({ manual: true }));
  if (p === '/api/slack/inbox' && m === 'GET') return send(res, 200, inbox({ all: q.all === '1' }));
  if ((mm = p.match(/^\/api\/slack\/inbox\/([A-Z0-9]+:[0-9.]+)\/(brief|feedback|dismiss|restore)$/)) && m === 'POST') return send(res, 200, await actOnItem(mm[1], mm[2], await readBody(req)));
  // the desktop app: "Email Studio" in Applications / the Start menu
  if (p === '/api/desktop/app' && m === 'POST') return send(res, 200, (await import('../desktop/make-app.mjs')).makeApp());
  if (p === '/api/jobs' && m === 'POST') return send(res, 200, enqueue(await readBody(req)));
  // batches: many emails at once, one at a time on the owner's Claude plan
  if (p === '/api/desk' && m === 'GET') return send(res, 200, deskBatches());
  { const fm = p.match(/^\/api\/desk\/([^/]+)\/fix$/);
    if (fm && m === 'POST') {
      const b = await readBody(req);
      deskEmail(fm[1], String(b.id || ''));
      if (!String(b.text || '').trim()) return send(res, 400, { error: 'Nothing to fix' });
      // a studio email is fixed by the studio's own job: a new version from these notes, then the copy check again
      const se = fm[1] === STUDIO_BATCH ? parseStudioDeskId(b.id) : null;
      if (se) saveReview(`${se.slug}/${se.id}`, { decision: 'changes', note: String(b.text).slice(0, 8000), version: emailStatus(se.slug, se.id)?.version || 1, by: loadSettings().reviewer || 'Owner', at: new Date().toISOString() });
      const job = se
        ? enqueue({ type: 'remix', brand: se.slug, target: se.id, notes: String(b.text).slice(0, 8000), title: `v${(emailStatus(se.slug, se.id)?.version || 1) + 1} · ${String(b.name || se.id).replace(/\s*\(v\d+\)$/, '').slice(0, 80)}`, by: 'Review' })
        : enqueue({ type: 'deskfix', target: `${fm[1]}/${b.id}`, notes: String(b.text).slice(0, 8000), title: `Fix · ${String(b.name || b.id).slice(0, 80)}`, by: 'Review Desk' });
      const items = Array.isArray(b.items) ? b.items.slice(0, 40).map((t) => String(t).slice(0, 300)) : [];
      // every run is remembered on the email: what was asked, and how the run before this one ended
      const old = deskCollection(fm[1], 'requests').find((r) => r.id === b.id)?.data || {};
      const history = (old.history || []).map((h) => (h.jobId === old.jobId && !h.result
        ? { ...h, result: { status: old.status, v: old.v || null, summary: old.summary || '', error: old.error || '', skipped: old.skipped || [] } } : h));
      history.push({ jobId: job.id, at: new Date().toISOString(), ask: String(b.ask || '').slice(0, 2000), items });
      deskRequest(fm[1], b.id, { status: 'queued', stage: 'queued', jobId: job.id, source: b.ask ? 'ask' : 'fixes', ask: String(b.ask || '').slice(0, 2000), step: 'Waiting for its turn', at: new Date().toISOString(), startedAt: null, endedAt: null, error: null, activity: [], items, done: [], skipped: [], summary: '', v: null, history: history.slice(-20) });
      return send(res, 200, { ok: true, jobId: job.id });
    } }
  // Client notice: was the client already told about this email, where (Slack thread / task comment), and what they said
  { const nm = p.match(/^\/api\/desk\/([^/]+)\/notice\/([^/]+)$/);
    if (nm && m === 'GET') {
      const { e } = deskEmail(nm[1], nm[2]);
      const slug = brandSlugs().find((s) => { const b = brandOf(s); const names = [b.name, b.agency?.name].filter(Boolean).map((x) => x.toLowerCase()); return names.includes(String(e.client || '').toLowerCase()) || names.includes(String(e.brand || '').toLowerCase()); });
      const t = taskFromUrl(e.task);
      const { clientNotice } = await import('./lib/clientnotice.mjs');
      return send(res, 200, await clientNotice(e, { brand: slug || null, taskId: t?.tool === 'clickup' ? t.id : null }));
    } }
  // After approve: GET = what can happen next (task, statuses, the message), POST = approve and do the picked steps
  { const am = p.match(/^\/api\/desk\/([^/]+)\/after\/([^/]+)$/);
    if (am && m === 'GET' && am[1] === STUDIO_BATCH) {
      const { e } = deskEmail(am[1], am[2]);
      return send(res, 200, { task: null, statuses: [], status: '', reviewer: loadSettings().reviewer || '', message: `Approved v${e.version}.`, figma: e.figma });
    }
    if (am && m === 'POST' && am[1] === STUDIO_BATCH) {
      // a studio email: the studio's own approve (moves the frame to ✅ Approved in Figma), followed on the desk
      const se = parseStudioDeskId(am[2]);
      const st = se && emailStatus(se.slug, se.id);
      if (!st) return send(res, 404, { error: 'Unknown email' });
      const by = loadSettings().reviewer || 'Owner';
      saveReview(`${se.slug}/${se.id}`, { decision: 'approve', note: '', version: st.version || 1, by, at: new Date().toISOString() });
      const job = enqueue({ type: 'approve', brand: se.slug, target: se.id, by, title: `Approve · ${st.title || se.id}` });
      deskAfter(am[1], am[2], { status: 'queued', jobId: job.id, plan: { figma: true }, steps: [{ key: 'figma', label: 'Move it to ✅ Approved in Figma', status: 'queued' }], at: new Date().toISOString(), startedAt: null, endedAt: null, error: null });
      return send(res, 200, { ok: true, jobId: job.id });
    }
    if (am && m === 'GET') {
      const { e } = deskEmail(am[1], am[2]);
      const t = taskFromUrl(e.task);
      const slug = brandSlugs().find((s) => { const b = brandOf(s); const names = [b.name, b.agency?.name].filter(Boolean).map((x) => x.toLowerCase()); return names.includes(String(e.client || '').toLowerCase()) || names.includes(String(e.brand || '').toLowerCase()); });
      const pm = slug ? brandOf(slug).pm || {} : {};
      const statuses = [...new Set([pm.toDesigner?.approved, ...(pm.designed || [])].filter(Boolean))];
      return send(res, 200, { task: t, statuses: statuses.length ? statuses : ['waiting for approval'], status: pm.toDesigner?.approved || statuses[0] || 'waiting for approval', reviewer: loadSettings().reviewer || '', message: deskApproveMessage(e, { reviewer: loadSettings().reviewer || '' }), figma: e.figma });
    }
    if (am && m === 'POST') {
      const b = await readBody(req);
      const { e } = deskEmail(am[1], am[2]);
      const plan = { figma: !!b.figma, task: !!b.task, status: b.status ? String(b.status).slice(0, 60) : '', note: String(b.note || '').slice(0, 2000) };
      const steps = [plan.figma && { key: 'figma', label: 'Place it in Figma', status: 'queued' }, plan.task && { key: 'task', label: `Update the ${taskFromUrl(e.task)?.tool === 'asana' ? 'Asana' : taskFromUrl(e.task)?.tool === 'monday' ? 'Monday' : 'ClickUp'} task`, status: 'queued' }].filter(Boolean);
      if (!steps.length) { deskMarkApproved(am[1], am[2], { by: 'Review Desk' }); deskAfter(am[1], am[2], { status: 'done', steps: [], plan, at: new Date().toISOString(), endedAt: new Date().toISOString() }); return send(res, 200, { ok: true }); }
      const job = enqueue({ type: 'deskapprove', target: `${am[1]}/${am[2]}`, notes: JSON.stringify(plan), title: `Approved · ${String(e.name).slice(0, 80)}`, by: 'Review Desk' });
      deskAfter(am[1], am[2], { status: 'queued', jobId: job.id, plan, steps, at: new Date().toISOString(), startedAt: null, endedAt: null, error: null });
      return send(res, 200, { ok: true, jobId: job.id });
    } }
  // Swap the layout on the spot: every design in the studio (approved, submitted, built), scored for this email, and
  // "Rebuild from this one", which builds the next version from the picked layout with this email's own copy and brand.
  { const lm = p.match(/^\/api\/desk\/studio\/layouts\/([^/]+)$/);
    if (lm && m === 'GET') {
      const se = parseStudioDeskId(decodeURIComponent(lm[1]));
      if (!se) return send(res, 400, { error: 'Not a studio email' });
      const L = await tool('layouts');
      const dir = join(BRANDS_DIR, se.slug, 'emails', se.id);
      const task = readJson(join(dir, 'task.json'), {}) || {};
      const st = emailStatus(se.slug, se.id) || {};
      const mt = readJson(join(dir, 'match.json'), null);
      const pick = readJson(join(dir, 'pick.json'), null);
      const cur = pick?.id ? pick : mt?.chosen || null;
      const own = new Set((st.versions || []).map((v) => String(v.nodeId)));
      const tf = (id) => `${String(id).replace(/[^0-9A-Za-z-]/g, '-')}.png`;
      const have = {};
      const thumbOf = (e) => {
        const set = (have[e.brand] ||= new Set(existsSync(join(BRANDS_DIR, e.brand, 'thumbs')) ? readdirSync(join(BRANDS_DIR, e.brand, 'thumbs')) : []));
        if (set.has(tf(e.id))) return `/thumbs/${e.brand}/${tf(e.id)}`;
        const f = e.thumb && String(e.thumb).split('/').pop();
        return f && set.has(f) ? `/thumbs/${e.brand}/${f}` : null;
      };
      const ranked = L.score(L.briefSignals(task), L.layoutIndex().filter((e) => !own.has(String(e.id))), { slug: se.slug, agency: brandOf(se.slug).agency?.name || null, used: L.recentUse ? L.recentUse() : {} });
      return send(res, 200, {
        current: cur ? { id: String(cur.id), fileKey: cur.fileKey || '', name: cur.name, brand: cur.brand || se.slug, by: pick?.id ? 'person' : cur.by || 'matcher' } : null,
        version: st.version || null, brand: se.slug,
        layouts: ranked.map((e, i) => ({ id: e.id, fileKey: e.fileKey, name: e.name, brand: e.brand, brandName: e.brandName, category: e.welcome ? 'Welcome' : e.category, flow: e.flow, status: e.status, source: e.source, family: e.family, date: e.date, thumb: thumbOf(e), score: e.score, why: e.why, rank: i + 1 })),
      });
    }
    const rm = p.match(/^\/api\/desk\/studio\/relayout$/);
    if (rm && m === 'POST') {
      const b = await readBody(req);
      const se = parseStudioDeskId(String(b.id || ''));
      const lay = b.layout || {};
      if (!se || !lay.id || !lay.name) return send(res, 400, { error: 'Pick a layout first.' });
      const st = emailStatus(se.slug, se.id) || {};
      if (['building', 'queued'].includes(st.state)) return send(res, 409, { error: 'It is already building. Wait for this version first.' });
      pickPrecedent(se.slug, se.id, { id: lay.id, name: lay.name, fileKey: lay.fileKey || '', why: 'Swapped on the Review Desk' });
      writeJson(join(BRANDS_DIR, se.slug, 'emails', se.id, 'pick.json'), { id: String(lay.id), name: String(lay.name).slice(0, 200), fileKey: lay.fileKey || '', why: 'Swapped on the Review Desk', brand: lay.brand || se.slug, brandName: lay.brandName || null, at: new Date().toISOString() });
      const next = (st.version || 0) + 1;
      const name = String(b.name || se.id).replace(/\s*\(v\d+\)$/, '').slice(0, 80);
      const job = enqueue({ type: 'build', brand: se.slug, target: se.id, notes: 'force', title: `v${next} · new layout · ${name}`, by: 'Review' });
      const old = deskCollection(STUDIO_BATCH, 'requests').find((r) => r.id === b.id)?.data || {};
      const ask = `Rebuild from “${String(lay.name).slice(0, 120)}”${lay.brandName ? ` (${lay.brandName})` : ''}`;
      deskRequest(STUDIO_BATCH, b.id, { status: 'queued', stage: 'queued', jobId: job.id, source: 'layout', ask, step: 'Waiting for its turn', at: new Date().toISOString(), startedAt: null, endedAt: null, error: null, activity: [], items: [], done: [], skipped: [], summary: '', v: null, history: [...(old.history || []), { jobId: job.id, at: new Date().toISOString(), ask, items: [] }].slice(-20) });
      return send(res, 200, { ok: true, jobId: job.id, version: next });
    } }
  {
    const dm = p.match(/^\/api\/desk\/([^/]+)\/store\/([a-z]+)(?:\/([^/]+))?$/);
    if (dm && m === 'GET' && dm[1] === STUDIO_BATCH) { const sn = snapshot(); syncStudioRuns(loadJobs().jobs, sn.current, emailStatus); }
    if (dm && m === 'GET') return send(res, 200, deskCollection(dm[1], dm[2]));
    if (dm && dm[3] && m === 'PUT') return send(res, 200, deskSave(dm[1], dm[2], dm[3], await readBody(req)));
  }
  if (p === '/api/batches' && m === 'GET') return send(res, 200, batches());
  if (p === '/api/batches' && m === 'POST') return send(res, 200, createBatch(await readBody(req)));
  if ((mm = p.match(/^\/api\/batches\/([a-z0-9]+)$/)) && m === 'GET') return send(res, 200, batchView(mm[1]) || { error: 'No such batch.' });
  if ((mm = p.match(/^\/api\/batches\/([a-z0-9]+)\/(pause|resume|stop|stop-after)$/)) && m === 'POST') return send(res, 200, batchAction(mm[1], mm[2]));
  if ((mm = p.match(/^\/api\/brands\/([a-z0-9-]+)\/layouts\/([A-Za-z0-9_.-]+)$/)) && m === 'GET') return send(res, 200, (await tool('layouts')).match(mm[1], mm[2]));
  if ((mm = p.match(/^\/api\/jobs\/([a-z0-9]+)\/(cancel|retry)$/)) && m === 'POST') return send(res, 200, mm[2] === 'cancel' ? { ok: cancel(mm[1]) } : retry(mm[1]));

  // settings, automation, metrics
  if (p === '/api/settings' && m === 'GET') return send(res, 200, loadSettings());
  if (p === '/api/settings' && m === 'PUT') {
    const s = saveSettings(await readBody(req));
    startScheduler();
    return send(res, 200, s);
  }
  if (p === '/api/scheduler/run' && m === 'POST') return send(res, 200, await tick({ manual: true }));
  if (p === '/api/autostart' && m === 'POST') return send(res, 200, setAutostart(!!(await readBody(req)).enabled));
  if (p === '/api/metrics' && m === 'GET') return send(res, 200, metrics());
  if (p === '/api/open' && m === 'POST') {
    const { what, brand } = await readBody(req);
    const dir = what === 'brand' && brand ? join(BRANDS_DIR, brand) : what === 'logs' ? join(STUDIO_DIR, 'logs') : what === 'guide' ? resolve(ROOT_DIR, '..') : STUDIO_DIR;
    openPath(dir);
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: `No route ${m} ${p}` });
}

// ---- HTTP ---------------------------------------------------------------------------------------------------------------
const LOCAL_HOSTS = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const server = createServer(async (req, res) => {
  try {
    // only this computer: refuse other Host headers (DNS rebinding) and cross-site writes
    if (!LOCAL_HOSTS.test(req.headers.host || '')) return send(res, 403, { error: 'Local only' });
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method !== 'GET' && req.headers['x-studio'] !== '1') return send(res, 403, { error: 'Missing studio header' });
    if (url.pathname.startsWith('/api/')) {
      await api(req, res, url);
      // anything that changed the studio (a brief added, a board synced, a setting, a decision): every open page reloads
      // what it shows. Chat streams its own events and the job queue has its own, so they're left out.
      if (req.method !== 'GET' && res.statusCode < 400 && !/^\/api\/(chats|events)/.test(url.pathname)) bus.emit('studio', { path: url.pathname, at: new Date().toISOString() });
      return;
    }
    if (url.pathname.startsWith('/render/')) {
      // a sharp render of one version of an email (2×, 1200 px wide), made once from Figma and kept
      const m = url.pathname.match(/^\/render\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\/v(\d+)\.(?:png|jpg)$/);
      if (!m) return serveFile(res, null);
      let [, slug, id, v] = m;
      // an email moved to another brand keeps its id: a page still holding the old brand's link finds it where it is now
      if (!existsSync(join(BRANDS_DIR, slug, 'emails', id))) {
        try { slug = readdirSync(BRANDS_DIR).find((b) => existsSync(join(BRANDS_DIR, b, 'emails', id))) || slug; } catch {}
      }
      const dir = join(BRANDS_DIR, slug, 'emails', id, 'renders');
      const file = join(dir, `v${v}@2x.jpg`);
      if (!existsSync(file) && tokenOf('figma')) {
        const st = emailStatus(slug, id) || {};
        const nodeId = (st.versions || []).find((x) => x.v === Number(v))?.nodeId || (Number(v) === st.version ? st.nodeId : null);
        const build = readJson(join(BRANDS_DIR, slug, 'emails', id, 'build.json'), {}) || {};
        const fileKey = build.fileKey || brandOf(slug).figma?.fileKey;
        if (nodeId && fileKey) {
          try {
            const r = await (await tool('lib')).getJson(`https://api.figma.com/v1/images/${fileKey}?ids=${encodeURIComponent(nodeId)}&format=jpg&scale=2`, { 'x-figma-token': tokenOf('figma') }, { timeoutMs: 90000 });
            const u = r.images?.[nodeId];
            if (u) { const img = await fetch(u); if (img.ok) { mkdirSync(dir, { recursive: true }); writeFileSync(file, Buffer.from(await img.arrayBuffer())); } }
          } catch {}
        }
      }
      if (existsSync(file)) return serveFile(res, file);
      // no Figma token or no frame: the card preview instead
      const st = emailStatus(slug, id) || {};
      return serveFile(res, st.thumb ? join(BRANDS_DIR, slug, 'thumbs', String(st.thumb).split('/').pop()) : null);
    }
    if (url.pathname.startsWith('/email-file/')) {
      // an email's downloaded product photos: brands/<brand>/emails/<id>/images/<file>
      const m = url.pathname.match(/^\/email-file\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\/images(?:\/|%2F)([A-Za-z0-9_.-]+)$/i);
      return serveFile(res, m && !m[3].includes('..') && m[3] !== 'index.json' ? join(BRANDS_DIR, m[1], 'emails', m[2], 'images', m[3]) : null);
    }
    if (url.pathname.startsWith('/assets/')) {
      // the files pulled from a task: brands/<brand>/emails/<id>/assets/<file>
      const m = url.pathname.match(/^\/assets\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\/([^/]+)$/);
      const name = m ? decodeURIComponent(m[3]) : '';
      return serveFile(res, m && !name.includes('..') && !name.includes('/') && name !== 'index.json' ? join(BRANDS_DIR, m[1], 'emails', m[2], 'assets', name) : null);
    }
    if (url.pathname.startsWith('/desk/')) {
      // Review Desk: the page from the app, the batch's data and images from studio/review-desk/<batch>/
      const m = url.pathname.match(/^\/desk\/([A-Za-z0-9][A-Za-z0-9_.-]*)\/(.*)$/);
      const dir = m && deskBatchDir(m[1]);
      if (!dir) return serveFile(res, null);
      const rest = m[2] || 'index.html';
      if (rest === 'index.html' || rest === 'shim.js') return serveFile(res, join(GUI_DIR, 'desk', rest));
      if (rest === 'data.json' && m[1] === STUDIO_BATCH) await syncStudioDesk(canvasData(), emailFiles);
      if (rest === 'data.json' || /^img\/[A-Za-z0-9_.-]+\.(jpg|png)$/.test(rest)) return serveFile(res, safeJoin(dir, rest));
      return serveFile(res, null);
    }
    if (url.pathname.startsWith('/uploads/')) {
      // files attached in the chat: data/uploads/<id>/<name>
      const m = url.pathname.match(/^\/uploads\/([a-z0-9]+)\/([^/]+)$/);
      let name = null;
      try { name = m ? decodeURIComponent(m[2]) : null; } catch {}
      const f = m && name ? uploadPath(m[1], name) : null;
      // anything that could run as a page on this origin (html, svg, js) goes out as plain text
      if (f && /\.(svg|html?|xhtml|js|mjs|xml)$/i.test(f) && existsSync(f)) { res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff', 'content-disposition': 'attachment' }); return createReadStream(f).pipe(res); }
      return serveFile(res, f);
    }
    if (url.pathname === '/find/img') {
      // a picture the finder showed, from a host that refuses a browser coming from another site (known picture hosts only)
      try { const pic = await fetchPicture(url.searchParams.get('u')); res.writeHead(200, { 'content-type': pic.type, 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' }); return res.end(pic.buf); }
      catch { res.writeHead(404); return res.end(); }
    }
    if (url.pathname.startsWith('/refs/file/')) {
      // reference pictures and saved Klaviyo HTML: studio/references/files/<name>; HTML is shown sandboxed, scripts off
      const m = url.pathname.match(/^\/refs\/file\/([A-Za-z0-9_.%-]+)$/);
      const f = m ? safeJoin(REF_FILES, m[1]) : null;
      if (f && /\.html$/i.test(f) && existsSync(f)) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "sandbox; default-src 'none'; img-src https: data:; style-src 'unsafe-inline' https:; font-src https: data:", 'cache-control': 'no-cache' }); return res.end(readFileSync(f)); }
      return serveFile(res, f);
    }
    if (url.pathname.startsWith('/inspo/')) {
      // a lead board's pictures: brands/<workspace>/prospects/<lead>.board/<file>; an SVG logo is shown, never run
      const m = url.pathname.match(/^\/inspo\/([a-z0-9-]+)\/([a-z0-9-]+)\/([^/]+)$/);
      let f = null;
      try { f = m ? boardFile(m[1], m[2], decodeURIComponent(m[3])) : null; } catch {}
      if (f && /\.svg$/i.test(f)) { res.writeHead(200, { 'content-type': 'image/svg+xml', 'content-security-policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'", 'x-content-type-options': 'nosniff' }); return res.end(readFileSync(f)); }
      return serveFile(res, f && !/index\.json$/.test(f) ? f : null);
    }
    if (url.pathname.startsWith('/lead-doc/')) {
      // a lead's doc: brands/<workspace>/prospects/<lead>.doc/ (index.html and img/)
      const m = url.pathname.match(/^\/lead-doc\/([a-z0-9-]+)\/([a-z0-9-]+)\/((?:img\/)?[A-Za-z0-9_.-]*)$/);
      if (m && !m[3]) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); try { return res.end(readFileSync(join(docDir(m[1], m[2]), 'index.html'))); } catch { res.writeHead(404); return res.end(); } }
      let f = null;
      try { f = m && m[3] !== 'doc.json' ? safeJoin(docDir(m[1], m[2]), m[3]) : null; } catch {}
      return serveFile(res, f);
    }
    if (url.pathname.startsWith('/thumbs/')) {
      // previews only: brands/<brand>/thumbs/<file>.png
      const m = url.pathname.match(/^\/thumbs\/([a-z0-9-]+)\/([A-Za-z0-9-]+\.png)$/);
      return serveFile(res, m ? join(BRANDS_DIR, m[1], 'thumbs', m[2]) : null);
    }
    const f = safeJoin(GUI_DIR, url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
    return serveFile(res, f);
  } catch (e) {
    send(res, e.status === 401 || e.status === 403 ? 400 : 500, { error: e.message });
  }
});

function listen(port, tries = 15) {
  return new Promise((ok, fail) => {
    server.once('error', (e) => (e.code === 'EADDRINUSE' && tries > 0 ? ok(listen(port + 1, tries - 1)) : fail(e)));
    server.listen(port, '127.0.0.1', () => ok(port));
  });
}

async function alreadyRunning() {
  const info = readJson(join(DATA_DIR, 'server.json'), null);
  if (!info?.port) return null;
  try {
    const r = await fetch(`http://127.0.0.1:${info.port}/api/ping`, { signal: AbortSignal.timeout(1500) });
    const j = await r.json();
    return j.app === 'email-studio' ? info.port : null;
  } catch {
    return null;
  }
}

function openBrowser(u) {
  const cmd = platform() === 'darwin' ? 'open' : platform() === 'win32' ? 'cmd' : 'xdg-open';
  const args = platform() === 'win32' ? ['/c', 'start', '', u] : [u];
  try {
    spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
  } catch {}
}

const setup = ensureStudio();
if (flag('--init')) {
  // the installer's step: create (or update) the studio folder and stop
  console.log(`Studio folder ready: ${STUDIO_DIR}${setup.fresh ? ' (new)' : setup.upgradedFrom ? ` (updated from ${setup.upgradedFrom})` : ' (already there, kept as it is)'}`);
  process.exit(0);
}
const running = await alreadyRunning();
if (running) {
  console.log(`The Email Studio is already running: http://localhost:${running}`);
  if (!BACKGROUND && !flag('--no-open')) openBrowser(`http://localhost:${running}`);
  process.exit(0);
}
const port = await listen(PORT0);
writeJson(join(DATA_DIR, 'server.json'), { port, pid: process.pid, startedAt: new Date().toISOString(), version: VERSION });
// keep the Claude connector (registered once at ~/.email-studio/mcp.mjs) on this version's copy, so updates need no new registration
if (STUDIO_FROM !== 'env') {
  try {
    const dest = join(process.env.EMAIL_STUDIO_HOME || join(homedir(), '.email-studio'), 'mcp.mjs');
    mkdirSync(dirOf(dest), { recursive: true });
    cpSync(join(dirOf(new URL(import.meta.url).pathname), 'mcp.mjs'), dest);
  } catch {}
}
recover();
startScheduler();
initChat({ port, events: bus });
initLead({ createBrand });
const readCard = (ws, lead) => (/^[a-z0-9-]{1,60}$/.test(ws) && /^[a-z0-9-]{1,60}$/.test(lead) ? readJson(join(BRANDS_DIR, ws, 'prospects', `${lead}.json`), null) : null);
const captureFor = (ws, lead) => startCapture(ws, lead, { addToBoard, onImport: () => bus.emit('inspo', { ws, lead }) });
const runFor = (ws, lead) => workflowRuns().find((r) => r.ctx?.ws === ws && r.ctx?.lead === lead) || null;
initWorkflows({
  bus, startLead, readLead, sendChat, cardChat, gatherBoard, pomelliBrief, watchState, stopWatch, boardSummary, openFolder, startPomelli,
  readCard, isBlocked, writeGuidelines, startCapture: captureFor, buildLeadDoc, docState,
  leadEmails: (ws, lead) => leadEmails(ws, readCard(ws, lead) || { name: lead, slug: lead }),
  jobs: () => loadJobs().jobs,
  emailLead: (ws, id) => (/^[A-Za-z0-9_.-]+$/.test(String(id)) ? readJson(join(BRANDS_DIR, ws, 'emails', String(id), 'status.json'), null)?.prospect?.slug || null : null),
});
initHelp({ events: bus });
startSlack({ events: bus, hooks: { addBriefs, addPasted } });
const addr = `http://localhost:${port}`;
console.log(`\n  ✉  Email Studio ${VERSION} is running: ${addr}`);
console.log(`     Your studio folder: ${STUDIO_DIR}${setup.fresh ? ' (new)' : setup.upgradedFrom ? ` (updated from ${setup.upgradedFrom})` : ''}`);
console.log('     Keep this window open while you work. Close it (or press Ctrl+C) to stop the studio.\n');
if (!BACKGROUND && !flag('--no-open')) openBrowser(addr);

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));
