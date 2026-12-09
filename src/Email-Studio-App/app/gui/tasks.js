// Tasks: every email of every brand as a list, a board (one column per stage) or a calendar by send date,
// with filters, sorting and grouping. Clicking an email opens the same card the Studio opens.
// Data is the Studio's own (/api/canvas); filters and the chosen view are remembered per browser.

import { openEmail } from './flow.js';
import { designTab } from './stage.js';

const STAGES = [
  ['brief', 'Brief'], ['assets', 'Assets'], ['design', 'Design'], ['build', 'Build'],
  ['bouncer', 'Bouncer'], ['reviewer', 'Reviewer'], ['approved', 'Approved'], ['library', 'Library'],
];
const OWNER = { brief: 'Sorter', assets: 'Sorter', design: 'You', build: 'Maker', bouncer: 'Reviewer', reviewer: 'You', approved: 'You', library: 'Librarian' };
const OWNERS = ['You', 'Sorter', 'Maker', 'Reviewer', 'Librarian'];
const STAGE_TONE = { brief: '', assets: '', design: 'info', build: 'info', bouncer: 'warn', reviewer: 'warn', approved: 'ok', library: 'plain' };
const BRAND_COLORS = ['#547e69', '#3b6f80', '#a85400', '#b4372b', '#7a4e8a', '#4a5f9e', '#8a6d3b', '#6b6b6b', '#2f7d7a', '#9c4f6b'];
const COPY = { ADMIT: ['ok', 'Admit'], 'ADMIT WITH PATCHES': ['warn', 'Patches'], BOUNCE: ['bad', 'Bounce'], UNVERIFIED: ['', 'Unverified'] };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const DEFAULTS = { view: 'list', q: '', brand: '', stage: '', owner: '', attn: '', copy: '', when: '', hideDone: true, sort: 'send', dir: 1, group: 'stage', mo: 0, collapsed: {} };
const T = { data: null, root: null, body: null, X: null, f: { ...DEFAULTS } };
try { Object.assign(T.f, JSON.parse(localStorage.getItem('es.tasks') || '{}'), { q: '', mo: 0 }); } catch {}
const keep = () => { try { const { q, mo, ...rest } = T.f; localStorage.setItem('es.tasks', JSON.stringify(rest)); } catch {} };

const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const dayOf = (s) => (s ? new Date(`${s}T00:00:00`) : null);
const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysFrom = (s) => (s ? Math.round((dayOf(s) - today()) / 864e5) : null);
const short = (t, brand) => {
  let s = String(t || '').replace(/^\([A-Z0-9]{1,6}\)\s*\d{6}\s*\|\s*/, '');
  if (brand) s = s.replace(new RegExp(`^${brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–·:]\\s*`, 'i'), '');
  return s || t;
};

export async function viewTasks(main, X, { title = 'Tasks' } = {}) {
  T.X = X;
  T.title = title;
  main.classList.add('main-flow', 'main-tasks');
  // the page is kept between app refreshes (live updates arrive every few seconds), so typing and scroll survive
  const first = !T.root;
  if (first) T.root = X.h('div', { class: 'tk' });
  main.append(T.root);
  if (first || !T.data) render();
  try {
    T.data = await X.api('/api/canvas');
  } catch (e) {
    return X.toast(e.message, true);
  }
  if (!T.root.isConnected) return;
  first || !T.body ? render() : drawBody();
}

// ---- data -------------------------------------------------------------------------------------------------------------------
function tasks() {
  const brands = T.data?.brands || [];
  const color = Object.fromEntries(brands.map((b, i) => [b.slug, BRAND_COLORS[i % BRAND_COLORS.length]]));
  return brands.flatMap((b) => b.cards.map((c) => {
    const idx = Number.isInteger(c.current) && c.current >= 0 ? Math.min(c.current, 7) : 7;
    const stage = STAGES[idx][0];
    const date = c.send || c.due || null;
    const d = daysFrom(date);
    const done = idx >= 6;
    const live = T.X.liveJob?.(c);
    const attn = (c.cells || []).some((x) => x.s === 'blocked') ? 'blocked' : live ? 'running' : (c.cells || []).some((x) => x.s === 'needs') ? 'needs' : '';
    return {
      c, id: c.id, brand: b.slug, brandName: b.name, color: color[b.slug], name: short(c.title, b.name), idx, stage, owner: OWNER[stage],
      date, d, done, late: d !== null && d < 0 && !done, attn, live,
      copy: c.email?.copyVerdict || '', design: c.email?.verdict || '', version: c.email?.version || null,
      brief: c.url, figma: c.email?.figmaUrl, thumb: c.pic?.url || null,
    };
  }));
}

function filtered(all) {
  const f = T.f;
  const q = f.q.toLowerCase();
  let list = all.filter((t) => {
    if (q && !`${t.name} ${t.brandName} ${t.c.title}`.toLowerCase().includes(q)) return false;
    if (f.brand && t.brand !== f.brand) return false;
    if (f.stage && t.stage !== f.stage) return false;
    if (f.owner && t.owner !== f.owner) return false;
    if (f.attn === 'any' ? !t.attn : f.attn === 'clear' ? t.attn : f.attn && t.attn !== f.attn) return false;
    if (f.copy === 'none' ? t.copy : f.copy && t.copy !== f.copy) return false;
    if (f.hideDone && t.done && f.stage !== 'approved' && f.stage !== 'library') return false;
    const d = t.d;
    if (f.when === 'late' && !t.late) return false;
    if (f.when === 'today' && d !== 0) return false;
    if (f.when === 'week' && !(d !== null && d >= 0 && d <= 6)) return false;
    if (f.when === '2w' && !(d !== null && d >= 0 && d <= 13)) return false;
    if (f.when === 'past' && !(d !== null && d < 0)) return false;
    if (f.when === 'none' && t.date) return false;
    return true;
  });
  const ATTN = { blocked: 0, needs: 1, running: 2, '': 3 };
  const key = {
    send: (t) => t.date || '9999', name: (t) => t.name.toLowerCase(), brand: (t) => t.brandName.toLowerCase(), stage: (t) => t.idx,
    owner: (t) => OWNERS.indexOf(t.owner), attn: (t) => ATTN[t.attn], copy: (t) => t.copy || '~',
  }[f.sort] || ((t) => t.date || '9999');
  list = list.slice().sort((a, b) => {
    const x = key(a), y = key(b);
    const r = x < y ? -1 : x > y ? 1 : (a.date || '9999') < (b.date || '9999') ? -1 : (a.date || '9999') > (b.date || '9999') ? 1 : 0;
    return r * f.dir;
  });
  return list;
}

// ---- toolbar ------------------------------------------------------------------------------------------------------------------
function set(k, v, whole = false) {
  T.f[k] = v;
  keep();
  whole ? render() : drawBody();
}
function sel(label, k, opts) {
  const h = T.X.h;
  const on = T.f[k] !== '' && T.f[k] !== DEFAULTS[k];
  return h('label', { class: `tk-fl${on ? ' on' : ''}` }, h('span', {}, label),
    h('select', { 'aria-label': label, onchange: (e) => { set(k, e.target.value); e.target.closest('.tk-fl').classList.toggle('on', e.target.value !== '' && e.target.value !== DEFAULTS[k]); syncClear(); } },
      opts.map(([v, l]) => h('option', { value: v, selected: String(T.f[k]) === String(v) }, l))));
}
const activeCount = () => ['q', 'brand', 'stage', 'owner', 'attn', 'copy', 'when'].filter((k) => T.f[k]).length + (T.f.hideDone ? 0 : 1);
function syncClear() {
  const n = activeCount();
  if (T.clear) { T.clear.textContent = `Clear (${n})`; T.clear.hidden = !n; }
}

function render() {
  const { h, put } = T.X;
  const f = T.f;
  const all = tasks();
  const brands = T.data?.brands || [];
  const open = all.filter((t) => !t.done);
  const late = open.filter((t) => t.late).length;
  const needs = open.filter((t) => t.attn === 'needs').length;

  const tab = (k, label, icon) => h('button', { type: 'button', role: 'tab', class: f.view === k ? 'on' : '', 'aria-selected': String(f.view === k), onclick: () => set('view', k, true) }, h('span', { 'aria-hidden': 'true' }, icon), label);
  const search = h('input', { type: 'search', class: 'tk-search', placeholder: 'Find an email or a brand…', 'aria-label': 'Search emails', value: f.q, oninput: (e) => { T.f.q = e.target.value.trim(); drawBody(); syncClear(); } });
  T.clear = h('button', { type: 'button', class: 'small ghost', onclick: () => { Object.assign(T.f, { q: '', brand: '', stage: '', owner: '', attn: '', copy: '', when: '', hideDone: true }); keep(); render(); } });
  const hide = h('button', { type: 'button', class: `tk-toggle${f.hideDone ? '' : ' on'}`, 'aria-pressed': String(!f.hideDone), onclick: () => set('hideDone', !f.hideDone, true) }, 'Show approved & library');
  const dir = h('button', { type: 'button', class: 'tk-dir', title: f.dir === 1 ? 'Ascending' : 'Descending', 'aria-label': f.dir === 1 ? 'Ascending: switch to descending' : 'Descending: switch to ascending', onclick: () => set('dir', -f.dir, true) }, f.dir === 1 ? '↑' : '↓');

  T.body = h('div', { class: 'tk-body' });
  put(T.root,
    h('header', { class: 'fl-top' },
      h('div', {}, h('h1', {}, T.title || 'Tasks'),
        h('p', { class: 'muted small' }, T.data ? [`${open.length} open across ${brands.length} brand${brands.length === 1 ? '' : 's'}`, needs ? ` · ${needs} waiting on you` : '', late ? h('b', { class: 'tk-late' }, ` · ${late} past send date`) : ''] : 'Reading your boards…')),
      h('div', { class: 'row' }, search, h('div', { class: 'seg', role: 'tablist', 'aria-label': 'View' }, tab('list', 'List', '☰'), tab('board', 'Board', '▥'), tab('calendar', 'Calendar', '▦'), tab('gallery', 'Gallery', '▣')))),
    h('div', { class: 'tk-quick' }, [['needs', 'Your move', open.filter((t) => t.attn === 'needs').length], ['running', 'Running', open.filter((t) => t.attn === 'running').length], ['blocked', 'Blocked', open.filter((t) => t.attn === 'blocked').length]].map(([k, l, n]) =>
      h('button', { type: 'button', class: `tk-qc t-${k}${f.attn === k ? ' on' : ''}`, 'aria-pressed': String(f.attn === k), onclick: () => set('attn', f.attn === k ? '' : k, true) }, l, h('b', {}, n))),
      h('button', { type: 'button', class: `tk-qc t-late${f.when === 'late' ? ' on' : ''}`, 'aria-pressed': String(f.when === 'late'), onclick: () => set('when', f.when === 'late' ? '' : 'late', true) }, 'Late', h('b', {}, late)),
      h('button', { type: 'button', class: `tk-qc${f.when === 'week' ? ' on' : ''}`, 'aria-pressed': String(f.when === 'week'), onclick: () => set('when', f.when === 'week' ? '' : 'week', true) }, 'Sends this week', h('b', {}, open.filter((t) => t.d !== null && t.d >= 0 && t.d <= 6).length))),
    h('div', { class: 'tk-filters' },
      sel('Brand', 'brand', [['', 'All'], ...brands.map((b) => [b.slug, b.name])]),
      sel('Stage', 'stage', [['', 'All'], ...STAGES]),
      sel('Owner', 'owner', [['', 'Anyone'], ...OWNERS.map((o) => [o, o])]),
      sel('Status', 'attn', [['', 'Any'], ['needs', 'Waiting on you'], ['blocked', 'Blocked'], ['running', 'Running now'], ['any', 'Needs attention'], ['clear', 'Nothing pending']]),
      sel('Copy', 'copy', [['', 'Any'], ['ADMIT', 'Admit'], ['ADMIT WITH PATCHES', 'Admit with patches'], ['BOUNCE', 'Bounce'], ['UNVERIFIED', 'Unverified'], ['none', 'Not checked']]),
      sel('Send', 'when', [['', 'Any date'], ['late', 'Past date, not approved'], ['today', 'Today'], ['week', 'Next 7 days'], ['2w', 'Next 14 days'], ['past', 'Already past'], ['none', 'No date']]),
      hide,
      h('span', { class: 'tk-sep' }),
      sel('Sort', 'sort', [['send', 'Send date'], ['attn', 'Needs attention'], ['stage', 'Stage'], ['brand', 'Brand'], ['owner', 'Owner'], ['copy', 'Copy verdict'], ['name', 'Name']]),
      dir,
      f.view === 'list' ? sel('Group', 'group', [['stage', 'Stage'], ['brand', 'Brand'], ['owner', 'Owner'], ['week', 'Send week'], ['none', 'None']]) : null,
      T.clear),
    T.body);
  syncClear();
  drawBody();
}

// ---- body ---------------------------------------------------------------------------------------------------------------------
function drawBody() {
  const { h, put } = T.X;
  if (!T.body) return;
  if (!T.data) return put(T.body, h('div', { class: 'card empty' }, h('p', {}, 'Loading…')));
  const list = filtered(tasks());
  if (T.f.view === 'calendar') return put(T.body, calendar(list));
  if (!list.length) return put(T.body, h('div', { class: 'card empty' }, h('h2', {}, 'Nothing matches'), h('p', {}, T.f.hideDone ? 'Try another filter, or show approved & library emails too.' : 'Try another filter, or clear them.')));
  put(T.body, T.f.view === 'board' ? board(list) : T.f.view === 'gallery' ? gallery(list) : listView(list));
}

const openIt = (t) => openEmail(T.X, t.c, T.data);
const dateLabel = (t) => {
  if (!t.date) return 'No date';
  if (t.d === 0) return 'Today';
  if (t.d === 1) return 'Tomorrow';
  if (t.d === -1) return 'Yesterday';
  return dayOf(t.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};
const dateCls = (t) => `tk-date${t.late ? ' late' : !t.done && t.d !== null && t.d >= 0 && t.d <= 1 ? ' soon' : ''}`;
const brandTag = (t) => T.X.h('span', { class: 'tk-brand' }, T.X.h('span', { class: 'tk-dot', style: { background: t.color } }), t.brandName);
const stagePill = (t) => T.X.h('span', { class: `pill ${STAGE_TONE[t.stage]}` }, STAGES[t.idx][1]);
const attnTag = (t) => (t.attn === 'needs' ? T.X.h('span', { class: 'pill ok plain tk-attn' }, 'Your move') : t.attn === 'blocked' ? T.X.h('span', { class: 'pill bad plain tk-attn' }, 'Blocked') : t.attn === 'running' ? T.X.h('span', { class: 'pill info tk-attn' }, 'Running') : null);
const copyTag = (t) => (t.copy ? T.X.h('span', { class: `verdict tk-copy ${({ ok: 'v-READY', warn: 'v-UNV', bad: 'v-NOT' })[COPY[t.copy]?.[0]] || 'v-SUB'}` }, COPY[t.copy]?.[1] || t.copy) : T.X.h('span', { class: 'muted small' }, '—'));
const avatar = (o) => T.X.h('span', { class: `tk-av${o === 'You' ? ' you' : ''}`, 'aria-hidden': 'true' }, o.slice(0, 1));

function listView(list) {
  const h = T.X.h;
  const f = T.f;
  const brands = T.data.brands;
  const weekOf = (t) => {
    if (!t.date) return 'No date';
    const d = dayOf(t.date);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return `Week of ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  };
  const groupKey = { stage: (t) => STAGES[t.idx][1], brand: (t) => t.brandName, owner: (t) => t.owner, week: weekOf, none: () => 'All emails' }[f.group] || ((t) => STAGES[t.idx][1]);
  const order = f.group === 'stage' ? STAGES.map((s) => s[1]) : f.group === 'brand' ? brands.map((b) => b.name) : f.group === 'owner' ? OWNERS : [...new Set(list.map(groupKey))];
  const head = (k, label) => h('button', { type: 'button', class: f.sort === k ? 'on' : '', onclick: () => (f.sort === k ? set('dir', -f.dir, true) : (T.f.dir = 1, set('sort', k, true))) }, label, f.sort === k ? (f.dir === 1 ? ' ↑' : ' ↓') : '');
  return h('div', { class: 'tk-list' },
    h('div', { class: 'tk-lhead' }, head('name', 'Email'), head('stage', 'Stage'), head('owner', 'Owner'), head('send', 'Send'), head('attn', 'Status'), head('copy', 'Copy'), h('span', {}, 'Ver.'), h('span', {}, 'Next')),
    order.map((g) => {
      const rows = list.filter((t) => groupKey(t) === g);
      if (!rows.length) return null;
      const closed = !!f.collapsed[`${f.group}:${g}`];
      const dotColor = f.group === 'brand' ? rows[0].color : null;
      return h('section', { class: 'tk-group' },
        h('button', { type: 'button', class: 'tk-ghead', 'aria-expanded': String(!closed), onclick: () => { f.collapsed = { ...f.collapsed, [`${f.group}:${g}`]: !closed }; keep(); drawBody(); } },
          h('span', { class: `tk-chev${closed ? '' : ' down'}`, 'aria-hidden': 'true' }, '›'),
          dotColor ? h('span', { class: 'tk-dot', style: { background: dotColor } }) : f.group === 'stage' ? h('span', { class: `pill ${STAGE_TONE[rows[0].stage]} tk-gdot` }) : null,
          h('b', {}, g), h('span', { class: 'muted small' }, rows.length)),
        closed ? null : rows.map((t) => h('div', { class: 'tk-row', role: 'button', tabindex: '0', onclick: (e) => { if (!e.target.closest('button, a')) openIt(t); }, onkeydown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) openIt(t); } },
          h('span', { class: 'tk-name' }, h('span', { class: 'tk-title' }, t.name), brandTag(t)),
          h('span', {}, stagePill(t)),
          h('span', { class: 'tk-owner' }, avatar(t.owner), t.owner),
          h('span', { class: dateCls(t) }, dateLabel(t)),
          h('span', {}, attnTag(t) || h('span', { class: 'muted small' }, '—')),
          h('span', {}, copyTag(t)),
          h('span', { class: 'mono muted' }, t.version ? `v${t.version}` : ''),
          h('span', { class: 'tk-act' }, action(t)))));
    }));
}

// the one thing to do next on an email, from where it stands: the same moves the email's card offers
const job = (t, type, label, msg) => T.X.act(label, async () => { await T.X.api('/api/jobs', { method: 'POST', body: { brand: t.brand, target: t.id, type, title: `${label} · ${t.name}` } }); T.X.toast(msg); refreshData(); }, 'small primary');
async function refreshData() { try { T.data = await T.X.api('/api/canvas'); drawBody(); } catch {} }
function action(t) {
  const { h } = T.X;
  const c = t.c, cell = (c.cells || [])[t.idx] || {};
  if (t.live) return h('span', { class: 'pill info' }, c.job?.status === 'queued' ? 'Waiting its turn' : 'Claude working');
  if (t.stage === 'brief' && cell.s === 'blocked') return T.X.act('Read again', async () => { await T.X.api(`/api/brands/${t.brand}/sync`, { method: 'POST' }); refreshData(); }, 'small');
  if (t.stage === 'design' && cell.s === 'needs') return h('button', { class: 'small primary', onclick: () => openEmail(T.X, c, T.data, { tab: 'design' }) }, 'Choose design');
  if (t.stage === 'build' && cell.s === 'needs' && c.email?.state === 'hand-in') return h('button', { class: 'small primary', onclick: () => openEmail(T.X, c, T.data, { tab: 'build' }) }, 'Add Figma link');
  if (t.stage === 'build' && cell.s === 'needs') return job(t, 'build', 'Build', 'Building: follow it in the Claude card on the left.');
  if (t.stage === 'build' && cell.s === 'blocked') return h('button', { class: 'small', onclick: () => openEmail(T.X, c, T.data, { tab: 'build' }) }, 'See why');
  if (['bouncer', 'reviewer'].includes(t.stage) && t.version) return h('button', { class: `small${cell.s === 'needs' || cell.s === 'blocked' ? ' primary' : ''}`, onclick: () => { designTab('review', { open: `studio:${t.brand}/${t.id}` }); T.X.refresh(); } }, 'Review');
  if (t.done && t.figma) return h('a', { class: 'btn small ghost', href: t.figma, target: '_blank', rel: 'noopener' }, 'Figma ↗');
  return h('button', { class: 'small ghost', onclick: () => openIt(t) }, 'Open');
}

function gallery(list) {
  const h = T.X.h;
  return h('div', { class: 'tk-gallery' }, list.map((t) => h('div', { class: 'tk-gcard' },
    h('button', { type: 'button', class: 'tk-gshot', 'aria-label': `Open ${t.name}`, onclick: () => openIt(t) }, t.thumb ? h('img', { src: t.thumb, alt: '', loading: 'lazy', onerror: (e) => e.target.remove() }) : h('span', { class: 'muted small' }, 'No design yet'), t.version ? h('span', { class: 'tk-gv' }, `v${t.version}`) : null),
    brandTag(t),
    h('b', { class: 'tk-title' }, t.name),
    h('span', { class: 'tk-cfoot' }, stagePill(t), h('span', { class: dateCls(t) }, dateLabel(t))),
    h('div', { class: 'row' }, attnTag(t), action(t)))));
}

function board(list) {
  const h = T.X.h;
  const cols = STAGES.filter(([k]) => !T.f.hideDone || !['approved', 'library'].includes(k) || T.f.stage === k);
  return h('div', { class: 'tk-board' }, cols.map(([k, l]) => {
    const rows = list.filter((t) => t.stage === k);
    return h('section', { class: 'tk-col', 'aria-label': l },
      h('div', { class: 'tk-colhead' }, h('span', { class: `pill ${STAGE_TONE[k]}` }, l), h('span', { class: 'muted small' }, OWNER[k]), h('span', { class: 'tk-n' }, rows.length)),
      rows.length ? rows.map((t) => h('div', { class: 'tk-card', role: 'button', tabindex: '0', onclick: (e) => { if (!e.target.closest('button, a')) openIt(t); }, onkeydown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) openIt(t); } },
        t.thumb ? h('span', { class: 'tk-thumb', style: { backgroundImage: `url(${t.thumb})` } }) : null,
        brandTag(t),
        h('span', { class: 'tk-title' }, t.name),
        h('span', { class: 'tk-cfoot' }, h('span', { class: dateCls(t) }, dateLabel(t)), h('span', { class: 'row' }, attnTag(t), t.copy ? copyTag(t) : null)), action(t))) : h('div', { class: 'tk-empty' }, 'Nothing here'));
  }));
}

function calendar(list) {
  const { h } = T.X;
  const f = T.f;
  const now = today();
  const first = new Date(now.getFullYear(), now.getMonth() + f.mo, 1);
  const start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7));
  const byDay = {};
  for (const t of list) if (t.date) (byDay[t.date] ||= []).push(t);
  const undated = list.filter((t) => !t.date).length;
  const weeks = [];
  for (let w = 0; w < 6; w++) {
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + w * 7 + i);
      days.push(d);
    }
    if (w === 5 && days[0].getMonth() !== first.getMonth()) break;
    weeks.push(days);
  }
  const nav = (n) => { T.f.mo = n; drawBody(); };
  const inMonth = list.filter((t) => t.date && dayOf(t.date).getMonth() === first.getMonth() && dayOf(t.date).getFullYear() === first.getFullYear()).length;
  return h('div', {},
    h('div', { class: 'tk-calbar' },
      h('h2', {}, `${MONTHS[first.getMonth()]} ${first.getFullYear()}`),
      h('button', { type: 'button', class: 'small', 'aria-label': 'Previous month', onclick: () => nav(f.mo - 1) }, '←'),
      h('button', { type: 'button', class: 'small', 'aria-label': 'Next month', onclick: () => nav(f.mo + 1) }, '→'),
      f.mo ? h('button', { type: 'button', class: 'small ghost', onclick: () => nav(0) }, 'This month') : null,
      h('span', { class: 'muted small' }, `${inMonth} email${inMonth === 1 ? '' : 's'} this month${undated ? ` · ${undated} without a send date` : ''}`)),
    h('div', { class: 'tk-calwrap' }, h('div', { class: 'tk-cal' },
      h('div', { class: 'tk-dow' }, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => h('span', {}, d))),
      weeks.map((days) => h('div', { class: 'tk-week' }, days.map((d, i) => {
        const iso = isoOf(d);
        const on = byDay[iso] || [];
        const cls = ['tk-day', d.getMonth() !== first.getMonth() ? 'out' : i > 4 ? 'wkend' : '', iso === isoOf(now) ? 'today' : ''].filter(Boolean).join(' ');
        const shown = T.openDay === iso ? on : on.slice(0, 4);
        return h('div', { class: cls },
          h('span', { class: 'tk-num' }, d.getDate()),
          shown.map((t) => h('button', { type: 'button', class: `tk-chip${t.late ? ' late' : ''}${t.done ? ' done' : ''}`, title: `${t.brandName} · ${t.name} · ${STAGES[t.idx][1]}`, onclick: () => openIt(t) },
            h('span', { class: 'tk-dot', style: { background: t.color } }), h('span', { class: 'tk-ctext' }, t.name))),
          on.length > shown.length ? h('button', { type: 'button', class: 'tk-more', onclick: () => { T.openDay = iso; drawBody(); } }, `+${on.length - shown.length} more`) : null);
      }))))),
    h('div', { class: 'tk-legend' }, (T.data.brands || []).map((b, i) => h('span', {}, h('span', { class: 'tk-dot', style: { background: BRAND_COLORS[i % BRAND_COLORS.length] } }), b.name))));
}
