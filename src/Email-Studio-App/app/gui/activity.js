// The activity command: everything the studio is doing, on every page.
//   The card in the menu · what runs this second (with its wireframe, its step, how far it is), what waits behind it,
//                          what is being watched and when it is checked next, and today's numbers. Always in view.
//   The panel it opens   · the same, in full, over whatever page you are on: Now (each thing in motion on its own card),
//                          Up next (the queue in order, then what waits on you, most urgent first), Done (what ended),
//                          a live strip of numbers and two small charts. A second tab lists everything the studio caught.
// It only follows events and one plain-code answer from the server (/api/activity): nothing here uses Claude.
import { wire } from './wire.js';
import { agentOf } from './pulse.js';
import { viewHome } from './home.js';
import { openEmail } from './flow.js';

const A = { X: null, data: null, open: false, el: null, body: null, tab: 'live', timer: null, wait: null, said: {}, busy: null, canvas: null, scroll: 0 };

const KIND = { build: 'Build', remix: 'New version', review: 'Copy check', fit: 'Layout match', plan: 'Week plan', learn: 'Brand study', library: 'Library read', approve: 'Approval', ask: 'Question', deskfix: 'Fix', deskapprove: 'Approval', reftag: 'Reference read', present: 'Presentation', refdossier: 'Dossier' };
const DOING = { build: 'Building', remix: 'Making a new version', review: 'Checking the copy', fit: 'Matching a layout', plan: 'Planning the week', learn: 'Studying the brand', library: 'Reading the library', approve: 'Approving', ask: 'Answering', deskfix: 'Fixing', deskapprove: 'Approving', reftag: 'Reading references', present: 'Writing a presentation', refdossier: 'Drawing a dossier' };
const name = (j) => String(j.title || '').replace(/^(Build|Check copy|Copy check|Review|Remix|Plan|Approve|Fit|Learn)\s*·\s*/i, '') || KIND[j.type] || j.type;
const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}:${String(s % 60).padStart(2, '0')}`; };
const about = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? 'under a minute' : m < 60 ? `~${m} min` : `~${Math.floor(m / 60)}h ${m % 60}m`; };
const money = (n) => `$${(n || 0).toFixed(2)}`;
const tok = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n || 0));
const startOf = (j) => Date.parse(j.startedAt || j.createdAt || '') || Date.now();

export function initActivity(X) {
  A.X = X;
  load();
  clearInterval(A.timer);
  A.timer = setInterval(tick, 1000);
}
async function load() {
  try { A.data = await A.X.api('/api/activity'); A.busy = A.data.watch?.scheduler?.busy || null; } catch { return; }
  drawCard();
  drawPanel();
}
const soon = (ms = 350) => { clearTimeout(A.wait); A.wait = setTimeout(load, ms); };
// live events from the app: a job moved, an agent said something, the checker looked at something
export function activityEvent(kind, ev) {
  if (!A.X) return;
  if (kind === 'feed' && ev?.jobId) { A.said[ev.jobId] = ev.text; paintSaid(ev.jobId); return; }
  if (kind === 'step' && ev?.jobId) { A.said[ev.jobId] = ev.now || ev.label; paintSaid(ev.jobId); return; }
  if (kind === 'scheduler') { A.busy = ev?.busy || null; paintBusy(); if (!ev?.busy) soon(); return; }
  soon(kind === 'job' ? 150 : 600);
}
function paintSaid(id) { for (const el of document.querySelectorAll(`[data-ac-said="${CSS.escape(id)}"]`)) if (el.textContent !== A.said[id]) { el.textContent = A.said[id]; el.classList.remove('ac-swap'); void el.offsetWidth; el.classList.add('ac-swap'); } }
function paintBusy() {
  for (const el of document.querySelectorAll('[data-ac-busy]')) { el.hidden = !A.busy; const t = el.querySelector('span'); if (t) t.textContent = A.busy?.what || ''; }
  for (const el of document.querySelectorAll('[data-ac-idle]')) el.hidden = !!A.busy;
}
// once a second: the clocks, the bars and the countdowns move without redrawing anything
function tick() {
  const now = Date.now();
  for (const el of document.querySelectorAll('[data-ac-since]')) el.textContent = clock(now - Number(el.dataset.acSince));
  for (const el of document.querySelectorAll('[data-ac-prog]')) {
    const spent = now - Number(el.dataset.acProg), typ = Number(el.dataset.acTyp) || 300000;
    el.style.width = `${Math.min(97, Math.max(3, (spent / typ) * 100))}%`;
    el.parentElement.classList.toggle('over', spent > typ);
  }
  for (const el of document.querySelectorAll('[data-ac-left]')) { const left = Number(el.dataset.acTyp) - (now - Number(el.dataset.acLeft)); el.textContent = left > 20000 ? `${about(left)} left` : left > -60000 ? 'almost done' : `${about(-left)} over its usual time`; }
  for (const el of document.querySelectorAll('[data-ac-until]')) { const left = Number(el.dataset.acUntil) - now; el.textContent = left > 0 ? clock(left) : 'any second'; }
  for (const el of document.querySelectorAll('[data-ac-ring]')) { const from = Number(el.dataset.acFrom), to = Number(el.dataset.acRing); el.style.setProperty('--p', String(Math.min(1, Math.max(0, (now - from) / Math.max(1, to - from))))); }
  for (const el of document.querySelectorAll('[data-ac-ago]')) el.textContent = A.X.ago(el.dataset.acAgo);
}

// ---- pieces both the card and the panel use ----------------------------------------------------------------------------------
// an email shows as its wireframe; a job about something else (a question, a week plan, a board) as a small sign
const SIGN = { ask: '?', plan: '▦', learn: '◈', library: '▤', reftag: '❖', present: '▭', refdossier: '❖', fit: '⇄', approve: '✓', deskfix: '✎', deskapprove: '✓' };
const thumb = (j, cls) => (j.wire ? wire(A.X.h, j.wire, cls) : A.X.h('span', { class: `ac-src${cls ? ` ${cls}` : ''}` }, SIGN[j.type] || '✉'));
function bar(j) {
  const h = A.X.h, s = startOf(j);
  return h('span', { class: 'ac-bar' }, h('i', { 'data-ac-prog': s, 'data-ac-typ': j.typicalMs }));
}
function spark(hours) {
  const h = A.X.h, max = Math.max(1, ...hours.map((x) => x.done + x.failed)), nowH = new Date().getHours();
  return h('span', { class: 'ac-spark', role: 'img', 'aria-label': `Runs by hour today: ${hours.filter((x) => x.done + x.failed).map((x) => `${x.h}h ${x.done + x.failed}`).join(', ') || 'none yet'}` },
    hours.map((x) => h('i', { class: `${x.done + x.failed ? 'on' : ''}${x.h === nowH ? ' now' : ''}${x.failed ? ' bad' : ''}`, title: `${String(x.h).padStart(2, '0')}:00 · ${x.done + x.failed} run${x.done + x.failed === 1 ? '' : 's'}${x.failed ? ` · ${x.failed} failed` : ''}${x.costUsd ? ` · ${money(x.costUsd)}` : ''}`, style: { height: `${x.done + x.failed ? Math.max(14, ((x.done + x.failed) / max) * 100) : 4}%` } })));
}
function watchLine(short = false) {
  const h = A.X.h, w = A.data.watch, s = w.scheduler;
  const next = Date.parse(s.nextRun || ''), last = Date.parse(s.lastRun || '');
  return [
    h('span', { class: 'ac-watch busy', 'data-ac-busy': '1', hidden: !A.busy }, h('i', { class: 'ac-spin' }), h('span', {}, A.busy?.what || '')),
    h('span', { class: 'ac-watch', 'data-ac-idle': '1', hidden: !!A.busy },
      s.enabled && next ? h('i', { class: 'ac-ring', 'data-ac-ring': next, 'data-ac-from': last || next - (s.everyMin || 15) * 60000 }) : h('i', { class: 'ac-ring off' }),
      s.enabled ? h('span', {}, short ? 'Next check in ' : 'Boards and sources: next check in ', next ? h('b', { 'data-ac-until': next }, clock(next - Date.now())) : 'a moment')
        : h('span', {}, short ? 'Checks are off' : 'Automatic checks are off (Settings → Automation)'))];
}

// ---- the card in the menu ---------------------------------------------------------------------------------------------------
export function sideCard() {
  const X = A.X, h = X.h, d = A.data, st = X.health();
  const open = () => openActivity();
  const shell = (tone, ...kids) => h('div', { class: `ac-card ${tone}`, role: 'button', tabindex: '0', 'aria-label': 'Activity: what the studio is doing. Opens the activity panel.', onclick: open, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } } }, ...kids);
  const head = (tone, text, right) => h('div', { class: 'ac-c-head' }, h('span', { class: `ac-dot ${tone}`, 'aria-hidden': 'true' }), h('b', { class: 'side-label' }, text), right ? h('span', { class: 'ac-c-right side-label' }, right) : null);
  if (st.bad) return shell('bad', head('bad', st.head), h('div', { class: 'ac-c-line side-label' }, st.line));
  if (!d) return shell('ok', head('ok', 'Live'), h('div', { class: 'ac-c-line side-label muted' }, 'Reading the studio…'));
  const cur = d.running[0], q = d.queue, t = d.today;
  const you = d.totals?.you || 0;
  return shell(cur || q.length ? 'run' : 'ok',
    head(cur ? 'run' : q.length ? 'wait' : 'ok', cur ? 'Working' : q.length ? 'Waiting to run' : 'Live · in sync', [q.length ? `${q.length} in line` : null, d.chats.length ? 'chat' : null].filter(Boolean).join(' · ') || null),
    cur ? h('div', { class: 'ac-c-job side-label' },
      thumb(cur, 'ac-c-wf'),
      h('div', { class: 'ac-c-txt' },
        h('span', { class: 'ac-c-kind' }, DOING[cur.type] || 'Working', h('em', { 'data-ac-since': startOf(cur) }, clock(Date.now() - startOf(cur)))),
        h('b', {}, name(cur)),
        cur.brandName ? h('span', { class: 'muted' }, cur.brandName) : null)) : null,
    cur ? h('div', { class: 'side-label' }, bar(cur),
      h('div', { class: 'ac-c-said', 'data-ac-said': cur.id }, A.said[cur.id] || cur.steps.slice(-1)[0]?.now || cur.steps.slice(-1)[0]?.label || 'Starting'),
      h('div', { class: 'ac-c-steps', 'aria-hidden': 'true' }, cur.steps.map((s) => h('i', { class: s.status })), h('span', { class: 'muted', 'data-ac-left': startOf(cur), 'data-ac-typ': cur.typicalMs }, ''))) : null,
    q.length ? h('ol', { class: 'ac-c-q side-label' }, q.slice(0, 3).map((j) => h('li', {}, h('span', { class: 'n' }, String(j.place)), h('span', { class: 't' }, `${KIND[j.type] || j.type} · ${name(j)}`), h('span', { class: 'muted' }, about(j.startsInMs).replace('~', '')))),
      q.length > 3 ? h('li', { class: 'muted' }, `and ${q.length - 3} more`) : null) : null,
    !cur && !q.length && d.recent[0] ? h('div', { class: 'ac-c-line side-label' }, h('span', { class: d.recent[0].status === 'failed' ? 'bad-t' : 'muted' }, d.recent[0].status === 'failed' ? 'Failed: ' : 'Last: '), `${KIND[d.recent[0].type] || d.recent[0].type} · ${name(d.recent[0])}`, h('span', { class: 'muted', 'data-ac-ago': d.recent[0].endedAt }, X.ago(d.recent[0].endedAt))) : null,
    h('div', { class: 'ac-c-watch side-label' }, watchLine(true)),
    h('div', { class: 'ac-c-day side-label' }, spark(d.hours),
      h('span', { class: 'ac-c-nums' }, h('b', {}, String(t.runs)), ` run${t.runs === 1 ? '' : 's'} today`, t.costUsd ? ` · ${money(t.costUsd)}` : '', t.failed ? h('span', { class: 'bad-t' }, ` · ${t.failed} failed`) : null)),
    you ? h('div', { class: 'ac-c-you side-label' }, h('b', {}, String(you)), ` wait${you === 1 ? 's' : ''} on you`) : null);
}
function drawCard() { const el = document.querySelector('.ac-card'); if (el) { el.replaceWith(sideCard()); tick(); } }

// ---- the panel ----------------------------------------------------------------------------------------------------------------
export function openActivity(tab) {
  if (!A.X) return;
  if (tab) A.tab = tab;
  if (A.open) return drawPanel();
  const h = A.X.h;
  A.open = true;
  A.body = h('div', { class: 'ac-body' });
  const panel = h('section', { class: 'ac-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Activity' }, A.body);
  A.el = h('div', { class: 'ac-back', onclick: (e) => { if (e.target === A.el) closeActivity(); } }, panel);
  document.body.append(A.el);
  document.addEventListener('keydown', keys, true);
  requestAnimationFrame(() => A.el?.classList.add('open'));
  drawPanel();
  load();
  A.X.api('/api/canvas').then((d) => (A.canvas = d)).catch(() => {});
}
export function closeActivity() {
  if (!A.open) return;
  A.open = false;
  document.removeEventListener('keydown', keys, true);
  const el = A.el;
  A.el = null; A.body = null;
  el?.classList.remove('open');
  setTimeout(() => el?.remove(), 180);
}
export const activityOpen = () => A.open;
function keys(e) {
  if (e.key !== 'Escape' || e.target.closest?.('input, textarea, select')) return;
  if (document.querySelector('.cv-modal, .rw-modal, dialog[open]')) return; // something opened on top of the panel closes first
  e.preventDefault(); e.stopPropagation(); closeActivity();
}
// the app redrew itself (a filter in "Everything caught" asks for that): follow it
export function activityRefresh() { drawCard(); if (A.open && A.tab === 'all') drawPanel(); }

function drawPanel() {
  if (!A.open || !A.body) return;
  const X = A.X, h = X.h, d = A.data;
  const scroller = A.body.querySelector('.ac-scroll');
  if (scroller) A.scroll = scroller.scrollTop;
  const tabs = [['live', 'Live'], ['all', 'Everything caught']];
  const cur = d?.running[0];
  const sum = !d ? 'Reading the studio…' : cur || d.queue.length
    ? [cur ? '1 running' : null, d.queue.length ? `${d.queue.length} in line` : null, d.chats.length ? `${d.chats.length} chat answer${d.chats.length === 1 ? '' : 's'}` : null, `clear in ${about(d.clearInMs)}`].filter(Boolean).join(' · ')
    : 'Nothing is running. The studio is watching your boards and sources.';
  const head = h('header', { class: 'ac-head' },
    h('div', {}, h('h2', {}, 'Activity'), h('p', { class: 'muted' }, sum)),
    h('div', { class: 'ac-tabs', role: 'tablist' }, tabs.map(([k, label]) => h('button', { role: 'tab', 'aria-selected': String(A.tab === k), class: A.tab === k ? 'on' : '', onclick: () => { A.tab = k; A.scroll = 0; drawPanel(); } }, label))),
    h('div', { class: 'row' },
      X.act('Check everything now', async () => { await X.api('/api/scheduler/run', { method: 'POST' }).catch(() => {}); await X.api('/api/slack/check', { method: 'POST' }).catch(() => {}); await load(); }, 'small'),
      h('button', { class: 'ghost small icon', 'aria-label': 'Close (Esc)', onclick: closeActivity }, '✕')));
  let body;
  if (A.tab === 'all') { body = h('div', { class: 'ac-scroll ac-all' }); viewHome(body, { ...X, refresh: () => drawPanel() }); }
  else body = d ? h('div', { class: 'ac-scroll' }, numbers(), h('div', { class: 'ac-cols' }, colNow(), colNext(), colDone())) : h('div', { class: 'ac-scroll' }, h('p', { class: 'muted' }, 'Reading the studio…'));
  X.put(A.body, head, body);
  body.scrollTop = A.scroll;
  tick();
}

function numbers() {
  const X = A.X, h = X.h, d = A.data, t = d.today, cur = d.running[0];
  const rate = t.runs ? Math.round((t.done / t.runs) * 100) : null;
  const tile = (cls, big, label, extra, on) => h(on ? 'button' : 'div', { class: `ac-tile ${cls}`, onclick: on || null }, h('b', {}, big), h('span', {}, label), extra ? h('small', {}, extra) : null);
  const maxDay = Math.max(1, ...d.days.map((x) => x.runs));
  return h('div', { class: 'ac-nums' },
    tile(cur ? 'run' : '', cur ? h('span', { 'data-ac-since': startOf(cur) }, clock(Date.now() - startOf(cur))) : '0', cur ? 'running now' : 'running', cur ? `${DOING[cur.type] || 'Working'}` : 'idle'),
    tile(d.queue.length ? 'wait' : '', String(d.queue.length), 'in line', d.queue.length ? `clear in ${about(d.clearInMs)}` : 'nothing waits'),
    tile(d.totals?.you ? 'you' : '', String(d.totals?.you || 0), 'wait on you', d.totals?.client ? `${d.totals.client} on the client` : null, () => { closeActivity(); X.go('review'); }),
    tile('', String(t.runs), 'runs today', t.runs ? `${rate}% went through${t.failed ? ` · ${t.failed} failed` : ''}` : 'none yet'),
    tile('', money(t.costUsd), 'usage today', `${tok(t.tokens)} tokens · ${about(t.workMs).replace('~', '')} of work`),
    h('div', { class: 'ac-chart' }, h('span', { class: 'ac-chart-h' }, 'Today, by hour'), spark(d.hours), h('span', { class: 'ac-axis' }, h('i', {}, '0h'), h('i', {}, '12h'), h('i', {}, '23h'))),
    h('div', { class: 'ac-chart' }, h('span', { class: 'ac-chart-h' }, 'Last 7 days'),
      h('span', { class: 'ac-days', role: 'img', 'aria-label': d.days.map((x) => `${x.label} ${x.runs} runs`).join(', ') }, d.days.map((x) => h('i', { title: `${x.label} · ${x.runs} run${x.runs === 1 ? '' : 's'} · ${x.emails} email${x.emails === 1 ? '' : 's'} built · ${money(x.costUsd)}${x.failed ? ` · ${x.failed} failed` : ''}` }, h('u', { class: x.failed ? 'bad' : '', style: { height: `${x.runs ? Math.max(10, (x.runs / maxDay) * 100) : 3}%` } }), h('s', {}, x.label.slice(0, 2)))))));
}

function colNow() {
  const X = A.X, h = X.h, d = A.data;
  const w = d.watch, s = w.scheduler;
  const cards = d.running.map((j) => {
    const ag = agentOf(j.agent);
    const last = j.steps.slice(-1)[0];
    return h('article', { class: 'ac-job', 'data-ref': j.brand && j.target ? `${j.brand}/${j.target}` : null },
      h('div', { class: 'ac-job-top' },
        h('div', { class: 'ac-job-wf' }, thumb(j)),
        h('div', { class: 'ac-job-t' },
          h('span', { class: 'ac-kind' }, h('span', { class: `ac-agent ${ag.tone}`, title: ag.name }, ag.mark), `${DOING[j.type] || 'Working'} · ${ag.name}`),
          h('h3', {}, name(j)),
          h('span', { class: 'muted small' }, [j.brandName, j.by ? `asked by ${j.by}` : null, j.model].filter(Boolean).join(' · ')))),
      h('div', { class: 'ac-job-prog' }, bar(j),
        h('div', { class: 'row spread small' }, h('span', {}, h('b', { 'data-ac-since': startOf(j) }, clock(Date.now() - startOf(j))), ' so far · ', h('span', { 'data-ac-left': startOf(j), 'data-ac-typ': j.typicalMs }, '')), h('span', { class: 'muted' }, `usually ${about(j.typicalMs).replace('~', '')}`))),
      h('ol', { class: 'ac-steps' }, j.steps.map((st, i) => h('li', { class: st.status },
        h('i', { 'aria-hidden': 'true' }, st.status === 'done' ? '✓' : st.status === 'running' ? '' : st.status === 'failed' ? '✕' : String(i + 1)),
        h('span', { class: 'l' }, st.label, st.ai ? h('em', {}, 'Claude') : null),
        h('span', { class: 'muted small' }, st.status === 'running' ? 'now' : [st.ms ? clock(st.ms) : null, st.costUsd ? money(st.costUsd) : null].filter(Boolean).join(' · '))))),
      h('p', { class: 'ac-said' }, h('span', { 'aria-hidden': 'true' }, '“'), h('span', { 'data-ac-said': j.id }, A.said[j.id] || last?.now || last?.label || 'Starting')),
      h('div', { class: 'row spread' },
        h('span', { class: 'ac-meter' }, h('b', {}, money(j.costUsd)), ' so far', j.tokens ? ` · ${tok(j.tokens)} tokens` : '', ` · step ${j.steps.length}`),
        h('div', { class: 'row' },
          j.brand && j.target && j.wire ? h('button', { class: 'small ghost', onclick: () => openRef(j.brand, j.target) }, 'Open the email') : null,
          X.act('Stop', async () => { await X.api(`/api/jobs/${j.id}/cancel`, { method: 'POST' }); await load(); }, 'small danger'))));
  });
  const held = (d.held || []).map((b) => h('article', { class: 'ac-mini held' }, h('span', { class: 'ac-pause', 'aria-hidden': 'true' }, 'Ⅱ'),
    h('div', {}, h('b', {}, b.reason === 'limit' ? `On hold until ${b.until ? new Date(b.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Claude’s usage resets'}` : 'On hold: paused'),
      h('span', { class: 'muted small' }, `${b.waiting} build${b.waiting === 1 ? '' : 's'} wait${b.waiting === 1 ? 's' : ''}${b.reason === 'limit' ? ' · Claude’s usage limit was reached; they carry on by themselves' : ''}`)),
    X.act('Carry on now', async () => { await X.api(`/api/batches/${b.id}/resume`, { method: 'POST' }); await load(); }, 'small')));
  const chats = d.chats.map((c) => h('article', { class: 'ac-mini' }, h('i', { class: 'ac-spin' }), h('div', {}, h('b', {}, 'Claude is answering in the chat'), h('span', { class: 'muted small' }, c.title)), h('button', { class: 'small ghost', onclick: () => { closeActivity(); X.askClaude?.(''); } }, 'Open')));
  const dot = (tone) => h('i', { class: `ac-sdot ${tone}` });
  const boards = w.boards.map((b) => h('li', {}, dot(b.error ? 'bad' : b.skipped ? 'off' : b.becameReady ? 'new' : 'ok'), h('span', { class: 't' }, b.name),
    h('span', { class: `small ${b.error ? 'bad-t' : 'muted'}` }, b.error ? b.error.slice(0, 90) : b.skipped ? 'no board connected' : [`${b.open ?? 0} open`, b.becameReady ? `${b.becameReady} became ready` : null, b.clientApproved ? `${b.clientApproved} approved by the client` : null, b.handIns ? `${b.handIns} handed in` : null].filter(Boolean).join(' · '))));
  const sl = w.slack, rf = w.references;
  const watch = h('article', { class: 'ac-watchcard' },
    h('div', { class: 'ac-w-head' }, watchLine(false)),
    h('p', { class: 'muted small' }, s.enabled ? ['Plain code, no Claude: every ', h('b', {}, `${s.everyMin} min`), s.lastRun ? [' · last looked ', h('span', { 'data-ac-ago': s.lastRun }, X.ago(s.lastRun))] : null, s.queued ? ` · queued ${s.queued} job${s.queued === 1 ? '' : 's'}` : null] : 'Use “Check everything now” to look once.'),
    h('ul', { class: 'ac-w-list' }, boards,
      sl ? h('li', {}, dot(!sl.connected ? 'off' : sl.lastError ? 'bad' : sl.waiting ? 'new' : 'ok'), h('span', { class: 't' }, 'Slack'), h('span', { class: `small ${sl.lastError ? 'bad-t' : 'muted'}` }, !sl.connected ? 'not connected' : sl.lastError ? sl.lastError.slice(0, 90) : [`${sl.channels} channel${sl.channels === 1 ? '' : 's'}`, sl.everyMin ? `every ${sl.everyMin} min` : null, sl.waiting ? `${sl.waiting} new` : 'nothing new'].filter(Boolean).join(' · '))) : null,
      rf ? h('li', {}, dot(rf.error ? 'bad' : rf.added ? 'new' : 'ok'), h('span', { class: 't' }, 'Reference sources'), h('span', { class: `small ${rf.error ? 'bad-t' : 'muted'}` }, rf.error ? String(rf.error).slice(0, 90) : rf.busy ? 'being read' : [`${rf.checked ?? 0} checked`, rf.added ? `${rf.added} new design${rf.added === 1 ? '' : 's'}` : 'nothing new'].join(' · '))) : null));
  return h('section', { class: 'ac-col' }, h('h3', { class: 'ac-col-h' }, 'Now', h('span', {}, String(d.running.length + d.chats.length + (d.held || []).length + (A.busy ? 1 : 0)))),
    cards.length ? cards : h('div', { class: 'ac-empty' }, h('b', {}, 'Nothing is running'), h('span', { class: 'muted small' }, d.queue.length ? 'The next job starts in a moment.' : 'Queue a build from the Studio page, or ask Claude with ⌘K.')),
    held, chats, h('h4', { class: 'ac-sub' }, 'Watching'), watch);
}

function colNext() {
  const X = A.X, h = X.h, d = A.data;
  const q = d.queue.map((j) => h('li', { class: 'ac-row' },
    h('span', { class: 'ac-place' }, String(j.place)),
    h('span', { class: 'ac-row-wf' }, thumb(j)),
    h('span', { class: 'ac-row-t' }, h('b', {}, name(j)), h('span', { class: 'muted small' }, [KIND[j.type] || j.type, j.brandName, `starts in ${about(j.startsInMs).replace('~', 'about ')}`].filter(Boolean).join(' · '))),
    X.act('Remove', async () => { await X.api(`/api/jobs/${j.id}/cancel`, { method: 'POST' }); await load(); }, 'small ghost')));
  const send = (s) => { if (!s) return null; const days = Math.round((new Date(`${s}T00:00:00`) - new Date(new Date().toDateString())) / 864e5); return days === 0 ? 'sends today' : days === 1 ? 'sends tomorrow' : days < 0 ? `${-days} day${days === -1 ? '' : 's'} past its send date` : `sends in ${days} days`; };
  const needs = d.needs.map((x, i) => h('li', { class: `ac-row need${x.send && new Date(`${x.send}T23:59:59`) < new Date() ? ' late' : ''}`, tabindex: '0', role: 'button', onclick: () => (x.kind === 'email' ? openRef(x.brand, x.id) : (closeActivity(), X.go('overview'))), onkeydown: (e) => { if (e.key === 'Enter') e.currentTarget.click(); } },
    h('span', { class: 'ac-place you' }, String(i + 1)),
    h('span', { class: 'ac-row-wf' }, x.kind === 'email' ? wire(h, x.wire || {}) : h('span', { class: 'ac-src' }, x.source === 'Slack' ? 'SL' : '•')),
    h('span', { class: 'ac-row-t' }, h('b', {}, x.title), h('span', { class: 'small' }, h('span', { class: 'warn-t' }, x.text), [x.brandName, send(x.send)].filter(Boolean).map((t) => ` · ${t}`)))));
  return h('section', { class: 'ac-col' },
    h('h3', { class: 'ac-col-h' }, 'Up next', h('span', {}, String(d.queue.length))),
    q.length ? h('ol', { class: 'ac-list' }, q) : h('div', { class: 'ac-empty' }, h('b', {}, 'Nothing in line'), h('span', { class: 'muted small' }, 'Jobs run one at a time, in the order they were asked.')),
    h('h4', { class: 'ac-sub' }, 'Waits on you, most urgent first', d.totals?.you > needs.length ? h('button', { class: 'linklike small', onclick: () => { A.tab = 'all'; A.scroll = 0; drawPanel(); } }, `all ${d.totals.you}`) : null),
    needs.length ? h('ol', { class: 'ac-list' }, needs) : h('div', { class: 'ac-empty' }, h('b', {}, 'Nothing waits on you')));
}

function colDone() {
  const X = A.X, h = X.h, d = A.data;
  const ICON = { done: '✓', failed: '✕', stopped: '■' };
  const rows = d.recent.map((j) => h('li', { class: `ac-row done ${j.status}` },
    h('span', { class: `ac-st ${j.status}`, title: j.status }, ICON[j.status] || '·'),
    h('span', { class: 'ac-row-wf' }, thumb(j)),
    h('span', { class: 'ac-row-t' }, h('b', {}, name(j)),
      h('span', { class: 'muted small' }, [KIND[j.type] || j.type, j.brandName, j.ms ? clock(j.ms) : null, j.costUsd ? money(j.costUsd) : null].filter(Boolean).join(' · '), ' · ', h('span', { 'data-ac-ago': j.endedAt }, X.ago(j.endedAt))),
      j.status === 'failed' && (j.error || j.steps.find((s) => s.error)) ? h('span', { class: 'bad-t small' }, String(j.error || j.steps.find((s) => s.error).error).slice(0, 140)) : null),
    ['failed', 'stopped'].includes(j.status) ? X.act('Retry', async () => { await X.api(`/api/jobs/${j.id}/retry`, { method: 'POST' }); await load(); }, 'small') : j.brand && j.target && j.wire ? h('button', { class: 'small ghost', onclick: () => openRef(j.brand, j.target) }, 'Open') : null));
  return h('section', { class: 'ac-col' }, h('h3', { class: 'ac-col-h' }, 'Done', h('span', {}, String(d.today.runs), ' today')),
    rows.length ? h('ol', { class: 'ac-list' }, rows) : h('div', { class: 'ac-empty' }, h('b', {}, 'Nothing has run yet')));
}

async function openRef(brand, id) {
  const X = A.X;
  try { A.canvas ||= await X.api('/api/canvas'); } catch {}
  const c = (A.canvas?.brands || []).find((b) => b.slug === brand)?.cards.find((y) => String(y.id) === String(id));
  if (!c) return X.toast('That email is not in the Studio any more.', true);
  closeActivity();
  openEmail(X, c, A.canvas);
}
