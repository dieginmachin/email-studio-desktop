// Home: the chat and the tasks, and nothing else.
//   Left   · Claude. The thread scrolls inside its own frame and the composer stays at the bottom, so nothing on the page
//            moves when a chat gets long. Above it, the task in focus: its six steps (Brief → Copy → Layout → Design →
//            Review → Deliver), the one thing to do next, and what each step holds (the brief's lines, the copy check,
//            the layouts it can start from, the build as the agents talk, the review's open calls, the hand-off).
//   Right  · Tasks: every open email in the order to work them, each a picture with where it is in the six steps.
// One click on a task puts it in focus and in the chat. The page keeps its DOM between live refreshes: data is fetched
// again on every studio event and redrawn only when it changed.
import { openEmail } from './flow.js';
import { openVault } from './vault.js';
import { dockChat, undockChat, chatActions, chatAbout, chatSay, ASK } from './chat.js';
import { pulse, onPulse, mark, roomLines, agentOf, nowLine } from './pulse.js';
import { openReviewer, reviewHooks, reviewerOpen } from './review.js';
import { makerBadge, copyTag, eta, kbd } from './maker.js';

const O = { root: null, X: null, data: null, sig: '', loading: null, again: false, seen: new Set(), entered: false, tick: null, canvas: null, nav: null, sel: null, step: null, detail: false, talking: false, tasks: {}, thumbs: {}, bodySig: '', cardKey: '', dir: 0, armed: null, armT: null };
const ls = (k, d) => { try { const v = localStorage.getItem(`es.ov.${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem(`es.ov.${k}`, JSON.stringify(v)); } catch {} };

const TYPE = { build: 'Build', remix: 'New version', review: 'Copy check', fit: 'Fit brief', plan: 'Plan', learn: 'Learn brand', library: 'Library', ask: 'Request', approve: 'Approve', ping: 'Check' };
const STEPS = [['brief', 'Brief'], ['copy', 'Copy'], ['layout', 'Layout'], ['design', 'Design'], ['review', 'Review'], ['deliver', 'Deliver']];
const STATE = { done: 'done', now: 'yours to do', wait: 'waiting', live: 'Claude is on it', bad: 'needs a fix', todo: 'not yet' };
const SVG = {
  check: '<path d="M3.5 8.5 6.6 11.5 12.5 5" />',
  sync: '<path d="M13 8a5 5 0 0 1-9 3M3 8a5 5 0 0 1 9-3"/><path d="M12 2.5V5H9.5M4 13.5V11h2.5"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  chev: '<path d="M4 6l4 4 4-4"/>',
  out: '<path d="M6 3h7v7M13 3 5 11"/>',
  spark: '<path d="M8 2v12M2 8h12M3.8 3.8l8.4 8.4M12.2 3.8l-8.4 8.4"/>',
  you: '<circle cx="8" cy="5.3" r="2.7"/><path d="M2.8 13.6c.6-2.7 2.7-4.1 5.2-4.1s4.6 1.4 5.2 4.1"/>',
  clock: '<circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2 1.3"/>',
  eye: '<path d="M1.8 8s2.3-4.2 6.2-4.2S14.2 8 14.2 8s-2.3 4.2-6.2 4.2S1.8 8 1.8 8Z"/><circle cx="8" cy="8" r="1.9"/>',
  pen: '<path d="M10.8 2.8l2.4 2.4L6 12.4l-3 .6.6-3z"/>',
  grid: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M2.5 6.5h11M7 6.5v7"/>',
  skip: '<path d="M4 3.5 9 8l-5 4.5M11.5 3.5v9"/>',
};
const svg = (h, k, cls = 'hm-i') => h('span', { class: cls, 'aria-hidden': 'true', html: `<svg viewBox="0 0 16 16">${SVG[k]}</svg>` });

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const short = (t, brand) => {
  let s = String(t || '').replace(/^\([A-Z0-9]{1,6}\)\s*\d{6}\s*\|\s*/, '').replace(/^(Build|Check copy|v\d+) · /, '');
  if (brand) s = s.replace(new RegExp(`^${String(brand).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–·:|]\\s*`, 'i'), '');
  return s.trim() || t;
};
const hello = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
const dur = (ms) => { if (ms == null) return ''; const m = Math.round(ms / 60000); return m < 1 ? `${Math.max(1, Math.round(ms / 1000))} s` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim(); };
const sendText = (d) => d == null ? null : d < -1 ? `${-d} days late` : d === -1 ? '1 day late' : d === 0 ? 'Sends today' : d === 1 ? 'Sends tomorrow' : d < 7 ? `Sends in ${d} days` : `Sends in ${Math.round(d / 7)} wk`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const caret = (h) => h('span', { class: 'caret', 'aria-hidden': 'true' }, '▸');
const brandName = (slug) => O.X.brands().find((b) => b.slug === slug)?.name || slug || '';
const layoutName = (n) => String(n || '').replace(/^\d{6}\s*(\([A-Z]{1,4}\))?\s*/, '');
const keyOf = (e) => `${e.brand}/${e.id}`;
const todo = () => O.data?.todo || [];
const everything = () => [...todo(), ...(O.data?.approved || [])];
// what to do first: the first task that is yours (not one Claude or a designer is on)
const nextUp = () => todo().find((e) => e.stage !== 'working' && !e.live) || todo()[0] || null;
const cur = () => everything().find((e) => keyOf(e) === O.sel) || nextUp();
const chip = (e) => ({ kind: 'email', key: keyOf(e), brand: e.brand, brandName: e.brandName, id: e.id, name: e.title, stage: e.stage, version: e.version, img: e.img, imgFallback: e.imgFallback, inDays: e.inDays });

// a server started before this page was updated sends no track: work it out here the same way (lib/overview.mjs trackOf)
function trackOf(e) {
  const built = e.version > 0, ap = e.stage === 'approved', live = !!e.live, s = {};
  s.brief = e.stage === 'brief' ? 'wait' : 'done';
  s.copy = e.stage === 'brief' ? 'todo' : built && !ap && /bounced/i.test(e.next?.text || '') ? 'bad' : 'done';
  s.layout = built || ap || live ? 'done' : e.stage === 'brief' ? 'todo' : e.start?.by === 'you' ? 'done' : 'now';
  s.design = live ? 'live' : ap || built ? 'done' : e.stage === 'working' ? 'wait' : e.stage === 'ready' && s.layout === 'done' ? 'now' : 'todo';
  s.review = ap ? 'done' : e.stage === 'review' && !live ? 'now' : 'todo';
  s.deliver = ap ? 'done' : 'todo';
  const step = ap ? 'deliver' : live || e.stage === 'working' ? 'design' : e.stage === 'brief' ? 'brief' : e.stage === 'review' ? 'review' : s.layout === 'now' ? 'layout' : 'design';
  return { step, states: STEPS.map(([k]) => s[k]) };
}

// ---- mount ------------------------------------------------------------------------------------------------------------------
// called on every app refresh (live events come every few seconds): the first call builds the page, the rest only reload
export function viewOverview(main, X, nav) {
  O.X = X; O.nav = nav;
  if (!O.root) {
    const h = X.h;
    O.root = h('div', { class: 'hm' });
    O.focusEl = h('section', { class: 'hm-focus', 'aria-label': 'Task in focus' });
    O.dock = h('div', { class: 'hm-dock cl-dock', 'aria-label': 'Claude' });
    O.tasksEl = h('aside', { class: 'hm-tasks', 'aria-label': 'Tasks' });
    O.hello = h('div', { class: 'hm-hello' });
    O.root.append(h('section', { class: 'hm-main' }, O.focusEl, O.dock), O.tasksEl);
    O.root.addEventListener('click', onClick);
    O.root.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('li[data-act][tabindex]')) { e.preventDefault(); onClick(e); } });
    // what the agents say lands on the task in focus without touching the rest of the page
    onPulse(() => { if (O.root.isConnected && cur()?.live) patchTalk(); });
  }
  if (O.root.parentNode !== main) { main.replaceChildren(O.root); O.entered = false; O.root.classList.remove('entered'); }
  if (O.data) draw(); else { X.put(O.tasksEl, skeleton(X.h)); X.put(O.focusEl, skeleton(X.h)); }
  chatActions.open = openCard;
  chatActions.review = (brand, id) => review(brand, id);
  reviewHooks.ask = (text, item) => chatSay(text, { item });
  reviewHooks.changed = () => { O.tasks = {}; O.sig = ''; load(); };
  reviewHooks.full = (brand, id) => O.nav?.review(`studio:${brand}/${id}`);
  dockChat(O.dock, { stage: true, empty: () => O.hello, onState: ({ active }) => { if (O.talking === !!active) return; O.talking = !!active; O.peek = false; if (O.data) drawFocus(); O.root.classList.toggle('talking', O.talking); } });
  load();
  if (!O.tick) O.tick = setInterval(tickLive, 1000);
  if (!O.canvas) X.api('/api/canvas').then((d) => (O.canvas = d)).catch(() => {});
}
export function leaveOverview() { chatActions.open = null; chatActions.review = null; undockChat(); clearInterval(O.tick); O.tick = null; }

// one fetch at a time; an event during a fetch asks for one more after it
function load() {
  if (O.loading) { O.again = true; return O.loading; }
  O.loading = (async () => {
    try {
      const d = await O.X.api('/api/overview');
      for (const e of [...d.todo, ...(d.approved || [])]) e.track ||= trackOf(e);
      O.data = d;
      const { at, ...rest } = d;
      const sig = JSON.stringify({ ...rest, live: { id: d.live.running?.id, steps: d.live.running?.steps?.map((s) => s.label + s.status), q: d.live.waiting.map((w) => w.id) } });
      if (sig !== O.sig || !O.tasksEl.querySelector('.ht-h')) { O.sig = sig; draw(); } else tickLive();
    } catch (e) {
      if (!O.data) O.X.put(O.tasksEl, O.X.h('p', { class: 'bad' }, e.message));
    } finally {
      O.loading = null;
      if (O.again) { O.again = false; load(); }
    }
  })();
  return O.loading;
}

function draw() {
  if (!O.root.isConnected) return;
  if (O.sel && !everything().some((e) => keyOf(e) === O.sel)) { O.sel = null; O.step = null; O.detail = false; }
  drawHello();
  drawFocus();
  drawTasks();
  thumbsFor(todo().filter((e) => !e.img && !e.imgFallback && (e.frame || e.start)?.fileKey).map((e) => { const p = e.frame || e.start; return { id: p.id, fileKey: p.fileKey, brand: p.brand || e.brand }; }));
  if (!O.entered) setTimeout(() => { O.entered = true; O.root.classList.add('entered'); }, 700);
  for (const e of todo()) O.seen.add(keyOf(e));
  mark(O.root);
}
const skeleton = (h) => h('div', { class: 'hm-skel', 'aria-busy': 'true' }, h('i'), h('i'), h('i'));

// the first thing in the chat before anything is said: one sentence on the day, and what is next
function drawHello() {
  const X = O.X, h = X.h, t = O.data.totals, name = X.name(), nx = nextUp();
  const need = t.review + t.ready + t.brief;
  X.put(O.hello,
    h('h1', {}, `${hello()}${name ? `, ${name}` : ''}`),
    h('p', {},
      need ? [h('b', {}, plural(need, 'design')), ` need${need === 1 ? 's' : ''} you`] : 'Nothing needs you right now',
      t.late ? [', ', h('b', { class: 'late' }, `${t.late} past ${t.late === 1 ? 'its' : 'their'} send date`)] : t.soon ? [', ', h('b', {}, `${t.soon} sending in the next two days`)] : null, '. ',
      nx ? ['Start with ', h('button', { class: 'linkish', 'data-act': 'select', 'data-brand': nx.brand, 'data-id': nx.id }, short(nx.title, nx.brandName)), ', or ask for anything.'] : 'Ask for anything, or start a new design.'));
}

// ---- pictures ---------------------------------------------------------------------------------------------------------------
function picture(h, e, cls) {
  const pic = e.img || e.imgFallback;
  const none = () => h('span', { class: 'hm-initial' }, (e.brandName || '?').slice(0, 1));
  // not built yet: show the approved email it will start from, marked as the layout (not the design)
  // designed by hand outside the studio: the real frame from Figma
  if (!pic && e.frame?.fileKey) { const u = O.thumbs[e.frame.id]; return h('span', { class: `${cls} frame${u ? ' has' : ''}`, 'aria-hidden': 'true', 'data-thumb': e.frame.id, style: u ? { backgroundImage: `url(${u})` } : null, title: `“${e.frame.name}” in Figma` }, none()); }
  if (!pic && e.start?.fileKey) { const u = O.thumbs[e.start.id]; return h('span', { class: `${cls} start${u ? ' has' : ''}`, 'aria-hidden': 'true', 'data-thumb': e.start.id, style: u ? { backgroundImage: `url(${u})` } : null, title: `Starts from “${layoutName(e.start.name)}”` }, none(), h('em', {}, 'Layout')); }
  return h('span', { class: `${cls}${pic ? '' : ' none'}`, 'aria-hidden': 'true' },
    pic ? h('img', { src: pic, alt: '', loading: 'lazy', onerror: (ev) => { const t = ev.target; if (e.imgFallback && t.src.indexOf(e.imgFallback) < 0) t.src = e.imgFallback; else { t.parentNode.classList.add('none'); t.replaceWith(none()); } } }) : none());
}
// Figma renders each layout preview on request (cached after): fetch the missing ones, then paint them in place
function thumbsFor(list) {
  const need = list.filter((c) => c.fileKey && !(c.id in O.thumbs));
  if (!need.length) return;
  for (const c of need) O.thumbs[c.id] = c.thumb || null;
  const by = {};
  for (const c of need) (by[c.brand] ||= []).push({ id: c.id, fileKey: c.fileKey });
  for (const [brand, items] of Object.entries(by)) O.X.api(`/api/brands/${brand}/thumbs`, { method: 'POST', body: { items } }).then((t) => {
    for (const [id, url] of Object.entries(t.thumbs || {})) {
      O.thumbs[id] = url;
      for (const el of O.root.querySelectorAll(`[data-thumb="${CSS.escape(id)}"]`)) { el.style.backgroundImage = `url(${url})`; el.classList.add('has'); }
    }
  }).catch(() => {});
}

// ---- the task in focus ------------------------------------------------------------------------------------------------------
// one email's whole process, fetched once per email and per data change (code only, no tokens)
function taskOf(key) {
  const c = O.tasks[key];
  if (c && c.sig === O.sig) return c.data;
  if (!c?.loading) {
    const [brand, id] = key.split('/');
    O.tasks[key] = { ...(c || {}), loading: true };
    O.X.api(`/api/overview/task?brand=${encodeURIComponent(brand)}&id=${encodeURIComponent(id)}`)
      .then((data) => { O.tasks[key] = { data, sig: O.sig }; })
      .catch(() => { O.tasks[key] = { data: c?.data || null, sig: O.sig }; O.taskDown = true; })
      .finally(() => { if (cur() && keyOf(cur()) === key) drawFocus(); });
  }
  return c?.data || null; // the last answer while the new one loads: no flash
}
const sendChip = (h, e) => { const late = e.inDays !== null && e.inDays < 0 && e.stage !== 'approved', soon = e.inDays !== null && e.inDays >= 0 && e.inDays <= 2 && e.stage !== 'approved'; return e.inDays === null ? null : h('span', { class: `hm-send${late ? ' late' : soon ? ' soon' : ''}` }, sendText(e.inDays)); };
const bounced = (e) => /bounced/i.test(e.next?.text || '');
const stepOf = (e, k) => e.track.states[STEPS.findIndex(([s]) => s === k)];

// one sentence: where this email is, and what happens next
function nextLine(h, e) {
  const key = keyOf(e);
  if (e.live) return [e.live.state === 'running' ? `${agentOf(liveAgent()).name} is on it: ` : 'In the queue: ', h('span', { class: 'hf-live', 'data-ref-now': key }, nowLine() || 'starting')];
  if (e.stage === 'approved') return 'Approved. It sits in ✅ Approved in Figma, ready to hand off.';
  if (e.stage === 'review' && !e.version) return e.frame ? `Designed by hand in Figma (“${layoutName(e.frame.name)}”), outside the studio. Nothing here checked it.` : 'Designed by hand outside the studio. The studio has no frame for it and never checked it.';
  if (e.stage === 'review') return bounced(e) ? `The copy check bounced v${e.version}: go through its calls, then approve or send it back.` : `v${e.version} is built and checked. It’s your call.`;
  if (e.stage === 'ready') return e.track.step === 'layout' ? (e.start ? `The brief reads clean. It starts from “${layoutName(e.start.name)}”: keep it or pick another, then build.` : 'The brief reads clean. Pick a layout, or build and let the Maker choose.') : `The brief reads clean and the layout is picked${e.start ? ` (“${layoutName(e.start.name)}”)` : ''}: one click builds it.`;
  if (e.stage === 'brief') return `${e.next.text}. Nothing gets built until the brief is whole.`;
  return e.next.text;
}
const liveAgent = () => { const p = pulse(); const last = p.feed.filter((f) => f.jobId === p.cur?.id).slice(-1)[0]; return last?.agent || ({ build: 'maker', remix: 'maker', review: 'reviewer', fit: 'sorter', plan: 'lead', learn: 'librarian', library: 'librarian' })[p.cur?.type] || 'studio'; };

// the one button that moves this email forward
function primary(h, e, cls = 'ink') {
  const d = { 'data-brand': e.brand, 'data-id': e.id };
  if (e.live) { const r = pulse().cur; return h('span', { class: 'tag run hf-run' }, e.live.state === 'running' ? ['Building', r?.startedAt ? h('span', { class: 'mono', 'data-elapsed': r.startedAt }, dur(Date.now() - Date.parse(r.startedAt))) : null] : e.live.ahead ? `Queued · ${e.live.ahead} ahead` : 'Up next'); }
  if (e.stage === 'review') return h('button', { class: cls, 'data-act': 'review', ...d }, `Review v${e.version || 1}`, caret(h));
  if (e.stage === 'ready') return h('button', { class: cls, 'data-act': 'build', ...d }, 'Build it', caret(h));
  if (e.stage === 'brief') return h('button', { class: cls, 'data-act': 'brief', ...d, 'data-url': e.url || '' }, e.url ? 'Open the brief' : 'See why', e.url ? svg(h, 'out') : caret(h));
  if (e.stage === 'approved' && e.figmaUrl) return h('a', { class: `btn ${cls}`, href: e.figmaUrl, target: '_blank', rel: 'noopener' }, 'Open in Figma', svg(h, 'out'));
  return h('button', { class: cls, 'data-act': 'open', ...d }, 'Open', caret(h));
}
const dot = (h, s) => h('i', { class: `hm-dot s-${s}`, 'aria-hidden': 'true', html: s === 'done' ? `<svg viewBox="0 0 16 16">${SVG.check}</svg>` : s === 'bad' ? '!' : '' });

// ---- the fastest way to done ------------------------------------------------------------------------------------------------------
// what is left on this email, as the hops that finish it: who does each (you, Claude, the client, a designer) and how long
// Claude's take here. The six steps say where it is; this says how few moves are left.
function route(e, tk) {
  const T = O.data?.turn || {}, fo = tk?.review, out = [];
  const you = (label) => out.push({ who: 'you', label }), ai = (label, ms, live) => out.push({ who: 'claude', label, ms, live });
  if (e.stage === 'approved') { you('Hand it off'); return out; }
  if (e.stage === 'brief') out.push({ who: 'client', label: 'Client completes the brief' });
  if (!e.version && e.stage === 'review') { you('Review'); you('Approve'); return out; } // designed outside the studio
  if (!e.version) { ai(e.live ? 'Building' : 'Build', T.build, !!e.live); you('Review'); you('Approve'); return out; }
  if (e.live) { ai('New version', T.remix, true); you('Review'); you('Approve'); return out; }
  if (e.stage === 'working') { out.push({ who: 'designer', label: 'Designer hands it in' }); you('Review'); you('Approve'); return out; }
  const n = fo ? fo.open.length : bounced(e) ? 1 : 0;
  if (n) you(fo ? plural(n, 'call') : 'Calls');
  if (fo && (fo.openFix || fo.counts.fix)) ai(`Fix → v${e.version + 1}`, T.remix);
  you(fo?.handIn ? 'Verdict' : 'Approve');
  return out;
}
const WHO = { you: ['you', 'You'], claude: ['spark', 'Claude'], client: ['clock', 'The client'], designer: ['you', 'A designer'] };

// the moves on this email, biggest first: the one that finishes it fastest, then the ways to look closer or talk first
function deck(h, e, tk) {
  const T = O.data?.turn || {}, fo = tk?.review, out = [];
  const add = (act, label, o = {}) => out.push({ act, label, ...o });
  if (e.live) { add('watch', 'Watch it build', { icon: 'eye', key: 'W' }); }
  else if (e.stage === 'review') {
    const n = fo ? fo.open.length : 0, sug = fo ? fo.counts.leave + fo.counts.fix : 0;
    if (!e.version && e.figmaUrl) { add('figma', 'Open in Figma', { main: true, sub: 'Designed by hand, outside the studio', key: '⏎' }); add('review', 'Review desk', { icon: 'eye', key: 'R' }); }
    else if (!e.version) add('review', 'Open the review', { main: true, sub: 'Designed outside the studio', key: '⏎' });
    else if (!fo) add('review', `Review v${e.version}`, { main: true, sub: 'Open the design', key: '⏎' });
    else if (fo.handIn) add('review', 'Review the hand-in', { main: true, sub: 'A designer made this one', key: '⏎' });
    else if (n) { add('review', `Review ${plural(n, 'call')}`, { main: true, sub: 'One at a time, on the design', key: '⏎' }); if (sug) add('accept', `Accept ${plural(sug, 'suggestion')}`, { icon: 'check', key: 'A', title: [fo.counts.leave ? `Leave ${fo.counts.leave} as is` : null, fo.counts.fix ? `mark ${fo.counts.fix} Fix it` : null].filter(Boolean).join(', ') }); }
    else if (fo.openFix) { add('runfix', `Run ${plural(fo.openFix, 'fix', 'fixes')} → v${fo.version + 1}`, { main: true, sub: `${eta(T.remix)} · Claude`, key: '⏎', arm: true }); add('review', 'Look first', { icon: 'eye', key: 'R' }); }
    else if (!fo.approveLock) { add('approve', `Approve v${fo.version}`, { main: true, go: true, sub: 'Nothing open: it can go', key: '⏎', arm: true, v: fo.version }); add('review', 'Look first', { icon: 'eye', key: 'R' }); }
    else add('review', `Review v${e.version}`, { main: true, sub: fo.approveLock, key: '⏎' });
    add('ask', 'Talk it through', { icon: 'spark', key: 'T', k: 'calls', claude: true });
    if (fo && !n) add('ask', 'Ask for a change', { icon: 'pen', key: 'C', k: 'change' });
  } else if (e.stage === 'ready') {
    add('build', 'Build it', { main: true, sub: `${eta(T.build)} · Claude builds, the Bouncer checks`, key: '⏎', arm: true });
    add('layouts', e.start ? 'Other layouts' : 'Pick a layout', { icon: 'grid', key: 'L' });
    add('ask', 'Check the copy first', { icon: 'spark', key: 'T', k: 'copy', claude: true });
  } else if (e.stage === 'brief') {
    add('ask', 'Draft the question', { main: true, sub: 'Claude writes it, you send it', key: '⏎', k: 'question' });
    if (e.url) add('brief', 'Open the brief', { icon: 'out', key: 'B' });
    add('ask', 'Suggest the missing lines', { icon: 'spark', key: 'T', k: 'suggest', claude: true });
  } else if (e.stage === 'approved') {
    add('ask', 'Draft the hand-off note', { main: true, sub: 'Claude writes it, you post it', key: '⏎', k: 'handoff' });
    if (e.figmaUrl) add('figma', 'Open in Figma', { icon: 'out', key: 'F' });
  } else {
    add('open', 'Open the card', { icon: 'eye', key: '⏎' });
    add('ask', 'Talk it through', { icon: 'spark', key: 'T', k: 'brief', claude: true });
  }
  return out;
}
function deckButton(h, e, a) {
  const armed = O.armed === `${keyOf(e)}|${a.act}`;
  return h('button', { class: `hf-move${a.main ? ' main' : ''}${a.go ? ' go' : ''}${a.claude ? ' claude' : ''}${armed ? ' armed' : ''}`, 'data-act': a.act, 'data-k': a.k || null, 'data-v': a.v || null, 'data-key': a.key, 'data-arm': a.arm ? '1' : null, 'data-brand': e.brand, 'data-id': e.id, 'data-url': e.url || '', title: a.title || null },
    a.icon ? svg(h, a.icon) : null,
    h('span', { class: 'hf-move-t' }, h('b', {}, armed ? 'Press ⏎ again' : a.label), a.main && a.sub ? h('span', {}, a.sub) : null),
    kbd(h, a.key));
}

function drawFocus() {
  const X = O.X, h = X.h, e = cur();
  if (!O.data) return;
  if (!e) {
    O.focusEl.className = 'hm-focus empty';
    return X.put(O.focusEl, h('div', { class: 'hf-none' }, h('b', {}, 'Nothing is waiting'), h('p', {}, 'Every brief is designed. Start one here, or tell Claude what you need.'), h('button', { class: 'ink', 'data-act': 'new' }, 'New design', h('kbd', {}, 'N'))));
  }
  const key = keyOf(e), tk = taskOf(key), q = todo(), i = q.findIndex((x) => keyOf(x) === key);
  const isNext = nextUp() && keyOf(nextUp()) === key;
  const stepKey = O.step || e.track.step;
  const open = !!O.detail;
  const tag = isNext ? ['next', 'Next up'] : e.live ? ['run', 'In the works'] : e.stage === 'approved' ? ['ok', 'Approved'] : ['', 'In focus'];
  const sig = `${key}|${stepKey}|${open}`;
  const swap = O.entered && sig !== O.bodySig; O.bodySig = sig;
  // a new task comes in from the side it was asked from (next from the right, previous from the left)
  const turned = O.entered && O.cardKey && O.cardKey !== key; O.cardKey = key;
  O.focusEl.className = `hm-focus${open ? ' open' : ''}${O.peek ? ' peek' : ''}${turned ? ` turn-${O.dir < 0 ? 'prev' : 'next'}` : ''}`;
  O.dir = 0;
  const hops = route(e, tk), moves = deck(h, e, tk), done = e.track.states.filter((s) => s === 'done').length;
  const mins = hops.reduce((n, x) => n + (x.who === 'claude' ? x.ms || 0 : 0), 0), clicks = hops.filter((x) => x.who === 'you').length;
  const fo = tk?.review;
  X.put(O.focusEl,
    h('div', { class: 'hf-head' },
      h('button', { class: 'hf-pic', 'data-act': e.version ? 'review' : e.frame && e.figmaUrl ? 'figma' : 'open', 'data-brand': e.brand, 'data-id': e.id, 'data-ref': key, title: e.version ? 'Look at the design' : e.frame && e.figmaUrl ? 'Open the frame in Figma' : 'Open the card: brief, layout, files' }, picture(h, e, 'hf-img')),
      h('div', { class: 'hf-t' },
        h('div', { class: 'hf-kick' }, h('span', { class: `hf-tag ${tag[0]}` }, tag[1]), h('span', { class: 'hf-brand' }, e.brandName), sendChip(h, e),
          q.length > 1 && i >= 0 ? h('span', { class: 'hf-nav' },
            h('button', { class: 'icon', 'data-act': 'nav', 'data-d': '-1', 'aria-label': 'Previous task', title: 'Previous task (←)' }, '‹'),
            h('span', { class: 'hf-count' }, `${i + 1} of ${q.length}`),
            h('button', { class: 'icon', 'data-act': 'nav', 'data-d': '1', 'aria-label': 'Next task', title: 'Next task (→)' }, '›')) : null,
          // while you talk to Claude the card folds to one line; this opens it again
          h('button', { class: 'hf-peek', 'data-act': 'peek', 'aria-expanded': String(!!O.peek), title: O.peek ? 'Fold the card to one line while you chat' : 'Show the whole card' }, O.peek ? 'Less' : 'More')),
        h('h2', {}, short(e.title, e.brandName), e.version ? h('span', { class: 'hf-v' }, `v${e.version}`) : null),
        e.maker ? h('div', { class: 'hf-made' }, makerBadge(h, e.maker, { small: true }), copyTag(h, e.maker.copy), e.version ? h('button', { class: 'hf-src', 'data-act': 'sources', 'data-brand': e.brand, 'data-id': e.id, title: 'The layout it borrowed, each picture with the page it was found on' }, 'Sources') : null, fo?.open.length ? h('span', { class: `tag ${fo.open.some((x) => x.sev === 'HIGH') ? 'bad' : 'warn'}` }, `${plural(fo.open.length, 'call')} open`) : null) : null,
        h('p', { class: 'hf-now' }, nextLine(h, e)))),
    // the route: six small dots for where it is, then only what is left, hop by hop
    h('div', { class: 'hf-route' },
      h('button', { class: `hf-six${open ? ' on' : ''}`, 'data-act': 'fold', 'aria-expanded': String(open), title: `${STEPS.map(([, l], n) => `${l}: ${STATE[e.track.states[n]]}`).join('\n')}\n\nClick for the detail of each step` },
        h('span', { class: 'ht-dots', 'aria-hidden': 'true' }, e.track.states.map((s) => h('i', { class: `s-${s}` }))), h('span', {}, `${done} of 6`), svg(h, 'chev')),
      h('ol', { class: 'hf-hops', 'aria-label': 'What is left' },
        hops.map((x, n) => h('li', { class: `hf-hop w-${x.who}${n === 0 ? ' on' : ''}${x.live ? ' live' : ''}`, style: { '--j': n }, title: `${WHO[x.who][1]}${x.ms ? ` · usually ${eta(x.ms)} here` : ''}` },
          svg(h, WHO[x.who][0]), h('span', {}, x.label), x.ms ? h('em', {}, eta(x.ms)) : null)),
        h('li', { class: 'hf-hop end', style: { '--j': hops.length } }, svg(h, 'check'), h('span', {}, e.stage === 'approved' ? 'Delivered' : 'Done'))),
      h('span', { class: 'hf-left' }, [clicks ? plural(clicks, 'move') : null, mins ? `${eta(mins)} of Claude` : null].filter(Boolean).join(' · '))),
    // the moves: the fastest one big, the rest beside it, skip at the end
    h('div', { class: 'hf-deck', role: 'group', 'aria-label': 'What to do' },
      e.live ? primary(h, e) : null,
      moves.map((a) => deckButton(h, e, a)),
      q.length > 1 ? h('button', { class: 'hf-move skip', 'data-act': 'nav', 'data-d': '1', title: 'Leave it for later and show the next task' }, h('span', { class: 'hf-move-t' }, h('b', {}, 'Skip')), svg(h, 'skip'), kbd(h, '→')) : null),
    open ? h('ol', { class: 'hf-track', 'aria-label': 'Steps' }, STEPS.map(([k, l], n) => { const s = e.track.states[n]; return h('li', { class: `s-${s}` },
      h('button', { class: `hf-step s-${s}${k === stepKey ? ' on' : ''}${k === e.track.step ? ' cur' : ''}`, 'data-act': 'step', 'data-k': k, 'aria-pressed': String(k === stepKey), title: `${l}: ${STATE[s]}` }, dot(h, s), h('span', {}, l))); })) : null,
    open ? h('div', { class: `hf-body${swap ? ' swap' : ''}`, 'data-step': stepKey }, stepBody(h, e, tk, stepKey), h('button', { class: 'hf-close', 'data-act': 'fold', title: 'Hide the detail' }, 'Hide', kbd(h, 'Esc'))) : null);
  mark(O.focusEl);
  tickLive();
}

// ---- what each step holds -----------------------------------------------------------------------------------------------------
const ask = (h, k, label, e, extra = {}) => h('button', { class: 'ask-claude', 'data-act': 'ask', 'data-k': k, 'data-brand': e.brand, 'data-id': e.id, ...extra }, h('span', { class: 'ask-mark', 'aria-hidden': 'true' }, '✳'), label);
const fact = (h, label, value, cls = '') => h('div', { class: `hf-fact ${cls}` }, h('span', {}, label), value ? h('b', {}, value) : h('b', { class: 'none' }, 'Missing'));
const notes = (h, list) => (list.length ? h('ul', { class: 'hf-notes' }, list.map((t) => h('li', { class: t.tone || 'plain' }, t.text))) : null);
const loading = (h, text) => (O.taskDown ? h('ul', { class: 'hf-notes' }, h('li', { class: 'warn' }, 'This step’s detail needs the updated studio: quit Email Studio and start it again.')) : h('ul', { class: 'hf-notes loading' }, h('li', {}, text)));

function stepBody(h, e, tk, k) {
  const d = { 'data-brand': e.brand, 'data-id': e.id };
  const state = stepOf(e, k);
  if (k === 'brief') {
    if (!tk) return loading(h, 'Reading the brief…');
    const b = tk.brief, gaps = [...b.flags, ...b.docs, ...(tk.copy.missing || [])];
    return [
      h('div', { class: 'hf-facts' }, fact(h, 'Subject', b.subject), fact(h, 'Preview', b.preview), fact(h, 'Kind', b.kind ? b.kind[0].toUpperCase() + b.kind.slice(1) : null), fact(h, 'Products', b.products ? String(b.products) : 'None linked', b.products ? '' : 'soft'),
        b.template ? fact(h, 'Template named', layoutName(b.template)) : null, fact(h, 'From', [b.source, b.status].filter(Boolean).join(' · ') || 'Added by hand', 'soft')),
      notes(h, gaps.length ? gaps.map((t) => ({ tone: 'warn', text: t[0].toUpperCase() + t.slice(1) })) : [{ tone: 'ok', text: state === 'done' ? 'Copy and links are there: the brief is ready to design.' : e.next.text }]),
      h('div', { class: 'hf-row' },
        e.url ? h('a', { class: 'btn', href: e.url, target: '_blank', rel: 'noopener' }, 'Open the brief', svg(h, 'out')) : null,
        h('button', { 'data-act': 'open', ...d }, 'Open the card'),
        ask(h, gaps.length || state !== 'done' ? 'question' : 'brief', gaps.length || state !== 'done' ? 'Draft the question for the client' : 'Read it with Claude', e))];
  }
  if (k === 'copy') {
    if (!tk) return loading(h, 'Reading the copy…');
    const c = tk.copy, fo = tk.review;
    if (!e.version) return [
      h('div', { class: 'hf-facts two' }, fact(h, 'Subject', c.subject), fact(h, 'Preview', c.preview)),
      notes(h, c.missing.length ? c.missing.map((t) => ({ tone: 'warn', text: t[0].toUpperCase() + t.slice(1) })) : state === 'done' ? [{ tone: 'ok', text: 'Every line the email needs is in the brief. It goes on the design word for word.' }] : [{ tone: 'plain', text: 'The copy is checked once the brief is whole.' }]),
      h('div', { class: 'hf-row' }, ask(h, 'copy', 'Check the copy', e), c.missing.length || state !== 'done' ? ask(h, 'suggest', 'Suggest the missing lines', e) : null)];
    const v = { ADMIT: ['ok', 'On brief'], BOUNCE: ['bad', 'Bounced'] }[c.verdict] || (c.verdict ? ['warn', 'On brief with patches'] : ['plain', 'Not checked yet']);
    return [
      h('div', { class: 'hf-verdict' }, h('span', { class: `tag ${v[0]}` }, v[1]), h('span', {}, c.verdict ? `The Bouncer read v${c.checkedVersion || e.version} against the brief, line by line${c.stale ? ` (v${e.version} is newer)` : ''}.` : 'The Bouncer hasn’t read this version yet.')),
      notes(h, (fo?.tips || []).filter((t) => t.tone !== 'info')),
      h('div', { class: 'hf-row' },
        h('button', { 'data-act': 'copycheck', ...d }, c.verdict ? 'Check it again' : 'Check the copy'),
        ask(h, 'calls', 'Talk it through', e))];
  }
  if (k === 'layout') {
    if (!tk) return loading(h, 'Matching layouts…');
    const L = tk.layout, sel = L.picked?.id || L.chosen?.id;
    if (e.version) return [notes(h, [{ tone: 'ok', text: L.chosen ? `Built from “${layoutName(L.chosen.name)}”, cloned row by row from the approved email.` : 'Built from an approved email of this brand.' }]), h('div', { class: 'hf-row' }, ask(h, 'layout', 'Try another layout', e))];
    if (state === 'todo') return [notes(h, [{ tone: 'plain', text: 'Layouts are matched once the brief is whole.' }]), h('div', { class: 'hf-row' }, ask(h, 'layout', 'Which layouts could work?', e))];
    thumbsFor(L.candidates);
    return [
      L.candidates.length ? h('div', { class: 'hf-layouts', role: 'radiogroup', 'aria-label': 'Start from' }, L.candidates.map((c, n) => h('button', { class: `hf-lay${c.id === sel ? ' on' : ''}`, role: 'radio', 'aria-checked': String(c.id === sel), 'data-act': 'pick', 'data-pick': c.id, ...d, title: c.name, style: { '--j': n } },
        h('span', { class: `hf-lay-img${O.thumbs[c.id] ? ' has' : ''}`, 'data-thumb': c.id, style: O.thumbs[c.id] ? { backgroundImage: `url(${O.thumbs[c.id]})` } : null }, h('i'), h('i'), h('i')),
        h('span', { class: 'hf-lay-t' }, h('b', {}, layoutName(c.name)), h('span', {}, (c.why || []).slice(0, 2).join(' · ') || 'A match')),
        c.id === sel ? h('span', { class: 'hf-lay-on' }, L.picked?.id === c.id ? 'Your pick' : 'Matcher’s pick') : null)))
        : notes(h, [{ tone: 'plain', text: L.error || 'No layouts are indexed for this brand yet: the Maker picks one when it builds.' }]),
      h('div', { class: 'hf-row' },
        ask(h, 'layout', 'Show me other layouts', e),
        L.pool ? h('span', { class: 'hf-hint' }, `${plural(L.pool, 'approved email')} to start from`) : null)];
  }
  if (k === 'design') {
    if (e.live) return h('div', { class: 'hf-talk-w' }, talk(h));
    if (!e.version) return [notes(h, [{ tone: state === 'now' ? 'ok' : 'plain', text: e.stage === 'brief' ? 'Nothing to build yet: the brief comes first.' : 'The Maker clones the layout in Figma, swaps in the brief’s copy and the site’s photos, and the Bouncer checks it. About 15 minutes.' }]),
      h('div', { class: 'hf-row' }, h('button', { 'data-act': 'open', ...d }, 'Open the card'))];
    return [notes(h, [{ tone: 'ok', text: `v${e.version} is in Figma${tk?.checks ? ` · checks: ${String(tk.checks).toLowerCase().replace(/_/g, ' ')}` : ''}.` }]),
      h('div', { class: 'hf-row' },
        e.figmaUrl ? h('a', { class: 'btn', href: e.figmaUrl, target: '_blank', rel: 'noopener' }, 'Open in Figma', svg(h, 'out')) : null,
        e.stage !== 'approved' ? ask(h, 'change', `Ask for a change → v${e.version + 1}`, e) : null,
        h('button', { 'data-act': 'open', ...d }, 'Versions and files'))];
  }
  if (k === 'review') {
    if (!e.version) return notes(h, [{ tone: 'plain', text: 'The review opens when the first version is built.' }]);
    if (!tk) return loading(h, 'Reading the Bouncer’s report…');
    const fo = tk.review;
    if (!fo) return [notes(h, [{ tone: 'plain', text: 'Open the review to see this version.' }]), h('div', { class: 'hf-row' }, h('button', { class: 'ink', 'data-act': 'review', ...d }, 'Open review', caret(h)))];
    const n = fo.counts.leave + fo.counts.fix;
    const main = e.stage === 'approved' ? null
      : n ? h('button', { class: 'ink', 'data-act': 'accept', ...d, title: [fo.counts.leave ? `Leave ${fo.counts.leave} as is` : null, fo.counts.fix ? `mark ${fo.counts.fix} Fix it` : null].filter(Boolean).join(', ') }, `Accept ${plural(n, 'suggestion')}`)
      : fo.openFix ? h('button', { class: 'ink', 'data-act': 'runfix', ...d }, `Run ${plural(fo.openFix, 'fix', 'fixes')} → v${fo.version + 1}`)
      : !fo.approveLock && !fo.counts.yours && !fo.handIn ? h('button', { class: 'ink', 'data-act': 'approve', ...d, 'data-v': fo.version }, `Approve v${fo.version}`) : null;
    // the calls themselves, by name: the ones the Bouncer has a suggestion for first, then the ones only you can make
    const calls = fo.open.slice().sort((a, b) => (a.call ? 0 : 1) - (b.call ? 0 : 1)).slice(0, 3).map((x) => ({ tone: x.sev === 'HIGH' ? 'bad' : 'warn', text: [String(x.title || ''), x.call ? `suggested: ${x.call === 'leave' ? 'leave as is' : x.call === 'fix' ? 'fix it' : x.call}` : null].filter(Boolean).join(' · ') }));
    const rest = fo.open.length - calls.length;
    return [notes(h, calls.length ? [...calls, ...(rest > 0 ? [{ tone: 'plain', text: `and ${rest} more` }] : [])] : fo.tips.length ? fo.tips : [{ tone: 'plain', text: fo.approveLock || 'Nothing open on this version.' }]),
      h('div', { class: 'hf-row' }, main, e.stage !== 'approved' ? ask(h, 'calls', 'Talk it through', e) : null, fo.open.length ? h('span', { class: 'hf-hint' }, `${plural(fo.open.length, 'call')} open${fo.approveLock ? ' · approve is locked' : ''}`) : null)];
  }
  // deliver
  if (e.stage === 'approved') return [notes(h, [{ tone: 'ok', text: 'Approved and moved to ✅ Approved in Figma. Set the links, export, and post it yourself: the studio never posts to a client.' }]),
    h('div', { class: 'hf-row' }, e.figmaUrl ? h('a', { class: 'btn ink', href: e.figmaUrl, target: '_blank', rel: 'noopener' }, 'Open in Figma', svg(h, 'out')) : null, ask(h, 'handoff', 'Draft the hand-off note', e), h('button', { 'data-act': 'go', 'data-k': 'save' }, 'All approved'))];
  const lock = tk?.review?.approveLock;
  return [notes(h, [{ tone: 'plain', text: !e.version ? 'It can be handed off once a version is built, reviewed and approved.' : lock || 'Approve it and it moves to ✅ Approved in Figma, ready to export.' }]),
    e.version && tk?.review && !lock && !tk.review.counts.yours && !tk.review.handIn ? h('div', { class: 'hf-row' }, h('button', { class: 'ink', 'data-act': 'approve', ...d, 'data-v': tk.review.version }, `Approve v${tk.review.version}`)) : null];
}

// the build as it happens: what each agent says, a line where the work changes hands, and how far along it is
function talk(h) {
  const p = pulse(), c = p.cur, r = O.data?.live?.running?.id === c?.id ? O.data.live.running : null;
  if (!c) return notes(h, [{ tone: 'plain', text: 'In the queue: it starts when the job before it ends.' }]);
  const who = liveAgent(), lines = roomLines(c.id, 4);
  const line = (l) => l.handoff ? h('li', { class: 'rm-hand' }, h('span', {}, agentOf(l.from).name), h('i', { 'aria-hidden': 'true' }, '→'), h('span', {}, agentOf(l.to).name))
    : h('li', { class: `rm-line t-${agentOf(l.agent).tone}${l.tool ? ' tool' : ''}` }, h('i', { class: 'rm-av', 'aria-hidden': 'true' }, agentOf(l.agent).mark), h('div', {}, h('b', {}, agentOf(l.agent).name), h('p', {}, l.text)));
  return [
    h('div', { class: 'hf-prog' }, h('div', { class: 'hf-bar', role: 'progressbar', 'aria-label': 'Progress', 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('span', { style: { transform: `scaleX(${(r?.progress || 0.02).toFixed(3)})` } })),
      h('span', { class: 'mono' }, h('span', { 'data-elapsed': c.startedAt || c.createdAt }, dur(Date.now() - Date.parse(c.startedAt || c.createdAt))), r ? ` of ~${dur(r.typicalMs)}` : '')),
    h('ol', { class: 'rm-talk hf-talk' }, lines.length ? lines.map(line) : line({ agent: who, text: nowLine() || 'Starting', tool: true }),
      h('li', { class: 'rm-typing', 'aria-hidden': 'true' }, h('i', { class: 'rm-av' }, agentOf(who).mark), h('span', {}, h('i'), h('i'), h('i')))),
    h('div', { class: 'hf-row' }, h('button', { 'data-act': 'go', 'data-k': 'activity' }, 'Everything that runs'))];
}
function patchTalk() {
  const w = O.focusEl.querySelector('.hf-talk-w');
  if (w) O.X.put(w, talk(O.X.h)); else if (O.focusEl.querySelector('.hf-body[data-step="design"]')) drawFocus();
  tickLive();
}

// ---- tasks: every open email, in the order to work them ---------------------------------------------------------------------------
const stepWords = (e) => {
  const k = e.track.step;
  if (e.live) return e.live.state === 'running' ? 'Design · building' : 'Design · queued';
  if (k === 'brief') return 'Brief · waiting on the client';
  if (k === 'layout') return 'Layout · pick, then build';
  if (k === 'design') return e.stage === 'working' ? `Design · ${String(e.next.text).toLowerCase()}` : 'Design · ready to build';
  if (k === 'review') return bounced(e) ? 'Review · copy bounced' : 'Review · your call';
  return 'Approved';
};
function row(h, e, i, nx) {
  const key = keyOf(e), on = cur() && keyOf(cur()) === key, isNext = nx && keyOf(nx) === key;
  const act = e.live ? null : e.stage === 'approved' ? null
    : h('button', { class: `small ht-act${isNext ? ' ink' : ''}`, 'data-act': e.action.kind, 'data-brand': e.brand, 'data-id': e.id, 'data-url': e.url || '' }, e.action.kind === 'brief' ? 'Brief' : e.action.label);
  return h('li', { class: `ht-row${on ? ' on' : ''}${O.entered && !O.seen.has(key) ? ' is-new' : ''}`, style: { '--j': Math.min(i, 8) }, tabindex: 0, 'data-act': 'select', 'data-brand': e.brand, 'data-id': e.id, 'data-ref': key, 'aria-current': on ? 'true' : null },
    picture(h, e, 'ht-pic'),
    h('div', { class: 'ht-b' },
      h('div', { class: 'ht-top' }, h('b', {}, short(e.title, e.brandName)), isNext ? h('span', { class: 'hf-tag next' }, 'Next') : null),
      h('div', { class: 'ht-meta' }, h('span', {}, e.brandName), sendChip(h, e)),
      h('div', { class: 'ht-steps', title: STEPS.map(([, l], n) => `${l}: ${STATE[e.track.states[n]]}`).join('\n') },
        h('span', { class: 'ht-dots', 'aria-hidden': 'true' }, e.track.states.map((s) => h('i', { class: `s-${s}` }))),
        h('span', { class: 'ht-step' }, stepWords(e)), h('span', { class: 'ht-now', 'data-ref-now': key }))),
    act);
}
function drawTasks() {
  const X = O.X, h = X.h, d = O.data, t = d.totals, q = todo(), nx = nextUp(), done = d.approved || [];
  const scroller = O.tasksEl.querySelector('.ht-scroll'), top = scroller?.scrollTop || 0;
  const sum = [t.review ? `${t.review} to review` : null, t.ready ? `${t.ready} ready` : null, t.brief ? `${t.brief} on a brief` : null, t.building ? `${t.building} in the works` : null].filter(Boolean).join(' · ');
  X.put(O.tasksEl,
    h('header', { class: 'ht-h' },
      h('div', {}, h('h2', {}, 'Tasks', h('span', { class: 'ht-n' }, String(q.length))), h('p', {}, sum || 'Nothing open')),
      h('button', { class: 'icon', 'data-act': 'sync', 'aria-label': 'Check the boards', title: 'Read every board again for new and changed briefs' }, svg(h, 'sync')),
      h('button', { class: 'icon', 'data-act': 'new', 'aria-label': 'New design', title: 'New design (N)' }, svg(h, 'plus'))),
    h('div', { class: 'ht-scroll' },
      q.length ? h('ol', { class: 'ht-list' }, q.map((e, i) => row(h, e, i, nx))) : h('div', { class: 'ht-empty' }, h('b', {}, 'All clear'), h('p', {}, 'New briefs land here as soon as a board or Slack has one.')),
      t.ready > 1 ? h('button', { class: 'ht-all', 'data-act': 'build-ready', title: 'Queue a build for every brief that reads clean' }, `Build all ${t.ready} that are ready`, caret(h)) : null,
      done.length ? h('details', { class: 'ht-done', open: ls('done', false) ? '' : null, ontoggle: (ev) => keep('done', ev.target.open) }, h('summary', {}, 'Approved this week', h('span', { class: 'ht-n' }, String(done.length))), h('ol', { class: 'ht-list' }, done.map((e, i) => row(h, e, i, null)))) : null),
    h('footer', { class: 'ht-foot' },
      h('button', { class: 'linkish', 'data-act': 'go', 'data-k': 'pipeline', title: 'Every design as a list, a board, a calendar or a gallery' }, 'All designs'),
      h('button', { class: 'linkish', 'data-act': 'go', 'data-k': 'brief', title: 'The boards’ tasks and the brief vault' }, 'Briefs'),
      h('button', { class: 'linkish', 'data-act': 'vault', title: 'Every design the studio made, to start another one from' }, 'Vault')));
  const s2 = O.tasksEl.querySelector('.ht-scroll'); if (s2) s2.scrollTop = top;
}

// ---- live -------------------------------------------------------------------------------------------------------------------
// every second: the clock and the bar move on their own, so a build never looks frozen between events
function tickLive() {
  const r = O.data?.live?.running;
  if (!r || !O.root?.isConnected) return;
  const elapsed = Date.now() - Date.parse(r.startedAt);
  for (const t of O.root.querySelectorAll('[data-elapsed]')) t.textContent = dur(elapsed);
  const bar = O.root.querySelector('.hf-bar > span');
  if (bar) { const p = Math.min(0.95, elapsed / r.typicalMs); bar.style.transform = `scaleX(${p.toFixed(3)})`; bar.parentNode.setAttribute('aria-valuenow', Math.round(p * 100)); }
}

// ---- actions (one delegated listener: everything redraws, the listener stays) ------------------------------------------------------
function select(key, { about = true } = {}) {
  const e = everything().find((x) => keyOf(x) === key);
  if (!e) return;
  O.sel = key; O.step = null; O.detail = false; O.armed = null;
  drawFocus();
  for (const r of O.tasksEl.querySelectorAll('.ht-row')) { const on = r.dataset.ref === key; r.classList.toggle('on', on); if (on) r.setAttribute('aria-current', 'true'); else r.removeAttribute('aria-current'); }
  if (about) chatAbout(chip(e));
}
// the next (or previous) task, like turning a card
function turn(d) {
  const q = todo(), c = cur();
  if (q.length < 2 || !c) return;
  const i = q.findIndex((x) => keyOf(x) === keyOf(c));
  const n = q[(i + d + q.length) % q.length];
  if (!n) return;
  O.dir = d;
  select(keyOf(n));
  O.tasksEl.querySelector('.ht-row.on')?.scrollIntoView({ block: 'nearest', behavior: reduce() ? 'auto' : 'smooth' });
}
// a task you just moved forward leaves the focus: whatever is next up takes its place
function advance(key) { if (!O.sel || O.sel === key) { O.sel = null; O.step = null; O.detail = false; O.dir = 1; } }
// the reviewer, over the page: this design first, then every other one that waits on you
function review(brand, id) {
  // a design with no version here (made outside the studio) has nothing to show yet: the full desk has its frame
  if (!everything().find((x) => x.brand === brand && x.id === id)?.version) return O.nav?.review(`studio:${brand}/${id}`);
  const queue = todo().filter((x) => x.stage === 'review' && !x.live && x.version > 0).map((x) => ({ brand: x.brand, id: x.id }));
  openReviewer(O.X, { brand, id, queue });
}
async function queueBuild(e) {
  await O.X.api('/api/jobs', { method: 'POST', body: { type: 'build', brand: e.brand, target: e.id, title: `Build · ${e.title}` } });
}
async function onClick(ev) {
  const t = ev.target.closest('[data-act]');
  if (!t || !O.root.contains(t)) return;
  if (t.tagName === 'LI' && ev.target.closest('a,button')) return;
  const X = O.X, { act, brand, id, url } = t.dataset;
  const e = brand ? everything().find((x) => x.brand === brand && x.id === id) : null;
  const key = brand ? `${brand}/${id}` : null;
  if (act === 'select') return select(key);
  if (act === 'step') { O.step = t.dataset.k; O.detail = true; return drawFocus(); }
  if (act === 'sources') return O.X.openSources?.(t.dataset.brand, t.dataset.id);
  if (act === 'peek') { O.peek = !O.peek; return drawFocus(); }
  if (act === 'fold') { O.detail = !O.detail; if (!O.detail) O.step = null; return drawFocus(); }
  if (act === 'layouts') { O.step = 'layout'; O.detail = true; return drawFocus(); }
  if (act === 'watch') { O.step = 'design'; O.detail = true; return drawFocus(); }
  if (act === 'figma' && e?.figmaUrl) return window.open(e.figmaUrl, '_blank', 'noopener');
  if (act === 'nav') return turn(Number(t.dataset.d));
  if (act === 'new') return openNewDesign(X);
  if (act === 'vault') return openVault(X);
  if (act === 'go') return O.nav?.tab(t.dataset.k);
  if (act === 'ask' && e) {
    const n = `“${short(e.title, e.brandName)}”`;
    if (t.dataset.k === 'change') return chatSay(`Change in ${n} v${e.version}: `, { item: chip(e), send: false });
    return chatSay(ASK[t.dataset.k](n, e), { item: chip(e) });
  }
  if (act === 'sync') return busy(t, async () => {
    const list = X.brands();
    await Promise.all(list.map((b) => X.api(`/api/brands/${b.slug}/sync`, { method: 'POST' }).catch(() => null)));
    X.toast(`${plural(list.length, 'board')} read again.`);
  });
  if (act === 'pick' && e) return busy(t, async () => {
    const c = O.tasks[key]?.data?.layout.candidates.find((x) => x.id === t.dataset.pick);
    if (!c) return;
    await X.api(`/api/emails/${brand}/${id}/pick`, { method: 'POST', body: { id: c.id, name: c.name, fileKey: c.fileKey, why: (c.why || []).join('; ') } });
    X.toast(`“${layoutName(c.name)}” is the layout it starts from.`);
  }, key);
  if (act === 'build' && e) return busy(t, async () => { await queueBuild(e); X.toast(`Queued: ${short(e.title, e.brandName)} builds in ${eta(O.data?.turn?.build) || 'a few minutes'}. On to the next one.`); advance(key); }, key);
  if (act === 'build-ready') return busy(t, async () => {
    const ready = todo().filter((x) => x.stage === 'ready' && !x.live);
    for (const x of ready) await queueBuild(x).catch(() => {});
    X.toast(`${plural(ready.length, 'build')} queued.`);
  });
  if (act === 'copycheck') return busy(t, async () => { await X.api(`/api/emails/${brand}/${id}/copy-check`, { method: 'POST', body: {} }); X.toast('The Bouncer is reading it again.'); }, key);
  if (act === 'accept') return busy(t, async () => {
    const calls = (O.tasks[key]?.data?.review?.open || []).filter((x) => x.call);
    for (const x of calls) await X.api(`/api/emails/${brand}/${id}/decisions`, { method: 'POST', body: { call: x.call, note: 'Accepted the Bouncer’s suggestion (Home)', finding: { title: x.title, design: x.design, brief: x.brief, units: x.units, sev: x.sev } } });
    const fixes = calls.filter((x) => x.call === 'fix').length;
    X.toast(fixes ? `${plural(calls.length, 'call')} made: ${plural(fixes, 'fix', 'fixes')} ready to run.` : `${plural(calls.length, 'line')} left as is.`);
  }, key);
  if (act === 'runfix') return busy(t, async () => { await X.api(`/api/emails/${brand}/${id}/send-changes`, { method: 'POST', body: {} }); X.toast('Making the next version. The Bouncer checks it again after.'); advance(key); }, key);
  if (act === 'approve') return busy(t, async () => { await X.api(`/api/emails/${brand}/${id}/review`, { method: 'POST', body: { decision: 'approve' } }); X.toast(`v${t.dataset.v} approved: moving it to ✅ Approved in Figma.`); advance(key); }, key);
  if (act === 'review') return review(brand, id);
  if (act === 'brief' && url) return window.open(url, '_blank', 'noopener');
  if (act === 'brief' || act === 'open') return openCard(brand, id);
}
async function openCard(brand, id) {
  const X = O.X;
  if (!O.canvas) O.canvas = await X.api('/api/canvas').catch(() => null);
  let c = O.canvas?.brands?.find((b) => b.slug === brand)?.cards.find((y) => y.id === id);
  if (!c) { O.canvas = await X.api('/api/canvas').catch(() => O.canvas); c = O.canvas?.brands?.find((b) => b.slug === brand)?.cards.find((y) => y.id === id); }
  if (c) openEmail(X, c, O.canvas);
  else X.toast('This email isn’t on the board yet: check the boards, then open it.', true);
}
// run one action: the button waits, an error comes back as a toast, then everything reloads
async function busy(btn, fn, taskKey) {
  btn.disabled = true; btn.classList.add('busy');
  try { await fn(); if (taskKey) delete O.tasks[taskKey]; }
  catch (err) { O.X.toast(err.message, true); }
  finally { btn.disabled = false; btn.classList.remove('busy'); }
  O.sig = '';
  await load();
}
// the keys of the task in focus: ⏎ runs its main move (twice for the ones that spend Claude's time or move a design in
// Figma), a letter runs the move that shows it, ← → turn to another task, Esc folds the detail or goes back to what is
// next. Never while typing, except ← → in an empty message box.
window.addEventListener('keydown', (e) => {
  if (!O.root?.isConnected || !O.data || e.metaKey || e.ctrlKey || e.altKey || reviewerOpen()) return;
  if (document.querySelector('.cv-modal, .fc-wrap:not(.embed), .vx-wrap, .cn-pop, #claude.open')) return;
  const box = e.target.closest?.('input, textarea, select, [contenteditable]');
  const arrows = e.key === 'ArrowRight' || e.key === 'ArrowLeft';
  if (box && !(arrows && box.matches('.cl-panel textarea') && !box.value)) return;
  if (arrows) { e.preventDefault(); return turn(e.key === 'ArrowRight' ? 1 : -1); }
  if (e.key === 'Escape') {
    if (O.detail) { e.preventDefault(); O.detail = false; O.step = null; return drawFocus(); }
    if (O.sel && nextUp() && O.sel !== keyOf(nextUp())) { e.preventDefault(); O.dir = -1; return select(keyOf(nextUp())); }
    return;
  }
  const want = e.key === 'Enter' ? '⏎' : e.key.length === 1 ? e.key.toUpperCase() : null;
  const btn = want && [...O.focusEl.querySelectorAll('.hf-move[data-key]')].find((b) => b.dataset.key === want);
  if (!btn || btn.disabled) return;
  e.preventDefault();
  const c = cur(), id = `${keyOf(c)}|${btn.dataset.act}`;
  if (btn.dataset.arm && O.armed !== id) { O.armed = id; clearTimeout(O.armT); O.armT = setTimeout(() => { O.armed = null; drawFocus(); }, 2600); return drawFocus(); }
  O.armed = null; clearTimeout(O.armT);
  btn.click();
});
// N opens New design (not while typing, not with a modifier: ⌘N stays the browser's)
window.addEventListener('keydown', (e) => {
  if (e.key !== 'n' || e.metaKey || e.ctrlKey || e.altKey || !O.root?.isConnected) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable], .cv-modal')) return;
  e.preventDefault();
  openNewDesign(O.X);
});

// ======================================================================================================================
// New design: a brand intake for one email. Six short answers, and the studio writes the brief and builds it.
// ======================================================================================================================
const KINDS = [['sale', 'Sale'], ['launch', 'Launch'], ['content', 'Story'], ['seasonal', 'Seasonal'], ['trust', 'Trust'], ['message', 'Letter'], ['flow', 'Flow']];
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plusDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const nextDow = (dow) => { const d = new Date(); d.setDate(d.getDate() + ((dow + 7 - d.getDay()) % 7 || 7)); return d; };

export function openNewDesign(X, preset = {}) {
  const h = X.h;
  const brands = X.brands();
  if (!brands.length) { X.toast('Add a brand first: Brands → Extract a brand.', true); return X.go('brands'); }
  const f = {
    brand: preset.brand || (brands.some((b) => b.slug === ls('brand', null)) ? ls('brand', null) : X.currentBrand?.() || brands[0].slug),
    kind: preset.kind || ls('kind', 'sale'), name: '', send: '', goal: '', offer: '', products: '', draftCopy: ls('draft', true), subject: '', preview: '', copy: '', audience: '', look: '',
  };
  const field = (label, input, hint) => h('label', { class: 'nd-f' }, h('span', { class: 'nd-l' }, label), input, hint ? h('small', {}, hint) : null);
  const bind = (k, el) => { el.value = f[k]; el.addEventListener('input', () => { f[k] = el.value; refreshCta(); }); return el; };
  const seg = (k, opts, onPick) => {
    const wrap = h('div', { class: 'nd-seg', role: 'radiogroup' });
    const paint = () => X.put(wrap, opts.map(([v, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(f[k] === v), class: f[k] === v ? 'on' : '', onclick: () => { f[k] = v; paint(); onPick?.(v); } }, l)));
    paint();
    return wrap;
  };

  const name = bind('name', h('input', { class: 'nd-name', placeholder: 'e.g. Holiday gift guide, 20% off sitewide, New wool coat', autocomplete: 'off' }));
  const send = bind('send', h('input', { type: 'date' }));
  const quick = h('div', { class: 'nd-quick' }, [['Today', plusDays(0)], ['Tomorrow', plusDays(1)], ['Friday', nextDow(5)], ['Next Mon', nextDow(1)]].map(([l, d]) => h('button', { type: 'button', class: 'chipbtn', onclick: () => { f.send = send.value = iso(d); refreshCta(); } }, l)));
  const goal = bind('goal', h('input', { placeholder: 'What should it do? e.g. push the bundle before Friday' }));
  const offer = bind('offer', h('input', { placeholder: 'e.g. 20% off everything · code GIFT20 · ends Sunday' }));
  const products = bind('products', h('textarea', { rows: 3, placeholder: 'Paste product links, one per line (photos and prices are read from the site)' }));
  const subject = bind('subject', h('input', { placeholder: 'Subject line' }));
  const preview = bind('preview', h('input', { placeholder: 'Preview text' }));
  const copy = bind('copy', h('textarea', { rows: 6, placeholder: 'Headline, body, CTAs… any format. Every word is used exactly as written.' }));
  const audience = bind('audience', h('input', { placeholder: 'e.g. All subscribers · VIPs · didn’t buy in 30 days' }));
  const look = bind('look', h('input', { placeholder: 'e.g. warm, lots of white, lifestyle hero' }));
  const copyBox = h('div', { class: 'nd-copy' });
  const paintCopy = () => X.put(copyBox, f.draftCopy
    ? h('p', { class: 'nd-note' }, h('span', { 'aria-hidden': 'true' }, '✳'), ' Claude writes the subject, preview and every line in the brand’s own voice, from the goal and the offer. It never invents prices, codes or dates, and the design is marked “copy drafted: needs client OK”.')
    : h('div', { class: 'nd-grid' }, field('Subject', subject), field('Preview', preview), h('div', { class: 'nd-span' }, field('The copy', copy))));
  paintCopy();

  const cta = h('button', { class: 'primary nd-go', type: 'submit' }, h('span', { class: 'nd-go-t' }, 'Design it'), h('kbd', {}, '⌘↵'));
  const later = h('button', { class: 'ghost', type: 'button' }, 'Just add the brief');
  const refreshCta = () => { const ok = f.name.trim().length > 1 && (f.draftCopy ? f.goal.trim() || f.offer.trim() || f.products.trim() : f.copy.trim() || f.subject.trim()); cta.disabled = !ok; };

  const form = h('form', { class: 'nd', novalidate: true },
    h('div', { class: 'nd-step' }, h('span', { class: 'nd-i' }, '1'), h('div', { class: 'nd-body' },
      brands.length > 1 ? field('Brand', brands.length <= 6 ? seg('brand', brands.map((b) => [b.slug, b.name]), (v) => keep('brand', v)) : (() => { const s = h('select', { onchange: (e) => { f.brand = e.target.value; keep('brand', f.brand); } }, brands.map((b) => h('option', { value: b.slug, selected: b.slug === f.brand }, b.name))); return s; })()) : null,
      field('What’s the email?', name))),
    h('div', { class: 'nd-step' }, h('span', { class: 'nd-i' }, '2'), h('div', { class: 'nd-body' },
      field('Kind', seg('kind', KINDS, (v) => keep('kind', v)), 'Sets the layout the studio starts from.'),
      field('Send date', h('div', { class: 'nd-date' }, send, quick)))),
    h('div', { class: 'nd-step' }, h('span', { class: 'nd-i' }, '3'), h('div', { class: 'nd-body' },
      h('div', { class: 'nd-grid' }, field('Goal', goal), field('Offer', offer)),
      field('Products', products))),
    h('div', { class: 'nd-step' }, h('span', { class: 'nd-i' }, '4'), h('div', { class: 'nd-body' },
      field('Copy', seg('draftCopy', [[true, 'Write it for me'], [false, 'I have the copy']], (v) => { keep('draft', v); paintCopy(); refreshCta(); })),
      copyBox,
      h('details', { class: 'nd-more' }, h('summary', {}, 'More (audience, look)'), h('div', { class: 'nd-grid' }, field('Audience', audience), field('Look and feel', look))))),
    h('div', { class: 'nd-foot' }, cta, later, h('span', { class: 'muted small' }, 'Builds in Figma from your best matching layout, then the copy check runs.')));

  const submit = async (build) => {
    if (cta.disabled && build) return;
    cta.disabled = true; later.disabled = true;
    cta.classList.add('busy');
    try {
      const r = await X.api('/api/quick-design', { method: 'POST', body: { ...f, build } });
      keep('brand', f.brand);
      X.put(panel.el.querySelector('.cv-scroll'), done(h, r, build));
    } catch (e) {
      X.toast(e.message, true);
      cta.classList.remove('busy'); later.disabled = false; refreshCta();
    }
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(true); });
  form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(true); } });
  later.addEventListener('click', () => submit(false));

  const done = (hh, r, build) => hh('div', { class: 'nd-done' },
    hh('div', { class: 'nd-check', 'aria-hidden': 'true', html: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.2 4.2L19 7" /></svg>' }),
    hh('h3', {}, build ? `Designing “${f.name}”` : `“${f.name}” is on the board`),
    hh('p', { class: 'muted' }, build ? 'Claude is reading the brief, matching a layout from your designs and building it in Figma. Follow the build on its task; it lands in Review when it’s checked.' : 'Build it from its task whenever you’re ready.'),
    hh('div', { class: 'row' },
      hh('button', { class: 'primary nd-go', onclick: () => { panel.close(); O.nav?.tab('overview'); } }, build ? 'Watch it' : 'Back to the tasks'),
      hh('button', { class: 'ghost', onclick: () => { panel.close(); openNewDesign(X, { brand: f.brand, kind: f.kind }); } }, 'Another one')));

  const panel = X.sidePanel('New design', 'What are we making?', [form]);
  panel.el.classList.add('nd-modal');
  refreshCta();
  setTimeout(() => name.focus(), 80);
  return panel;
}
