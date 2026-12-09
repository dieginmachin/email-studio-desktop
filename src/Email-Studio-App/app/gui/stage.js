// Design: one page for everything about the designs.
//   Review   · the stage. Every new design waiting for a review, from the studio and from the Review Desk, in one queue.
//              All of them as cards (grid), or one of them full size with its whole review (focus).
//   0 Brief  · the boards' tasks, what each brief still needs, the brief vault (brief.js); All tasks = the old Tasks page
//   1 Design · every email as a list, board, calendar or gallery, each with the one thing to do next (tasks.js)
//   2 Review · the stage above   3 Save · approved designs and the library they go back into (save.js)
//   Activity · Batches (what runs) above the Feed (what the studio caught and did); a live strip on every tab
// The stage keeps its DOM between app refreshes (live updates come every few seconds): the open review, the desk's
// frame, your scroll and anything you are typing survive them.
import { unmountEmail } from './flow.js';
import { viewBatches } from './batches.js';
import { viewHome } from './home.js';
import { viewBrief } from './brief.js';
import { viewTasks } from './tasks.js';
import { viewSave } from './save.js';
import { viewOverview, leaveOverview, openNewDesign } from './overview.js';

// the four stages of an email, in order, then what ran
const TABS = [['overview', 'Overview', ''], ['brief', 'Brief', '0'], ['pipeline', 'Design', '1'], ['review', 'Review', '2'], ['save', 'Save', '3'], ['activity', 'Activity', '']];
const OLD_TABS = { tasks: 'brief', batches: 'activity', feed: 'activity', home: 'activity' };
const FILTERS = [['needs', 'Needs you'], ['working', 'In the works'], ['approved', 'Approved'], ['discarded', 'Discarded'], ['all', 'All']];
const SIZES = { s: 168, m: 232, l: 320 };
// in the list, the size is the width of the design's picture: the design always leads the row
const LIST_SIZES = { s: 104, m: 148, l: 220 };
const REASONS = ['Off brief', 'Wrong layout', 'Duplicate', 'Client dropped it', 'Start over'];

const ls = (k, d) => { try { const v = localStorage.getItem(`es.design.${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem(`es.design.${k}`, JSON.stringify(v)); } catch {} };

let X = null;
const D = {
  root: null, data: null, loading: null,
  tab: OLD_TABS[ls('tab', 'overview')] || ls('tab', 'overview'), filter: ls('filter', 'needs'), q: '', size: ls('size', 'm'),
  layout: ls('layout', 'list'), railMin: ls('railMin', false), focus: ls('focus', false), collapsed: new Set(ls('collapsed', [])),
  mode: 'grid', peek: null, desk: new Map(), cur: ls('cur', null), frames: new Map(), ask: null, discard: null, speed: false, done: 0,
};

export const designCount = () => D.data?.counts?.needs || 0;
// where the Design page is, for the menu: the home page (and the pages opened from it) or the review
export const designAt = () => (D.tab === 'review' ? 'review' : 'home');
// Esc on a page opened from the home page goes back to it (the review handles its own Esc: card, peek, then back)
export const designBack = () => { if (D.tab === 'overview' || D.tab === 'review') return false; switchTab('overview'); return true; };
// the old pages (Home, Studio, Batches, Tasks, Review, Review Desk) all land here, on their tab
export function designTab(t, { open = null } = {}) {
  t = OLD_TABS[t] || t;
  if (TABS.some(([k]) => k === t)) { D.tab = t; keep('tab', t); }
  if (open) { D.cur = open; D.mode = 'focus'; }
}
// leaving the Design page: the embedded card must not keep listening for keys
export function leaveDesign() { leaveOverview(); unmountEmail(); document.body.classList.remove('dz-focus', 'dz-open'); }

export async function viewDesign(main, helpers) {
  X = helpers;
  main.classList.add('main-design');
  if (!D.root) build();
  if (D.root.parentNode !== main) main.replaceChildren(D.root);
  drawTabs();
  if (D.tab !== 'review') return drawSub();
  D.sub?.remove(); D.sub = null;
  D.review.hidden = false;
  document.body.classList.toggle('dz-focus', D.focus && D.mode === 'focus');
  await reload();
}

// ---- data -------------------------------------------------------------------------------------------------------------------
async function reload() {
  if (D.loading) return D.loading;
  D.loading = (async () => {
    try { D.data = await X.api('/api/stage'); } catch (e) { X.toast(e.message, true); D.data = D.data || { items: [], counts: {} }; }
    finally { D.loading = null; }
    draw();
  })();
  return D.loading;
}
const items = () => D.data?.items || [];
const byKey = (k) => items().find((x) => x.key === k) || null;
const visible = () => {
  const q = D.q.trim().toLowerCase();
  return items().filter((x) => (D.filter === 'all' ? x.state !== 'discarded' : x.state === D.filter))
    .filter((x) => !q || `${x.title} ${x.group} ${x.brand}`.toLowerCase().includes(q));
};
const groups = (list) => {
  const m = new Map();
  for (const x of list) { if (!m.has(x.groupKey)) m.set(x.groupKey, { key: x.groupKey, name: x.group, source: x.source, items: [] }); m.get(x.groupKey).items.push(x); }
  return [...m.values()];
};

// ---- skeleton ---------------------------------------------------------------------------------------------------------------
function build() {
  const h = X.h;
  D.tabsEl = h('nav', { class: 'dz-tabs', 'aria-label': 'Design' });
  D.tools = h('div', { class: 'dz-tools' });
  D.rail = h('aside', { class: 'dz-rail', 'aria-label': 'Designs to review' });
  D.grid = h('div', { class: 'dz-grid' });
  D.bar = h('div', { class: 'dz-bar' });
  D.drop = h('div', { class: 'dz-drop', hidden: true });
  D.studioHost = h('div', { class: 'dz-host-studio' });
  D.host = h('div', { class: 'dz-host' }, D.studioHost);
  D.keys = h('div', { class: 'dz-keys', hidden: true });
  D.focusEl = h('div', { class: 'dz-focus-view', hidden: true }, D.bar, D.drop, D.host, D.keys);
  D.peekEl = h('aside', { class: 'dz-peek', hidden: true, 'aria-label': 'Preview' });
  D.stage = h('section', { class: 'dz-stage' }, D.grid, D.peekEl, D.focusEl);
  D.review = h('div', { class: 'dz-review' }, D.rail, D.stage);
  D.live = h('div', { class: 'dz-live', hidden: true, 'aria-live': 'polite' });
  D.root = h('div', { class: 'dz' }, h('header', { class: 'dz-top' }, D.tabsEl, D.tools), D.live, D.review);
  window.addEventListener('message', onFrameMessage);
  window.addEventListener('keydown', onKey);
}

function drawTabs() {
  const h = X.h;
  // no tab bar: the menu on the left is the only navigation. The home page has no header at all; the review has its
  // tools; a page opened from the home page (all designs, briefs, approved, activity) gets its name and the way back.
  const name = (TABS.find(([k]) => k === D.tab) || [])[1];
  D.root.dataset.tab = D.tab;
  X.put(D.tabsEl, D.tab === 'overview' ? null : D.tab === 'review' ? h('h1', { class: 'dz-title' }, 'Review')
    : h('button', { class: 'dz-back', 'aria-label': `Back to the studio from ${name}`, onclick: () => switchTab('overview') }, h('span', { 'aria-hidden': 'true' }, '←'), 'Studio', h('kbd', { class: 'k' }, 'Esc')));
  drawLive();
}
function switchTab(k) {
  if (D.tab === k) return;
  if (k !== 'review') unmountEmail();
  if (D.tab === 'overview') leaveOverview();
  D.tab = k; keep('tab', k);
  X.refresh();
}
// Pipeline, Tasks, Batches, Feed: the pages as they were, inside the Design page
function drawSub() {
  const h = X.h;
  unmountEmail();
  document.body.classList.remove('dz-focus', 'dz-open');
  D.review.hidden = true;
  X.put(D.tools);
  // Overview keeps its page between live refreshes: it reloads its data and redraws only what changed
  if (D.tab === 'overview') {
    if (!D.sub || D.sub.dataset.tab !== 'overview') { D.sub?.remove(); D.sub = h('div', { class: 'main dz-sub', 'data-tab': 'overview' }); D.root.append(D.sub); }
    return viewOverview(D.sub, X, OV_NAV);
  }
  leaveOverview();
  const top = D.sub?.scrollTop || 0;
  if (!D.sub || D.sub.dataset.tab !== D.tab) { D.sub?.remove(); D.sub = h('div', { class: 'main dz-sub', 'data-tab': D.tab }); D.root.append(D.sub); }
  else D.sub.replaceChildren();
  ({ brief: (m) => viewBrief(m, X), pipeline: (m) => viewTasks(m, X, { title: 'All designs' }), save: (m) => viewSave(m, X), activity: (m) => viewActivity(m) })[D.tab](D.sub);
  requestAnimationFrame(() => { if (D.sub) D.sub.scrollTop = top; });
}

// what Overview can open on this page
const OV_NAV = {
  tab: (k) => { if (D.tab === k) return X.refresh(); switchTab(k); },
  review: (key) => { designTab('review', { open: key }); D.tab = 'review'; keep('tab', 'review'); X.refresh(); },
};
export { openNewDesign };

// Activity: the batches (what runs, in order) above the feed (what the studio caught and did), one page
function viewActivity(m) {
  const h = X.h;
  const top = h('div', { class: 'act-batches' }), feed = h('div', { class: 'act-feed' });
  m.append(top, h('hr', { class: 'act-h' }), feed);
  viewBatches(top, X);
  viewHome(feed, X);
}

// the live strip on every stage: what Claude is doing right now and what waits behind it
function drawLive() {
  const st = X.live?.() || {};
  const h = X.h, cur = st.current, q = st.queue || [];
  if ((!cur && !q.length) || D.tab === 'overview') { D.live.hidden = true; return; }
  D.live.hidden = false;
  X.put(D.live,
    h('span', { class: 'bt-live' }),
    h('span', { class: 'dz-live-t' }, cur ? h('b', {}, cur.title || cur.kind || 'Working') : h('b', {}, 'Waiting to run'),
      cur?.step ? h('span', { class: 'muted' }, ` · ${cur.step}`) : null,
      cur?.startedAt ? h('span', { class: 'muted' }, ` · started ${X.ago(cur.startedAt)}`) : null),
    q.length ? h('span', { class: 'muted small' }, `then ${q.slice(0, 2).map((j) => j.title || j.kind).join(', ')}${q.length > 2 ? ` and ${q.length - 2} more` : ''}`) : null,
    D.tab !== 'activity' ? h('button', { class: 'small ghost', onclick: () => switchTab('activity') }, 'Activity →') : null);
}

// ---- review: rail + stage ---------------------------------------------------------------------------------------------------
function draw() {
  if (!D.root || D.tab !== 'review') return;
  drawTabs();
  drawTools();
  drawRail();
  if (D.mode === 'focus' && D.cur && byKey(D.cur)) { drawBar(); showFocus(); }
  else { D.mode = 'grid'; showGrid(); }
  D.review.classList.toggle('rail-min', D.railMin);
  D.review.classList.toggle('is-focus', D.mode === 'focus');
  document.body.classList.toggle('dz-focus', D.focus && D.mode === 'focus');
  document.body.classList.toggle('dz-open', D.mode === 'focus');
  drawKeys();
}
const needsLeft = () => items().filter((x) => x.state === 'needs').length;
// Speedrun: full screen, only what needs you, one key per call; after an approve, a fix run or a discard the next design opens
function speedrun(on) {
  D.speed = on;
  if (on) {
    D.done = 0;
    D.focus = true; keep('focus', true);
    D.filter = 'needs'; keep('filter', 'needs');
    const first = (byKey(D.cur)?.state === 'needs' ? byKey(D.cur) : null) || visible()[0];
    if (!first) { D.speed = false; X.toast('Nothing waits on you.'); return draw(); }
    return open(first.key);
  }
  D.focus = false; keep('focus', false);
  draw();
}
function drawKeys() {
  const h = X.h;
  D.keys.hidden = !(D.speed && D.mode === 'focus');
  if (D.keys.hidden) return;
  const k = (key, label) => h('span', { class: 'dz-key' }, h('kbd', {}, key), label);
  X.put(D.keys,
    h('span', { class: 'dz-keys-lab' }, '⚡'),
    k('F', 'fix'), k('L', 'leave as is'), k('Q', 'ask client'), k('Space', 'skip'), h('span', { class: 'dz-keys-sep' }),
    k('A', 'approve'), k('R', 'run fixes'), k('E', 'ask Claude'), k('X', 'discard'), h('span', { class: 'dz-keys-sep' }),
    k('← →', 'design'), k('↑ ↓', 'finding'), k(', .', 'version'), k('H', 'hyperfocus'), k('Esc', 'stop'),
    h('span', { class: 'dz-keys-n' }, D.done ? `${D.done} done · ${needsLeft()} left` : `${needsLeft()} left`));
}
// after a call that settles this design, go on to the next one that needs you
function settled() {
  D.done += 1;
  if (!D.speed) return reload();
  const list = visible().filter((x) => x.key !== D.cur);
  const i = visible().findIndex((x) => x.key === D.cur);
  const next = list[Math.min(Math.max(i, 0), list.length - 1)];
  setTimeout(async () => { await reload(); if (next) open(next.key); else { X.toast(`Speedrun done: ${D.done} design${D.done === 1 ? '' : 's'}. Nothing else waits on you.`); speedrun(false); back(); } }, 500);
}

function drawTools() {
  const h = X.h;
  const c = D.data?.counts || {};
  const search = D.searchEl || (D.searchEl = h('input', { type: 'search', class: 'dz-search', placeholder: 'Find a design', 'aria-label': 'Find a design', oninput: (e) => { D.q = e.target.value; drawRail(); if (D.mode === 'grid') showGrid(); } }));
  X.put(D.tools,
    c.needs ? h('button', { class: `small dz-speed-btn${D.speed ? ' on' : ''}`, title: 'Review every design that needs you, one key per call', onclick: () => speedrun(!D.speed) }, D.speed ? '⚡ Stop speedrun' : `⚡ Speedrun ${c.needs}`) : null,
    search,
    h('div', { class: 'seg dz-filter', role: 'tablist', 'aria-label': 'Show' }, FILTERS.map(([k, l]) => h('button', { type: 'button', class: D.filter === k ? 'on' : '', onclick: () => { D.filter = k; keep('filter', k); draw(); } }, l, k !== 'all' && c[k] ? h('span', { class: 'dz-c' }, c[k]) : null))),
    D.mode === 'grid' ? h('div', { class: 'seg dz-layout', role: 'tablist', 'aria-label': 'View' }, [['list', 'List'], ['grid', 'Grid']].map(([k, l]) => h('button', { type: 'button', class: D.layout === k ? 'on' : '', 'aria-pressed': String(D.layout === k), onclick: () => { D.layout = k; keep('layout', k); showGrid(); drawTools(); } }, l))) : null,
    D.mode === 'grid' ? h('div', { class: 'seg dz-size', title: D.layout === 'list' ? 'Picture size' : 'Card size' }, Object.keys(SIZES).map((k) => h('button', { type: 'button', class: D.size === k ? 'on' : '', 'aria-label': `Cards ${k.toUpperCase()}`, onclick: () => { D.size = k; keep('size', k); showGrid(); drawTools(); } }, k.toUpperCase()))) : null,
  );
}

function pills(x) {
  const h = X.h;
  return [
    x.job ? h('span', { class: `dz-pill live` }, x.job.state === 'running' ? 'Claude working' : 'Queued') : null,
    x.state === 'approved' ? h('span', { class: 'dz-pill ok' }, 'Approved') : null,
    x.state === 'discarded' ? h('span', { class: 'dz-pill' }, `Discarded v${x.discarded?.v || x.v}`) : null,
    x.returned ? h('span', { class: 'dz-pill warn', title: x.returned.reason || '' }, `New since discard`) : null,
    x.state === 'needs' && x.copyVerdict ? h('span', { class: `dz-pill ${x.copyVerdict === 'BOUNCE' ? 'bad' : x.copyVerdict === 'ADMIT' ? 'ok' : 'warn'}` }, x.copyVerdict === 'ADMIT WITH PATCHES' ? 'Copy · patches' : `Copy · ${x.copyVerdict.toLowerCase()}`) : null,
    x.state === 'needs' && x.open ? h('span', { class: 'dz-pill warn' }, `${x.open} call${x.open === 1 ? '' : 's'}`) : null,
  ];
}
function thumb(x, cls) {
  const img = X.h('img', { class: cls, src: x.thumb || '', alt: '', loading: 'lazy', draggable: 'false', onerror: (e) => { if (x.thumbFallback && !e.target.dataset.fb) { e.target.dataset.fb = '1'; e.target.src = x.thumbFallback; } else e.target.classList.add('none'); } });
  return img;
}
const toggleGroup = (k) => { D.collapsed.has(k) ? D.collapsed.delete(k) : D.collapsed.add(k); keep('collapsed', [...D.collapsed]); draw(); };

function drawRail() {
  const h = X.h;
  const list = visible();
  const gs = groups(list);
  X.put(D.rail,
    h('div', { class: 'dz-rail-head' },
      D.railMin ? null : h('b', {}, `${list.length} design${list.length === 1 ? '' : 's'}`),
      h('button', { class: 'small ghost dz-ico', title: D.railMin ? 'Show the list' : 'Minimize the list', 'aria-label': D.railMin ? 'Show the list' : 'Minimize the list', onclick: () => { D.railMin = !D.railMin; keep('railMin', D.railMin); draw(); } }, D.railMin ? '»' : '«')),
    h('div', { class: 'dz-rail-list' },
      !list.length ? h('p', { class: 'muted small dz-empty-rail' }, D.railMin ? '' : emptyLine()) : null,
      gs.map((g) => h('div', { class: `dz-g${D.collapsed.has(g.key) ? ' shut' : ''}` },
        D.railMin ? null : h('button', { class: 'dz-g-head', 'aria-label': `${g.name}, ${g.items.length}`, 'aria-expanded': String(!D.collapsed.has(g.key)), onclick: () => toggleGroup(g.key) }, h('span', { class: 'chev' }, '▾'), h('span', { class: 'dz-g-name' }, g.name), h('span', { class: 'muted small' }, g.source === 'desk' ? 'Batch' : ''), h('span', { class: 'dz-c' }, g.items.length)),
        D.collapsed.has(g.key) && !D.railMin ? null : g.items.map((x) => h('button', { class: `dz-ri${(D.cur === x.key && D.mode === 'focus') || (D.mode === 'grid' && D.peek === x.key) ? ' on' : ''}${x.state === 'discarded' ? ' gone' : ''}`, title: `${x.title} · ${x.group}`, onclick: () => (D.mode === 'grid' ? peek(x.key) : open(x.key)) },
          thumb(x, 'dz-ri-img'),
          D.railMin ? null : h('span', { class: 'dz-ri-t' }, h('span', { class: 'dz-ri-name' }, x.title), h('span', { class: 'dz-ri-pills' }, `v${x.v}`, pills(x))))))),
    ),
  );
}
const emptyLine = () => ({ needs: 'Nothing waits on you. New designs land here as soon as they are built.', working: 'Nothing is being built or fixed right now.', approved: 'Nothing approved yet.', discarded: 'Nothing discarded. Discarded designs wait here and can be put back.', all: 'No designs yet.' })[D.filter];

// all designs as cards, grouped, each with its way in and its way out
function showGrid() {
  const h = X.h;
  D.focusEl.hidden = true;
  D.grid.hidden = false;
  unmountEmail();
  for (const f of D.frames.values()) f.hidden = true;
  const list = visible();
  const w = SIZES[D.size] || SIZES.m;
  drawPeek();
  X.put(D.grid,
    !list.length ? h('div', { class: 'dz-empty' }, h('h2', {}, D.filter === 'needs' ? 'All caught up' : 'Nothing here'), h('p', { class: 'muted' }, emptyLine()),
      D.filter !== 'all' ? h('button', { class: 'small', onclick: () => { D.filter = 'all'; keep('filter', 'all'); draw(); } }, 'Show every design') : null) : null,
    groups(list).map((g) => h('section', { class: `dz-sec${D.collapsed.has(g.key) ? ' shut' : ''}` },
      h('button', { class: 'dz-sec-head', 'aria-expanded': String(!D.collapsed.has(g.key)), onclick: () => toggleGroup(g.key) }, h('span', { class: 'chev' }, '▾'), h('h3', {}, g.name), h('span', { class: 'muted small' }, `${g.items.length} · ${g.source === 'desk' ? 'Batch' : 'Studio'}`)),
      D.collapsed.has(g.key) ? null : D.layout === 'list'
        ? h('div', { class: 'dz-list', style: { '--dz-shot': `${LIST_SIZES[D.size] || LIST_SIZES.m}px` } }, g.items.map((x) => listRow(x)))
        : h('div', { class: 'dz-cards', style: { gridTemplateColumns: `repeat(auto-fill, minmax(${w}px, 1fr))` } }, g.items.map((x) => card(x))))),
  );
}
function card(x) {
  const h = X.h;
  return h('article', { class: `dz-card${x.state === 'discarded' ? ' gone' : ''}${D.peek === x.key ? ' peeked' : ''}`, 'data-key': x.key },
    h('button', { class: 'dz-card-shot', 'aria-label': `Preview ${x.title}`, onclick: () => peek(x.key), ondblclick: () => open(x.key) }, thumb(x, 'dz-card-img'), h('span', { class: 'dz-card-v' }, `v${x.v}`)),
    h('div', { class: 'dz-card-body' },
      h('button', { class: 'dz-card-title linklike', onclick: () => peek(x.key) }, x.title),
      h('div', { class: 'dz-card-pills' }, pills(x)),
      x.line && D.size !== 's' ? h('p', { class: 'dz-card-line muted small' }, x.line) : null,
      x.state === 'discarded' && x.discarded?.reason ? h('p', { class: 'small muted' }, `“${x.discarded.reason}”`) : null),
    h('div', { class: 'dz-card-acts' },
      h('button', { class: 'small primary', onclick: () => open(x.key) }, x.state === 'needs' ? 'Review' : 'Open'),
      x.state === 'discarded' ? X.act('Put back', () => restore(x), 'small') : x.state !== 'approved' ? h('button', { class: 'small ghost dz-danger', onclick: (e) => discardPop(x, e.currentTarget) }, 'Discard') : null,
      x.figma ? h('a', { class: 'btn small ghost', href: x.figma, target: '_blank', rel: 'noopener', title: 'Open in Figma' }, 'Figma ↗') : null),
  );
}

// the list: one design per row, its picture first (this is design work: you see the email before you read about it)
function listRow(x) {
  const h = X.h;
  return h('article', { class: `dz-card dz-row${x.state === 'discarded' ? ' gone' : ''}${D.peek === x.key ? ' peeked' : ''}`, 'data-key': x.key },
    h('button', { class: 'dz-card-shot dz-row-shot', 'aria-label': `Preview ${x.title}`, onclick: () => peek(x.key), ondblclick: () => open(x.key) }, thumb(x, 'dz-card-img'), h('span', { class: 'dz-card-v' }, `v${x.v}`)),
    h('div', { class: 'dz-row-body' },
      h('button', { class: 'dz-card-title linklike', onclick: () => peek(x.key), ondblclick: () => open(x.key) }, x.title),
      h('div', { class: 'dz-card-pills' }, pills(x)),
      x.line ? h('p', { class: 'dz-card-line muted small' }, x.line) : null,
      x.state === 'discarded' && x.discarded?.reason ? h('p', { class: 'small muted' }, `“${x.discarded.reason}”`) : null,
      h('div', { class: 'dz-card-acts' },
        h('button', { class: 'small primary', onclick: () => open(x.key) }, x.state === 'needs' ? 'Review' : 'Open'),
        x.state === 'discarded' ? X.act('Put back', () => restore(x), 'small') : x.state !== 'approved' ? h('button', { class: 'small ghost dz-danger', onclick: (e) => discardPop(x, e.currentTarget) }, 'Discard') : null,
        x.figma ? h('a', { class: 'btn small ghost', href: x.figma, target: '_blank', rel: 'noopener', title: 'Open in Figma' }, 'Figma ↗') : null)),
  );
}

// ---- preview: one design beside the grid, with its to-do list; calls are made here without going full size ---------------
const SEV = { fix: ['Fix', 'bad'], decide: ['Your call', 'warn'], check: ['Check', 'warn'], soft: ['Polish', 'info'], fyi: ['FYI', ''] };
function peek(key) {
  D.peek = key && byKey(key) ? key : null;
  for (const c of D.grid.querySelectorAll('.dz-card')) c.classList.toggle('peeked', c.dataset.key === D.peek);
  drawRail();
  drawPeek();
  if (D.peek) D.grid.querySelector(`.dz-card[data-key="${CSS.escape(D.peek)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function stepPeek(dir) {
  const list = visible();
  if (!list.length) return;
  const i = list.findIndex((x) => x.key === D.peek);
  peek(list[(i + dir + list.length) % list.length].key);
}
// the batch's designs and the calls made on them, read from the same store the full review writes to
async function deskOf(batch, fresh = false) {
  const got = D.desk.get(batch);
  if (got && !fresh && Date.now() - got.at < 15000) return got;
  const [data, decs] = await Promise.all([
    got && !fresh ? got.data : fetch(`/desk/${encodeURIComponent(batch)}/data.json`, { cache: 'no-store' }).then((r) => r.json()),
    X.api(`/api/desk/${encodeURIComponent(batch)}/store/decisions`).catch(() => []),
  ]);
  const v = { at: Date.now(), data, dec: Object.fromEntries((decs || []).map((d) => [d.id, d.data])) };
  D.desk.set(batch, v);
  return v;
}
async function makeCall(x, n, call) {
  const d = await deskOf(x.batch, true);
  const cur = d.dec[x.deskId] || { choices: {}, findings: {}, note: '' };
  const findings = { ...(cur.findings || {}) };
  if (findings[n] === call) delete findings[n]; else findings[n] = call;
  const body = { ...cur, findings, batch: x.batch, updatedAt: new Date().toISOString() };
  delete body.savedAt;
  await X.api(`/api/desk/${encodeURIComponent(x.batch)}/store/decisions/${encodeURIComponent(x.deskId)}`, { method: 'PUT', body });
  d.dec[x.deskId] = body;
  const fr = D.frames.get(x.batch);
  try { fr?.contentWindow?.location.reload(); } catch {}
  drawPeek();
}
function callNext(call) {
  const x = byKey(D.peek);
  const d = x && D.desk.get(x.batch);
  const e = d?.data?.emails?.find((m) => m.id === x.deskId);
  const made = d?.dec[x?.deskId]?.findings || {};
  const f = (e?.findings || []).find((m) => !made[m.n]);
  if (f) makeCall(x, f.n, call);
}
async function drawPeek() {
  const h = X.h;
  const x = D.mode === 'grid' && D.peek ? byKey(D.peek) : null;
  D.peekEl.hidden = !x;
  D.stage.classList.toggle('peeking', !!x);
  if (!x) return;
  const key = x.key;
  const head = h('div', { class: 'pk-head' },
    h('div', { class: 'pk-t' }, h('b', {}, x.title), h('span', { class: 'muted small' }, `${x.group} · v${x.v}`)),
    h('button', { class: 'small ghost dz-ico', 'aria-label': 'Close the preview', title: 'Close (Esc)', onclick: () => peek(null) }, '✕'));
  const acts = h('div', { class: 'pk-acts' },
    h('button', { class: 'small primary', title: 'Enter', onclick: () => open(key) }, x.state === 'needs' ? 'Full review →' : 'Open →'),
    x.figma ? h('a', { class: 'btn small ghost', href: x.figma, target: '_blank', rel: 'noopener' }, 'Figma ↗') : null,
    x.task ? h('a', { class: 'btn small ghost', href: x.task, target: '_blank', rel: 'noopener' }, 'Task ↗') : null,
    x.state !== 'approved' && x.state !== 'discarded' ? h('button', { class: 'small ghost dz-danger', onclick: (ev) => discardPop(x, ev.currentTarget) }, 'Discard') : null);
  const shot = h('div', { class: 'pk-shot' }, thumb(x, 'pk-img'));
  const todo = h('div', { class: 'pk-todo' }, h('p', { class: 'muted small' }, 'Reading the review…'));
  X.put(D.peekEl, head, h('div', { class: 'pk-pills' }, pills(x)), acts, h('div', { class: 'pk-body' }, todo, shot));
  let d;
  try { d = await deskOf(x.batch); } catch { return X.put(todo, h('p', { class: 'muted small' }, 'Open the full review to see its findings.')); }
  if (D.peek !== key) return;
  const e = d.data?.emails?.find((m) => m.id === x.deskId);
  const made = d.dec[x.deskId]?.findings || {};
  const fs = e?.findings || [];
  const open_ = fs.filter((f) => !made[f.n]), done = fs.filter((f) => made[f.n]);
  const row = (f) => {
    const [sl, sc] = SEV[f.sev] || ['Note', ''];
    const pick = made[f.n];
    return h('li', { class: `pk-f${pick ? ' made' : ''}` },
      h('div', { class: 'pk-ft' }, h('span', { class: `chip ${sc}` }, sl), h('span', {}, f.title)),
      f.detail && !pick ? h('p', { class: 'muted small pk-fd' }, f.detail) : null,
      h('div', { class: 'pk-calls' }, ['Fix', 'Leave as is', 'Ask client'].map((o) => h('button', { class: `small${pick === o ? ' on' : ' ghost'}`, 'aria-pressed': String(pick === o), onclick: () => makeCall(x, f.n, o) }, o))));
  };
  X.put(todo,
    e?.headline ? h('p', { class: 'pk-line' }, e.headline) : null,
    e?.copyVerdict ? h('p', { class: 'small' }, h('b', {}, 'Copy: '), e.copyVerdict) : null,
    fs.length ? h('div', { class: 'pk-sum small' }, open_.length ? h('b', {}, `${open_.length} to do`) : h('b', { class: 'ok-t' }, 'Every call made'), done.length ? h('span', { class: 'muted' }, ` · ${done.length} decided`) : null, h('span', { class: 'muted' }, ' · F fix · L leave · Q ask · ← → next')) : h('p', { class: 'muted small' }, 'No findings on this version.'),
    h('ol', { class: 'pk-list' }, open_.map(row), done.map(row)),
    open_.length === 0 && fs.length && x.state === 'needs' ? h('p', { class: 'small' }, 'Run the fixes or approve it in the full review.') : null);
}

// ---- focus: one design, full size ------------------------------------------------------------------------------------------
function open(key) {
  const x = byKey(key);
  if (!x) return;
  const changed = D.cur !== key || D.mode !== 'focus';
  D.cur = key; keep('cur', key);
  D.mode = 'focus';
  if (changed) { D.ask = null; D.discard = null; }
  draw();
}
function back() {
  D.mode = 'grid';
  D.peek = D.cur;
  D.ask = null; D.discard = null;
  draw();
}
function step(dir) {
  const list = visible();
  if (!list.length) return;
  const i = list.findIndex((x) => x.key === D.cur);
  open(list[(i + dir + list.length) % list.length].key);
}

// every design gets the same review (the Review Desk page): studio emails come in as the desk batch "studio"
function showFocus() {
  D.grid.hidden = true;
  D.peekEl.hidden = true; D.stage.classList.remove('peeking');
  D.focusEl.hidden = false;
  const x = byKey(D.cur);
  unmountEmail();
  D.studioHost.hidden = true;
  for (const [b, f] of D.frames) f.hidden = b !== x.batch;
  let f = D.frames.get(x.batch);
  if (!f) {
    f = X.h('iframe', { class: 'dz-frame', src: `/desk/${encodeURIComponent(x.batch)}/index.html?embed=1#${encodeURIComponent(x.deskId)}`, title: `Review: ${x.group}` });
    D.frames.set(x.batch, f);
    D.host.append(f);
  } else if (f.dataset.at !== x.deskId) {
    try { f.contentWindow.location.hash = x.deskId; } catch {}
  }
  f.dataset.at = x.deskId;
  if (D.speed) setTimeout(() => { try { f.contentWindow.focus(); } catch {} }, 60);
}

// the stage's own bar: where you are (and the ways back), prev/next, Claude, discard, how big
function drawBar() {
  const h = X.h;
  const x = byKey(D.cur);
  const list = visible();
  const i = list.findIndex((y) => y.key === x.key);
  const jobLine = x.job ? h('span', { class: 'dz-job' }, h('span', { class: 'spin' }), x.job.state === 'running' ? ` Claude is on it · ${x.job.title}` : ` Queued · ${x.job.title}`) : null;
  X.put(D.bar,
    h('nav', { class: 'dz-crumbs', 'aria-label': 'Where you are' },
      h('button', { class: 'linklike', onclick: back, title: 'Every design (Esc)' }, 'Design'), h('span', { class: 'sep' }, '›'),
      h('button', { class: 'linklike', title: x.source === 'desk' ? 'This batch on its own' : 'This brand on its own', onclick: () => { D.q = ''; if (D.searchEl) D.searchEl.value = x.group; D.q = x.group; back(); } }, x.group), h('span', { class: 'sep' }, '›'),
      h('b', { class: 'dz-crumb-t', title: x.fullTitle }, x.title),
      h('span', { class: 'muted small' }, i >= 0 ? `${i + 1} of ${list.length}` : '')),
    jobLine,
    h('div', { class: 'dz-bar-acts' },
      h('button', { class: `small dz-speed-btn${D.speed ? ' on' : ''}`, 'aria-pressed': String(D.speed), title: 'One key per call, straight on to the next design', onclick: () => speedrun(!D.speed) }, D.speed ? `⚡ Speedrun · ${needsLeft()} left` : '⚡ Speedrun'),
      h('button', { class: `small ${D.ask ? 'primary' : ''} dz-ask-btn`, onclick: () => { D.ask = D.ask ? null : { text: '' }; D.discard = null; drawBar(); drawDrop(); } }, '✳ Ask Claude'),
      x.state === 'discarded' ? X.act('Put back', () => restore(x), 'small') : x.state !== 'approved' ? h('button', { class: 'small ghost dz-danger', onclick: () => { D.discard = D.discard ? null : { reason: '' }; D.ask = null; drawBar(); drawDrop(); } }, 'Discard') : null,
      h('span', { class: 'dz-sepv' }),
      h('button', { class: 'small ghost dz-ico', title: 'Previous (k)', 'aria-label': 'Previous design', onclick: () => step(-1) }, '↑'),
      h('button', { class: 'small ghost dz-ico', title: 'Next (j)', 'aria-label': 'Next design', onclick: () => step(1) }, '↓'),
      x.source === 'studio' ? h('button', { class: 'small ghost', title: 'This email in the Pipeline', onclick: () => switchTab('pipeline') }, 'Pipeline') : h('button', { class: 'small ghost', title: 'Every batch and what ran', onclick: () => switchTab('activity') }, 'Batch'),
      x.task ? h('a', { class: 'btn small ghost', href: x.task, target: '_blank', rel: 'noopener' }, 'Task ↗') : null,
      x.figma ? h('a', { class: 'btn small ghost', href: x.figma, target: '_blank', rel: 'noopener' }, 'Figma ↗') : null,
      h('span', { class: 'dz-sepv' }),
      h('button', { class: `small ghost dz-ico${D.focus ? ' on' : ''}`, title: D.focus ? 'Show the menu and the list' : 'Full screen: hide the menu and the list', 'aria-label': 'Full screen', 'aria-pressed': String(D.focus), onclick: () => { D.focus = !D.focus; keep('focus', D.focus); draw(); } }, D.focus ? '⤡' : '⤢'),
      h('button', { class: 'small ghost dz-ico', title: 'Back to every design (Esc)', 'aria-label': 'Back to every design', onclick: back }, '▦')),
  );
  drawDrop();
}

// under the bar: the Claude composer or the discard box, one at a time
function drawDrop() {
  const h = X.h;
  const x = byKey(D.cur);
  if (!x || (!D.ask && !D.discard)) { D.drop.hidden = true; D.drop.replaceChildren(); D.dropSig = null; return; }
  D.drop.hidden = false;
  // live refreshes redraw the bar every few seconds: the box you're typing in stays as it is
  const sig = `${D.ask ? 'ask' : 'discard'}:${x.key}:${x.v}:${!!x.job}`;
  if (sig === D.dropSig && D.drop.firstChild) return;
  D.dropSig = sig;
  if (D.ask) {
    const ta = h('textarea', { rows: 3, placeholder: `What should change in “${x.title}”? Claude edits a copy of the frame in Figma and brings back v${x.v + 1}.`, 'aria-label': 'What should change' });
    ta.value = D.ask.text || '';
    ta.addEventListener('input', () => { D.ask.text = ta.value; });
    const run = X.act(`▶ Run it now → v${x.v + 1}`, async () => {
      const text = ta.value.trim();
      if (!text) throw new Error('Write what should change first.');
      if (x.source === 'studio') await X.api(`/api/emails/${x.brand}/${x.id}/review`, { method: 'POST', body: { decision: 'changes', note: text } });
      else await X.api(`/api/desk/${encodeURIComponent(x.batch)}/fix`, { method: 'POST', body: { id: x.id, name: x.title, text, items: [], ask: text } });
      D.ask = null;
      X.toast(`Claude is making v${x.v + 1}. You can follow it here; the copy check runs again after.`);
      if (D.speed) return settled();
      await reload();
    }, 'small primary');
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); run.click(); } if (e.key === 'Escape') { e.stopPropagation(); D.ask = null; drawBar(); } });
    X.put(D.drop, h('div', { class: 'dz-ask' },
      ta,
      h('div', { class: 'row spread' },
        h('span', { class: 'small muted' }, x.job ? 'Claude is already working on this design: this runs right after.' : '⌘↵ runs it. Only this design changes; nothing is sent to the client.'),
        h('div', { class: 'row' },
          h('button', { class: 'small ghost', onclick: () => { const text = ta.value.trim(); X.askClaude(`About the design “${x.fullTitle}” (${x.source === 'desk' ? `Review Desk batch ${x.batch}, ${x.id}` : `${x.brand}/${x.id}`}, v${x.v}):\n${text || 'What would you change first, and why?'}`); D.ask = null; drawBar(); } }, 'Talk it through in chat'),
          h('button', { class: 'small ghost', onclick: () => { D.ask = null; drawBar(); } }, 'Cancel'),
          run))));
    setTimeout(() => ta.focus(), 0);
    return;
  }
  // discard
  const ta = h('input', { type: 'text', placeholder: 'Why? (optional, kept with the design)', 'aria-label': 'Why discard' });
  ta.value = D.discard.reason || '';
  ta.addEventListener('input', () => { D.discard.reason = ta.value; });
  const go = X.act(`Discard v${x.v}`, async () => { await discard(x, ta.value.trim()); }, 'small dz-danger-solid');
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go.click(); } if (e.key === 'Escape') { e.stopPropagation(); D.discard = null; drawBar(); } });
  X.put(D.drop, h('div', { class: 'dz-discard' },
    h('div', { class: 'row' }, h('b', {}, `Discard “${x.title}” v${x.v}?`)),
    h('div', { class: 'dz-reasons' }, REASONS.map((r) => h('button', { type: 'button', class: `chip${ta.value === r ? ' on' : ''}`, onclick: () => { ta.value = r; D.discard.reason = r; } }, r))),
    ta,
    h('div', { class: 'row spread' },
      h('span', { class: 'small muted' }, 'It leaves the queue. Nothing changes in Figma or the task, and you can put it back from Discarded. A newer version comes back on its own.'),
      h('div', { class: 'row' }, h('button', { class: 'small ghost', onclick: () => { D.discard = null; drawBar(); } }, 'Keep it'), go))));
  setTimeout(() => ta.focus(), 0);
}

// discard from a card in the grid: the same box, as a popover on the card
function discardPop(x, anchor) {
  const h = X.h;
  document.querySelector('.dz-pop')?.remove();
  const ta = h('input', { type: 'text', placeholder: 'Why? (optional)', 'aria-label': 'Why discard' });
  const close = () => { pop.remove(); document.removeEventListener('mousedown', outside, true); };
  const outside = (e) => { if (!pop.contains(e.target)) close(); };
  const go = X.act(`Discard v${x.v}`, async () => { await discard(x, ta.value.trim()); close(); }, 'small dz-danger-solid');
  const pop = h('div', { class: 'dz-pop', role: 'dialog', 'aria-label': `Discard ${x.title}` },
    h('b', { class: 'small' }, `Discard v${x.v}?`),
    h('div', { class: 'dz-reasons' }, REASONS.map((r) => h('button', { type: 'button', class: 'chip', onclick: () => { ta.value = r; } }, r))),
    ta,
    h('p', { class: 'small muted' }, 'Leaves the queue only. You can put it back.'),
    h('div', { class: 'row' }, h('button', { class: 'small ghost', onclick: close }, 'Keep it'), go));
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go.click(); } if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  anchor.closest('.dz-card').append(pop);
  setTimeout(() => { ta.focus(); document.addEventListener('mousedown', outside, true); }, 0);
}

async function discard(x, reason) {
  const list = visible();
  const i = list.findIndex((y) => y.key === x.key);
  const nextKey = list.filter((y) => y.key !== x.key)[Math.min(Math.max(i, 0), list.length - 2)]?.key || null;
  await X.api('/api/stage/discard', { method: 'POST', body: { key: x.key, v: x.v, reason } });
  D.discard = null;
  undoToast(`Discarded “${x.title}”.`, async () => { await X.api('/api/stage/restore', { method: 'POST', body: { key: x.key } }); await reload(); });
  // in focus, go on to the next one; in the grid, stay
  if (D.speed) D.done += 1;
  if (D.mode === 'focus' && D.cur === x.key) { if (nextKey && D.filter !== 'discarded') { D.cur = nextKey; keep('cur', nextKey); } else D.mode = 'grid'; }
  await reload();
}
async function restore(x) {
  await X.api('/api/stage/restore', { method: 'POST', body: { key: x.key } });
  X.toast(`“${x.title}” is back in the queue.`);
  await reload();
}
function undoToast(text, undo) {
  const h = X.h;
  const t = h('div', { class: 'toast dz-undo' }, h('span', {}, text), h('button', { class: 'dz-undo-btn', onclick: async () => { t.remove(); await undo(); } }, 'Undo'));
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), 12000);
}

// ---- the desk page in its frame, and keys -----------------------------------------------------------------------------------
function onFrameMessage(ev) {
  if (ev.origin !== location.origin || !X) return;
  const t = ev.data?.type;
  const batch = [...D.frames].find(([, f]) => f.contentWindow === ev.source)?.[0];
  if (t === 'desk-ask') {
    const text = String(ev.data.text || '').slice(0, 20000);
    if (text) X.askClaude(`From the Review Desk (${ev.data.batch}):\n${text}`);
  } else if (t === 'desk-cur' && batch) {
    const key = items().find((y) => y.batch === batch && y.deskId === ev.data.id)?.key;
    const f = D.frames.get(batch);
    if (f) f.dataset.at = ev.data.id;
    if (key && D.mode === 'focus' && D.cur !== key) { D.cur = key; keep('cur', key); drawRail(); drawBar(); }
  } else if (t === 'desk-close') { if (D.speed) speedrun(false); back(); }
  else if (t === 'desk-step') step(ev.data.dir > 0 ? 1 : -1);
  else if (t === 'desk-done') settled();
  else if (t === 'desk-discard') { D.discard = { reason: '' }; D.ask = null; drawBar(); }
  else if (t === 'desk-ask-open') { D.ask = { text: '' }; D.discard = null; drawBar(); }
}
function onKey(e) {
  if (!D.root?.isConnected || D.tab !== 'review' || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  if (document.querySelector('.fc-wrap:not(.embed), .drawer, dialog[open]')) return; // a modal on top has the keys
  if (D.mode === 'focus' && e.key === 'Escape') { e.preventDefault(); if (D.speed) speedrun(false); back(); return; }
  if (D.mode === 'focus' && !e.metaKey && !e.ctrlKey && !e.altKey) {
    const k = e.key.toLowerCase();
    const f = D.frames.get(byKey(D.cur)?.batch);
    if (['f', 'l', 'q', 'a', 'r', 'x', 'e', 'h', 's', ' ', 'arrowright', 'arrowleft', 'arrowup', 'arrowdown', ',', '.'].includes(k) && f) { e.preventDefault(); f.contentWindow.postMessage({ type: 'stage-key', key: k, shift: e.shiftKey }, location.origin); }
  }
  if (D.mode !== 'focus' && e.key === '/') { e.preventDefault(); D.searchEl?.focus(); }
  if (D.mode === 'grid' && !D.peek && e.key === 'Escape' && !document.querySelector('.cv-modal, .rw-modal, .vx-wrap, .cn-pop')) { e.preventDefault(); return switchTab('overview'); }
  if (D.mode === 'grid' && D.peek && !e.metaKey && !e.ctrlKey && !e.altKey) {
    const k = e.key.toLowerCase();
    if (k === 'escape') { e.preventDefault(); peek(null); }
    else if (k === 'enter') { e.preventDefault(); open(D.peek); }
    else if (k === 'arrowright' || k === 'arrowleft' || k === 'j' || k === 'k') { e.preventDefault(); stepPeek(k === 'arrowright' || k === 'j' ? 1 : -1); }
    else if (['f', 'l', 'q'].includes(k)) { e.preventDefault(); callNext({ f: 'Fix', l: 'Leave as is', q: 'Ask client' }[k]); }
  }
}
