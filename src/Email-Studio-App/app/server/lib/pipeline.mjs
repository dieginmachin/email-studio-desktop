// The job queue: one job at a time, each AI step one headless Claude Code session.
//
//   learn   → librarian: library digest + rules sweep               (Figma MCP)
//   plan    → studio lead: the week plan, precedents, questions    (no Figma)
//   build   → (code) brief + products → maker: build in Figma → (code) gate → fix rounds in the same session → (code) thumbnail
//   remix   → maker: a new version from a person's notes → gate → thumbnail
//   review  → (code) every client comment + the frame's texts → reviewer: copy check vs the literal brief → (code) bounce
//   approve → reviewer: move the email to ✅ Approved                 (Figma MCP)
//   ping    → is Figma reachable from a headless session?              (Figma MCP, Haiku)
//
// Everything the app shows arrives through `bus` events; every step's time, tokens and usage go into data/jobs.json.
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { platform } from 'node:os';
import { BRANDS_DIR, LOGS_DIR, STUDIO_DIR, brandSlugs } from './paths.mjs';
import { loadJobs, loadSettings, readJson, saveJobs, tokenOf, writeJson } from './store.mjs';
import { runClaude, statusFromEvent } from './claude.mjs';
import * as P from './prompts.mjs';
import * as B from './batches.mjs';
import * as DESK from './desk.mjs';
import { findTaskByName, getStatus, isGoneError, postComment, setStatus } from './pmwrite.mjs';

export const bus = new EventEmitter();
bus.setMaxListeners(100);

const tool = async (name) => import(pathToFileURL(join(STUDIO_DIR, 'tools', `${name}.mjs`)).href);
const MCP = () => join(STUDIO_DIR, 'mcp.json');
const now = () => new Date().toISOString();
const PM_NAME = { asana: 'Asana', clickup: 'ClickUp', monday: 'Monday' };
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// ---- live state ---------------------------------------------------------------------------------------------------------
let current = null;
const feed = [];
function say(job, agent, text, tool = false) {
  const item = { at: now(), jobId: job?.id || null, agent, text, tool };
  feed.push(item);
  if (feed.length > 300) feed.shift();
  bus.emit('feed', item);
}
const publicJob = (j) => j && { ...j, controller: undefined };
function changed(job) {
  saveJobs();
  bus.emit('job', publicJob(job));
}
export function snapshot() {
  const jobs = loadJobs().jobs;
  return {
    current: publicJob(current),
    queue: jobs.filter((j) => j.status === 'queued').map(publicJob),
    recent: jobs.filter((j) => !['queued'].includes(j.status)).slice(-40).reverse().map(publicJob),
    feed: feed.slice(-120),
  };
}

export function brandOf(slug) {
  const b = readJson(join(BRANDS_DIR, slug, 'brand.json'), null);
  if (!b) throw new Error(`No brand "${slug}"`);
  return b;
}
const emailDir = (slug, id) => join(BRANDS_DIR, slug, 'emails', id);
export function emailStatus(slug, id) {
  return readJson(join(emailDir(slug, id), 'status.json'), null);
}
function setEmail(slug, id, patch) {
  const file = join(emailDir(slug, id), 'status.json');
  const next = { ...(readJson(file, {}) || {}), ...patch, updatedAt: now() };
  writeJson(file, next);
  bus.emit('email', { brand: slug, id, status: next });
  return next;
}

// ---- queue --------------------------------------------------------------------------------------------------------------
const TITLES = { library: 'Sort into the library', extract: 'Extract the brand', suggest: 'Suggest designs', learn: 'Learn the brand', plan: 'Plan the week', build: 'Build email', remix: 'New version', review: 'Check copy + comments', approve: 'Move to Approved', ping: 'Connection check', ask: 'Request', fit: 'Fit to the studio brief', deskfix: 'Fix from the Review Desk', deskapprove: 'After approve', reftag: 'Read new references', present: 'Presentation', refdossier: 'Dossier in Figma' };

export function enqueue({ type, brand = null, target = null, week = null, notes = null, only = null, by = null, title = null, parent = null, batch = null, model = null }) {
  if (!TITLES[type]) throw new Error(`Unknown job type ${type}`);
  if (brand && !brandSlugs().includes(brand)) throw new Error(`No brand "${brand}"`);
  const jobs = loadJobs().jobs;
  const dup = jobs.find((j) => ['queued', 'running'].includes(j.status) && j.type === type && j.brand === brand && j.target === target && j.week === week && !['remix', 'ask'].includes(type));
  if (dup) return publicJob(dup);
  const job = { id: uid(), type, brand, target, week, notes, only, by, parent, batch, model, title: title || TITLES[type], status: 'queued', createdAt: now(), steps: [], costUsd: 0, attempts: 0 };
  jobs.push(job);
  if (brand && target && ['build', 'remix'].includes(type)) setEmail(brand, target, { state: 'queued', jobId: job.id });
  changed(job);
  setImmediate(pump);
  return publicJob(job);
}

const URGENT = new Set(['approve', 'ping', 'deskapprove']);
let pumping = false;
async function pump() {
  if (pumping || current) return;
  pumping = true;
  try {
    for (;;) {
      // a person's click (approve, connection check) goes before the background copy checks and builds
      // a batch that is paused (by you, or until Claude's usage window resets) or outside its hours waits its turn
      const queued = loadJobs().jobs.filter((j) => j.status === 'queued' && !B.held(j.batch));
      const next = queued.find((j) => URGENT.has(j.type)) || queued[0];
      if (!next) break;
      current = next;
      next.status = 'running';
      next.startedAt = now();
      next.attempts++;
      next.controller = new AbortController();
      changed(next);
      try {
        const r = await RUNNERS[next.type](next);
        next.status = next.controller.signal.aborted ? 'stopped' : 'done';
        next.result = r || null;
      } catch (e) {
        next.status = next.controller.signal.aborted ? 'stopped' : 'failed';
        next.error = e.message;
        say(next, 'studio', `✗ ${e.message}`);
        if (next.brand && next.target && ['build', 'remix'].includes(next.type)) setEmail(next.brand, next.target, { state: next.status === 'stopped' ? 'stopped' : 'failed', error: e.message });
        if (next.brand && next.target && next.type === 'review') setEmail(next.brand, next.target, { copyState: next.status === 'stopped' ? null : 'failed', copyError: e.message });
      }
      next.endedAt = now();
      delete next.controller;
      current = null;
      changed(next);
      notify(next);
      if (next.batch) settleBatch(next.batch);
    }
  } finally {
    pumping = false;
  }
}

export function cancel(id) {
  const jobs = loadJobs().jobs;
  const j = jobs.find((x) => x.id === id);
  if (!j) return false;
  if (j.status === 'queued') {
    j.status = 'stopped';
    j.endedAt = now();
    if (j.brand && j.target && ['build', 'remix'].includes(j.type)) setEmail(j.brand, j.target, { state: emailStatus(j.brand, j.target)?.version ? 'in-review' : 'stopped' });
    if (j.brand && j.target && j.type === 'review') setEmail(j.brand, j.target, { copyState: null });
    if (j.type === 'deskfix') { const [batch, eid] = String(j.target || '').split('/'); DESK.deskRequest(batch, eid, { status: 'stopped', error: 'Stopped before it started.', endedAt: now() }); }
    if (j.type === 'deskapprove') { const [batch, eid] = String(j.target || '').split('/'); DESK.deskAfter(batch, eid, { status: 'stopped', error: 'Stopped before it started.', endedAt: now() }); }
    changed(j);
    return true;
  }
  if (current?.id === id) {
    current.controller?.abort();
    return true;
  }
  return false;
}

export function retry(id) {
  const j = loadJobs().jobs.find((x) => x.id === id);
  if (!j || !['failed', 'stopped'].includes(j.status)) return null;
  return enqueue({ type: j.type, brand: j.brand, target: j.target, week: j.week, notes: j.notes, only: j.only, by: j.by, title: j.title, batch: j.batch, model: j.model });
}

// the app was closed mid-job: say so, and put queued work back in line
export function recover() {
  for (const j of loadJobs().jobs) {
    if (j.status === 'running') {
      j.status = 'stopped';
      j.error = 'The Email Studio was closed while this ran. Press Retry.';
      j.endedAt = now();
      if (j.brand && j.target && j.type === 'review') setEmail(j.brand, j.target, { copyState: null });
      else if (j.brand && j.target) setEmail(j.brand, j.target, { state: 'stopped' });
    }
  }
  saveJobs();
  setImmediate(pump);
}

// ---- one AI step ----------------------------------------------------------------------------------------------------------
async function agentStep(job, agent, label, { prompt, schema, figma = false, resume = null, attempt = 0 }) {
  const s = loadSettings();
  const kind = ['deskfix', 'deskapprove'].includes(job.type) ? 'remix' : job.type; // the desk's fixes run with the remix settings
  const model = job.model && ['build', 'remix'].includes(job.type) ? job.model : s.models[kind];
  const step = { label, agent, status: 'running', startedAt: now(), model, costUsd: 0 };
  job.steps.push(step);
  changed(job);
  say(job, agent, `${label}…`);
  mkdirSync(LOGS_DIR, { recursive: true });
  const r = await runClaude({
    prompt,
    cwd: STUDIO_DIR,
    model,
    effort: s.effort[kind],
    schema,
    budgetUsd: s.budgetUsd[kind],
    timeoutMin: s.timeoutMin[kind],
    figma,
    mcpConfig: MCP(),
    resume,
    signal: job.controller.signal,
    logFile: join(LOGS_DIR, `${job.createdAt.slice(0, 10)}-${job.type}-${job.id}.log`),
    onEvent: (ev) => {
      const st = statusFromEvent(ev);
      if (!st) return;
      step.now = st.text;
      say(job, agent, st.text, st.tool);
      bus.emit('step', { jobId: job.id, label, now: st.text });
    },
  });
  Object.assign(step, { endedAt: now(), costUsd: r.costUsd, tokens: r.tokens, model: r.model, turns: r.turns, ms: r.durationMs, sessionId: r.sessionId, denials: r.denials });
  job.costUsd = (job.costUsd || 0) + (r.costUsd || 0);
  job.sessionId = r.sessionId || job.sessionId;
  // in a batch: pause the whole batch until Claude's window resets, then carry on in the same session
  if (!r.ok && r.limit && job.batch && attempt < 6 && !job.controller.signal.aborted) {
    step.status = 'limit';
    const b = B.pauseForLimit(job.batch, `${r.error || ''} ${r.result || ''}`);
    say(job, agent, `Claude’s usage limit reached: the batch waits until ${new Date(b.pausedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} and picks up where it stopped.`);
    changed(job);
    bus.emit('batch', B.getBatch(job.batch));
    while (!job.controller.signal.aborted && B.held(job.batch) === 'paused') await new Promise((res) => setTimeout(res, 30000));
    if (job.controller.signal.aborted || B.held(job.batch)) throw new Error(`${label}: the batch was stopped while it waited for Claude’s usage window.`);
    bus.emit('batch', B.getBatch(job.batch));
    return agentStep(job, agent, `${label} (continued)`, { prompt: 'You were stopped by a usage limit. Continue exactly where you stopped and finish the task. Answer with the JSON schema.', schema, figma, resume: r.sessionId || resume, attempt: attempt + 1 });
  }
  if (!r.ok && r.limit && attempt < 2 && !job.controller.signal.aborted) {
    step.status = 'limit';
    say(job, agent, 'Hit a usage or rate limit: waiting a minute, then continuing where it stopped.');
    changed(job);
    await new Promise((res) => setTimeout(res, 60000));
    return agentStep(job, agent, `${label} (continued)`, { prompt: 'You were stopped by a limit. Continue exactly where you stopped and finish the task. Answer with the JSON schema.', schema, figma, resume: r.sessionId || resume, attempt: attempt + 1 });
  }
  step.status = r.ok ? 'done' : 'failed';
  if (!r.ok) step.error = r.error;
  changed(job);
  if (!r.ok) throw new Error(`${label}: ${r.error}`);
  if (r.denials.length) say(job, agent, `Blocked by the studio's rules (as intended): ${[...new Set(r.denials)].slice(0, 3).join(' · ')}`);
  return r;
}

// a step done by code, no AI
async function codeStep(job, agent, label, fn) {
  const step = { label, agent, status: 'running', startedAt: now(), code: true };
  job.steps.push(step);
  changed(job);
  try {
    const out = await fn();
    step.status = 'done';
    step.note = typeof out === 'string' ? out : out?.note || null;
    return out;
  } catch (e) {
    step.status = 'failed';
    step.error = e.message;
    throw e;
  } finally {
    step.endedAt = now();
    changed(job);
  }
}

// the app's own actions, set by the server (extract a brand, sync a board) so a request can run them
export const HOOKS = {};

// ---- runners ---------------------------------------------------------------------------------------------------------------
const RUNNERS = {
  // "Fix first" on the Review Desk: the maker edits a copy of the frame in Figma, the app renders it and puts it on the desk
  async deskfix(job) {
    const [batch, id] = String(job.target || '').split('/');
    const { e } = DESK.deskEmail(batch, id);
    const fig = DESK.parseFigma(e.figma);
    try {
      if (!fig?.nodeId) throw new Error('This design has no Figma frame link, so Claude can’t open it.');
      const version = DESK.versionOf(e);
      DESK.deskRequest(batch, id, { status: 'running', stage: 'fixing', jobId: job.id, step: 'Claude is opening the frame in Figma', startedAt: now(), error: null, activity: [] });
      // live progress for the desk: what Claude is doing right now, the last few things it did (written at most once a second)
      const activity = [];
      let lastWrite = 0, pending = null;
      const flush = () => { pending = null; lastWrite = Date.now(); DESK.deskRequest(batch, id, { step: activity[activity.length - 1]?.text, activity: activity.slice(-8) }); };
      const onStep = (s) => {
        if (s.jobId !== job.id || !s.now || activity[activity.length - 1]?.text === s.now) return;
        activity.push({ text: s.now, at: now() });
        if (Date.now() - lastWrite > 1000) flush(); else pending ||= setTimeout(flush, 1000);
      };
      bus.on('step', onStep);
      let r;
      try { r = await agentStep(job, 'maker', `Fixing ${e.name} in Figma`, { prompt: DESK.deskFixPrompt({ e, fig, version, notes: job.notes || '' }), schema: DESK.deskFixSchema, figma: true }); }
      finally { bus.off('step', onStep); clearTimeout(pending); }
      const a = r.structured || {};
      if (!a.nodeId) throw new Error(a.summary || 'Claude returned no new frame.');
      a.figmaUrl ||= `https://www.figma.com/design/${fig.fileKey}/?node-id=${a.nodeId.replace(':', '-')}`;
      DESK.deskRequest(batch, id, { stage: 'rendering', step: 'Rendering the new version from Figma', activity: [...activity.slice(-7), { text: 'Done in Figma, rendering the new version', at: now() }] });
      const tok = tokenOf('figma');
      if (!tok) throw new Error('Claude made the new frame, but there is no Figma token to render it. Add one in Settings → Connections. Frame: ' + a.figmaUrl);
      const png = await DESK.figmaRender(fig.fileKey, a.nodeId, tok);
      const out = DESK.deskApplyFix(batch, id, a, png);
      DESK.deskRequest(batch, id, { status: 'done', stage: 'done', step: `v${out.v} is on the desk`, endedAt: now(), v: out.v, figmaUrl: a.figmaUrl, summary: a.summary || '', done: a.done || [], skipped: a.skipped || [] });
      say(job, 'maker', `✓ v${out.v} of ${e.name} is on the Review Desk`);
      return a;
    } catch (err) {
      DESK.deskRequest(batch, id, { status: job.controller?.signal.aborted ? 'stopped' : 'failed', error: err.message, endedAt: now() });
      throw err;
    }
  },
  // "After approve" on the Review Desk: place the approved frame in Figma (maker), then post to the task and set its status (code)
  async deskapprove(job) {
    const [batch, id] = String(job.target || '').split('/');
    let plan = {}; try { plan = JSON.parse(job.notes || '{}'); } catch {}
    const step = (key, patch) => DESK.deskAfterStep(batch, id, key, { ...patch, at: now() });
    DESK.deskAfter(batch, id, { status: 'running', startedAt: now(), error: null });
    let { e } = DESK.deskEmail(batch, id);
    let figmaUrl = e.figma;
    let failed = 0;
    if (plan.figma) {
      step('figma', { status: 'running', note: 'Claude is placing it in Figma' });
      try {
        const fig = DESK.parseFigma(e.figma);
        if (!fig?.nodeId) throw new Error('This design has no Figma frame link.');
        const prev = (e.compare || []).filter((c) => /^v\d+/i.test(c.label || '') && c.figma).map((c) => ({ label: c.label, figma: c.figma }));
        const r = await agentStep(job, 'maker', `Placing ${e.name} in Figma`, { prompt: DESK.deskPlacePrompt({ e, fig, prev }), schema: DESK.deskPlaceSchema, figma: true });
        const a = r.structured || {};
        if (!a.nodeId) throw new Error(a.summary || 'Claude returned no frame.');
        figmaUrl = a.figmaUrl || `https://www.figma.com/design/${fig.fileKey}/?node-id=${a.nodeId.replace(':', '-')}`;
        step('figma', { status: 'done', note: a.summary || 'Placed', link: figmaUrl, moved: a.moved || [] });
      } catch (err) {
        failed++;
        step('figma', { status: 'failed', note: err.message });
        if (job.controller?.signal.aborted) throw err;
      }
    }
    DESK.deskMarkApproved(batch, id, { by: job.by, figmaUrl });
    if (plan.task) {
      const t = DESK.taskFromUrl(e.task);
      step('task', { status: 'running', note: 'Posting to the task' });
      try {
        if (!t) throw new Error('No task link on this design.');
        const text = DESK.deskApproveMessage(e, { note: plan.note, reviewer: loadSettings().reviewer || '', figmaUrl });
        await postComment(t.tool, t.id, text);
        let statusNote = '';
        if (plan.status) {
          try {
            const r = await setStatus(t.tool, t.id, plan.status);
            statusNote = r?.skipped ? ` · status not set: ${r.skipped}` : '';
          } catch (err) { statusNote = /ITEM_114|status does not exist/i.test(err.message) ? ` · this list has no “${plan.status}” status` : ` · status not set: ${err.message}`; }
        }
        const verified = await getStatus(t.tool, t.id).catch(() => null);
        step('task', { status: statusNote ? 'warn' : 'done', note: `Comment posted${verified ? ` · task is in “${verified}”` : ''}${statusNote}`, link: t.url, text });
      } catch (err) {
        failed++;
        step('task', { status: 'failed', note: err.message });
      }
    }
    DESK.deskAfter(batch, id, { status: failed ? 'partial' : 'done', endedAt: now(), figmaUrl });
    say(job, 'reviewer', `✓ ${e.name} approved${failed ? ` · ${failed} step${failed > 1 ? 's' : ''} didn’t finish` : ''}`);
    return { ok: !failed };
  },
  // a request in the person's words: the assistant does it, then the app runs the actions it named
  async ask(job) {
    const parent = job.parent ? loadJobs().jobs.find((j) => j.id === job.parent) : null;
    const resume = parent?.sessionId || null;
    const brands = brandSlugs().map((slug) => { const b = brandOf(slug); return { slug, name: b.name, agency: b.agency?.name || null, board: b.pm?.tool ? `${PM_NAME[b.pm.tool] || b.pm.tool}${b.pm.clickup?.listName || b.pm.asana?.projectName || b.pm.monday?.boardName ? `: ${b.pm.clickup?.listName || b.pm.asana?.projectName || b.pm.monday?.boardName}` : ''}` : null, figma: !!b.figma?.fileKey }; });
    const prompt = P.askPrompt({ text: job.notes, brand: job.brand ? brandOf(job.brand) : null, brands, today: now().slice(0, 10), resumed: !!resume });
    const r = await agentStep(job, 'studio', 'Working on your request', { prompt, schema: P.askSchema, figma: true, resume });
    const a = r.structured || { reply: r.result || '', actions: [], needs: [] };
    const done = [];
    for (const x of a.actions || []) {
      try {
        if (x.do === 'sync') {
          for (const slug of x.brand ? [x.brand] : brandSlugs().filter((s) => brandOf(s).pm?.tool)) {
            const out = await codeStep(job, 'studio', `Reading ${brandOf(slug).name}’s board`, async () => { const y = await HOOKS.syncBrand(slug); return `${y.count} briefs${y.handIns.length ? ` · ${y.handIns.length} designer hand-in${y.handIns.length > 1 ? 's' : ''}` : ''}`; });
            done.push(`Synced ${brandOf(slug).name}: ${out}`);
          }
        } else if (['learn', 'library'].includes(x.do) && x.brand) {
          enqueue({ type: x.do, brand: x.brand });
          done.push(`${x.do === 'learn' ? 'Learning' : 'Sorting the library of'} ${brandOf(x.brand).name} (queued)`);
        } else if (x.do === 'plan' && x.brand) {
          enqueue({ type: 'plan', brand: x.brand, week: x.week || null, title: `Plan · ${brandOf(x.brand).name}${x.week ? ` · ${x.week}` : ''}` });
          done.push(`Planning ${brandOf(x.brand).name}${x.week ? ` for the week of ${x.week}` : ''} (queued)`);
        } else if (x.do === 'new-brand') {
          const y = await codeStep(job, 'studio', `Setting up ${x.name || 'the brand'}`, () => HOOKS.extractBrand({ name: x.name, website: x.website, figma: x.figma, boards: x.boards, agency: x.agency ? { name: x.agency } : null }));
          done.push(`Set up ${y.name}: extracting it from Figma and the website (queued)`);
        }
      } catch (e) {
        done.push(`✗ ${x.do}${x.brand ? ` ${x.brand}` : x.name ? ` ${x.name}` : ''}: ${e.message}`);
      }
    }
    say(job, 'studio', `✓ ${String(a.reply || '').slice(0, 140)}`);
    return { reply: a.reply || '', done, needs: a.needs || [] };
  },

  // ---- References ----
  // Claude reads the new pictures (screenshots, saves from a library) and says what each one is: kind and patterns
  async reftag(job) {
    const R = await import('./refs.mjs');
    const items = R.untagged(24);
    if (!items.length) return { tagged: 0 };
    const r = await agentStep(job, 'librarian', `Reading ${items.length} new reference${items.length === 1 ? '' : 's'}`, { prompt: P.refTagPrompt({ items, kinds: R.KIND_NAMES, patterns: R.PATTERNS }), schema: P.refTagSchema });
    const n = R.applyTags(r.structured?.items || []);
    say(job, 'librarian', `✓ ${n} reference${n === 1 ? '' : 's'} read`);
    if (R.untagged(1).length && n) enqueue({ type: 'reftag', title: 'Read new references' });
    return { tagged: n };
  },
  // a presentation of chosen designs: the words for every slide, and the Figma version when asked for
  async present(job) {
    const R = await import('./refs.mjs');
    const p = R.presentation(job.target);
    const wantFigma = String(job.notes || '').includes('figma');
    const fileKey = (p.brand && brandOf(p.brand).figma?.fileKey) || p.slides.map((s) => String(s.link || '').match(/figma\.com\/(?:design|file)\/([A-Za-z0-9]+)/)?.[1]).find(Boolean) || null;
    if (wantFigma && !fileKey) throw new Error('There is no Figma file to build it in: pick a brand with a Figma file, or designs that live in Figma. The deck in the app is ready.');
    const r = await agentStep(job, 'reviewer', wantFigma ? `Building “${p.title}” in Figma` : `Writing “${p.title}”`, { prompt: P.presentPrompt({ p, figma: wantFigma, fileKey }), schema: P.presentSchema, figma: wantFigma });
    const a = r.structured || {};
    R.patchPresentation(p.id, { slides: a.slides || [], summary: a.summary || '', ...(wantFigma ? { figma: a.figmaUrl || null } : {}) });
    if (wantFigma && !a.figmaUrl) throw new Error(a.summary || 'Claude wrote the slides but returned no Figma link.');
    say(job, 'reviewer', `✓ ${p.title}${wantFigma ? ' is in Figma' : ' is ready in the app'}`);
    return { id: p.id, figmaUrl: a.figmaUrl || null };
  },
  // a reference's dossier, drawn next to its frame in Figma (the same facts the app shows)
  async refdossier(job) {
    const R = await import('./refs.mjs');
    const dz = await R.refDossier(job.target);
    const r = await agentStep(job, 'reviewer', `Drawing the dossier of ${dz.item.title}`, { prompt: P.refDossierPrompt({ dz }), schema: P.refDossierSchema, figma: true });
    const a = r.structured || {};
    if (!a.figmaUrl) throw new Error(a.summary || 'Claude returned no dossier frame.');
    say(job, 'reviewer', `✓ Dossier of ${dz.item.title} is in Figma`);
    return a;
  },

  async ping(job) {
    const r = await agentStep(job, 'studio', 'Asking Figma who you are', { prompt: P.pingPrompt(), schema: P.pingSchema, figma: true });
    const a = r.structured || {};
    if (!a.ok) throw new Error(`Figma isn't reachable from the studio: ${a.note || r.result}`);
    say(job, 'studio', `✓ Figma answers as ${a.figmaUser}`);
    return a;
  },

  // a whole brand from its Figma files and its website: code reads both, the librarian writes the rule book and library
  // the library, by code: sort every template; promote what the client approved and split it into parts
  async library(job) {
    const L = await tool('library');
    await codeStep(job, 'librarian', 'Sorting the templates', async () => `${L.refreshLibrary(job.brand).templates.length} templates`);
    const promote = String(job.notes || '').startsWith('promote:') ? job.notes.slice(8).split(',').filter(Boolean) : [];
    for (const id of promote) {
      await codeStep(job, 'librarian', 'Client approved: saving its parts', async () => {
        const t = await L.promote(job.brand, id);
        if (t?.email) setEmail(job.brand, t.email, { clientApproved: true, library: `In library · ${t.parts || 0} parts` });
        return t ? `${t.name} · ${t.parts || 0} parts` : 'not in the library';
      });
    }
    if (!promote.length) await codeStep(job, 'librarian', 'Splitting approved emails into parts', async () => { const r = await L.splitRecent(job.brand, Number(job.only) || 12); return `${r.emails} emails · ${r.parts} parts`; });
    return { ok: true };
  },

  async extract(job) {
    const brand = brandOf(job.brand);
    const dir = join(BRANDS_DIR, job.brand);
    const links = brand.figma?.extractFrom || [brand.figma?.fileUrl].filter(Boolean);
    if (!links.length) throw new Error('Give at least one Figma file with the brand’s approved emails.');
    await codeStep(job, 'librarian', 'Reading the website', async () => {
      if (!brand.website) return 'no website given';
      const { siteFacts } = await tool('site');
      const s = await siteFacts(brand.website);
      writeJson(join(dir, 'site.json'), s);
      return s.error ? s.error : `${s.name}${s.platform ? ` · ${s.platform}` : ''} · fonts: ${(s.fonts || []).slice(0, 3).map((f) => f.value).join(', ') || '—'}`;
    });
    if (tokenOf('figma')) {
      await codeStep(job, 'librarian', 'Finding the approved emails in Figma', async () => {
        const { scan } = await tool('scan');
        const sc = await scan(links);
        writeJson(join(dir, 'scan.json'), sc);
        if (!sc.main) throw new Error(sc.note || 'No approved emails found in the Figma links.');
        const b = brandOf(job.brand);
        if (sc.main) {
          b.figma = { ...b.figma, fileKey: sc.main.fileKey, fileName: sc.main.fileName, brandPageId: sc.main.pageId, sources: sc.sources.map((x) => ({ fileKey: x.fileKey, fileName: x.fileName, pages: [{ id: x.pageId, name: x.pageName }] })) };
          if (!b.figma.fileUrl) b.figma.fileUrl = `https://www.figma.com/design/${sc.main.fileKey}/?node-id=${sc.main.pageId.replace(':', '-')}`;
        }
        if (sc.code && !b.code) b.code = sc.code;
        b.frame = { ...(b.frame || {}), width: sc.width || 600 };
        writeJson(join(dir, 'brand.json'), b);
        const skipped = sc.files.flatMap((f) => (f.pages || []).filter((p) => p.emails && !['main', 'more'].includes(p.used))).length;
        return `${sc.emails} emails on ${1 + sc.sources.length} page${sc.sources.length ? 's' : ''}${sc.code ? ` · code ${sc.code}` : ''}${skipped ? ` · ${skipped} other pages skipped` : ''}`;
      });
    } else writeJson(join(dir, 'scan.json'), { files: [], note: 'No Figma token: the librarian finds the emails with the Figma MCP.' });
    // example briefs: how this brand's briefs look (where the copy doc sits, what the fields mean)
    if ((brandOf(job.brand).pm?.examples || []).length) {
      await codeStep(job, 'librarian', 'Reading the example briefs', async () => {
        const { getTask } = await tool('pm-client');
        const { withDocs } = await tool('docs');
        const out = [];
        for (const ex of brandOf(job.brand).pm.examples.slice(0, 5)) {
          try {
            const t = await withDocs(await getTask({ ...brandOf(job.brand), slug: job.brand, pm: { tool: ex.tool } }, ex.id), job.brand);
            out.push({ url: ex.url, name: t.name, status: t.status || t.section, fields: t.fields, notes: t.notes, attachments: (t.attachments || []).map((a) => a.name), docs: t.docs });
          } catch (e) {
            out.push({ url: ex.url, error: e.message });
          }
        }
        writeJson(join(dir, 'examples.json'), out);
        return `${out.filter((x) => !x.error).length} of ${out.length} read`;
      });
    }
    const b = brandOf(job.brand);
    const board = !!(b.pm?.tool && tokenOf(b.pm.tool) && (b.pm.asana?.projectGid || b.pm.clickup?.listId || b.pm.monday?.boardId));
    const r = await agentStep(job, 'librarian', `Extracting ${b.name}: rule book + library`, { prompt: P.extractPrompt({ brand: b, figmaToken: !!tokenOf('figma'), board }), schema: P.extractSchema, figma: true });
    const a = r.structured || {};
    writeJson(join(dir, 'learned.json'), { at: now(), extracted: true, ...a });
    say(job, 'librarian', `✓ ${b.name} extracted: ${a.emails ?? '?'} approved emails in the library · ${a.hardRules ?? '?'} hard and ${a.softRules ?? '?'} soft rules`);
    return a;
  },

  async learn(job) {
    const brand = brandOf(job.brand);
    if (!brand.figma?.fileKey) throw new Error(`${brand.name} has no Figma file yet (Brands → ${brand.name}).`);
    const r = await agentStep(job, 'librarian', `Learning ${brand.name}: library + rules`, { prompt: P.learnPrompt({ brand, figmaToken: !!tokenOf('figma') }), schema: P.learnSchema, figma: true });
    const a = r.structured || {};
    writeJson(join(BRANDS_DIR, job.brand, 'learned.json'), { at: now(), ...a });
    say(job, 'librarian', `✓ ${a.emails ?? '?'} approved emails digested · ${a.hardRules ?? '?'} hard and ${a.softRules ?? '?'} soft rules`);
    return a;
  },

  async plan(job) {
    const brand = brandOf(job.brand);
    const { mondayOf } = await tool('lib');
    const monday = job.week || mondayOf();
    await codeStep(job, 'sorter', 'Syncing the board', async () => {
      const { syncBoard } = await tool('board');
      const r = await syncBoard(job.brand);
      return `${r.count} open briefs`;
    });
    const r = await agentStep(job, 'lead', `Planning the week of ${monday}`, { prompt: P.planPrompt({ brand, monday, only: job.only }), schema: P.planSchema });
    const a = r.structured || {};
    for (const e of a.emails || []) {
      const st = emailStatus(job.brand, e.id);
      if (!st || ['planned', 'waiting', 'missing'].includes(st.state)) setEmail(job.brand, e.id, { state: ['ready', 'edits'].includes(e.state) ? 'planned' : e.state === 'designed' ? 'designed' : e.state === 'missing' ? 'missing' : 'waiting', title: e.title, send: e.send, precedent: e.precedent, week: monday });
    }
    say(job, 'lead', `✓ ${(a.emails || []).length} briefs planned · ${(a.questions || []).length} questions for the client`);
    // autopilot: build what's ready straight away
    if (loadSettings().mode === 'autopilot') {
      for (const e of (a.emails || []).filter((x) => ['ready', 'edits'].includes(x.state))) {
        const st = emailStatus(job.brand, e.id);
        if (!st?.version) enqueue({ type: 'build', brand: job.brand, target: e.id, week: monday, title: `Build · ${e.title}` });
      }
    }
    return a;
  },

  async build(job) {
    const brand = brandOf(job.brand);
    const id = job.target;
    const dir = emailDir(job.brand, id);
    mkdirSync(dir, { recursive: true });
    // building again an email that already has a version: the new one is the next version, the old one is superseded
    const nextVersion = (emailStatus(job.brand, id)?.version || 0) + 1;
    setEmail(job.brand, id, { state: 'building', jobId: job.id, error: null });
    const lib = await tool('lib');
    const monday = job.week || lib.mondayOf();
    // the brief and the products are read by code: cheaper, and the agent starts with facts
    const task = await codeStep(job, 'sorter', 'Reading the brief', async () => {
      const { getTask } = await tool('pm-client');
      const { readiness } = await tool('brief');
      const { withDocs } = await tool('docs');
      // a brief that lives in a linked ClickUp doc or Google Doc: the doc's text is part of the brief
      const t = await withDocs(await getTask(brand, id), job.brand);
      const r = readiness(t, (await tool('pm-client')).pmFor(brand, t), { attachments: t.attachments, website: brand.website });
      const docFlags = (t.docs || []).filter((d) => d.error).map((d) => `linked doc not opened: ${d.error}`);
      writeJson(join(dir, 'task.json'), { ...t, readiness: r.state, flags: [...docFlags, ...r.flags], parsed: r.brief });
      // the send date the brief states wins over the task's due date (often the design deadline)
      setEmail(job.brand, id, { title: t.name, send: r.brief.sendDate || t.due, due: t.due, week: monday });
      const opened = (t.docs || []).filter((d) => !d.error).length;
      return { note: `${r.state}${opened ? ` · read ${opened} linked doc${opened > 1 ? 's' : ''}` : ''}${[...docFlags, ...r.flags].length ? ` · ${[...docFlags, ...r.flags].join('; ')}` : ''}`, t, r };
    });
    // the board is read live, not from the last sync: when a designer has already taken the task (in progress, in review,
    // designed), the studio never builds a second design next to theirs. "force" in the job notes overrides it.
    if (['designed', 'waiting'].includes(task.r.state) && task.t.status && !/\bforce\b/.test(job.notes || '')) {
      const who = (task.t.assignees || []).join(', ');
      const msg = `Not built: on the board this task is “${task.t.status}”${who ? ` (assigned to ${who})` : ''}, so a designer already has it. Their hand-in shows up here when the task reaches review.`;
      setEmail(job.brand, id, { state: emailStatus(job.brand, id)?.version ? 'in-review' : 'waiting', error: null, summary: msg });
      say(job, 'sorter', msg);
      return { skipped: true, summary: msg };
    }
    // every file the client gave, pulled from the task (and its linked tasks / other boards) before anything else
    await codeStep(job, 'sorter', 'Pulling every asset from the task', async () => {
      const { collectAssets } = await tool('assets');
      const a = await collectAssets(job.brand, id, { task: task.t });
      setEmail(job.brand, id, { assets: { saved: a.saved, failed: a.failed, images: a.images, ai: a.ai.length } });
      const bad = a.assets.filter((x) => !x.file).map((x) => x.name);
      return `${a.saved} file${a.saved === 1 ? '' : 's'} from the task${a.images ? ` (${a.images} image${a.images === 1 ? '' : 's'})` : ''}${a.ai.length ? ` · ${a.ai.length} AI-generated: needs client OK` : ''}${bad.length ? ` · NOT downloaded: ${bad.slice(0, 3).join(', ')}` : ''}`;
    });
    const products = await codeStep(job, 'sorter', 'Checking products on the website', async () => {
      const { product } = await tool('products');
      const links = task.r.brief.productLinks;
      const out = [];
      for (const l of links) out.push(await product(l).catch((e) => ({ link: l, error: e.message })));
      writeJson(join(dir, 'products.json'), out);
      const bad = out.filter((p) => p.error);
      return { note: `${out.length - bad.length}/${out.length} products read${bad.length ? ` · ${bad.length} failed` : ''}`, out };
    });
    // the photos, downloaded by code: build sessions can't reach the web, so the maker uploads these files to Figma
    await codeStep(job, 'sorter', 'Downloading the product photos', async () => {
      const imgDir = join(dir, 'images');
      mkdirSync(imgDir, { recursive: true });
      let saved = 0;
      let failed = 0;
      const index = [];
      for (const [n, p] of products.out.entries()) {
        if (p.error) continue;
        // this variant's photos first, then a few more of the product (on-model shots in the same colour live there)
        const imgs = [...(p.images || []).filter((i) => i.forThisVariant), ...(p.images || []).filter((i) => !i.forThisVariant)].slice(0, 6);
        for (const [k, im] of imgs.entries()) {
          const ext = (String(im.src).split('?')[0].match(/\.(jpe?g|png|webp|gif)$/i)?.[1] || 'jpg').toLowerCase();
          const file = `p${n + 1}-${k + 1}${im.forThisVariant ? '-variant' : ''}.${ext}`;
          try {
            const res = await fetch(im.src, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; EmailStudio/1.1; product photos)' }, signal: AbortSignal.timeout(20000) });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const buf = Buffer.from(await res.arrayBuffer());
            if (buf.length > 9.5e6) throw new Error('over the 10 MB upload limit');
            writeFileSync(join(imgDir, file), buf);
            index.push({ file: `images/${file}`, product: p.title || p.name || p.link, variant: p.variant?.colour || p.variant?.title || null, forThisVariant: !!im.forThisVariant, alt: im.alt || '', src: im.src });
            saved++;
          } catch (e) {
            index.push({ file: null, product: p.title || p.name || p.link, src: im.src, error: e.message });
            failed++;
          }
        }
      }
      writeJson(join(imgDir, 'index.json'), index);
      return `${saved} photo${saved === 1 ? '' : 's'} saved${failed ? ` · ${failed} couldn't be downloaded` : ''}`;
    }).catch(() => {});
    const figmaToken = !!tokenOf('figma');
    // a client that sends emails for many brands (an agency's prospects): each brief's own brand, read from its website
    let prospect = null;
    if (brand.prospects) {
      prospect = await codeStep(job, 'sorter', 'Making the prospect’s brand card', async () => {
        const { makeCard } = await tool('prospect');
        const c = await makeCard(job.brand, id, { task: task.t });
        setEmail(job.brand, id, { prospect: c?.name ? { name: c.name, slug: c.slug, website: c.website, colour: c.themeColor || c.colours?.[0]?.value || null, error: c.error || null } : null });
        return { note: c?.error ? `${c.name || 'prospect'}: ${c.error}` : `${c.name} · ${(c.colours || []).length} colours · ${c.fonts?.[0]?.value || 'no web font'}${c.logo ? ' · logo found' : ''}`, card: c };
      }).then((x) => x.card).catch(() => null);
    }
    // the matcher, every time: the build always starts from a design the studio made or a client approved
    const m = await codeStep(job, 'lead', 'Matching a layout from your designs', async () => {
      const L = await tool('layouts');
      const libFile = join(BRANDS_DIR, job.brand, 'library.json');
      if (!existsSync(libFile) && figmaToken) await L.indexFigma(job.brand).catch(() => null);
      const res = L.match(job.brand, id, { task: task.t });
      // an empty studio (nothing learned yet): the maker picks from the brand's Figma page, and the card says so
      setEmail(job.brand, id, { match: res.chosen ? { chosen: res.chosen, candidates: res.candidates.map((c) => ({ id: c.id, fileKey: c.fileKey, name: c.name, brandName: c.brandName, score: c.score, why: c.why })), pool: res.pool, brands: res.brands } : { chosen: null, empty: true } });
      if (!res.chosen) return { note: 'no designs in the studio yet: learn a brand so every build starts from one (the maker picks from the Figma page this time)', res };
      return { note: `${res.chosen.name}${res.chosen.brand !== job.brand ? ` (${res.chosen.brandName})` : ''} · ${res.chosen.by === 'person' ? 'your pick' : `best of ${res.pool} layouts across ${res.brands} brand${res.brands > 1 ? 's' : ''}`}`, res };
    });
    const picked = m.res.chosen ? { ...m.res.chosen, alternatives: m.res.candidates.filter((c) => c.id !== m.res.chosen.id) } : null;
    let r = await agentStep(job, 'maker', nextVersion > 1 ? `Building v${nextVersion} in Figma` : 'Building in Figma', { prompt: P.buildPrompt({ brand: brandOf(job.brand), emailId: id, monday, figmaToken, products: products.out.length, picked, version: nextVersion, prospect, draftCopy: /\bdraft-copy\b/.test(job.notes || '') }), schema: P.buildSchema, figma: true });
    let a = r.structured || {};
    if (a.verdict === 'BLOCKED' || !a.nodeId) {
      setEmail(job.brand, id, { state: 'blocked', verdict: 'BLOCKED', summary: a.summary, blockers: a.blockers || [] });
      say(job, 'maker', `Blocked: ${a.summary || 'see REPORT.md'}`);
      return a;
    }
    a = await gate(job, brand, id, r, a);
    await finishEmail(job, brand, id, a, nextVersion);
    return a;
  },

  async remix(job) {
    const brand = brandOf(job.brand);
    const id = job.target;
    const st = emailStatus(job.brand, id) || {};
    const version = st.version || 1;
    setEmail(job.brand, id, { state: 'building', jobId: job.id, error: null });
    const r = await agentStep(job, 'maker', `Making v${version + 1} from your notes`, { prompt: P.remixPrompt({ brand, emailId: id, notes: job.notes || '', version }), schema: P.buildSchema, figma: true });
    let a = r.structured || {};
    if (!a.nodeId) throw new Error(a.summary || 'The remix returned no frame.');
    a = await gate(job, brand, id, r, a);
    await finishEmail(job, brand, id, a, version + 1);
    return a;
  },

  async suggest(job) {
    const brand = brandOf(job.brand);
    const id = job.target;
    const dir = emailDir(job.brand, id);
    mkdirSync(dir, { recursive: true });
    setEmail(job.brand, id, { suggestState: 'thinking' });
    await codeStep(job, 'sorter', 'Reading the brief and its linked docs', async () => {
      try { return await suggestBrief(); } catch (e) { setEmail(job.brand, id, { suggestState: 'failed' }); throw e; }
    });
    async function suggestBrief() {
      const { getTask } = await tool('pm-client');
      const { readiness } = await tool('brief');
      const { withDocs } = await tool('docs');
      const t = await withDocs(await getTask(brand, id), job.brand, { maxAgeMin: 30 });
      const r = readiness(t, (await tool('pm-client')).pmFor(brand, t), { attachments: t.attachments, website: brand.website });
      writeJson(join(dir, 'task.json'), { ...t, readiness: r.state, flags: r.flags, parsed: r.brief });
      setEmail(job.brand, id, { title: t.name, send: r.brief.sendDate || t.due, due: t.due });
      return `${r.state}${r.brief.template ? ` · template named: ${r.brief.template}` : ''}`;
    }
    let r;
    try { r = await agentStep(job, 'lead', 'Choosing three approved emails', { prompt: P.suggestPrompt({ brand, emailId: id, ask: job.notes }), schema: P.suggestSchema }); }
    catch (e) { setEmail(job.brand, id, { suggestState: 'failed' }); throw e; }
    const a = r.structured || {};
    writeJson(join(dir, 'suggestions.json'), { at: now(), ...a });
    setEmail(job.brand, id, { suggestState: 'done' });
    say(job, 'lead', `✓ ${(a.suggestions || []).length} designs suggested`);
    return a;
  },

  // any brief, or a whole plan of emails, re-laid into the studio brief (copy word for word). One email → a fitted brief
  // on top of the original; several → one brief per email on the board (the plan itself is kept, marked as split).
  async fit(job) {
    const brand = brandOf(job.brand);
    const id = job.target;
    const { brandDir } = await tool('lib');
    const fdir = join(brandDir(job.brand), 'fitted');
    mkdirSync(fdir, { recursive: true });
    const safeId = String(id).replace(/[^A-Za-z0-9_.-]/g, '_');
    const srcFile = join(fdir, `${safeId}.source.md`);
    const raw = await codeStep(job, 'sorter', 'Reading the brief as written', async () => {
      const { getTask } = await tool('pm-client');
      const { withDocs } = await tool('docs');
      const { emailsIn } = await tool('intake');
      const t = await withDocs(await getTask(brand, id), job.brand, { fitted: false });
      const bad = (t.docs || []).filter((d) => d.error);
      if (!String(t.notes || '').trim() || (bad.length && String(t.notes).replace(/https?:\/\/\S+/g, '').trim().length < 40)) throw new Error(bad.length ? `The linked doc couldn’t be opened: ${bad[0].error}` : 'This brief is empty: there is nothing to fit yet.');
      writeFileSync(srcFile, `# ${t.name || id}\n\n${t.notes}\n`);
      return { t, count: emailsIn(t.notes), note: `${String(t.notes).length} characters${t.docs?.length ? ` · ${t.docs.length} linked doc${t.docs.length > 1 ? 's' : ''}` : ''}` };
    });
    const r = await agentStep(job, 'sorter', raw.count > 1 ? `Fitting ${raw.count} emails to the studio brief` : 'Fitting it to the studio brief', {
      prompt: P.fitPrompt({ brand, source: `brands/${job.brand}/fitted/${safeId}.source.md`, count: raw.count, ask: job.notes }),
      schema: P.fitSchema,
    });
    const a = r.structured || {};
    const briefs = (a.briefs || []).filter((b) => String(b.markdown || '').trim());
    if (!briefs.length) throw new Error(a.summary || 'Nothing could be fitted from this brief.');
    // products the brief names without a link: look them up on the brand's own store (code, no AI), add the URLs
    if (brand.website && briefs.some((b) => !/https?:\/\/\S+\/products\//.test(b.markdown))) await codeStep(job, 'sorter', 'Finding the product links on the website', async () => {
      const { parseBrief } = await tool('brief');
      const { findProduct } = await tool('products');
      let found = 0;
      let named = 0;
      for (const b of briefs) {
        const pb = parseBrief({ notes: b.markdown }, { website: brand.website });
        if (pb.productLinks.length || !pb.productNames.length) continue;
        named += pb.productNames.length;
        const urls = [];
        for (const n of pb.productNames) {
          const u = await findProduct(brand.website, n).catch(() => null);
          if (u) urls.push(`${n}: ${u}`);
        }
        if (!urls.length) continue;
        found += urls.length;
        b.markdown = b.markdown.replace(/(^\s*#{1,4}\s*(?:products?|producten|productos?|produkte?|produits?)\b[^\n]*\n)/im, `$1${urls.join('\n')}\n`);
        b.missing = (b.missing || []).filter((x) => !(urls.length === pb.productNames.length && /product.*link|link.*product/i.test(x)));
      }
      return { note: named ? `${found} of ${named} found` : 'none named' };
    });
    const out = await codeStep(job, 'sorter', 'Putting it on the board', async () => {
      const { saveFitted } = await tool('fitted');
      const { addSplit, renameFromFit } = await tool('intake');
      let ids = [id];
      if (briefs.length === 1) {
        saveFitted(job.brand, id, briefs[0].markdown, raw.t.notes, { missing: briefs[0].missing, questions: a.questions, vault: briefs[0].vault || null });
        renameFromFit(job.brand, id, briefs[0].name);
      }
      else ids = addSplit(job.brand, id, briefs);
      if (HOOKS.syncBrand) await HOOKS.syncBrand(job.brand).catch(() => {});
      return { ids, note: briefs.length === 1 ? 'fitted' : `${briefs.length} briefs added` };
    });
    writeJson(join(fdir, `${safeId}.result.json`), { at: now(), ...a });
    say(job, 'sorter', `✓ ${a.summary || `${briefs.length} brief${briefs.length > 1 ? 's' : ''} fitted`}`);
    return { summary: a.summary, briefs: briefs.map((b, i) => ({ id: out.ids[i] || null, name: b.name, vault: b.vault || null, missing: b.missing })), questions: a.questions || [] };
  },

  async review(job) {
    const brand = brandOf(job.brand);
    const id = job.target;
    const dir = emailDir(job.brand, id);
    const st = emailStatus(job.brand, id) || {};
    const build = readJson(join(dir, 'build.json'), null);
    if (!build?.nodeId && !st.nodeId) throw new Error('This email has no frame in Figma yet: build it first.');
    const rdir = join(dir, 'review');
    mkdirSync(rdir, { recursive: true });
    setEmail(job.brand, id, { copyState: 'checking' });
    // code first: every comment, and every text on the frame (free, and the agent starts with facts)
    const comments = await codeStep(job, 'reviewer', 'Reading every client comment', async () => {
      const { collect } = await tool('comments');
      const c = await collect(job.brand, id);
      return { note: `${c.comments.length} comment${c.comments.length === 1 ? '' : 's'}${c.notChecked.length ? ` · not read: ${c.notChecked.length}` : ''}`, c };
    });
    let design = false;
    if (tokenOf('figma')) {
      design = await codeStep(job, 'reviewer', "Reading the email's texts", async () => {
        const { designFromNode } = await tool('copy');
        const { node } = await tool('figma');
        const fileKey = build?.fileKey || brand.figma?.fileKey;
        const d = designFromNode(await node(fileKey, build?.nodeId || st.nodeId), fileKey);
        writeJson(join(rdir, 'design.json'), d);
        // the brand's other emails in the same file: lets the Bouncer say where an unexplained line came from
        try { writeJson(join(rdir, 'siblings.json'), await (await tool('copy')).siblingsFromFigma(fileKey, d.frame.id)); } catch {}
        return `${d.rows.length} rows · ${d.rows.reduce((n, r) => n + r.texts.length, 0)} texts`;
      }).then(() => true).catch(() => false);
    }
    // what a person already accepted for this email ("Leave as is"): never re-filed
    writeJson(join(rdir, 'accepted.json'), readJson(join(dir, 'accepted.json'), []) || []);
    // a fresh run: last version's report must not count for this one
    for (const f of ['report.json', 'patches.json', 'brief.json']) if (existsSync(join(rdir, f))) writeFileSync(join(rdir, `${f}.prev`), readFileSync(join(rdir, f)));
    const r = await agentStep(job, 'reviewer', `Checking the copy of v${st.version || 1}`, { prompt: P.reviewPrompt({ brand, emailId: id, version: st.version || 1, figmaToken: !!tokenOf('figma'), design }), schema: P.reviewSchema, figma: true });
    const a = r.structured || {};
    // the score is always computed here, by code, from the brief, the design and the client changes the agent saved: an
    // agent that skipped a run it thought unchanged (or whose sandbox refused the tool) must not leave a stale report, and
    // a checker update applies on the next run
    if ((existsSync(join(rdir, 'brief.json')) || existsSync(join(rdir, 'copy.md'))) && existsSync(join(rdir, 'design.json'))) {
      await codeStep(job, 'reviewer', 'Scoring the copy by code', async () => {
        const ct = await tool('copy');
        if (!existsSync(join(rdir, 'brief.json'))) writeJson(join(rdir, 'brief.json'), ct.extract(readFileSync(join(rdir, 'copy.md'), 'utf8'), { source: 'review/copy.md', label: a.copySource || 'Copy doc', md: true }));
        const rep = ct.bounce(readJson(join(rdir, 'brief.json'), null), readJson(join(rdir, 'design.json'), null), readJson(join(rdir, 'patches.json'), { patches: [], sources: [] }) || { patches: [], sources: [] }, readJson(join(rdir, 'siblings.json'), null));
        writeJson(join(rdir, 'report.json'), rep);
        return `${rep.verdict} · ${rep.blocking} blocking`;
      }).catch(() => null);
    }
    const out = await codeStep(job, 'reviewer', 'Copy verdict', async () => {
      const report = readJson(join(rdir, 'report.json'), null);
      if (!report) return { note: `no report · ${a.copyVerdict || 'UNVERIFIED'}`, verdict: a.copyVerdict || 'UNVERIFIED', findings: [] };
      const { findings } = await tool('copy');
      return { note: `${report.verdict} · ${report.blocking} blocking`, verdict: report.verdict, findings: findings(report), report };
    });
    const notChecked = [...new Set([...(comments.c.notChecked || []), ...(a.notChecked || [])])];
    setEmail(job.brand, id, {
      versions: (emailStatus(job.brand, id)?.versions || []).map((v) => (v.v === (st.version || 1) ? { ...v, copyVerdict: out.verdict, copyFindings: out.findings.length } : v)),
      copyState: 'done', copyVerdict: out.verdict, copyVersion: st.version || 1, copySummary: a.summary || '', copyFindings: out.findings.length,
      copyBlocking: out.report?.blocking ?? null, comments: comments.c.comments.length, notChecked, reviewedAt: now(),
    });
    dossierCopy(job.brand, id, st.version || 1, out.report, out.findings);
    say(job, 'reviewer', `✓ Copy: ${out.verdict}${out.findings.length ? ` · ${out.findings.length} to fix` : ''} · ${comments.c.comments.length} comments read`);
    return { ...a, copyVerdict: out.verdict };
  },

  async approve(job) {
    const brand = brandOf(job.brand);
    const st = emailStatus(job.brand, job.target) || {};
    const r = await agentStep(job, 'reviewer', 'Moving it to ✅ Approved in Figma', { prompt: P.approvePrompt({ brand, emailId: job.target, by: job.by, version: st.version || 1 }), schema: P.approveSchema, figma: true });
    if (!r.structured?.ok) throw new Error(r.structured?.summary || 'The move did not finish.');
    setEmail(job.brand, job.target, { state: 'approved', approvedAt: now(), approvedBy: job.by || null });
    // delivery: the email joins the brand's library as "submitted" (approved + split into parts on the client's final OK)
    await codeStep(job, 'librarian', 'Sorting it into the library', async () => {
      const L = await tool('library');
      const d = L.refreshLibrary(job.brand);
      const t = d.templates.find((x) => x.email === job.target);
      if (t) L.libraryEvent(job.brand, `${t.name} · delivered · sorted → ${t.group} · ${t.category}${t.length ? ` · ${t.length}` : ''} · ${t.language} ${t.year || ''}`.trim(), { template: t.id });
      return t ? `${t.group} · submitted` : 'not sorted';
    }).catch(() => {});
    return r.structured;
  },
};

// the gate (code) + fix rounds in the same session, with only the FAIL lines
async function gate(job, brand, id, r, a) {
  if (!tokenOf('figma')) {
    say(job, 'reviewer', 'No Figma token: the maker ran the checks with the Figma MCP (see preflight.json).');
    return a;
  }
  const { preflight } = await tool('preflight');
  const rounds = loadSettings().fixRounds;
  for (let round = 0; ; round++) {
    const pf = await codeStep(job, 'reviewer', round ? `Gate (after fix ${round})` : 'Gate: preflight checks', async () => {
      const out = await preflight(job.brand, id);
      return { note: `${out.verdict} · ${out.checks.filter((c) => c.result === 'FAIL').length} fails`, out };
    });
    const fails = pf.out.checks.filter((c) => c.result === 'FAIL').map((c) => `${c.label}: ${c.detail}`);
    a.verdict = pf.out.verdict;
    if (!fails.length || round >= rounds) return a;
    r = await agentStep(job, 'maker', `Fixing ${fails.length} failed check${fails.length > 1 ? 's' : ''}`, { prompt: P.fixPrompt({ brand, emailId: id, fails }), schema: P.buildSchema, figma: true, resume: r.sessionId });
    a = { ...a, ...(r.structured || {}) };
  }
}

async function finishEmail(job, brand, id, a, version) {
  const build = readJson(join(emailDir(job.brand, id), 'build.json'), {});
  const nodeId = build.nodeId || a.nodeId;
  let thumb = null;
  if (tokenOf('figma') && nodeId) {
    await codeStep(job, 'reviewer', 'Saving a preview', async () => {
      const { thumbs } = await tool('figma');
      const saved = await thumbs(job.brand, build.fileKey || brand.figma.fileKey, [nodeId], { scale: 1 }); // 600 px wide: sharp on cards
      thumb = saved[nodeId] ? `brands/${job.brand}/thumbs/${nodeId.replace(/[^0-9A-Za-z-]/g, '-')}.png` : null;
      return thumb ? 'preview saved' : 'no preview';
    }).catch(() => {});
  }
  const prev = emailStatus(job.brand, id) || {};
  const previousNodeIds = [...new Set([...(prev.previousNodeIds || []), prev.nodeId].filter((x) => x && x !== nodeId))];
  // the dossier of this version: what it was built from, what changed and why, what's open, who does what next
  saveDossier(job, id, version, build, a, thumb);
  // every version keeps its own frame, preview and verdict (the card's version switcher)
  const versions = [...(prev.versions || []).filter((v) => v.v !== version), { v: version, nodeId, thumb, figmaUrl: build.figmaUrl || a.figmaUrl, verdict: a.verdict, at: now(), job: job.type, from: build.precedent?.name || prev.precedent || null }].sort((x, y) => x.v - y.v);
  setEmail(job.brand, id, { state: 'in-review', version, nodeId, previousNodeIds, versions, figmaUrl: build.figmaUrl || a.figmaUrl, verdict: a.verdict, summary: a.summary, blockers: a.blockers || [], thumb, copyVerdict: null, copyState: null });
  say(job, 'maker', `✓ v${version} is in 🟡 In review · ${a.verdict}`);
  if (loadSettings().autoReview) setEmail(job.brand, id, { copyState: 'queued' });
  if (loadSettings().autoReview) enqueue({ type: 'review', brand: job.brand, target: id, week: job.week, title: `Check copy · ${prev.title || id}`, batch: job.batch || null });
}

// ---- batches -----------------------------------------------------------------------------------------------------------------
// many briefs at once (any mix of brands), one at a time on the owner's Claude plan; see batches.mjs
export function createBatch({ brand, emails = [], name, quality = 'quality', pace = 'steady', window, by }) {
  if (!emails.length) throw new Error('Pick at least one email.');
  const b = B.newBatch({ name, brand, emails: emails.map((e) => (typeof e === 'string' ? { id: e } : e)), quality, pace, window, by });
  for (const e of b.emails) enqueue({ type: 'build', brand: e.brand || brand, target: e.id, title: `Build · ${e.title || e.id}`, by, batch: b.id, model: quality === 'volume' ? 'sonnet' : null, notes: e.force ? 'force' : null });
  bus.emit('batch', B.getBatch(b.id));
  setImmediate(pump);
  return batchView(b.id);
}

export function batchAction(id, action) {
  const b = B.setBatchState(id, action);
  if (!b) throw new Error('No such batch.');
  if (action === 'stop') for (const j of loadJobs().jobs.filter((x) => x.batch === id && x.status === 'queued')) cancel(j.id);
  bus.emit('batch', B.getBatch(id));
  setImmediate(pump);
  return batchView(id);
}

function settleBatch(id) {
  const b = B.getBatch(id);
  if (!b) return;
  const open = loadJobs().jobs.some((j) => j.batch === id && ['queued', 'running'].includes(j.status));
  if (!open && !['stopped', 'done'].includes(b.state)) B.updateBatch(id, { state: b.state === 'stopping' ? 'stopped' : 'done', endedAt: now() });
  bus.emit('batch', B.getBatch(id));
}

// one email's place in its batch: Card → Layout → Build → Gate → Copy → Ready
const STEP_OF = (label = '') => /brand card/i.test(label) ? 'card' : /matching/i.test(label) ? 'layout' : /gate|fix/i.test(label) ? 'gate' : /build|figma|preview/i.test(label) ? 'build' : 'brief';
export function batchView(id) {
  const b = B.getBatch(id);
  if (!b) return null;
  const jobs = loadJobs().jobs.filter((j) => j.batch === id);
  const done = jobs.filter((j) => j.status === 'done' && ['build', 'remix'].includes(j.type));
  const avgMs = (() => {
    const all = loadJobs().jobs.filter((j) => j.status === 'done' && ['build', 'review'].includes(j.type) && j.startedAt && j.endedAt).slice(-20);
    const per = {};
    for (const j of all) per[j.target] = (per[j.target] || 0) + (Date.parse(j.endedAt) - Date.parse(j.startedAt));
    const v = Object.values(per);
    return v.length ? v.reduce((x, y) => x + y, 0) / v.length : 30 * 60000;
  })();
  const emails = b.emails.map((e, i) => {
    const slug = e.brand || b.brand;
    const st = emailStatus(slug, e.id) || {};
    const mine = jobs.filter((j) => j.target === e.id);
    const build = mine.filter((j) => j.type === 'build').slice(-1)[0];
    const review = mine.filter((j) => j.type === 'review').slice(-1)[0];
    let phase = 'queued';
    let step = null;
    if (build?.status === 'running') { phase = 'building'; const last = build.steps.slice(-1)[0]; step = STEP_OF(last?.label); }
    else if (build?.status === 'failed' || st.state === 'blocked') phase = st.state === 'blocked' ? 'blocked' : 'failed';
    else if (build?.status === 'stopped') phase = 'stopped';
    else if (build?.status === 'done' && build.result?.skipped) phase = 'skipped';
    else if (build?.status === 'done') phase = review?.status === 'running' ? 'checking' : review?.status === 'queued' ? 'checking' : st.copyVerdict === 'BOUNCE' ? 'fixes' : 'ready';
    const now2 = build?.status === 'running' ? (build.steps.slice(-1)[0]?.now || build.steps.slice(-1)[0]?.label) : review?.status === 'running' ? review.steps.slice(-1)[0]?.label : null;
    return {
      n: i + 1, id: e.id, brand: slug, title: st.title || e.title || e.id, phase, step, now: now2 || null,
      prospect: st.prospect || null, layout: st.match?.chosen ? { name: st.match.chosen.name, brandName: st.match.chosen.brandName, by: st.match.chosen.by } : null,
      verdict: st.verdict || null, copyVerdict: st.copyVerdict || null, copyFindings: st.copyFindings ?? null, thumb: st.thumb || null, figmaUrl: st.figmaUrl || null,
      version: st.version || null, error: build?.error || st.error || null, summary: st.summary || null,
      startedAt: build?.startedAt || null, endedAt: review?.endedAt || build?.endedAt || null, costUsd: mine.reduce((x, j) => x + (j.costUsd || 0), 0),
    };
  });
  const left = emails.filter((e) => ['queued', 'building'].includes(e.phase)).length;
  return {
    ...b, emails, held: B.held(id),
    counts: { total: emails.length, ready: emails.filter((e) => e.phase === 'ready').length, fixes: emails.filter((e) => e.phase === 'fixes').length, building: emails.filter((e) => e.phase === 'building').length, checking: emails.filter((e) => e.phase === 'checking').length, queued: emails.filter((e) => e.phase === 'queued').length, problems: emails.filter((e) => ['failed', 'blocked', 'stopped', 'skipped'].includes(e.phase)).length },
    avgMin: Math.round(avgMs / 60000), etaMin: Math.round((left * avgMs) / 60000), usage: jobs.reduce((x, j) => x + (j.costUsd || 0), 0),
  };
}
export const batches = () => B.loadBatches().batches.slice().reverse().map((b) => batchView(b.id));

// a paused batch (usage window) or an overnight batch wakes up by itself: look every minute
setInterval(() => { if (!current) pump(); }, 60000).unref?.();

// ---- reading emails for the app -------------------------------------------------------------------------------------------
export function listEmails(slug) {
  const dir = join(BRANDS_DIR, slug, 'emails');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => ({ id: d.name, ...(readJson(join(dir, d.name, 'status.json'), {}) || {}) }));
}
export async function emailFiles(slug, id) {
  const findingsOf = (await copyMod()).findings;
  const dir = emailDir(slug, id);
  const text = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : null);
  return {
    status: emailStatus(slug, id),
    suggestions: readJson(join(dir, 'suggestions.json'), null),
    pick: readJson(join(dir, 'pick.json'), null),
    brief: text('BRIEF.md'),
    plan: text('PLAN.md'),
    decision: text('DECISION.md'),
    report: text('REPORT.md'),
    revisions: text('REVISIONS.md'),
    preflight: readJson(join(dir, 'preflight.json'), null),
    build: readJson(join(dir, 'build.json'), null),
    evidence: readJson(join(dir, 'evidence.json'), {}),
    assets: readJson(join(dir, 'assets', 'index.json'), null),
    dossiers: dossiers(slug, id),
    images: readJson(join(dir, 'images', 'index.json'), null),
    decisions: loadDecisions(slug, id),
    buildRows: (readJson(join(dir, 'build.json'), null)?.rows || []),
    reportFull: readJson(join(dir, 'review', 'report.json'), null),
    timeline: timeline(slug, id),
    review: (() => {
      const rep = readJson(join(dir, 'review', 'report.json'), null);
      if (!rep) return null;
      return { verdict: rep.verdict, blocking: rep.blocking, stats: rep.stats, briefStats: rep.brief_stats, source: rep.brief?.source_label || rep.brief?.source, meta: rep.meta, findings: findingsOf(rep), patches: (rep.patches || []).map((p) => ({ id: p.id, kind: p.kind, to: p.to, from: p.from, text: p.text, source: p.source, author: p.author, at: p.at, quote: p.quote, status: p.status || 'active', verified: p.verified ?? null })) };
    })(),
    reviewNotes: text('review/REVIEW.md'),
    comments: readJson(join(dir, 'comments.json'), null),
    pasted: readJson(join(dir, 'pasted.json'), []),
    accepted: readJson(join(dir, 'accepted.json'), []),
    // what went to the board: hand-ins, reviews posted, errors (the Approved tab shows the message that was posted)
    designerLog: readJson(join(dir, 'designer.json'), []),
    task: (() => {
      const t = readJson(join(dir, 'task.json'), null);
      return t && { name: t.name, url: t.url, due: t.due, readiness: t.readiness, flags: t.flags };
    })(),
  };
}
// the copy findings, computed the same way the review job does (tools/copy.mjs), loaded once
let copyTool = null;
const copyMod = async () => (copyTool ||= await tool('copy'));

// ---- dossiers: one per version, kept for good (the "memory" of every build) -------------------------------------------------
const dossierFile = (slug, id, v) => join(emailDir(slug, id), 'dossiers', `v${v}.json`);
function saveDossier(job, id, version, build, a, thumb) {
  const dir = emailDir(job.brand, id);
  const st = emailStatus(job.brand, id) || {};
  const prev = version > 1 ? readJson(dossierFile(job.brand, id, version - 1), null) : null;
  const pf = readJson(join(dir, 'preflight.json'), null);
  const assets = readJson(join(dir, 'assets', 'index.json'), null);
  const used = (build.rows || []).filter((r) => r.asset || r.image).map((r) => ({ row: r.name, file: r.asset || r.image }));
  const d = build.dossier || {};
  const next = [...(d.next || [])];
  for (const b of build.blockers || a.blockers || []) if (!next.some((n) => n.what === b)) next.push({ who: /client/i.test(b) ? 'Client' : 'You', what: b });
  if (pf?.verdict === 'UNVERIFIED' || a.verdict === 'UNVERIFIED') next.push({ who: 'You', what: 'Set the links in the email plugin and check the HTML export' });
  writeJson(dossierFile(job.brand, id, version), {
    v: version, at: now(), job: job.type, by: job.type === 'remix' ? 'Maker · from your notes' : 'Maker',
    title: st.title || id, send: st.send || null, thumb, nodeId: build.nodeId || a.nodeId, figmaUrl: build.figmaUrl || a.figmaUrl,
    builtFrom: build.precedent ? [{ name: build.precedent.name, nodeId: build.precedent.nodeId, fileKey: build.precedent.fileKey, taken: (build.rows || []).filter((r) => r.provenance).map((r) => `${r.name}: ${r.provenance}${r.from ? ` (${r.from})` : ''}`) }] : [],
    whatChanged: version > 1 ? { from: `v${version - 1}`, notes: job.type === 'remix' ? job.notes || '' : 'Built again from the brief', prevVerdict: prev?.verdict || null } : null,
    verdict: a.verdict, summary: a.summary || '', preflight: pf ? { verdict: pf.verdict, fails: (pf.checks || []).filter((c) => c.result !== 'PASS').map((c) => `${c.result} · ${c.label}: ${c.detail || ''}`) } : null,
    rows: (build.rows || []).map((r) => ({ name: r.name, provenance: r.provenance || null, from: r.from || null, asset: r.asset || r.image || null })),
    assets: assets ? { pulled: assets.saved, missing: assets.failed, ai: assets.ai || [], used } : null,
    next, why: d.why || [], notDone: d.notDone || [], signals: d.signals || [], checks: d.checks || [],
    decisionsApplied: (readJson(join(dir, 'decisions.json'), []) || []).filter((x) => x.sent && x.version === version - 1).map((x) => `${x.call}: ${x.finding?.title || x.note}`),
    copy: null,
  });
}
// the Bouncer's verdict joins the dossier of the version it checked
export function dossierCopy(slug, id, v, rep, findingsList) {
  const f = dossierFile(slug, id, v);
  const d = readJson(f, null);
  if (!d) return;
  const old = new Set(d.copy?.next || []);
  const fresh = (findingsList || []).filter((y) => y.sev === 'HIGH').slice(0, 6).map((x) => x.title);
  d.copy = { verdict: rep?.verdict || null, blocking: rep?.blocking ?? null, findings: (findingsList || []).filter((x) => x.sev !== 'LOW').map((x) => x.title).slice(0, 12), next: fresh, at: now() };
  // earlier Bouncer actions (also from dossiers written before d.copy.next existed) go: the new verdict decides
  d.next = (d.next || []).filter((n) => !(n.who === 'Maker' && (old.has(n.what) || /brief line missing|copy differs from the brief|not in the brief|partly in the design/i.test(n.what))));
  for (const t of fresh) if (!d.next.some((n) => n.what === t)) d.next.push({ who: 'Maker', what: t });
  writeJson(f, d);
}
export function dossiers(slug, id) {
  const dir = join(emailDir(slug, id), 'dossiers');
  // emails built before dossiers existed: write the current version's dossier once, from its files
  const st = emailStatus(slug, id);
  if (st?.version && !existsSync(join(dir, `v${st.version}.json`))) {
    try {
      saveDossier({ type: 'build', brand: slug, notes: '' }, id, st.version, readJson(join(emailDir(slug, id), 'build.json'), {}) || {}, { verdict: st.verdict, summary: st.summary, blockers: st.blockers, nodeId: st.nodeId, figmaUrl: st.figmaUrl }, st.thumb || null);
      const rep = readJson(join(emailDir(slug, id), 'review', 'report.json'), null);
      if (rep && copyTool) dossierCopy(slug, id, st.version, rep, copyTool.findings(rep));
    } catch {}
  }
  if (!existsSync(dir)) return [];
  // dossiers written before the copy verdict replaced its own next actions: refresh them once from the current report
  if (st?.copyVersion && copyTool) {
    const cur = readJson(join(dir, `v${st.copyVersion}.json`), null);
    const rep = cur && !cur.copy?.next ? readJson(join(emailDir(slug, id), 'review', 'report.json'), null) : null;
    if (rep) { try { dossierCopy(slug, id, st.copyVersion, rep, copyTool.findings(rep)); } catch {} }
  }
  const ctx = dossierContext(slug, id);
  return readdirSync(dir).filter((x) => /^v\d+\.json$/.test(x)).map((x) => readJson(join(dir, x), null)).filter(Boolean).sort((a, b) => b.v - a.v).map((d) => ({ ...d, context: ctx }));
}
function dossierContext(slug, id) {
  const dir = emailDir(slug, id);
  const b = brandOf(slug);
  const st = emailStatus(slug, id) || {};
  const task = readJson(join(dir, 'task.json'), null) || {};
  const rep = readJson(join(dir, 'review', 'report.json'), null);
  const com = readJson(join(dir, 'comments.json'), null);
  const recent = readJson(join(BRANDS_DIR, slug, 'recent.json'), null);
  const sources = [
    task.url ? { label: 'Task', name: task.name || 'Task', url: task.url, note: [task.status, task.due ? `due ${task.due}` : ''].filter(Boolean).join(' · ') } : null,
    ...(task.docs || []).map((x) => ({ label: 'Copy doc', name: x.name || 'Copy doc', url: x.url, note: x.chars ? `${x.chars} characters read` : '' })),
    st.figmaUrl ? { label: 'Design', name: `v${st.version} frame`, url: st.figmaUrl, note: st.handIn ? `handed in ${st.handIn.at ? st.handIn.at.slice(0, 10) : ''} · round ${st.handIn.round || 1}` : '' } : null,
    b.figma?.clientFile?.fileKey ? { label: 'Client file', name: b.figma.clientFile.fileName || 'Client file', url: `https://www.figma.com/design/${b.figma.clientFile.fileKey}/`, note: 'where approved emails go' } : null,
    ...((task.linked || []).slice(0, 3).map((l) => (l?.url ? { label: 'Linked task', name: l.name || l.url, url: l.url, note: '' } : null))),
  ].filter(Boolean);
  const bs = rep?.brief_stats || null;
  const total = rep ? rep.rows.flatMap((r) => r.texts).filter((t) => !t.skip).length : 0;
  const notesOf = (rep?.brief_notes || []).filter((n) => /design/i.test(n.label || '') || /^design note/i.test(n.text || ''));
  const otherNotes = (rep?.brief_notes || []).filter((n) => !notesOf.includes(n));
  return {
    sources,
    brief: rep ? { verdict: rep.verdict, blocking: rep.blocking, lines: bs, texts: total, stats: rep.stats, readAt: rep.design_read_at || null } : null,
    designNotes: notesOf.map((n) => ({ section: n.section, text: n.text })),
    teamNotes: otherNotes.map((n) => ({ section: n.section, label: n.label, text: n.text })),
    comments: com ? { count: (com.comments || []).length, notChecked: com.notChecked || [], latest: (com.comments || []).slice(-3).reverse().map((x) => ({ source: x.source, by: x.by, at: x.at, text: String(x.text || '').slice(0, 280) })) } : null,
    recent: recent?.source ? { kind: recent.source.kind, name: recent.source.name || recent.source.fileName, at: recent.at, count: (recent.emails || []).length, blocked: Object.values(recent.blocked || {})[0] || null } : null,
    handIn: st.handIn ? { at: st.handIn.at, round: st.handIn.round || 1, assignee: st.handIn.designer || null } : null,
  };
}

// ---- decisions: every call the person makes on an email (Fix it, Leave as is, a pin, Send to Pedro) -----------------------
// They go to the maker (Send changes builds the next version from the open "fix" calls) and to the bouncer (a "leave" call
// is an accepted line for this email; it is never raised again).
export function loadDecisions(slug, id) {
  return readJson(join(emailDir(slug, id), 'decisions.json'), []) || [];
}
export function addDecision(slug, id, d) {
  const st = emailStatus(slug, id) || {};
  const all = loadDecisions(slug, id);
  const call = ['fix', 'leave', 'pin', 'pedro'].includes(d.call) ? d.call : 'fix';
  const entry = { n: all.length + 1, call, note: String(d.note || '').slice(0, 2000), version: st.version || 1, at: now(), finding: d.finding || null, x: d.x ?? null, y: d.y ?? null, sent: false };
  all.push(entry);
  writeJson(join(emailDir(slug, id), 'decisions.json'), all);
  bus.emit('email', { brand: slug, id, status: st });
  return entry;
}
export function removeDecision(slug, id, n) {
  const all = loadDecisions(slug, id).filter((d) => d.n !== Number(n) || d.sent);
  writeJson(join(emailDir(slug, id), 'decisions.json'), all);
  return all;
}
// Send changes: the open fix / pin calls on the current version become the maker's notes for the next version
export function sendChanges(slug, id, extra = '') {
  const st = emailStatus(slug, id) || {};
  const all = loadDecisions(slug, id);
  const open = all.filter((d) => !d.sent && ['fix', 'pin'].includes(d.call) && (!st.version || d.version === st.version));
  const lines = open.map((d) => `- ${d.finding?.title ? `${d.finding.title}: ` : ''}${d.note || (d.finding?.brief ? `use the brief's words “${d.finding.brief}”` : '')}${d.finding?.design ? ` (now: “${d.finding.design}”)` : ''}${d.x != null ? ` [pin at ${Math.round(d.x)}%, ${Math.round(d.y)}% of the email]` : ''}`);
  const notes = [String(extra || '').trim(), lines.length ? `From the review of v${st.version || 1}:\n${lines.join('\n')}` : ''].filter(Boolean).join('\n\n');
  if (!notes) throw new Error('Nothing to send: add a Fix it or a pin first.');
  for (const d of open) d.sent = true;
  writeJson(join(emailDir(slug, id), 'decisions.json'), all);
  return enqueue({ type: 'remix', brand: slug, target: id, notes, title: `v${(st.version || 1) + 1} · ${st.title || id}` });
}
// what happened to one email, newest first: AI steps, the person's calls, client comments
export function timeline(slug, id) {
  const out = [];
  for (const j of loadJobs().jobs.filter((x) => x.brand === slug && x.target === id)) {
    out.push({ at: j.endedAt || j.startedAt || j.createdAt, kind: j.type, who: { build: 'Maker', remix: 'Maker', review: 'Bouncer', approve: 'Reviewer', suggest: 'Studio lead' }[j.type] || 'Studio', text: `${j.title} · ${j.status}${j.result?.verdict ? ` · ${j.result.verdict}` : ''}${j.result?.copyVerdict ? ` · ${j.result.copyVerdict}` : ''}`, steps: (j.steps || []).map((s) => `${s.label}${s.note ? ` · ${s.note}` : ''}`) });
  }
  for (const d of loadDecisions(slug, id)) out.push({ at: d.at, kind: 'decision', who: 'You', text: `${{ fix: 'Fix it', leave: 'Leave as is', pin: 'Pinned an edit', pedro: 'Sent to Pedro' }[d.call]} on v${d.version}${d.finding?.title ? `: ${d.finding.title}` : ''}${d.note ? ` · “${d.note}”` : ''}` });
  for (const x of readJson(join(emailDir(slug, id), 'designer.json'), []) || []) out.push({ at: x.at, kind: x.kind || 'designer', who: x.kind === 'hand-in' ? x.designer || 'Designer' : 'You', text: x.kind === 'hand-in' ? `Handed in for review${x.link ? '' : ' (no Figma link found)'}` : `${x.verdict === 'approve' ? 'Approved' : 'Sent changes'} on v${x.version} → ${x.status || 'comment only'}${x.error ? ` · ✗ ${x.error}` : ''}` });
  for (const c of readJson(join(emailDir(slug, id), 'comments.json'), {})?.comments || []) out.push({ at: c.at, kind: 'comment', who: c.by, text: c.text, source: c.source });
  return out.filter((x) => x.at).sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

// the client's final OK: a delivered email whose task the board now marks designed / approved / sent → promote it
export function clientApprovals(slug, tasks) {
  const lib = readJson(join(BRANDS_DIR, slug, 'templates.json'), { templates: [] }) || { templates: [] };
  const done = new Set((tasks || []).filter((t) => t.state === 'designed').map((t) => t.id));
  const ids = (lib.templates || []).filter((t) => t.email && t.status === 'submitted' && done.has(t.email)).map((t) => t.id);
  if (ids.length) enqueue({ type: 'library', brand: slug, notes: `promote:${ids.join(',')}`, title: `Client approved · ${ids.length} into the library` });
  return ids.length;
}
// the person picks the approved email to build from (canvas → Find a design)
export function pickPrecedent(slug, id, p) {
  if (!p?.id || !p?.name) throw new Error('Pick a design first.');
  const pick = { id: String(p.id), name: String(p.name).slice(0, 200), fileKey: p.fileKey || '', why: String(p.why || '').slice(0, 500), at: now() };
  writeJson(join(emailDir(slug, id), 'pick.json'), pick);
  setEmail(slug, id, { picked: pick, precedent: pick.name });
  return pick;
}

// "This is the email": a design already made in Figma (outside the studio) becomes the email's next version, with
// no build. Its preview and dossier are saved, and the Bouncer checks it against the brief like any build.
export async function adoptDesign(slug, id, p) {
  if (p?.url && !p.id) {
    const parsed = (await tool('figma')).parseFigmaUrl(String(p.url).trim());
    if (!parsed?.nodeId) throw new Error('That link doesn’t point at a frame. In Figma, right-click the email → Copy link to selection, and paste that.');
    p = { ...p, id: parsed.nodeId, fileKey: parsed.fileKey, name: p.name || (emailStatus(slug, id) || {}).title || 'Designer’s frame' };
  }
  if (!p?.id || !p?.name) throw new Error('Choose the email in Figma first.');
  const brand = brandOf(slug);
  const fileKey = p.fileKey || brand.figma?.fileKey || '';
  const nodeId = String(p.id);
  const dir = emailDir(slug, id);
  mkdirSync(dir, { recursive: true });
  const prev = emailStatus(slug, id) || {};
  const version = (prev.version || 0) + 1;
  const figmaUrl = fileKey ? `https://www.figma.com/design/${fileKey}/?node-id=${nodeId.replace(':', '-')}` : null;
  // the brief, as a build would have it (task + linked docs + readiness), so the Bouncer reads the same copy
  try {
    const { getTask, pmFor } = await tool('pm-client');
    const { readiness } = await tool('brief');
    const { withDocs } = await tool('docs');
    const t = await withDocs(await getTask(brand, id), slug, { maxAgeMin: 30 });
    const r = readiness(t, pmFor(brand, t), { attachments: t.attachments, website: brand.website });
    writeJson(join(dir, 'task.json'), { ...t, readiness: r.state, flags: r.flags, parsed: r.brief });
  } catch {}
  const build = { fileKey, nodeId, figmaUrl, adopted: true, at: now(), precedent: null, rows: [], dossier: { why: [`“${p.name}” was already designed in Figma; you chose it as this email.`], next: [] } };
  writeJson(join(dir, 'build.json'), build);
  let thumb = null;
  if (tokenOf('figma') && fileKey) {
    try {
      const { thumbs } = await tool('figma');
      const saved = await thumbs(slug, fileKey, [nodeId], { scale: 1 });
      if (saved[nodeId]) thumb = `brands/${slug}/thumbs/${nodeId.replace(/[^0-9A-Za-z-]/g, '-')}.png`;
    } catch {}
  }
  const a = { verdict: 'UNVERIFIED', summary: `Designed in Figma outside the studio (“${p.name}”). The Bouncer checks its copy against the brief.`, nodeId, figmaUrl };
  saveDossier({ brand: slug, type: 'adopt' }, id, version, build, a, thumb);
  const df = dossierFile(slug, id, version);
  const d = readJson(df, null);
  const designer = p.designer || prev.handIn?.designer || null;
  if (d) writeJson(df, { ...d, by: prev.handIn ? `Designer${designer ? ` · ${designer}` : ''} · round ${prev.handIn.round || 1}` : 'You · already in Figma', builtFrom: [] });
  const previousNodeIds = [...new Set([...(prev.previousNodeIds || []), prev.nodeId].filter((x) => x && x !== nodeId))];
  const versions = [...(prev.versions || []).filter((v) => v.v !== version), { v: version, nodeId, thumb, figmaUrl, verdict: a.verdict, at: now(), job: 'adopt', from: prev.handIn ? `designer${designer ? ` ${designer}` : ''}` : 'already in Figma' }].sort((x, y) => x.v - y.v);
  setEmail(slug, id, { state: 'in-review', version, nodeId, previousNodeIds, versions, figmaUrl, verdict: a.verdict, summary: a.summary, blockers: [], thumb, adopted: p.name, precedent: prev.precedent || `${p.name} (already designed)`, copyVerdict: null, copyState: 'queued' });
  const job = enqueue({ type: 'review', brand: slug, target: id, title: `Check copy · ${prev.title || p.name}` });
  return { version, nodeId, figmaUrl, thumb, review: job.id };
}

// ---- edits made straight in Figma (by a person, or by Claude from the chat) become the next version ------------------------
// The previous version's render and dossier stay as they were; the new version gets its own render, a dossier that says what
// changed and why, and a fresh copy check. Nothing is ever overwritten in place.
export async function recordEdits(slug, id, { notes = '', by = 'You', applied = [] } = {}) {
  const st = emailStatus(slug, id) || {};
  if (!st.version || !st.nodeId) throw new Error('This email has no version in Figma yet.');
  if (!String(notes).trim()) throw new Error('Say what changed in Figma.');
  const prev = st.version;
  const v = prev + 1;
  const dir = emailDir(slug, id);
  const rdir = join(dir, 'renders');
  mkdirSync(rdir, { recursive: true });
  const build = readJson(join(dir, 'build.json'), {}) || {};
  const fileKey = build.fileKey || brandOf(slug).figma?.fileKey;
  const shot = async (file) => {
    const r = await (await tool('lib')).getJson(`https://api.figma.com/v1/images/${fileKey}?ids=${encodeURIComponent(st.nodeId)}&format=jpg&scale=2`, { 'x-figma-token': tokenOf('figma') }, { timeoutMs: 90000 });
    const u = r.images?.[st.nodeId];
    if (!u) throw new Error('Figma returned no image for the frame.');
    const img = await fetch(u);
    if (!img.ok) throw new Error(`Figma image download failed (${img.status}).`);
    writeFileSync(file, Buffer.from(await img.arrayBuffer()));
  };
  // the new version's render, read now from Figma (the old one stays frozen as v<prev>)
  if (tokenOf('figma') && fileKey) await shot(join(rdir, `v${v}@2x.jpg`));
  const pd = readJson(dossierFile(slug, id, prev), null) || {};
  writeJson(dossierFile(slug, id, v), {
    ...pd, v, at: now(), job: 'edit', by,
    summary: `v${prev} edited in Figma: ${notes}`,
    whatChanged: { from: `v${prev}`, notes, prevVerdict: pd.verdict || null },
    decisionsApplied: applied, copy: null,
    next: (pd.next || []).filter((n) => n.who !== 'Maker'),
  });
  const versions = [...(st.versions || []).filter((x) => x.v !== v), { v, nodeId: st.nodeId, thumb: st.thumb, figmaUrl: st.figmaUrl, verdict: st.verdict, at: now(), job: 'edit', from: by, notes }].sort((x, y) => x.v - y.v);
  setEmail(slug, id, { version: v, versions, copyVerdict: null, copyState: 'queued', summary: `v${v}: ${notes}` });
  const job = enqueue({ type: 'review', brand: slug, target: id, title: `Check copy · v${v} · ${st.title || id}` });
  return { version: v, from: prev, review: job.id };
}

// ---- designers: hand-in → your review → back to the designer (or approved) --------------------------------------------------
// A task in a review status (default "internal review") is a designer's hand-in. Its Figma frame (from the task's Figma
// fields, description or comments) becomes the email's next version, the Bouncer checks it, and it waits for your review.
// Emails the studio built itself are left alone; a frame already approved is too.
const logDesigner = (slug, id, x) => { const f = join(emailDir(slug, id), 'designer.json'); writeJson(f, [...(readJson(f, []) || []), { at: now(), ...x }]); };
export async function designerHandIns(slug, tasks) {
  const out = [];
  for (const t of (tasks || []).filter((x) => x.handIn)) {
    const st = emailStatus(slug, t.id) || {};
    if (['approved', 'delivered'].includes(st.state)) continue;
    const back = st.state === 'with-designer'; // the designer fixed it and handed it in again
    const waiting = st.state === 'hand-in'; // handed in, still no link: look again when the task changes
    if (st.version && !st.handIn && !back) continue; // built or adopted in the studio: not a designer's hand-in
    if (st.handIn && !back && !waiting) continue; // already in review
    if (waiting && st.handIn?.modifiedAt === t.modifiedAt) continue;
    let link = t.handIn.link;
    if (!link) {
      try {
        const { getComments } = await tool('pm-client');
        const { figmaLinkIn } = await tool('board');
        for (const c of await getComments(brandOf(slug), t.id)) for (const x of [c, ...(c.replies || [])]) link = figmaLinkIn(x.text) || link;
      } catch {}
    }
    const round = (st.handIn?.round || 0) + (waiting ? 0 : 1);
    const handIn = { at: now(), designer: t.handIn.designer, status: t.handIn.status, modifiedAt: t.modifiedAt, link, round };
    if (!waiting) logDesigner(slug, t.id, { kind: 'hand-in', designer: handIn.designer, link, round });
    const parsed = link ? (await tool('figma')).parseFigmaUrl(link) : null;
    setEmail(slug, t.id, { title: st.title || t.name, send: st.send || t.send || null, due: st.due || t.due || null, handIn });
    if (parsed?.nodeId) {
      try {
        await adoptDesign(slug, t.id, { id: parsed.nodeId, fileKey: parsed.fileKey, name: t.name, designer: handIn.designer });
        out.push({ id: t.id, adopted: true });
        continue;
      } catch (e) {
        handIn.error = e.message;
      }
    }
    setEmail(slug, t.id, { state: 'hand-in', handIn });
    out.push({ id: t.id, adopted: false });
  }
  return out;
}
// what goes to the designer, built once so the preview and the posted comment are the same words
export function designerMessage(slug, id, { verdict, note = '' }) {
  const st = emailStatus(slug, id) || {};
  const b = brandOf(slug);
  const pm = b.pm || {};
  const open = loadDecisions(slug, id).filter((d) => !d.sent && ['fix', 'pin'].includes(d.call) && d.version === st.version);
  const lines = open.map((d, i) => `${i + 1}. ${d.finding?.title ? `${d.finding.title}: ` : ''}${d.note || (d.finding?.brief ? `use the brief’s words “${d.finding.brief}”` : '')}${d.finding?.design ? ` (now: “${d.finding.design}”)` : ''}${d.x != null ? ` [pin at ${Math.round(d.x)}% across, ${Math.round(d.y)}% down]` : ''}`);
  const reviewer = loadSettings().reviewer || '';
  const status = verdict === 'approve' ? pm.toDesigner?.approved ?? 'waiting for approval' : verdict === 'senior' ? pm.toDesigner?.senior ?? 'senior revising' : pm.toDesigner?.changes ?? 'requires edits';
  const head = verdict === 'approve' ? `✅ Internal review: v${st.version || 1} approved.` : verdict === 'senior' ? `🔎 Internal review of v${st.version || 1}: nothing to change. Ready for the senior's final review.` : `✏️ Internal review of v${st.version || 1}: changes needed.`;
  const text = [head, String(note || '').trim(), verdict === 'changes' ? lines.join('\n') : '', st.figmaUrl ? `Figma: ${st.figmaUrl}` : '', `— ${reviewer ? `${reviewer}, ` : ''}from the Email Studio`].filter(Boolean).join('\n\n');
  return { text, status, fixes: open.length, tool: b.pm?.tool || 'clickup' };
}
export async function sendToDesigner(slug, id, { verdict, note = '', preview = false }) {
  if (!['approve', 'changes', 'senior'].includes(verdict)) throw new Error('Approve, send changes, or send for senior review.');
  const st = emailStatus(slug, id) || {};
  if (!st.version) throw new Error('Nothing to review yet: add the designer’s Figma link first.');
  const msg = designerMessage(slug, id, { verdict, note });
  if (verdict === 'changes' && !msg.fixes && !String(note).trim()) throw new Error('Nothing to send: write a note, or add a Fix it or a pin first.');
  if (preview) return msg;
  const board = readJson(join(BRANDS_DIR, slug, 'board.json'), { tasks: [] })?.tasks?.find((t) => t.id === id);
  const tool0 = board?.tool || msg.tool;
  if (board?.byHand) throw new Error('This brief was brought in by hand: there is no task to post to. Copy the message instead.');
  const entry = { kind: 'review', verdict, version: st.version, text: msg.text, status: null };
  // the email folder keeps the task id it was first seen with; a re-created task is remembered as taskId
  let taskId = st.taskId || id;
  // Monday: which status column to set (the one this task's board reads)
  const boardPm = [brandOf(slug).pm || {}, ...(brandOf(slug).pm?.sources || [])][board?.src || 0] || {};
  const col = { column: boardPm.tool === 'monday' && !String(boardPm.statusField || '(').startsWith('(') ? boardPm.statusField : null };
  try {
    try {
      await postComment(tool0, taskId, msg.text);
    } catch (e) {
      if (!isGoneError(e)) throw e;
      const live = await findTaskByName(tool0, brandOf(slug).pm?.clickup?.teamId, st.title || board?.name, { notId: taskId, listId: brandOf(slug).pm?.clickup?.listId || null });
      if (!live) throw new Error(`${e.message} · the task was deleted and no task named “${st.title || id}” was found to post to instead`);
      setEmail(slug, id, { taskId: live.id, taskUrl: live.url, previousTaskIds: [...new Set([...(st.previousTaskIds || []), taskId])] });
      entry.movedFrom = taskId;
      taskId = live.id;
      await postComment(tool0, taskId, msg.text);
    }
    entry.taskId = taskId;
    // the comment is posted: from here a failed status change is reported, never thrown (a retry would post twice)
    let r = null;
    try {
      r = await setStatus(tool0, taskId, msg.status, col);
    } catch (e) {
      r = { skipped: /ITEM_114|status does not exist|label .*(?:doesn.t|does not) exist/i.test(e.message) ? `this task’s list has no “${msg.status}” status` : e.message };
      entry.statusError = r.skipped;
    }
    entry.status = r?.skipped ? null : msg.status;
    // proof: the status the task has now, read back from the board
    entry.verified = await getStatus(tool0, taskId, col).catch(() => null);
  } catch (e) {
    entry.error = e.message;
    logDesigner(slug, id, entry);
    throw new Error(`Couldn’t post to ${PM_NAME[tool0] || tool0}: ${e.message}`);
  }
  logDesigner(slug, id, entry);
  const all = loadDecisions(slug, id);
  for (const d of all) if (!d.sent && ['fix', 'pin'].includes(d.call) && d.version === st.version) d.sent = true;
  writeJson(join(emailDir(slug, id), 'decisions.json'), all);
  const reviewer = loadSettings().reviewer || 'You';
  const ok = entry.verified && entry.status && entry.verified.toLowerCase() === entry.status.toLowerCase();
  const next = verdict === 'approve' ? `Pedro moves v${st.version} to the client Figma${entry.status ? ` (task is in “${entry.verified || entry.status}”)` : ''}` : verdict === 'senior' ? `The senior reviewer takes the final look at v${st.version}, then approves it here` : `${st.handIn?.designer || 'The designer'} makes the changes and hands in v${(st.version || 1) + 1}`;
  const pm = { status: entry.verified || entry.status || null, wanted: entry.status, verified: !!ok, at: now(), next, statusError: entry.statusError || null, taskId };
  setEmail(slug, id, verdict === 'approve' ? { state: 'approved', approvedBy: `${reviewer} · internal review`, approvedAt: now(), pm } : verdict === 'senior' ? { seniorAt: now(), seniorBy: reviewer, pm } : { state: 'with-designer', sentAt: now(), pm });
  return { ok: true, posted: true, taskId, status: entry.status, statusError: entry.statusError || null, verified: pm.verified, boardStatus: pm.status, next, text: msg.text };
}

// a client message from somewhere the studio can't read (Slack, email, a call): the next review treats it as a comment
export function addPasted(slug, id, { text, by, source }) {
  if (!String(text || '').trim()) throw new Error('Paste the message first.');
  const file = join(emailDir(slug, id), 'pasted.json');
  const all = readJson(file, []) || [];
  all.push({ at: now(), by: String(by || 'Client').slice(0, 80), source: `Pasted · ${String(source || 'Message').slice(0, 40)}`, text: String(text).slice(0, 8000) });
  writeJson(file, all);
  return all;
}
export function removePasted(slug, id, index) {
  const file = join(emailDir(slug, id), 'pasted.json');
  const all = readJson(file, []) || [];
  all.splice(Number(index), 1);
  writeJson(file, all);
  return all;
}

// "Leave as is" on a copy finding: accepted for THIS email, never filed again
export async function acceptFinding(slug, id, { units = [], design = '', by = '', why = '' }) {
  await copyMod();
  const file = join(emailDir(slug, id), 'accepted.json');
  const all = readJson(file, []) || [];
  const at = now();
  if (units.length) for (const u of units) all.push({ unit: u, design, by, at, why, finding: 'app' });
  else all.push({ design, by, at, why, finding: 'app' });
  writeJson(file, all);
  // re-score straight away with the person's decision (no AI): the same brief, patches and design
  const rdir = join(emailDir(slug, id), 'review');
  const patches = readJson(join(rdir, 'patches.json'), null);
  const brief = readJson(join(rdir, 'brief.json'), null);
  const design2 = readJson(join(rdir, 'design.json'), null);
  if (copyTool && patches && brief && design2) {
    patches.accepted = [...(patches.accepted || []).filter((a) => a.finding !== 'app'), ...all];
    writeJson(join(rdir, 'patches.json'), patches);
    const rep = copyTool.bounce(brief, design2, patches, readJson(join(rdir, 'siblings.json'), null));
    writeJson(join(rdir, 'report.json'), rep);
    setEmail(slug, id, { copyVerdict: rep.verdict, copyBlocking: rep.blocking, copyFindings: copyTool.findings(rep).length });
  }
  return all;
}

export async function setEvidence(slug, id, ev) {
  const dir = emailDir(slug, id);
  const file = join(dir, 'evidence.json');
  writeJson(file, { ...(readJson(file, {}) || {}), ...ev, at: now() });
  if (tokenOf('figma') && existsSync(join(dir, 'build.json'))) {
    const { preflight } = await tool('preflight');
    const out = await preflight(slug, id);
    if (!out.skipped) setEmail(slug, id, { verdict: out.verdict });
    return out;
  }
  // no token: work the verdict out from the agent's own preflight.json
  const pf = readJson(join(dir, 'preflight.json'), null);
  if (pf) {
    const e = readJson(file, {});
    const hard = (pf.checks || []).some((c) => c.result === 'FAIL') || (pf.blockers || []).length;
    pf.evidence = { links: !!e.links, html: !!e.html };
    pf.verdict = hard ? 'NOT READY' : !(e.links && e.html) ? 'UNVERIFIED' : (pf.substitutions || []).length ? 'READY WITH SUBSTITUTIONS' : 'READY';
    writeJson(join(dir, 'preflight.json'), pf);
    setEmail(slug, id, { verdict: pf.verdict });
    return pf;
  }
  return null;
}

// ---- notifications (Mac: Notification Center; elsewhere the app's own toast) ------------------------------------------------
function notify(job) {
  if (!loadSettings().notifications) return;
  const ok = job.status === 'done';
  const title = ok ? `Email Studio · ${job.title} ✓` : `Email Studio · ${job.title} ${job.status}`;
  const body = ok ? (job.result?.summary || 'Done').slice(0, 180) : (job.error || '').slice(0, 180);
  bus.emit('notify', { title, body, ok });
  if (platform() === 'darwin') execFile('osascript', ['-e', `display notification ${JSON.stringify(body)} with title ${JSON.stringify(title)}`], () => {});
}

export function recentFeed() {
  return feed;
}
