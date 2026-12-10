// Workflows: recipes you install once, change as you like, and run from a form, the chat, a schedule or a link.
// A recipe is a list of steps; each step is done by the app (plain code: read a website, gather pictures, wait), by you
// (Pomelli in the browser, picking pictures, an OK), or by Claude (a chat turn you can open and follow). The run waits at
// your steps and goes on by itself after the others.
//
//   app/workflows/<id>.json              the library that ships with the app
//   studio/workflows/installed/<id>.json your copy: every word, step, trigger and detail is yours to change
//   studio/workflows/runs/<run>.json     every run, step by step, with what each step left
//
// Live: a change you save reaches the runs that are going. Steps not started yet take the new version; the step that is
// running keeps its place, and a Claude step that is working gets your changed instructions as a follow-up in its chat.
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { APP_DIR, STUDIO_DIR } from './paths.mjs';
import { readJson, writeJson } from './store.mjs';

const LIB = join(APP_DIR, 'workflows');
const MINE = join(STUDIO_DIR, 'workflows', 'installed');
const RUNS = join(STUDIO_DIR, 'workflows', 'runs');
const SAFE = /^[a-z0-9-]{1,50}$/;
const STEP_ID = /^[a-z0-9-]{1,40}$/;
const INPUT_KEY = /^[a-z][a-z0-9_]{0,30}$/;
const COMMAND = /^\/[a-z0-9-]{2,20}$/;

// every kind of step, who does it, and what it needs: the editor's "Add a step" menu is this list
export const KINDS = {
  lead: { who: 'app', name: 'File the lead', about: 'Reads the website and files the lead in a workspace. Needs the "url" field.', lead: true },
  brand: { who: 'app', name: 'Brand basics', about: 'Logo, colours, type, products, prices and story from the website (your browser reads it when the site blocks bots).', lead: true },
  board: { who: 'app', name: 'Gather pictures', about: 'The website’s pictures on the lead’s board, each with where it came from.', lead: true },
  refs: { who: 'claude', name: 'References by Claude', about: 'Socials, competitors, lookalike sites, Pinterest and Really Good Emails onto the board.', lead: true },
  mine: { who: 'you', name: 'Your pictures and links', about: 'The run waits while you add your own to the board.', lead: true },
  pomelli: { who: 'you', name: 'Pomelli images', about: 'Copies a brief, opens Pomelli and watches Downloads for the images.', lead: true },
  pick: { who: 'you', name: 'Pick pictures', about: 'You choose which board pictures go in the emails.', lead: true },
  make: { who: 'claude', name: 'Plan the emails, ads and pitch', about: 'Claude plans the emails (built on your go), ad concepts and the pitch.', lead: true },
  claude: { who: 'claude', name: 'Plan the emails', about: 'Claude plans the lead’s emails from what was filed.', lead: true },
  doc: { who: 'app', name: 'The lead doc', about: 'One doc with the brand, references, ads, emails and the pitch.', lead: true },
  pinterest: { who: 'app', name: 'Folder for Pinterest', about: 'Opens the board’s folder so you can drag the pictures to Pinterest.', lead: true },
  ask: { who: 'claude', name: 'Ask Claude', about: 'Any task in your own words. Claude does it in a chat you can open, with the run’s details in hand.' },
  check: { who: 'you', name: 'Your OK', about: 'A checkpoint: the run waits until you say carry on.' },
  delay: { who: 'app', name: 'Wait', about: 'Waits some hours, or until a date and time, then goes on by itself.' },
  notify: { who: 'app', name: 'Tell me', about: 'A notice in the app (and on your desktop when the app is in the background).' },
};
export const WHO = Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.who]));
const CLAUDE_KINDS = new Set(Object.keys(KINDS).filter((k) => KINDS[k].who === 'claude'));
const PENDING = new Set(['queued', 'running']);
const LIVE = new Set(['running', 'waiting', 'scheduled']);
const DETAIL_KEYS = ['goal', 'due', 'priority', 'language', 'tone', 'audience', 'notes'];
const INPUT_KINDS = new Set(['url', 'text', 'long', 'brand', 'date', 'choice']);
let D = null;

const now = () => new Date().toISOString();
const str = (v, n = 200) => String(v ?? '').replace(/\r/g, '').slice(0, n);
const clip = (v, n = 4000) => str(v, n).trim();

export function initWorkflows(deps) {
  D = deps;
  // a Claude step is done when its chat turn is (unless you changed its instructions meanwhile: then it gets them first)
  D.bus.on('chat', (e) => {
    if (e?.kind !== 'done') return;
    for (const r of activeRuns()) {
      const s = r.steps[r.at];
      if (!(CLAUDE_KINDS.has(s?.kind) && s.state === 'running' && s.chat === e.id)) continue;
      if (s.followUp) {
        const text = fill(s.followUp, r);
        delete s.followUp;
        try {
          D.sendChat({ id: s.chat, text: `The workflow changed while you worked. Apply this now:\n${text}`, lead: false, auto: true });
          s.note = 'Claude is applying your change';
          save(r);
          continue;
        } catch {}
      }
      finish(r, { note: s.kind === 'refs' ? refsNote(r) : 'Claude finished: open the chat to see what it did.' });
      advance(r);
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
  // Pomelli and the browser capture close their steps when what was asked for is in
  D.bus.on('inspo', (e) => {
    for (const r of activeRuns()) {
      const s = r.steps[r.at];
      if (s?.kind === 'brand' && s.state === 'waiting' && r.ctx.ws === e?.ws && r.ctx.lead === e?.lead && D.readCard(r.ctx.ws, r.ctx.lead)?.captured) {
        finish(r, { note: brandNote(r) });
        if (r.state !== 'done') r.state = 'running';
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
  // the clock: runs set for later, waits that are over, and schedules
  const t = setInterval(tick, 30_000);
  t.unref?.();
  setTimeout(tick, 3000).unref?.();
}

// ---- a recipe, cleaned: whatever comes in (the library, an old copy, the editor), this is its shape --------------------------
function normalize(w) {
  const t = w.trigger || {};
  const sched = t.schedule || {};
  return {
    id: w.id,
    name: clip(w.name, 80) || 'Untitled workflow',
    summary: clip(w.summary, 600),
    art: w.art || 'flow',
    for: w.for || ((w.steps || []).some((s) => KINDS[s?.kind]?.lead) ? 'lead' : 'any'),
    uses: Array.isArray(w.uses) ? w.uses.slice(0, 8) : [],
    version: Number(w.version) || 1,
    updatedAt: w.updatedAt || w.installedAt || null,
    installedAt: w.installedAt || null,
    from: w.from || null,
    details: Object.fromEntries(DETAIL_KEYS.map((k) => [k, clip(w.details?.[k], k === 'notes' || k === 'goal' ? 2000 : 120)])),
    trigger: {
      manual: t.manual !== false,
      chat: { on: !!t.chat?.on, command: COMMAND.test(t.chat?.command || '') ? t.chat.command : '', url: t.chat?.url !== false },
      schedule: { on: !!sched.on, every: ['day', 'weekdays', 'week', 'hours'].includes(sched.every) ? sched.every : 'day', day: Math.min(6, Math.max(0, Number(sched.day ?? 1))), time: /^\d{2}:\d{2}$/.test(sched.time || '') ? sched.time : '09:00', hours: Math.min(168, Math.max(1, Number(sched.hours) || 24)), inputs: obj(sched.inputs), last: sched.last || null },
      webhook: { on: !!t.webhook?.on, token: /^[a-f0-9]{16,40}$/.test(t.webhook?.token || '') ? t.webhook.token : '' },
    },
    notify: { waiting: w.notify?.waiting !== false, done: w.notify?.done !== false, failed: w.notify?.failed !== false },
    inputs: (Array.isArray(w.inputs) ? w.inputs : []).filter((i) => INPUT_KEY.test(i?.key || '')).slice(0, 12).map((i) => ({
      key: i.key, label: clip(i.label, 100) || i.key, kind: INPUT_KINDS.has(i.kind) ? i.kind : 'text', required: !!i.required,
      default: clip(i.default, 400), help: clip(i.help, 200), options: Array.isArray(i.options) ? i.options.map((o) => clip(o, 60)).filter(Boolean).slice(0, 12) : [],
    })),
    steps: (Array.isArray(w.steps) ? w.steps : []).filter((s) => KINDS[s?.kind] && STEP_ID.test(s.id || '')).slice(0, 30).map((s) => ({
      id: s.id, kind: s.kind, label: clip(s.label, 160) || KINDS[s.kind].name, off: !!s.off && s.kind !== 'lead',
      settings: obj(s.settings), instructions: clip(s.instructions, 4000),
      approve: !!s.approve, onFail: ['stop', 'skip', 'retry'].includes(s.onFail) ? s.onFail : 'stop', retries: Math.min(5, Math.max(1, Number(s.retries) || 2)),
    })),
  };
}
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

// ---- the library and your copies ---------------------------------------------------------------------------------------------
const readDir = (d) => (existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => readJson(join(d, f), null)).filter((w) => w?.id && SAFE.test(w.id)).map((w) => (d === MINE ? migrate(w) : w)) : []);
// a copy installed before triggers and details existed takes the library's (the chat command, the details to fill in)
function migrate(w) {
  if (w.trigger && w.details) return w;
  const lib = readJson(join(LIB, `${w.from || w.id}.json`), null);
  return lib ? { ...w, trigger: w.trigger || lib.trigger, details: w.details || lib.details, inputs: w.trigger ? w.inputs : lib.inputs || w.inputs } : w;
}
const mineFile = (id) => join(MINE, `${id}.json`);
export function readMine(id) {
  const w = SAFE.test(String(id)) ? readJson(mineFile(id), null) : null;
  return w ? normalize(migrate(w)) : null;
}
const withWho = (w) => ({ ...w, steps: w.steps.map((s) => ({ ...s, who: WHO[s.kind] || 'app' })) });
export function library() {
  const mine = readDir(MINE).map(normalize);
  const lib = readDir(LIB).map(normalize);
  return {
    library: lib.map((w) => ({ ...withWho(w), installed: mine.some((m) => m.id === w.id) })),
    installed: mine.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).map((w) => ({ ...withWho(w), fromLibrary: lib.some((x) => x.id === (w.from || w.id)) })),
    runs: listRuns().slice(0, 12),
    kinds: KINDS,
  };
}
export function install(id) {
  if (!SAFE.test(String(id))) throw new Error('Bad workflow.');
  const w = readJson(join(LIB, `${id}.json`), null);
  if (!w) throw new Error(`No workflow "${id}" in the library.`);
  mkdirSync(MINE, { recursive: true });
  writeJson(mineFile(id), normalize({ ...w, from: id, installedAt: now(), updatedAt: now(), trigger: { ...w.trigger } }));
  changed(id);
  return library();
}
export function uninstall(id) {
  if (!SAFE.test(String(id))) throw new Error('Bad workflow.');
  rmSync(mineFile(id), { force: true });
  changed(id);
  return library();
}
// a new one of your own: blank, or a copy of one you have
export function create({ copyOf = null, name = '' } = {}) {
  const base = copyOf ? readMine(copyOf) || normalize(readJson(join(LIB, `${copyOf}.json`), null) || {}) : null;
  if (copyOf && !base?.steps) throw new Error('Nothing to copy.');
  const slug = String(name || base?.name || 'my-workflow').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 36) || 'workflow';
  let id = slug, n = 2;
  while (existsSync(mineFile(id)) || existsSync(join(LIB, `${id}.json`))) id = `${slug}-${n++}`;
  const w = base
    ? { ...base, id, name: name || `${base.name} (copy)`, from: base.from || copyOf, version: 1, trigger: { ...base.trigger, chat: { ...base.trigger.chat, on: false }, schedule: { ...base.trigger.schedule, on: false, last: null }, webhook: { on: false, token: '' } } }
    : { id, name: name || 'New workflow', summary: '', art: 'flow', inputs: [{ key: 'url', label: 'Website', kind: 'url', required: false }], steps: [{ id: 'ask-1', kind: 'ask', label: 'Ask Claude', instructions: '' }] };
  mkdirSync(MINE, { recursive: true });
  writeJson(mineFile(id), normalize({ ...w, installedAt: now(), updatedAt: now() }));
  changed(id);
  return { ...library(), created: id };
}
// back to the library's version (your runs stay)
export function reset(id) {
  const mine = readMine(id);
  if (!mine) throw new Error('Install it first.');
  const lib = readJson(join(LIB, `${mine.from || id}.json`), null);
  if (!lib) throw new Error('This one is yours alone: there is no library version to go back to.');
  writeJson(mineFile(id), normalize({ ...lib, id, from: mine.from || id, installedAt: mine.installedAt, updatedAt: now(), version: mine.version + 1, trigger: mine.trigger }));
  changed(id);
  return library();
}
// the old "Change steps" (steps on and off, a few numbers): kept so older windows still save
export function tune(id, { off = [], settings = {} } = {}) {
  const w = readMine(id);
  if (!w) throw new Error('Install it first.');
  w.steps = w.steps.map((s) => ({ ...s, off: off.includes(s.id) && s.kind !== 'lead', settings: { ...s.settings, ...(settings[s.id] || {}) } }));
  return saveDef(id, w);
}
// the editor saves the whole recipe; the version goes up and the runs that are going take it
export function saveDef(id, body) {
  const old = readMine(id);
  if (!old) throw new Error('Install it first.');
  const w = normalize({ ...old, ...body, id, from: old.from, installedAt: old.installedAt });
  if (!w.steps.length) throw new Error('A workflow needs at least one step.');
  const ids = new Set();
  for (const s of w.steps) { if (ids.has(s.id)) throw new Error(`Two steps share the id "${s.id}".`); ids.add(s.id); }
  const keys = new Set();
  for (const i of w.inputs) { if (keys.has(i.key)) throw new Error(`Two fields share the key "${i.key}".`); keys.add(i.key); }
  if (w.trigger.chat.on && !w.trigger.chat.command) throw new Error('The chat command needs a name like /lead.');
  if (w.trigger.chat.on) {
    const taken = readDir(MINE).map(normalize).find((x) => x.id !== id && x.trigger.chat.on && x.trigger.chat.command === w.trigger.chat.command);
    if (taken) throw new Error(`${w.trigger.chat.command} already starts “${taken.name}”.`);
  }
  if (w.trigger.webhook.on && !w.trigger.webhook.token) w.trigger.webhook.token = randomBytes(12).toString('hex');
  // a schedule you just changed starts counting from now
  if (JSON.stringify({ ...w.trigger.schedule, last: 0 }) !== JSON.stringify({ ...old.trigger.schedule, last: 0 })) w.trigger.schedule.last = due(w.trigger.schedule) ? slotKey(new Date(), w.trigger.schedule) : null;
  w.version = old.version + 1;
  w.updatedAt = now();
  writeJson(mineFile(id), w);
  const live = syncRuns(w);
  changed(id);
  return { ...library(), saved: { id, version: w.version, live } };
}
const changed = (id) => D?.bus.emit('workflow', { kind: 'def', id });

// ---- runs --------------------------------------------------------------------------------------------------------------------
const runFile = (id) => join(RUNS, `${id}.json`);
const save = (r) => { mkdirSync(RUNS, { recursive: true }); r.updatedAt = now(); writeJson(runFile(r.id), r); D?.bus.emit('workflow', { id: r.id, state: r.state, at: r.at, chat: r.chat || null }); return r; };
export function listRuns() {
  return existsSync(RUNS) ? readdirSync(RUNS).filter((f) => f.endsWith('.json')).map((f) => readJson(join(RUNS, f), null)).filter(Boolean).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt))) : [];
}
const activeRuns = () => listRuns().filter((r) => r.state === 'running' || r.state === 'waiting');
export function getRun(id) {
  const r = /^w[a-z0-9]+$/.test(String(id)) ? readJson(runFile(id), null) : null;
  if (!r) throw new Error('No such run.');
  return r;
}
const mkStep = (s) => ({ id: s.id, kind: s.kind, label: s.label, who: WHO[s.kind] || 'app', settings: s.settings || {}, instructions: s.instructions || '', approve: !!s.approve, onFail: s.onFail || 'stop', retries: s.retries || 2, state: 'todo' });

// how: 'manual' | 'chat' | 'schedule' | 'webhook'; at: an ISO time to start later; chat: the chat that started it (the run's
// card goes there, and its Claude steps answer there)
export async function startRun(id, inputs = {}, { how = 'manual', at = null, details = null, chat = null } = {}) {
  const w = readMine(id);
  if (!w) throw new Error('Install the workflow first.');
  const ins = {};
  for (const i of w.inputs) {
    const v = clip(inputs[i.key] ?? i.default ?? '', i.kind === 'long' ? 4000 : 600);
    if (i.required && !v) throw new Error(`${i.label}: needed.`);
    if (v) ins[i.key] = v;
  }
  for (const [k, v] of Object.entries(obj(inputs))) if (!(k in ins) && INPUT_KEY.test(k) && v) ins[k] = clip(v, 600); // a field the form no longer has, kept
  if (ins.url && !/^https?:\/\//i.test(ins.url)) ins.url = `https://${ins.url.trim()}`;
  const when = at ? new Date(at) : null;
  if (when && Number.isNaN(when.getTime())) throw new Error('That start time is not a date.');
  const r = {
    id: `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, workflow: w.id, name: w.name, version: w.version, inputs: ins,
    details: { ...w.details, ...Object.fromEntries(Object.entries(obj(details)).filter(([k]) => DETAIL_KEYS.includes(k)).map(([k, v]) => [k, clip(v, 2000)])) },
    how, chat: chat || null, state: when && when > new Date() ? 'scheduled' : 'running', startAt: when && when > new Date() ? when.toISOString() : null, at: 0,
    startedAt: now(), ctx: {}, notify: w.notify,
    steps: w.steps.filter((s) => !s.off).map(mkStep),
  };
  // the run's card goes in the chat it came from (or a new one when that chat is busy), and its Claude steps answer there
  if (r.chat) { try { D.cardChat?.({ id: r.chat, workflow: r.id }); } catch { r.chat = null; } }
  if (!r.chat && how === 'chat') { try { r.chat = D.cardChat?.({ title: `${w.name}${ins.url ? ` · ${ins.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '')}` : ''}`, workflow: r.id })?.id || null; } catch {} }
  save(r);
  if (r.state === 'running') await go(r);
  return getRun(r.id);
}

// your saved change, into the runs that are going: steps not started take the new version; the one at work keeps its place
function syncRuns(w) {
  let n = 0;
  for (const r of listRuns().filter((x) => x.workflow === w.id && LIVE.has(x.state))) {
    const cur = r.steps[r.at];
    const started = cur && cur.state !== 'todo';
    const keep = r.steps.slice(0, r.at + (started ? 1 : 0));
    const had = new Set(keep.map((s) => s.id));
    if (started) {
      const def = w.steps.find((s) => s.id === cur.id);
      if (def) {
        if (CLAUDE_KINDS.has(cur.kind) && cur.state === 'running' && cur.chat && def.instructions && def.instructions !== cur.instructions) cur.followUp = def.instructions;
        Object.assign(cur, { label: def.label, instructions: def.instructions, onFail: def.onFail, retries: def.retries });
      }
    }
    r.steps = [...keep, ...w.steps.filter((s) => !s.off && !had.has(s.id)).map(mkStep)];
    r.name = w.name;
    r.version = w.version;
    r.edits = (r.edits || 0) + 1;
    if (r.at >= r.steps.length && r.state !== 'scheduled') { r.state = 'done'; r.endedAt = now(); }
    save(r);
    n++;
    if (r.state === 'running' && !started) advance(r);
  }
  return n;
}

function finish(r, patch = {}) {
  const s = r.steps[r.at];
  Object.assign(s, { state: 'done', endedAt: now() }, patch);
  r.at++;
  if (r.at >= r.steps.length) { r.state = 'done'; r.endedAt = now(); tell(r, 'done'); }
  save(r);
}
function fail(r, e) {
  const s = r.steps[r.at];
  const msg = e.message || String(e);
  s.tries = (s.tries || 0) + 1;
  if (s.onFail === 'retry' && s.tries < s.retries) { Object.assign(s, { state: 'todo', note: `Failed (${msg}); trying again, ${s.tries + 1} of ${s.retries}` }); save(r); return 'again'; }
  if (s.onFail === 'skip') {
    Object.assign(s, { state: 'skipped', error: msg, note: 'Failed, skipped as you set it', endedAt: now() });
    r.at++;
    if (r.at >= r.steps.length) { r.state = 'done'; r.endedAt = now(); tell(r, 'done'); }
    save(r);
    return 'skip';
  }
  Object.assign(s, { state: 'failed', error: msg, endedAt: now() });
  r.state = 'failed';
  save(r);
  tell(r, 'failed');
  return 'stop';
}
function wait(r, s, note) {
  s.state = 'waiting';
  s.note = note;
  r.state = 'waiting';
  save(r);
  tell(r, 'waiting');
}
function tell(r, what) {
  if (!r.notify?.[what]) return;
  const s = r.steps[Math.min(r.at, r.steps.length - 1)];
  const who = r.ctx?.name ? ` · ${r.ctx.name}` : '';
  D?.bus.emit('notify', { ok: what !== 'failed', title: what === 'done' ? `${r.name}${who}: done` : what === 'failed' ? `${r.name}${who}: a step failed` : `${r.name}${who} needs you`, body: what === 'done' ? `${r.steps.filter((x) => x.state === 'done').length} steps done` : `${s?.label || ''}${s?.error ? `: ${s.error}` : ''}` });
}

// run the steps the app can do, until one needs you or Claude
async function advance(r) {
  while (r.state === 'running' && r.at < r.steps.length) {
    const s = r.steps[r.at];
    // a step you asked to OK first
    if (s.approve && !s.approved) { s.startedAt = now(); wait(r, s, 'Waiting for your OK before this step starts'); s.gate = true; save(r); return; }
    s.startedAt ||= now();
    s.state = s.who === 'you' ? 'waiting' : 'running';
    r.state = s.who === 'you' ? 'waiting' : 'running';
    save(r);
    try {
      const out = await runStep(r, s);
      if (out === 'hold') { if (r.state === 'waiting') tell(r, 'waiting'); return; }
    } catch (e) {
      const how = fail(r, e);
      if (how === 'stop') return;
    }
  }
}

async function runStep(r, s) {
  const ctx = r.ctx;
  const needLead = () => { if (!ctx.ws) throw new Error('This step needs a lead: put "File the lead" before it.'); };
  switch (s.kind) {
    case 'lead': {
      if (!r.inputs.url) throw new Error('This step needs the lead’s website (a field with the key "url").');
      const site = await D.readLead(r.inputs.url);
      if (site?.error && !(s.settings.blocked === 'browser' && D.isBlocked(site))) throw new Error(`${site.error} Check the address and try the step again.`);
      const settings = { ...s.settings, from: r.inputs.from || s.settings.from || 'closest' };
      const out = await D.startLead({ url: r.inputs.url, settings, text: leadText(r) });
      r.ctx = { ws: out.workspace.slug, wsName: out.workspace.name, lead: out.prospect.slug, name: out.prospect.name, display: out.display, hidden: out.hidden };
      finish(r, { note: `${out.prospect.name} filed in ${out.workspace.name}` });
      return;
    }
    case 'board': {
      needLead();
      const b = await D.gatherBoard(ctx.ws, ctx.lead, { readLead: D.readLead });
      finish(r, { note: `${b.items.length} pictures on the board (${b.items.filter((x) => x.pick).length} chosen)` });
      return;
    }
    case 'pomelli': {
      needLead();
      const count = Number(s.settings.count) || 6;
      s.brief = D.pomelliBrief(ctx.ws, ctx.lead, { count, idea: r.inputs.idea || '' });
      s.note = `Waiting for ${count} images from Pomelli`;
      save(r);
      return 'hold';
    }
    case 'pick': {
      needLead();
      const b = D.boardSummary(ctx.ws, ctx.lead);
      s.note = b ? `${b.picked} of ${b.items} pictures chosen` : 'Open the board and pick';
      save(r);
      return 'hold';
    }
    case 'claude': {
      needLead();
      const b = D.boardSummary(ctx.ws, ctx.lead);
      const extra = b?.picked ? `\n- The lead's board has ${b.picked} pictures picked for the emails (the builds get them as "lead-…" files in assets/). Plan the emails around them; name in each brief which picture goes where.` : '';
      chatStep(r, s, { text: ctx.display, hidden: `${ctx.hidden}${extra}${contextBlock(r, s)}` }, 'Claude is working in a chat');
      return 'hold';
    }
    case 'brand': {
      needLead();
      const card = D.readCard(ctx.ws, ctx.lead);
      if (!card?.captured && D.isBlocked(card)) {
        const cap = D.startCapture(ctx.ws, ctx.lead);
        s.capture = { site: cap.site, file: cap.file };
        wait(r, s, `${card.host} blocks automated readers: read it in your browser (copy the capture script, run it on the site)`);
        return 'hold';
      }
      if (!card?.captured) await D.gatherBoard(ctx.ws, ctx.lead, { readLead: D.readLead });
      finish(r, { note: brandNote(r) });
      return;
    }
    case 'refs': {
      needLead();
      chatStep(r, s, { text: `Gather references for ${ctx.name}: its socials, competitors, lookalike sites, Pinterest and email references, onto its board.`, hidden: `${refsPrompt(r)}${contextBlock(r, s)}` }, 'Claude is gathering references in a chat');
      return 'hold';
    }
    case 'mine': {
      needLead();
      const b = D.boardSummary(ctx.ws, ctx.lead);
      s.note = `${b?.items || 0} on the board: add your own pictures and links, then carry on`;
      save(r);
      return 'hold';
    }
    case 'make': {
      needLead();
      const out = await D.startLead({ url: r.inputs.url, settings: { ...s.settings, workspace: ctx.ws, from: r.inputs.from || s.settings.from || 'closest', name: ctx.name }, text: leadText(r) });
      const b = D.boardSummary(ctx.ws, ctx.lead);
      chatStep(r, s, { text: out.display, hidden: `${out.hidden}${b?.picked ? `\n- The lead's board has ${b.picked} pictures picked for the emails (the builds get them as "lead-…" files in assets/). Plan the emails around them; name in each brief which picture goes where.` : ''}${docPrompt(r)}${contextBlock(r, s)}` }, 'Claude is planning in a chat');
      return 'hold';
    }
    case 'doc': {
      needLead();
      const ids = D.leadEmails(ctx.ws, ctx.lead).map((x) => x.id);
      const waiting = D.jobs().filter((j) => j.brand === ctx.ws && ids.includes(j.target) && PENDING.has(j.status) && ['build', 'remix'].includes(j.type));
      if (waiting.length && !s.now) { s.note = `Waiting for ${waiting.length} build${waiting.length > 1 ? 's' : ''} to finish (or make the doc now)`; save(r); return 'hold'; }
      const doc = D.buildLeadDoc(ctx.ws, ctx.lead, { run: r });
      ctx.doc = doc.url;
      finish(r, { note: `The lead doc: ${doc.built} of ${doc.emails} email${doc.emails === 1 ? '' : 's'} built, ${doc.ads} ad concepts, ${doc.pictures} pictures and links${doc.built < doc.emails ? '. It is made again by itself when a build finishes.' : ''}`, doc: doc.url });
      return;
    }
    case 'pinterest': {
      needLead();
      if (s.settings.open) D.openFolder(ctx.ws, ctx.lead);
      finish(r, { note: 'The board’s folder holds every picture: drag them onto a Pinterest board' });
      return;
    }
    case 'ask': {
      if (!s.instructions.trim()) throw new Error('This step has no instructions yet: write what Claude should do, then try again.');
      chatStep(r, s, { text: s.label, hidden: contextBlock(r, s, true) }, 'Claude is working in a chat');
      return 'hold';
    }
    case 'check': {
      wait(r, s, fill(s.instructions, r) || 'Look it over, then carry on');
      return 'hold';
    }
    case 'delay': {
      const until = s.settings.until ? new Date(s.settings.until) : new Date(Date.now() + (Number(s.settings.hours) || 1) * 3600_000);
      if (Number.isNaN(until.getTime())) throw new Error('The wait has no valid date.');
      if (until <= new Date()) { finish(r, { note: 'The wait was already over' }); return; }
      s.until = until.toISOString();
      s.state = 'running';
      s.note = `Goes on by itself at ${until.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
      save(r);
      return 'hold';
    }
    case 'notify': {
      D.bus.emit('notify', { ok: true, title: s.label, body: fill(s.instructions, r) });
      finish(r, { note: 'Told you' });
      return;
    }
    default:
      finish(r, { note: 'Nothing to do' });
  }
}

// a Claude step: in the run's chat when it has one (the chat it was started from) and it is free, else in a chat of its own
function chatStep(r, s, { text, hidden }, note) {
  let c = null;
  if (r.chat) { try { c = D.sendChat({ id: r.chat, text, hidden, lead: false, auto: true }); } catch { c = null; } }
  if (!c) c = D.sendChat({ text, hidden, lead: false, auto: true });
  Object.assign(s, { chat: c.id, note });
  save(r);
}
const leadText = (r) => [r.inputs.idea ? `Idea: ${r.inputs.idea}` : '', r.details?.goal ? `Goal: ${r.details.goal}` : ''].filter(Boolean).join('\n');
const fill = (t, r) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => r.inputs?.[k] ?? r.details?.[k] ?? r.ctx?.[k] ?? m);

// what every Claude step is told about the run: your details, the form, the lead, and your words for this step
function contextBlock(r, s, own = false) {
  const det = Object.entries(r.details || {}).filter(([, v]) => v).map(([k, v]) => `- ${{ goal: 'Goal', due: 'Due', priority: 'Priority', language: 'Language', tone: 'Tone', audience: 'Audience', notes: 'Notes' }[k]}: ${v}`);
  const ins = Object.entries(r.inputs || {}).filter(([, v]) => v).map(([k, v]) => `- ${k}: ${v}`);
  const i = r.steps.indexOf(s) + 1;
  return `

WORKFLOW "${r.name}" (run ${r.id}), step ${i} of ${r.steps.length}: "${s.label}". This runs by itself inside a workflow: do not ask the person anything; do the work and answer short.${det.length ? `\nThe person's details for this run (they come first: follow them):\n${det.join('\n')}` : ''}${ins.length ? `\nWhat the run was started with:\n${ins.join('\n')}` : ''}${r.ctx?.lead ? `\nThe lead: ${r.ctx.name} · brand card brands/${r.ctx.ws}/prospects/${r.ctx.lead}.json, board GET /api/inspo/${r.ctx.ws}/${r.ctx.lead}.` : ''}${s.instructions ? `\n${own ? 'Your task' : 'The person’s own instructions for this step (follow them on top of the above)'}:\n${fill(s.instructions, r)}` : ''}`;
}

// ---- the clock -------------------------------------------------------------------------------------------------------------
function slotKey(d, sc) {
  const p = (n) => String(n).padStart(2, '0');
  if (sc.every === 'hours') return String(Math.floor(d.getTime() / (sc.hours * 3600_000)));
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${sc.time}`;
}
function due(sc, d = new Date()) {
  if (sc.every === 'hours') return true;
  const [hh, mm] = sc.time.split(':').map(Number);
  if (d.getHours() * 60 + d.getMinutes() < hh * 60 + mm) return false;
  if (sc.every === 'weekdays' && [0, 6].includes(d.getDay())) return false;
  if (sc.every === 'week' && d.getDay() !== sc.day) return false;
  return true;
}
// when a scheduled one runs next, for the editor
export function nextRun(sc, from = new Date()) {
  if (!sc?.on) return null;
  if (sc.every === 'hours') return new Date((Math.floor(from.getTime() / (sc.hours * 3600_000)) + 1) * sc.hours * 3600_000).toISOString();
  const [hh, mm] = sc.time.split(':').map(Number);
  for (let i = 0; i < 9; i++) {
    const d = new Date(from); d.setDate(d.getDate() + i); d.setHours(hh, mm, 0, 0);
    if (d <= from) continue;
    if (sc.every === 'weekdays' && [0, 6].includes(d.getDay())) continue;
    if (sc.every === 'week' && d.getDay() !== sc.day) continue;
    return d.toISOString();
  }
  return null;
}
async function tick() {
  const t = new Date();
  for (const r of listRuns()) {
    // a run set for later
    if (r.state === 'scheduled' && r.startAt && new Date(r.startAt) <= t) { r.state = 'running'; r.startAt = null; save(r); advance(r); continue; }
    // a wait that is over
    const s = r.steps[r.at];
    if (r.state === 'running' && s?.kind === 'delay' && s.until && new Date(s.until) <= t) { delete s.until; finish(r, { note: 'Waited' }); advance(r); }
  }
  for (const w of readDir(MINE).map(normalize)) {
    const sc = w.trigger.schedule;
    if (!sc.on || !due(sc, t)) continue;
    const key = slotKey(t, sc);
    if (sc.last === key) continue;
    const raw = readJson(mineFile(w.id), null);
    raw.trigger = { ...raw.trigger, schedule: { ...sc, last: key } };
    writeJson(mineFile(w.id), raw);
    try { await startRun(w.id, sc.inputs, { how: 'schedule' }); }
    catch (e) { D?.bus.emit('notify', { ok: false, title: `${w.name}: the scheduled run could not start`, body: e.message }); }
  }
}

// a run started from outside: POST /api/workflows/<id>/hook/<token> with the form's fields as JSON
export function hook(id, token, inputs) {
  const w = readMine(id);
  if (!w?.trigger.webhook.on || !token || token !== w.trigger.webhook.token) throw Object.assign(new Error('No such link.'), { status: 404 });
  return startRun(id, inputs, { how: 'webhook' });
}
// the chat: "/lead brand.com make it about the summer sale" → the workflow whose command it is, with the website and the rest
export function chatCommands() {
  return readDir(MINE).map(normalize).filter((w) => w.trigger.chat.on && w.trigger.chat.command).map((w) => ({ id: w.id, command: w.trigger.chat.command, name: w.name, summary: w.summary, inputs: w.inputs, details: w.details }));
}
export function startFromChat({ text, chat = null, inputs = {}, details = null }) {
  const [cmd, ...rest] = String(text || '').trim().split(/\s+/);
  const w = readDir(MINE).map(normalize).find((x) => x.trigger.chat.on && x.trigger.chat.command === cmd);
  if (!w) throw new Error(`No workflow answers ${cmd}.`);
  const words = rest.join(' ');
  const ins = { ...inputs };
  const url = words.match(/(?:https?:\/\/)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/\S*)?/i)?.[0];
  if (url && w.inputs.some((i) => i.key === 'url') && !ins.url) ins.url = url;
  const left = url ? words.replace(url, '').trim() : words;
  const free = w.inputs.find((i) => ['idea', 'notes', 'brief'].includes(i.key)) || w.inputs.find((i) => i.kind === 'text' && i.key !== 'url' && !ins[i.key]);
  if (left && free && !ins[free.key]) ins[free.key] = left;
  return startRun(w.id, ins, { how: 'chat', chat, details });
}

// the answer to a button shows the next step under way (a slow step, like reading a website, goes on after the answer)
const go = (r) => Promise.race([advance(r), new Promise((ok) => setTimeout(ok, 1500))]);
// what you do on a run: carry on after your step, skip it, start Pomelli, stop the run, start it now
export async function runAction(id, action) {
  const r = getRun(id);
  const s = r.steps[r.at];
  if (action === 'stop') {
    if (s?.kind === 'pomelli' && r.ctx.ws) D.stopWatch(r.ctx.ws, r.ctx.lead);
    r.state = 'stopped';
    if (s && s.state !== 'done') s.state = 'skipped';
    return save(r);
  }
  if (action === 'start' && r.state === 'scheduled') { r.state = 'running'; r.startAt = null; save(r); await go(r); return getRun(id); }
  if (action === 'retry' && r.state === 'failed') { s.state = 'todo'; s.tries = 0; delete s.error; r.state = 'running'; save(r); await go(r); return getRun(id); }
  if (action === 'now' && s?.kind === 'delay') { delete s.until; finish(r, { note: 'You went on before the wait ended' }); await go(r); return getRun(id); }
  if (action === 'now' && s?.kind === 'doc') { s.now = true; r.state = 'running'; save(r); await advance(r); return getRun(id); }
  if (!s || r.state !== 'waiting') throw new Error('Nothing is waiting on you in this run.');
  // the OK you asked to give before a step
  if (s.gate && (action === 'continue' || action === 'skip')) {
    delete s.gate;
    if (action === 'continue') { s.approved = true; s.state = 'todo'; s.note = ''; r.state = 'running'; save(r); await go(r); return getRun(id); }
  }
  if (action === 'pomelli' && s.kind === 'pomelli') {
    const out = D.startPomelli(r.ctx.ws, r.ctx.lead, { count: s.settings.count, idea: r.inputs.idea || '' });
    s.watching = true;
    save(r);
    return { ...r, brief: out.brief };
  }
  if (action === 'capture' && s.kind === 'brand') return { ...r, ...D.startCapture(r.ctx.ws, r.ctx.lead) };
  if (action === 'continue' && s.kind === 'brand' && !D.readCard(r.ctx.ws, r.ctx.lead)?.captured) throw new Error('Nothing came in from your browser yet: run the capture script on the site (it saves one file to Downloads), or skip this step.');
  if (action === 'continue' || action === 'skip') {
    if (s.kind === 'pomelli' && r.ctx.ws) D.stopWatch(r.ctx.ws, r.ctx.lead);
    if (action === 'skip') { s.state = 'skipped'; s.endedAt = now(); r.at++; r.state = r.at >= r.steps.length ? 'done' : 'running'; save(r); }
    else {
      const b = r.ctx.ws ? D.boardSummary(r.ctx.ws, r.ctx.lead) : null;
      finish(r, { note: s.kind === 'pick' && b ? `${b.picked} pictures chosen` : s.kind === 'mine' && b ? `${b.items} on the board after your additions` : s.kind === 'brand' ? brandNote(r) : s.kind === 'check' ? 'You said carry on' : s.note });
      if (r.state !== 'done') r.state = 'running';
      save(r);
    }
    await go(r);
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
