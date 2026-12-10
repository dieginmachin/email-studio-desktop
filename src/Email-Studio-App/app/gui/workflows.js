// Workflows: the library of recipes, the ones you installed, and every run, step by step.
// Every recipe you installed is yours to edit, all of it: its name, when it runs (a button, a chat command, a schedule, a
// link), the details Claude gets on every run, the form it asks, and each step (words, order, on or off, your OK before
// it, what happens when it fails). Changes save as you type and reach the runs that are going.
import { showChat } from './chat.js';

const W = { X: null, root: null, data: null, open: null, form: {}, edit: null, draft: null, saving: null, saveMsg: '', saveErr: '', openSteps: new Set(), brands: [] };
const WHO = { app: ['The app', 'No AI, seconds'], you: ['You', 'The run waits for you'], claude: ['Claude', 'Uses your Claude plan'] };
const STATE = { todo: 'To do', running: 'Running', waiting: 'Needs you', done: 'Done', skipped: 'Skipped', failed: 'Failed', stopped: 'Stopped', scheduled: 'Set for later' };
const ART = { pitch: '✦', board: '▦', welcome: '✉', doc: '▤', flow: '⟳' };
const CLAUDE_KINDS = ['claude', 'refs', 'make', 'ask'];
const DETAILS = [
  ['goal', 'Goal', 'long', 'What this run is for, e.g. book a call with their marketing lead'],
  ['due', 'Due', 'date', ''],
  ['priority', 'Priority', 'choice', ['low', 'normal', 'high', 'urgent']],
  ['language', 'Language', 'text', 'e.g. Spanish (Mexico), or the language of their website'],
  ['tone', 'Tone', 'text', 'e.g. warm, specific, no hype'],
  ['audience', 'Who it’s for', 'text', 'e.g. women 25–40 who train at home'],
  ['notes', 'Notes for Claude', 'long', 'Anything Claude should know or avoid on every step'],
];
const EVERY = { day: 'Every day', weekdays: 'Weekdays', week: 'Every week', hours: 'Every few hours' };
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const FIELD_KINDS = { url: 'Website', text: 'Short text', long: 'Long text', brand: 'One of my brands', date: 'Date', choice: 'Choice' };
const clone = (o) => JSON.parse(JSON.stringify(o));

export function viewWorkflows(main, X) {
  W.X = X;
  main.classList.add('main-canvas', 'main-wf');
  W.root = X.h('div', { class: 'wfl' });
  W.runsEl = X.h('div');
  W.bodyEl = X.h('div');
  main.append(W.root);
  load();
  X.api('/api/brands').then((b) => { W.brands = (Array.isArray(b) ? b : b.brands || []).filter((x) => !x.prospects); if (W.edit || W.open) drawBody(); }).catch(() => {});
}
// live: a run moved or a recipe changed (here, in the chat, or by the clock)
export function workflowEvent() { if (W.root?.isConnected) load(); }

async function load() {
  try { W.data = await W.X.api('/api/workflows'); } catch (e) { W.data = { error: e.message, library: [], installed: [], runs: [], kinds: {} }; }
  draw();
}
async function call(path, method = 'POST', body = {}) {
  try { return await W.X.api(path, { method, body }); } catch (e) { W.X.toast(e.message, true); return null; } finally { load(); }
}

// the page: the editor (when one is open) or the lists; the runs always, and they redraw on their own without touching
// what you are typing
function draw() {
  if (!W.root?.isConnected) return;
  const h = W.X.h;
  if (!W.root.firstChild) W.X.put(W.root, h('header', { class: 'wfl-head' },
    h('div', {}, h('h1', {}, 'Workflows'), h('p', { class: 'meta' }, 'Recipes you install once, change as you like, and run from a button, the chat, a schedule or a link. Each step says who does it: the app (no AI), you, or Claude.')),
    h('button', { class: 'small', onclick: () => newWorkflow() }, '+ New workflow')), W.runsEl, W.bodyEl);
  drawRuns();
  const typing = W.bodyEl.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  if (!(W.edit && typing)) drawBody();
}
function drawRuns() {
  const h = W.X.h, d = W.data || { runs: [] };
  const runs = (W.edit ? d.runs.filter((r) => r.workflow === W.edit) : d.runs).slice(0, W.edit ? 3 : 6);
  W.X.put(W.runsEl, runs.length ? h('section', { class: 'wfl-sec' }, h('h2', {}, W.edit ? 'Runs of this workflow · your saved changes reach the steps not started yet' : 'Runs'), h('div', { class: 'wfl-runs' }, runs.map((r) => runCard(W.X, r, { after: load })))) : null);
}
function drawBody() {
  const X = W.X, h = X.h, d = W.data || { library: [], installed: [] };
  if (W.edit) {
    const w = d.installed.find((x) => x.id === W.edit);
    if (!w) { W.edit = null; W.draft = null; }
    else { X.put(W.bodyEl, editor(h, w)); return; }
  }
  const notInstalled = d.library.filter((w) => !w.installed);
  X.put(W.bodyEl,
    d.error ? h('p', { class: 'meta' }, d.error) : null,
    h('section', { class: 'wfl-sec' }, h('h2', {}, 'Installed'),
      d.installed.length ? h('div', { class: 'wfl-grid' }, d.installed.map((w) => recipe(h, w, true)))
        : h('p', { class: 'meta wfl-none' }, 'Nothing installed yet: install one from the library below, or make a new one.')),
    notInstalled.length ? h('section', { class: 'wfl-sec' }, h('h2', {}, 'Library'), h('div', { class: 'wfl-grid' }, notInstalled.map((w) => recipe(h, w, false)))) : null);
}

async function newWorkflow(copyOf = null) {
  const out = await call('/api/workflows', 'POST', { copyOf, name: '' });
  if (out?.created) { openEditor(out.created); setTimeout(() => { const t = W.root?.querySelector('.wfl-title'); t?.focus(); t?.select(); }, 120); }
}
function openEditor(id) {
  W.edit = id; W.draft = null; W.saveMsg = ''; W.saveErr = ''; W.open = null;
  load();
  W.root?.scrollIntoView({ block: 'start' });
}

// ---- the cards ---------------------------------------------------------------------------------------------------------------
function triggers(h, w) {
  const t = w.trigger || {};
  const out = [];
  if (t.chat?.on && t.chat.command) out.push(h('span', { class: 'chip wfl-trig', title: `Type ${t.chat.command} in the chat` }, `Chat ${t.chat.command}`));
  if (t.schedule?.on) out.push(h('span', { class: 'chip wfl-trig', title: w.next ? `Next: ${new Date(w.next).toLocaleString()}` : '' }, schedText(t.schedule)));
  if (t.webhook?.on) out.push(h('span', { class: 'chip wfl-trig' }, 'Link'));
  return out;
}
const schedText = (s) => (s.every === 'hours' ? `Every ${s.hours} h` : s.every === 'week' ? `${DAYS[s.day].slice(0, 3)} ${s.time}` : `${EVERY[s.every]} ${s.time}`);

function recipe(h, w, mine) {
  const X = W.X;
  const open = W.open === w.id;
  return h('article', { class: `wfl-card${open ? ' open' : ''}` },
    h('div', { class: 'wfl-top' },
      h('span', { class: 'wfl-art', 'aria-hidden': 'true' }, ART[w.art] || '⟳'),
      h('div', {},
        h('h3', {}, w.name),
        w.summary ? h('p', {}, w.summary) : null,
        h('div', { class: 'wfl-uses' },
          mine ? triggers(h, w) : null,
          (w.uses || []).map((u) => h('span', { class: `chip ${u === 'claude' || u === 'builds' ? 'claude' : ''}` }, { website: 'Website', pomelli: 'Pomelli', claude: 'Claude', builds: 'Builds in Figma', browser: 'Your browser' }[u] || u))))),
    mine ? steps(h, w.steps) : h('p', { class: 'meta' }, `${w.steps.length} steps`),
    open ? runForm(h, w) : null,
    open ? null : h('div', { class: 'wfl-acts' },
      mine ? [
        h('span', { class: 'meta wfl-ver' }, `v${w.version}`),
        h('button', { class: 'small ghost', onclick: () => { if (confirm(`Remove “${w.name}”? Its runs stay.`)) call(`/api/workflows/${w.id}`, 'DELETE'); } }, 'Remove'),
        h('button', { class: 'small ghost', onclick: () => newWorkflow(w.id) }, 'Duplicate'),
        h('button', { class: 'small', onclick: () => openEditor(w.id) }, 'Edit'),
        h('button', { class: 'small primary', onclick: () => { W.open = w.id; drawBody(); setTimeout(() => W.root.querySelector('.wfl-card.open input')?.focus(), 30); } }, 'Run…'),
      ] : h('button', { class: 'small primary', onclick: () => call(`/api/workflows/${w.id}/install`) }, 'Install')));
}

function steps(h, list, run = null) {
  return h('ol', { class: 'wfl-steps' }, list.map((s, i) => {
    const st = run ? s.state : s.off ? 'skipped' : 'todo';
    return h('li', { class: `wfl-step s-${st} w-${s.who || 'app'}${run && i === run.at && ['running', 'waiting'].includes(run.state) ? ' now' : ''}` },
      h('span', { class: 'wfl-dot', 'aria-hidden': 'true' }, st === 'done' ? '✓' : st === 'failed' ? '!' : st === 'skipped' ? '–' : String(i + 1)),
      h('div', {},
        h('b', {}, s.label),
        h('span', { class: 'wfl-who', title: WHO[s.who || 'app']?.[1] }, run ? `${WHO[s.who || 'app']?.[0]} · ${s.gate ? 'Waiting for your OK' : STATE[st] || st}` : `${WHO[s.who || 'app']?.[0]}${s.off ? ' · off' : ''}${s.approve ? ' · your OK first' : ''}${s.instructions ? ' · your words' : ''}`),
        run && (s.note || s.error) ? h('p', { class: s.error && st === 'failed' ? 'bad' : 'meta' }, st === 'failed' ? s.error : s.note) : null));
  }));
}

// ---- running one: the form, your details for this run, and when it starts ----------------------------------------------------
function runForm(h, w) {
  const X = W.X;
  const f = (W.form[w.id] ||= { inputs: Object.fromEntries((w.inputs || []).map((i) => [i.key, i.default || ''])), details: { ...w.details }, when: 'now', at: '' });
  return h('form', { class: 'wfl-form', onsubmit: async (e) => {
    e.preventDefault();
    const r = await call(`/api/workflows/${w.id}/run`, 'POST', { inputs: f.inputs, details: f.details, at: f.when === 'later' && f.at ? new Date(f.at).toISOString() : null });
    if (r?.id) { W.open = null; delete W.form[w.id]; X.toast(r.state === 'scheduled' ? `Set for ${new Date(r.startAt).toLocaleString()}.` : 'Running: it stops at your steps.'); }
  } },
    (w.inputs || []).map((i) => field(h, i, f.inputs)),
    h('details', { class: 'wfl-more' }, h('summary', {}, 'Details for this run', h('span', { class: 'meta' }, ' · Claude gets these on every step')),
      h('div', { class: 'wfl-detail-grid' }, DETAILS.map((d) => detailField(h, d, f.details)))),
    h('div', { class: 'wfl-when' },
      h('span', {}, 'Start'),
      h('label', {}, h('input', { type: 'radio', name: `when-${w.id}`, checked: f.when === 'now' || null, onchange: () => { f.when = 'now'; drawBody(); } }), ' Now'),
      h('label', {}, h('input', { type: 'radio', name: `when-${w.id}`, checked: f.when === 'later' || null, onchange: () => { f.when = 'later'; drawBody(); } }), ' Later'),
      f.when === 'later' ? h('input', { type: 'datetime-local', value: f.at || null, oninput: (e) => (f.at = e.target.value), required: true }) : null),
    h('div', { class: 'wfl-acts' }, h('button', { type: 'button', class: 'small ghost', onclick: () => { W.open = null; drawBody(); } }, 'Cancel'), h('button', { class: 'small primary' }, f.when === 'later' ? 'Set it' : 'Run')));
}
function field(h, i, into) {
  const v = into[i.key] ?? '';
  const set = (e) => (into[i.key] = e.target.value);
  let input;
  if (i.kind === 'brand') input = h('select', { onchange: set }, h('option', { value: '' }, 'The closest of my designs'), W.brands.map((b) => h('option', { value: b.slug, selected: v === b.slug || null }, b.name)));
  else if (i.kind === 'choice') input = h('select', { onchange: set }, h('option', { value: '' }, '—'), (i.options || []).map((o) => h('option', { value: o, selected: v === o || null }, o)));
  else if (i.kind === 'long') input = h('textarea', { rows: 3, required: i.required || null, oninput: set }, v);
  else input = h('input', { type: i.kind === 'date' ? 'date' : 'text', placeholder: i.kind === 'url' ? 'brand.com' : '', required: i.required || null, value: v || null, oninput: set });
  return h('label', { class: 'wfl-in' }, h('span', {}, i.label, i.required ? h('em', {}, ' needed') : null), input, i.help ? h('small', { class: 'meta' }, i.help) : null);
}
function detailField(h, [k, label, kind, hint], into, onchange = () => {}) {
  const set = (e) => { into[k] = e.target.value; onchange(); };
  const v = into[k] || '';
  const input = kind === 'long' ? h('textarea', { rows: 2, placeholder: hint, oninput: set }, v)
    : kind === 'choice' ? h('select', { onchange: set }, hint.map((o) => h('option', { value: o, selected: (v || 'normal') === o || null }, o[0].toUpperCase() + o.slice(1))))
      : h('input', { type: kind === 'date' ? 'date' : 'text', placeholder: hint || null, value: v || null, oninput: set });
  return h('label', { class: `wfl-in${kind === 'long' ? ' wide' : ''}` }, h('span', {}, label), input);
}

// ---- the editor ----------------------------------------------------------------------------------------------------------------
function editor(h, w) {
  const X = W.X;
  if (!W.draft || W.draft.id !== w.id) W.draft = clone(w);
  const d = W.draft;
  const kinds = W.data.kinds || {};
  const touch = (redraw = false) => { autosave(); if (redraw) drawBody(); };
  const sec = (title, sub, ...kids) => h('section', { class: 'wfl-ed-sec' }, h('header', {}, h('h3', {}, title), sub ? h('p', { class: 'meta' }, sub) : null), kids);
  const t = d.trigger;
  const port = W.data.port || location.port;
  const hookUrl = t.webhook.token ? `http://127.0.0.1:${port}/api/workflows/${d.id}/hook/${t.webhook.token}` : '';

  return h('div', { class: 'wfl-ed' },
    h('div', { class: 'wfl-ed-bar' },
      h('button', { class: 'small ghost', onclick: () => { W.edit = null; W.draft = null; load(); } }, '← All workflows'),
      h('span', { class: `wfl-save${W.saveErr ? ' bad' : ''}`, 'data-save': '' }, W.saveErr || W.saveMsg || `Saved · v${w.version}`),
      h('div', { class: 'wfl-acts' },
        w.fromLibrary ? h('button', { class: 'small ghost', onclick: () => { if (confirm('Go back to the library’s version? Your words, steps and details in this one are replaced; triggers stay.')) { W.draft = null; call(`/api/workflows/${d.id}/reset`); } } }, 'Reset to library') : null,
        h('button', { class: 'small ghost', onclick: () => newWorkflow(d.id) }, 'Duplicate'),
        h('button', { class: 'small primary', onclick: () => { W.edit = null; W.draft = null; W.open = d.id; load(); } }, 'Run…'))),

    sec('Name', null,
      h('input', { class: 'wfl-title', value: d.name, oninput: (e) => { d.name = e.target.value; touch(); } }),
      h('textarea', { class: 'wfl-sum', rows: 2, placeholder: 'What it does, in a sentence or two', oninput: (e) => { d.summary = e.target.value; touch(); } }, d.summary)),

    sec('When it runs', 'Turn on as many as you like. Each one starts the same steps.',
      h('div', { class: 'wfl-trigs' },
        trigRow(h, 'Run button', 'Here, from the Run… form.', t.manual, (v) => { t.manual = v; touch(true); }),
        trigRow(h, 'Chat command', `Type it in the chat with the website and an idea: ${t.chat.command || '/lead'} brand.com summer sale. The run’s card shows up in the chat and Claude’s steps answer there.`, t.chat.on, (v) => { t.chat.on = v; if (v && !t.chat.command) t.chat.command = `/${d.id.split('-')[0]}`; touch(true); },
          t.chat.on ? h('input', { class: 'wfl-cmd', value: t.chat.command, placeholder: '/lead', oninput: (e) => { t.chat.command = e.target.value.trim().toLowerCase(); touch(); } }) : null),
        trigRow(h, 'Schedule', w.next && t.schedule.on ? `Next run: ${new Date(w.next).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'On its own, at a time you set. While the app is open.', t.schedule.on, (v) => { t.schedule.on = v; touch(true); },
          t.schedule.on ? h('div', { class: 'wfl-sched' },
            h('select', { onchange: (e) => { t.schedule.every = e.target.value; touch(true); } }, Object.entries(EVERY).map(([k, l]) => h('option', { value: k, selected: t.schedule.every === k || null }, l))),
            t.schedule.every === 'week' ? h('select', { onchange: (e) => { t.schedule.day = Number(e.target.value); touch(); } }, DAYS.map((l, i) => h('option', { value: i, selected: t.schedule.day === i || null }, l))) : null,
            t.schedule.every === 'hours' ? h('label', {}, 'every ', h('input', { type: 'number', min: 1, max: 168, value: t.schedule.hours, oninput: (e) => { t.schedule.hours = Number(e.target.value) || 24; touch(); } }), ' hours')
              : h('input', { type: 'time', value: t.schedule.time, oninput: (e) => { t.schedule.time = e.target.value; touch(); } })) : null,
          t.schedule.on && d.inputs.length ? h('div', { class: 'wfl-sched-in' }, h('p', { class: 'meta' }, 'Scheduled runs start with:'), d.inputs.map((i) => field(h, i, (t.schedule.inputs ||= {})))) : null),
        trigRow(h, 'Link', 'Start it from another tool on this computer (a form, Zapier through a tunnel, a script): POST the fields as JSON, with the header x-studio: 1.', t.webhook.on, (v) => { t.webhook.on = v; touch(true); },
          t.webhook.on ? (hookUrl ? h('div', { class: 'wfl-hook' }, h('code', {}, hookUrl), h('button', { type: 'button', class: 'small ghost', onclick: async () => { try { await navigator.clipboard.writeText(`curl -X POST ${hookUrl} -H 'content-type: application/json' -H 'x-studio: 1' -d '{"url":"brand.com"}'`); X.toast('Copied, as a curl command.'); } catch {} } }, 'Copy')) : h('p', { class: 'meta' }, 'The link appears once it saves.')) : null))),

    sec('Details Claude gets', 'The defaults for every run. You can change them on each run, and every Claude step gets them on top of its own words.',
      h('div', { class: 'wfl-detail-grid' }, DETAILS.map((x) => detailField(h, x, d.details, () => touch())))),

    sec('The form', 'What it asks when you run it. The key is how steps and your words use it: {url}, {idea}. A lead workflow needs a field with the key url.',
      h('div', { class: 'wfl-fields' }, d.inputs.map((i, n) => h('div', { class: 'wfl-field' },
        h('input', { value: i.label, placeholder: 'Label', 'aria-label': 'Label', oninput: (e) => { i.label = e.target.value; touch(); } }),
        h('input', { class: 'mono', value: i.key, placeholder: 'key', 'aria-label': 'Key', oninput: (e) => { i.key = e.target.value.trim(); touch(); } }),
        h('select', { 'aria-label': 'Kind', onchange: (e) => { i.kind = e.target.value; touch(true); } }, Object.entries(FIELD_KINDS).map(([k, l]) => h('option', { value: k, selected: i.kind === k || null }, l))),
        i.kind === 'choice' ? h('input', { value: (i.options || []).join(', '), placeholder: 'Options, with commas', oninput: (e) => { i.options = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); touch(); } })
          : h('input', { value: i.default || '', placeholder: 'Default (optional)', oninput: (e) => { i.default = e.target.value; touch(); } }),
        h('label', { class: 'wfl-req' }, h('input', { type: 'checkbox', checked: i.required || null, onchange: (e) => { i.required = e.target.checked; touch(); } }), 'Needed'),
        h('button', { type: 'button', class: 'small ghost', 'aria-label': `Remove ${i.label}`, onclick: () => { d.inputs.splice(n, 1); touch(true); } }, '×')))),
      h('button', { type: 'button', class: 'small ghost wfl-add', onclick: () => { let k = 'field', n = 2; while (d.inputs.some((i) => i.key === k)) k = `field${n++}`; d.inputs.push({ key: k, label: 'New field', kind: 'text', required: false, default: '', options: [] }); touch(true); } }, '+ Add a field')),

    sec('Steps', 'In order. Click a step to change its words and what happens around it. A step you turn off is passed over.',
      h('ol', { class: 'wfl-ed-steps' }, d.steps.map((s, n) => stepRow(h, d, s, n, kinds, touch))),
      h('div', { class: 'wfl-addstep' },
        h('select', { 'aria-label': 'Add a step', onchange: (e) => { const k = e.target.value; if (!k) return; let id = k, i = 2; while (d.steps.some((s) => s.id === id)) id = `${k}-${i++}`; d.steps.push({ id, kind: k, label: kinds[k].name, settings: k === 'delay' ? { hours: 24 } : {}, instructions: '', approve: false, onFail: 'stop', retries: 2, off: false }); W.openSteps.add(id); touch(true); } },
          h('option', { value: '' }, '+ Add a step…'),
          h('optgroup', { label: 'Any workflow' }, Object.entries(kinds).filter(([, v]) => !v.lead).map(([k, v]) => h('option', { value: k }, `${v.name} · ${WHO[v.who][0]}`))),
          h('optgroup', { label: 'For a lead' }, Object.entries(kinds).filter(([, v]) => v.lead).map(([k, v]) => h('option', { value: k }, `${v.name} · ${WHO[v.who][0]}`)))))),

    sec('Tell me', 'A notice in the app when a run…',
      h('div', { class: 'wfl-notify' }, [['waiting', 'needs me'], ['done', 'is done'], ['failed', 'fails']].map(([k, l]) => h('label', {}, h('input', { type: 'checkbox', checked: d.notify[k] || null, onchange: (e) => { d.notify[k] = e.target.checked; touch(); } }), ` ${l}`)))));
}

function trigRow(h, title, sub, on, set, ...more) {
  return h('div', { class: `wfl-trig-row${on ? ' on' : ''}` },
    h('label', { class: 'wfl-switch' }, h('input', { type: 'checkbox', role: 'switch', checked: on || null, onchange: (e) => set(e.target.checked) }), h('span', { 'aria-hidden': 'true' })),
    h('div', {}, h('b', {}, title), h('p', { class: 'meta' }, sub), more));
}

function stepRow(h, d, s, n, kinds, touch) {
  const k = kinds[s.kind] || { who: 'app', name: s.kind, about: '' };
  const open = W.openSteps.has(s.id);
  const move = (by) => { const j = n + by; if (j < 0 || j >= d.steps.length) return; [d.steps[n], d.steps[j]] = [d.steps[j], d.steps[n]]; touch(true); };
  const set = (patch) => { s.settings = { ...(s.settings || {}), ...patch }; touch(); };
  const forWho = k.who === 'claude' ? 'Claude gets these words on top of the run’s details. Use {url}, {idea} and the other field keys.' : k.who === 'you' ? 'Shown to you when the run stops here.' : s.kind === 'notify' ? 'The notice’s text. Use {url}, {name} and the other field keys.' : 'A note for yourself (the app does this step without AI).';
  return h('li', { class: `wfl-ed-step w-${k.who}${s.off ? ' off' : ''}${open ? ' open' : ''}` },
    h('div', { class: 'wfl-ed-row' },
      h('span', { class: 'wfl-dot' }, String(n + 1)),
      h('input', { class: 'wfl-ed-label', value: s.label, 'aria-label': `Step ${n + 1}`, oninput: (e) => { s.label = e.target.value; touch(); } }),
      h('span', { class: 'wfl-who', title: k.about }, `${WHO[k.who][0]} · ${k.name}`),
      h('div', { class: 'wfl-ed-tools' },
        h('label', { class: 'wfl-switch sm', title: s.off ? 'Off: passed over' : 'On' }, h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'On', checked: !s.off || null, disabled: s.kind === 'lead' || null, onchange: (e) => { s.off = !e.target.checked; touch(true); } }), h('span', { 'aria-hidden': 'true' })),
        h('button', { type: 'button', class: 'small ghost', 'aria-label': 'Move up', disabled: n === 0 || null, onclick: () => move(-1) }, '↑'),
        h('button', { type: 'button', class: 'small ghost', 'aria-label': 'Move down', disabled: n === d.steps.length - 1 || null, onclick: () => move(1) }, '↓'),
        h('button', { type: 'button', class: 'small ghost', 'aria-expanded': open ? 'true' : 'false', onclick: () => { open ? W.openSteps.delete(s.id) : W.openSteps.add(s.id); drawBody(); } }, open ? 'Close' : 'Edit'),
        h('button', { type: 'button', class: 'small ghost', 'aria-label': 'Remove step', onclick: () => { if (d.steps.length > 1 && confirm(`Remove “${s.label}”?`)) { d.steps.splice(n, 1); touch(true); } } }, '×'))),
    open ? h('div', { class: 'wfl-ed-more' },
      k.about ? h('p', { class: 'meta' }, k.about) : null,
      h('label', { class: 'wfl-in wide' }, h('span', {}, s.kind === 'ask' ? 'What Claude should do' : k.who === 'claude' ? 'Your own instructions for Claude' : k.who === 'you' ? 'What to tell you' : 'Note'),
        h('textarea', { rows: s.kind === 'ask' || k.who === 'claude' ? 5 : 2, placeholder: s.kind === 'ask' ? 'e.g. Write 3 subject lines for {url} in the tone of the details, and save them to the lead’s research.' : k.who === 'claude' ? 'e.g. Use only their own product photos; skip Pinterest; focus on the summer sale.' : '', oninput: (e) => { s.instructions = e.target.value; touch(); } }, s.instructions || ''),
        h('small', { class: 'meta' }, forWho)),
      h('div', { class: 'wfl-ed-opts' },
        s.kind === 'pomelli' ? h('label', {}, 'Images ', h('input', { type: 'number', min: 1, max: 12, value: s.settings?.count || 6, oninput: (e) => set({ count: Number(e.target.value) || 6 }) })) : null,
        ['lead', 'make'].includes(s.kind) ? h('label', {}, 'Emails ', h('input', { type: 'number', min: 0, max: 6, value: s.settings?.count ?? 1, oninput: (e) => set({ count: Number(e.target.value) }) })) : null,
        s.kind === 'delay' ? [
          h('label', {}, 'Wait ', h('input', { type: 'number', min: 1, max: 720, value: s.settings?.hours || 24, oninput: (e) => set({ hours: Number(e.target.value) || 1, until: '' }) }), ' hours'),
          h('label', {}, 'or until ', h('input', { type: 'datetime-local', value: s.settings?.until || null, oninput: (e) => set({ until: e.target.value }) })),
        ] : null,
        s.kind === 'pinterest' ? h('label', {}, h('input', { type: 'checkbox', checked: s.settings?.open || null, onchange: (e) => set({ open: e.target.checked }) }), ' Open the folder') : null,
        h('label', {}, h('input', { type: 'checkbox', checked: s.approve || null, onchange: (e) => { s.approve = e.target.checked; touch(); } }), ' Wait for my OK before this step'),
        h('label', {}, 'If it fails ',
          h('select', { onchange: (e) => { s.onFail = e.target.value; touch(true); } }, [['stop', 'stop the run'], ['skip', 'skip it and go on'], ['retry', 'try again']].map(([v, l]) => h('option', { value: v, selected: s.onFail === v || null }, l))),
          s.onFail === 'retry' ? h('input', { type: 'number', min: 2, max: 5, value: s.retries || 2, 'aria-label': 'Tries', oninput: (e) => { s.retries = Number(e.target.value) || 2; touch(); } }) : null,
          s.onFail === 'retry' ? ' tries' : null))) : null);
}

// your edits save on their own, a moment after you stop typing
function autosave() {
  clearTimeout(W.saving);
  W.saveErr = '';
  const el = W.bodyEl?.querySelector('[data-save]');
  if (el) { el.textContent = 'Saving…'; el.classList.remove('bad'); }
  W.saving = setTimeout(async () => {
    const d = W.draft;
    if (!d) return;
    try {
      const out = await W.X.api(`/api/workflows/${d.id}`, { method: 'PUT', body: { workflow: d } });
      W.data = out;
      const fresh = out.installed.find((x) => x.id === d.id);
      if (fresh) { d.version = fresh.version; d.trigger.webhook.token = fresh.trigger.webhook.token; }
      W.saveMsg = `Saved · v${out.saved.version}${out.saved.live ? ` · reached ${out.saved.live} run${out.saved.live > 1 ? 's' : ''} that ${out.saved.live > 1 ? 'are' : 'is'} going` : ''}`;
      const s = W.bodyEl?.querySelector('[data-save]');
      if (s) s.textContent = W.saveMsg;
      drawRuns();
      const typing = W.bodyEl.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.type !== 'checkbox';
      if (!typing) drawBody();
    } catch (e) {
      W.saveErr = `Not saved: ${e.message}`;
      const s = W.bodyEl?.querySelector('[data-save]');
      if (s) { s.textContent = W.saveErr; s.classList.add('bad'); }
    }
  }, 600);
}

// ---- a run, live: here, and in the chat that started it ------------------------------------------------------------------------
export function runCard(X, r, { compact = false, after = null } = {}) {
  const h = X.h;
  const s = r.steps[r.at];
  const act = async (a) => { try { const out = await X.api(`/api/workflows/runs/${r.id}/${a}`, { method: 'POST', body: {} }); return out; } catch (e) { X.toast(e.message, true); return null; } finally { after?.(); } };
  let ask = null;
  const gate = r.state === 'waiting' && s?.gate;
  if (gate) ask = [
    h('button', { class: 'small primary', onclick: () => act('continue') }, `OK, start “${s.label}”`),
    h('button', { class: 'small ghost', onclick: () => act('skip') }, 'Skip it'),
  ];
  else if (r.state === 'scheduled') ask = [h('button', { class: 'small', onclick: () => act('start') }, 'Start now')];
  else if (r.state === 'waiting' && s?.kind === 'pomelli') ask = [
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
  else if (r.state === 'waiting' && s?.kind === 'check') ask = [
    h('button', { class: 'small primary', onclick: () => act('continue') }, 'Carry on'),
    h('button', { class: 'small ghost', onclick: () => act('skip') }, 'Skip'),
  ];
  else if (r.state === 'running' && s?.kind === 'delay') ask = [h('button', { class: 'small', onclick: () => act('now') }, 'Go on now')];
  else if (r.state === 'running' && s?.kind === 'doc') ask = [h('button', { class: 'small', onclick: () => act('now') }, 'Make the doc now')];
  else if (r.state === 'running' && CLAUDE_KINDS.includes(s?.kind) && s.chat && !compact) ask = [h('button', { class: 'small', onclick: () => showChat(s.chat) }, 'Open the chat')];
  else if (r.ctx?.doc) ask = [h('a', { class: 'btn small primary', href: r.ctx.doc, target: '_blank', rel: 'noopener' }, 'Open the lead doc')];
  else if (r.state === 'failed') ask = [h('button', { class: 'small', onclick: () => act('retry') }, 'Try the step again')];
  const done = r.steps.filter((x) => x.state === 'done').length;
  const det = Object.entries(r.details || {}).filter(([k, v]) => v && ['due', 'priority', 'goal'].includes(k) && !(k === 'priority' && v === 'normal'));
  return h('article', { class: `wfl-run r-${r.state}${compact ? ' compact' : ''}`, 'data-run': r.id },
    h('header', {},
      h('div', {},
        h('b', {}, r.ctx?.name ? `${r.name} · ${r.ctx.name}` : r.name),
        h('span', { class: 'meta' }, `${STATE[r.state] || r.state}${r.state === 'scheduled' && r.startAt ? ` ${new Date(r.startAt).toLocaleString()}` : ''} · ${done} of ${r.steps.length} steps${X.ago ? ` · ${X.ago(r.startedAt)}` : ''}${r.how && r.how !== 'manual' ? ` · from ${{ chat: 'the chat', schedule: 'the schedule', webhook: 'a link' }[r.how] || r.how}` : ''}${r.edits ? ` · edited live (v${r.version})` : ''}`)),
      h('div', { class: 'wfl-acts' },
        r.ctx?.lead ? h('button', { class: 'small ghost', onclick: () => X.openBoard?.(r.ctx.ws, r.ctx.lead) }, 'Pictures & sources') : null,
        ['running', 'waiting', 'scheduled'].includes(r.state) ? h('button', { class: 'small ghost', onclick: () => { if (confirm('Stop this run? What it made stays.')) act('stop'); } }, 'Stop') : null)),
    det.length ? h('div', { class: 'wfl-run-det' }, det.map(([k, v]) => h('span', { class: 'chip' }, `${k === 'due' ? 'Due' : k === 'priority' ? 'Priority' : 'Goal'}: ${String(v).slice(0, 80)}`))) : null,
    h('div', { class: 'wfl-bar', 'aria-hidden': 'true' }, r.steps.map((x) => h('i', { class: `s-${x.state}` }))),
    steps(h, r.steps, r),
    ask ? h('div', { class: 'wfl-ask' }, h('span', {}, gate ? 'Your OK:' : CLAUDE_KINDS.includes(s?.kind) ? 'Claude is on it:' : s?.kind === 'doc' ? 'Waiting for the builds:' : s?.kind === 'delay' ? 'Waiting:' : r.state === 'scheduled' ? 'Later:' : r.state === 'done' ? 'Ready:' : 'Your turn:'), ask) : null);
}
