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
export const WHO = { lead: 'app', board: 'app', pinterest: 'app', pomelli: 'you', pick: 'you', claude: 'claude' };
let D = null; // { bus, startLead, readLead, sendChat, gatherBoard, pomelliBrief, watchDownloads, watchState, stopWatch, openFolder, boardSummary }

export function initWorkflows(deps) {
  D = deps;
  // a Claude step is done when its chat turn is
  D.bus.on('chat', (e) => {
    if (e?.kind !== 'done') return;
    for (const r of activeRuns()) {
      const s = r.steps[r.at];
      if (s?.kind === 'claude' && s.state === 'running' && s.chat === e.id) { finish(r, { note: 'Claude finished: open the chat to see what it did.' }); advance(r); }
    }
  });
  // Pomelli: the step closes itself when the pictures asked for are in
  D.bus.on('inspo', (e) => {
    for (const r of activeRuns()) {
      const s = r.steps[r.at];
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
        if (site?.error) throw new Error(`${site.error} Check the address and try the step again.`);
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
  if (action === 'continue' || action === 'skip') {
    if (s.kind === 'pomelli' && r.ctx.ws) D.stopWatch(r.ctx.ws, r.ctx.lead);
    if (action === 'skip') { s.state = 'skipped'; r.at++; if (r.at >= r.steps.length) r.state = 'done'; else r.state = 'running'; save(r); }
    else { const b = D.boardSummary(r.ctx.ws, r.ctx.lead); finish(r, { note: s.kind === 'pick' && b ? `${b.picked} pictures chosen` : s.note }); if (r.state !== 'done') r.state = 'running'; }
    advance(r);
    return getRun(id);
  }
  throw new Error('Unknown action.');
}
