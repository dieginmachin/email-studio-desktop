// Workflows: the library of recipes, the ones you installed (with your own numbers), and every run, step by step.
// A run goes on by itself through the app's and Claude's steps and stops at yours with the one button you need.
import { showChat } from './chat.js';

const W = { X: null, root: null, data: null, open: null, form: {}, tuning: null, brands: [] };
const WHO = { app: ['The app', 'No AI, seconds'], you: ['You', 'The run waits for you'], claude: ['Claude', 'Uses your Claude plan'] };
const STATE = { todo: 'To do', running: 'Running', waiting: 'Needs you', done: 'Done', skipped: 'Skipped', failed: 'Failed', stopped: 'Stopped' };
const ART = { pitch: '✦', board: '▦', welcome: '✉', doc: '▤' };
const CLAUDE_KINDS = ['claude', 'refs', 'make'];

export function viewWorkflows(main, X) {
  W.X = X;
  main.classList.add('main-canvas');
  W.root = X.h('div', { class: 'wf' });
  main.append(W.root);
  load();
  X.api('/api/brands').then((b) => { W.brands = (Array.isArray(b) ? b : b.brands || []).filter((x) => !x.prospects); }).catch(() => {});
}
export function workflowEvent() { if (W.root?.isConnected) load(); }

async function load() {
  try { W.data = await W.X.api('/api/workflows'); } catch (e) { W.data = { error: e.message, library: [], installed: [], runs: [] }; }
  draw();
}
async function call(path, method = 'POST', body = {}) {
  try { return await W.X.api(path, { method, body }); } catch (e) { W.X.toast(e.message); return null; } finally { load(); }
}

function draw() {
  if (!W.root?.isConnected) return;
  const X = W.X, h = X.h, d = W.data || { library: [], installed: [], runs: [] };
  const notInstalled = d.library.filter((w) => !w.installed);
  X.put(W.root,
    h('header', { class: 'wf-head' },
      h('h1', {}, 'Workflows'),
      h('p', { class: 'meta' }, 'Recipes you install once and run with one form. Each step says who does it: the app (no AI), you, or Claude.')),
    d.error ? h('p', { class: 'meta' }, d.error) : null,
    d.runs.length ? h('section', { class: 'wf-sec' }, h('h2', {}, 'Runs'), h('div', { class: 'wf-runs' }, d.runs.slice(0, 6).map((r) => runCard(h, r)))) : null,
    h('section', { class: 'wf-sec' }, h('h2', {}, 'Installed'),
      d.installed.length ? h('div', { class: 'wf-grid' }, d.installed.map((w) => recipe(h, w, true)))
        : h('p', { class: 'meta wf-none' }, 'Nothing installed yet: install one from the library below.')),
    notInstalled.length ? h('section', { class: 'wf-sec' }, h('h2', {}, 'Library'), h('div', { class: 'wf-grid' }, notInstalled.map((w) => recipe(h, w, false)))) : null);
}

function steps(h, list, run = null) {
  return h('ol', { class: 'wf-steps' }, list.map((s, i) => {
    const st = run ? s.state : s.off ? 'skipped' : 'todo';
    return h('li', { class: `wf-step s-${st} w-${s.who || 'app'}${run && i === run.at && ['running', 'waiting'].includes(run.state) ? ' now' : ''}` },
      h('span', { class: 'wf-dot', 'aria-hidden': 'true' }, st === 'done' ? '✓' : st === 'failed' ? '!' : st === 'skipped' ? '–' : String(i + 1)),
      h('div', {},
        h('b', {}, s.label),
        h('span', { class: 'wf-who', title: WHO[s.who || 'app']?.[1] }, run ? `${WHO[s.who || 'app']?.[0]} · ${STATE[st] || st}` : `${WHO[s.who || 'app']?.[0]}${s.off ? ' · off' : ''}`),
        run && (s.note || s.error) ? h('p', { class: s.error ? 'bad' : 'meta' }, s.error || s.note) : null));
  }));
}

function recipe(h, w, mine) {
  const X = W.X;
  const open = W.open === w.id, tuning = W.tuning === w.id;
  const f = (W.form[w.id] ||= {});
  return h('article', { class: `wf-card${open ? ' open' : ''}` },
    h('div', { class: 'wf-top' },
      h('span', { class: 'wf-art', 'aria-hidden': 'true' }, ART[w.art] || '⟳'),
      h('div', {},
        h('h3', {}, w.name),
        h('p', {}, w.summary),
        h('div', { class: 'wf-uses' }, (w.uses || []).map((u) => h('span', { class: `chip ${u === 'claude' || u === 'builds' ? 'claude' : ''}` }, { website: 'Website', pomelli: 'Pomelli', claude: 'Claude', builds: 'Builds in Figma', browser: 'Your browser' }[u] || u))))),
    mine ? steps(h, w.steps) : h('p', { class: 'meta' }, `${w.steps.length} steps`),
    tuning ? tune(h, w) : null,
    open ? h('form', { class: 'wf-form', onsubmit: async (e) => {
      e.preventDefault();
      const r = await call(`/api/workflows/${w.id}/run`, 'POST', { inputs: f });
      if (r?.id) { W.open = null; W.form[w.id] = {}; X.toast('Running: it stops at your steps.'); }
    } },
      (w.inputs || []).map((i) => h('label', { class: 'wf-in' }, h('span', {}, i.label),
        i.kind === 'brand'
          ? h('select', { onchange: (e) => (f[i.key] = e.target.value) }, h('option', { value: '' }, 'The closest of my designs'), W.brands.map((b) => h('option', { value: b.slug, selected: f[i.key] === b.slug || null }, b.name)))
          : h('input', { type: i.kind === 'url' ? 'text' : 'text', placeholder: i.kind === 'url' ? 'brand.com' : '', required: i.required || null, value: f[i.key] || '', oninput: (e) => (f[i.key] = e.target.value) }))),
      h('div', { class: 'wf-acts' }, h('button', { type: 'button', class: 'small ghost', onclick: () => { W.open = null; draw(); } }, 'Cancel'), h('button', { class: 'small primary' }, 'Run'))) : null,
    open || tuning ? null : h('div', { class: 'wf-acts' },
      mine ? [
        h('button', { class: 'small ghost', onclick: () => { if (confirm(`Remove “${w.name}”? Its runs stay.`)) call(`/api/workflows/${w.id}`, 'DELETE'); } }, 'Remove'),
        h('button', { class: 'small ghost', onclick: () => { W.tuning = w.id; draw(); } }, 'Change steps'),
        h('button', { class: 'small primary', onclick: () => { W.open = w.id; draw(); setTimeout(() => W.root.querySelector('.wf-card.open input')?.focus(), 30); } }, 'Run…'),
      ] : h('button', { class: 'small primary', onclick: () => call(`/api/workflows/${w.id}/install`) }, 'Install')));
}

function tune(h, w) {
  const off = new Set(w.steps.filter((s) => s.off).map((s) => s.id));
  const settings = {};
  return h('div', { class: 'wf-tune' },
    w.steps.map((s) => h('label', { class: 'wf-tune-row' },
      h('input', { type: 'checkbox', checked: !s.off || null, disabled: s.kind === 'lead' || null, onchange: (e) => (e.target.checked ? off.delete(s.id) : off.add(s.id)) }),
      h('span', {}, s.label),
      s.kind === 'pomelli' ? h('select', { onchange: (e) => (settings[s.id] = { count: Number(e.target.value) }) }, [4, 5, 6, 7, 8].map((n) => h('option', { value: n, selected: Number(s.settings?.count) === n || null }, `${n} images`))) : null,
      s.kind === 'lead' && s.settings?.count ? h('select', { onchange: (e) => (settings[s.id] = { count: Number(e.target.value) }) }, [1, 2, 3, 4, 5, 6].map((n) => h('option', { value: n, selected: Number(s.settings.count) === n || null }, `${n} email${n > 1 ? 's' : ''}`))) : null)),
    h('div', { class: 'wf-acts' },
      h('button', { class: 'small ghost', onclick: () => { W.tuning = null; draw(); } }, 'Cancel'),
      h('button', { class: 'small primary', onclick: () => { W.tuning = null; call(`/api/workflows/${w.id}`, 'PUT', { off: [...off], settings }); } }, 'Save')));
}

function runCard(h, r) {
  const X = W.X;
  const s = r.steps[r.at];
  const act = (a) => call(`/api/workflows/runs/${r.id}/${a}`);
  let ask = null;
  if (r.state === 'waiting' && s?.kind === 'pomelli') ask = [
    h('button', { class: 'small primary', onclick: async () => { const out = await act('pomelli'); if (out?.brief) { try { await navigator.clipboard.writeText(out.brief); X.toast('Brief copied. Pomelli is opening: paste it there, then download the images you like.'); } catch { X.toast('Pomelli is opening. The brief is on the board.'); } } } }, s.watching ? 'Open Pomelli again' : 'Copy the brief and open Pomelli'),
    h('button', { class: 'small', onclick: () => X.openBoard?.(r.ctx.ws, r.ctx.lead) }, 'See the board'),
    h('button', { class: 'small ghost', onclick: () => act('continue') }, 'Done, carry on'),
    h('button', { class: 'small ghost', onclick: () => act('skip') }, 'Skip'),
  ];
  else if (r.state === 'waiting' && s?.kind === 'pick') ask = [
    h('button', { class: 'small primary', onclick: () => X.openBoard?.(r.ctx.ws, r.ctx.lead) }, 'Open the board and pick'),
    h('button', { class: 'small', onclick: () => act('continue') }, 'Picked: carry on'),
  ];
  else if (r.state === 'waiting' && s?.kind === 'brand') ask = [
    h('button', { class: 'small primary', onclick: async () => { const out = await act('capture'); if (out?.script) { try { await navigator.clipboard.writeText(out.script); X.toast('Capture script copied. Open the site, paste it in the console (or ask Claude in Chrome to run it): it saves one file to Downloads and the run goes on.'); } catch { X.toast('Couldn’t copy: open the board, the script is there.'); } } } }, 'Copy the capture script'),
    s.capture?.site ? h('a', { class: 'btn small', href: s.capture.site, target: '_blank', rel: 'noopener' }, 'Open the site') : null,
    h('button', { class: 'small ghost', onclick: () => act('continue') }, 'Captured: carry on'),
    h('button', { class: 'small ghost', onclick: () => act('skip') }, 'Skip'),
  ];
  else if (r.state === 'waiting' && s?.kind === 'mine') ask = [
    h('button', { class: 'small primary', onclick: () => X.openBoard?.(r.ctx.ws, r.ctx.lead) }, 'Open the board: add pictures and links'),
    h('button', { class: 'small', onclick: () => act('continue') }, 'Added mine: carry on'),
  ];
  else if (r.state === 'running' && s?.kind === 'doc') ask = [h('button', { class: 'small', onclick: () => act('now') }, 'Make the doc now')];
  else if (r.state === 'running' && CLAUDE_KINDS.includes(s?.kind) && s.chat) ask = [h('button', { class: 'small', onclick: () => showChat(s.chat) }, 'Open the chat')];
  else if (r.ctx?.doc) ask = [h('a', { class: 'btn small primary', href: r.ctx.doc, target: '_blank', rel: 'noopener' }, 'Open the lead doc')];
  else if (r.state === 'failed') ask = [h('button', { class: 'small', onclick: () => act('retry') }, 'Try the step again')];
  const done = r.steps.filter((x) => x.state === 'done').length;
  return h('article', { class: `wf-run r-${r.state}` },
    h('header', {},
      h('div', {}, h('b', {}, r.ctx?.name ? `${r.name} · ${r.ctx.name}` : r.name), h('span', { class: 'meta' }, `${STATE[r.state] || r.state} · ${done} of ${r.steps.length} steps · ${X.ago ? X.ago(r.startedAt) : ''}`)),
      h('div', { class: 'wf-acts' },
        r.ctx?.lead ? h('button', { class: 'small ghost', onclick: () => X.openBoard?.(r.ctx.ws, r.ctx.lead) }, 'Pictures & sources') : null,
        ['running', 'waiting'].includes(r.state) ? h('button', { class: 'small ghost', onclick: () => { if (confirm('Stop this run? What it made stays.')) act('stop'); } }, 'Stop') : null)),
    h('div', { class: 'wf-bar', 'aria-hidden': 'true' }, r.steps.map((x) => h('i', { class: `s-${x.state}` }))),
    steps(h, r.steps, r),
    ask ? h('div', { class: 'wf-ask' }, h('span', {}, CLAUDE_KINDS.includes(s?.kind) ? 'Claude is on it:' : s?.kind === 'doc' ? 'Waiting for the builds:' : r.state === 'done' ? 'Ready:' : 'Your turn:'), ask) : null);
}
