// The Studio: every email of every brand as one row walking eight stages
//   Brief → Assets → Design → Build → Bouncer → Reviewer → Approved → Library
// and, for one email, a floating card that zooms out of its row: a tab per stage, a breadcrumb, versions, the live
// Bouncer, the Reviewer with pins and decisions, and the two actions that move it forward (Send changes, Approve).
// The DOM is kept between app refreshes, so live updates never lose your place.

const STAGES = [
  ['brief', 'Brief'], ['assets', 'Assets'], ['design', 'Design'], ['build', 'Build'],
  ['bouncer', 'Bouncer'], ['reviewer', 'Reviewer'], ['approved', 'Approved'], ['library', 'Library'],
];
const WHO = { brief: 'Sorter', assets: 'Sorter', design: 'You', build: 'Maker', bouncer: 'Reviewer · copy', reviewer: 'You', approved: 'You', library: 'Librarian' };
const SEV = { HIGH: ['bad', 'FIX'], MEDIUM: ['warn', 'CHECK'], LOW: ['plain', 'NOTE'] };
// the card's four views, in the order an email moves: what was asked, the design and why it looks like that, your review
// (the Review Desk itself), and where it ended up. The eight pipeline stages fold into them.
const TABS = [['brief', 'Brief'], ['design', 'Design'], ['review', 'Review'], ['done', 'Done']];
const TAB_OF = { brief: 'brief', assets: 'brief', design: 'design', build: 'review', bouncer: 'review', reviewer: 'review', review: 'review', approved: 'done', library: 'done', done: 'done' };
const TAB_CELLS = { brief: [0, 1], design: [2], review: [3, 4, 5], done: [6, 7] };
const LAYOUTS = [['side', 'Side panel', '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M9 3v10"/>'], ['center', 'Centered', '<rect x="2" y="3" width="12" height="10" rx="1.5"/><rect x="4.5" y="5" width="7" height="6" rx="1"/>'], ['full', 'Full width', '<rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/>']];

let X = null;
const F = { quiet: new Set(), root: null, data: null, loading: null, filter: '', card: null, rv: null, last: {}, mode: localStorage.getItem('es.flow.mode') || 'week', week: null, only: '' };
try { F.last = JSON.parse(localStorage.getItem('es.flow.last') || '{}'); } catch {}
const remember = () => { try { localStorage.setItem('es.flow.last', JSON.stringify(F.last)); } catch {} };

export function viewFlow(main, helpers) {
  X = helpers;
  main.classList.add('main-flow');
  if (!F.root) build();
  main.append(F.root);
  reload();
}
export function openFirstWaiting() {
  const all = (F.data?.brands || []).flatMap((b) => b.cards);
  const c = all.find((x) => x.cells?.[5]?.s === 'needs') || all.find((x) => x.cells?.some((y) => y.s === 'needs'));
  if (c) openCard(c, { tab: c.cells?.[5]?.s === 'needs' ? 'build' : null });
  else X.toast('Nothing is waiting on you.');
}
// open one email's card from another page (Tasks): the card only needs the helpers and the Studio's data
export function openEmail(helpers, c, data, opts = {}) {
  X = X || helpers;
  if (!F.root) build(); // the card's actions redraw the Studio board, so it must exist even when it isn't on screen
  if (!F.data && data) F.data = data;
  openCard(fresh(c), opts);
}
// the Design stage shows one email's card inside the stage (no modal): same tabs and actions, its own way out
export async function mountEmail(host, helpers, c, { tab = null, onClose = null, onStep = null } = {}) {
  X = helpers;
  if (!F.root) build();
  if (!F.data) await reload();
  if (F.card && !F.card.embed) closeCard();
  if (F.card?.embed && F.card.el.parentNode !== host) unmountEmail();
  const card = fresh({ brand: c.brand, id: c.id, title: c.fullTitle || c.title, current: 4, cells: [] });
  openCard(card, { tab, host, embed: { onClose, onStep } });
}
export function unmountEmail() {
  if (!F.card?.embed) return;
  const { el, c, tab } = F.card;
  F.last[`${c.brand}/${c.id}`] = { tab };
  remember();
  F.card = null;
  el.remove();
}
export const refreshEmbedded = () => (F.card?.embed ? reload() : null);
export const waitingCount =() => (F.data?.brands || []).flatMap((b) => b.cards).filter((c) => c.cells?.some((x) => x.s === 'needs')).length;

// ---- data ------------------------------------------------------------------------------------------------------------------
async function reload() {
  if (F.loading) return F.loading;
  F.loading = (async () => {
    try {
      F.data = await X.api('/api/canvas');
      draw();
      if (F.card) refreshCard();
    } catch (e) {
      X.toast(e.message, true);
    } finally {
      F.loading = null;
    }
  })();
  return F.loading;
}
const brandOf = (slug) => (F.data?.brands || []).find((b) => b.slug === slug) || { slug, name: slug, cards: [] };
const fresh = (c) => brandOf(c.brand).cards.find((x) => x.id === c.id) || c;
const short = (t, brand) => {
  let s = String(t || '').replace(/^\([A-Z0-9]{1,6}\)\s*\d{6}\s*\|\s*/, '');
  if (brand) s = s.replace(new RegExp(`^${brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–·:]\\s*`, 'i'), '');
  return s || t;
};
const day = (d, o = { weekday: 'short', month: 'short', day: 'numeric' }) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(undefined, o) : 'no date');
const thumbUrl = (slug, thumb, v) => (thumb ? `/thumbs/${slug}/${thumb.split('/').pop()}?v=${encodeURIComponent(v || '')}` : null);
const assetUrl = (slug, id, f) => `/assets/${slug}/${id}/${encodeURIComponent(String(f).replace(/^assets\//, ''))}`;

// ---- the board: brands stacked, a row per email ----------------------------------------------------------------------------
function build() {
  const h = X.h;
  F.list = h('div', { class: 'fl-list' });
  F.counts = h('div', { class: 'row' });
  F.weekNav = h('div', { class: 'row' });
  F.weekHead = h('div', { class: 'wk-headrow' });
  F.synced = h('span', { class: 'muted small' });
  const find = h('input', { type: 'search', class: 'fl-find', placeholder: 'Find a brand or an email…', oninput: (e) => { F.filter = e.target.value.trim().toLowerCase(); draw(); } });
  F.modeSeg = h('div', { class: 'seg' });
  F.listHead = h('div', { class: 'fl-head' }, h('span', {}, 'Send'), h('span', {}, 'Email'), STAGES.map(([, l], i) => h('span', { title: WHO[STAGES[i][0]] }, `${i + 1} · ${l}`)));
  F.root = h('div', { class: 'fl' },
    h('header', { class: 'fl-top' },
      h('div', {}, h('h1', {}, 'Pipeline'), h('p', { class: 'muted small' }, 'Your briefs by send date, synced with your boards. Hover a card for the details; click it to open.')),
      h('div', { class: 'row' }, find, F.modeSeg,
        h('button', { class: 'small', onclick: () => X.openAddBriefs(null, () => reload()) }, '＋ Add briefs'),
        h('span', { class: 'row' }, X.act('Sync boards', async () => { for (const b of F.data?.brands || []) await X.api(`/api/brands/${b.slug}/sync`, { method: 'POST' }); await reload(); X.toast('Every brief, its linked docs and its comments read again.'); }, 'small'), F.synced),
        h('button', { class: 'small primary', onclick: () => X.openExtract() }, 'Extract a brand')),
    ),
    h('div', { class: 'fl-sticky' }, h('div', { class: 'fl-bar' }, F.weekNav, F.counts), F.weekHead, F.listHead),
    F.list,
  );
  window.addEventListener('keydown', onKey);
}
const mondayOf = (d = new Date()) => { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
const addDays = (iso, n) => { const x = new Date(`${iso}T12:00:00`); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const ONLY = { '': 'All', needs: 'Waiting on you', live: 'Running', blocked: 'Blocked' };
// the search matches the email (title, subject, template) or its brand (name, code, agency)
const brandHit = (b) => !!F.filter && `${b.name} ${b.slug} ${b.code || ''} ${b.agency?.name || ''}`.toLowerCase().includes(F.filter);
const keepCard = (c) => (!F.filter || brandHit(F.data?.brands?.find((b) => b.slug === c.brand) || {}) || `${c.title} ${c.subject || ''} ${c.template || ''}`.toLowerCase().includes(F.filter)) && (!F.only || c.cells?.some((x) => x.s === F.only));
function draw() {
  const h = X.h;
  const brands = F.data?.brands || [];
  const all = brands.flatMap((b) => b.cards);
  const n = (k) => all.filter((c) => c.cells?.some((x) => x.s === k)).length;
  X.put(F.modeSeg, [['week', 'Calendar'], ['list', 'Process']].map(([k, l]) => h('button', { type: 'button', class: F.mode === k ? 'on' : '', onclick: () => { F.mode = k; try { localStorage.setItem('es.flow.mode', k); } catch {} draw(); } }, l)));
  const last = brands.map((b) => b.syncedAt).filter(Boolean).sort().slice(-1)[0];
  F.synced.textContent = last ? `synced ${X.ago(last)}` : 'not synced yet';
  X.put(F.counts, Object.entries(ONLY).map(([k, l]) => h('button', { type: 'button', class: `chipbtn${F.only === k ? ' on' : ''}${k ? ` t-${k}` : ''}`, onclick: () => { F.only = F.only === k ? '' : k; draw(); } }, l, k ? h('b', {}, ` ${n(k)}`) : null)));
  F.listHead.style.display = F.mode === 'list' ? '' : 'none';
  F.weekHead.style.display = F.mode === 'week' ? '' : 'none';
  if (F.mode === 'week') return drawWeek(brands);
  X.put(F.weekNav, h('span', { class: 'muted small' }, 'Every email walks the same eight stages, one row each.'));
  if (!brands.length) return X.put(F.list, h('div', { class: 'card empty' }, h('h2', {}, 'No brands yet'), h('p', { class: 'muted' }, 'Extract a brand from its Figma file and website, then Sync boards: every brief becomes a row here.')));
  X.put(F.list, brands.map((b) => {
    const rows = b.cards.filter(keepCard);
    const w = b.cards.filter((c) => c.cells?.some((x) => x.s === 'needs')).length;
    const r = b.cards.filter((c) => c.cells?.some((x) => x.s === 'live')).length;
    return h('section', { class: 'fl-brand' },
      h('div', { class: 'fl-brand-head' },
        h('div', {}, h('h2', {}, b.name), h('div', { class: 'muted small' }, `${b.cards.length} emails · ${b.library} approved in the library · synced ${X.ago(b.syncedAt)}`)),
        h('div', { class: 'row' }, h('button', { class: 'small ghost', title: `Add briefs to ${b.name}: a board, task or doc link, or pasted text`, onclick: () => X.openAddBriefs(b.slug, () => reload()) }, '＋ Add briefs'), w ? h('span', { class: 'pill warn' }, `${w} waiting on you`) : null, r ? h('span', { class: 'pill info' }, `${r} running`) : null, (b.errors || []).length ? h('span', { class: 'chip flag', title: b.errors.join('\n') }, `${b.errors.length} board not read`) : null)),
      rows.length ? rows.map((c) => rowEl(b, c)) : h('p', { class: 'muted small', style: { padding: '12px 0' } }, F.filter ? 'Nothing matches.' : h('span', {}, 'No briefs yet. ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); X.openAddBriefs(b.slug, () => reload()); } }, 'Add briefs'), ' by link or text, or Sync boards.')),
    );
  }));
}
function rowEl(b, c) {
  const h = X.h;
  const resume = F.last[`${c.brand}/${c.id}`];
  const el = h('div', { class: `fl-row${F.card?.c.id === c.id ? ' on' : ''}`, tabindex: '0', role: 'button', 'aria-label': `${short(c.title, b.name)}: open`, 'data-key': `${c.brand}/${c.id}` },
    h('div', { class: 'fl-date' }, h('b', {}, c.send ? new Date(`${c.send}T12:00:00`).getDate() : '—'), h('span', {}, c.send ? day(c.send, { month: 'short' }) : '')),
    h('div', { class: 'fl-title' },
      h('div', { class: 'fl-name' }, short(c.title, b.name), c.email?.version ? h('span', { class: 'chip' }, `v${c.email.version}`) : null),
      h('div', { class: 'muted small fl-sub' }, [c.subject, resume ? `Resume: ${label(resume.tab)}` : null].filter(Boolean).join(' · ') || ' ')),
    (c.cells || []).map((x, i) => cellEl(x, i, c)),
  );
  el.addEventListener('click', () => openCard(c, { from: el }));
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCard(c, { from: el }); } });
  return el;
}
const label = (k) => (STAGES.find((s) => s[0] === k) || [k, k])[1];
function cellEl(x, i, c) {
  const h = X.h;
  const icon = { done: '✓', live: '', needs: '!', blocked: '×', todo: '' }[x.s];
  const el = h('div', { class: `fl-cell s-${x.s}${i === c.current ? ' cur' : ''}`, title: [x.text, x.flag].filter(Boolean).join(' · ') || label(STAGES[i][0]) },
    h('span', { class: 'fl-dot' }, icon), x.text ? h('span', { class: 'fl-txt' }, x.text) : null, x.flag ? h('span', { class: 'fl-flag', title: x.flag }, '!') : null);
  el.addEventListener('click', (e) => { e.stopPropagation(); openCard(c, { tab: STAGES[i][0] === 'reviewer' ? 'build' : STAGES[i][0], from: el.closest('.fl-row') }); });
  return el;
}

// ---- the floating card -------------------------------------------------------------------------------------------------------
function openCard(c, { tab = null, from = null, host = null, embed = null } = {}) {
  const h = X.h;
  const key = `${c.brand}/${c.id}`;
  // the card shows the board as it is now: a brand synced more than 10 minutes ago is read again in the background
  const bs = brandOf(c.brand).syncedAt;
  if (!bs || Date.now() - new Date(bs).getTime() > 10 * 60e3) X.api(`/api/brands/${c.brand}/sync`, { method: 'POST' }).then(() => reload()).catch(() => {});
  const startTab = TAB_OF[tab || F.last[key]?.tab || STAGES[Math.max(0, c.current ?? 0)][0]] || 'brief';
  if (F.card && (!!F.card.embed === !!embed)) { F.card.c = c; F.card.tab = startTab; F.card.focus = null; F.card.v = null; F.card.compare = false; return refreshCard(true); }
  if (F.card) (F.card.embed ? unmountEmail() : closeCard());
  if (embed) {
    const panel = h('div', { class: 'fc fc-embed' }, h('div', { class: 'dz-loading' }, h('span', { class: 'spin' }), ' Opening the review…'));
    const el = h('div', { class: 'fc-wrap embed open' }, panel);
    host.replaceChildren(el);
    F.card = { el, panel, c, tab: startTab, sub: 'findings', focus: null, files: null, pinMode: false, embed, refresh: (r) => refreshCard(r) };
    return refreshCard(true);
  }
  const panel = h('div', { class: 'fc', role: 'dialog', 'aria-modal': 'true' });
  const el = h('div', { class: `fc-wrap lay-${cardLayout()}` }, h('div', { class: 'fc-back', onclick: closeCard }), panel);
  document.body.append(el);
  F.card = { el, panel, c, tab: startTab, sub: 'findings', focus: null, files: null, pinMode: false, refresh: (r) => refreshCard(r) };
  // zoom out of the row (FLIP)
  const r = from?.getBoundingClientRect();
  requestAnimationFrame(() => {
    el.classList.add('open');
    if (r && panel.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const p = panel.getBoundingClientRect();
      panel.animate([{ transform: `translate(${r.left - p.left}px, ${r.top - p.top}px) scale(${r.width / p.width}, ${r.height / p.height})`, opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.7,.2,1)' });
    }
  });
  refreshCard(true);
  draw();
}
function closeCard() {
  if (!F.card) return;
  if (F.card.embed) { const done = F.card.embed.onClose; unmountEmail(); return done && done(); }
  const { el, c, tab } = F.card;
  F.last[`${c.brand}/${c.id}`] = { tab };
  remember();
  el.classList.remove('open');
  F.card = null;
  setTimeout(() => el.remove(), 220);
  draw();
}
function onKey(e) {
  if (F.rv) {
    if (e.target.closest?.('input, textarea, select')) { if (e.key === 'Escape') e.target.blur(); return; }
    if (e.key === 'Escape') { e.preventDefault(); if (F.rv.focus) { F.rv.focus = null; refreshRv(); } else if (F.rv.pinMode) { F.rv.pinMode = false; refreshRv(); } else closeReviewer(); }
    return;
  }
  if (!F.card) return;
  if (e.target.closest?.('input, textarea, select')) { if (e.key === 'Escape') e.target.blur(); return; }
  if (e.key === 'Escape') { e.preventDefault(); closeCard(); }
  if (e.key === 'j' || e.key === 'k') step(e.key === 'j' ? 1 : -1);
  if (/^[1-4]$/.test(e.key)) { F.card.tab = TABS[Number(e.key) - 1][0]; refreshCard(true); }
}
// ↑ / ↓: the previous or next email waiting on you
function step(dir) {
  if (F.card?.embed?.onStep) return F.card.embed.onStep(dir);
  const all = (F.data?.brands || []).flatMap((b) => b.cards).filter((c) => c.cells?.some((x) => x.s === 'needs'));
  if (!all.length) return;
  const i = all.findIndex((x) => x.id === F.card.c.id && x.brand === F.card.c.brand);
  const n = all[(i + dir + all.length) % all.length];
  F.last[`${F.card.c.brand}/${F.card.c.id}`] = { tab: F.card.tab };
  openCard(n);
}
async function refreshCard(reset = false) {
  const m = F.card;
  if (!m) return;
  m.c = fresh(m.c);
  let files;
  try { files = await X.api(`/api/emails/${m.c.brand}/${m.c.id}`); } catch { files = {}; }
  try { files.sources = await X.api(`/api/emails/${m.c.brand}/${m.c.id}/sources`); } catch { files.sources = null; }
  if (F.card !== m) return;
  // live events from other emails (and repeats of this one) must not redraw an unchanged card: it made it blink
  // what you're looking at counts too (tab, version, focus, open panels): skip DOM nodes and the previous data
  const view = JSON.stringify(m, (k, v) => (['files', 'sig', 'el', 'panel', 'c'].includes(k) || (typeof Node !== 'undefined' && v instanceof Node) ? undefined : v));
  const sig = JSON.stringify([files, m.c]) + view;
  if (!reset && sig === m.sig) return;
  m.sig = sig;
  m.files = files;
  if (!m.slots) {
    m.slots = { top: X.h('div', { class: 'fc-top' }), body: X.h('div', { class: 'fc-body' }), desk: X.h('div', { class: 'fc-desk', hidden: true }), foot: X.h('div', { class: 'fc-footslot' }) };
    m.panel.replaceChildren(m.slots.top, m.slots.body, m.slots.desk, m.slots.foot);
  }
  const top = reset ? 0 : m.slots.body.scrollTop || 0;
  const v = cardView(m);
  X.put(m.slots.top, v.top);
  const desk = v.desk;
  m.slots.desk.hidden = !desk;
  m.slots.body.hidden = !!desk;
  if (desk) m.slots.body.className = 'fc-body';
  if (desk) mountDesk(m, desk); else { X.put(m.slots.body, v.body); m.slots.body.className = `fc-body${v.wide ? ' cx-host' : ''}`; m.slots.body.scrollTop = top; }
  X.put(m.slots.foot, desk ? null : v.foot);
}
// the Review Desk for this one email, in place (the same review as Design › Review): loaded once, moved by its hash after
async function mountDesk(m, id) {
  const slot = m.slots.desk;
  let f = slot.querySelector('iframe');
  if (f && f.dataset.at === id) return;
  if (f) { f.dataset.at = id; try { f.contentWindow.location.hash = id; } catch {} return; }
  X.put(slot, X.h('div', { class: 'dz-loading' }, X.h('span', { class: 'spin' }), ' Opening the review…'));
  try { await X.api('/api/stage'); } catch {} // writes the studio's emails onto the desk if this one changed
  if (F.card !== m) return;
  f = X.h('iframe', { class: 'fc-deskframe', src: `/desk/studio/index.html?embed=1&card=1#${encodeURIComponent(id)}`, title: 'Review' });
  f.dataset.at = id;
  slot.replaceChildren(f);
}
const cardLayout = () => localStorage.getItem('es.card.layout') || 'center';
function setLayout(k) {
  localStorage.setItem('es.card.layout', k);
  const el = F.card?.el;
  if (!el) return;
  el.classList.remove('lay-side', 'lay-center', 'lay-full');
  el.classList.add(`lay-${k}`);
  refreshCard();
}

function cardView(m) {
  const h = X.h;
  const c = m.c;
  const b = brandOf(c.brand);
  const f = m.files || {};
  const st = f.status || {};
  const tab = TAB_OF[m.tab] || 'brief';
  m.tab = tab;
  const go = (t, extra = {}) => { m.tab = TAB_OF[t] || t; m.focus = null; Object.assign(m, extra); F.last[`${c.brand}/${c.id}`] = { tab: m.tab }; remember(); refreshCard(true); };
  m.go = go;
  const lay = cardLayout();
  const waiting = st.state === 'in-review';
  const top = [
    h('header', { class: 'fc-head' },
      h('nav', { class: 'fc-crumbs', 'aria-label': 'Where you are' },
        h('button', { class: 'linklike', onclick: closeCard }, m.embed ? 'Design' : b.name), h('span', { class: 'sep' }, '›'), h('span', {}, short(c.title, b.name))),
      h('div', { class: 'row' },
        m.embed ? null : h('div', { class: 'fc-lay', role: 'radiogroup', 'aria-label': 'Card layout' }, LAYOUTS.map(([k, l, svg]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(lay === k), class: lay === k ? 'on' : '', title: l, onclick: () => setLayout(k), html: `<svg viewBox="0 0 16 16" aria-hidden="true">${svg}</svg>` }))),
        h('button', { class: 'small ghost', title: 'Previous email waiting on you (k)', onclick: () => step(-1) }, '↑'),
        h('button', { class: 'small ghost', title: 'Next email waiting on you (j)', onclick: () => step(1) }, '↓'),
        c.url ? h('a', { class: 'btn small ghost', href: c.url, target: '_blank', rel: 'noopener' }, 'Task ↗') : null,
        (c.also || []).map((a) => (a.url ? h('a', { class: 'btn small ghost', href: a.url, target: '_blank', rel: 'noopener' }, `${({ asana: 'Asana', clickup: 'ClickUp', monday: 'Monday' })[a.tool] || 'Board'} ↗`) : null)),
        st.figmaUrl ? h('a', { class: 'btn small ghost', href: st.figmaUrl, target: '_blank', rel: 'noopener' }, 'Figma ↗') : null,
        m.embed ? null : h('button', { class: 'small ghost', 'aria-label': 'Close (Esc)', onclick: closeCard }, '✕'))),
    h('div', { class: 'fc-title' },
      h('div', { class: 'fc-title-main' },
        h('div', { class: 'meta' }, [b.name, c.send ? `Sends ${day(c.send, { weekday: 'short', month: 'short', day: 'numeric' })}` : null, st.version ? `v${st.version}` : 'not built yet'].filter(Boolean).join(' • ')),
        h('h2', {}, short(c.title, b.name))),
      h('div', { class: 'row' }, st.copyVerdict ? X.copyPill(st) : null, waiting ? h('span', { class: 'tag warn' }, 'Waiting on you') : st.state === 'approved' ? h('span', { class: 'tag ok' }, 'Approved') : X.liveJob(c) ? h('span', { class: 'tag info' }, 'Claude is on it') : null)),
    h('div', { class: 'fc-tabs', role: 'tablist' }, TABS.map(([k, l], i) => {
      const cell = TAB_CELLS[k].map((n) => c.cells?.[n]).filter(Boolean).reduce((x, y) => worstOf(x, y), { s: 'todo' });
      const all = TAB_CELLS[k].every((n) => c.cells?.[n]?.s === 'done');
      const s = all ? 'done' : cell.s === 'done' ? 'todo' : cell.s;
      return h('button', { role: 'tab', 'aria-selected': String(k === tab), class: `fc-tab s-${s}${k === tab ? ' on' : ''}`, onclick: () => go(k), title: `${l} (${i + 1})${cell.text ? ` · ${cell.text}` : ''}` },
        h('span', { class: 'fl-dot' }, { done: '✓', needs: '!', blocked: '×', live: '', todo: i + 1 }[s]), l, k === 'review' && openCalls(f) ? h('span', { class: 'fc-count' }, openCalls(f)) : null);
    })),
  ];
  // Review: the Review Desk itself once there is a version to review; the build's progress while it is being made
  const deskable = st.version && !['queued', 'building'].includes(st.state) && ['in-review', 'with-designer', 'approved', 'delivered'].includes(st.state);
  if (tab === 'review' && deskable && !m.embed) return { top, desk: `${c.brand}.${c.id}` };
  const body = tab === 'brief' ? split(m, briefTab(m), section('Files and photos', assetsTab(m)))
    : tab === 'design' ? split(m, designSide(m))
    : tab === 'review' ? (st.version ? reviewTab(m) : split(m, buildTab(m)))
    : [approvedTab(m), libraryTab(m)];
  return { top, body, wide: tab !== 'done' && !(tab === 'review' && st.version), foot: footer(m) };
}
const openCalls = (f) => { const st = f.status || {}; if (!st.version || ['approved', 'delivered'].includes(st.state) || (st.copyVersion && st.copyVersion !== st.version)) return 0; const dec = f.decisions || []; return (f.review?.findings || []).filter((x) => x.sev !== 'INFO' && !dec.some((d) => d.finding?.title === x.title && (d.finding?.design || '') === (x.design || '') && d.version === st.version)).length; };

// design-first: the email always on the left (or the layout it starts from), the tab's work on the right
function split(m, ...side) {
  return X.h('div', { class: 'cx' }, canvasPane(m), X.h('div', { class: 'cx-side' }, side));
}
// the design, sharp and scrollable. Built: this version (or, side by side, the layout it was built from). Not built: the
// layout the studio will start from, so you see where it's going before anything runs.
function canvasPane(m) {
  const h = X.h;
  const c = m.c;
  const f = m.files || {};
  const st = f.status || {};
  const v = m.v || st.version;
  const dz = (f.dossiers || []).find((d) => d.v === v) || (f.dossiers || [])[0];
  const from = dz?.builtFrom?.[0] || (f.pick?.id ? { name: f.pick.name, nodeId: f.pick.id, fileKey: f.pick.fileKey } : null);
  const fromImg = () => {
    const el = h('img', { alt: from?.name || '', class: 'cx-img', hidden: true });
    if (from?.fileKey && from.nodeId) X.api(`/api/brands/${c.brand}/thumbs`, { method: 'POST', body: { items: [{ id: from.nodeId, fileKey: from.fileKey }] } }).then((t) => { const u = t.thumbs?.[from.nodeId]; if (u) { el.src = u; el.hidden = false; } }).catch(() => {});
    return el;
  };
  const built = !!st.version;
  const both = built && m.vsFrom && from;
  const img = built ? h('img', { class: 'cx-img', src: `/render/${c.brand}/${c.id}/v${v}.jpg`, alt: `v${v}`, onerror: (e) => { if (st.thumb && !e.target.dataset.fb) { e.target.dataset.fb = '1'; e.target.src = thumbUrl(c.brand, st.thumb, st.updatedAt); } } }) : null;
  const figmaOf = (x) => (x?.fileKey && x.nodeId ? `https://www.figma.com/design/${x.fileKey}/?node-id=${String(x.nodeId).replace(':', '-')}` : null);
  return h('div', { class: `cx-canvas${m.fit === false ? ' actual' : ''}` },
    h('div', { class: 'cx-tools' },
      built && (st.versions || []).length > 1 ? h('div', { class: 'seg' }, st.versions.map((x) => h('button', { type: 'button', class: v === x.v ? 'on' : '', onclick: () => { m.v = x.v; refreshCard(); } }, `v${x.v}`))) : h('span', { class: 'tag plain' }, built ? `v${v}` : 'Starting layout'),
      built && from ? h('button', { class: `small${m.vsFrom ? ' ink' : ''}`, title: 'Next to the approved email it was built from', onclick: () => { m.vsFrom = !m.vsFrom; refreshCard(); } }, m.vsFrom ? 'Hide the original' : '⇆ Next to the original') : null,
      h('span', { class: 'grow' }),
      h('button', { class: 'small ghost', title: m.fit === false ? 'Fit to the pane' : 'Actual size', onclick: () => { m.fit = m.fit === false; refreshCard(); } }, m.fit === false ? 'Fit' : '100%')),
    h('div', { class: `cx-stage${both ? ' two' : ''}` },
      both ? h('figure', {}, h('figcaption', {}, h('span', {}, 'Built from'), h('a', { href: figmaOf(from), target: '_blank', rel: 'noopener' }, from.name)), fromImg()) : null,
      built ? h('figure', {}, both ? h('figcaption', {}, h('span', {}, `v${v}`), h('span', {}, short(c.title, brandOf(c.brand).name))) : null, img)
        : from ? h('figure', {}, h('figcaption', {}, h('span', {}, 'Starts from'), h('a', { href: figmaOf(from), target: '_blank', rel: 'noopener' }, from.name)), fromImg())
        : h('div', { class: 'cx-empty' }, h('b', {}, 'Not designed yet'), h('span', {}, 'Pick the layout it starts from in Design, or Build and the studio picks one.'))));
}

// Design: why it looks like this (row by row: what was kept, swapped or made, and from where), then other layouts to try
const PROV = { kept: ['plain', 'Kept'], copied: ['plain', 'Kept'], substituted: ['info', 'Swapped'], swapped: ['info', 'Swapped'], inferred: ['warn', 'Made'], new: ['warn', 'Made'], brief: ['ok', 'From the brief'], remixed: ['info', 'Remixed'] };
const provOf = (p) => { const k = Object.keys(PROV).find((x) => new RegExp(x, 'i').test(p || '')); return k ? PROV[k] : ['plain', p || 'Row']; };
function designSide(m) {
  const h = X.h;
  const c = m.c;
  const f = m.files || {};
  const st = f.status || {};
  if (['queued', 'building'].includes(st.state) || X.liveJob(c)?.type === 'build') return [progressStrip(m), buildTab(m)];
  if (!st.version) return [nextBox('', 'Pick where it starts', 'The studio builds from an approved email: the matcher suggests three below. Pick one, or Build and it picks the best.'), designTab(m)];
  const v = m.v || st.version;
  const dz = (f.dossiers || []).find((d) => d.v === v) || (f.dossiers || [])[0] || {};
  const rows = (v === st.version ? f.buildRows : null) || dz.rows || [];
  const from = dz.builtFrom?.[0];
  const tally = {};
  for (const r of rows) { const [, l] = provOf(r.provenance); tally[l] = (tally[l] || 0) + 1; }
  return [
    h('section', { class: 'ui-card cx-why' },
      h('header', { class: 'card-h' }, h('span', {}, `Why v${v} looks like this`), h('span', { class: 'meta' }, Object.entries(tally).map(([l, n]) => `${n} ${l.toLowerCase()}`).join(' • '))),
      from ? h('div', { class: 'cx-from' }, h('span', { class: 'meta' }, 'Built from'), h('b', {}, from.name), h('button', { class: 'small', onclick: () => { m.vsFrom = true; refreshCard(); } }, '⇆ See them side by side')) : null,
      rows.length ? h('ol', { class: 'cx-rows' }, rows.map((r, i) => {
        const [tone, l] = provOf(r.provenance);
        return h('li', {},
          h('span', { class: 'cx-n' }, String.fromCharCode(65 + (i % 26))),
          h('div', {},
            h('div', { class: 'cx-row-top' }, h('b', {}, r.name), h('span', { class: `tag ${tone}` }, l)),
            r.note ? h('p', {}, r.note) : null,
            h('div', { class: 'meta' }, [r.from ? `from ${r.from}` : null, r.asset ? `photo: ${String(r.asset).replace(/^images\//, '')}` : null].filter(Boolean).join(' • '))));
      })) : h('p', { class: 'meta cx-pad' }, 'The maker didn’t log its rows for this version: the full note is in the dossier.'),
      dz.summary ? h('details', { class: 'cx-more' }, h('summary', {}, 'The maker’s note'), String(dz.summary).split(/\n\s*\n/).map((t) => h('p', {}, t))) : null),
    sourcesCard(m),
    h('details', { class: 'ui-card cx-alt', open: m.altOpen || null, ontoggle: (e) => (m.altOpen = e.target.open) },
      h('summary', { class: 'card-h' }, h('span', {}, 'Try another layout'), h('span', { class: 'meta' }, 'rebuilds from a different approved email')),
      h('div', { class: 'cx-pad' }, designTab(m))),
  ];
}

// ---- where it came from: the layout it borrowed, each picture with the page it was found on and the rows that show it,
// every price or offer with the page that says it ---------------------------------------------------------------------------
function sourcesCard(m) {
  const s = m.files?.sources;
  if (!s?.built) return null;
  return X.h('section', { class: 'ui-card src' }, sourcesBody(X, s, m.c.brand));
}

function footer(m) {
  const h = X.h;
  const c = m.c;
  const f = m.files || {};
  const st = f.status || {};
  const openFix = (f.decisions || []).filter((d) => !d.sent && ['fix', 'pin'].includes(d.call) && d.version === st.version).length;
  // "Leave as is" means nothing to change: a BOUNCE whose blocking lines were all left as is no longer locks Approve
  const left = (f.decisions || []).filter((d) => d.call === 'leave' && d.version === st.version);
  const blocking = (f.review?.findings || []).filter((x) => x.sev === 'HIGH');
  const allLeft = blocking.length && blocking.every((x) => left.some((d) => d.finding?.title === x.title && (d.finding?.design || '') === (x.design || '')));
  const bounce = st.copyVerdict === 'BOUNCE' && (!st.copyVersion || st.copyVersion === st.version) && !allLeft;
  const approveLock = !st.version ? 'Nothing built yet.' : st.state === 'approved' ? 'Already approved.' : bounce ? 'The Bouncer bounced this version: fix the lines or leave them as is first.' : openFix ? `${openFix} Fix it call${openFix > 1 ? 's are' : ' is'} open: send the changes, or remove them.` : null;
  const after = async (msg, then) => { X.toast(msg); await reload(); if (m === F.rv) closeReviewer(); if (F.card) { F.card.tab = then; refreshCard(true); } };
  return h('footer', { class: 'fc-foot' },
      h('span', { class: 'muted small' }, `${(f.decisions || []).filter((d) => d.version === st.version).length} decision${(f.decisions || []).filter((d) => d.version === st.version).length === 1 ? '' : 's'} on v${st.version || 1}${openFix ? ` · ${openFix} to send` : ''}`),
      h('div', { class: 'row' },

        st.handIn && st.version ? [
          st.state === 'with-designer' ? h('span', { class: 'pill' }, 'With the designer') : null,
          // something to change → back to the designer; nothing to change → the senior's final review
          openFix ? runFixes(m, openFix) : null,
          openFix
            ? h('button', { class: 'small', disabled: st.state !== 'in-review' ? '' : null, onclick: () => designerDialog(m, 'changes') }, `Send to ${st.handIn.designer || 'the designer'} instead`)
            : h('button', { class: 'small', disabled: st.state !== 'in-review' ? '' : null, title: st.seniorAt ? `Sent for senior review ${X.ago(st.seniorAt)}` : 'Nothing to change: post it for the senior’s final look', onclick: () => designerDialog(m, 'senior') }, st.seniorAt ? 'Sent for senior review ✓' : 'Send for senior review'),
          h('span', { title: approveLock || '' }, h('button', { class: `small ${approveLock ? 'locked' : 'primary'}`, onclick: () => (approveLock ? X.toast(approveLock, true) : designerDialog(m, 'approve')) }, `Approve v${st.version}`)),
        ] : null,
        !st.handIn && st.version ? runFixes(m, openFix) : null,
        !st.handIn && st.version ? h('span', { title: approveLock || '' }, X.act(`Approve v${st.version}`, async () => { if (approveLock) throw new Error(approveLock); await X.api(`/api/emails/${c.brand}/${c.id}/review`, { method: 'POST', body: { decision: 'approve' } }); await after('Approved: moving it to ✅ Approved in Figma.', 'approved'); }, approveLock ? 'locked' : 'primary')) : null),
  );
}

// back to the designer: the exact comment that goes on the task, and where the task moves, before anything is posted
function designerDialog(m, verdict) {
  const h = X.h;
  const c = m.c;
  const st = m.files?.status || {};
  const note = h('textarea', { rows: 3, placeholder: verdict === 'approve' ? 'A note for the designer (optional)' : verdict === 'senior' ? 'A note for the senior reviewer (optional)' : 'Anything to add to your Fix it calls and pins (optional when you have some)', 'aria-label': 'Note' });
  const pre = h('pre', {}, '…');
  const where = h('p', { class: 'small muted' }, '');
  let last = null;
  const preview = async () => {
    try {
      const r = await X.api(`/api/emails/${c.brand}/${c.id}/to-designer`, { method: 'POST', body: { verdict, note: note.value, preview: true } });
      last = r;
      pre.textContent = r.text;
      where.textContent = `Posts this as ${r.tool === 'monday' ? 'an update on the Monday item' : `a comment on the ${r.tool === 'asana' ? 'Asana' : 'ClickUp'} task`}${r.tool === 'asana' ? '' : ` and moves it to “${r.status}”`}.`;
    } catch (e) { pre.textContent = e.message; last = null; }
  };
  let t = null;
  note.addEventListener('input', () => { clearTimeout(t); t = setTimeout(preview, 300); });
  const close = () => el.remove();
  const send = X.act(verdict === 'approve' ? 'Approve and post' : verdict === 'senior' ? 'Send for senior review' : 'Post changes', async () => {
    if (!last) throw new Error(pre.textContent || 'Nothing to send.');
    await X.api(`/api/emails/${c.brand}/${c.id}/to-designer`, { method: 'POST', body: { verdict, note: note.value } });
    close();
    X.toast(verdict === 'approve' ? 'Approved: posted on the task.' : verdict === 'senior' ? 'Sent for senior review: Approve stays here for the final OK.' : `Sent to ${st.handIn?.designer || 'the designer'}: it comes back here when they hand it in again.`);
    await reload();
    refreshCard(true);
  }, 'primary');
  const panel = h('div', { class: 'cv-panel rx-designer', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Send to the designer' },
    h('h3', {}, verdict === 'approve' ? `Approve v${st.version}` : verdict === 'senior' ? `Send v${st.version} for senior review` : `Send changes to ${st.handIn?.designer || 'the designer'}`),
    note, h('div', { class: 'small muted' }, 'What gets posted:'), pre, where,
    h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, h('button', { class: 'ghost', onclick: close }, 'Cancel'), send));
  const el = h('div', { class: 'cv-modal' }, h('div', { class: 'cv-backdrop', onclick: close }), panel);
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('open'));
  note.focus();
  preview();
}

// a source chip: where a fact came from (hover = the exact words, click = open)
function src(label2, { href = null, words = null } = {}) {
  const h = X.h;
  return href ? h('a', { class: 'src', href, target: '_blank', rel: 'noopener', title: words || label2 }, label2) : h('span', { class: 'src', title: words || label2 }, label2);
}
const section = (title, ...kids) => X.h('section', { class: 'fc-sec' }, X.h('h3', {}, title), kids);
const nextBox = (tone, title, text, ...actions) => X.h('div', { class: `cv-next ${tone || ''}` }, X.h('div', {}, X.h('h3', {}, title), text ? X.h('p', { class: 'small' }, text) : null), actions.length ? X.h('div', { class: 'row' }, actions) : null);

// ---- a copy difference, shown as the words that changed (not the whole paragraph) ------------------------------------------
// diff = the Bouncer's word diff [{op: equal|replace|delete|insert, brief, design}]. Each change is shown with up to 6 words
// of the text around it; long equal stretches collapse to "…".
const CTX = 6;
function diffSummary(diff) {
  const ch = (diff || []).filter((d) => d.op !== 'equal');
  if (!ch.length) return null;
  const q = (t) => `“${String(t).length > 40 ? `${String(t).slice(0, 40)}…` : t}”`;
  const one = (d) => (d.op === 'insert' ? `adds ${q(d.design)}` : d.op === 'delete' ? `leaves out ${q(d.brief)}` : `has ${q(d.design)} where the brief says ${q(d.brief)}`);
  return `The email ${ch.slice(0, 2).map(one).join(', and ')}${ch.length > 2 ? `, and ${ch.length - 2} more change${ch.length > 3 ? 's' : ''}` : ''}.`;
}
function diffView(diff) {
  const h = X.h;
  if (!(diff || []).some((d) => d.op !== 'equal')) return null;
  const words = (t) => String(t || '').split(/\s+/).filter(Boolean);
  const parts = [];
  diff.forEach((d, i) => {
    if (d.op === 'equal') {
      const w = words(d.design || d.brief);
      const before = i > 0, after = i < diff.length - 1;
      if (before && after && w.length > CTX * 2) parts.push(h('span', {}, `${w.slice(0, CTX).join(' ')} `), h('span', { class: 'dv-gap' }, ' … '), h('span', {}, ` ${w.slice(-CTX).join(' ')}`));
      else if (!before && after) parts.push(w.length > CTX ? h('span', { class: 'dv-gap' }, '… ') : null, h('span', {}, w.slice(-CTX).join(' ')));
      else if (before && !after) parts.push(h('span', {}, w.slice(0, CTX).join(' ')), w.length > CTX ? h('span', { class: 'dv-gap' }, ' …') : null);
      else parts.push(h('span', {}, w.join(' ')));
      return;
    }
    if (d.brief) parts.push(' ', h('del', { title: 'In the brief, not in the email' }, d.brief));
    if (d.design) parts.push(' ', h('ins', { title: 'In the email, not in the brief' }, d.design));
    parts.push(' ');
  });
  return h('div', { class: 'dv' }, h('div', { class: 'dv-legend small muted' }, h('ins', {}, 'in the email'), ' ', h('del', {}, 'in the brief')), h('p', { class: 'dv-text' }, parts));
}

// ---- ▶ Run fixes: the Maker makes the next version from this version's Fix it calls and pins -----------------------------
function runFixes(m, n) {
  const c = m.c;
  const st = m.files?.status || {};
  const next = (st.version || 1) + 1;
  if (!n) return X.h('button', { class: 'small', disabled: '', title: 'Mark a call Fix it (or pin an edit) first' }, `▶ Run fixes → v${next}`);
  return X.act(`▶ Run ${n} fix${n > 1 ? 'es' : ''} → v${next}`, async () => {
    await X.api(`/api/emails/${c.brand}/${c.id}/send-changes`, { method: 'POST', body: {} });
    X.toast(`Making v${next}: you can follow it on this card. The Bouncer checks it again after.`);
    await reload();
    refreshCard(true);
  }, 'small primary');
}
// what the studio is doing on this email right now, kept fresh while it runs
function progressStrip(m) {
  const h = X.h;
  const c = m.c;
  const box = h('div', { class: 'rx-run' });
  const paint = () => {
    const j = X.liveJob(c);
    if (!j) { box.style.display = 'none'; return false; }
    box.style.display = '';
    X.put(box,
      h('div', { class: 'row spread' }, h('b', {}, j.state === 'running' ? `${j.title}` : `Queued · ${j.title}`), h('span', { class: 'small muted' }, j.state === 'running' ? (j.startedAt ? `started ${X.ago(j.startedAt)}` : '') : `${j.ahead} job${j.ahead === 1 ? '' : 's'} ahead`)),
      j.state === 'running' ? h('div', { class: 'small' }, h('span', { class: 'spin' }), ` ${j.step}`) : h('div', { class: 'small muted' }, 'Starts as soon as the studio is free.'),
      j.steps?.length ? h('ol', { class: 'rx-run-steps small' }, j.steps.map((s) => h('li', { class: s.status || '' }, s.label))) : null);
    return true;
  };
  paint();
  // when the job ends, show the new version once (the live list can lag a beat: never loop on it)
  let ended = false;
  const t = setInterval(() => { if (!box.isConnected) { clearInterval(t); return; } const was = box.style.display !== 'none'; const now = paint(); if (was && !now && !ended) { ended = true; clearInterval(t); reload().then(() => refreshCard()); } }, 1500);
  return box;
}

// ---- 1 · Brief ----------------------------------------------------------------------------------------------------------------
// where each brief line stands on the design (the Bouncer's read)
const LINE = { PRESENT: ['ok', 'On the design'], MATCH: ['ok', 'On the design'], PARTIAL: ['warn', 'Partly'], PATCHED: ['info', 'Patched'], ACCEPTED: ['info', 'Accepted'], SOURCED: ['info', 'Sourced'], ALTERED: ['bad', 'Altered'], MISSING: ['bad', 'Missing'], NOT_IN_BRIEF: ['warn', 'Not in brief'] };
function briefTab(m) {
  const h = X.h;
  const c = m.c;
  const f = m.files || {};
  const task = f.task || {};
  const docs = c.docs || [];
  const comments = f.comments?.comments || [];
  const rep = f.reportFull;
  const row = (k, v, s) => (v ? [h('dt', {}, k), h('dd', {}, v, ' ', s)] : null);
  const BY_HAND = { text: 'Pasted text', doc: 'Added from a doc', task: 'Added from a task link', split: 'Split from a plan' };
  // a function: one element can only sit in one place (it's shown next to several rows)
  const fromTask = () => c.byHand ? src(BY_HAND[c.source] || 'Added by hand', c.url ? { href: c.url } : {}) : src(task.name ? 'Board task' : 'task', { href: c.url });
  const fromDoc = docs.find((d) => !d.error);
  const fitting = c.job?.type === 'fit';
  const fitBtn = (label, cls = 'small primary') => X.act(label, async () => {
    await X.api(`/api/brands/${c.brand}/briefs/${encodeURIComponent(c.id)}/fit`, { method: 'POST', body: {} });
    X.toast(c.plan > 1 ? 'Splitting the plan into one studio brief per email. The new cards appear when it’s done.' : 'Fitting it to the studio brief: about a minute. The copy stays word for word.');
    await reload();
    refreshCard(true);
  }, cls);
  const again = X.act('Read it again', async () => { await X.api(`/api/brands/${c.brand}/sync`, { method: 'POST' }); await reload(); refreshCard(true); }, 'small');
  const tplBtn = X.h('button', { class: 'small ghost', onclick: () => X.openBriefTemplate() }, 'Brief vault');
  // the owner can build a flagged brief anyway: the flags stay as warnings, the Bouncer still checks the copy
  const anywayBtn = X.act('Build anyway', async () => { await X.api(`/api/brands/${c.brand}/briefs/${encodeURIComponent(c.id)}/accept`, { method: 'POST' }); X.toast('Building anyway: the flags stay as warnings.'); await reload(); refreshCard(true); }, 'small');
  const undoAnyway = c.accepted && !c.email?.version ? X.act('Undo build anyway', async () => { await X.api(`/api/brands/${c.brand}/briefs/${encodeURIComponent(c.id)}/accept`, { method: 'DELETE' }); await reload(); refreshCard(true); }, 'small ghost') : null;
  const unlinked = (c.flags || []).some((f) => /^products not linked/.test(f));
  const editable = c.byHand && ['text', 'split'].includes(c.source);
  const fixWhere = editable ? 'Edit the brief here,' : c.byHand ? 'Fix the task or doc it came from and Read it again,' : 'Fix it in the task on your board (or the doc linked in it) and Read it again,';
  // a brief that lives only in the studio (pasted, or split from a plan) is edited here
  const editBox = h('div', {});
  const openEdit = async () => {
    const r = await X.api(`/api/brands/${c.brand}/briefs/${encodeURIComponent(c.id)}`);
    const ta = h('textarea', { style: { minHeight: '320px', fontFamily: 'var(--mono, ui-monospace, Menlo, monospace)', fontSize: '12.5px', width: '100%' } });
    ta.value = r.editText || '';
    X.put(editBox, section('Edit the brief',
      h('p', { class: 'small muted' }, r.fitted ? 'This is the studio brief the fit made. Fill in what’s missing (copy word for word, as it should appear in the email) and save: it becomes the brief.' : 'Fill in what’s missing and save. Copy is used word for word.'),
      ta,
      h('div', { class: 'row' },
        X.act('Save', async () => { await X.api(`/api/brands/${c.brand}/briefs/${encodeURIComponent(c.id)}`, { method: 'PUT', body: { notes: ta.value } }); X.toast('Saved and read again.'); await reload(); refreshCard(true); }, 'small primary'),
        h('button', { class: 'small ghost', onclick: () => X.put(editBox) }, 'Cancel'),
        h('button', { class: 'small ghost', onclick: () => X.openBriefTemplate() }, 'Brief vault'))));
    ta.focus();
  };
  const editBtn = editable && !c.email?.version ? h('button', { class: `small${c.cells?.[0]?.s === 'blocked' ? ' primary' : ''}`, onclick: () => openEdit().catch((e) => X.toast(e.message)) }, 'Edit the brief') : null;
  // the fitted studio brief, with what the fit found missing and the questions to ask the client
  const fittedBox = h('pre', { class: 'brief-fitted' }, 'Opening…');
  const fitInfo = h('div', {});
  if (c.fitted || c.source === 'split') X.api(`/api/brands/${c.brand}/briefs/${encodeURIComponent(c.id)}/fitted`).then((r) => {
    if (r.text) fittedBox.textContent = r.text;
    const q = r.questions || [];
    X.put(fitInfo, r.vault ? h('p', { class: 'small', style: { margin: '0 0 12px' } }, 'Matched to the vault template ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); X.openBriefTemplate(r.vault); } }, r.vault.split('/').pop().replace(/-/g, ' ')), ': the client can use it next time.') : null, (r.missing || []).length || q.length ? section('Missing from the brief',
      (r.missing || []).length ? h('div', { class: 'row' }, r.missing.map((x) => h('span', { class: 'chip flag' }, x))) : null,
      q.length ? h('div', {}, h('p', { class: 'small muted', style: { margin: '10px 0 4px' } }, 'To ask the client:'), h('ol', { class: 'small' }, q.map((x) => h('li', {}, x))),
        h('button', { class: 'small', onclick: async () => { try { await navigator.clipboard.writeText(q.map((x, k) => `${k + 1}. ${x}`).join('\n')); X.toast('Copied: the studio never sends it, paste it yourself.'); } catch { X.toast('Select the questions and copy them.'); } } }, 'Copy the questions')) : null) : null);
  }).catch(() => {});
  const fittedSec = c.fitted ? h('details', { class: 'fc-sec' },
    h('summary', {}, h('b', {}, 'The studio brief (fitted)'), ' ', h('span', { class: 'muted small' }, `· ${X.ago(c.fitted.at)}`)),
    h('p', { class: 'small muted' }, 'The client’s brief, re-laid into the studio’s labels by AI with the copy word for word. The client’s original stays the source: the Bouncer checks against it.'),
    fittedBox,
    h('div', { class: 'row' }, fitBtn('Fit again', 'small'), X.act('Undo fit', async () => { await X.api(`/api/brands/${c.brand}/briefs/${encodeURIComponent(c.id)}/fitted`, { method: 'DELETE' }); await reload(); refreshCard(true); }, 'small ghost'))) : null;
  return [
    fitting ? nextBox('info', 'Fitting it to the studio brief', c.job.now || 'Reading the brief as written…') : null,
    !fitting && c.plan > 1 && !c.email?.version ? nextBox('bad', `A plan of ${c.plan} emails`, 'This holds several emails. Fit it and the studio splits it into one studio brief per email (copy word for word), each its own card.', fitBtn(`Split into ${c.plan} briefs`), tplBtn)
      : !fitting && c.cells?.[0]?.s === 'blocked' ? nextBox('bad', 'The brief isn’t ready', `${c.cells[0].text}. ${fixWhere} let the studio fit it to the studio brief (about a minute, copy word for word${unlinked ? ', and it looks up the product links on the website' : ''}), or build anyway.`, editable ? editBtn : null, fitBtn(c.fitted ? 'Fit again' : 'Fit to the studio brief', editable ? 'small' : 'small primary'), editable ? null : again, anywayBtn, tplBtn)
      : !fitting && unlinked && !c.email?.version ? nextBox('warn', 'Products are named but not linked', `${fixWhere} paste each product page under ## Products, or Fit again and the studio looks them up on the website. The build doesn’t wait for this: it’s a warning.`, editable ? editBtn : null, fitBtn('Fit again', 'small'), undoAnyway)
      : null,
    c.fitted?.stale ? nextBox('warn', 'The brief changed after it was fitted', 'The client edited the original. Fit it again so the studio brief matches.', fitBtn('Fit again')) : null,
    section('Where this came from',
      h('div', { class: 'row' }, fromTask(), docs.map((d) => (d.error ? h('span', { class: 'chip flag', title: d.error }, 'Doc not opened') : src(`Doc: ${d.name || 'linked doc'}`, { href: d.url }))), c.fitted ? h('span', { class: 'chip' }, 'Fitted to the studio brief') : null, src(`${comments.length} comment${comments.length === 1 ? '' : 's'}`), (f.pasted || []).length ? src(`${f.pasted.length} pasted`) : null,
        c.cells?.[0]?.s !== 'blocked' ? editBtn : null,
        c.byHand && !c.email?.version ? X.act('Remove', async () => { if (!confirm('Remove this brief from the studio? (Nothing changes on any board or doc.)')) return; await X.api(`/api/brands/${c.brand}/briefs/${encodeURIComponent(c.id)}`, { method: 'DELETE' }); closeCard(); await reload(); }, 'small ghost') : null)),
    editBox,
    fitInfo,
    fittedSec,
    section('The brief, as read',
      h('dl', { class: 'cv-dl' }, row('Subject', c.subject, fromDoc ? src(fromDoc.name || 'doc') : fromTask()), row('Preview', c.preview, fromDoc ? src(fromDoc.name || 'doc') : fromTask()), row('Send', c.send ? day(c.send, { weekday: 'long', month: 'long', day: 'numeric' }) : null, fromDoc ? src('doc') : fromTask()), c.due && c.due !== c.send ? row('Design due', day(c.due), fromTask()) : null, row('Template', c.template, fromDoc ? src('doc') : fromTask()), row('Products', c.products ? `${c.products} linked` : null, src('product pages')))),
    (task.flags || c.flags || []).length ? h('div', { class: 'row', style: { margin: '-6px 0 16px' } }, (task.flags || c.flags).map((x) => h('span', { class: 'chip flag' }, x))) : null,
    rep ? section('Copy lines (literal)', h('ol', { class: 'fc-lines' }, rep.brief_lines.map((l) => h('li', { class: `bl-${l.status}` }, h('div', { class: 'fc-line-top' }, h('span', { class: 'muted small' }, `${l.id} · ${l.section}${l.label ? ` · ${l.label}` : ''}`), LINE[l.status] ? h('span', { class: `tag ${LINE[l.status][0]}` }, LINE[l.status][1]) : null), h('div', {}, l.text))))) : h('p', { class: 'muted small' }, 'The copy lines are read word for word when the Bouncer first runs.'),
  ];
}

// ---- 2 · Assets ---------------------------------------------------------------------------------------------------------------
function assetsTab(m) {
  const h = X.h;
  const c = m.c;
  const f = m.files || {};
  const a = f.assets;
  const imgs = f.images || [];
  const used = {};
  for (const r of f.buildRows || []) for (const x of String(r.asset || r.image || '').split(/[;,]/)) { const k = (x.match(/(assets|images)\/[^()]+?\.(?:jpe?g|png|webp|gif)/i) || [])[0]; if (k) (used[k.trim()] ||= []).push(r.name); }
  const tile = (x, url, from) => h('div', { class: `asset${x.file ? '' : ' missing'}` },
    x.file && (x.kind === 'image' || /\.(jpe?g|png|webp|gif)$/i.test(x.file)) ? h('a', { href: url, target: '_blank', rel: 'noopener', class: 'asset-img', style: { backgroundImage: `url("${url}")` }, title: x.name || x.file }) : h('a', { class: 'asset-img doc', href: x.file ? url : x.view || '#', target: '_blank', rel: 'noopener' }, x.file ? String(x.kind || 'file').toUpperCase() : '!'),
    h('div', { class: 'small asset-name', title: x.name || x.product }, x.name || x.product || x.file),
    h('div', { class: 'row' },
      used[x.file] ? h('span', { class: 'pill ok', title: used[x.file].join(', ') }, `used · ${used[x.file].length} row${used[x.file].length > 1 ? 's' : ''}`) : x.file && (f.status?.version) ? h('span', { class: 'chip' }, 'not used') : null,
      x.ai ? h('span', { class: 'chip flag' }, 'AI: client OK?') : null,
      !x.file ? h('span', { class: 'chip flag', title: x.error || '' }, 'not downloaded') : null,
      from ? h('span', { class: 'chip' }, from) : null));
  const groups = a ? [
    ['Task attachments', a.assets.filter((x) => x.from === 'task')],
    ['Linked tasks and other boards', a.assets.filter((x) => /linked|other board/.test(x.from))],
    ['In the brief or its doc', a.assets.filter((x) => /in the brief/.test(x.from))],
    ['Added by you', a.assets.filter((x) => x.from === 'you')],
  ].filter((g) => g[1].length) : [];
  const drop = h('label', { class: 'fc-drop' }, h('input', { type: 'file', multiple: true, accept: 'image/*,.pdf', onchange: async (e) => {
    for (const file of e.target.files) {
      const data = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(file); });
      await X.api(`/api/emails/${c.brand}/${c.id}/assets/add`, { method: 'POST', body: { name: file.name, data } });
    }
    X.toast('Added: the next build uses it.');
    m.refresh();
  } }), 'Drop a file here, or click to add one');
  return [
    !a ? nextBox('', 'Not pulled yet', 'Every file the client attached (task, linked tasks, other boards, images in the brief) is pulled before the build. Pull them now to check.', X.act('Pull every asset now', async () => { await X.api(`/api/emails/${c.brand}/${c.id}/assets`, { method: 'POST' }); m.refresh(); }, 'small primary'))
      : a.failed || (a.ai || []).length ? nextBox('warn', `${a.failed ? `${a.failed} not downloaded` : ''}${a.failed && a.ai.length ? ' · ' : ''}${a.ai.length ? `${a.ai.length} AI-generated` : ''}`, 'The build goes on; these stay flagged here and in the Reviewer until they are fixed or not needed.', X.act('Pull again', async () => { await X.api(`/api/emails/${c.brand}/${c.id}/assets`, { method: 'POST' }); m.refresh(); }, 'small'))
        : null,
    a ? h('div', { class: 'row', style: { marginBottom: '14px' } }, h('span', { class: 'pill ok' }, `${a.saved} pulled`), a.failed ? h('span', { class: 'pill bad' }, `${a.failed} missing`) : null, imgs.length ? h('span', { class: 'pill info' }, `${imgs.filter((x) => x.file).length} product photos`) : null, h('span', { class: 'muted small' }, `pulled ${X.ago(a.at)}`), X.act('Pull again', async () => { await X.api(`/api/emails/${c.brand}/${c.id}/assets`, { method: 'POST' }); m.refresh(); }, 'small ghost')) : null,
    groups.map(([t, list]) => section(t, h('div', { class: 'assets' }, list.map((x) => tile(x, x.file ? assetUrl(c.brand, c.id, x.forFigma || x.file) : null, x.from !== 'task' ? x.from : null))))),
    imgs.length ? section('Products from the site', h('div', { class: 'assets' }, imgs.filter((x) => x.file).slice(0, 18).map((x) => tile({ ...x, name: `${x.product}${x.variant ? ` · ${x.variant}` : ''}`, kind: 'image' }, `/email-file/${c.brand}/${c.id}/${encodeURIComponent(x.file)}`, x.forThisVariant ? 'linked colour' : null)))) : null,
    drop,
  ];
}

// ---- 3 · Design ---------------------------------------------------------------------------------------------------------------
// Which approved email this one is built from. It runs by itself: the studio looks through the brand's Figma files
// (its page and every source), then suggests three for this brief. If it finds nothing, paste where the designs are.
const DZ = { indexed: {}, suggested: {} };
function designTab(m) {
  const h = X.h;
  const c = m.c;
  const b = brandOf(c.brand);
  const f = m.files || {};
  const st = f.status || {};
  const sugg = f.suggestions?.suggestions || [];
  const box = h('div', { class: 'dz' });
  m.dz ||= {};
  const pick = async (p) => {
    await X.api(`/api/emails/${c.brand}/${c.id}/pick`, { method: 'POST', body: p });
    X.toast(`Building from “${p.name}”. Press Build when you’re ready.`);
    await reload();
    m.refresh();
  };
  const adopt = async (e) => {
    const r = await X.api(`/api/emails/${c.brand}/${c.id}/adopt`, { method: 'POST', body: { id: e.id, name: e.name, fileKey: e.fileKey } });
    X.toast(`“${e.name}” is v${r.version}. The Bouncer is checking it.`);
    await reload();
    m.go('build');
  };
  const thumbs = (grid, list) => {
    // in batches of 4, so the first previews show in seconds (Figma renders each on request; cached after)
    const items = list.filter((e) => e.fileKey).slice(0, 12).map((e) => ({ id: e.id, fileKey: e.fileKey }));
    (async () => {
      for (let i = 0; i < items.length; i += 4) {
        if (!grid.isConnected && i) return;
        try {
          const t = await X.api(`/api/brands/${c.brand}/thumbs`, { method: 'POST', body: { items: items.slice(i, i + 4) } });
          for (const [id, url] of Object.entries(t.thumbs || {})) { const el = grid.querySelector(`[data-id="${CSS.escape(id)}"]`); if (el) { el.style.backgroundImage = `url(${url})`; el.textContent = ''; } }
        } catch {}
      }
    })();
  };
  const tile = (e, why = null, n = null) => h('div', { class: 'cv-res' },
    h('div', { class: 'cv-res-thumb', 'data-id': e.id }, '✉'),
    h('div', { class: 'cv-res-name small' }, n ? h('span', { class: 'dz-n' }, n) : null, e.name),
    why ? h('div', { class: 'small muted' }, why) : h('div', { class: 'muted small' }, [e.date, e.rowCount ? `${e.rowCount} rows` : null].filter(Boolean).join(' · ')),
    h('div', { class: 'row' }, X.act('Build from this', () => pick({ id: e.id, name: e.name, fileKey: e.fileKey, why: why || undefined }), 'small primary'),
      X.act('This is the email', () => adopt(e), 'small ghost'),
      e.fileKey ? h('a', { class: 'btn small ghost', href: `https://www.figma.com/design/${e.fileKey}/?node-id=${String(e.id).replace(':', '-')}`, target: '_blank', rel: 'noopener' }, 'Figma ↗') : null));

  // paste where the designs are: a Figma file, page, section or one email → fetched now, remembered for the brand
  const pasteBox = (lead) => {
    const input = h('input', { type: 'url', placeholder: 'Paste a Figma link: the file, a page, or one email', value: m.dz.link || '', oninput: (e) => (m.dz.link = e.target.value) });
    const out = h('div', { class: 'dz-out' });
    const go = X.act('Fetch', async () => {
      const link = input.value.trim();
      if (!link) { input.focus(); return; }
      X.put(out, h('p', { class: 'small muted' }, h('span', { class: 'spin' }), ' Reading it in Figma…'));
      let r;
      try { r = await X.api(`/api/brands/${c.brand}/library/index`, { method: 'POST', body: { link } }); } catch (e) { X.put(out, h('p', { class: 'small bad-text' }, e.message)); return; }
      const rep = r.report?.[0] || {};
      if (rep.error || rep.note || !r.emails?.length) { X.put(out, h('p', { class: 'small bad-text' }, rep.error || rep.note || `No emails in “${rep.place || 'that link'}”. Emails are frames about 600 wide.`)); return; }
      DZ.indexed[c.brand] = true;
      if (r.emails.length === 1) {
        X.put(out, h('p', { class: 'small' }, '✓ Found it.'), h('div', { class: 'cv-results' }, tile(r.emails[0])));
        thumbs(out, r.emails);
        return;
      }
      const list = r.emails.slice().sort((x, y) => String(y.date || '').localeCompare(String(x.date || ''))).slice(0, 12);
      const grid = h('div', { class: 'cv-results' }, list.map((e) => tile(e)));
      X.put(out, h('p', { class: 'small' }, `✓ ${r.emails.length} emails in “${rep.place}”${r.added ? ` · ${r.added} new, saved to ${b.name}’s library` : ''}. Newest first:`), grid);
      thumbs(grid, list);
      m.dz.lib = null;
    }, 'small primary');
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go.click(); } });
    return h('div', { class: 'dz-paste' }, lead ? h('p', { class: 'small' }, lead) : null, h('div', { class: 'row' }, input, go), out);
  };

  const render = async () => {
    if (c.precedent || f.pick) {
      const p = f.pick || (st.match?.chosen ? { ...st.match.chosen, why: (st.match.chosen.why || []).join(' · ') } : { name: c.precedent });
      const grid = h('div', { class: 'cv-results dz-one' }, h('div', { class: 'cv-res' }, h('div', { class: 'cv-res-thumb', 'data-id': p.id || '' }, '✉')));
      if (p.id && p.fileKey) thumbs(grid, [p]);
      X.put(box, h('div', { class: 'dz-picked' }, grid, h('div', {},
        h('div', { class: 'muted small' }, 'Built from'), h('h3', {}, p.name), f.pick ? src('you picked it', { words: f.pick.why }) : st.match?.chosen ? src(st.match.chosen.brand && st.match.chosen.brand !== c.brand ? `matcher · from ${st.match.chosen.brandName}` : 'matcher') : src('week plan'),
        p.why ? h('p', { class: 'small muted' }, p.why) : null,
        h('p', { class: 'small muted' }, 'The maker reuses its rows and swaps in this brief’s copy, the task’s files and the products’ photos.'),
        st.adopted ? h('p', { class: 'small' }, `✓ Used as this email (v${(st.versions || []).find((v) => v.job === 'adopt')?.v || 1}): it was already designed.`) : null,
        h('div', { class: 'row' }, !st.version && p.id ? X.act('Use it as this email', () => adopt({ id: p.id, name: p.name, fileKey: p.fileKey }), 'small primary') : null,
          h('button', { class: 'small ghost', onclick: () => { m.dz.change = !m.dz.change; m.refresh(); } }, m.dz.change ? 'Keep it' : 'Choose another'), p.id && p.fileKey ? h('a', { class: 'btn small ghost', href: `https://www.figma.com/design/${p.fileKey}/?node-id=${String(p.id).replace(':', '-')}`, target: '_blank', rel: 'noopener' }, 'Figma ↗') : null))));
      if (!m.dz.change) return;
    }
    // 0 · the matcher (code, no AI): the closest designs in the whole studio, every brand, with reasons
    const mt = m.dz.match || (m.dz.match = await X.api(`/api/brands/${c.brand}/layouts/${encodeURIComponent(c.id)}`).catch(() => null));
    const matched = (mt?.candidates || []).map((x) => ({ ...x, why: [x.brandName && x.brand !== c.brand ? `from ${x.brandName}` : null, ...(x.why || [])].filter(Boolean).join(' · ') }));
    // 1 · the brand's library; indexed from its Figma files the first time (no AI)
    let lib = m.dz.lib || (await X.api(`/api/brands/${c.brand}/library?q=`).catch(() => ({ total: 0, results: [] })));
    if (!lib.total && !DZ.indexed[c.brand]) {
      X.put(box, nextBox('', `Looking through ${b.name}’s Figma files…`, 'Every email frame on the brand’s page and its other sources. Takes a few seconds.'), h('p', { class: 'small muted' }, h('span', { class: 'spin' }), ' Reading Figma'));
      DZ.indexed[c.brand] = true;
      try { m.dz.indexRes = await X.api(`/api/brands/${c.brand}/library/index`, { method: 'POST', body: {} }); } catch (e) { m.dz.indexRes = { error: e.message }; }
      lib = await X.api(`/api/brands/${c.brand}/library?q=`).catch(() => ({ total: 0, results: [] }));
    }
    m.dz.lib = lib;
    const where = (m.dz.indexRes?.report || []).map((r) => r.error ? `${r.file || r.fileKey}: ${r.error}` : `${r.place} (${r.emails})`).join(' · ');
    if (!lib.total && !matched.length) {
      X.put(box, nextBox('warn', `No approved emails found for ${b.name}`, m.dz.indexRes?.error || (where ? `Looked in: ${where}.` : `${b.name} has no Figma file yet.`) + ' Paste where its designs are and the studio reads them now.'),
        pasteBox(null));
      return;
    }
    // 2 · three suggestions for this brief, started by itself once (AI, about a minute)
    const thinking = st.suggestState === 'thinking' || c.job?.type === 'suggest';
    const stale = !sugg.length && (!st.suggestState || (lib.indexedAt && String(f.suggestions?.at || '') < lib.indexedAt));
    if (false && stale && !thinking && !DZ.suggested[c.id]) {
      DZ.suggested[c.id] = true;
      X.api('/api/jobs', { method: 'POST', body: { type: 'suggest', brand: c.brand, target: c.id, title: `Suggest designs · ${short(c.title, b.name)}` } }).then(() => reload()).catch(() => {});
    }
    const words = (x) => String(x || '').toLowerCase().replace(/\([^)]*\)|\d{6}|[^a-z ]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && w !== brandOf(c.brand).name.toLowerCase());
    const mine = new Set(words(short(c.title, b.name)));
    const twin = !st.version && lib.results.find((e) => e.date && e.date === c.send && words(e.name).filter((w) => mine.has(w)).length >= Math.min(2, mine.size));
    const twinBox = twin ? nextBox('ok', 'This email may already be designed', `“${twin.name}” is in Figma with the same send date and name. Use it as this email (the Bouncer checks it against the brief), or build a new one from a design below.`, X.act('Use it as this email', () => adopt(twin), 'small primary'), twin.fileKey ? h('a', { class: 'btn small ghost', href: `https://www.figma.com/design/${twin.fileKey}/?node-id=${String(twin.id).replace(':', '-')}`, target: '_blank', rel: 'noopener' }, 'Figma ↗') : null) : null;
    const sgrid = h('div', { class: 'cv-results' }, sugg.map((s, n) => tile(s, s.why, n + 1)));
    if (sugg.length) thumbs(sgrid, sugg);
    const mgrid = h('div', { class: 'cv-results' }, matched.map((s, n) => tile(s, s.why, n + 1)));
    if (matched.length) thumbs(mgrid, matched);
    const askAi = X.act(sugg.length ? 'Ask the lead again' : 'Ask the lead to choose (AI, ~1 min)', async () => { await X.api('/api/jobs', { method: 'POST', body: { type: 'suggest', brand: c.brand, target: c.id, title: `Suggest designs · ${short(c.title, b.name)}` } }); X.toast('The studio lead is reading the brief.'); reload(); }, 'small ghost');
    const latest = lib.results.slice(0, 8);
    const lgrid = h('div', { class: 'cv-results' }, latest.map((e) => tile(e)));
    thumbs(lgrid, latest);
    X.put(box,
      twinBox,
      matched.length ? section(`Matched for this brief · best of ${mt.pool} designs across ${mt.brands} brand${mt.brands > 1 ? 's' : ''}`, mgrid, h('p', { class: 'small muted' }, 'Picked by code from every brand you’ve designed: same kind of email, product count, language, and layouts not used lately. A build always starts from #1 unless you choose another.'), h('div', { class: 'row' }, askAi)) : null,
      sugg.length || thinking ? section('The studio lead’s picks', thinking ? h('p', { class: 'small muted' }, h('span', { class: 'spin' }), ' Reading the brief (about a minute).') : sgrid) : null,
      lib.total ? section(`Latest of ${b.name} · ${lib.total} in the library`, lgrid, h('div', { class: 'row' }, h('button', { class: 'small ghost', onclick: () => X.findDesign(c, () => { reload(); m.refresh(); }) }, `Search all ${lib.total}`))) : null,
      h('details', { class: 'dz-more' }, h('summary', { class: 'small' }, 'Not here? Add where the designs are'), pasteBox('A Figma file, page or one email from any file. It’s read now and remembered for this brand.')),
    );
  };
  render();
  return [
    h('p', { class: 'small muted dz-what' }, 'Every email starts from one of your own designs. The matcher picks the closest from every brand you’ve designed; you can choose another.'),
    c.template ? h('p', { class: 'small' }, 'The brief names ', h('b', {}, `“${c.template}”`), '.') : null,
    box,
    f.decision ? section('What it took from it', h('div', { class: 'md small' }, f.decision)) : null,
  ];
}

// ---- 4 · Build ----------------------------------------------------------------------------------------------------------------
function buildTab(m) {
  const h = X.h;
  const c = m.c;
  const f = m.files || {};
  const st = f.status || {};
  const pf = f.preflight;
  const vs = st.versions || [];
  const v = vs.find((x) => x.v === (m.v || st.version)) || null;
  const live = c.cells?.[3]?.s === 'live';
  if (st.state === 'hand-in') {
    const inp = h('input', { type: 'url', placeholder: 'https://www.figma.com/design/…?node-id=…', 'aria-label': 'The designer’s Figma frame link', style: { width: '100%' } });
    return [nextBox('warn', `${st.handIn?.designer || 'The designer'} handed this in`, `The task is in “${st.handIn?.status || 'internal review'}”, but there’s no Figma link on it (fields, description or comments)${st.handIn?.error ? `: ${st.handIn.error}` : ''}. Paste the frame’s link: in Figma, right-click the email → Copy link to selection. The Bouncer checks it against the brief, then it waits for your review.`),
      h('div', { class: 'row', style: { marginTop: '8px' } }, inp, X.act('Review it', async () => { await X.api(`/api/emails/${c.brand}/${c.id}/adopt`, { method: 'POST', body: { url: inp.value, designer: st.handIn?.designer } }); X.toast('Got it: the Bouncer is checking the copy.'); await reload(); refreshCard(true); }, 'small primary'))];
  }
  return [
    live ? nextBox('', `Building v${(st.version || 0) + (st.state === 'building' ? 1 : 0) || 1}${c.job?.etaMs ? ` · ${etaText(c.job.etaMs)}` : ''}`, plainNow(c.job?.now) || 'The maker is working in Figma.') : null,
    c.cells?.[3]?.s === 'blocked' ? nextBox('bad', 'Nothing was built', st.summary || '', h('button', { class: 'small primary', onclick: () => X.openReview(brandOf(c.brand), { id: c.id, title: c.title, send: c.send }) }, 'See why'), X.act('Build again', async () => { await X.api('/api/jobs', { method: 'POST', body: { type: 'build', brand: c.brand, target: c.id, title: `Build · ${short(c.title, brandOf(c.brand).name)}` } }); reload(); }, 'small')) : null,
    !st.version && !live && c.cells?.[3]?.s !== 'blocked' ? nextBox('', c.precedent ? `Build from “${c.precedent}”` : 'Build from the closest design', c.precedent ? 'The maker starts from it in Figma and swaps in the brief’s copy, the task’s files and the products’ photos.' : 'The matcher picks the closest of your designs (every brand) when the build starts. See its top 3 under Design.', X.act('Build', async () => { await X.api('/api/jobs', { method: 'POST', body: { type: 'build', brand: c.brand, target: c.id, title: `Build · ${short(c.title, brandOf(c.brand).name)}` } }); X.toast('Building.'); reload(); }, 'small primary'), c.precedent ? null : h('button', { class: 'small ghost', onclick: () => m.go('design') }, 'See the design')) : null,
    (f.dossiers || []).length ? [
      f.dossiers.length > 1 ? h('div', { class: 'seg', style: { marginBottom: '12px' } }, f.dossiers.map((d) => h('button', { type: 'button', class: (m.dv || f.dossiers[0].v) === d.v ? 'on' : '', onclick: () => { m.dv = d.v; m.refresh(); } }, `v${d.v}`))) : null,
      dossierView(m, f.dossiers.find((d) => d.v === (m.dv || f.dossiers[0].v)) || f.dossiers[0]),
    ] : null,
    st.version ? ((x) => ((f.dossiers || []).length ? h('details', { class: 'fc-sec', style: { marginTop: '16px' } }, h('summary', {}, 'Rows, checks and the full report'), x) : x))(h('div', { class: 'fc-split' },
      h('div', { class: 'fc-shot' }, v?.thumb || st.thumb ? h('img', { src: thumbUrl(c.brand, v?.thumb || st.thumb, st.updatedAt), alt: `v${v?.v || st.version}` }) : h('div', { class: 'muted' }, 'Preview in Figma'), v?.figmaUrl || st.figmaUrl ? h('a', { class: 'btn small ghost', href: v?.figmaUrl || st.figmaUrl, target: '_blank', rel: 'noopener' }, `Open v${v?.v || st.version} in Figma ↗`) : null),
      h('div', {},
        section(`v${v?.v || st.version}`, h('div', { class: 'row' }, X.verdictPill(v?.verdict || st.verdict), v?.from ? src(`from ${v.from}`) : null), st.summary && (!v || v.v === st.version) ? h('p', { class: 'small' }, st.summary) : null),
        (st.blockers || []).length && (!v || v.v === st.version) ? section('Needs a person', h('ul', { class: 'checks' }, st.blockers.map((x) => h('li', {}, h('span', { class: 'r r-FAIL' }, 'NEEDS'), h('div', { class: 'small' }, x))))) : null,
        (f.buildRows || []).length ? section('Rows', h('ul', { class: 'prov' }, f.buildRows.map((r) => h('li', {}, h('span', { class: `plabel p-${String(r.provenance || 'none').toLowerCase()}` }, r.provenance || 'No label'), h('div', {}, r.name, r.asset || r.image ? h('div', { class: 'muted small' }, r.asset || r.image) : null))))) : null,
        pf ? section('Checks', h('ul', { class: 'checks' }, (pf.checks || []).map((x) => h('li', {}, h('span', { class: `r r-${x.result}` }, x.result), h('div', { class: 'small' }, x.label, x.detail ? h('div', { class: 'muted' }, x.detail) : null))))) : null,
        f.revisions ? section('Versions', h('div', { class: 'md small' }, f.revisions)) : null,
      ))) : null,
  ];
}

// ---- 5 · Bouncer (live, then a replay of its report) --------------------------------------------------------------------------
function bouncerTab(m) {
  const h = X.h;
  const c = m.c;
  const f = m.files || {};
  const st = f.status || {};
  const rep = f.reportFull;
  const running = ['queued', 'checking'].includes(st.copyState) || c.job?.type === 'review';
  const comments = f.comments?.comments || [];
  if (!st.version) return nextBox('', 'Runs after the build', 'After every version, the Bouncer reads every client comment, reads every text on the email, and matches each one against the brief, word for word.');
  const shot = h('div', { class: 'bx-shot' });
  // the boxes sit on an inner layer the size of the whole email: the outer box scrolls, so percentages must not be
  // taken from its (shorter) visible height
  const canvas = h('div', { class: 'bx-canvas' });
  shot.append(canvas);
  // no preview image: the boxes draw an outline of the email at its real proportions
  if (st.thumb || st.nodeId) canvas.append(h('img', { src: `/render/${c.brand}/${c.id}/v${st.copyVersion || st.version}.jpg`, alt: 'The email' }));
  else { shot.classList.add('outline'); canvas.style.aspectRatio = `${rep?.design?.w || 600} / ${rep?.design?.h || 2400}`; }
  const texts = rep ? rep.rows.flatMap((r) => r.texts.map((t) => ({ ...t, row: r.index, skip: r.skip }))) : [];
  const boxes = texts.filter((t) => t.w).map((t) => { const b = h('div', { class: 'bx-box', style: { left: `${t.x}%`, top: `${t.y}%`, width: `${t.w}%`, height: `${Math.max(t.h, 0.6)}%` }, title: t.frags.map((x) => `${x.status}: ${x.text}`).join('\n') }); canvas.append(b); return [b, t]; });
  const steps = [
    ['Reading every client comment', `${comments.length} comment${comments.length === 1 ? '' : 's'}${f.comments?.notChecked?.length ? ` · ${f.comments.notChecked.length} source not read` : ''}`],
    ['Reading every text on the email', `${texts.filter((t) => !t.skip).length} texts · footer not checked`],
    ['Matching each text to the brief', rep ? `${texts.filter((t) => !t.skip).length} of ${texts.filter((t) => !t.skip).length}` : ''],
    ['Verdict', rep ? rep.verdict : ''],
  ];
  const stepEls = steps.map(([t, n], i) => h('li', { class: 'bx-step', 'data-i': i }, h('span', { class: 'fl-dot' }), h('div', {}, h('div', {}, t), h('div', { class: 'muted small bx-n' }, running ? '' : n))));
  if (running) {
    const now = c.job?.now || '';
    const at = /verdict/i.test(now) ? 3 : /checking|copy/i.test(now) ? 2 : /texts/i.test(now) ? 1 : 0;
    stepEls.forEach((el, i) => el.classList.add(i < at ? 'done' : i === at ? 'live' : 'todo'));
  }
  const lines = rep ? rep.brief_lines.filter((l) => l.status !== 'INBOX') : [];
  const lineEls = lines.map((l) => h('li', { class: 'bx-line', 'data-st': l.status }, h('span', { class: 'muted small' }, `${l.id} · ${l.section}`), h('div', {}, l.text), h('span', { class: 'bx-lst small' })));
  const fx = f.review?.findings || [];
  const verdict = rep ? h('div', { class: `bx-verdict v-${rep.verdict.replace(/\s+/g, '-')}` },
    h('div', { class: 'bx-stamp' }, rep.verdict),
    fx.filter((x) => x.sev !== 'LOW').slice(0, 6).map((x) => h('div', { class: 'small bx-fix' }, h('b', {}, x.title), x.design ? h('div', {}, h('span', { class: 'muted' }, 'Email '), h('q', {}, x.design)) : null, x.brief ? h('div', {}, h('span', { class: 'muted' }, 'Brief '), h('q', {}, x.brief)) : null)),
    (rep.patches || []).length ? h('div', { class: 'small muted' }, `${rep.patches.length} client change${rep.patches.length > 1 ? 's' : ''} applied`) : null,
    h('button', { class: 'small primary', onclick: () => m.go('reviewer') }, 'Open in Reviewer →')) : null;
  const wrap = [
    h('div', { class: 'row spread', style: { marginBottom: '12px' } },
      h('div', { class: 'row' }, h('h3', {}, `Copy Bouncer · v${st.copyVersion || st.version}`), running ? h('span', { class: 'pill info' }, 'running') : rep ? X.copyPill(st) : h('span', { class: 'chip' }, 'not run yet')),
      h('div', { class: 'row' }, rep && !running ? h('button', { class: 'small ghost', onclick: () => play() }, '↻ Replay') : null, !running ? X.act(rep ? 'Run again' : 'Run the Bouncer', async () => { await X.api(`/api/emails/${c.brand}/${c.id}/copy-check`, { method: 'POST' }); X.toast('The Bouncer is on it.'); reload(); }, 'small') : null)),
    h('div', { class: 'bx' },
      shot,
      h('div', { class: 'bx-mid' }, h('ol', { class: 'bx-steps' }, stepEls), comments.length ? h('div', { class: 'bx-comments' }, comments.slice(-4).map((x) => h('div', { class: 'small' }, src(x.source), ' ', h('span', { class: 'muted' }, x.by), ' ', String(x.text).slice(0, 120)))) : null, running ? null : verdict),
      h('div', { class: 'bx-brief' }, h('div', { class: 'small', style: { fontWeight: 500, marginBottom: '6px' } }, 'The brief, literally'), h('ol', {}, lineEls)),
    ),
  ];
  // the replay: texts light up in reading order, then each brief line fills in, then the verdict lands
  function play() {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const [b] of boxes) b.className = 'bx-box';
    for (const el of lineEls) { el.classList.remove('shown'); el.querySelector('.bx-lst').textContent = ''; }
    stepEls.forEach((el) => { el.className = 'bx-step todo'; el.querySelector('.bx-n').textContent = ''; });
    if (verdict) verdict.classList.remove('shown');
    let t = 0;
    const at = (ms, fn) => setTimeout(fn, reduce ? 0 : (t += ms));
    at(100, () => { stepEls[0].className = 'bx-step live'; });
    at(500, () => { stepEls[0].className = 'bx-step done'; stepEls[0].querySelector('.bx-n').textContent = steps[0][1]; stepEls[1].className = 'bx-step live'; });
    boxes.forEach(([b], i) => at(i < 40 ? 60 : 10, () => { b.classList.add('read'); stepEls[1].querySelector('.bx-n').textContent = `${i + 1} of ${boxes.length}`; }));
    at(200, () => { stepEls[1].className = 'bx-step done'; stepEls[2].className = 'bx-step live'; });
    boxes.forEach(([b, tx], i) => at(i < 40 ? 70 : 10, () => { b.classList.add(`st-${tx.status}`); stepEls[2].querySelector('.bx-n').textContent = `${i + 1} of ${boxes.length}`; }));
    lineEls.forEach((el, i) => at(i < 40 ? 50 : 5, () => { el.classList.add('shown'); el.querySelector('.bx-lst').textContent = lines[i].status.toLowerCase().replace('_', ' '); }));
    at(300, () => { stepEls[2].className = 'bx-step done'; stepEls[3].className = 'bx-step done'; stepEls[3].querySelector('.bx-n').textContent = rep.verdict; verdict?.classList.add('shown'); });
  }
  if (rep && !running) setTimeout(() => { if (!m.played?.[st.copyVersion]) { m.played = { ...(m.played || {}), [st.copyVersion]: true }; play(); } else { for (const [b, tx] of boxes) b.classList.add('read', `st-${tx.status}`); lineEls.forEach((el, i) => { el.classList.add('shown'); el.querySelector('.bx-lst').textContent = lines[i].status.toLowerCase().replace('_', ' '); }); stepEls.forEach((el) => (el.className = 'bx-step done')); verdict?.classList.add('shown'); } }, 30);
  return wrap;
}

// ---- 6 · Reviewer (findings with pins · decisions · timeline) ----------------------------------------------------------------
function reviewerTab(m) {
  const h = X.h;
  const c = m.c;
  const f = m.files || {};
  const st = f.status || {};
  if (!st.version) return nextBox('', 'Nothing to review yet', 'The Reviewer opens when a version is built and the Bouncer has checked it.');
  const decided = f.decisions || [];
  const fx = (f.review?.findings || []).map((x, i) => ({ ...x, n: i + 1 }));
  const isDecided = (x) => decided.some((d) => d.finding && d.finding.title === x.title && d.finding.design === x.design && d.version === st.version);
  // extra findings: assets not downloaded, AI files, blockers, NOT READY checks
  const extra = [
    ...((f.assets?.assets || []).filter((a) => !a.file).map((a) => ({ sev: 'MEDIUM', owner: 'Your call', title: `Asset not downloaded: ${a.name}`, evidence: a.error, source: a.from }))),
    ...((f.assets?.assets || []).filter((a) => a.ai).map((a) => ({ sev: 'MEDIUM', owner: 'Your call', title: `AI-generated file: ${a.name}`, evidence: 'Needs the client’s OK before it can be used.', source: a.from }))),
    ...(st.blockers || []).map((b2) => ({ sev: 'HIGH', owner: 'Your call', title: b2, source: 'Maker' })),
  ].map((x, i) => ({ ...x, n: fx.length + i + 1 }));
  const directions = fx.filter((x) => x.sev === 'INFO');
  const all = [...fx.filter((x) => x.sev !== 'INFO').map((x) => ({ ...x, owner: x.sev === 'HIGH' ? 'Maker' : 'Your call', source: 'Bouncer' })), ...extra];
  const open = all.filter((x) => !isDecided(x));
  const pins = [...all.filter((x) => x.x != null && x.y != null), ...decided.filter((d) => d.call === 'pin' && d.x != null).map((d) => ({ n: `p${d.n}`, x: d.x, y: d.y, title: d.note, pin: true }))];
  const shot = h('div', { class: `rv-shot${m.focus ? ' focus' : ''}${m.pinMode ? ' pinning' : ''}` });
  const inner = h('div', { class: 'rv-inner' });
  if (st.thumb) inner.append(h('img', { src: thumbUrl(c.brand, st.thumb, st.updatedAt), alt: 'The email', draggable: 'false' }));
  else {
    // no preview image: an outline of the email from the Bouncer's text boxes, so pins still sit where they belong
    const rep = f.reportFull;
    inner.classList.add('outline');
    inner.style.aspectRatio = `${rep?.design?.w || 600} / ${rep?.design?.h || 2400}`;
    for (const r of rep?.rows || []) for (const t of r.texts) if (t.w) inner.append(h('div', { class: `bx-box read st-${t.status}`, style: { left: `${t.x}%`, top: `${t.y}%`, width: `${t.w}%`, height: `${Math.max(t.h, 0.6)}%` } }));
  }
  for (const p of pins) inner.append(h('button', { class: `rv-pin${p.pin ? ' mine' : ''}${m.focus && m.focus.n === p.n ? ' on' : ''}${m.focus && m.focus.n !== p.n ? ' dim' : ''}`, style: { left: `${p.x}%`, top: `${p.y}%` }, title: p.title, onclick: (e) => { e.stopPropagation(); m.focus = p; m.refresh(); } }, String(p.n).replace('p', '✎')));
  if (m.focus?.x != null) inner.style.width = '240%';
  inner.addEventListener('click', async (e) => {
    if (!m.pinMode) return;
    const r = inner.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 100;
    const y = ((e.clientY - r.top) / r.height) * 100;
    const note = prompt('What should change here? (the maker gets it with the pin’s place)');
    if (!note) return;
    await X.api(`/api/emails/${c.brand}/${c.id}/decisions`, { method: 'POST', body: { call: 'pin', note, x, y } });
    m.pinMode = false;
    m.refresh();
  });
  shot.append(inner);
  const decide = (x, call, note = '') => async () => {
    await X.api(`/api/emails/${c.brand}/${c.id}/decisions`, { method: 'POST', body: { call, note, finding: { title: x.title, design: x.design || '', brief: x.brief || '', units: x.units || [], sev: x.sev } } });
    if (call === 'pedro') { try { await navigator.clipboard.writeText(`${short(c.title, brandOf(c.brand).name)} · v${st.version}\n${x.title}${x.design ? `\nThe email says: “${x.design}”` : ''}${x.brief ? `\nThe brief says: “${x.brief}”` : ''}\nWhich is right?`); } catch {} X.toast('Copied for Pedro. The studio never sends it: paste it yourself.'); }
    else X.toast(call === 'leave' ? 'Left as is: the Bouncer won’t raise it again on this email.' : 'Added to the changes for the next version.');
    m.focus = null;
    await reload();
    m.refresh();
  };
  const card = (x) => h('div', { class: `rv-f${m.focus && m.focus.n === x.n ? ' on' : ''}${m.focus && m.focus.n !== x.n ? ' dim' : ''}`, onclick: () => { m.focus = x; m.refresh(); } },
    h('div', { class: 'row spread' }, h('div', { class: 'row' }, h('span', { class: 'rv-n' }, x.n), h('span', { class: `pill ${SEV[x.sev]?.[0] || 'plain'}` }, SEV[x.sev]?.[1] || x.sev), h('span', { class: 'chip' }, x.owner)), src(x.source || 'Bouncer')),
    h('div', { class: 'rv-title' }, x.title),
    x.diff && diffView(x.diff) ? [h('div', { class: 'small' }, diffSummary(x.diff)), diffView(x.diff)] : x.design || x.brief ? h('div', { class: 'diff small' }, x.design ? h('div', {}, h('span', { class: 'muted' }, 'Email '), h('q', {}, x.design)) : null, x.brief ? h('div', {}, h('span', { class: 'muted' }, 'Brief '), h('q', {}, x.brief)) : null) : null,
    x.evidence || x.hint ? h('div', { class: 'small muted' }, x.evidence || x.hint) : null,
    h('div', { class: 'row', onclick: (e) => e.stopPropagation() },
      X.act('Fix it', decide(x, 'fix'), 'small primary'),
      x.design || x.units?.length ? X.act('Leave as is', decide(x, 'leave'), 'small') : null,
      X.act('Send to Pedro', decide(x, 'pedro'), 'small ghost'),
      h('button', { class: 'small ghost', onclick: async () => { const note = prompt('Your instruction for the maker:'); if (note) await decide(x, 'fix', note)(); } }, 'Write my own'),
      askBtn(c, st.version, x)));
  const callName = { fix: 'Fix it', leave: 'Leave as is', pin: 'Your edit (pin)', pedro: 'Asked Pedro' };
  const toMaker = (d) => (d.call === 'fix' || d.call === 'pin' ? (d.sent ? 'sent with the next version' : 'goes with Send changes') : d.call === 'leave' ? '—' : 'waits for Pedro');
  const toBouncer = (d) => (d.call === 'leave' ? 'accepted line for this email' : d.call === 'pedro' ? 'waits for the answer' : 'checked again on the next version');
  const sub = m.sub || 'findings';
  return [
    h('div', { class: 'row spread', style: { marginBottom: '12px' } },
      h('div', { class: 'seg' }, [['findings', `Findings${open.length ? ` · ${open.length}` : ''}`], ['decisions', `Decisions · ${decided.length}`], ['timeline', 'Timeline']].map(([k, l]) => h('button', { type: 'button', class: sub === k ? 'on' : '', onclick: () => { m.sub = k; m.refresh(); } }, l))),
      h('div', { class: 'row' }, m.focus ? h('button', { class: 'small ghost', onclick: () => { m.focus = null; m.refresh(); } }, 'Zoom out (Esc)') : null, h('button', { class: `small${m.pinMode ? ' primary' : ''}`, onclick: () => { m.pinMode = !m.pinMode; m.refresh(); } }, m.pinMode ? 'Click the email to pin…' : '+ Pin an edit'))),
    h('div', { class: 'rv' },
      shot,
      h('div', { class: 'rv-side' },
        sub === 'findings' ? [
          h('h3', {}, open.length ? 'Needs your call' : 'Nothing needs your call'),
          open.map(card),
          !all.length ? h('p', { class: 'small muted' }, st.copyVerdict ? 'The Bouncer found nothing to fix.' : 'The Bouncer hasn’t checked this version yet.') : null,
          all.length > open.length ? [h('h3', { style: { marginTop: '18px' } }, 'Decided'), all.filter(isDecided).map((x) => h('div', { class: 'rv-f done small' }, h('span', { class: 'rv-n' }, x.n), ' ', x.title, ' · ', h('b', {}, callName[decided.find((d) => d.finding?.title === x.title)?.call] || '')))] : null,
        ] : sub === 'decisions' ? [
          h('p', { class: 'small muted' }, 'Before each run the Bouncer reads this list; Send changes gives the maker every open Fix it and pin.'),
          decided.length ? h('table', { class: 'rv-table' }, h('thead', {}, h('tr', {}, ['#', 'Your call', 'On', 'Goes to the maker as', 'Goes to the Bouncer as', ''].map((t) => h('th', {}, t)))),
            h('tbody', {}, decided.map((d) => h('tr', {}, h('td', {}, d.n), h('td', {}, h('b', {}, callName[d.call]), h('div', { class: 'small muted' }, d.note || d.finding?.title || '')), h('td', {}, `v${d.version}`), h('td', { class: 'small' }, toMaker(d)), h('td', { class: 'small' }, toBouncer(d)), h('td', {}, !d.sent ? h('button', { class: 'small ghost', title: 'Remove', onclick: async () => { await X.api(`/api/emails/${c.brand}/${c.id}/decisions/${d.n}`, { method: 'DELETE' }); m.refresh(); } }, '✕') : null))))) : h('p', { class: 'muted small' }, 'No decisions yet.'),
        ] : [
          (f.timeline || []).length ? h('ul', { class: 'rv-time' }, f.timeline.map((x) => h('li', {}, h('span', { class: 'muted small' }, `${X.ago(x.at)} · ${x.who}`), h('div', { class: 'small' }, x.source ? src(x.source) : null, ' ', String(x.text).slice(0, 400)), x.steps?.length ? h('div', { class: 'muted small' }, x.steps.join(' → ')) : null))) : h('p', { class: 'muted small' }, 'Nothing yet.'),
        ],
        h('div', { class: 'fc-sec', style: { marginTop: '18px' } }, X.commentsPanel(brandOf(c.brand), { id: c.id, title: c.title }, f, () => m.refresh())),
      )),
  ];
}

// ---- 7 · Approved · 8 · Library -------------------------------------------------------------------------------------------------
function approvedTab(m) {
  const h = X.h;
  const c = m.c;
  const f = m.files || {};
  const st = f.status || {};
  const v = st.version || 1;
  const designOnly = !!brandOf(c.brand).agency?.designOnly; // the agency sets links itself: no links item
  const dossiersAll = (f.dossiers || []).slice().sort((a, b) => a.v - b.v);
  const cur = dossiersAll.find((d) => d.v === v) || dossiersAll[dossiersAll.length - 1] || {};
  const openFix = (f.decisions || []).filter((d) => !d.sent && ['fix', 'pin'].includes(d.call)).length;
  const verdict = st.copyVerdict || cur.copy?.verdict || null;
  const approved = ['approved', 'delivered'].includes(st.state);

  // the email as it was approved (the render of that version; the Figma thumb if there is no render)
  const shot = h('div', { class: 'ap-shot' },
    h('div', { class: 'ap-shot-top' }, h('span', { class: `ap-badge ${approved ? 'ok' : ''}` }, approved ? `✓ v${v} approved` : `v${v} · in review`), h('span', { class: 'muted small' }, `${(st.versions || []).length || v} version${v === 1 ? '' : 's'}`)),
    st.version ? h('div', { class: 'ap-img' }, h('img', { src: `/render/${c.brand}/${c.id}/v${v}.jpg`, alt: `v${v}`, loading: 'lazy', onerror: (e) => { if (st.thumb && !e.target.dataset.fb) { e.target.dataset.fb = '1'; e.target.src = thumbUrl(c.brand, st.thumb, st.updatedAt); } } })) : h('div', { class: 'ap-img empty muted small' }, 'Nothing built yet'),
    h('div', { class: 'row ap-links' },
      st.figmaUrl ? h('a', { class: 'btn small primary', href: st.figmaUrl, target: '_blank', rel: 'noopener' }, `Open v${v} in Figma ↗`) : null,
      st.version ? h('a', { class: 'btn small', href: `/render/${c.brand}/${c.id}/v${v}.jpg`, download: `${brandOf(c.brand).name} ${short(c.title || st.title || '', brandOf(c.brand).name)} v${v}.jpg` }, 'Download image') : null,
      st.taskUrl || f.task?.url ? h('a', { class: 'btn small ghost', href: st.taskUrl || f.task?.url, target: '_blank', rel: 'noopener' }, 'Task ↗') : null));

  // ---- before approval: what still stands between this version and Approve -------------------------------------------
  if (!approved) {
    const checks = [
      [!!st.version, 'A version to approve', st.version ? `v${v} is in Figma` : 'Nothing built or handed in yet', 'build'],
      [verdict && verdict !== 'BOUNCE', 'The Bouncer lets it in', verdict ? (verdict === 'BOUNCE' ? 'BOUNCE: fix the lines, or leave them as is' : verdict) : st.copyState === 'failed' ? 'The copy check failed: run it again' : 'The copy check hasn’t finished', 'bouncer'],
      [!openFix, 'No open Fix it calls', openFix ? `${openFix} open: send the changes or remove them` : 'None open', 'build'],
    ];
    const ready = checks.every((x) => x[0]);
    return [h('div', { class: 'ap-grid' }, shot, h('div', { class: 'ap-main' },
      nextBox(ready ? 'ok' : '', ready ? `v${v} is ready to approve` : 'Not ready to approve yet', ready ? (st.handIn ? `Approve v${v} in the footer: the comment and the task status go to the board in one click.` : `Approve v${v} in the footer: it moves to ✅ Approved in Figma.`) : 'Approve unlocks when all three are green.'),
      section('Before you approve', h('ul', { class: 'ap-checks' }, checks.map(([ok, t, why, tab]) => h('li', { class: ok ? 'ok' : 'todo' }, h('span', { class: 'ap-dot' }, ok ? '✓' : '!'), h('div', {}, h('b', {}, t), h('div', { class: 'small muted' }, why)), ok ? null : h('button', { class: 'small ghost', onclick: () => m.go(tab) }, 'Go'))))),
      notes(cur), changes(dossiersAll)))];
  }

  // ---- after approval: where it is, what was sent, what's left --------------------------------------------------------
  const pm = st.pm || {};
  const log = (f.designerLog || []).filter((x) => x.kind === 'review' && x.verdict === 'approve' && (!x.error || x.taskId))  // taskId is set only once the comment is on the task;
  const posted = log[log.length - 1] || null;
  const handOff = st.handIn || posted || pm.status;
  const steps = handOff ? [
    ['done', `Approved v${v} internally`, `${st.approvedBy || 'You'} · ${st.approvedAt ? X.ago(st.approvedAt) : ''}`],
    [posted ? 'done' : 'todo', 'Approval posted on the task', posted ? `${X.ago(posted.at)}${posted.taskId && posted.movedFrom ? ` · on the re-created task (the old one was deleted)` : ''}` : 'Not posted yet'],
    [pm.verified ? 'done' : 'warn', pm.verified ? `Task moved to “${pm.status}”` : `Task status: “${pm.status || 'unknown'}”`, pm.verified ? 'Read back from the board' : pm.statusError ? `Not moved: ${pm.statusError}. Move it by hand.` : pm.wanted ? `Expected “${pm.wanted}”` : 'Not confirmed'],
    ['next', pm.next || `Pedro moves v${v} to the client Figma`, 'Not v1: the approved version is the one on the left'],
    ['todo', 'Client OK → sorted into the library', 'On the client’s final approval it becomes a template'],
  ] : [
    ['done', `Approved v${v}`, `${st.approvedBy || 'You'} · ${st.approvedAt ? X.ago(st.approvedAt) : ''}`],
    ['done', 'Moved to ✅ Approved in Figma', 'The frame sits in the brand’s Approved section'],
    ['next', 'Set the links and export', 'With your email plugin (checklist below)'],
    ['todo', 'Client OK → sorted into the library', 'On the client’s final approval it becomes a template'],
  ];
  const key = `ap-check:${c.brand}/${c.id}/v${v}`;
  let done = {};
  try { done = JSON.parse(localStorage.getItem(key) || '{}'); } catch {}
  const exportItems = [designOnly ? null : 'Links set in the email plugin', 'HTML export matches the frame at 600 px', 'Mobile stacking looks right', 'Dark mode checked', 'Under Gmail’s 102 KB clipping', 'Alt text on every image'].filter(Boolean);
  const count = () => exportItems.filter((t) => done[t]).length;
  const counter = h('span', { class: 'muted small' }, `${count()}/${exportItems.length}`);
  return [h('div', { class: 'ap-grid' }, shot, h('div', { class: 'ap-main' },
    h('div', { class: 'ap-head' }, h('div', {}, h('h3', {}, `Approved v${v}`), h('div', { class: 'small muted' }, `${st.approvedBy || 'You'}${st.approvedAt ? ` · ${new Date(st.approvedAt).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}${verdict ? ` · copy ${verdict}` : ''}`))),
    section('Where it is now', h('ol', { class: 'ap-steps' }, steps.map(([s2, t, d]) => h('li', { class: s2 }, h('span', { class: 'ap-dot' }, { done: '✓', warn: '!', next: '→', todo: '' }[s2]), h('div', {}, h('b', {}, t), d ? h('div', { class: 'small muted' }, d) : null))))),
    posted ? section('What went to the task', h('div', { class: 'ap-msg' }, h('pre', {}, posted.text), h('button', { class: 'small ghost', onclick: async () => { try { await navigator.clipboard.writeText(posted.text); X.toast('Copied.'); } catch { X.toast('Couldn’t copy.', true); } } }, 'Copy'))) : null,
    section(h('span', { class: 'row spread' }, 'Before export (yours)', counter), h('ul', { class: 'ap-export' }, exportItems.map((t) => h('li', {}, h('label', {}, h('input', { type: 'checkbox', checked: done[t] ? '' : null, onchange: (e) => { done[t] = e.target.checked; try { localStorage.setItem(key, JSON.stringify(done)); } catch {} counter.textContent = `${count()}/${exportItems.length}`; } }), ' ', t)))),
      designOnly ? h('p', { class: 'small muted' }, 'Design only for this client: links are set by the team, not here.') : null),
    changes(dossiersAll),
    notes(cur)))];

  function notes(d) {
    const all = d.copy?.findings || [];
    if (!all.length) return null;
    const li = (t) => { const [k, ...rest] = String(t).split(': '); return h('li', {}, h('b', {}, k), rest.length ? h('div', { class: 'small muted' }, rest.join(': ')) : null); };
    return section(`Still open, not blocking (${all.length})`, h('ul', { class: 'ap-notes' }, all.slice(0, 3).map(li)),
      all.length > 3 ? h('details', { class: 'ap-more' }, h('summary', { class: 'small' }, `Show ${all.length - 3} more`), h('ul', { class: 'ap-notes' }, all.slice(3).map(li))) : null);
  }
  function changes(list) {
    const withNotes = list.filter((d) => d.whatChanged?.notes);
    if (!withNotes.length) return null;
    return section(`What changed (v1 → v${v})`, h('ul', { class: 'ap-changes' }, withNotes.map((d) => h('li', {}, h('span', { class: 'ap-v' }, `v${d.v}`), h('div', {}, h('div', { class: 'small' }, d.whatChanged.notes), h('div', { class: 'small muted' }, `${d.by || ''}${d.at ? ` · ${X.ago(d.at)}` : ''}`))))));
  }
}
function libraryTab(m) {
  const h = X.h;
  const c = m.c;
  const st = m.files?.status || {};
  return [nextBox('', st.state === 'approved' ? 'Sorted into the library on the client’s final OK' : 'Joins the library when it’s approved', 'On delivery the email is sorted into the brand’s library (campaign or flow, category, signature section, language, year, length, built from). On the client’s final approval it becomes an approved template and is split into reusable parts: hero, product grid, text and button, footer.'),
    section('How it will be sorted', h('dl', { class: 'cv-dl' }, [['Brand', brandOf(c.brand).name], ['Send', day(c.send, { month: 'long', day: 'numeric', year: 'numeric' })], ['Built from', c.precedent || '—'], ['Rows', String((m.files?.buildRows || []).length || '—')]].map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])))];
}

// ---- the calendar board: days across, brands down, a visual card per email ------------------------------------------------
const ICON = {
  clip: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M10.5 4.5 5.8 9.2a1.5 1.5 0 0 0 2.1 2.1l5-5a3 3 0 0 0-4.2-4.2l-5 5a4.5 4.5 0 0 0 6.4 6.4L14 9.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  chat: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  copy: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M3 4h10M3 7h10M3 10h6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  warn: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M8 2 1.8 13h12.4z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 6.5v3M8 11.3v.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  doc: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M4 2h5l3 3v9H4z M9 2v3h3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  ai: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M8 2l1.4 3.6L13 7l-3.6 1.4L8 12l-1.4-3.6L3 7l3.6-1.4z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
};
const icon = (k) => { const s = document.createElement('span'); s.className = 'ic'; s.innerHTML = ICON[k]; return s; };
// the action tab's state: the worse of Build and Reviewer
const RANK = { blocked: 4, needs: 3, live: 2, done: 1, todo: 0 };
function worstOf(a = { s: 'todo' }, b = { s: 'todo' }) { return (RANK[b.s] || 0) > (RANK[a.s] || 0) ? b : a; }
const STAGE_TXT = { brief: 'Brief', assets: 'Assets', design: 'Design', build: 'Build', bouncer: 'Bouncer', reviewer: 'Reviewer', approved: 'Approved', library: 'Library' };
const TONE = { done: 'ok', live: 'info', needs: 'warn', blocked: 'bad', todo: 'plain' };

function drawWeek(brands) {
  const h = X.h;
  const all = brands.flatMap((b) => b.cards);
  if (!F.week) {
    // open on this week, or the next week that has emails when this one is empty
    const mon = mondayOf();
    const hasThis = all.some((c) => c.send && c.send >= mon && c.send <= addDays(mon, 6));
    const nextSend = all.map((c) => c.send).filter((d) => d && d >= mon).sort()[0];
    F.week = hasThis || !nextSend ? mon : mondayOf(new Date(`${nextSend}T12:00:00`));
  }
  const mon = F.week;
  const days = [...Array(7)].map((_, i) => addDays(mon, i));
  const inWeek = (c) => c.send && c.send >= mon && c.send <= days[6];
  const before = all.filter((c) => keepCard(c) && c.send && c.send < mon).length;
  const after = all.filter((c) => keepCard(c) && c.send && c.send > days[6]).length;
  const today = new Date().toISOString().slice(0, 10);
  X.put(F.weekNav,
    h('button', { class: 'small ghost', title: 'Previous week', onclick: () => { F.week = addDays(mon, -7); draw(); } }, '‹', before ? h('span', { class: 'muted small' }, ` ${before}`) : null),
    h('button', { class: 'small ghost', onclick: () => { F.week = mondayOf(); draw(); } }, 'Today'),
    h('button', { class: 'small ghost', title: 'Next week', onclick: () => { F.week = addDays(mon, 7); draw(); } }, after ? h('span', { class: 'muted small' }, `${after} `) : null, '›'),
    h('h2', { class: 'fl-week' }, `${day(mon, { month: 'short', day: 'numeric' })} – ${day(days[6], { month: 'short', day: 'numeric' })}`));
  if (!brands.length) { X.put(F.weekHead); return X.put(F.list, h('div', { class: 'card empty' }, h('h2', {}, 'No brands yet'), h('p', { class: 'muted' }, 'Extract a brand from its Figma file and website, then Sync boards: every brief appears here on its send date.'))); }
  const undated = brands.flatMap((b) => b.cards.filter((c) => keepCard(c) && !c.send));
  const cols = `180px repeat(7, minmax(140px, 1fr))${undated.length ? ' 170px' : ''}`;
  X.put(F.weekHead, h('div', { class: 'wk wk-days', style: { gridTemplateColumns: cols } },
    h('div', { class: 'wk-corner' }, F.filter ? h('span', { class: 'small muted' }, `“${F.filter}”`) : null),
    days.map((d) => h('div', { class: `wk-day${d === today ? ' today' : ''}` }, h('b', {}, new Date(`${d}T12:00:00`).getDate()), h('span', {}, day(d, { weekday: 'short' })))),
    undated.length ? h('div', { class: 'wk-day' }, h('span', {}, 'No send date')) : null));
  // searching: show only the brands that match, and say where the matches are when this week has none
  const shown = F.filter ? brands.filter((b) => brandHit(b) || b.cards.some(keepCard)) : brands;
  if (F.filter && !shown.length) return X.put(F.list, h('div', { class: 'card empty' }, h('h2', {}, `Nothing matches “${F.filter}”`), h('p', { class: 'muted' }, 'No brand or email has that name. A brand that isn’t here yet is added with Extract a brand, or by adding its board in Brands.')));
  const hitsHere = shown.some((b) => b.cards.some((c) => keepCard(c) && (inWeek(c) || !c.send)));
  const nextHit = F.filter && !hitsHere ? shown.flatMap((b) => b.cards.filter(keepCard)).map((c) => c.send).filter(Boolean).sort((a, z) => Math.abs(new Date(a) - new Date(mon)) - Math.abs(new Date(z) - new Date(mon)))[0] : null;
  X.put(F.list,
    nextHit ? h('div', { class: 'cv-next' }, h('div', {}, h('h3', {}, `Nothing for “${F.filter}” this week`), h('p', { class: 'small' }, `${shown.map((b) => b.name).join(', ')}: the nearest email is on ${day(nextHit, { weekday: 'short', month: 'short', day: 'numeric' })}.`)), h('button', { class: 'small primary', onclick: () => { F.week = mondayOf(new Date(`${nextHit}T12:00:00`)); draw(); } }, 'Go to that week')) : null,
    h('div', { class: 'wk', style: { gridTemplateColumns: cols } },
    // agencies, each with its brands; brands with nothing this week fold into one line (open it to see them)
    agenciesOf(shown).map(([agency, list]) => {
      const busy = (b) => (F.filter && brandHit(b)) || b.cards.some((c) => keepCard(c) && (inWeek(c) || !c.send));
      const active = list.filter(busy);
      const quiet = list.filter((b) => !busy(b));
      const open = F.quiet.has(agency);
      const emails = active.reduce((n, b) => n + b.cards.filter((c) => keepCard(c) && inWeek(c)).length, 0);
      const need = active.reduce((n, b) => n + b.cards.filter((c) => inWeek(c) && c.cells?.some((x) => x.s === 'needs')).length, 0);
      const span = { gridColumn: '1 / -1' };
      return [
        agency ? h('div', { class: 'wk-agency', style: span }, h('b', {}, agency), h('span', { class: 'muted small' }, `${list.length} brand${list.length === 1 ? '' : 's'} · ${emails} email${emails === 1 ? '' : 's'} this week`), need ? h('span', { class: 'pill warn' }, `${need} need you`) : null) : null,
        [...active, ...(open ? quiet : [])].map((b) => brandRow(b)),
        quiet.length ? h('button', { class: 'wk-quiet linklike small', style: span, onclick: () => { open ? F.quiet.delete(agency) : F.quiet.add(agency); draw(); } }, open ? `Hide the ${quiet.length} with nothing this week` : `+ ${quiet.length} brand${quiet.length === 1 ? '' : 's'} with nothing this week: ${quiet.slice(0, 6).map((b) => b.name).join(', ')}${quiet.length > 6 ? '…' : ''}`) : null,
      ];
    })));
  function brandRow(b) {
    const cards = b.cards.filter((c) => keepCard(c) && inWeek(c));
    const w = b.cards.filter((c) => inWeek(c) && c.cells?.some((x) => x.s === 'needs')).length;
    return [
      h('div', { class: 'wk-brand' },
        h('div', { class: 'wk-bname' }, b.name),
        h('div', { class: 'wk-bmeta' }, [b.agency?.name, (b.code || '').replace(/[()]/g, '')].filter(Boolean).join(' · ')),
        h('div', { class: 'muted small' }, `${cards.length} this week · ${b.cards.filter((c) => keepCard(c) && c.send && c.send > days[6]).length} later`),
        w ? h('span', { class: 'pill warn' }, `${w} need you`) : null,
        (b.errors || []).length ? h('span', { class: 'chip flag', 'data-tip': b.errors.join('\n') }, 'board not read') : null),
      days.map((d) => h('div', { class: `wk-cell${d === today ? ' today' : ''}` }, cards.filter((c) => c.send === d).map((c) => vcard(b, c)))),
      undated.length ? h('div', { class: 'wk-cell' }, b.cards.filter((c) => keepCard(c) && !c.send).map((c) => vcard(b, c))) : null,
    ];
  }
}
// brands grouped by agency (agencies A–Z, brands A–Z; brands without an agency last, under no heading when alone)
export function agenciesOf(brands) {
  const g = new Map();
  for (const b of brands) { const a = b.agency?.name || ''; if (!g.has(a)) g.set(a, []); g.get(a).push(b); }
  const out = [...g.entries()].map(([a, l]) => [a, l.sort((x, y) => x.name.localeCompare(y.name))]).sort((x, y) => (!x[0]) - (!y[0]) || x[0].localeCompare(y[0]));
  if (out.length > 1 && !out.at(-1)[0]) out.at(-1)[0] = 'Other brands';
  return out;
}

// a card: the email (or its source), where it stands, what it needs, and the one action that moves it on
// what the studio is doing, in plain words (older runs reported raw commands and file paths)
const NOW_CMD = [[/upload\.mjs/, 'Uploading photos to Figma'], [/preflight/, 'Running the final checks'], [/copy\.mjs/, 'Checking the copy'], [/assets\.mjs/, 'Pulling the task’s files'], [/products?\.mjs/, 'Reading the products'], [/comments\.mjs/, 'Reading client comments'], [/figma\.mjs/, 'Reading the Figma file'], [/sips|convert|magick/, 'Resizing photos']];
function plainNow(t) {
  t = String(t || '');
  if (/^Running /.test(t)) return (NOW_CMD.find(([re]) => re.test(t)) || [, 'Working on the files'])[1];
  if (/^(Reading|Writing) [\w./-]*\//.test(t) || /^(Reading|Writing) [\w-]+\.(md|json|mjs)$/.test(t)) return /BRAND/.test(t) ? 'Reading the brand rules' : /task\.json|BRIEF/.test(t) ? 'Reading the brief' : /SKILL|recipes/.test(t) ? 'Reading the build steps' : /build\.json/.test(t) ? 'Writing the build notes' : /REPORT|DECISION|REVIEW/.test(t) ? 'Writing the dossier' : t.startsWith('Reading') ? 'Reading notes' : 'Writing notes';
  if (/^Figma: use_figma/.test(t)) return 'Working in Figma';
  if (/^Figma: get_screenshot/.test(t)) return 'Looking at the email';
  if (/^Figma: upload_assets/.test(t)) return 'Uploading photos to Figma';
  if (/^Figma: /.test(t)) return 'Working in Figma';
  if (/^(Glob|Grep|LS)$/.test(t)) return 'Looking through the files';
  if (/^[A-Z][A-Za-z]+$/.test(t) && !/^(Queued|Working)$/.test(t)) return 'Working';
  return t.replace(/(?:\/Users|~)\/[^\s"'`)]+/g, '').replace(/\s+/g, ' ').trim() || 'Working';
}
const etaText = (ms) => (ms == null ? '' : ms < 90e3 ? 'about a minute left' : `about ${Math.round(ms / 60e3)} min left`);
const NOW_SEEN = new Map(); // the last line shown per card: a new line fades in, the same line stays still
function liveLine(c, cls) {
  const h = X.h;
  const text = plainNow(c.job?.now) || 'Working…';
  const fresh = NOW_SEEN.get(c.id) !== text;
  NOW_SEEN.set(c.id, text);
  return h('div', { class: `${cls} vc-live small` }, h('span', { class: 'fl-dot' }), h('span', { class: `vc-live-t${fresh ? ' fresh' : ''}`, title: text }, text));
}
function vcard(b, c) {
  const h = X.h;
  const e = c.email || {};
  const cur = c.cells?.[c.current] || { s: 'todo' };
  const curKey = STAGES[Math.max(0, c.current)]?.[0];
  const action = cardAction(b, c, cur, curKey);
  const tipLines = [`${short(c.title, b.name)} · ${day(c.send, { weekday: 'long', month: 'long', day: 'numeric' })}`, c.subject ? `Subject: ${c.subject}` : null, c.preview ? `Preview: ${c.preview}` : null, c.precedent ? `Design: ${c.precedent}` : c.template ? `Brief names: ${c.template}` : null, c.pic?.kind ? `Picture: ${c.pic.kind}` : null].filter(Boolean);
  const el = h('article', { class: `vc t-${cur.s}`, tabindex: '0', role: 'button', 'aria-label': `${short(c.title, b.name)}: ${STAGE_TXT[curKey]} · ${cur.text || cur.s}` },
    h('div', { class: 'vc-img', style: c.pic?.url ? { backgroundImage: `url("${c.pic.url}")` } : {}, 'data-tip': c.pic?.kind || 'No picture yet: it appears once the task’s files are pulled or the email is built' },
      !c.pic?.url ? h('span', { class: 'vc-ph' }, '✉') : null,
      h('span', { class: `vc-stage pill ${TONE[cur.s]}` }, STAGE_TXT[curKey]),
      e.version ? h('span', { class: 'vc-v' }, `v${e.version}`) : null),
    h('div', { class: 'vc-body' },
      h('div', { class: 'vc-title', 'data-tip': tipLines.join('\n') }, short(c.title, b.name)),
      e.handIn ? h('div', { class: 'vc-by' }, `✎ ${e.handIn.designer || 'Designer'}${e.state === 'with-designer' ? ' · fixing your notes' : e.handIn.round > 1 ? ` · round ${e.handIn.round}` : ''}`) : null,
      h('div', { class: 'vc-now' }, cur.s === 'live' && c.job ? (c.job.status === 'queued' ? `Queued${c.job.etaMs ? ` · starts in ${Math.max(1, Math.round((c.job.etaMs - 0) / 60e3))} min` : ''}` : `${STAGE_TXT[curKey]}${c.job.etaMs ? ` · ${etaText(c.job.etaMs)}` : ''}`) : plainNow(cur.text) || (cur.s === 'done' ? 'Done' : '')),
      h('div', { class: 'vc-track', 'aria-hidden': 'true' }, (c.cells || []).map((x, i) => h('i', { class: `s-${x.s}`, 'data-tip': `${i + 1} · ${STAGE_TXT[STAGES[i][0]]}${x.text ? ` · ${x.text}` : ''}${x.flag ? `\n! ${x.flag}` : ''}` }))),
      h('div', { class: 'vc-icons' },
        c.counts?.assets != null ? h('span', { class: `vc-i${c.counts.assetsMissing ? ' bad' : ''}`, 'data-tip': `${c.counts.assets} file${c.counts.assets === 1 ? '' : 's'} pulled from the task${c.counts.assetsMissing ? `\n${c.counts.assetsMissing} couldn’t be downloaded` : ''}` }, icon('clip'), c.counts.assets) : null,
        c.counts?.ai ? h('span', { class: 'vc-i warn', 'data-tip': `${c.counts.ai} AI-generated file: needs the client’s OK` }, icon('ai'), c.counts.ai) : null,
        (c.docs || []).length ? h('span', { class: 'vc-i', 'data-tip': c.docs.map((d) => (d.error ? `Doc not opened: ${d.error}` : `Brief read from: ${d.name || 'linked doc'}`)).join('\n') }, icon('doc'), c.docs.length) : null,
        c.counts?.comments != null ? h('span', { class: 'vc-i', 'data-tip': `${c.counts.comments} client comment${c.counts.comments === 1 ? '' : 's'} read` }, icon('chat'), c.counts.comments) : null,
        e.copyVerdict ? h('span', { class: `vc-i ${e.copyVerdict === 'BOUNCE' ? 'bad' : 'ok'}`, 'data-tip': `Bouncer: ${e.copyVerdict}${e.copyFindings ? ` · ${e.copyFindings} line${e.copyFindings === 1 ? '' : 's'}` : ''}` }, icon('copy'), e.copyVerdict === 'BOUNCE' ? e.copyFindings || '!' : '✓') : null,
        (c.flags || []).length ? h('span', { class: 'vc-i warn', 'data-tip': c.flags.join('\n') }, icon('warn'), c.flags.length) : null),
      action),
    tlMini(c.recent),
  );
  el.addEventListener('click', (ev) => { if (ev.target.closest('button')) return; openCard(c, { from: el }); });
  el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') openCard(c, { from: el }); });
  return el;
}
function cardAction(b, c, cur, k) {
  const h = X.h;
  const job = (body, msg) => X.act(body.label, async () => { await X.api('/api/jobs', { method: 'POST', body: { brand: c.brand, target: c.id, type: body.type, title: `${body.title} · ${short(c.title, b.name)}` } }); X.toast(msg); reload(); }, 'small vc-act primary');
  if (cur.s === 'live') return c.job?.status === 'queued' ? h('div', { class: 'vc-live small queued' }, h('span', { class: 'fl-dot' }), h('span', { class: 'vc-live-t' }, 'Waiting its turn')) : liveLine(c, 'vc-act-live');
  if (k === 'brief' && cur.s === 'blocked') return X.act('Read again', async () => { await X.api(`/api/brands/${c.brand}/sync`, { method: 'POST' }); reload(); }, 'small vc-act');
  if (k === 'design' && cur.s === 'needs') return h('button', { class: 'small vc-act primary', onclick: () => openCard(c, { tab: 'design' }) }, 'Choose design');
  if (k === 'build' && cur.s === 'needs' && c.email?.state === 'hand-in') return h('button', { class: 'small vc-act primary', onclick: () => openCard(c, { tab: 'build' }) }, 'Add Figma link');
  if (k === 'build' && cur.s === 'needs') return job({ type: 'build', title: 'Build', label: 'Build' }, 'Building: watch it on the card.');
  if (k === 'build' && cur.s === 'blocked') return h('button', { class: 'small vc-act', onclick: () => openCard(c, { tab: 'build' }) }, 'See why');
  if (['bouncer', 'reviewer'].includes(k) && c.email?.version) return h('button', { class: `small vc-act${cur.s === 'needs' || cur.s === 'blocked' ? ' primary' : ''}`, onclick: () => openCard(c, { tab: 'build' }) }, '◎ Review');
  if (k === 'approved' && c.email?.figmaUrl) return h('a', { class: 'btn small vc-act', href: c.email.figmaUrl, target: '_blank', rel: 'noopener' }, 'Figma ↗');
  return null;
}

// ---- the Reviewer, as its own modal (from a card, a cell, or the board) ---------------------------------------------------------
export function openReviewer(c) {
  const h = X.h;
  c = fresh(c);
  if (F.rv) { F.rv.c = c; return refreshRv(); }
  const panel = h('div', { class: 'fc rvm', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Reviewer' });
  const el = h('div', { class: 'fc-wrap rvm-wrap' }, h('div', { class: 'fc-back', onclick: closeReviewer }), panel);
  document.body.append(el);
  F.rv = { el, panel, c, sub: 'findings', focus: null, pinMode: false, files: null, refresh: () => refreshRv(), go: (t) => { closeReviewer(); openCard(c, { tab: t }); } };
  requestAnimationFrame(() => el.classList.add('open'));
  refreshRv();
}
function closeReviewer() {
  if (!F.rv) return;
  const { el } = F.rv;
  el.classList.remove('open');
  F.rv = null;
  setTimeout(() => el.remove(), 200);
  if (F.card) refreshCard();
}
async function refreshRv() {
  const m = F.rv;
  if (!m) return;
  m.c = fresh(m.c);
  try { m.files = await X.api(`/api/emails/${m.c.brand}/${m.c.id}`); } catch { m.files = {}; }
  if (F.rv !== m) return;
  const side = m.panel.querySelector('.rv-side');
  const top = side?.scrollTop || 0;
  const st = m.files.status || {};
  const b = brandOf(m.c.brand);
  const h = X.h;
  X.put(m.panel,
    h('header', { class: 'fc-head' },
      h('nav', { class: 'fc-crumbs' }, h('button', { class: 'linklike', onclick: closeReviewer }, 'Pipeline'), h('span', { class: 'sep' }, '›'), h('span', {}, b.name), h('span', { class: 'sep' }, '›'), h('button', { class: 'linklike', onclick: () => m.go('build') }, short(m.c.title, b.name)), h('span', { class: 'sep' }, '›'), h('b', {}, 'Reviewer'), m.focus ? [h('span', { class: 'sep' }, '›'), h('span', {}, `#${m.focus.n}`)] : null),
      h('div', { class: 'row' }, h('span', { class: 'chip' }, `v${st.version || 1}`), st.copyVerdict ? X.copyPill(st) : null, X.verdictPill(st.verdict), st.figmaUrl ? h('a', { class: 'btn small ghost', href: st.figmaUrl, target: '_blank', rel: 'noopener' }, 'Figma ↗') : null, h('button', { class: 'small ghost', 'aria-label': 'Close (Esc)', onclick: closeReviewer }, '✕'))),
    h('div', { class: 'fc-body rvm-body' }, reviewerTab(m)),
    footer(m));
  const ns = m.panel.querySelector('.rv-side');
  if (ns) ns.scrollTop = top;
  // hyperfocus: the email grows and scrolls so the pin sits in the middle
  const shot = m.panel.querySelector('.rv-shot');
  if (shot && m.focus?.x != null) requestAnimationFrame(() => { const inner = shot.querySelector('.rv-inner'); shot.scrollLeft = (m.focus.x / 100) * inner.offsetWidth - shot.clientWidth / 2; shot.scrollTop = (m.focus.y / 100) * inner.offsetHeight - shot.clientHeight / 2; });
}

// ---- the dossier of each version (Build tab) -----------------------------------------------------------------------------------
function dossierView(m, d, { noShot = false } = {}) {
  const h = X.h;
  const c = m.c;
  const x = d.context || {};
  const list = (t, xs) => (xs?.length ? section(t, h('ul', { class: 'ds-list' }, xs.map((y) => h('li', { class: 'small' }, y)))) : null);
  const n = (k) => x.brief?.lines?.[k] || 0;
  const glance = x.brief ? h('div', { class: 'ds-glance' },
    h('div', {}, h('b', {}, x.brief.verdict || '—'), h('span', { class: 'muted small' }, 'copy verdict')),
    h('div', {}, h('b', {}, String(x.brief.blocking ?? 0)), h('span', { class: 'muted small' }, 'lines blocking')),
    h('div', {}, h('b', {}, `${n('PRESENT') + n('ACCEPTED')} / ${n('PRESENT') + n('ACCEPTED') + n('PARTIAL') + n('MISSING') + n('ALTERED')}`), h('span', { class: 'muted small' }, 'brief lines in the email')),
    h('div', {}, h('b', {}, String(x.comments?.count ?? 0)), h('span', { class: 'muted small' }, 'client comments read')),
    x.recent ? h('div', {}, h('b', {}, String(x.recent.count)), h('span', { class: 'muted small' }, `latest emails to compare (${x.recent.kind === 'client' ? 'client file' : 'studio file'})`)) : null) : null;
  return h('div', { class: `ds${noShot ? ' noshot' : ''}` },
    noShot ? null : h('div', { class: 'ds-shot' }, h('img', { src: `/render/${c.brand}/${c.id}/v${d.v}.jpg`, alt: `v${d.v}` }), d.figmaUrl ? h('a', { class: 'btn small ghost', href: d.figmaUrl, target: '_blank', rel: 'noopener' }, `v${d.v} in Figma ↗`) : null),
    h('div', {},
      h('div', { class: 'row', style: { marginBottom: '10px' } }, h('h3', {}, `Dossier · v${d.v}`), X.verdictPill(d.verdict), d.copy?.verdict ? X.copyPill({ copyVerdict: d.copy.verdict }) : null, h('span', { class: 'muted small' }, `${X.ago(d.at)} · ${d.by}`)),
      // 1 · at a glance
      section('At a glance', d.summary ? h('p', { class: 'small' }, d.summary) : null, glance),
      // 2 · what happens next, and who does it
      (d.next || []).length ? section('Next actions', h('ul', { class: 'ds-next' }, d.next.map((y) => h('li', {}, h('span', { class: `who w-${String(y.who).toLowerCase()}` }, y.who), h('span', { class: 'small' }, y.what))))) : section('Next actions', h('p', { class: 'small muted' }, 'Nothing open.')),
      // 3 · where everything is
      (x.sources || []).length ? section('Sources', h('ul', { class: 'ds-src' }, x.sources.map((y) => h('li', { class: 'small' }, h('span', { class: 'chip' }, y.label), ' ', h('a', { href: y.url, target: '_blank', rel: 'noopener' }, y.name), y.note ? h('span', { class: 'muted' }, ` · ${y.note}`) : null)))) : null,
      // 4 · the copy, line by line
      d.copy?.findings?.length ? list('Copy: lines to fix', d.copy.findings) : x.brief ? section('Copy', h('p', { class: 'small' }, `Every brief line is in the email (${x.brief.texts} texts read${x.brief.readAt ? `, ${X.ago(x.brief.readAt)}` : ''}). Footer, legal and nav aren’t checked.`)) : null,
      // 5 · what only eyes can check: the brief's design notes, and the team's notes
      (x.designNotes || []).length ? section('Design notes from the brief · check by eye', h('ul', { class: 'ds-list' }, x.designNotes.map((y) => h('li', { class: 'small' }, h('span', { class: 'muted' }, `${y.section}: `), y.text)))) : null,
      list('Check by eye', d.checks),
      (x.teamNotes || []).length ? section('Team notes (send, audience, offer, QA)', h('ul', { class: 'ds-list' }, x.teamNotes.map((y) => h('li', { class: 'small' }, y.text)))) : null,
      // 6 · what the client said
      x.comments ? section(`Client comments · ${x.comments.count}`, x.comments.latest.length ? h('ul', { class: 'ds-list' }, x.comments.latest.map((y) => h('li', { class: 'small' }, h('span', { class: 'muted' }, `${y.source} · ${y.by} · ${X.ago(y.at)}: `), y.text))) : h('p', { class: 'small muted' }, 'None.'), x.comments.notChecked?.length ? h('p', { class: 'small muted' }, `Not read: ${x.comments.notChecked.map((y) => y.source || y).join(', ')}`) : null) : null,
      // 7 · how it was made
      d.builtFrom?.length ? section('Built from', d.builtFrom.map((y) => h('div', { class: 'small' }, y.fileKey && y.nodeId ? h('a', { href: `https://www.figma.com/design/${y.fileKey}/?node-id=${String(y.nodeId).replace(':', '-')}`, target: '_blank', rel: 'noopener' }, y.name) : h('b', {}, y.name), y.taken?.length ? h('ul', { class: 'ds-list' }, y.taken.map((t) => h('li', {}, t))) : null))) : null,
      d.whatChanged ? section(`What changed since ${d.whatChanged.from}`, h('div', { class: 'small pre' }, d.whatChanged.notes || '—'), (d.decisionsApplied || []).length ? h('ul', { class: 'ds-list' }, d.decisionsApplied.map((y) => h('li', { class: 'small' }, y))) : null) : null,
      list('Why', d.why), list('Not done, and why', d.notDone), list('Signals from the team', d.signals),
      d.preflight?.fails?.length ? list('Checks not passed', d.preflight.fails) : null,
      d.assets ? section('Assets', h('p', { class: 'small' }, `${d.assets.pulled} pulled${d.assets.missing ? ` · ${d.assets.missing} missing` : ''}${d.assets.ai?.length ? ` · AI: ${d.assets.ai.join(', ')}` : ''}`), d.assets.used?.length ? h('ul', { class: 'ds-list' }, d.assets.used.map((u) => h('li', { class: 'small' }, `${u.row}: ${u.file}`))) : null) : null,
    ));
}

// ---- the mini timeline: an icon per event, a mini card on hover ---------------------------------------------------------------
const TL = { build: ['⚒', 'Maker built'], remix: ['⚒', 'Maker: new version'], review: ['✓', 'Bouncer'], approve: ['★', 'Approved'], suggest: ['✦', 'Suggested designs'], decision: ['✎', 'Your call'], comment: ['“', 'Client comment'], library: ['▤', 'Library'], plan: ['▦', 'Planned'], learn: ['◈', 'Learned'] };
export function tlStrip(events, { max = 12 } = {}) {
  const h = X.h;
  const list = (events || []).slice(0, max).reverse();
  if (!list.length) return null;
  return h('div', { class: 'tl', 'aria-label': 'Timeline' }, list.map((e) => h('span', { class: `tl-i k-${e.kind}`, 'data-tip': `${(TL[e.kind] || ['•', e.kind])[1]} · ${X.ago(e.at)}${e.who ? ` · ${e.who}` : ''}\n${String(e.text || '').slice(0, 200)}` }, (TL[e.kind] || ['•'])[0])));
}
function tlMini(events) {
  const h = X.h;
  return (events || []).length ? h('div', { class: 'vc-tl' }, h('div', { class: 'muted small' }, 'Lately'), events.slice(0, 4).map((e) => h('div', { class: 'vc-tl-row' }, h('span', { class: `tl-i k-${e.kind}` }, (TL[e.kind] || ['•'])[0]), h('div', {}, h('div', { class: 'small' }, String(e.text || '').slice(0, 90)), h('div', { class: 'muted small' }, `${X.ago(e.at)} · ${e.who || ''}`))))) : null;
}

// ---- Compare: the email in review next to the brand's latest emails (client file first), to scan for what's out of line --
function compareView(m) {
  const h = X.h;
  const c = m.c;
  const f = m.files || {};
  const st = f.status || {};
  const v = m.v || st.version;
  const load = async (refresh) => {
    m.recentBusy = true; m.refresh();
    try { m.recent = await X.api(`/api/brands/${c.brand}/recent${refresh ? '/refresh' : ''}`, refresh ? { method: 'POST' } : undefined); } catch (e) { m.recent = { error: e.message, emails: [] }; }
    m.recentBusy = false; m.refresh();
  };
  if (!m.recent && !m.recentBusy) load(false);
  const r = m.recent || { emails: [] };
  const src = r.source || {};
  const clientTried = (r.tried || []).find((t) => t.kind === 'client');
  const fmt = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : 'no date');
  const banner = src.kind === 'client'
    ? h('div', { class: 'cmp-src ok small' }, `Client file · ${src.name || src.fileName}`, src.lastModified ? ` · edited ${X.ago(src.lastModified)}` : '', ` · ${r.emails.length} newest of ${src.total}`)
    : src.kind === 'studio'
      ? h('div', { class: 'cmp-src warn small' }, h('b', {}, 'Not the client file. '), `Showing the studio’s file (${src.name || src.fileName}).`, clientTried ? ` The client file can’t be read: ${clientTried.error || clientTried.skipped}.` : ' No client file is set for this brand (Brands → Figma → client file).', ' Client edits made after the move to their file won’t show here.')
      : r.error ? h('div', { class: 'cmp-src warn small' }, r.error) : null;
  const open = m.cmpOpen ? r.emails.find((e) => e.id === m.cmpOpen) : null;
  const mine = h('figure', { class: 'cmp-col mine' },
    h('figcaption', {}, h('b', {}, `In review · v${v}`), h('span', { class: 'muted small' }, st.send || '')),
    h('div', { class: 'cmp-img' }, h('img', { src: `/render/${c.brand}/${c.id}/v${v}.jpg`, alt: 'The email in review' })));
  const col = (e) => h('figure', { class: `cmp-col${m.cmpOpen === e.id ? ' on' : ''}`, onclick: () => { m.cmpOpen = m.cmpOpen === e.id ? null : e.id; m.refresh(); } },
    h('figcaption', {}, h('b', { title: e.name }, fmt(e.date)), h('span', { class: 'small cmp-name', title: e.name }, e.name), h('span', { class: 'muted small' }, [e.page, e.section].filter(Boolean).join(' / '))),
    h('div', { class: 'cmp-img' }, e.thumb ? h('img', { loading: 'lazy', src: `/thumbs/${c.brand}/${e.thumb}`, alt: e.name }) : h('div', { class: 'muted small cmp-none' }, 'No preview')),
    h('a', { class: 'small', href: e.url, target: '_blank', rel: 'noopener', onclick: (ev) => ev.stopPropagation() }, 'Figma ↗'));
  return h('div', { class: 'cmp' },
    h('div', { class: 'row spread cmp-head' },
      h('div', {}, h('h3', {}, 'Compare with the latest emails'), h('p', { class: 'small muted' }, 'Newest first. Click one to open it full size next to this email.')),
      h('div', { class: 'row' }, m.recentBusy ? h('span', { class: 'pill info' }, 'reading Figma…') : null, r.at ? h('span', { class: 'muted small' }, `read ${X.ago(r.at)}`) : null,
        h('button', { class: 'small ghost', disabled: m.recentBusy, onclick: () => load(true) }, '↻ Read again'),
        h('button', { class: 'small', onclick: () => { m.compare = false; m.cmpOpen = null; m.refresh(); } }, '← Back to review'))),
    banner,
    open ? h('div', { class: 'cmp-pair' },
      h('div', {}, h('div', { class: 'small' }, h('b', {}, `In review · v${v}`)), h('div', { class: 'cmp-big' }, h('img', { src: `/render/${c.brand}/${c.id}/v${v}.jpg`, alt: 'In review' }))),
      h('div', {}, h('div', { class: 'row spread small' }, h('b', {}, `${fmt(open.date)} · ${open.name}`), h('span', {}, h('a', { href: open.url, target: '_blank', rel: 'noopener' }, 'Figma ↗'), ' ', h('button', { class: 'small ghost', onclick: () => { m.cmpOpen = null; m.refresh(); } }, '✕'))), h('div', { class: 'cmp-big' }, open.thumb ? h('img', { src: `/thumbs/${c.brand}/${open.thumb}`, alt: open.name }) : h('p', { class: 'muted small' }, 'No preview')))) : null,
    h('div', { class: 'cmp-strip' }, mine, r.emails.map(col),
      !r.emails.length && !m.recentBusy ? h('p', { class: 'muted small' }, 'No emails found yet.') : null));
}

// ---- Build & review: the action tab. The email (sharp, scrollable, zoom at will) next to every call that needs you ----------
// "Ask Claude" on a finding or a fix: the chat opens beside the card with the email, the version and the finding
const askFinding = (c, v, x, kind = 'finding') => {
  const lines = [kind === 'fix' ? 'Talk me through a fix Claude made on this email.' : 'Help me decide on a finding from the review.',
    `Email: ${short(c.title, brandOf(c.brand).name)} · ${brandOf(c.brand).name} · v${v} [${c.brand}/${c.id}]`,
    `${kind === 'fix' ? 'Fix' : 'Finding'}${x.n ? ` ${x.n}` : ''}${x.sev ? ` (${x.sev}${x.owner ? `, for ${x.owner}` : ''})` : ''}: ${String(x.title || '').replace(/^Row \d+:\s*/, '')}`,
    x.rowName || x.row ? `Where: row ${x.row || ''}${x.rowName ? ` · ${x.rowName}` : ''}` : null,
    x.design ? `The email says: “${x.design}”` : null,
    x.brief ? `The brief says: “${x.brief}”` : null,
    x.evidence || x.hint ? `Evidence: ${x.evidence || x.hint}` : null,
    x.suggest ? `The Bouncer suggests: ${x.suggest.call} (${x.suggest.why})` : null,
    x.full ? `What was done: ${x.full}` : null,
    kind === 'fix' ? 'Was this the right change? Anything I should check on the design before approving?' : 'Should I Fix it, Leave it as is, or ask the client? Say what you’d do, why, and what the fix would change on the design.'];
  X.askClaude(lines.filter(Boolean).join('\n'));
};
const askBtn = (c, v, x, kind) => X.h('button', { class: 'small ask-claude', title: 'Talk this through with Claude', onclick: (e) => { e.stopPropagation(); askFinding(c, v, x, kind); } }, X.h('span', { class: 'ask-mark', 'aria-hidden': 'true' }, '✳'), 'Ask Claude');
function reviewTab(m) {
  const h = X.h;
  const c = m.c;
  const f = m.files || {};
  const st = f.status || {};
  if (!st.version || ['queued', 'building'].includes(st.state)) return buildTab(m);
  if (m.compare) return compareView(m);
  const v = m.v || st.version;
  const decided = f.decisions || [];
  // calls belong to the version the Bouncer checked: on a newer version (a person's reviewed one) they are history
  const stale = st.copyVersion && st.copyVersion !== st.version;
  const delivered = ['approved', 'delivered'].includes(st.state);
  const fx = stale || delivered ? [] : (f.review?.findings || []).map((x, i) => ({ ...x, n: i + 1, owner: x.sev === 'HIGH' ? 'Maker' : 'Your call', source: 'Bouncer' }));
  const extra = stale || delivered ? [] : [
    ...(f.assets?.assets || []).filter((a) => !a.file).map((a) => ({ sev: 'MEDIUM', owner: 'Your call', title: `File not downloaded: ${a.name}`, evidence: a.error, source: a.from })),
    ...(f.assets?.assets || []).filter((a) => a.ai).map((a) => ({ sev: 'MEDIUM', owner: 'Your call', title: `AI-generated file: ${a.name}`, evidence: 'Needs the client’s OK before it can be used.', source: a.from })),
    ...(st.blockers || []).map((b2) => ({ sev: 'HIGH', owner: 'Your call', title: b2, source: 'Maker' })),
  ].map((x, i) => ({ ...x, n: fx.length + i + 1 }));
  const directions = fx.filter((x) => x.sev === 'INFO');
  const all = [...fx.filter((x) => x.sev !== 'INFO'), ...extra];
  const decisionOf = (x) => decided.find((d) => d.finding && d.finding.title === x.title && (d.finding.design || '') === (x.design || '') && d.version === st.version);
  const open = all.filter((x) => !decisionOf(x));
  const done = all.filter((x) => decisionOf(x));
  m.zoom = m.zoom || 1;

  // the email
  const shot = h('div', { class: `rx-shot${m.pinMode ? ' pinning' : ''}` });
  const inner = h('div', { class: 'rx-inner', style: { width: `${Math.round(m.zoom * 100)}%` } });
  const img = h('img', { src: `/render/${c.brand}/${c.id}/v${v}.jpg`, alt: `v${v}`, draggable: 'false', onerror: (e) => { if (st.thumb && !e.target.dataset.fb) { e.target.dataset.fb = '1'; e.target.src = thumbUrl(c.brand, st.thumb, st.updatedAt); } } });
  inner.append(img);
  const focusOn = (x) => { m.focus = x; if (m.zoom < 1.5) m.zoom = 1.5; m.refresh(); };
  if (v === st.version) {
    for (const x of all.filter((y) => y.x != null)) {
      const on = m.focus?.n === x.n;
      inner.append(h('button', { class: `rx-box${on ? ' on' : ''}${decisionOf(x) ? ' done' : ''}`, style: { left: `${x.x}%`, top: `${x.y}%`, width: `${Math.max(x.w || 4, 2)}%`, height: `${Math.max(x.h || 1, 0.6)}%` }, 'aria-label': `Call ${x.n}: ${x.title}`, onclick: (e) => { e.stopPropagation(); focusOn(x); } }, h('span', { class: 'rx-n' }, x.n)));
    }
    for (const d of decided.filter((y) => y.call === 'pin' && y.x != null)) inner.append(h('span', { class: 'rx-pin', style: { left: `${d.x}%`, top: `${d.y}%` }, 'data-tip': d.note }, '✎'));
  }
  // pin an edit: click the email, write it right there
  inner.addEventListener('click', (e) => {
    if (!m.pinMode) return;
    const r = inner.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 100;
    const y = ((e.clientY - r.top) / r.height) * 100;
    inner.querySelector('.rx-pop')?.remove();
    const input = h('textarea', { placeholder: 'What should change here?', rows: 2 });
    const pop = h('div', { class: 'rx-pop', style: { left: `${x}%`, top: `${y}%` }, onclick: (ev) => ev.stopPropagation() }, input,
      h('div', { class: 'row' }, X.act('Pin it', async () => { if (!input.value.trim()) throw new Error('Write the change first.'); await X.api(`/api/emails/${c.brand}/${c.id}/decisions`, { method: 'POST', body: { call: 'pin', note: input.value.trim(), x, y } }); m.pinMode = false; m.refresh(); }, 'small primary'), h('button', { class: 'small ghost', onclick: () => pop.remove() }, 'Cancel')));
    inner.append(pop);
    setTimeout(() => input.focus(), 0);
  });
  shot.append(inner);
  // zoom at will: Ctrl/⌘ + scroll on the email, or the − + buttons; the spot under the pointer stays put
  const setZoom = (z, cx = null, cy = null) => {
    const nz = Math.max(1, Math.min(3, z));
    const r = shot.getBoundingClientRect();
    const px = cx == null ? shot.clientWidth / 2 : cx - r.left;
    const py = cy == null ? shot.clientHeight / 2 : cy - r.top;
    const fx2 = (shot.scrollLeft + px) / inner.offsetWidth, fy2 = (shot.scrollTop + py) / inner.offsetHeight;
    m.zoom = nz;
    inner.style.width = `${Math.round(nz * 100)}%`;
    zl.textContent = `${Math.round(nz * 100)}%`;
    shot.scrollLeft = fx2 * inner.offsetWidth - px;
    shot.scrollTop = fy2 * inner.offsetHeight - py;
  };
  shot.addEventListener('wheel', (e) => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); setZoom(m.zoom * Math.exp(-e.deltaY * 0.004), e.clientX, e.clientY); }, { passive: false });
  shot.addEventListener('scroll', () => { m.scroll = { left: shot.scrollLeft, top: shot.scrollTop }; });
  const zl = h('span', { class: 'mono small rx-zl' }, `${Math.round(m.zoom * 100)}%`);
  requestAnimationFrame(() => {
    const go2 = () => {
      if (m.focus?.x != null) { shot.scrollLeft = ((m.focus.x + (m.focus.w || 0) / 2) / 100) * inner.offsetWidth - shot.clientWidth / 2; shot.scrollTop = ((m.focus.y + (m.focus.h || 0) / 2) / 100) * inner.offsetHeight - shot.clientHeight / 2.6; }
      else if (m.scroll) { shot.scrollLeft = m.scroll.left; shot.scrollTop = m.scroll.top; }
    };
    if (img.complete) go2(); else img.addEventListener('load', go2, { once: true });
  });
  const tools = h('div', { class: 'rx-tools' },
    (st.versions || []).length > 1 ? h('div', { class: 'seg' }, st.versions.map((x) => h('button', { type: 'button', class: v === x.v ? 'on' : '', onclick: () => { m.v = x.v; m.focus = null; m.refresh(); } }, `v${x.v}`))) : h('span', { class: 'chip' }, `v${v}`),
    h('div', { class: 'cv-group' }, h('button', { class: 'small ghost', title: 'Zoom out', onclick: () => setZoom(m.zoom / 1.25) }, '−'), zl, h('button', { class: 'small ghost', title: 'Zoom in (or Ctrl/⌘ + scroll on the email)', onclick: () => setZoom(m.zoom * 1.25) }, '+'), h('button', { class: 'small ghost', onclick: () => { m.focus = null; setZoom(1); shot.scrollTop = 0; } }, 'Fit')),
    h('button', { class: `small${m.pinMode ? ' primary' : ''}`, onclick: () => { m.pinMode = !m.pinMode; m.refresh(); } }, m.pinMode ? 'Click the email…' : '✎ Pin an edit'),
    h('button', { class: 'small', title: 'This email next to the brand’s latest 30, newest first', onclick: () => { m.compare = true; m.refresh(); } }, '⇆ Compare with latest'),
    v === st.version ? h('button', { class: 'small ghost', title: 'Someone changed this frame in Figma: keep this version as it was and save the frame as the next version', onclick: async () => { const notes = prompt(`What changed in Figma since v${st.version}?`); if (!notes || !notes.trim()) return; try { await X.api(`/api/emails/${c.brand}/${c.id}/new-version`, { method: 'POST', body: { notes: notes.trim(), by: 'You · edited in Figma' } }); X.toast(`Saved as v${st.version + 1}. The Bouncer checks it now.`); m.v = null; await reload(); m.refresh(); } catch (e) { X.toast(e.message); } } }, `＋ Save Figma edits as v${st.version + 1}`) : null,
    st.figmaUrl ? h('a', { class: 'btn small ghost', href: (st.versions || []).find((x) => x.v === v)?.figmaUrl || st.figmaUrl, target: '_blank', rel: 'noopener' }, 'Figma ↗') : null);

  // the calls
  const decide = (x, call, note = '') => async () => {
    await X.api(`/api/emails/${c.brand}/${c.id}/decisions`, { method: 'POST', body: { call, note, finding: { title: x.title, design: x.design || '', brief: x.brief || '', units: x.units || [], sev: x.sev } } });
    if (call === 'pedro') { try { await navigator.clipboard.writeText(`${short(c.title, brandOf(c.brand).name)} · v${st.version}\n${x.title}${x.rowName ? ` (${x.rowName})` : ''}${x.design ? `\nThe email says: “${x.design}”` : ''}${x.brief ? `\nThe brief says: “${x.brief}”` : ''}\nWhich is right?`); } catch {} X.toast('Copied for Pedro: paste it yourself (the studio never sends).'); }
    m.focus = null;
    m.writing = null;
    await reload();
    m.refresh();
  };
  const callCard = (x) => {
    const on = m.focus?.n === x.n;
    const writing = m.writing === x.n;
    const note = h('textarea', { rows: 2, placeholder: 'Your instruction for the maker (optional with Fix it)' });
    return h('div', { class: `rx-call${on ? ' on' : ''}`, onclick: () => (x.x != null ? focusOn(x) : null) },
      h('div', { class: 'row spread' },
        h('div', { class: 'row' }, h('span', { class: 'rv-n' }, x.n), h('span', { class: `pill ${SEV[x.sev]?.[0] || 'plain'}` }, SEV[x.sev]?.[1] || x.sev), h('span', { class: 'chip' }, x.owner)),
        x.x != null ? h('button', { class: 'linklike small', onclick: (e) => { e.stopPropagation(); focusOn(x); } }, `⌖ Row ${x.row}${x.rowName ? ` · ${x.rowName}` : ''}`) : h('span', { class: 'muted small' }, x.source)),
      h('div', { class: 'rv-title' }, x.title.replace(/^Row \d+:\s*/, '')),
      x.diff && diffView(x.diff) ? [h('div', { class: 'rx-sum' }, diffSummary(x.diff)), diffView(x.diff)]
        : x.design || x.brief ? h('div', { class: 'rx-diff' }, x.design ? h('div', {}, h('span', { class: 'lbl' }, 'Email'), h('q', {}, x.design)) : null, x.brief ? h('div', {}, h('span', { class: 'lbl' }, x.title.includes('not in the brief') ? 'Closest' : x.title.startsWith('Check by eye') ? 'Asked' : 'Brief'), h('q', {}, x.brief)) : null) : null,
      x.evidence || x.hint ? h('div', { class: 'small muted' }, x.evidence || x.hint) : null,
      // the Bouncer's own call: where else this text is, and what to do with it
      x.suggest ? h('div', { class: `rx-suggest s-${x.suggest.call}` }, h('b', {}, x.suggest.call === 'leave' ? 'Suggested: Leave as is' : 'Suggested: Remove it'), h('span', { class: 'small' }, ` · ${x.suggest.why}`)) : null,
      h('div', { class: 'row', onclick: (e) => e.stopPropagation() }, src(x.source || 'Bouncer')),
      writing ? h('div', { class: 'stack', onclick: (e) => e.stopPropagation() }, note, h('div', { class: 'row' }, X.act('Send to the maker', async () => decide(x, 'fix', note.value.trim())(), 'small primary'), h('button', { class: 'small ghost', onclick: () => { m.writing = null; m.refresh(); } }, 'Cancel'))) : null,
      !writing ? h('div', { class: 'row', onclick: (e) => e.stopPropagation() },
        X.act(x.suggest?.call === 'fix' && x.title.includes('not in the brief') ? 'Remove it' : 'Fix it', decide(x, 'fix', x.suggest?.call === 'fix' ? `Remove “${x.design}”: ${x.suggest.why}` : ''), `small${x.suggest?.call === 'leave' ? '' : ' primary'}`),
        x.design || x.units?.length ? X.act('Leave as is', decide(x, 'leave', x.suggest?.call === 'leave' ? x.suggest.why : ''), `small${x.suggest?.call === 'leave' ? ' primary' : ''}`) : null,
        X.act('Ask Pedro', decide(x, 'pedro'), 'small ghost'),
        h('button', { class: 'small ghost', onclick: () => { m.writing = x.n; m.refresh(); } }, 'Write my own'),
        askBtn(c, st.version, x)) : null);
  };
  const callName = { fix: 'Fix it', leave: 'Left as is', pin: 'Your pin', pedro: 'Asked Pedro' };
  // what was done on this version: the maker's report read into one line and one row per fix (the Review Desk's card),
  // the full text one click away. No wall of text: the numbers and the tags say it.
  const doneCard = (d) => {
    const R = readReport(d.summary);
    const count = (k) => R.items.filter((i) => i.kind === k).reduce((n, i) => n + Math.max(1, i.nums.length), 0);
    const fixed = count('done'), fine = count('fine'), todo = count('todo');
    const head = R.items.length ? [fixed ? `${fixed} fixed` : R.unchanged ? 'Nothing had to change on the design' : null, fine ? `${fine} already fine` : null, todo ? `${todo} still open` : null].filter(Boolean).join(' · ') : sentences(R.intro)[0] || '';
    const shown = R.items.filter((i) => i.kind !== 'left'), left = R.items.filter((i) => i.kind === 'left');
    const titleOf = (i) => i.label || (all.find((x) => x.n === i.nums[0])?.title || '').replace(/^Row \d+:\s*/, '').slice(0, 60) || `Fix ${i.nums[0]}`;
    const from = d.builtFrom?.[0];
    return h('section', { class: 'wd' },
      h('header', { class: 'wd-head' },
        h('span', { class: 'wd-ok', 'aria-hidden': 'true' }, '✓'),
        h('b', {}, `v${d.v} built`),
        h('span', { class: 'wd-meta' }, [d.by, X.ago(d.at)].filter(Boolean).join(' · '))),
      head ? h('div', { class: 'wd-sum' }, head) : null,
      shown.length ? h('ol', { class: 'wd-list' }, shown.map((i) => h('li', { class: `wd-${i.kind}` },
        h('details', {}, h('summary', {},
          h('span', { class: 'wd-n' }, i.nums.join(' · ')),
          h('span', { class: 'wd-main' }, h('span', { class: 'wd-top' }, h('b', {}, titleOf(i)), h('span', { class: `tag ${i.kind === 'todo' ? 'warn' : i.kind === 'done' ? 'ok' : 'plain'}` }, i.tag)), i.line ? h('span', { class: 'wd-line' }, i.line) : null)),
          h('p', { class: 'wd-full' }, i.full),
          h('div', { class: 'wd-ask' }, askBtn(c, d.v, { n: i.nums.join(', '), title: titleOf(i), full: i.full }, 'fix')))))) : null,
      left.length ? h('div', { class: 'wd-foot' }, `Left as is: ${left.flatMap((i) => i.nums).join(', ')}`) : null,
      R.preflight ? h('div', { class: 'wd-foot' }, `Preflight: ${R.preflight}`) : null,
      !R.items.length && (d.next || []).length ? h('div', { class: 'wd-foot' }, `Next: ${d.next.slice(0, 2).map((n) => `${n.who}: ${String(n.what).slice(0, 70)}`).join(' · ')}`) : null,
      d.summary ? h('details', { class: 'wd-more' }, h('summary', {}, 'Claude’s full report'), String(d.summary).split(/\n\s*\n/).map((t) => h('p', {}, t))) : null,
      h('div', { class: 'wd-acts' },
        d.figmaUrl ? h('a', { class: 'btn small ink', href: d.figmaUrl, target: '_blank', rel: 'noopener' }, `Open v${d.v} in Figma`, h('span', { class: 'caret', 'aria-hidden': 'true' }, '▸')) : null,
        from ? h('span', { class: 'wd-from' }, 'from ', from.fileKey && from.nodeId ? h('a', { href: `https://www.figma.com/design/${from.fileKey}/?node-id=${String(from.nodeId).replace(':', '-')}`, target: '_blank', rel: 'noopener' }, from.name) : from.name) : null));
  };
  const dossier = (f.dossiers || []).find((d) => d.v === v) || (f.dossiers || [])[0];
  return h('div', { class: 'rx' },
    h('div', { class: 'rx-left' }, tools, shot),
    h('div', { class: 'rx-right' },
      dossier ? doneCard(dossier) : null,
      st.pm?.status ? h('div', { class: `rx-pm ${st.pm.verified ? 'ok' : 'warn'}` }, h('b', {}, st.pm.verified ? `✓ ${st.state === 'approved' ? 'Approved' : 'Sent'} · board status is now “${st.pm.status}”` : `⚠ Status not confirmed: the board says “${st.pm.status}”, expected “${st.pm.wanted}”`), h('div', { class: 'small' }, `Next: ${st.pm.next}`)) : null,
      h('div', { class: 'row spread rx-head' }, h('h3', {}, delivered ? 'Delivered' : open.length ? `${open.length} call${open.length > 1 ? 's' : ''} need${open.length > 1 ? '' : 's'} you` : 'Nothing needs your call'), h('div', { class: 'row' }, st.copyVerdict ? X.copyPill(st) : null, X.verdictPill(st.verdict))),
      v !== st.version ? h('p', { class: 'small muted' }, `You’re looking at v${v}. The calls are for v${st.version}.`) : null,
      delivered ? h('p', { class: 'small' }, `✓ Delivered${st.approvedBy ? ` · ${st.approvedBy}` : ''}. ${stale ? `The Bouncer’s calls were on v${st.copyVersion} (the earlier draft); v${st.version} is the reviewed version.` : ''}`) : stale ? h('p', { class: 'small muted' }, `The Bouncer checked v${st.copyVersion}; v${st.version} hasn’t been checked yet.`) : null,
      open.map(callCard),
      directions.length && !delivered && !stale ? h('details', { class: 'rx-dir' }, h('summary', { class: 'small' }, `From the brief · ${directions.length} direction${directions.length > 1 ? 's' : ''} for reference`), directions.map((x) => h('div', { class: 'small rx-dir-row' }, h('b', {}, x.title.replace(/^Direction · /, '')), h('div', { class: 'muted' }, x.brief)))) : null,
      !all.length && !delivered && !stale ? h('p', { class: 'small muted' }, st.copyVerdict ? 'The Bouncer found nothing to fix on this version.' : 'The Bouncer hasn’t checked this version yet.') : null,
      progressStrip(m),
      done.length || decided.some((d) => d.call === 'pin') ? h('div', { class: 'rx-done' }, h('div', { class: 'row spread' }, h('div', { class: 'muted small' }, 'Decided'), (() => { const k = decided.filter((d) => !d.sent && ['fix', 'pin'].includes(d.call) && d.version === st.version).length; return k && !X.liveJob(c) ? runFixes(m, k) : null; })()),
        done.map((x) => h('div', { class: 'small rx-drow' }, h('span', { class: 'rv-n' }, x.n), h('span', {}, x.title.replace(/^Row \d+:\s*/, '')), h('b', {}, callName[decisionOf(x).call]), decisionOf(x).sent ? h('span', { class: 'chip' }, 'sent') : h('button', { class: 'small ghost', title: 'Undo this call', onclick: async () => { await X.api(`/api/emails/${c.brand}/${c.id}/decisions/${decisionOf(x).n}`, { method: 'DELETE' }); m.refresh(); } }, 'Undo'))),
        decided.filter((d) => d.call === 'pin').map((d) => h('div', { class: 'small rx-drow' }, h('span', { class: 'rv-n' }, '✎'), h('span', {}, d.note), h('b', {}, `v${d.version}`), d.sent ? h('span', { class: 'chip' }, 'sent') : h('button', { class: 'small ghost', onclick: async () => { await X.api(`/api/emails/${c.brand}/${c.id}/decisions/${d.n}`, { method: 'DELETE' }); m.refresh(); } }, '✕')))) : null,
      dossier ? h('details', { class: 'rx-more', open: m.dossierOpen ?? false, ontoggle: (e) => (m.dossierOpen = e.target.open) }, h('summary', {}, `Dossier · v${dossier.v}`, h('span', { class: 'muted small' }, ` · ${(dossier.next || []).length} next actions`)), dossierView(m, dossier, { noShot: true })) : null,
      h('details', { class: 'rx-more' }, h('summary', {}, 'Client comments'), X.commentsPanel(brandOf(c.brand), { id: c.id, title: c.title }, f, () => m.refresh())),
    ));
}

// the maker's report, read into rows (the same reading as the Review Desk's "is on the desk" card)
const sentences = t => String(t||"").replace(/\s+/g," ").trim().split(/(?<=[.!?])\s+(?=[A-Z0-9“"«(])/).map(x=>x.trim()).filter(Boolean);
function readReport(summary){
  const paras = String(summary||"").split(/\n\s*\n/).map(p=>p.trim()).filter(Boolean);
  const items = [], rest = [];
  let preflight = null;
  for (const p of paras) {
    const m = /^((?:fix(?:es)?|findings?)\s+[\d][\d\s,/&+and fix]*?)\s*(?:\(([^)]{1,80})\))?\s*:\s*([\s\S]+)$/i.exec(p);
    if (!preflight && /preflight/i.test(p)) { const q = p.replace(/\([^)]*\)/g, ""), st = /\b(UNVERIFIED|PASS(?:ED)?|FAIL(?:ED)?|READY|BLOCKED|OK)\b/.exec(q), fl = /\b(no fails?|\d+ fails?|no warnings?|\d+ warnings?)\b/i.exec(q); if (st) preflight = `${st[1]}${fl ? ` · ${fl[1].toLowerCase()}` : ""}`; }
    if (!m) { rest.push(p); continue; }
    const nums = (m[1].match(/\d+/g)||[]).map(Number), body = m[3].trim(), low = body.toLowerCase();
    let kind = "done", tag = "Done";
    if (/^left as is|left (it )?as is, as you/.test(low)) { kind = "left"; tag = "Left as is"; }
    else if (/^not done|^skipped|couldn'?t|could not|stays with|left for|needs (you|the client|the designer)/.test(low)) {
      kind = "todo"; const who = /stays with the (designer|client)|for the (designer|client)|needs the (designer|client)/.exec(low); tag = who ? `Not done · ${(who[1]||who[2]||who[3])[0].toUpperCase()+(who[1]||who[2]||who[3]).slice(1)}` : "Not done"; }
    else if (/^nothing to|already (in place|there|done|had|fine|follow)|was already|kept it|no change/.test(low)) { kind = "fine"; tag = "Already fine"; }
    let ss = sentences(body.replace(/^(not done|done|skipped|left as is)[.,:;]?\s*/i, ""));
    let line = ss[0] || body; if (line.length < 30 && ss[1]) line = `${line} ${ss[1]}`;
    if (kind==="left" && !ss.length) line = "";
    items.push({nums, label: m[2] ? m[2][0].toUpperCase()+m[2].slice(1) : "", kind, tag, line: line.replace(/^\w/, c=>c.toUpperCase()), full: body});
  }
  const intro = rest[0] || "";
  const unchanged = /didn'?t need any changes|no changes (were|to the design)|design (is|was) unchanged/i.test(intro);
  return {items, rest, preflight, unchanged, intro};
}
