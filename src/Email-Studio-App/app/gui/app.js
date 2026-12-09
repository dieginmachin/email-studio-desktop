// Email Studio app. Plain JS, no build step. Talks to the local server (same origin).
import { findDesign } from './canvas.js';
import { waitingCount } from './flow.js';
import { viewBrandsCanvas } from './brands.js';
import { viewReferences } from './refs.js';
import { batchStrip, loadBatches, openNewBatch } from './batches.js';
import { initChat, chatEvent, askClaude, toggle as toggleClaude } from './chat.js';
// the Review Desk (an iframe in the card) asks Claude about a finding: the chat opens here with it
window.addEventListener('message', (ev) => {
  if (ev.origin !== location.origin || ev.data?.type !== 'studio:ask' || typeof ev.data.text !== 'string') return;
  askClaude(ev.data.text.slice(0, 4000));
});
import { openVault } from './vault.js';
import { pulseSync, pulseFeed } from './pulse.js';
import { loadSlack, slackBar, slackSettings } from './slack.js';
import { viewDesign, designTab, designCount, designAt, designBack, leaveDesign, openNewDesign } from './stage.js';
import { dur, eta } from './maker.js';

// ---- tiny helpers ---------------------------------------------------------------------------------------------------------
async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, { method, headers: { 'content-type': 'application/json', 'x-studio': '1' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
const $app = document.getElementById('app');
if (localStorage.getItem('es.sideMin')) document.body.classList.add('side-min');
// the boards the studio reads briefs from
const PM_TOOLS = ['asana', 'clickup', 'monday'];
const pmName = (t) => ({ asana: 'Asana', clickup: 'ClickUp', monday: 'Monday' })[t] || t;
// DOM append/replace that skips null, undefined and false (native append would print "null")
const clean = (kids) => kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false);
const add = (el, ...kids) => el.append(...clean(kids));
const put = (el, ...kids) => el.replaceChildren(...clean(kids));
function toast(text, bad = false) {
  const t = h('div', { class: `toast${bad ? ' bad' : ''}` }, text);
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), bad ? 7000 : 4000);
}
// a button that shows a spinner while its action runs and reports errors
function act(label, fn, cls = '') {
  const b = h('button', { class: cls }, label);
  b.addEventListener('click', async () => {
    if (b.disabled) return;
    b.disabled = true;
    const old = [...b.childNodes];
    put(b, h('span', { class: 'spin' }), typeof label === 'string' ? label : '');
    try {
      await fn(b);
    } catch (e) {
      toast(e.message, true);
    } finally {
      b.disabled = false;
      put(b, ...old); // a kept button (Requests) may be off the page for a moment while it re-renders
    }
  });
  return b;
}
const fmtUsd = (x) => `$${(x || 0).toFixed(x >= 10 ? 0 : 2)}`;
const fmtMs = (ms) => (ms < 60000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60000)} min`);
const ago = (iso) => {
  if (!iso) return 'never';
  const s = (Date.now() - Date.parse(iso)) / 1000;
  return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(iso).toLocaleDateString();
};
const dayOf = (d) => (d ? new Date(`${d}T12:00:00`) : null);
const verdictClass = (v) => (!v ? '' : v.startsWith('NOT') ? 'v-NOT' : v.startsWith('UNV') ? 'v-UNV' : v.includes('SUBST') ? 'v-SUB' : v === 'BLOCKED' ? 'v-BLOCKED' : 'v-READY');
const verdictPill = (v) => (v ? h('span', { class: `verdict ${verdictClass(v)}` }, v) : null);
// the reviewer's copy verdict (Copy Bouncer): its own pill, so the design verdict and the copy verdict never blur
const COPY_CLASS = { ADMIT: 'v-READY', 'ADMIT WITH PATCHES': 'v-SUB', BOUNCE: 'v-NOT', UNVERIFIED: 'v-UNV' };
const copyPill = (e) => {
  if (!e) return null;
  if (['queued', 'checking'].includes(e.copyState)) return h('span', { class: 'chip' }, 'Reviewer checking…');
  if (e.copyState === 'failed') return h('span', { class: 'chip flag', title: e.copyError || '' }, 'Copy check failed');
  return e.copyVerdict ? h('span', { class: `verdict ${COPY_CLASS[e.copyVerdict] || ''}`, title: 'Copy check: the email against the brief and every client comment' }, `COPY · ${e.copyVerdict}`) : null;
};
const STATE_PILL = {
  ready: ['ok', 'Ready'], edits: ['info', 'Template + edits'], missing: ['bad', 'Missing info'], waiting: ['plain', 'Not ready yet'], designed: ['plain', 'Done'],
  planned: ['info', 'Planned'], queued: ['warn', 'Queued'], building: ['warn', 'Building…'], 'in-review': ['warn', 'In review'], approved: ['ok', 'Approved'],
  blocked: ['bad', 'Blocked'], failed: ['bad', 'Failed'], stopped: ['plain', 'Stopped'],
};
const statePill = (s) => (s ? h('span', { class: `pill ${STATE_PILL[s]?.[0] || ''}` }, STATE_PILL[s]?.[1] || s) : null);

// ---- state ----------------------------------------------------------------------------------------------------------------
const S = {
  setup: null,
  view: 'design', // the app always opens on Design
  brand: localStorage.getItem('es.brand') || null,
  week: null,
  live: { current: null, queue: [], recent: [], feed: [] },
  scheduler: null,
  autostart: null,
  wizard: Number(localStorage.getItem('es.wizard') || 0),
};
// a link to one design (/?design=studio:<brand>/<id> or desk:<batch>/<id>, e.g. from the old Review Desk address) opens it
// right here, in Design › Review: the review is part of the app, never a page of its own
{
  const want = new URLSearchParams(location.search).get('design');
  if (want && /^(studio|desk):[\w.-]+\/[\w.-]+$/.test(want)) { S.view = 'design'; designTab('review', { open: want }); }
  if (want) history.replaceState(null, '', location.pathname);
}
const save = (k, v) => {
  try {
    localStorage.setItem(k, v);
  } catch {}
};

async function loadSetup(fresh = false) {
  S.setup = await api(`/api/setup${fresh ? '?fresh=1' : ''}`);
  if (!S.brand || !S.setup.brands.find((b) => b.slug === S.brand)) S.brand = S.setup.brands[0]?.slug || null;
  return S.setup;
}
async function loadLive() {
  loadBatches(CANVAS).catch(() => {});
  const st = await api('/api/state');
  S.live = st;
  pulseSync(st);
  S.scheduler = st.scheduler;
  S.autostart = st.autostart;
}

// ---- live updates (server-sent events) ----------------------------------------------------------------------------------
// one events connection per browser, shared by every studio tab: a browser opens at most ~6 connections per host, so
// six tabs each holding /api/events left the seventh stuck on "Opening your Email Studio…". The tab holding the lock
// listens and passes each event to the other tabs; when it closes, the next tab takes over.
function sharedEvents(url, names) {
  const listeners = {};
  const shim = { addEventListener: (n, fn) => (listeners[n] ||= []).push(fn), onerror: null, onopen: null };
  const fire = (n, data) => (listeners[n] || []).forEach((fn) => fn({ data }));
  const ch = 'BroadcastChannel' in window ? new BroadcastChannel('email-studio-events') : null;
  const lead = () => {
    const es = new EventSource(url);
    for (const n of names) es.addEventListener(n, (e) => { fire(n, e.data); ch?.postMessage({ n, data: e.data }); });
    es.onerror = () => { shim.onerror?.(); ch?.postMessage({ n: '__error' }); };
    es.onopen = () => { shim.onopen?.(); ch?.postMessage({ n: '__open' }); };
    return new Promise(() => {}); // hold the lock for as long as this tab lives
  };
  if (ch) ch.onmessage = (m) => { const { n, data } = m.data || {}; if (n === '__error') shim.onerror?.(); else if (n === '__open') shim.onopen?.(); else if (n) fire(n, data); };
  if (ch && navigator.locks) navigator.locks.request('email-studio-events', lead);
  else lead();
  return shim;
}
function connect() {
  const es = sharedEvents('/api/events', ['job', 'feed', 'email', 'step', 'scheduler', 'notify', 'batch', 'chat', 'slack', 'studio']);
  let t = null;
  const soon = (fn) => {
    clearTimeout(t);
    t = setTimeout(fn, 250);
  };
  es.addEventListener('job', async () => {
    await loadLive();
    soon(refresh);
  });
  es.addEventListener('feed', (e) => {
    const item = JSON.parse(e.data);
    S.live.feed.push(item);
    if (S.live.feed.length > 200) S.live.feed.shift();
    pulseFeed(item);
    const f = document.querySelector('.feed');
    if (f) {
      add(f, feedLine(item));
      f.scrollTop = f.scrollHeight;
    }
    const now = document.querySelector(`[data-now="${item.jobId}"]`);
    if (now) now.textContent = item.text;
    // the batch page's "Building now" line follows the agent without redrawing the page
    const bn = document.querySelector('[data-now-batch]');
    if (bn && item.jobId === S.live.current?.id) bn.textContent = item.text;
  });
  es.addEventListener('email', () => soon(refresh));
  es.addEventListener('chat', (e) => chatEvent(JSON.parse(e.data)));
  es.addEventListener('slack', async () => { await loadSlack(CANVAS); soon(refresh); });
  es.addEventListener('batch', async () => { await loadBatches(CANVAS); soon(refresh); });
  // the Bouncer and the maker report each step: the Studio's rows and card follow them live
  es.addEventListener('step', () => soon(refresh));
  es.addEventListener('scheduler', (e) => {
    S.scheduler = JSON.parse(e.data);
    soon(refresh); // a board sync can bring new briefs
  });
  // anything else that changed the studio (a brief added, a decision, a setting): every page shows it
  es.addEventListener('studio', () => soon(refresh));
  es.addEventListener('notify', (e) => {
    const n = JSON.parse(e.data);
    toast(`${n.title}${n.body ? ` — ${n.body}` : ''}`, !n.ok);
  });
  es.onerror = () => {
    document.body.classList.add('offline');
    S.online = false; drawClaudeLive();
  };
  es.onopen = () => { document.body.classList.remove('offline'); S.online = true; S.heard = Date.now(); drawClaudeLive(); };
  for (const n of ['job', 'feed', 'email', 'step', 'batch']) es.addEventListener(n, () => { S.heard = Date.now(); S.online = true; });
}

// Claude, always in view: is the app live (connected to the studio), is Claude working and on what, and when it last
// finished something (a build, a fix, a board sync). One click opens Activity, where every run is.
function claudeState() {
  const cur = S.live?.current, q = S.live?.queue || [];
  const last = (S.live?.recent || []).find((j) => j.status === 'done' || j.status === 'failed');
  if (S.online === false) return { tone: 'bad', head: 'Not live', line: 'Lost the studio. Reconnecting…' };
  if (!S.setup?.claude?.loggedIn) return { tone: 'bad', head: 'Claude signed out', line: 'Sign in again in Settings' };
  if (cur) return { tone: 'run', head: 'Claude is working', line: `${cur.title || cur.type}${q.length ? ` · ${q.length} waiting` : ''}`, at: cur.startedAt };
  if (q.length) return { tone: 'run', head: `${q.length} waiting to run`, line: q[0].title || q[0].type };
  return { tone: 'ok', head: 'Live · in sync', line: last ? `${last.status === 'failed' ? 'Failed' : 'Last'}: ${last.title || last.type}` : 'Nothing has run yet', at: last?.endedAt || last?.createdAt };
}
function claudeLive() {
  const st = claudeState();
  const el = h('button', { class: `cl-live ${st.tone}`, title: `${st.head}\n${st.line}\nOpen Activity`, onclick: () => { designTab('activity'); go('design'); } },
    h('span', { class: 'cl-dot', 'aria-hidden': 'true' }),
    h('span', { class: 'cl-txt side-label' }, h('b', {}, st.head), h('span', {}, st.line), st.at ? h('span', { class: 'cl-at', 'data-at': st.at }, ago(st.at)) : null));
  return el;
}
function drawClaudeLive() { document.querySelector('.cl-live')?.replaceWith(claudeLive()); }
setInterval(() => { for (const e of document.querySelectorAll('.cl-at[data-at]')) e.textContent = ago(e.dataset.at); }, 30000);

// ---- connections, always in view ----------------------------------------------------------------------------------------------
// One dot per platform the studio runs on (Claude, Figma, the boards, Slack, the timer) at the bottom of the menu, on every
// page. One click opens what each one is doing right now and how long each action usually takes here.
const CN = { el: null, turn: null, checking: false, at: 0 };
const cap = (t) => String(t || '').replace(/^./, (c) => c.toUpperCase());
function connections() {
  const s = S.setup, c = s.connections || {}, cur = S.live?.current, sch = S.scheduler;
  const boards = ['asana', 'clickup', 'monday'].filter((k) => c[k]?.set);
  const BOARD = { asana: 'Asana', clickup: 'ClickUp', monday: 'Monday' };
  const out = [
    { k: 'claude', name: 'Claude', state: s.claude.loggedIn ? (cur ? 'live' : 'ok') : 'bad', line: !s.claude.installed ? 'Claude Code is not installed' : !s.claude.loggedIn ? 'Signed out: sign in again' : cur ? `Working: ${cur.title || cur.type}` : `${cap(s.claude.subscriptionType) || 'Your'} plan · signed in`, fix: 'settings' },
    { k: 'figma', name: 'Figma', state: s.figmaMcp.connected ? (cur && ['build', 'remix', 'approve', 'learn', 'library'].includes(cur.type) ? 'live' : 'ok') : 'bad', line: s.figmaMcp.connected ? `Claude can build in your files${c.figma?.set ? ' · previews on' : ' · no preview token'}` : s.figmaMcp.needsAuth ? 'Needs you to sign in again' : cap(s.figmaMcp.detail) || 'Not connected', fix: 'settings' },
    ...(boards.length ? boards.map((k) => ({ k, name: BOARD[k], state: 'ok', line: `${c[k].name || c[k].email || 'Connected'} · reads briefs, never posts`, fix: 'settings' })) : [{ k: 'board', name: 'Board', state: 'bad', line: 'No Asana, ClickUp or Monday yet: briefs come in by hand', fix: 'settings' }]),
    { k: 'slack', name: 'Slack', state: s.slack?.connected ? 'ok' : 'off', line: s.slack?.connected ? `${(s.slack.channels || []).length} channel${(s.slack.channels || []).length === 1 ? '' : 's'} watched${s.slack.waiting ? ` · ${s.slack.waiting} waiting` : ''} · reads, never posts` : 'Not connected (optional)', fix: 'settings' },
    { k: 'klaviyo', name: 'Klaviyo', state: c.klaviyo?.set ? 'ok' : 'off', line: c.klaviyo?.set ? `${c.klaviyo.name || 'Connected'} · reads templates and flows, never writes` : 'Not connected (optional)', fix: 'settings' },
    { k: 'auto', name: 'Auto-check', state: sch?.enabled ? 'ok' : 'off', line: sch?.enabled ? `Reads the boards every ${sch.everyMin} min${sch.lastRun ? ` · last ${ago(sch.lastRun)}` : ''}` : 'Off: the boards are read when you ask', fix: 'settings' },
  ];
  return out;
}
function connButton() {
  const list = connections(), bad = list.filter((x) => x.state === 'bad').length, live = list.some((x) => x.state === 'live');
  return h('button', { class: `side-conn${bad ? ' bad' : ''}${CN.el ? ' on' : ''}`, 'aria-haspopup': 'dialog', 'aria-expanded': String(!!CN.el), title: CN.el ? null : `${bad ? list.filter((x) => x.state === 'bad').map((x) => `${x.name}: ${x.line}`).join('\n') : 'Every connection is live'}. Click for each one and how long things take.`, onclick: (e) => { e.stopPropagation(); CN.el ? closeConn() : openConn(); } },
    h('span', { class: 'cn-dots', 'aria-hidden': 'true' }, list.map((x) => h('i', { class: `cn-d ${x.state}` }))),
    h('span', { class: 'side-label' }, bad ? `${bad} need${bad === 1 ? 's' : ''} you` : live ? 'Connected · working' : 'All connected'));
}
function drawConnButton() { document.querySelector('.side-conn')?.replaceWith(connButton()); }
function connBody() {
  const list = connections(), t = CN.turn, max = t ? Math.max(...t.list.map((x) => x.ms)) : 1;
  const run = t?.running;
  return [
    h('header', { class: 'cn-h' }, h('b', {}, 'Connections'),
      h('button', { class: `small ghost${CN.checking ? ' busy' : ''}`, title: 'Ask each one again, right now', onclick: checkConn }, CN.checking ? 'Checking…' : 'Check again')),
    h('ul', { class: 'cn-list' }, list.map((x) => h('li', {},
      h('button', { class: 'cn-row', title: x.state === 'bad' ? 'Fix it in Settings' : 'Open Settings', onclick: () => { closeConn(); go(x.fix); } },
        h('i', { class: `cn-d ${x.state}`, 'aria-hidden': 'true' }), h('b', {}, x.name), h('span', {}, x.line),
        h('em', { class: x.state }, x.state === 'live' ? 'In use' : x.state === 'ok' ? 'Live' : x.state === 'bad' ? 'Fix' : 'Off'))))),
    h('header', { class: 'cn-h' }, h('b', {}, 'Turnarounds'), h('span', {}, 'how long each action takes here')),
    !t ? h('p', { class: 'cn-note' }, 'Reading the last runs…')
      : h('ul', { class: 'cn-turn' }, t.list.map((x) => h('li', { class: run?.type === x.type ? 'now' : '', title: x.runs ? `Middle of your last ${x.runs} run${x.runs === 1 ? '' : 's'}${x.runs > 1 ? `: fastest ${dur(x.fastest)}, slowest ${dur(x.slowest)}` : ''}` : 'No run of this kind has finished here yet: a typical time' },
        h('span', { class: 'cn-turn-l' }, x.label),
        h('span', { class: 'cn-bar', 'aria-hidden': 'true' }, h('i', { style: { transform: `scaleX(${Math.max(0.04, x.ms / max).toFixed(3)})` } })),
        h('b', {}, eta(x.ms)), h('em', {}, x.runs ? `${x.runs} run${x.runs === 1 ? '' : 's'}` : 'typical')))),
    t ? h('p', { class: 'cn-note' }, run ? [h('i', { class: 'cn-d live', 'aria-hidden': 'true' }), `Now: ${run.title || run.type} · ${dur(Date.now() - Date.parse(run.startedAt))} of ${eta(run.typicalMs)}`, t.queued ? ` · ${t.queued} waiting, clear in ${eta(t.clearInMs)}` : ''] : t.queued ? `${t.queued} waiting · clear in ${eta(t.clearInMs)}` : 'Nothing is running. One thing runs at a time, in the order you asked.') : null,
    h('footer', { class: 'cn-f' }, h('button', { class: 'linkish', onclick: () => { closeConn(); go('settings'); } }, 'Settings'), h('button', { class: 'linkish', onclick: () => { closeConn(); go('activity'); } }, 'Everything that ran'), h('span', { class: 'cn-esc' }, h('kbd', { class: 'k' }, 'Esc'))),
  ];
}
function drawConn() { if (CN.el) put(CN.el, connBody()); drawConnButton(); }
function openConn() {
  CN.el = h('div', { class: 'cn-pop', role: 'dialog', 'aria-label': 'Connections and turnarounds' });
  document.body.append(CN.el);
  const b = document.querySelector('.side-conn')?.getBoundingClientRect(), n = document.querySelector('nav.side')?.getBoundingClientRect();
  CN.el.style.left = `${Math.round((n?.right || 220) + 8)}px`;
  CN.el.style.bottom = `${Math.max(12, Math.round(innerHeight - (b?.bottom || innerHeight - 12)))}px`;
  drawConn();
  requestAnimationFrame(() => CN.el?.classList.add('open'));
  api('/api/turnarounds').then((t) => { CN.turn = t; drawConn(); }).catch(() => { CN.turn = CN.turn || { list: [], queued: 0 }; drawConn(); });
  if (Date.now() - CN.at > 60000) checkConn({ fresh: false });
}
function closeConn() { const el = CN.el; if (!el) return; CN.el = null; el.classList.remove('open'); setTimeout(() => el.remove(), 180); drawConnButton(); }
async function checkConn({ fresh = true } = {}) {
  if (CN.checking) return;
  CN.checking = true; if (fresh) drawConn();
  try { await loadSetup(fresh === true); CN.at = Date.now(); if (CN.el) CN.turn = await api('/api/turnarounds').catch(() => CN.turn); } catch {}
  CN.checking = false; drawConn();
}
document.addEventListener('pointerdown', (e) => { if (CN.el && !e.target.closest('.cn-pop, .side-conn')) closeConn(); });
// kept current without anyone asking: every few minutes while the window is in view, and whenever a job starts or ends
setInterval(() => { if (document.visibilityState === 'visible' && S.setup?.settings?.setupDone && !CN.checking) checkConn({ fresh: false }); }, 240000);

// ---- Esc goes back ------------------------------------------------------------------------------------------------------------
// Whatever is open on top closes itself first (a modal, a card, the reviewer, this popover). With nothing open, Esc leaves
// the page you are on and goes back to the Studio. Typing is never interrupted: Esc in a field only leaves the field.
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (CN.el) { e.preventDefault(); return closeConn(); }
  if (!S.setup?.settings?.setupDone) return;
  const box = e.target.closest?.('input, textarea, select, [contenteditable]');
  if (box) { if (!box.closest('.cl-panel')) box.blur(); return; }
  const onTop = !!document.querySelector('.cv-modal, .rw-modal, .fc-wrap:not(.embed), .vx-wrap, .drawer, dialog[open], #claude.open');
  // after every other listener had its turn: if none of them used this Esc, it means "back"
  setTimeout(() => {
    if (onTop || e.defaultPrevented) return;
    if (S.view === 'design') { designBack(); return; }
    go('overview');
  }, 0);
});

// ---- top level ---------------------------------------------------------------------------------------------------------------
async function refresh() {
  if (!S.setup) return;
  if (!S.setup.settings.setupDone) return renderWizard();
  renderShell();
}

// Activity lives inside Batches now ("Everything that ran"): one place for what runs
// Home, Studio, Batches, Tasks, Review and the Review Desk are one page now: Design (its tabs: Review, Pipeline, Tasks,
// Batches, Feed). The old names still work everywhere (go('studio') opens Design › Pipeline).
const VIEWS = { design: 'Studio', brands: 'Brands', references: 'References', settings: 'Settings', metrics: 'Usage', help: 'Help' };
// the menu, and the only navigation: where the work is (Studio = the chat and the tasks, Review), then what it runs on.
// Usage and Help sit at the bottom as two quiet links.
const NAV = [['studio', 'Studio', '✳'], ['review', 'Review', '◫'], ['brands', 'Brands', '◈'], ['references', 'References', '❖'], ['settings', 'Settings', '⚙']];
const INTO_DESIGN = { overview: 'overview', home: 'activity', studio: 'pipeline', canvas: 'pipeline', week: 'pipeline', batches: 'activity', activity: 'activity', tasks: 'brief', brief: 'brief', save: 'save', review: 'review', desk: 'review', requests: 'review' };

function renderShell() {
  const running = S.live.current;
  if (INTO_DESIGN[S.view]) { designTab(INTO_DESIGN[S.view]); S.view = 'design'; }
  if (S.view === 'claude') S.view = 'design';
  if (!VIEWS[S.view]) S.view = 'design';
  const waiting = designCount() || waitingCount();
  const side = h('nav', { class: 'side' },
    h('div', { class: 'logo' }, h('img', { src: 'icon.svg', alt: '' }), h('span', { class: 'side-label' }, 'Email Studio'),
      h('button', { class: 'side-min-btn small ghost', title: document.body.classList.contains('side-min') ? 'Show the menu' : 'Make the menu small', 'aria-label': 'Toggle the menu size', onclick: () => { const on = document.body.classList.toggle('side-min'); save('es.sideMin', on ? '1' : ''); renderShell(); } }, document.body.classList.contains('side-min') ? '»' : '«')),
    h('button', { class: 'nav-new', title: 'New design (N)', onclick: () => openNewDesign(CANVAS) }, h('span', { 'aria-hidden': 'true' }, '+'), h('span', { class: 'side-label' }, 'New design')),
    NAV.map(([k, label, ico]) => { const on = k === 'studio' ? S.view === 'design' && designAt() === 'home' : k === 'review' ? S.view === 'design' && designAt() === 'review' : S.view === k;
      return h('button', { class: `nav${on ? ' on' : ''}`, title: label, 'aria-current': on ? 'page' : null, onclick: () => go(k === 'studio' ? 'overview' : k) }, h('span', {}, ico), h('span', { class: 'side-label' }, label), k === 'review' && waiting ? h('span', { class: 'count warn' }, waiting) : null, k === 'studio' && running ? h('span', { class: 'count live', title: 'The studio is working' }, '') : null); }),
    claudeLive(),
    h('div', { class: 'side-foot' },
      h('div', { class: 'side-links' }, ['metrics', 'help'].map((k) => h('button', { class: `linkish${S.view === k ? ' on' : ''}`, onclick: () => go(k) }, VIEWS[k]))),
      connButton(),
      h('div', { class: 'mono side-ver' }, `v${S.setup.version}`),
    ),
  );
  const bars = h('div', { class: 'bars' }, S.view === 'design' ? null : batchStrip(CANVAS), slackBar(CANVAS));
  // Design keeps its page between live refreshes (an open review, the desk's frame, what you're typing): only the menu and
  // the bars above it are redrawn
  const kept = S.view === 'design' && $app.querySelector(':scope > .shell > .main-wrap > main.main-design');
  if (kept) {
    $app.querySelector(':scope > .shell > nav.side').replaceWith(side);
    $app.querySelector(':scope > .shell > .main-wrap > .bars')?.replaceWith(bars);
    return viewDesign(kept, CANVAS);
  }
  if (S.view !== 'design') leaveDesign();
  const main = h('main', { class: 'main' });
  $app.className = '';
  put($app, h('div', { class: 'shell' }, side, h('div', { class: 'main-wrap' }, bars, main)));
  ({ design: (m) => viewDesign(m, CANVAS), requests: viewRequests, activity: viewActivity, brands: viewBrands, references: (m) => viewReferences(m, CANVAS), settings: viewSettings, metrics: viewMetrics, help: viewHelp })[S.view](main);
}
// what the canvas needs from the app (it lives in canvas.js)
const CANVAS = {
  h, api, act, toast, put, add, ago, statePill, verdictPill, copyPill, sidePanel: (k, t, b) => sidePanel(k, t, b),
  refresh: () => refresh(), currentBrand: () => S.brand,
  activity: () => { const d = h('div', { class: 'bt-activity' }); viewActivity(d, { embedded: true }); return d; },
  newBatch: (o) => openNewBatch(CANVAS, o),
  assetsPanel: (slug, id, a, o) => assetsPanel(h, slug, id, a, o),
  openReview: (b, i) => openReview(b, i),
  openExtract: () => openExtract(),
  openAddBriefs: (slug, done) => openAddBriefs(slug, done),
  openBriefTemplate: (id) => openBriefTemplate(id),
  addByHand:() => { S.editBrand = null; refresh(); },
  editBrand: (slug) => { S.editBrand = slug; refresh(); },
  commentsPanel: (b, i, f, reopen) => commentsPanel(b, i, f, reopen),
  findDesign: (c, done) => findDesign({ ...c, brandName: S.setup.brands.find((x) => x.slug === c.brand)?.name }, CANVAS, done),
  go: (v) => go(v),
  askClaude: (t, o) => askClaude(t, o),
  brands: () => S.setup?.brands || [],
  live: () => S.live || {},
  name: () => (S.setup?.settings?.reviewer || '').split(' ')[0],
  page: () => `${VIEWS[S.view] || S.view} page${S.brand ? `, brand ${S.brand}` : ''}`,
  liveJob: (c) => {
    const cur = S.live.current;
    if (cur && cur.brand === c.brand && cur.target === c.id) { const s = (cur.steps || []).slice(-1)[0]; return { state: 'running', title: cur.title, step: s?.now || s?.label || 'Starting', steps: (cur.steps || []).map((x) => ({ label: x.label, status: x.status })), startedAt: cur.startedAt }; }
    const q = S.live.queue || [];
    const i = q.findIndex((j) => j.brand === c.brand && j.target === c.id);
    return i >= 0 ? { state: 'queued', title: q[i].title, ahead: i + (cur ? 1 : 0) } : null;
  },
  liveText: (c) => (S.live.current?.target === c.id && S.live.current?.brand === c.brand ? S.live.current.steps?.slice(-1)[0]?.now || S.live.current.steps?.slice(-1)[0]?.label : null),
};

function go(v) {
  if (INTO_DESIGN[v]) { designTab(INTO_DESIGN[v]); v = 'design'; }
  S.view = v;
  save('es.view', v);
  refresh();
}

// ======================================================================================================================
// Setup wizard (first run)
// ======================================================================================================================
const WIZ = ['Welcome', 'Claude', 'Figma', 'Your board', 'Klaviyo', 'First brand', 'Learn the brand', 'How it runs'];

function renderWizard() {
  const i = Math.min(S.wizard, WIZ.length - 1);
  const side = h('aside', { class: 'wiz-side' },
    h('div', { class: 'logo' }, h('img', { src: 'icon.svg', alt: '' }), 'Email Studio'),
    // every step can be opened directly, and the whole setup can be skipped: it's all in Settings and Brands later
    WIZ.map((name, n) => h('button', { class: `wiz-step${n === i ? ' on' : ''}${n < i ? ' done' : ''}`, title: `Go to ${name}`, onclick: () => wizGo(n) }, h('span', { class: 'n' }, n < i ? '✓' : n + 1), h('span', {}, name))),
    h('button', { class: 'ghost small wiz-skip', onclick: async () => {
      if (!confirm('Skip the setup and open the studio? You can connect Figma, your board and brands any time in Settings and Brands, or run the setup again from Settings.')) return;
      await api('/api/settings', { method: 'PUT', body: { setupDone: true, reviewer: S.setup.settings.reviewer || '' } });
      S.wizard = 0;
      save('es.wizard', '0');
      await loadSetup();
      refresh();
    } }, 'Skip setup →'),
    h('div', { class: 'foot' }, 'Everything stays on this computer. You can change every answer later in Settings.'),
  );
  const main = h('main', { class: 'wiz-main' });
  $app.className = '';
  put($app, h('div', { class: 'wizard' }, side, main));
  [wizWelcome, wizClaude, wizFigma, wizBoard, wizKlaviyo, wizBrand, wizLearn, wizRun][i](main);
}
function wizGo(n) {
  if (S.setup.settings.setupDone || n >= WIZ.length) {
    S.wizard = 0;
    save('es.wizard', '0');
    return refresh();
  }
  S.wizard = n;
  save('es.wizard', String(n));
  renderWizard();
  window.scrollTo(0, 0);
}
function wizNav(main, { next = true, nextLabel = 'Continue', canNext = true, onNext, skip } = {}) {
  const i = S.wizard;
  add(main, h('div', { class: 'wiz-nav' },
    i > 0 ? h('button', { class: 'ghost', onclick: () => wizGo(i - 1) }, '← Back') : null,
    next ? act(nextLabel, async () => {
      if (onNext) await onNext();
      wizGo(i + 1);
    }, 'primary') : null,
    skip ? h('button', { class: 'ghost', onclick: () => wizGo(i + 1) }, skip) : null,
  ));
  if (!canNext) main.querySelector('.wiz-nav .primary')?.setAttribute('disabled', '');
}

function wizWelcome(main) {
  const name = h('input', { type: 'text', value: S.setup.settings.reviewer || '', placeholder: 'e.g. Sam' });
  add(main, 
    h('h1', {}, 'Your week of emails, built before Monday.'),
    h('p', { class: 'lead' }, 'Email Studio reads the briefs on your Asana, ClickUp or Monday board and builds each email in your Figma file, only from emails the brand already approved. You review and approve every one. It never posts anything for you.'),
    h('div', { class: 'card flat', style: { marginTop: '26px' } },
      h('h3', {}, 'What you need (setup takes about 10 minutes)'),
      [
        ['✳', 'A Claude Pro, Max or Team plan', 'Claude does the work, on your plan. The free plan doesn’t include Claude Code.'],
        ['◧', 'Figma, with edit access to the brand’s file', 'The file that holds the brand’s approved emails. A paid Figma seat is recommended for the Figma connection.'],
        ['▤', 'Asana, ClickUp or Monday', 'Where the email briefs live. You’ll make a personal access token (2 minutes; we show you how).'],
        ['✉', 'Your email plugin in Figma (e.g. Emailify)', 'You still set links and export with it. That stays your last step.'],
      ].map(([ic, t, d]) => h('div', { class: 'need' }, h('span', { class: 'ic' }, ic), h('div', {}, h('b', {}, t), h('div', { class: 'muted small' }, d)))),
    ),
    h('label', { class: 'field', style: { marginTop: '22px', maxWidth: '360px' } }, h('span', {}, 'Your name'), name, h('small', {}, 'Shown on approvals ("Approved by …").')),
  );
  wizNav(main, { nextLabel: 'Start setup', onNext: async () => api('/api/settings', { method: 'PUT', body: { reviewer: name.value.trim() } }) });
}

function wizClaude(main) {
  const c = S.setup.claude;
  const line = !c.installed
    ? statusLine('✗', 'Claude Code isn’t installed', 'Run the installer again (Install Email Studio). It installs Claude Code with Anthropic’s official installer.')
    : c.loggedIn
      ? statusLine('✓', `Signed in to Claude${c.subscriptionType ? ` (${c.subscriptionType} plan)` : ''}`, `Claude Code ${c.version || ''} · ${c.authMethod === 'claude.ai' ? 'billed to your Claude plan' : c.authMethod || ''}`)
      : statusLine('○', 'Not signed in yet', 'Press “Sign in”: a Terminal window opens and your browser shows claude.ai. Sign in there yourself, then come back and press “Check again”.');
  add(main, 
    h('h1', {}, 'Sign in to Claude'),
    h('p', { class: 'lead' }, 'The studio works through Claude Code on this computer, on your own Claude plan. You sign in once; the studio never sees your password.'),
    line,
    c.apiKeyInEnv ? h('p', { class: 'chip flag', style: { marginTop: '12px' } }, 'ANTHROPIC_API_KEY is set on this computer, so Claude Code may bill that API key instead of your plan. Remove it from your shell profile if that’s not what you want.') : null,
    h('div', { class: 'row', style: { marginTop: '16px' } },
      c.installed && !c.loggedIn ? act('Sign in', async () => {
        await api('/api/claude/login', { method: 'POST' });
        toast('A Terminal window opened. Follow it, then press “Check again”.');
      }, 'primary') : null,
      act('Check again', async () => {
        await loadSetup(true);
        renderWizard();
      }),
    ),
  );
  wizNav(main, { canNext: c.loggedIn });
}

function statusLine(icon, title, detail) {
  const cls = icon === '✓' ? 'ok' : icon === '✗' ? 'bad' : 'warn';
  return h('div', { class: 'status-line' }, h('span', { class: `big r-${cls === 'ok' ? 'PASS' : cls === 'bad' ? 'FAIL' : 'WARN'}` }, icon), h('div', {}, h('b', {}, title), detail ? h('div', { class: 'muted small' }, detail) : null));
}

function wizFigma(main) {
  const f = S.setup.figmaMcp;
  const conn = S.setup.connections.figma;
  const tok = h('input', { type: 'password', placeholder: 'figd_…', autocomplete: 'off' });
  add(main, 
    h('h1', {}, 'Connect Figma'),
    h('p', { class: 'lead' }, 'Two connections. The first lets Claude build in your Figma files; the second (optional) gives the studio free previews and automatic checks.'),
    h('div', { class: 'card flat stack' },
      h('h3', {}, '1 · Figma for Claude (required)'),
      f.connected ? statusLine('✓', 'Figma is connected to Claude Code', f.url || '') : f.configured ? statusLine('○', 'Added, but not signed in yet', 'Press “Sign in to Figma”, allow access in your browser, then “Check again”.') : statusLine('○', 'Not connected yet', 'Press “Connect Figma”. A Terminal window opens and your browser asks you to allow access.'),
      h('div', { class: 'row' },
        !f.connected ? act(f.configured ? 'Sign in to Figma' : 'Connect Figma', async () => {
          const r = await api('/api/figma/connect', { method: 'POST' });
          toast(r.opened ? 'Follow the Terminal window and your browser, then press “Check again”.' : 'Figma is connected.');
        }, 'primary') : null,
        act('Check again', async () => {
          await loadSetup(true);
          renderWizard();
        }),
        f.connected ? act('Test from the studio (about $0.01)', async () => {
          await api('/api/figma/check', { method: 'POST' });
          toast('Checking… the result shows in Activity in about 20 seconds.');
        }) : null,
      ),
    ),
    h('div', { class: 'card flat stack', style: { marginTop: '14px' } },
      h('h3', {}, '2 · Figma token (optional, recommended)'),
      conn.set ? statusLine('✓', `Token saved for ${conn.name || conn.email || 'your Figma account'}`, `ends in …${conn.last4}`) : h('p', { class: 'muted' }, 'Without it everything still works; with it the studio shows email previews and runs the preflight checks for free, without using Claude.'),
      h('ol', { class: 'steps-howto' },
        h('li', {}, 'In Figma: your avatar (top left) → ', h('b', {}, 'Settings'), ' → ', h('b', {}, 'Security'), ' → ', h('b', {}, 'Personal access tokens'), ' → Generate new token.'),
        h('li', {}, 'Name it “Email Studio”. Scopes: ', h('b', {}, 'File content: Read-only'), ', ', h('b', {}, 'File comments: Read-only'), ' (so the reviewer reads the client’s Figma comments) and ', h('b', {}, 'Current user: Read'), '. Copy the token.'),
      ),
      h('div', { class: 'row' }, h('div', { style: { flex: '1', minWidth: '240px' } }, tok), act('Save token', async () => {
        const r = await api('/api/connections/figma', { method: 'PUT', body: { token: tok.value } });
        S.setup.connections = r.connections;
        toast(`Figma token works: ${r.who.name || r.who.email}`);
        renderWizard();
      })),
      h('p', { class: 'small muted' }, 'Tokens are saved only on this computer, in your studio’s secrets folder. Claude never reads them.'),
    ),
  );
  wizNav(main, { canNext: f.connected, skip: f.connected ? null : 'Skip for now' });
}

// Klaviyo is optional and read-only: templates, flows and campaigns show up in References
function wizKlaviyo(main) {
  const conn = S.setup.connections.klaviyo || { set: false };
  const key = h('input', { type: 'password', placeholder: 'pk_…', autocomplete: 'off', 'aria-label': 'Klaviyo private API key' });
  add(main,
    h('h1', {}, 'Connect Klaviyo (optional)'),
    h('p', { class: 'lead' }, 'With a read-only key the studio lists your Klaviyo templates in References, next to your Figma designs, and counts your flows and campaigns. It never writes to Klaviyo, never sends and never schedules.'),
    h('div', { class: 'card flat stack' },
      h('h3', {}, 'Klaviyo read-only key'),
      conn.set ? statusLine('✓', `Connected to ${conn.name || 'your Klaviyo account'}`, `ends in …${conn.last4}`) : h('p', { class: 'muted' }, 'Skip this if you don’t use Klaviyo, or add it later in Settings → Connections.'),
      h('ol', { class: 'steps-howto' },
        h('li', {}, 'In Klaviyo: your account name (bottom left) → ', h('b', {}, 'Settings'), ' → ', h('b', {}, 'API keys'), ' → ', h('b', {}, 'Create Private API Key'), '.'),
        h('li', {}, 'Name it “Email Studio” and choose ', h('b', {}, 'Read-only Key'), '. Copy the key.'),
      ),
      h('div', { class: 'row' }, h('div', { style: { flex: '1', minWidth: '240px' } }, key), act(conn.set ? 'Replace key' : 'Save key', async () => {
        const r = await api('/api/connections/klaviyo', { method: 'PUT', body: { token: key.value } });
        S.setup.connections = r.connections;
        toast(`Klaviyo works: ${r.who.name || 'connected'}. Your templates are in References.`);
        renderWizard();
      })),
      h('p', { class: 'small muted' }, 'The key is saved only on this computer, in your studio’s secrets folder. Claude never reads it.'),
    ),
    h('details', { class: 'card flat stack', style: { marginTop: '14px' } },
      h('summary', {}, 'Also want to ask Claude about your Klaviyo account? (separate, optional)'),
      h('p', { class: 'muted' }, 'Klaviyo publishes its own connector for Claude: metrics, segments and flows in a chat. The studio doesn’t need it. In a terminal:'),
      h('pre', { class: 'mono small' }, 'claude mcp add --transport http klaviyo https://mcp.klaviyo.com/mcp'),
      h('p', { class: 'small muted' }, 'Then run claude, type /mcp, choose klaviyo and sign in to Klaviyo in your browser. Review the permissions it asks for: that connector can do more than read.'),
    ),
  );
  wizNav(main, { skip: conn.set ? null : 'Skip: no Klaviyo' });
}

function wizBoard(main) {
  const cur = S.setup.connections;
  let tool = localStorage.getItem('es.tool') || (cur.clickup.set && !cur.asana.set ? 'clickup' : 'asana');
  const box = h('div');
  const draw = () => {
    const tok = h('input', { type: 'password', placeholder: tool === 'asana' ? '2/1234…' : tool === 'monday' ? 'eyJ…' : 'pk_…', autocomplete: 'off' });
    const c = cur[tool];
    put(box, 
      h('div', { class: 'seg', style: { marginBottom: '16px' } }, PM_TOOLS.map((t) => h('button', { class: tool === t ? 'on' : '', onclick: () => { tool = t; save('es.tool', t); draw(); } }, pmName(t)))),
      h('div', { class: 'card flat stack' },
        c.set ? statusLine('✓', `Connected as ${c.name || c.email}`, `token ends in …${c.last4}`) : null,
        h('h3', {}, `Make a personal access token in ${pmName(tool)}`),
        tool === 'monday'
          ? h('ol', { class: 'steps-howto' }, h('li', {}, 'In monday.com: your avatar (top right) → ', h('b', {}, 'Developers'), ' → ', h('b', {}, 'My access tokens'), '.'), h('li', {}, 'Press ', h('b', {}, 'Show'), ' and copy the token. (Admins also find it under Administration → Connections → API.)'))
          : tool === 'asana'
          ? h('ol', { class: 'steps-howto' }, h('li', {}, 'Open ', h('a', { href: 'https://app.asana.com/0/my-apps', target: '_blank', rel: 'noopener' }, 'app.asana.com/0/my-apps'), ' (Asana → My settings → Apps → Developer apps).'), h('li', {}, 'Press ', h('b', {}, 'Create new token'), ', name it “Email Studio”, agree, and copy it.'))
          : h('ol', { class: 'steps-howto' }, h('li', {}, 'In ClickUp: your avatar → ', h('b', {}, 'Settings'), ' → ', h('b', {}, 'Apps'), '.'), h('li', {}, 'Under API Token press ', h('b', {}, 'Generate'), ' (or Copy). It starts with pk_.')),
        h('div', { class: 'row' }, h('div', { style: { flex: '1', minWidth: '240px' } }, tok), act(c.set ? 'Replace token' : 'Connect', async () => {
          const r = await api(`/api/connections/${tool}`, { method: 'PUT', body: { token: tok.value } });
          S.setup.connections = r.connections;
          Object.assign(cur, r.connections);
          toast(`Connected to ${pmName(tool)} as ${r.who.name}`);
          draw();
          main.querySelector('.wiz-nav .primary')?.removeAttribute('disabled');
        }, 'primary')),
        h('p', { class: 'small muted' }, 'The studio only reads your board. It never comments on, moves or edits a task.'),
      ),
    );
  };
  draw();
  add(main, h('h1', {}, 'Connect your board'), h('p', { class: 'lead' }, 'Where your email briefs live. The studio checks it with plain code (no AI, no usage) and only calls Claude when a brief is ready.'), box);
  // no board yet: briefs can come in by link or text later (＋ Add briefs)
  add(main, h('p', { class: 'small muted' }, 'No project tool, or not ready to connect it? Skip this: you can add briefs from a Google Doc, a task link or pasted text, and connect a board any time.'));
  wizNav(main, { canNext: PM_TOOLS.some((t) => cur[t]?.set), skip: 'Skip: I’ll add briefs by link or text' });
}

// the brand form is used by the wizard and by Brands → Edit
function brandForm(existing, onSaved) {
  const conns = S.setup.connections;
  const b = existing || { pm: { tool: PM_TOOLS.find((t) => conns[t]?.set) || 'asana', asana: {}, clickup: {}, monday: {}, ready: [], edits: [], designed: [] }, figma: {}, fonts: { allowed: [] } };
  const v = {
    name: h('input', { type: 'text', value: b.name || '', placeholder: 'e.g. Northwind Apparel' }),
    code: h('input', { type: 'text', value: b.code || '', placeholder: 'e.g. NW', maxlength: 6 }),
    website: h('input', { type: 'url', value: b.website || '', placeholder: 'https://brand.com' }),
    figmaUrl: h('input', { type: 'url', value: b.figma?.fileUrl || '', placeholder: 'https://www.figma.com/design/…' }),
    fonts: h('input', { type: 'text', value: (b.fonts?.allowed || []).join(', '), placeholder: 'leave empty until the brand is learned' }),
  };
  const nameFilter = h('input', { type: 'text', value: b.pm?.nameFilter || '', placeholder: b.name ? `e.g. ${b.name}` : 'e.g. the brand name' });
  const pm = { tool: b.pm.tool, workspace: b.pm.asana?.workspaceGid || b.pm.clickup?.teamId || '', project: b.pm.asana?.projectGid || b.pm.clickup?.listId || b.pm.monday?.boardId || '', projectName: b.pm.asana?.projectName || b.pm.clickup?.listName || b.pm.monday?.boardName || '', workspaceName: b.pm.monday?.workspaceName || '', statusField: b.pm.statusField || '', ready: [...(b.pm.ready || [])], edits: [...(b.pm.edits || [])], designed: [...(b.pm.designed || [])] };
  const fig = { pageId: b.figma?.brandPageId || '', pages: null, fileName: b.figma?.fileName || '' };
  // more places with approved emails: other pages of this file, last year's file, a sister brand's file…
  const sources = (b.figma?.sources || []).map((x) => ({ ...x, pages: [...(x.pages || [])] }));
  for (const r of b.figma?.referenceFiles || []) if (r?.key && !sources.some((x) => x.fileKey === r.key)) sources.push({ fileKey: r.key, fileName: r.name || '', fileUrl: r.url || '', pages: [] });
  const add = { url: h('input', { type: 'url', placeholder: 'Paste a Figma link: a page of this file, or another file' }), pages: null, picked: new Set(), info: null };
  let fields = [];
  const pmBox = h('div', { class: 'stack' });
  // more boards for this brand (a client's Asana project next to the internal ClickUp list…)
  const boards = (b.pm?.sources || []).map((x) => JSON.parse(JSON.stringify(x)));
  const moreBox = h('div', { class: 'sources' });
  const figBox = h('div', { class: 'stack' });

  const selectOf = (items, value, onchange, placeholder) => {
    const s = h('select', { onchange: (e) => onchange(e.target.value) }, h('option', { value: '' }, placeholder), items.map((it) => h('option', { value: it.id, selected: it.id === value }, it.name)));
    return s;
  };
  const optsOf = (list, picked) => h('div', { class: 'opts' }, list.map((o) => {
    const el = h('button', { class: `opt${picked.includes(o) ? ' on' : ''}`, type: 'button' }, o);
    el.onclick = () => {
      const i = picked.indexOf(o);
      if (i >= 0) picked.splice(i, 1);
      else picked.push(o);
      el.classList.toggle('on');
    };
    return el;
  }));

  let noBoard = !!existing && !existing.pm?.tool;
  async function drawPm() {
    const tools = PM_TOOLS.filter((t) => conns[t]?.set);
    const noneToggle = h('label', { class: 'row small', style: { gap: '8px', marginBottom: '10px' } }, h('input', { type: 'checkbox', checked: noBoard, onchange: (e) => { noBoard = e.target.checked; drawPm(); } }), 'No board for this brand yet: I’ll add briefs by link or text');
    if (tools.length && noBoard) return put(pmBox, noneToggle, h('p', { class: 'muted small' }, 'Add this brand’s briefs with ＋ Add briefs on the Studio: a Google, ClickUp or Monday doc, one task’s link, or pasted text.'));
    if (!tools.length) return put(pmBox, h('p', { class: 'muted' }, 'No board connected, and that’s fine: save the brand and add its briefs with ＋ Add briefs on the Studio (a doc link, a task link or pasted text). To watch a board, connect Asana, ClickUp or Monday in Settings → Connections.'));
    if (!tools.includes(pm.tool)) pm.tool = tools[0];
    put(pmBox, h('p', { class: 'muted small' }, 'Loading your workspaces…'));
    try {
      const ws = await api(`/api/pm/workspaces?tool=${pm.tool}`);
      if (!pm.workspace && ws.length === 1) pm.workspace = ws[0].id;
      const projects = pm.workspace ? await api(`/api/pm/projects?tool=${pm.tool}&workspace=${pm.workspace}`) : [];
      fields = pm.project ? await api(`/api/pm/fields?tool=${pm.tool}&project=${pm.project}`) : [];
      if (!pm.statusField && fields.length) pm.statusField = (fields.find((f) => /status/i.test(f.name) && f.options.length) || fields[0]).name;
      const field = fields.find((f) => f.name === pm.statusField);
      put(pmBox, noneToggle,
        tools.length > 1 ? h('div', { class: 'seg' }, tools.map((t) => h('button', { type: 'button', class: pm.tool === t ? 'on' : '', onclick: () => { pm.tool = t; pm.workspace = pm.project = pm.statusField = ''; drawPm(); } }, pmName(t)))) : null,
        h('label', { class: 'field' }, h('span', {}, 'Workspace'), selectOf(ws, pm.workspace, (x) => { pm.workspace = x; pm.project = ''; drawPm(); }, 'Choose a workspace')),
        pm.workspace ? h('label', { class: 'field' }, h('span', {}, pm.tool === 'asana' ? 'Project with this brand’s email briefs' : pm.tool === 'monday' ? 'Board with this brand’s email briefs' : 'List with this brand’s email briefs'), selectOf(projects, pm.project, (x) => { const p = projects.find((y) => y.id === x); pm.project = x; pm.projectName = p?.board || p?.name || ''; pm.workspaceName = p?.workspace || ''; pm.statusField = ''; drawPm(); }, 'Choose…')) : null,
        pm.project ? h('label', { class: 'field' }, h('span', {}, 'Only briefs whose name contains (optional)'), nameFilter, h('small', {}, 'For a list shared by several brands, e.g. “(PD) Tasks”: the brand’s name as it appears in the task names. Separate alternatives with commas.')) : null,
        pm.project ? h('label', { class: 'field' }, h('span', {}, 'Which field says a brief is ready?'), selectOf(fields.map((f) => ({ id: f.name, name: f.name === '(section)' ? (pm.tool === 'monday' ? 'The group it sits in' : 'The column (section) it sits in') : f.name === '(status)' ? 'The task status' : f.name })), pm.statusField, (x) => { pm.statusField = x; pm.ready = []; pm.edits = []; pm.designed = []; drawPm(); }, 'Choose…'), h('small', {}, 'Tip: a status field is more reliable than the column. Briefs often sit in the wrong column.')) : null,
        field?.options.length ? h('div', { class: 'stack' },
          h('label', { class: 'field' }, h('span', {}, 'Ready to design'), optsOf(field.options, pm.ready)),
          h('label', { class: 'field' }, h('span', {}, 'Needs edits to an existing template (optional)'), optsOf(field.options, pm.edits)),
          h('label', { class: 'field' }, h('span', {}, 'Already designed, approved or done'), optsOf(field.options, pm.designed)),
        ) : null,
      );
    } catch (e) {
      put(pmBox, h('p', { class: 'chip flag' }, e.message));
    }
  }
  async function drawFig() {
    put(figBox, 
      h('label', { class: 'field' }, h('span', {}, 'Figma file with the brand’s approved emails (this year)'), v.figmaUrl, h('small', {}, 'Open the file in Figma → Share → Copy link. Paste it here. Make sure you can edit it.')),
      fig.pages ? h('label', { class: 'field' }, h('span', {}, 'Page with the approved emails'), selectOf(fig.pages, fig.pageId, (x) => (fig.pageId = x), 'Choose a page')) : null,
      !conns.figma.set && v.figmaUrl.value ? h('p', { class: 'small muted' }, 'Tip: open the page with the approved emails and copy its link (it includes the page). Without a Figma token, the studio finds the page itself.') : null,
      h('div', { class: 'sources' },
        h('div', { class: 'row spread' }, h('span', { class: 'small', style: { fontWeight: 500 } }, 'More approved emails'), h('span', { class: 'muted small' }, sources.length ? `${sources.length} more place${sources.length > 1 ? 's' : ''}` : 'optional')),
        h('p', { class: 'muted small' }, 'Other pages of this file, last year’s file, or any file with emails this brand approved. The librarian reads them all when it learns the brand; the maker can build from any of them.'),
        sources.length ? h('ul', { class: 'srclist' }, sources.map((x, n) => h('li', {},
          h('div', {}, h('div', {}, x.fileName || x.fileKey, x.fileKey === fileKeyOf(v.figmaUrl.value) ? h('span', { class: 'chip', style: { marginLeft: '6px' } }, 'this file') : null), h('div', { class: 'muted small' }, x.pages?.length ? x.pages.map((p) => p.name || p.id).join(' · ') : 'every page')),
          h('button', { class: 'small ghost', title: 'Remove', onclick: () => { sources.splice(n, 1); drawFig(); } }, '✕'),
        ))) : null,
        h('div', { class: 'row' }, add.url, act('Look up', lookUp, 'small')),
        add.info ? h('p', { class: 'small' }, add.info) : null,
        add.pages ? h('div', { class: 'stack', style: { marginTop: '6px' } },
          h('div', { class: 'small muted' }, 'Choose the pages with approved emails (none = every page):'),
          h('div', { class: 'pagepick' }, add.pages.map((p) => h('label', { class: 'small' }, h('input', { type: 'checkbox', checked: add.picked.has(p.id), onchange: (e) => (e.target.checked ? add.picked.add(p.id) : add.picked.delete(p.id)) }), p.name))),
          h('div', { class: 'row' }, h('button', { class: 'small primary', onclick: addSource }, 'Add'), h('button', { class: 'small ghost', onclick: () => { add.pages = null; add.info = null; add.url.value = ''; drawFig(); } }, 'Cancel')),
        ) : null,
      ),
    );
  }
  function fileKeyOf(u) {
    return (String(u || '').match(/figma\.com\/(?:design|file)\/([A-Za-z0-9]+)(?:\/branch\/([A-Za-z0-9]+))?/) || []).slice(1).filter(Boolean).pop() || '';
  }
  async function lookUp() {
    const u = add.url.value.trim();
    if (!u) throw new Error('Paste a Figma link first.');
    const r = await api(`/api/figma/file?url=${encodeURIComponent(u)}`);
    add.file = { fileKey: r.fileKey, fileName: r.name || '', fileUrl: u };
    add.picked = new Set(r.nodeId && (r.pages || []).some((p) => p.id === r.nodeId) ? [r.nodeId] : []);
    if (r.pages) {
      add.pages = r.pages.filter((p) => !(r.fileKey === fileKeyOf(v.figmaUrl.value) && p.id === fig.pageId));
      add.info = `${r.name || 'File'} · ${r.pages.length} page${r.pages.length > 1 ? 's' : ''}`;
    } else {
      // no Figma token: keep the link's page if it has one; the librarian looks inside with the Figma connection
      add.pages = null;
      add.info = null;
      addSource(r.nodeId ? [{ id: r.nodeId, name: `page ${r.nodeId}` }] : []);
      return;
    }
    drawFig();
  }
  function addSource(pagesIn) {
    const pages = Array.isArray(pagesIn) ? pagesIn : (add.pages || []).filter((p) => add.picked.has(p.id)).map((p) => ({ id: p.id, name: p.name }));
    const same = sources.find((x) => x.fileKey === add.file.fileKey);
    if (same) same.pages = same.pages?.length && pages.length ? [...same.pages, ...pages.filter((p) => !same.pages.some((q) => q.id === p.id))] : [];
    else sources.push({ ...add.file, pages });
    add.pages = null;
    add.info = null;
    add.url.value = '';
    toast('Added. Save the brand, then Learn it again to read the new emails.');
    drawFig();
  }
  v.figmaUrl.addEventListener('change', async () => {
    if (!v.figmaUrl.value) return;
    try {
      const r = await api(`/api/figma/file?url=${encodeURIComponent(v.figmaUrl.value)}`);
      fig.pages = r.pages;
      fig.fileName = r.name || '';
      if (r.nodeId && !fig.pageId) fig.pageId = r.nodeId;
      drawFig();
    } catch (e) {
      toast(e.message, true);
    }
  });
  function boardLabel(x) {
    const where = x.tool === 'asana' ? x.asana?.projectName || 'Asana project' : x.tool === 'monday' ? x.monday?.boardName || 'Monday board' : x.clickup?.listName || 'ClickUp list';
    const filter = [x.nameFilter ? `name contains “${x.nameFilter}”` : null, x.fieldFilter?.field && x.fieldFilter?.value ? `${x.fieldFilter.field} = ${x.fieldFilter.value}` : null].filter(Boolean).join(' · ');
    return { where: `${pmName(x.tool)} · ${where}`, filter: filter || 'every task' };
  }
  function drawMore(editing = null) {
    put(moreBox,
      h('div', { class: 'row spread' }, h('span', { class: 'small', style: { fontWeight: 500 } }, 'More boards'), h('span', { class: 'muted small' }, boards.length ? `${boards.length} more` : 'optional')),
      h('p', { class: 'muted small' }, 'Another place this brand’s briefs live, e.g. the client’s Asana project next to your ClickUp list. The same email on two boards shows once, linked to both.'),
      boards.length ? h('ul', { class: 'srclist' }, boards.map((x, n) => { const l = boardLabel(x); return h('li', {}, h('div', {}, h('div', {}, l.where), h('div', { class: 'muted small' }, `${l.filter} · ready: ${(x.ready || []).join(', ') || '—'}`)), h('div', { class: 'row' }, h('button', { class: 'small ghost', onclick: () => drawMore(n) }, 'Edit'), h('button', { class: 'small ghost', title: 'Remove', onclick: () => { boards.splice(n, 1); drawMore(); } }, '✕'))); })) : null,
      editing === null ? h('button', { class: 'small', onclick: () => drawMore(-1) }, '+ Add another board') : boardEditor(editing),
    );
  }
  function boardEditor(n) {
    const tools = PM_TOOLS.filter((t) => conns[t]?.set);
    const box = h('div', { class: 'card flat stack', style: { marginTop: '6px' } });
    if (!tools.length) return h('p', { class: 'muted small' }, 'Connect Asana, ClickUp or Monday first (Settings → Connections).');
    const x = n >= 0 ? JSON.parse(JSON.stringify(boards[n])) : { tool: tools.includes('asana') && pm.tool !== 'asana' ? 'asana' : tools[0], asana: {}, clickup: {}, monday: {}, ready: [], edits: [], designed: [], nameFilter: '', fieldFilter: { field: '', value: '' } };
    x.fieldFilter ||= { field: '', value: '' };
    x.asana ||= {};
    x.clickup ||= {};
    x.monday ||= {};
    const st = { ws: [], projects: [], fields: [] };
    const nameIn = h('input', { type: 'text', value: x.nameFilter || '', placeholder: 'optional, e.g. the brand name', oninput: (e) => (x.nameFilter = e.target.value.trim()) });
    // Monday has one "workspace" (the account): its boards are listed together
    const ids = () => (x.tool === 'asana' ? { ws: x.asana.workspaceGid, project: x.asana.projectGid } : x.tool === 'monday' ? { ws: st.ws[0]?.id, project: x.monday.boardId } : { ws: x.clickup.teamId, project: x.clickup.listId });
    async function load() {
      put(box, h('p', { class: 'muted small' }, 'Loading…'));
      try {
        st.ws = await api(`/api/pm/workspaces?tool=${x.tool}`);
        if (!ids().ws && st.ws.length === 1) x.tool === 'asana' ? (x.asana.workspaceGid = st.ws[0].id) : x.tool === 'clickup' ? (x.clickup.teamId = st.ws[0].id) : null;
        st.projects = ids().ws ? await api(`/api/pm/projects?tool=${x.tool}&workspace=${ids().ws}`) : [];
        st.fields = ids().project ? await api(`/api/pm/fields?tool=${x.tool}&project=${ids().project}`) : [];
        if (!x.statusField && st.fields.length) x.statusField = (st.fields.find((f) => /status/i.test(f.name) && f.options.length) || st.fields[0]).name;
        draw();
      } catch (e) {
        put(box, h('p', { class: 'chip flag' }, e.message));
      }
    }
    function draw() {
      const field = st.fields.find((f) => f.name === x.statusField);
      const ffield = st.fields.find((f) => f.name === x.fieldFilter.field);
      put(box,
        tools.length > 1 ? h('div', { class: 'seg' }, tools.map((t) => h('button', { type: 'button', class: x.tool === t ? 'on' : '', onclick: () => { x.tool = t; x.statusField = ''; x.ready = []; x.edits = []; x.designed = []; x.fieldFilter = { field: '', value: '' }; load(); } }, pmName(t)))) : null,
        h('label', { class: 'field' }, h('span', {}, 'Workspace'), selectOf(st.ws, ids().ws, (v) => { x.tool === 'asana' ? Object.assign(x.asana, { workspaceGid: v, projectGid: '' }) : x.tool === 'monday' ? Object.assign(x.monday, { boardId: '' }) : Object.assign(x.clickup, { teamId: v, listId: '' }); load(); }, 'Choose a workspace')),
        ids().ws ? h('label', { class: 'field' }, h('span', {}, x.tool === 'asana' ? 'Project' : x.tool === 'monday' ? 'Board' : 'List'), selectOf(st.projects, ids().project, (v) => { const p = st.projects.find((y) => y.id === v); const name = p?.name || ''; x.tool === 'asana' ? Object.assign(x.asana, { projectGid: v, projectName: name }) : x.tool === 'monday' ? Object.assign(x.monday, { boardId: v, boardName: p?.board || name, workspaceName: p?.workspace || '' }) : Object.assign(x.clickup, { listId: v, listName: name }); x.statusField = ''; x.ready = []; x.edits = []; x.designed = []; load(); }, 'Choose…')) : null,
        ids().project ? h('div', { class: 'grid2' },
          h('label', { class: 'field' }, h('span', {}, 'Only tasks whose name contains'), nameIn),
          h('label', { class: 'field' }, h('span', {}, 'Or only tasks where this field…'), selectOf(st.fields.filter((f) => f.options.length).map((f) => ({ id: f.name, name: f.name === '(section)' ? (x.tool === 'monday' ? 'Group' : 'Column (section)') : f.name === '(status)' ? 'Status' : f.name })), x.fieldFilter.field, (v) => { x.fieldFilter = { field: v, value: '' }; draw(); }, 'no field filter'),
            ffield ? selectOf(ffield.options.map((o) => ({ id: o, name: o })), x.fieldFilter.value, (v) => (x.fieldFilter.value = v), '…is (choose)') : null, h('small', {}, 'For a project shared by several brands, e.g. Account (PD) = the brand.')),
        ) : null,
        ids().project ? h('label', { class: 'field' }, h('span', {}, 'Which field says a brief is ready?'), selectOf(st.fields.map((f) => ({ id: f.name, name: f.name === '(section)' ? (x.tool === 'monday' ? 'The group' : 'The column (section)') : f.name === '(status)' ? 'The task status' : f.name })), x.statusField, (v) => { x.statusField = v; x.ready = []; x.edits = []; x.designed = []; draw(); }, 'Choose…')) : null,
        field?.options.length ? h('div', { class: 'stack' },
          h('label', { class: 'field' }, h('span', {}, 'Ready to design'), optsOf(field.options, x.ready)),
          h('label', { class: 'field' }, h('span', {}, 'Needs edits (optional)'), optsOf(field.options, x.edits)),
          h('label', { class: 'field' }, h('span', {}, 'Already designed or sent (optional)'), optsOf(field.options, x.designed))) : null,
        h('div', { class: 'row' },
          h('button', { class: 'small primary', onclick: () => {
            if (!ids().project) return toast('Choose the project, list or board first.', true);
            if (n >= 0) boards[n] = x; else boards.push(x);
            toast('Board added. Save the brand, then Sync to read it.');
            drawMore();
          } }, n >= 0 ? 'Update' : 'Add board'),
          h('button', { class: 'small ghost', onclick: () => drawMore() }, 'Cancel')),
      );
    }
    load();
    return box;
  }
  drawPm();
  drawMore();
  drawFig();
  if (v.figmaUrl.value && conns.figma.set) v.figmaUrl.dispatchEvent(new Event('change'));

  const form = h('div', { class: 'stack' },
    h('div', { class: 'grid2' }, h('label', { class: 'field' }, h('span', {}, 'Brand name'), v.name), h('label', { class: 'field' }, h('span', {}, 'Short code'), v.code, h('small', {}, 'Used in frame names, e.g. 261118 (NW) Winter Layers.'))),
    h('label', { class: 'field' }, h('span', {}, 'Website'), v.website, h('small', {}, 'The source for product names, prices and photos.')),
    h('div', { class: 'card flat' }, h('h3', { style: { marginBottom: '12px' } }, 'Board'), pmBox, moreBox),
    h('div', { class: 'card flat' }, h('h3', { style: { marginBottom: '12px' } }, 'Figma'), figBox),
    h('label', { class: 'field' }, h('span', {}, 'Allowed fonts (optional)'), v.fonts, h('small', {}, 'Comma-separated. The gate fails any other font outside the header and footer.')),
  );
  const submit = async () => {
    const body = {
      name: v.name.value.trim(),
      code: v.code.value.trim().toUpperCase(),
      website: v.website.value.trim(),
      pm: { tool: pm.tool, sources: boards, nameFilter: nameFilter.value.trim(), statusField: pm.statusField, ready: pm.ready, edits: pm.edits, designed: pm.designed, ...(pm.tool === 'asana' ? { asana: { workspaceGid: pm.workspace, projectGid: pm.project, projectName: pm.projectName } } : pm.tool === 'monday' ? { monday: { boardId: pm.project, boardName: pm.projectName, workspaceName: pm.workspaceName } } : { clickup: { teamId: pm.workspace, listId: pm.project, listName: pm.projectName } }) },
      figma: { fileUrl: v.figmaUrl.value.trim(), fileKey: (v.figmaUrl.value.match(/figma\.com\/(?:design|file)\/([A-Za-z0-9]+)/) || [])[1] || '', brandPageId: fig.pageId, fileName: fig.fileName, sources, referenceFiles: [] },
      fonts: { allowed: v.fonts.value },
    };
    if (!body.name) throw new Error('Give the brand a name.');
    // no board is fine: briefs come in through Add briefs. A tool chosen but no list picked is a half-done choice.
    if (!noBoard && !pm.project && PM_TOOLS.some((t) => conns[t]?.set)) throw new Error('Choose the board project, list or board, or tick “No board for this brand yet”.');
    if (noBoard || !pm.project) body.pm = { tool: '', sources: boards, nameFilter: '', ready: [], edits: [], designed: [] };
    if (!body.figma.fileKey) throw new Error('Paste the Figma file link.');
    if (!noBoard && pm.project && !pm.ready.length && fields.find((f) => f.name === pm.statusField)?.options.length) throw new Error('Pick at least one “Ready to design” value.');
    const saved = existing ? await api(`/api/brands/${existing.slug}`, { method: 'PUT', body }) : await api('/api/brands', { method: 'POST', body });
    await loadSetup();
    S.brand = saved.slug;
    save('es.brand', saved.slug);
    onSaved?.(saved);
    return saved;
  };
  return { form, submit };
}

function wizBrand(main) {
  const existing = S.setup.brands[0];
  add(main, h('h1', {}, existing ? `${existing.name} is set up` : 'Add your first brand'), h('p', { class: 'lead' }, 'One brand = one board project or list + one Figma file. You can add more brands later.'));
  if (existing) {
    add(main, statusLine('✓', existing.name, `${pmName(existing.pm.tool)}: ${existing.pm.asana?.projectName || existing.pm.clickup?.listName || existing.pm.monday?.boardName || '—'} · Figma: ${existing.figma.fileName || existing.figma.fileKey}`));
    wizNav(main, {});
    return;
  }
  const { form, submit } = brandForm(null);
  add(main, form);
  wizNav(main, { nextLabel: 'Save brand', onNext: submit });
}

function wizLearn(main) {
  const b = S.setup.brands.find((x) => x.slug === S.brand) || S.setup.brands[0];
  add(main, 
    h('h1', {}, `Learn ${b?.name || 'the brand'}`),
    h('p', { class: 'lead' }, 'Before building anything, the studio studies the brand: every approved email in the Figma file (rows, heroes, modules, when each was last used) and the client’s latest rules from the last 30 days of comments. It writes them to the brand’s rule book, which you can read and edit.'),
    h('div', { class: 'card flat' },
      h('div', { class: 'need' }, h('span', { class: 'ic' }, '⏱'), h('div', {}, h('b', {}, 'About 10–25 minutes'), h('div', { class: 'muted small' }, 'You can keep going; it runs in the background. You’ll get a notification.'))),
      h('div', { class: 'need' }, h('span', { class: 'ic' }, '◔'), h('div', {}, h('b', {}, 'Uses your Claude plan'), h('div', { class: 'muted small' }, 'Capped per job in Settings (default $6 API-equivalent). On a Pro, Max or Team plan you pay your subscription, not this number.'))),
    ),
  );
  wizNav(main, {
    nextLabel: 'Learn it now',
    onNext: async () => {
      if (!b) return;
      await api('/api/jobs', { method: 'POST', body: { type: 'learn', brand: b.slug, title: `Learn · ${b.name}` } });
      toast(`Learning ${b.name}: follow it in Activity.`);
    },
    skip: 'Later',
  });
}

function wizRun(main) {
  const s = S.setup.settings;
  const st = { mode: s.mode, enabled: s.automation.enabled, autoBuild: s.automation.autoBuild, weekly: s.automation.weekly.enabled, autostart: false };
  const box = h('div', { class: 'stack' });
  const draw = () => put(box, 
    h('div', { class: 'card flat stack' },
      h('h3', {}, 'Who decides what gets built?'),
      choice(st.mode === 'review', 'Review mode (recommended)', 'The studio plans the week; you look at the plan and press Build. Every email still waits for your approval.', () => { st.mode = 'review'; draw(); }),
      choice(st.mode === 'autopilot', 'Autopilot', 'Ready briefs are built as soon as they’re planned. Every email still waits for your approval before it moves to ✅ Approved.', () => { st.mode = 'autopilot'; draw(); }),
    ),
    h('div', { class: 'card flat stack' },
      h('h3', {}, 'Automation'),
      check(st.enabled, 'Check the board every 15 minutes', 'Free: plain code, no AI. A brief that becomes ready is planned (and built, on autopilot). Your computer has to be on, with the studio running.', (x) => (st.enabled = x)),
      check(st.weekly, 'Plan next week every Friday at 10:00', 'One planning job per brand; you get the week plan and the client questions before Monday.', (x) => (st.weekly = x)),
      check(st.autostart, 'Start the studio when I log in', 'Runs it in the background so automation keeps working after a restart. No window, no browser tab.', (x) => (st.autostart = x)),
    ),
  );
  draw();
  add(main, h('h1', {}, 'How should it run?'), h('p', { class: 'lead' }, 'You can change all of this in Settings.'), box);
  wizNav(main, {
    nextLabel: 'Open my studio',
    onNext: async () => {
      await api('/api/settings', { method: 'PUT', body: { mode: st.mode, setupDone: true, automation: { enabled: st.enabled, autoBuild: st.mode === 'autopilot', weekly: { enabled: st.weekly } } } });
      if (st.autostart) await api('/api/autostart', { method: 'POST', body: { enabled: true } });
      await loadSetup();
      S.view = 'week';
      save('es.wizard', '0');
      refresh();
    },
  });
}
function choice(on, title, detail, onpick) {
  return h('label', { class: 'check' }, h('input', { type: 'radio', name: 'mode-choice', checked: on, onchange: onpick }), h('div', {}, h('b', {}, title), h('div', { class: 'muted small' }, detail)));
}
function check(on, title, detail, onchange) {
  return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: on, onchange: (e) => onchange(e.target.checked) }), h('div', {}, h('b', {}, title), detail ? h('div', { class: 'muted small' }, detail) : null));
}

// ======================================================================================================================
// This week
// ======================================================================================================================
async function viewWeek(main) {
  const brands = S.setup.brands;
  if (!brands.length) {
    add(main, h('div', { class: 'card empty' }, h('h2', {}, 'No brands yet'), h('p', {}, 'Add a brand to start.'), h('button', { class: 'primary', onclick: () => go('brands') }, 'Add a brand')));
    return;
  }
  const b = brands.find((x) => x.slug === S.brand) || brands[0];
  S.brand = b.slug;
  const wk = await api(`/api/week?brand=${b.slug}${S.week ? `&week=${S.week}` : ''}`).catch((e) => (toast(e.message, true), null));
  if (!wk) return;
  const mon = dayOf(wk.week);
  const sun = new Date(mon);
  sun.setDate(sun.getDate() + 6);
  const fmt = (d) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const planned = wk.items.filter((i) => ['planned'].includes(i.email?.state) || (['ready', 'edits'].includes(i.board) && !i.email?.version));
  add(main, 
    h('div', { class: 'head' },
      h('div', {}, h('h1', {}, b.name), h('p', { class: 'muted' }, `Board synced ${ago(wk.syncedAt)}${wk.plan ? ` · week planned ${ago(wk.plan.madeAt)}` : ' · not planned yet'}${b.learnedAt ? '' : ' · brand not learned yet'}`)),
      h('div', { class: 'row' },
        brands.length > 1 ? h('select', { style: { width: 'auto' }, onchange: (e) => { S.brand = e.target.value; save('es.brand', S.brand); refresh(); } }, brands.map((x) => h('option', { value: x.slug, selected: x.slug === b.slug }, x.name))) : null,
        act('Sync board', async () => {
          const r = await api(`/api/brands/${b.slug}/sync`, { method: 'POST' });
          toast(`${r.count} open briefs · ${r.becameReady.length} newly ready`);
          refresh();
        }),
        act(wk.plan ? 'Plan again' : 'Plan this week', async () => {
          await api('/api/jobs', { method: 'POST', body: { type: 'plan', brand: b.slug, week: wk.week, title: `Plan · ${b.name} · week of ${fmt(mon)}` } });
          toast('Planning: follow it in Activity.');
        }, 'primary'),
      ),
    ),
    !b.learnedAt ? h('div', { class: 'status-line', style: { marginBottom: '16px' } }, h('span', { class: 'big r-WARN' }, '!'), h('div', { style: { flex: 1 } }, h('b', {}, `Learn ${b.name} before the first build`), h('div', { class: 'muted small' }, 'The studio needs the library of approved emails and the latest rules.')), act('Learn now', async () => { await api('/api/jobs', { method: 'POST', body: { type: 'learn', brand: b.slug, title: `Learn · ${b.name}` } }); toast('Learning: follow it in Activity.'); })) : null,
    h('div', { class: 'weekbar' },
      h('button', { class: 'small', onclick: () => { S.week = wk.prev; refresh(); } }, '←'),
      h('span', { class: 'title' }, `${fmt(mon)} – ${fmt(sun)}`),
      h('button', { class: 'small', onclick: () => { S.week = wk.next; refresh(); } }, '→'),
      S.week ? h('button', { class: 'small ghost', onclick: () => { S.week = null; refresh(); } }, 'This week') : null,
      planned.length && S.setup.settings.mode === 'review' && wk.plan ? act(`Build ${planned.length} planned email${planned.length > 1 ? 's' : ''}`, async () => {
        for (const i of planned) await api('/api/jobs', { method: 'POST', body: { type: 'build', brand: b.slug, target: i.id, week: wk.week, title: `Build · ${i.title}` } });
        toast(`${planned.length} builds queued.`);
      }, 'primary small') : null,
    ),
  );
  if (!wk.items.length) {
    add(main, h('div', { class: 'card empty' }, h('h2', {}, 'Nothing due this week'), h('p', {}, wk.syncedAt ? 'No open briefs on the board are due between these dates.' : 'Press “Sync board” to read your briefs.')));
  } else {
    add(main, h('div', { class: 'items' }, wk.items.map((i) => itemRow(b, wk, i))));
  }
  if (wk.plan?.questions?.length) {
    const text = wk.plan.questions.map((q) => (typeof q === 'string' ? q : q.text)).join('\n\n');
    add(main, h('div', { class: 'card questions' }, h('div', { class: 'row spread' }, h('h3', {}, 'Questions for the client'), h('button', { class: 'small', onclick: () => { navigator.clipboard.writeText(text); toast('Copied. Send it yourself.'); } }, 'Copy')), h('pre', {}, text), h('p', { class: 'small muted' }, 'The studio never sends messages. Copy this and send it yourself.')));
  }
}

function itemRow(b, wk, i) {
  const d = dayOf(i.send);
  const e = i.email;
  const state = e?.state || (i.plan ? (['ready', 'edits'].includes(i.board) ? 'planned' : i.board) : i.board);
  const canBuild = ['ready', 'edits', 'planned'].includes(state) || (['failed', 'stopped', 'blocked'].includes(state) && !e?.version);
  return h('div', { class: 'item' },
    h('div', { class: 'date' }, d ? [h('b', {}, d.getDate()), h('span', {}, d.toLocaleDateString(undefined, { weekday: 'short' }))] : h('span', {}, 'no date')),
    h('div', { class: 'thumb', style: e?.thumb ? { backgroundImage: `url(/thumbs/${b.slug}/${e.thumb.split('/').pop()}?v=${encodeURIComponent(e.updatedAt || '')})` } : {} }, e?.thumb ? '' : '✉'),
    h('div', { class: 'what' },
      h('h3', {}, i.title),
      h('div', { class: 'meta' }, statePill(state), e?.version ? h('span', { class: 'chip' }, `v${e.version}`) : null, verdictPill(e?.verdict), copyPill(e), i.plan?.mode ? h('span', { class: 'chip' }, i.plan.mode) : null, i.plan?.precedent ? h('span', { class: 'chip' }, `from ${typeof i.plan.precedent === 'object' ? i.plan.precedent.name || i.plan.precedent.nodeId || '' : i.plan.precedent}`) : null),
      i.flags.length ? h('div', { class: 'meta', style: { marginTop: '6px' } }, i.flags.slice(0, 4).map((f) => h('span', { class: 'chip flag' }, f))) : null,
      e?.state === 'blocked' && e.summary ? h('p', { class: 'small muted', style: { marginTop: '6px' } }, e.summary) : null,
    ),
    h('div', { class: 'acts' },
      i.url ? h('a', { class: 'btn small', href: i.url, target: '_blank', rel: 'noopener' }, 'Brief') : null,
      e?.figmaUrl ? h('a', { class: 'btn small', href: e.figmaUrl, target: '_blank', rel: 'noopener' }, 'Figma') : null,
      canBuild ? act('Build', async () => { await api('/api/jobs', { method: 'POST', body: { type: 'build', brand: b.slug, target: i.id, week: wk.week, title: `Build · ${i.title}` } }); toast('Queued.'); }, 'small') : null,
      e?.version || ['blocked', 'failed', 'stopped'].includes(e?.state) ? h('button', { class: `small${e.state === 'in-review' || e.state === 'blocked' ? ' primary' : ''}`, onclick: () => openReview(b, i) }, e.state === 'in-review' ? 'Review' : e.state === 'blocked' ? 'See why' : 'Open') : null,
    ),
  );
}

// ---- review drawer ---------------------------------------------------------------------------------------------------------------
// where each row came from (build.json rows), plus any substitution the preflight lists that isn't a row name
const PROV = { observed: 'Observed', inferred: 'Inferred', substituted: 'Substituted' };
function rowsPanel(rows, subs) {
  rows = Array.isArray(rows) ? rows : [];
  const names = new Set(rows.map((r) => String(r.name || '').toLowerCase()));
  const extra = (Array.isArray(subs) ? subs : []).map(String).filter((s) => s && !names.has(s.toLowerCase()));
  if (!rows.length && !extra.length) return null;
  const counts = {};
  for (const r of rows) {
    const k = PROV[String(r.provenance || '').trim().toLowerCase()] || 'No label';
    counts[k] = (counts[k] || 0) + 1;
  }
  return h('div', {},
    h('div', { class: 'row spread', style: { marginBottom: '6px' } },
      h('h3', {}, 'Rows'),
      h('span', { class: 'muted small' }, Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(' · ')),
    ),
    rows.length ? h('ul', { class: 'prov' }, rows.map((r) => {
      const k = PROV[String(r.provenance || '').trim().toLowerCase()];
      return h('li', {},
        h('span', { class: `plabel p-${k ? k.toLowerCase() : 'none'}` }, k || 'No label'),
        h('div', {}, r.name || 'Unnamed row', r.from || r.note ? h('div', { class: 'muted small' }, [r.from, r.note].filter(Boolean).join(' · ')) : null),
      );
    })) : null,
    extra.length ? h('div', { class: 'subs' }, h('div', { class: 'small', style: { fontWeight: 500 } }, 'Substitutions'), h('ul', {}, extra.map((s) => h('li', { class: 'small' }, s)))) : null,
    h('p', { class: 'muted small', style: { marginTop: '8px' } }, 'Observed: an exact copy of an approved row. Inferred: an approved row reshuffled. Substituted: a photo or copy swapped. No label means a new element, and the verdict is NOT READY.'),
  );
}

async function openReview(b, i) {
  const f = await api(`/api/emails/${b.slug}/${i.id}`);
  const st = f.status || {};
  const close = () => {
    scrim.remove();
    drawer.remove();
  };
  const scrim = h('div', { class: 'scrim', onclick: close });
  const reopen = () => { close(); openReview(b, i); };
  const notes = h('textarea', { placeholder: 'What should change? e.g. “Use the model photo in row 2, swap rows 3 and 4, tighter hero title.”', style: { fontFamily: 'var(--body)', fontSize: '14px', minHeight: '90px' } });
  const ev = { links: !!f.evidence?.links, html: !!f.evidence?.html };
  const pf = f.preflight;
  const drawer = h('aside', { class: 'drawer' },
    h('button', { class: 'close ghost', onclick: close }, '✕ Close'),
    h('p', { class: 'muted small' }, `${b.name} · ${i.send || 'no date'}`),
    h('h2', {}, st.title || i.title),
    h('div', { class: 'row', style: { marginTop: '10px' } }, statePill(st.state), st.version ? h('span', { class: 'chip' }, `v${st.version}`) : null, verdictPill(st.verdict), copyPill(st), st.figmaUrl ? h('a', { class: 'btn small', href: st.figmaUrl, target: '_blank', rel: 'noopener' }, 'Open in Figma ↗') : null, f.task?.url ? h('a', { class: 'btn small', href: f.task.url, target: '_blank', rel: 'noopener' }, 'Brief ↗') : null),
    h('div', { class: 'review-grid' },
      h('div', {}, h('div', { class: 'preview' }, st.thumb ? h('img', { src: `/thumbs/${b.slug}/${st.thumb.split('/').pop()}?v=${encodeURIComponent(st.updatedAt || '')}`, alt: 'Email preview' }) : h('span', {}, 'Preview in Figma'))),
      h('div', { class: 'stack' },
        st.summary ? h('p', {}, st.summary) : null,
        !st.version ? blockedPanel(b, i, f, st, reopen) : null,
        assetsPanel(h, b.slug, i.id, f.assets),
        copyPanel(b, i, f, notes, reopen),
        commentsPanel(b, i, f, reopen),
        pf ? h('div', {}, h('h3', { style: { marginBottom: '6px' } }, 'Preflight'), h('ul', { class: 'checks' }, (pf.checks || []).map((c) => h('li', {}, h('span', { class: `r r-${c.result}` }, c.result), h('div', {}, c.label, c.detail ? h('div', { class: 'muted small' }, c.detail) : null))), (pf.blockers || []).map((x) => h('li', {}, h('span', { class: 'r r-FAIL' }, 'BLOCK'), h('div', {}, x))))) : null,
        rowsPanel(f.build?.rows, pf?.substitutions),
        st.version ? h('div', { class: 'card flat' },
          h('h3', {}, 'Your checks before export'),
          h('p', { class: 'muted small' }, 'Only a person can confirm these. Until both are ticked the verdict stays UNVERIFIED.'),
          check(ev.links, 'Links are set in the email plugin (Emailify)', null, async (x) => { ev.links = x; await saveEv(); }),
          check(ev.html, 'HTML export looks like the Figma frame at 600 px', null, async (x) => { ev.html = x; await saveEv(); }),
        ) : null,
        st.state === 'in-review' || st.state === 'approved' ? h('div', { class: 'card flat stack' },
          h('h3', {}, 'Your decision'),
          notes,
          h('div', { class: 'row' },
            st.state !== 'approved' ? act('Approve', async () => { if (st.copyVerdict === 'BOUNCE' && !confirm('The copy check bounced this email: some copy is not the brief. Approve it anyway?')) return; await api(`/api/emails/${b.slug}/${i.id}/review`, { method: 'POST', body: { decision: 'approve' } }); toast('Approved: moving it to ✅ Approved in Figma.'); close(); }, 'primary') : null,
            act('Request changes', async () => { await api(`/api/emails/${b.slug}/${i.id}/review`, { method: 'POST', body: { decision: 'changes', note: notes.value } }); toast(`Making v${(st.version || 1) + 1}: follow it in Activity.`); close(); }),
          ),
        ) : null,
      ),
    ),
    f.decision ? h('details', { open: true }, h('summary', {}, 'Why this design'), h('div', { class: 'md' }, f.decision)) : null,
    f.report ? h('details', {}, h('summary', {}, 'Report'), h('div', { class: 'md' }, f.report)) : null,
    f.brief ? h('details', {}, h('summary', {}, 'Brief (as the studio read it)'), h('div', { class: 'md' }, f.brief)) : null,
    f.revisions ? h('details', {}, h('summary', {}, 'Versions'), h('div', { class: 'md' }, f.revisions)) : null,
  );
  async function saveEv() {
    const r = await api(`/api/emails/${b.slug}/${i.id}/evidence`, { method: 'PUT', body: ev });
    if (r?.verdict) toast(`Verdict: ${r.verdict}`);
  }
  document.body.append(scrim, drawer);
}

// a brief the maker stopped on: why, what's missing, the questions to send, and the way forward
function blockedPanel(b, i, f, st, reopen) {
  const failed = ['failed', 'stopped'].includes(st.state);
  const qs = String(f.report || '').split(/\n/).filter((l) => /^\s*\d+\.\s/.test(l)).map((l) => l.replace(/^\s*\d+\.\s*/, ''));
  return h('div', { class: 'card flat stack' },
    h('div', { class: 'row spread' }, h('h3', {}, failed ? 'This build didn’t finish' : 'Why nothing was built'), statePill(st.state)),
    failed && st.error ? h('p', { class: 'small' }, st.error) : null,
    (st.blockers || []).length ? h('ul', { class: 'checks' }, st.blockers.map((x) => h('li', {}, h('span', { class: 'r r-FAIL' }, 'NEEDS'), h('div', {}, x)))) : null,
    (f.task?.flags || []).length ? h('div', { class: 'row' }, f.task.flags.map((x) => h('span', { class: 'chip flag' }, x))) : null,
    qs.length ? h('div', {},
      h('div', { class: 'row spread', style: { marginBottom: '4px' } }, h('span', { class: 'small', style: { fontWeight: 500 } }, 'Questions for the client'), h('button', { class: 'small ghost', onclick: () => { navigator.clipboard.writeText(qs.map((q, n) => `${n + 1}. ${q}`).join('\n')); toast('Copied. Send it yourself.'); } }, 'Copy')),
      h('ol', { class: 'small', style: { margin: 0, paddingLeft: '18px' } }, qs.map((q) => h('li', {}, q)))) : null,
    h('div', { class: 'row' },
      act('Build again', async () => { await api('/api/jobs', { method: 'POST', body: { type: 'build', brand: b.slug, target: i.id, week: st.week, title: `Build · ${st.title || i.title}` } }); toast('Queued: it reads the brief and its linked docs again.'); reopen(); }, 'small primary'),
      f.task?.url ? h('a', { class: 'btn small', href: f.task.url, target: '_blank', rel: 'noopener' }, 'Open the task ↗') : null,
    ),
    h('p', { class: 'muted small' }, 'Answer on the task (or in a linked doc), then press Build again. The studio reads the brief, its linked docs and the comments each time.'),
  );
}

// the files pulled from the task (shown in the canvas card and the review panel)
export function assetsPanel(h, slug, id, a, { compact = false } = {}) {
  if (!a) return h('div', {}, h('h3', { style: { marginBottom: '6px' } }, 'From the task'), h('p', { class: 'muted small' }, 'Pulled when the email is built: every file the client attached to the task, its linked tasks and other boards.'));
  const url = (f) => `/assets/${slug}/${id}/${encodeURIComponent(f.replace(/^assets\//, ''))}`;
  const list = a.assets || [];
  return h('div', {},
    h('div', { class: 'row spread', style: { marginBottom: '6px' } }, h('h3', {}, 'From the task'), h('span', { class: 'muted small' }, `${a.saved} pulled${a.failed ? ` · ${a.failed} not downloaded` : ''}`)),
    list.length ? h('div', { class: `assets${compact ? ' compact' : ''}` }, list.map((x) => h('div', { class: `asset${x.file ? '' : ' missing'}` },
      x.file && x.kind === 'image' ? h('a', { href: url(x.file), target: '_blank', rel: 'noopener', class: 'asset-img', style: { backgroundImage: `url("${url(x.forFigma || x.file)}")` }, title: x.name }) : h('a', { class: 'asset-img doc', href: x.file ? url(x.file) : x.view || '#', target: '_blank', rel: 'noopener' }, x.file ? x.kind.toUpperCase() : '!'),
      h('div', { class: 'small asset-name', title: x.name }, x.name),
      h('div', { class: 'row' }, x.ai ? h('span', { class: 'chip flag' }, 'AI: needs client OK') : null, x.from !== 'task' ? h('span', { class: 'chip' }, x.from) : null, !x.file ? h('span', { class: 'chip flag', title: x.error || '' }, 'not downloaded') : null),
    ))) : h('p', { class: 'muted small' }, 'The task has no attachments.'),
  );
}

// ---- the reviewer: copy check + client comments (inside the review drawer) ------------------------------------------------
const SEV = { HIGH: ['r-FAIL', 'FIX'], MEDIUM: ['r-WARN', 'CHECK'], LOW: ['', 'NOTE'] };
function copyPanel(b, i, f, notes, reopen) {
  const st = f.status || {};
  const rv = f.review;
  const stale = rv && st.copyVersion && st.version && st.copyVersion !== st.version;
  const checkAgain = act(rv ? 'Check again' : 'Check copy', async () => { await api(`/api/emails/${b.slug}/${i.id}/copy-check`, { method: 'POST' }); toast('Checking the copy and reading every comment: follow it in Activity.'); reopen(); }, 'small');
  const head = h('div', { class: 'row spread', style: { marginBottom: '6px' } }, h('h3', {}, 'Copy check'), h('div', { class: 'row' }, copyPill(st), ['queued', 'checking'].includes(st.copyState) ? null : checkAgain));
  if (!st.version) return h('div', {}, h('h3', { style: { marginBottom: '6px' } }, 'Copy check'), h('p', { class: 'muted small' }, 'Runs as soon as a build puts this email in Figma: every word against the brief and the client’s comments.'));
  if (!rv) {
    return h('div', {}, head, h('p', { class: 'muted small' }, ['queued', 'checking'].includes(st.copyState) ? 'The reviewer is reading the brief and every client comment now.' : st.copyState === 'failed' ? `The last check failed: ${st.copyError || 'see Activity'}.` : 'The reviewer compares every word on the email with the brief, after applying what the client changed in comments. It runs after each build; you can run it now.'));
  }
  const fx = rv.findings || [];
  const sendToMaker = () => {
    const lines = fx.filter((x) => x.sev !== 'LOW').map((x) => `- ${x.title}${x.design ? `: “${x.design}”` : ''}${x.brief ? ` → brief: “${x.brief}”` : ''}`);
    notes.value = `${notes.value ? `${notes.value}\n\n` : ''}Copy check (v${st.version || 1}), use the brief's exact words:\n${lines.join('\n')}`;
    notes.focus();
    toast('Added to your notes. Press “Request changes” to make the next version.');
  };
  return h('div', {},
    head,
    stale ? h('p', { class: 'small chip flag', style: { display: 'inline-block', marginBottom: '6px' } }, `Checked on v${st.copyVersion}: check again for v${st.version}.`) : null,
    st.copySummary ? h('p', { class: 'small' }, st.copySummary) : null,
    h('p', { class: 'muted small' }, [`${rv.stats.MATCH + rv.stats.PATCHED + rv.stats.SOURCED} of ${rv.stats.MATCH + rv.stats.PATCHED + rv.stats.SOURCED + rv.stats.ALTERED + rv.stats.NOT_IN_BRIEF} texts match`, `${rv.briefStats.PRESENT} brief lines present`, rv.stats.PATCHED ? `${rv.stats.PATCHED} from client changes` : null, rv.source ? `brief: ${rv.source}` : null].filter(Boolean).join(' · ')),
    fx.length ? h('ul', { class: 'checks findings' }, fx.map((x) => h('li', {},
      h('span', { class: `r ${SEV[x.sev][0]}` }, SEV[x.sev][1]),
      h('div', {},
        x.title,
        x.design || x.brief ? h('div', { class: 'diff small' }, x.design ? h('div', {}, h('span', { class: 'muted' }, 'Email '), h('q', {}, x.design)) : null, x.brief ? h('div', {}, h('span', { class: 'muted' }, 'Brief '), h('q', {}, x.brief)) : null) : null,
        x.hint ? h('div', { class: 'muted small' }, x.hint) : null,
        x.sev === 'HIGH' && x.design ? h('button', { class: 'small ghost', style: { marginTop: '4px' }, onclick: async () => {
          if (!confirm('Leave this as it is on this email? It stops counting against the copy, and it is not raised again for this email.')) return;
          await api(`/api/emails/${b.slug}/${i.id}/accept`, { method: 'POST', body: { units: x.units, design: x.design } });
          toast('Left as is for this email.');
          reopen();
        } }, 'Leave as is') : null,
      )))) : h('p', { class: 'small' }, 'Every word on the email is in the brief or in a client change.'),
    fx.some((x) => x.sev !== 'LOW') && st.state === 'in-review' ? h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { class: 'small', onclick: sendToMaker }, 'Add these to my notes for the maker')) : null,
    (st.notChecked || []).length ? h('div', { class: 'subs warnbox' }, h('div', { class: 'small', style: { fontWeight: 500 } }, 'Not read'), h('ul', {}, st.notChecked.map((x) => h('li', { class: 'small' }, x)))) : null,
    f.reviewNotes ? h('details', {}, h('summary', { class: 'small' }, 'The reviewer’s notes'), h('div', { class: 'md' }, f.reviewNotes)) : null,
  );
}

const SOURCES = ['Slack', 'Email', 'Call', 'WhatsApp', 'Other'];
function commentsPanel(b, i, f, reopen) {
  const c = f.comments;
  const pasted = f.pasted || [];
  // pasted after the last check: shown at the top, marked, until the next check reads them
  const fresh = pasted.filter((p) => !c || p.at > c.at).map((p) => ({ ...p, fresh: true }));
  const list = [...fresh.slice().reverse(), ...(c?.comments || []).slice().reverse()];
  const src = h('select', {}, SOURCES.map((x) => h('option', { value: x }, x)));
  const by = h('input', { type: 'text', placeholder: 'From (e.g. the client’s name)' });
  const text = h('textarea', { placeholder: 'Paste the message exactly as the client wrote it.', style: { minHeight: '70px', fontFamily: 'var(--body)', fontSize: '14px' } });
  return h('div', {},
    h('div', { class: 'row spread', style: { marginBottom: '6px' } }, h('h3', {}, 'Client comments'), h('span', { class: 'muted small' }, c ? `${list.length} · read ${ago(c.at)}` : 'not read yet')),
    fresh.length && f.status?.copyState !== 'checking' ? h('div', { class: 'row', style: { marginBottom: '6px' } }, act(`Check again with ${fresh.length === 1 ? 'the new message' : `${fresh.length} new messages`}`, async () => { await api(`/api/emails/${b.slug}/${i.id}/copy-check`, { method: 'POST' }); toast('Checking the copy again: follow it in Activity.'); reopen(); }, 'small primary')) : null,
    c ? h('p', { class: 'muted small' }, (c.checked || []).join(' · ')) : h('p', { class: 'muted small' }, 'The next copy check reads the task’s comments and replies, and the Figma comments on this email.'),
    h('div', { class: 'row', style: { marginBottom: '6px' } }, act(c ? 'Read again' : 'Read comments now', async () => { const r = await api(`/api/emails/${b.slug}/${i.id}/comments`, { method: 'POST' }); toast(`${r.comments.length} comment${r.comments.length === 1 ? '' : 's'} read${r.notChecked.length ? ` · ${r.notChecked.length} source${r.notChecked.length > 1 ? 's' : ''} not read` : ''}.`); reopen(); }, 'small ghost')),
    list.length ? h('ul', { class: 'comments' }, list.slice(0, 30).map((x) => h('li', { class: x.resolved ? 'resolved' : '' },
      h('span', { class: 'chip' }, x.source),
      h('div', {},
        h('div', { class: 'small muted' }, `${x.by} · ${ago(x.at)}${x.resolved ? ' · resolved' : ''}`, x.fresh ? h('span', { class: 'chip flag', style: { marginLeft: '6px' } }, 'new · not checked yet') : null),
        x.thread ? h('div', { class: 'small muted' }, `↳ reply to “${x.thread}”`) : null,
        h('div', { class: 'ctext' }, x.text),
      ),
      x.url ? h('a', { class: 'btn small ghost', href: x.url, target: '_blank', rel: 'noopener', title: 'Open where it was written' }, '↗') : String(x.source).startsWith('Pasted') ? h('button', { class: 'small ghost', title: 'Remove', onclick: async () => {
        const k = pasted.findIndex((p) => p.at === x.at && p.text === x.text);
        if (k < 0 || !confirm('Remove this pasted message?')) return;
        await api(`/api/emails/${b.slug}/${i.id}/pasted/${k}`, { method: 'DELETE' });
        reopen();
      } }, '✕') : null,
    ))) : null,
    h('details', { class: 'paste' },
      h('summary', { class: 'small' }, 'Paste a message from Slack, email or a call'),
      h('div', { class: 'stack', style: { marginTop: '8px' } },
        h('div', { class: 'row' }, src, by),
        text,
        h('div', { class: 'row' },
          act('Save and check again', async () => {
            await api(`/api/emails/${b.slug}/${i.id}/pasted`, { method: 'POST', body: { text: text.value, by: by.value, source: src.value } });
            await api(`/api/emails/${b.slug}/${i.id}/copy-check`, { method: 'POST' });
            toast('Saved. The reviewer is checking the copy again with it.');
            reopen();
          }, 'small primary'),
          h('span', { class: 'muted small' }, 'The studio can’t read Slack or email itself. What you paste counts like a comment on the task.'),
        ),
      ),
    ),
  );
}

// ======================================================================================================================
// Activity
// ======================================================================================================================
const AGENT = { lead: 'Studio lead', sorter: 'Sorter', librarian: 'Librarian', maker: 'Maker', reviewer: 'Reviewer', studio: 'Studio' };
function feedLine(it) {
  return h('div', { class: it.tool ? '' : 'say' }, h('b', {}, AGENT[it.agent] || it.agent), it.text);
}
function jobCard(j, live = false) {
  const ms = (j.endedAt ? Date.parse(j.endedAt) : Date.now()) - Date.parse(j.startedAt || j.createdAt);
  const st = j.status;
  return h('div', { class: 'card job' },
    h('div', { class: 'row spread' },
      h('div', {}, h('h3', {}, j.title), h('div', { class: 'muted small' }, [j.brand, st === 'queued' ? `queued ${ago(j.createdAt)}` : `${fmtMs(ms)}${j.costUsd ? ` · ${fmtUsd(j.costUsd)} usage` : ''}`].filter(Boolean).join(' · '))),
      h('div', { class: 'row' },
        h('span', { class: `pill ${st === 'done' ? 'ok' : st === 'failed' ? 'bad' : st === 'running' ? 'warn' : ''}` }, st),
        ['queued', 'running'].includes(st) ? act(st === 'running' ? 'Stop' : 'Remove', async () => api(`/api/jobs/${j.id}/cancel`, { method: 'POST' }), 'small danger') : null,
        ['failed', 'stopped'].includes(st) ? act('Retry', async () => api(`/api/jobs/${j.id}/retry`, { method: 'POST' }), 'small') : null,
      ),
    ),
    j.error ? h('p', { class: 'chip flag', style: { marginTop: '10px', display: 'block' } }, j.error) : null,
    j.result?.summary && !live ? h('p', { class: 'small muted', style: { marginTop: '8px' } }, j.result.summary) : null,
    (j.steps || []).length ? h('ul', { class: 'steps' }, j.steps.map((s) => [
      h('li', {}, h('span', { class: `dot ${s.status}` }), h('span', {}, s.label, s.code ? h('span', { class: 'muted small' }, ' · no AI') : null, s.note ? h('span', { class: 'muted small' }, ` · ${s.note}`) : null), h('span', { class: 'muted small mono' }, s.endedAt ? `${fmtMs(Date.parse(s.endedAt) - Date.parse(s.startedAt))}${s.costUsd ? ` · ${fmtUsd(s.costUsd)}` : ''}` : '…')),
      s.status === 'running' ? h('li', { style: { borderTop: 0, paddingTop: 0 } }, h('span'), h('span', { class: 'now', 'data-now': j.id }, s.now || 'starting…')) : null,
    ])) : null,
  );
}
function viewActivity(main, { embedded = false } = {}) {
  const { current, queue, recent, feed } = S.live;
  add(main, 
    embedded ? null : h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Activity'), h('p', { class: 'muted' }, 'One job at a time. Each AI step is a Claude Code session on this computer.')), h('div', { class: 'row' }, h('button', { onclick: () => api('/api/open', { method: 'POST', body: { what: 'logs' } }) }, 'Open logs folder'))),
    h('div', { class: 'grid2', style: { alignItems: 'start' } },
      h('div', { class: 'stack' },
        current ? jobCard(current, true) : h('div', { class: 'card empty' }, h('h2', {}, 'Nothing running'), h('p', {}, S.scheduler?.enabled ? `Next board check ${S.scheduler.nextRun ? `at ${new Date(S.scheduler.nextRun).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'soon'}.` : 'Automation is off. Plan or build from This week.')),
        queue.length ? h('div', { class: 'stack' }, h('h3', {}, `Up next (${queue.length})`), queue.map((j) => jobCard(j))) : null,
      ),
      h('div', { class: 'stack' }, h('h3', {}, 'What the agents are doing'), h('div', { class: 'feed' }, feed.length ? feed.map(feedLine) : h('div', {}, 'Quiet for now.'))),
    ),
    recent.length ? h('div', { class: 'stack', style: { marginTop: '28px' } }, h('h3', {}, 'Earlier'), recent.slice(0, 20).map((j) => jobCard(j))) : null,
  );
  const f = main.querySelector('.feed');
  if (f) f.scrollTop = f.scrollHeight;
}

// ======================================================================================================================
// Brands
// ======================================================================================================================
async function viewBrands(main) {
  const editing = S.editBrand;
  if (editing !== undefined) return brandEditor(main, editing);
  // Brands & library: one canvas of brands, templates and parts (brands.js); the old list is kept below for reference
  return viewBrandsCanvas(main, CANVAS);
  add(main, 
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Brands'), h('p', { class: 'muted' }, 'Each brand has its own board, Figma file, library and rule book.')), h('div', { class: 'row' }, h('button', { class: 'primary', onclick: openExtract }, 'Extract a brand'), h('button', { onclick: () => { S.editBrand = null; refresh(); } }, '+ Add by hand'))),
    S.setup.brands.length ? h('div', { class: 'grid2' }, S.setup.brands.map((b) => h('div', { class: 'card stack' },
      h('div', { class: 'row spread' }, h('h2', {}, b.name), b.code ? h('span', { class: 'chip mono' }, b.code) : null),
      h('div', { class: 'row' }, h('span', { class: `pill ${b.connected.board ? 'ok' : 'bad'}` }, b.connected.board ? `${pmName(b.pm.tool)} connected` : 'Board not connected'), h('span', { class: `pill ${b.connected.figma ? 'ok' : 'bad'}` }, b.connected.figma ? 'Figma file set' : 'No Figma file')),
      h('p', { class: 'muted small' }, `${b.library ? `${b.library} approved emails in the library` : 'Not learned yet'}${b.learnedAt ? ` · learned ${ago(b.learnedAt)}` : ''} · ${b.emails.review} in review · ${b.emails.approved} approved`),
      h('div', { class: 'row' },
        h('button', { class: 'small', onclick: () => { S.editBrand = b.slug; refresh(); } }, 'Settings + rules'),
        act(b.learnedAt ? 'Learn again' : 'Learn now', async () => { await api('/api/jobs', { method: 'POST', body: { type: 'learn', brand: b.slug, title: `Learn · ${b.name}` } }); toast('Queued: follow it in Activity.'); }, 'small'),
        h('button', { class: 'small ghost', onclick: () => api('/api/open', { method: 'POST', body: { what: 'brand', brand: b.slug } }) }, 'Open folder'),
      ),
    ))) : h('div', { class: 'card empty' }, h('h2', {}, 'No brands yet'), h('p', {}, 'Add the first one.')),
  );
}
// Extract a brand: only its Figma file(s) of approved emails and its website. Code reads both, the librarian writes the
// rule book (identity, tokens, row families, imagery) and the library the maker builds from.
function openExtract() {
  const figma = h('textarea', { placeholder: 'https://www.figma.com/design/…?node-id=… (the page with the brand’s approved emails)\nhttps://www.figma.com/design/… (last year’s file, optional)', style: { minHeight: '92px', fontFamily: 'var(--body)', fontSize: '14px' } });
  const website = h('input', { type: 'url', placeholder: 'https://brand.com' });
  const name = h('input', { type: 'text', placeholder: 'optional: read from the website' });
  // where the briefs live: any ClickUp, Asana or Monday link; a list/project is watched for briefs, one task is an example brief
  const pmLinks = h('textarea', { placeholder: 'https://app.clickup.com/…/v/li/… (a list to watch for briefs)\nhttps://app.asana.com/0/…/… (one example brief)\nhttps://…monday.com/boards/… (a board to watch)', style: { minHeight: '70px', fontFamily: 'var(--body)', fontSize: '14px' } });
  const found = h('div', { class: 'stack' });
  let previews = [];
  const roles = {};
  const drawFound = () => put(found, previews.map((p) => h('div', { class: `row spread pmrow${p.error ? ' bad' : ''}` },
    h('div', {}, h('div', { class: 'small', style: { fontWeight: 500 } }, p.name || p.url), h('div', { class: 'muted small' }, p.error ? p.error : `${pmName(p.tool)} ${p.kind === 'board' ? `${p.tool === 'asana' ? 'project' : p.tool === 'monday' ? 'board' : 'list'} · ${p.tasks} open tasks${p.shared ? ` · ${p.mine} with “${name.value || 'the brand'}” in the name (shared: filtered)` : ''} · ${p.docs} with a copy doc` : `task · ${p.docs} copy doc${p.docs === 1 ? '' : 's'} · ${p.attachments} attachment${p.attachments === 1 ? '' : 's'}`}`)),
    !p.error ? h('select', { style: { width: 'auto' }, onchange: (e) => (roles[p.url] = e.target.value) }, [['watch', 'Watch for briefs'], ['example', 'Example brief']].filter(([k]) => p.kind === 'board' || k === 'example').map(([k, l]) => h('option', { value: k, selected: (roles[p.url] || (p.kind === 'board' ? 'watch' : 'example')) === k }, l))) : null)));
  const look = async () => {
    const links = pmLinks.value.split(/\s+/).filter(Boolean);
    if (!links.length) { previews = []; return drawFound(); }
    put(found, h('p', { class: 'muted small' }, h('span', { class: 'spin' }), ' Reading the links…'));
    try { previews = await api('/api/brands/extract/preview', { method: 'POST', body: { links, name: name.value.trim() } }); } catch (e) { previews = [{ url: links[0], error: e.message }]; }
    drawFound();
  };
  pmLinks.addEventListener('change', look);
  const close = () => { el.classList.remove('open'); setTimeout(() => el.remove(), 220); window.removeEventListener('keydown', esc); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  const panel = h('div', { class: 'cv-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Extract a brand' },
    h('header', { class: 'cv-head' }, h('div', {}, h('div', { class: 'muted small' }, 'Brands'), h('h2', {}, 'Extract a brand')), h('button', { class: 'small ghost', 'aria-label': 'Close', onclick: close }, '✕')),
    h('div', { class: 'cv-scroll stack' },
      h('p', { class: 'muted' }, 'Give the studio the brand’s approved emails in Figma and its website. It finds every page with this brand’s emails (skipping other clients and work pages in a shared file), reads the website, then writes the rule book and the library the maker builds from.'),
      h('label', { class: 'field' }, h('span', {}, 'Figma file(s) with approved emails'), figma, h('small', {}, 'One link per line. Link the page if the file holds several clients.')),
      h('label', { class: 'field' }, h('span', {}, 'Website'), website, h('small', {}, 'For what the brand sells, its fonts and colours. Products, names and prices always come from here.')),
      h('label', { class: 'field' }, h('span', {}, 'Brand name'), name),
      h('label', { class: 'field' }, h('span', {}, 'Where the briefs live (optional)'), pmLinks, h('small', {}, 'Any ClickUp, Asana or Monday link, one per line. A list or project is watched for new briefs; one task is read as an example brief. You can add more later in the brand’s Board settings.')),
      found,
      h('div', { class: 'cv-next' },
        h('div', {}, h('h3', {}, 'What it writes'), h('p', { class: 'small muted' }, 'Identity (what it sells, voice as seen in its emails, logo, fonts, colours) · tokens per role · row families and what counts as fresh · imagery · special sends · hard and soft rules with where each was seen · the library of approved emails. One AI run on your plan, about 10–20 minutes. Connect the board after for the client’s latest rules.')),
      ),
      h('div', { class: 'row' },
        act('Extract', async () => {
          const boards = pmLinks.value.split(/\s+/).filter(Boolean).map((url) => ({ url, role: roles[url] || null }));
          const r = await api('/api/brands/extract', { method: 'POST', body: { figma: figma.value.split(/\s+/).filter(Boolean), website: website.value.trim(), name: name.value.trim(), boards } });
          toast(`Extracting ${r.name}: follow it in Activity.`);
          close();
          await loadSetup();
          go('activity');
        }, 'primary'),
        h('button', { class: 'ghost', onclick: close }, 'Cancel'),
        !S.setup.connections.figma.set ? h('span', { class: 'small muted' }, 'Tip: a Figma token (Settings) makes the scan free and exact.') : null,
      ),
    ),
  );
  const el = h('div', { class: 'cv-modal' }, h('div', { class: 'cv-backdrop', onclick: close }), panel);
  document.body.append(el);
  window.addEventListener('keydown', esc);
  requestAnimationFrame(() => el.classList.add('open'));
  setTimeout(() => figma.focus(), 60);
}

// a side panel like Extract a brand: returns { el, close }
function sidePanel(kicker, title, body) {
  const close = () => { el.classList.remove('open'); setTimeout(() => el.remove(), 220); window.removeEventListener('keydown', esc); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  const panel = h('div', { class: 'cv-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('header', { class: 'cv-head' }, h('div', {}, h('div', { class: 'muted small' }, kicker), h('h2', {}, title)), h('button', { class: 'small ghost', 'aria-label': 'Close', onclick: close }, '✕')),
    h('div', { class: 'cv-scroll stack' }, typeof body === 'function' ? body(() => close()) : body));
  const el = h('div', { class: 'cv-modal' }, h('div', { class: 'cv-backdrop', onclick: close }), panel);
  document.body.append(el);
  window.addEventListener('keydown', esc);
  requestAnimationFrame(() => el.classList.add('open'));
  return { el, close };
}

// Add briefs: one box for whatever the person has. A board link connects the board; a task or doc link, or pasted text,
// becomes a brief. Anything the studio can't read as it is gets fitted to the studio brief (one short AI run).
function openAddBriefs(slug, onDone) {
  const brands = S.setup.brands || [];
  let brand = slug || S.brand || brands[0]?.slug;
  const pick = h('select', { onchange: (e) => (brand = e.target.value) }, brands.map((b) => h('option', { value: b.slug, selected: b.slug === brand }, b.name)));
  const link = h('input', { type: 'url', placeholder: 'https://… a board, a task, or a Google / ClickUp / Monday doc' });
  const text = h('textarea', { placeholder: 'Or paste the brief here: the copy, a whole email plan, anything. Any format works.', style: { minHeight: '160px', fontFamily: 'var(--body)', fontSize: '14px' } });
  const fit = h('input', { type: 'checkbox', checked: true });
  const out = h('div', { class: 'stack' });
  const conns = S.setup.connections || {};
  const tokens = PM_TOOLS.filter((t) => conns[t]?.set).map(pmName);
  const { close } = sidePanel('Briefs', 'Add briefs', [
    h('p', { class: 'muted' }, 'Bring briefs in however you have them. The studio reads them with plain code; only a brief it can’t read as it is gets fitted to the studio brief by AI (about a minute, a few cents), the copy kept word for word.'),
    brands.length > 1 ? h('label', { class: 'field' }, h('span', {}, 'Brand'), pick) : null,
    h('label', { class: 'field' }, h('span', {}, 'A link'), link, h('small', {}, `A board (ClickUp list, Asana project, Monday board) connects it: every brief on it shows up. One task or one doc adds just that brief, kept in sync. ${tokens.length ? `Connected: ${tokens.join(', ')}.` : 'Task and board links need your tool’s token (Settings → Connections); Google Docs only need “anyone with the link can view”.'}`)),
    h('label', { class: 'field' }, h('span', {}, 'Or the brief itself'), text, h('small', {}, 'One email, or a plan of several (a campaign calendar, a strategy doc): a plan is split into one brief per email.')),
    h('label', { class: 'row small', style: { gap: '8px' } }, fit, 'Fit it to the studio brief if the studio can’t read it as it is'),
    h('div', { class: 'row' },
      act('Add', async () => {
        if (!brand) throw new Error('Add a brand first (Brands → Extract a brand).');
        const body = link.value.trim() ? { link: link.value.trim(), fit: fit.checked } : { text: text.value, fit: fit.checked };
        const r = await api(`/api/brands/${brand}/briefs`, { method: 'POST', body });
        put(out, h('div', { class: 'cv-next' }, h('div', {}, h('h3', {}, r.message || 'Added'), h('p', { class: 'small muted' }, r.fitting?.length ? `Fitting ${r.fitting.length === 1 ? 'it' : `${r.fitting.length} briefs`} to the studio brief now: the card shows when it’s done.` : r.kind === 'board' ? 'Sync boards any time to read it again.' : 'It’s on the board now.'))));
        link.value = '';
        text.value = '';
        onDone?.(r);
      }, 'primary'),
      h('button', { class: 'ghost', onclick: () => { close(); openBriefTemplate(); } }, 'Brief vault'),
      h('button', { class: 'ghost', onclick: () => close() }, 'Done')),
    out,
  ]);
  setTimeout(() => link.focus(), 60);
}

// the brief vault: the studio brief, plus one per kind of email with the angles that work for it. Copy a brief, or
// download it; clients use them as their brief templates (and feed the angles to their own AI or copywriter).
// the vault opens on real emails (brief → design → any brand); a named template opens the written one
function openBriefTemplate(pick = null) {
  if (pick) return templatePanel(pick);
  return openVault(CANVAS, { templates: () => templatePanel() });
}
async function templatePanel(pick = null) {
  const t = await api('/api/brief-template');
  const all = [{ id: 'studio-brief', category: 'Start here', name: 'The full studio brief', when: 'Any email: every label the studio reads, with an example', angles: '', blocks: '', brief: t.main }, ...(t.vault || [])];
  const ORDER = ['Start here', 'Sale', 'Launch', 'Content', 'Seasonal', 'Trust', 'Message', 'Flow', 'B2B'];
  const rank = (c) => (ORDER.indexOf(c) < 0 ? 99 : ORDER.indexOf(c));
  all.sort((a, b) => rank(a.category) - rank(b.category));
  const cats = ['All', ...new Set(all.map((x) => x.category))];
  let cat = 'All';
  let q = '';
  let cur = all.find((x) => pick && (x.id === pick || x.id.endsWith(`/${pick}`))) || all[0];
  const list = h('div', { class: 'vault-list' });
  const detail = h('div', { class: 'vault-detail' });
  const chips = h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } });
  const find = h('input', { type: 'search', style: { width: '100%' }, placeholder: 'Find a template: “last chance”, “welcome”, “bundle”…', oninput: (e) => { q = e.target.value.trim().toLowerCase(); draw(); } });
  const lines = (md) => h('ul', { class: 'small vault-ul' }, String(md || '').split('\n').filter((l) => /^\s*[-*]\s+/.test(l)).map((l) => {
    const m = l.replace(/^\s*[-*]\s+/, '').match(/^\*\*(.+?)\*\*\s*(.*)$/);
    return h('li', {}, m ? [h('b', {}, m[1]), ' ', m[2]] : l.replace(/^\s*[-*]\s+/, ''));
  }));
  const copy = async (text, msg) => { try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast('Select the text and copy it.'); } };
  const draw = () => {
    put(chips, cats.map((c) => h('button', { type: 'button', class: `chipbtn${cat === c ? ' on' : ''}`, onclick: () => { cat = c; draw(); } }, c, c !== 'All' ? h('b', {}, ` ${all.filter((x) => x.category === c).length}`) : null)));
    const shown = all.filter((x) => (cat === 'All' || x.category === cat) && (!q || `${x.name} ${x.when} ${x.category} ${x.angles}`.toLowerCase().includes(q)));
    put(list, shown.length ? shown.map((x) => h('button', { type: 'button', class: `vault-item${x === cur ? ' on' : ''}`, onclick: () => { cur = x; draw(); } }, h('div', { class: 'small', style: { fontWeight: 600 } }, x.name), h('div', { class: 'muted small' }, x.when))) : h('p', { class: 'muted small' }, 'Nothing matches.'));
    put(detail,
      h('div', { class: 'muted small' }, cur.category),
      h('h3', { style: { margin: '2px 0 4px' } }, cur.name),
      cur.when ? h('p', { class: 'small' }, h('b', {}, 'Use when: '), cur.when) : null,
      cur.angles ? h('div', {}, h('h4', { class: 'vault-h' }, 'Angles'), lines(cur.angles), h('button', { class: 'small ghost', onclick: () => copy(`Write the copy for a "${cur.name}" email. Pick one angle:\n${cur.angles}\n\nFill in this brief, keeping its labels:\n\n${cur.brief}`, 'Copied a prompt for your AI or copywriter: angles + the brief to fill in.') }, 'Copy as a prompt for your AI')) : null,
      cur.blocks ? h('div', {}, h('h4', { class: 'vault-h' }, 'Blocks that work'), lines(cur.blocks)) : null,
      h('h4', { class: 'vault-h' }, 'The brief'),
      h('div', { class: 'row' },
        h('button', { class: 'small primary', onclick: () => copy(cur.brief, 'Copied: paste it into the task or the doc.') }, 'Copy the brief'),
        h('button', { class: 'small', onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([cur.brief], { type: 'text/markdown' })), download: `studio-brief-${cur.id.split('/').pop()}.md` }); document.body.append(a); a.click(); a.remove(); } }, 'Download')),
      h('pre', { class: 'brief-tpl' }, cur.brief));
  };
  sidePanel('Briefs', 'The brief vault', [
    h('p', { class: 'muted' }, `The studio brief for ${all.length - 1} kinds of email, each with the angles that work and the blocks it’s built from. Give clients the one that fits as their brief template; they can paste the angles into their own AI to write the copy. Every brief here reads perfectly in the studio.`),
    h('p', { class: 'small muted' }, 'Already have briefs in another format? No need to rewrite them: Add briefs (or Fit on a brief) matches them to the closest template here and lays them out for you, copy word for word.'),
    find, chips,
    h('div', { class: 'vault-grid' }, list, detail),
  ]);
  draw();
}

async function brandEditor(main, slug) {
  const existing = slug ? await api(`/api/brands/${slug}`) : null;
  const back = () => { S.editBrand = undefined; refresh(); };
  const { form, submit } = brandForm(existing, back);
  add(main, h('div', { class: 'head' }, h('div', {}, h('button', { class: 'ghost small', onclick: back }, '← Brands'), h('h1', {}, existing ? existing.name : 'Add a brand'))), form, h('div', { class: 'row', style: { marginTop: '16px' } }, act(existing ? 'Save' : 'Add brand', async () => { await submit(); toast('Saved.'); }, 'primary')));
  if (existing) {
    const rules = h('textarea', { style: { minHeight: '420px' } }, existing.rules || '');
    add(main, h('div', { class: 'card stack', style: { marginTop: '28px' } }, h('div', { class: 'row spread' }, h('h2', {}, 'Rule book (BRAND.md)'), act('Save rules', async () => { await api(`/api/brands/${slug}/rules`, { method: 'PUT', body: { text: rules.value } }); toast('Rules saved. New builds use them at once.'); }, 'primary small')), h('p', { class: 'muted small' }, 'Hard rules block export; soft rules warn. The Learn job keeps this current from client comments; your edits are kept.'), rules));
  }
}

// ======================================================================================================================
// Settings
// ======================================================================================================================
async function viewSettings(main) {
  const s = await api('/api/settings');
  await loadLive();
  const c = S.setup.connections;
  const patch = async (p, msg = 'Saved.') => {
    S.setup.settings = await api('/api/settings', { method: 'PUT', body: p });
    toast(msg);
  };
  const num = (val, onset, w = '90px') => h('input', { type: 'number', value: val, style: { width: w }, onchange: (e) => onset(Number(e.target.value)) });
  const jobs = ['learn', 'plan', 'build', 'remix', 'review', 'approve'];
  const MODEL = ['opus', 'sonnet', 'haiku'];
  const EFFORT = ['low', 'medium', 'high', 'xhigh', 'max'];
  add(main, 
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Settings'), h('p', { class: 'muted mono small' }, S.setup.studioDir)), h('button', { onclick: () => api('/api/open', { method: 'POST', body: { what: 'studio' } }) }, 'Open studio folder')),
    h('div', { class: 'stack' },
      h('div', { class: 'card stack' },
        h('h2', {}, 'How it runs'),
        choice(s.mode === 'review', 'Review mode', 'You approve the week plan, then press Build.', () => patch({ mode: 'review', automation: { autoBuild: false } })),
        choice(s.mode === 'autopilot', 'Autopilot', 'Ready briefs are built as soon as they’re planned. Approvals stay yours.', () => patch({ mode: 'autopilot', automation: { autoBuild: true } })),
        h('label', { class: 'field', style: { maxWidth: '320px' } }, h('span', {}, 'Your name (on approvals)'), h('input', { type: 'text', value: s.reviewer, onchange: (e) => patch({ reviewer: e.target.value }) })),
      ),
      h('div', { class: 'card stack' },
        h('h2', {}, 'Automation'),
        check(s.automation.enabled, 'Check the boards on a timer (no AI)', S.scheduler?.lastRun ? `Last check ${ago(S.scheduler.lastRun)}.` : 'Never run yet.', (x) => patch({ automation: { enabled: x } }, x ? 'Automation on.' : 'Automation off.')),
        h('div', { class: 'row' }, h('span', {}, 'Every'), num(s.automation.everyMin, (x) => patch({ automation: { everyMin: x } })), h('span', {}, 'minutes'), act('Check now', async () => { const r = await api('/api/scheduler/run', { method: 'POST' }); toast(`Checked ${Object.keys(r.last?.brands || {}).length} brand(s); ${r.last?.queued?.length || 0} job(s) queued.`); }, 'small')),
        check(s.automation.autoPlan, 'Plan a brief as soon as it becomes ready', null, (x) => patch({ automation: { autoPlan: x } })),
        check(s.automation.weekly.enabled, 'Plan next week every', null, (x) => patch({ automation: { weekly: { enabled: x } } })),
        h('div', { class: 'row' }, h('select', { style: { width: 'auto' }, onchange: (e) => patch({ automation: { weekly: { day: Number(e.target.value) } } }) }, ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, n) => h('option', { value: n, selected: n === s.automation.weekly.day }, d))), h('span', {}, 'at'), num(s.automation.weekly.hour, (x) => patch({ automation: { weekly: { hour: Math.max(0, Math.min(23, x)) } } }), '70px'), h('span', {}, ':00')),
        check(!!S.autostart?.enabled, 'Start the studio when I log in (in the background)', S.autostart?.enabled ? S.autostart.file : 'Keeps automation running after a restart.', async (x) => { S.autostart = await api('/api/autostart', { method: 'POST', body: { enabled: x } }); toast(x ? 'It will start when you log in.' : 'It won’t start by itself any more.'); }),
        check(s.notifications, 'Notify me when a job finishes or fails', null, (x) => patch({ notifications: x })),
        check(s.autoReview, 'Check the copy and read client comments after every build', 'The reviewer compares every word with the brief and the client’s later comments. About one short job per version.', (x) => patch({ autoReview: x })),
      ),
      h('div', { class: 'card stack' },
        h('h2', {}, 'Connections'),
        connRow('Claude', S.setup.claude.loggedIn, S.setup.claude.loggedIn ? `${S.setup.claude.subscriptionType || ''} plan · Claude Code ${S.setup.claude.version || ''}` : 'Not signed in', S.setup.claude.loggedIn ? null : act('Sign in', () => api('/api/claude/login', { method: 'POST' }), 'small')),
        connRow('Figma for Claude', S.setup.figmaMcp.connected, S.setup.figmaMcp.connected ? 'Claude can build in your Figma files' : S.setup.figmaMcp.detail || 'Not connected', h('div', { class: 'row' }, !S.setup.figmaMcp.connected ? act('Connect', () => api('/api/figma/connect', { method: 'POST' }), 'small') : null, act('Test', async () => { await api('/api/figma/check', { method: 'POST' }); toast('Testing: see Activity.'); }, 'small'))),
        ['figma', ...PM_TOOLS, 'klaviyo'].map((t) => tokenRow(t, c[t] || { set: false })),
        act('Check all again', async () => { await loadSetup(true); refresh(); }, 'small'),
      ),
      slackSettings(CANVAS),
      h('div', { class: 'card stack' },
        h('h2', {}, 'Desktop app'),
        h('p', { class: 'muted small' }, 'Open the studio like any other app: its own window, no browser tabs. Closing the window keeps the studio running in the background.'),
        h('div', { class: 'row wrap' },
          act(navigator.platform.includes('Win') ? 'Add to the Start menu' : 'Add to Applications', async () => { const r = await api('/api/desktop/app', { method: 'POST' }); toast(r.ok ? `Added: ${r.where}` : 'Couldn’t add it.', !r.ok); }, 'small primary'),
          window.__installApp ? act('Install in this browser', async () => { window.__installApp.prompt(); await window.__installApp.userChoice; window.__installApp = null; refresh(); }, 'small') : null)),
      h('div', { class: 'card stack' },
        h('h2', {}, 'Models, effort and limits per job'),
        h('p', { class: 'muted small' }, 'Usage cap = the most one job may use, in API-equivalent dollars (on a Pro, Max or Team plan you pay your subscription; this tells how much of your plan a job takes). 0 = no cap.'),
        h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Job'), h('th', {}, 'Model'), h('th', {}, 'Effort'), h('th', { class: 'num' }, 'Usage cap $'), h('th', { class: 'num' }, 'Time limit min'))),
          h('tbody', {}, jobs.map((j) => h('tr', {},
            h('td', {}, j),
            h('td', {}, h('select', { onchange: (e) => patch({ models: { [j]: e.target.value } }) }, MODEL.map((m) => h('option', { selected: m === s.models[j] }, m)))),
            h('td', {}, h('select', { onchange: (e) => patch({ effort: { [j]: e.target.value } }) }, EFFORT.map((m) => h('option', { selected: m === s.effort[j] }, m)))),
            h('td', { class: 'num' }, num(s.budgetUsd[j], (x) => patch({ budgetUsd: { [j]: x } }))),
            h('td', { class: 'num' }, num(s.timeoutMin[j], (x) => patch({ timeoutMin: { [j]: x } }))),
          )))),
        h('div', { class: 'row' }, h('span', {}, 'Fix rounds after a failed gate'), num(s.fixRounds, (x) => patch({ fixRounds: x }), '70px')),
      ),
      h('div', { class: 'card stack' }, h('h2', {}, 'Setup'), h('p', { class: 'muted small' }, 'Walk through the setup again: Claude, Figma, your board, Klaviyo, a brand. Nothing is lost.'), h('button', { class: 'small', onclick: async () => { await api('/api/settings', { method: 'PUT', body: { setupDone: false } }); S.wizard = 0; await loadSetup(); refresh(); } }, 'Run setup again')),
    ),
  );
}
function connRow(name, ok, detail, action) {
  return h('div', { class: 'row spread', style: { borderBottom: '1px solid var(--line)', paddingBottom: '10px' } }, h('div', {}, h('b', {}, name), h('div', { class: 'muted small' }, detail)), h('div', { class: 'row' }, h('span', { class: `pill ${ok ? 'ok' : 'bad'}` }, ok ? 'connected' : 'not connected'), action));
}
function tokenRow(t, c) {
  const label = { figma: 'Figma token (previews + free checks)', asana: 'Asana', clickup: 'ClickUp', monday: 'Monday', klaviyo: 'Klaviyo (read-only key: templates, flows, campaigns)' }[t];
  const input = h('input', { type: 'password', placeholder: c.set ? `…${c.last4}` : 'paste a token', style: { width: '200px' }, autocomplete: 'off' });
  return connRow(label, c.set, c.set ? `${c.name || c.email || ''} · saved ${ago(c.savedAt)}` : 'No token', h('div', { class: 'row' }, input, act(c.set ? 'Replace' : 'Save', async () => { const r = await api(`/api/connections/${t}`, { method: 'PUT', body: { token: input.value } }); S.setup.connections = r.connections; toast(`Works: ${r.who.name || r.who.email}`); refresh(); }, 'small'), c.set ? act('Remove', async () => { S.setup.connections = await api(`/api/connections/${t}`, { method: 'DELETE' }); refresh(); }, 'small ghost') : null));
}

// ======================================================================================================================
// Usage
// ======================================================================================================================
async function viewMetrics(main) {
  const m = await api('/api/metrics');
  add(main, 
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Usage'), h('p', { class: 'muted' }, 'Time, tokens and API-equivalent usage per job, as Claude Code reports them. On a Pro, Max or Team plan you pay your subscription, not these dollars.'))),
    h('div', { class: 'grid2' },
      h('div', { class: 'card' }, h('p', { class: 'muted small' }, 'All jobs'), h('h1', {}, fmtUsd(m.total))),
      h('div', { class: 'card' }, h('p', { class: 'muted small' }, 'Emails built or revised'), h('h1', {}, m.byType.filter((x) => ['build', 'remix'].includes(x.type)).reduce((s, x) => s + x.done, 0))),
    ),
    h('div', { class: 'card', style: { marginTop: '16px' } }, h('h3', { style: { marginBottom: '8px' } }, 'By job'), h('table', {}, h('thead', {}, h('tr', {}, ['Job', 'Runs', 'Done', 'Failed', 'Avg time', 'Avg usage', 'Tokens in', 'Tokens out'].map((x, n) => h('th', { class: n ? 'num' : '' }, x)))), h('tbody', {}, m.byType.map((x) => h('tr', {}, h('td', {}, x.type), h('td', { class: 'num' }, x.count), h('td', { class: 'num' }, x.done), h('td', { class: 'num' }, x.failed), h('td', { class: 'num' }, fmtMs(x.ms / Math.max(1, x.count))), h('td', { class: 'num' }, fmtUsd(x.costUsd / Math.max(1, x.count))), h('td', { class: 'num' }, x.tokensIn.toLocaleString()), h('td', { class: 'num' }, x.tokensOut.toLocaleString()))))) ),
    h('div', { class: 'card', style: { marginTop: '16px' } }, h('h3', { style: { marginBottom: '8px' } }, 'By week'), h('table', {}, h('thead', {}, h('tr', {}, ['Week of', 'Jobs', 'Emails', 'Usage'].map((x, n) => h('th', { class: n ? 'num' : '' }, x)))), h('tbody', {}, m.byWeek.map((w) => h('tr', {}, h('td', {}, w.week), h('td', { class: 'num' }, w.jobs), h('td', { class: 'num' }, w.emails), h('td', { class: 'num' }, fmtUsd(w.costUsd))))))),
  );
}

// ======================================================================================================================
// Requests: ask the studio in your words; Claude does it here and answers in the thread
// ======================================================================================================================
const REQ = { composer: null, text: null, brand: null, replies: new Map(), brands: null };
const REQ_EXAMPLES = ['Connect a brand to its ClickUp list', 'Sync every brand and tell me what designers handed in', 'Set up a new client brand', 'When I approve a designer’s email, move the task to “move to figma”'];
function reqComposer() {
  if (REQ.composer) return REQ.composer;
  REQ.text = h('textarea', { rows: 3, placeholder: 'What do you need? e.g. “Connect Northwind to its ClickUp list”, “Set up a new client”, “Plan next week”…', 'aria-label': 'Your request' });
  REQ.brand = h('select', { 'aria-label': 'About which brand' }, h('option', { value: '' }, 'Any brand'));
  const sendIt = act('Send', async () => {
    const text = REQ.text.value.trim();
    if (!text) throw new Error('Write what you need first.');
    await api('/api/requests', { method: 'POST', body: { text, brand: REQ.brand.value || null } });
    REQ.text.value = '';
    toast('On it: the reply appears below.');
    refresh();
  }, 'primary');
  REQ.text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) sendIt.click(); });
  REQ.composer = h('div', { class: 'card req-new' },
    REQ.text,
    h('div', { class: 'row spread', style: { marginTop: '8px' } },
      h('div', { class: 'row' }, REQ_EXAMPLES.map((x) => h('button', { type: 'button', class: 'chip ghost small', onclick: () => { REQ.text.value = x; REQ.text.focus(); } }, x))),
      h('div', { class: 'row' }, REQ.brand, sendIt)));
  return REQ.composer;
}
async function viewRequests(main) {
  const [list, brands] = await Promise.all([api('/api/requests'), REQ.brands ? Promise.resolve(REQ.brands) : api('/api/brands')]);
  REQ.brands = brands;
  const composer = reqComposer();
  if (REQ.brand.options.length === 1) {
    const by = {};
    for (const b of brands) (by[b.agency?.name || 'No agency'] ||= []).push(b);
    for (const [ag, bs] of Object.entries(by)) REQ.brand.append(h('optgroup', { label: ag }, bs.map((b) => h('option', { value: b.slug }, b.name))));
  }
  const nameOf = (slug) => brands.find((b) => b.slug === slug)?.name || slug;
  // threads: a request and the replies that continue it
  const byId = Object.fromEntries(list.map((r) => [r.id, r]));
  const rootOf = (r) => { let x = r; for (let i = 0; x.parent && byId[x.parent] && i < 50; i++) x = byId[x.parent]; return x.id; };
  const threads = {};
  for (const r of [...list].reverse()) (threads[rootOf(r)] ||= []).push(r);
  const order = Object.values(threads).sort((a, b) => String(b[b.length - 1].createdAt).localeCompare(String(a[a.length - 1].createdAt)));
  const needBtn = (n) => (n.what.startsWith('token-') ? h('button', { class: 'small primary', onclick: () => go('settings') }, `Add the ${({ 'token-clickup': 'ClickUp', 'token-asana': 'Asana', 'token-monday': 'Monday', 'token-figma': 'Figma' })[n.what]} token`) : null);
  const turn = (r) => [
    h('div', { class: 'req-you' }, h('div', { class: 'muted small' }, `You · ${new Date(r.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`, r.brand ? h('span', { class: 'chip small', style: { marginLeft: '6px' } }, nameOf(r.brand)) : null), h('div', { class: 'req-text' }, r.text)),
    h('div', { class: `req-studio s-${r.status}` },
      h('div', { class: 'muted small' }, 'Studio'),
      ['queued', 'running'].includes(r.status) ? h('div', { class: 'vc-live small' }, h('span', { class: 'fl-dot' }), h('span', { 'data-now': r.id }, r.status === 'queued' ? 'Waiting its turn' : r.now || 'Working on it…')) : null,
      r.status === 'done' ? [h('div', { class: 'req-text' }, r.result?.reply || 'Done.'),
        (r.result?.done || []).length ? h('ul', { class: 'req-done small' }, r.result.done.map((x) => h('li', { class: x.startsWith('✗') ? 'bad' : '' }, x.startsWith('✗') ? x : `✓ ${x}`))) : null,
        (r.result?.needs || []).length ? h('div', { class: 'row', style: { marginTop: '8px' } }, r.result.needs.map((n) => [needBtn(n), n.what === 'answer' ? h('span', { class: 'chip flag small' }, 'Needs your answer') : null])) : null] : null,
      ['failed', 'stopped'].includes(r.status) ? [h('div', { class: 'req-text bad' }, r.status === 'stopped' ? 'Stopped.' : r.error || 'It failed.'), act('Try again', async () => { await api(`/api/jobs/${r.id}/retry`, { method: 'POST' }); refresh(); }, 'small')] : null)];
  const replyBox = (t) => {
    const last = t[t.length - 1];
    if (['queued', 'running'].includes(last.status)) return null;
    let ta = REQ.replies.get(t[0].id);
    if (!ta) { ta = h('textarea', { rows: 2, placeholder: 'Answer or ask a follow-up…', 'aria-label': 'Reply' }); REQ.replies.set(t[0].id, ta); }
    const b = act('Reply', async () => {
      const text = ta.value.trim();
      if (!text) throw new Error('Write your reply first.');
      await api('/api/requests', { method: 'POST', body: { text, parent: last.id, brand: last.brand } });
      ta.value = '';
      refresh();
    }, 'small');
    ta.onkeydown = (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) b.click(); };
    return h('div', { class: 'req-reply' }, ta, b);
  };
  add(main,
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Requests'), h('p', { class: 'muted' }, 'Ask the studio in your own words: connect a board, set up a client, sync, plan a week, change how reviews go back to designers. Claude does it on this computer and answers here. It never posts to your boards or messages anyone.')),
      h('div', { class: 'row' }, act('Sync every board now', async () => { const r = await api('/api/scheduler/run', { method: 'POST' }); const n = Object.values(r.last?.brands || {}).reduce((s2, x) => s2 + (x.handIns || 0), 0); toast(`Boards read again${n ? ` · ${n} designer hand-in${n > 1 ? 's' : ''}` : ''}.`); refresh(); }))),
    composer,
    order.length ? h('div', { class: 'req-list' }, order.map((t) => h('section', { class: 'card req-thread' }, t.map(turn), replyBox(t)))) : h('p', { class: 'muted', style: { marginTop: '24px' } }, 'No requests yet. Try one of the examples above.'));
  // a live update re-renders the page: put the cursor back where the person was typing
  const f = REQ.focused;
  if (f?.el?.isConnected) { f.el.focus({ preventScroll: true }); try { f.el.setSelectionRange(f.start, f.end); } catch {} }
  else if (!REQ.typedOnce) REQ.text.focus({ preventScroll: true });
}
document.addEventListener('focusin', (e) => { if (e.target.closest?.('.req-new, .req-reply')) { REQ.focused = { el: e.target }; REQ.typedOnce = true; } });
document.addEventListener('selectionchange', () => { const el = REQ.focused?.el; if (el && document.activeElement === el) Object.assign(REQ.focused, { start: el.selectionStart, end: el.selectionEnd }); });
document.addEventListener('focusout', (e) => { if (REQ.focused?.el === e.target && e.relatedTarget) REQ.focused = null; });

// ======================================================================================================================
// Help
// ======================================================================================================================
function viewHelp(main) {
  const qa = [
    ['A week, start to finish', 'Friday: Plan next week (or let the Friday job do it). Read the plan and send the client questions yourself. Press Build for the planned emails. Review each one: Approve, or Request changes (a new version is made; every version is kept in 🗄 Superseded). In Figma, set the links with your email plugin and export. Tick the two checks in the review panel.'],
    ['What “reshuffle only” means', 'The studio never draws a new element. It clones the brand’s approved emails and rows, then reorders, resizes, flips, and swaps copy and photos. That’s why the brand’s own look survives, and why every row on the card is labeled Observed, Inferred or Substituted.'],
    ['Verdicts', 'NOT READY: a hard rule failed or a row has no label. UNVERIFIED: no failures, but a person hasn’t confirmed the links and the HTML export. READY WITH SUBSTITUTIONS: all good; some photos or copy were swapped (listed). READY: all good.'],
    ['The copy check', 'After every build the reviewer reads every client comment (the task’s comments and replies, Figma comments on the email, messages you paste from Slack or email), applies the client’s changes over the brief, newest first, and compares every word on the email. BOUNCE: some copy differs, isn’t in the brief, or a brief line is missing. ADMIT WITH PATCHES: it matches, relying on client changes or product pages. ADMIT: the email is the brief, word for word. In the review panel: Add these to my notes for the maker, Leave as is (accept a difference on this email), Paste a message, Check again.'],
    ['“Claude: sign in needed”', 'Settings → Connections → Sign in. A Terminal window opens; sign in to claude.ai in your browser.'],
    ['Figma says it needs authentication', 'Settings → Connections → Figma for Claude → Connect. Allow access in the browser. Then Test.'],
    ['A job failed', 'Activity shows why in one line. Press Retry. If it says “usage limit”, wait for your plan to reset. Every agent’s full log is in the logs folder.'],
    ['It bills an API key, not my plan', 'ANTHROPIC_API_KEY is set on your computer. Remove it from your shell profile, open a new terminal, sign in again.'],
    ['Where are my files?', 'Everything is in your studio folder (Settings → Open studio folder): brands/<brand>/ has the rule book, the library, the week plans and one folder per email. Back up that folder and you have everything.'],
  ];
  add(main, 
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Help'), h('p', { class: 'muted' }, 'The full guide is next to the app: Email-Studio-Guide.html.')), h('button', { onclick: () => api('/api/open', { method: 'POST', body: { what: 'guide' } }) }, 'Open the guide folder')),
    h('div', { class: 'stack' }, qa.map(([q, a]) => h('details', { class: 'card flat' }, h('summary', {}, q), h('p', { class: 'muted', style: { marginTop: '8px' } }, a)))),
  );
}

// a browser that can install the studio as an app (Chrome, Edge) offers it here; Settings shows the button
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); window.__installApp = e; });

// ---- start ------------------------------------------------------------------------------------------------------------------
(async () => {
  try {
    await Promise.all([loadSetup(), loadLive(), loadSlack(CANVAS)]);
    connect();
    refresh();
    initChat(CANVAS);
  } catch (e) {
    put($app, h('div', { class: 'boot' }, h('div', { class: 'boot-mark' }, '!'), h('p', {}, `The studio isn’t answering: ${e.message}`), h('p', { class: 'small' }, 'Is the Email Studio window still open? Start it again with “Start Email Studio”.')));
  }
})();

// ---- tooltips: every title in the app becomes one styled tooltip -----------------------------------------------------------
// It waits 450 ms the first time (no accidental pop-ups), then opens instantly on the next thing you point at for a moment,
// rises 3px from the element and flips below it near the top of the window. Mouse only: touch keeps the native behaviour.
{
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('role', 'tooltip');
  document.body.append(tip);
  let timer = null, cur = null, pending = null, lastHide = 0;
  const hide = () => { clearTimeout(timer); if (!cur) return; cur = null; tip.classList.remove('on'); lastHide = Date.now(); };
  const show = (el) => {
    const text = el.dataset.tip;
    if (!text || !el.isConnected) return;
    tip.textContent = text;
    tip.classList.toggle('instant', Date.now() - lastHide < 400);
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, hgt = tip.offsetHeight;
    const below = r.top < hgt + 14;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    tip.style.top = `${below ? r.bottom + 8 : r.top - hgt - 8}px`;
    tip.style.setProperty('--ty', below ? '-3px' : '3px');
    tip.style.setProperty('--to', below ? 'center top' : 'center bottom');
    cur = el;
    requestAnimationFrame(() => tip.classList.add('on'));
  };
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const el = e.target.closest?.('[title], [data-tip]');
    if (!el || el === cur) return;
    if (el.hasAttribute('title')) { const t = el.getAttribute('title'); el.removeAttribute('title'); if (t) el.dataset.tip = t; if (!el.getAttribute('aria-label') && !el.textContent.trim()) el.setAttribute('aria-label', t); }
    hide();
    clearTimeout(timer);
    pending = el;
    timer = setTimeout(() => { pending = null; show(el); }, Date.now() - lastHide < 400 ? 0 : 450);
  });
  document.addEventListener('pointerout', (e) => { if (cur && !cur.contains(e.relatedTarget)) hide(); else if (!cur && pending && !pending.contains(e.relatedTarget)) { clearTimeout(timer); pending = null; } });
  for (const ev of ['pointerdown', 'scroll', 'keydown']) document.addEventListener(ev, hide, true);
}
