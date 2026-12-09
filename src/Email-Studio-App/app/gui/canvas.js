// The studio canvas: every brand's briefs and emails as cards on a board you can pan, zoom and arrange.
// A card opens a modal with everything about that email and the one action that moves it forward:
// read the brief → find a design (search the library, or let the studio suggest three) → build → review → approve.
// Positions are saved in studio/data/canvas.json. The DOM is kept between app refreshes so the view never jumps.

const STAGES = [
  ['brief', 'Brief'],
  ['design', 'Find a design'],
  ['build', 'Build'],
  ['checking', 'Reviewer'],
  ['review', 'Your review'],
  ['approved', 'Approved'],
];
const STAGE_INDEX = { brief: 0, design: 1, build: 2, designing: 2, blocked: 2, checking: 3, review: 4, approved: 5, done: 5 };
const STAGE_LABEL = { brief: 'Waiting on brief', design: 'Find a design', build: 'Ready to build', designing: 'Designing…', blocked: 'Blocked', checking: 'Reviewer checking…', review: 'Your review', approved: 'Approved', done: 'Done' };
const STAGE_TONE = { brief: 'plain', design: 'info', build: 'info', designing: 'warn', blocked: 'bad', checking: 'warn', review: 'warn', approved: 'ok', done: 'ok' };
const CARD_W = 236;
const CARD_H = 128;
const GAP_X = 20;
const GAP_Y = 18;
const COLS = 4;
const AREA_PAD = 24;
const AREA_HEAD = 64;

let X = null; // helpers from app.js
const C = {
  root: null,
  world: null,
  data: null,
  view: { x: 40, y: 96, z: 0.9 },
  layout: { areas: {}, cards: {} },
  dragging: false,
  loading: null,
  modal: null, // { card, mode: 'main'|'search' }
  filter: '',
  saveTimer: null,
};

// Find a design for one email, from anywhere (the Studio's card): the same search + suggest modal
export function findDesign(c, helpers, onDone) {
  X = helpers;
  if (!C.data?.brands?.some((b) => b.slug === c.brand)) C.data = { brands: [{ slug: c.brand, name: c.brandName || c.brand, cards: [c] }] };
  C.onPick = onDone;
  openModal(c, 'search');
}

export function viewCanvas(main, helpers) {
  X = helpers;
  main.classList.add('main-canvas');
  if (!C.root) build();
  main.append(C.root);
  reload();
}

// ---- data ---------------------------------------------------------------------------------------------------------------
async function reload() {
  if (C.loading) return C.loading;
  C.loading = (async () => {
    try {
      const d = await X.api('/api/canvas');
      C.data = d;
      C.layout = { areas: d.layout?.areas || {}, cards: d.layout?.cards || {} };
      if (d.layout?.view && !C.viewSet) {
        C.view = d.layout.view;
        C.viewSet = true;
      }
      if (!C.dragging) draw();
      if (C.modal) refreshModal();
    } catch (e) {
      X.toast(e.message, true);
    } finally {
      C.loading = null;
    }
  })();
  return C.loading;
}
function saveLayout(patch) {
  for (const [k, v] of Object.entries(patch.areas || {})) C.layout.areas[k] = v;
  for (const [k, v] of Object.entries(patch.cards || {})) C.layout.cards[k] = v;
  C.pending = { areas: { ...(C.pending?.areas || {}), ...(patch.areas || {}) }, cards: { ...(C.pending?.cards || {}), ...(patch.cards || {}) }, view: patch.view || C.pending?.view };
  clearTimeout(C.saveTimer);
  C.saveTimer = setTimeout(async () => {
    const body = C.pending;
    C.pending = null;
    try {
      await X.api('/api/canvas/layout', { method: 'PUT', body });
    } catch {}
  }, 400);
}

// ---- the board ----------------------------------------------------------------------------------------------------------------
function build() {
  const h = X.h;
  C.world = h('div', { class: 'cv-world' });
  const search = h('input', { type: 'search', class: 'cv-find', placeholder: 'Find a brief…', oninput: (e) => { C.filter = e.target.value.trim().toLowerCase(); draw(); } });
  C.zoomLabel = h('span', { class: 'cv-zoom mono' }, '90%');
  const tools = h('div', { class: 'cv-tools' },
    search,
    h('div', { class: 'cv-group' },
      h('button', { class: 'small ghost', title: 'Zoom out', onclick: () => zoomBy(1 / 1.2) }, '−'),
      C.zoomLabel,
      h('button', { class: 'small ghost', title: 'Zoom in', onclick: () => zoomBy(1.2) }, '+'),
      h('button', { class: 'small ghost', title: 'Fit everything on screen', onclick: fit }, 'Fit'),
    ),
    X.act('Sync boards', async () => {
      for (const b of C.data?.brands || []) await X.api(`/api/brands/${b.slug}/sync`, { method: 'POST' });
      await reload();
      X.toast('Boards synced: every brief and its linked docs read again.');
    }, 'small'),
  );
  const legend = h('div', { class: 'cv-legend' }, Object.entries(STAGE_LABEL).filter(([k]) => k !== 'done').map(([k, v]) => h('span', { class: `pill ${STAGE_TONE[k]}` }, v)));
  C.empty = h('div', { class: 'cv-empty card' }, h('h2', {}, 'No brands yet'), h('p', { class: 'muted' }, 'Add a brand in Brands, then Sync boards: every brief appears here as a card.'));
  C.root = h('div', { class: 'cv' }, C.world, tools, legend, C.empty);
  bindPanZoom();
  window.addEventListener('keydown', (e) => {
    if (!C.root.isConnected) return;
    if (e.key === 'Escape' && C.modal) closeModal();
    if (e.target.closest?.('input, textarea, select')) return;
    if ((e.key === '=' || e.key === '+') && !e.metaKey && !e.ctrlKey) zoomBy(1.2);
    if (e.key === '-' && !e.metaKey && !e.ctrlKey) zoomBy(1 / 1.2);
    if (e.key === '0' && e.shiftKey) fit();
  });
}

function areaPos(slug, i) {
  return C.layout.areas[slug] || { x: i * (COLS * (CARD_W + GAP_X) + AREA_PAD * 2 + 80), y: 0 };
}
function cardPos(slug, id, n) {
  return C.layout.cards[`${slug}/${id}`] || { x: AREA_PAD + (n % COLS) * (CARD_W + GAP_X), y: AREA_HEAD + Math.floor(n / COLS) * (CARD_H + GAP_Y) };
}

function draw() {
  const h = X.h;
  const brands = C.data?.brands || [];
  C.empty.style.display = brands.length ? 'none' : '';
  const nodes = [];
  brands.forEach((b, i) => {
    const pos = areaPos(b.slug, i);
    const cards = b.cards.filter((c) => !C.filter || `${c.title} ${c.subject || ''} ${c.template || ''}`.toLowerCase().includes(C.filter));
    let w = COLS * (CARD_W + GAP_X) - GAP_X + AREA_PAD * 2;
    let hgt = AREA_HEAD + CARD_H + AREA_PAD;
    const cardEls = cards.map((c, n) => {
      const p = cardPos(b.slug, c.id, n);
      w = Math.max(w, p.x + CARD_W + AREA_PAD);
      hgt = Math.max(hgt, p.y + CARD_H + AREA_PAD);
      return cardEl(b, c, p);
    });
    const counts = {};
    for (const c of b.cards) counts[c.stage] = (counts[c.stage] || 0) + 1;
    const head = h('div', { class: 'cv-area-head', 'data-drag': 'area' },
      h('div', {}, h('div', { class: 'cv-area-title' }, b.name), h('div', { class: 'muted small' }, `${b.cards.length} briefs · ${b.library} approved emails · synced ${X.ago(b.syncedAt)}`), (b.errors || []).length ? h('div', { class: 'chip flag', title: b.errors.join('\n'), style: { marginTop: '4px' } }, `${b.errors.length} board${b.errors.length > 1 ? 's' : ''} not read`) : null),
      h('div', { class: 'cv-area-counts' }, ['design', 'build', 'checking', 'review', 'blocked'].filter((k) => counts[k]).map((k) => h('span', { class: `pill ${STAGE_TONE[k]}` }, `${counts[k]} ${STAGE_LABEL[k].toLowerCase()}`))),
    );
    const area = h('section', { class: 'cv-area', style: { left: `${pos.x}px`, top: `${pos.y}px`, width: `${w}px`, height: `${hgt}px` }, 'data-slug': b.slug }, head, cardEls);
    bindAreaDrag(area, head, b.slug);
    nodes.push(area);
  });
  X.put(C.world, nodes);
  applyView();
}

function cardEl(b, c, p) {
  const h = X.h;
  const e = c.email;
  const thumb = e?.thumb ? `/thumbs/${b.slug}/${e.thumb.split('/').pop()}?v=${encodeURIComponent(e.updatedAt || '')}` : null;
  const el = h('article', { class: `cv-card st-${c.stage}`, style: { left: `${p.x}px`, top: `${p.y}px` }, tabindex: '0', role: 'button', 'aria-label': `${c.title}: ${STAGE_LABEL[c.stage]}` },
    h('div', { class: 'cv-thumb', style: thumb ? { backgroundImage: `url(${thumb})` } : {} }, thumb ? '' : '✉'),
    h('div', { class: 'cv-body' },
      h('div', { class: 'cv-date small muted' }, c.send ? new Date(`${c.send}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : 'no date'),
      h('div', { class: 'cv-title' }, shortTitle(c.title, b.name)),
      h('div', { class: 'cv-meta' },
        h('span', { class: `pill ${STAGE_TONE[c.stage]}` }, STAGE_LABEL[c.stage]),
        e?.copyVerdict ? X.copyPill(e) : null,
        c.flags?.length && ['brief', 'design', 'build'].includes(c.stage) ? h('span', { class: 'chip flag', title: c.flags.join('\n') }, `${c.flags.length} flag${c.flags.length > 1 ? 's' : ''}`) : null,
      ),
    ),
  );
  el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openModal(c); } });
  bindCardDrag(el, b.slug, c);
  return el;
}
// "(NW) 261105 | Northwind - Winter Layers" → "Winter Layers"
function shortTitle(t, brand) {
  let s = String(t || '').replace(/^\([A-Z0-9]{1,6}\)\s*\d{6}\s*\|\s*/, '');
  if (brand) s = s.replace(new RegExp(`^${brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–·:]\\s*`, 'i'), '');
  return s || t;
}

// ---- pan, zoom, drag --------------------------------------------------------------------------------------------------------
function applyView() {
  C.world.style.transform = `translate(${C.view.x}px, ${C.view.y}px) scale(${C.view.z})`;
  if (C.zoomLabel) C.zoomLabel.textContent = `${Math.round(C.view.z * 100)}%`;
}
function zoomAt(z, cx, cy) {
  const nz = Math.max(0.2, Math.min(2, z));
  const r = C.root.getBoundingClientRect();
  const px = cx - r.left;
  const py = cy - r.top;
  C.view.x = px - ((px - C.view.x) * nz) / C.view.z;
  C.view.y = py - ((py - C.view.y) * nz) / C.view.z;
  C.view.z = nz;
  C.world.classList.add('cv-smooth');
  applyView();
  setTimeout(() => C.world.classList.remove('cv-smooth'), 200);
  saveLayout({ view: C.view });
}
function zoomBy(f) {
  const r = C.root.getBoundingClientRect();
  zoomAt(C.view.z * f, r.left + r.width / 2, r.top + r.height / 2);
}
function fit() {
  const areas = [...C.world.querySelectorAll('.cv-area')];
  if (!areas.length) return;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const a of areas) {
    const x = parseFloat(a.style.left), y = parseFloat(a.style.top);
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + a.offsetWidth); y1 = Math.max(y1, y + a.offsetHeight);
  }
  const r = C.root.getBoundingClientRect();
  const z = Math.max(0.2, Math.min(1.2, Math.min((r.width - 80) / (x1 - x0), (r.height - 160) / (y1 - y0))));
  C.view = { x: 40 - x0 * z, y: 110 - y0 * z, z };
  C.world.classList.add('cv-smooth');
  applyView();
  setTimeout(() => C.world.classList.remove('cv-smooth'), 260);
  saveLayout({ view: C.view });
}
function bindPanZoom() {
  C.root.addEventListener('wheel', (e) => {
    if (C.modal) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) zoomAt(C.view.z * Math.exp(-e.deltaY * 0.0025), e.clientX, e.clientY);
    else {
      C.view.x -= e.deltaX;
      C.view.y -= e.deltaY;
      applyView();
      saveLayout({ view: C.view });
    }
  }, { passive: false });
  C.root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.cv-card, .cv-area-head, .cv-tools, .cv-legend, button, input, a')) return;
    const sx = e.clientX, sy = e.clientY, vx = C.view.x, vy = C.view.y;
    C.root.classList.add('panning');
    C.root.setPointerCapture(e.pointerId);
    const move = (ev) => { C.view.x = vx + ev.clientX - sx; C.view.y = vy + ev.clientY - sy; applyView(); };
    const up = () => {
      C.root.classList.remove('panning');
      C.root.removeEventListener('pointermove', move);
      C.root.removeEventListener('pointerup', up);
      saveLayout({ view: C.view });
    };
    C.root.addEventListener('pointermove', move);
    C.root.addEventListener('pointerup', up);
  });
}
// drag with a 4px threshold, so a click still opens the card
function dragger(el, onMove, onDrop, onClick) {
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button, a, input')) return;
    e.stopPropagation();
    const sx = e.clientX, sy = e.clientY;
    let moved = false;
    el.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const dx = (ev.clientX - sx) / C.view.z, dy = (ev.clientY - sy) / C.view.z;
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
      if (!moved) { moved = true; C.dragging = true; el.classList.add('dragging'); }
      onMove(dx, dy);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.classList.remove('dragging');
      if (moved) { C.dragging = false; onDrop(); } else onClick?.();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  });
}
function bindCardDrag(el, slug, c) {
  let ox, oy;
  dragger(el, (dx, dy) => {
    if (ox === undefined) { ox = parseFloat(el.style.left); oy = parseFloat(el.style.top); }
    el.style.left = `${Math.round(ox + dx)}px`;
    el.style.top = `${Math.round(oy + dy)}px`;
  }, () => {
    saveLayout({ cards: { [`${slug}/${c.id}`]: { x: parseFloat(el.style.left), y: parseFloat(el.style.top) } } });
    ox = undefined;
    draw();
  }, () => openModal(c));
}
function bindAreaDrag(area, head, slug) {
  let ox, oy;
  dragger(head, (dx, dy) => {
    if (ox === undefined) { ox = parseFloat(area.style.left); oy = parseFloat(area.style.top); }
    area.style.left = `${Math.round(ox + dx)}px`;
    area.style.top = `${Math.round(oy + dy)}px`;
  }, () => {
    saveLayout({ areas: { [slug]: { x: parseFloat(area.style.left), y: parseFloat(area.style.top) } } });
    ox = undefined;
  });
}

// ---- the modal ------------------------------------------------------------------------------------------------------------
function brandOf(slug) {
  return (C.data?.brands || []).find((b) => b.slug === slug) || { slug, name: slug };
}
function openModal(card, mode = 'main') {
  const h = X.h;
  if (C.modal) C.modal.el.remove();
  const panel = h('div', { class: 'cv-panel', role: 'dialog', 'aria-modal': 'true' });
  const el = h('div', { class: 'cv-modal' }, h('div', { class: 'cv-backdrop', onclick: closeModal }), panel);
  document.body.append(el);
  C.modal = { el, panel, card, mode, files: null };
  requestAnimationFrame(() => el.classList.add('open'));
  refreshModal();
}
function closeModal() {
  if (!C.modal) return;
  const { el } = C.modal;
  el.classList.remove('open');
  C.modal = null;
  setTimeout(() => el.remove(), 220);
}
async function refreshModal() {
  const m = C.modal;
  if (!m) return;
  // the freshest copy of this card
  const b = brandOf(m.card.brand);
  m.card = b.cards?.find((x) => x.id === m.card.id) || m.card;
  try {
    m.files = await X.api(`/api/emails/${m.card.brand}/${m.card.id}`);
  } catch {
    m.files = null;
  }
  if (C.modal !== m) return;
  const scroll = m.panel.querySelector('.cv-scroll')?.scrollTop || 0;
  X.put(m.panel, m.mode === 'search' ? searchView(m) : mainView(m));
  const sc = m.panel.querySelector('.cv-scroll');
  if (sc) sc.scrollTop = scroll;
  m.panel.querySelector('[data-autofocus]')?.focus();
}

function stepper(stage) {
  const h = X.h;
  const at = STAGE_INDEX[stage];
  return h('ol', { class: 'cv-steps' }, STAGES.map(([k, label], n) => h('li', { class: `${n < at ? 'done' : ''}${n === at ? ' on' : ''}${n === at && stage === 'blocked' ? ' bad' : ''}` }, h('span', { class: 'n' }, n < at ? '✓' : n + 1), label)));
}

function mainView(m) {
  const h = X.h;
  const c = m.card;
  const b = brandOf(c.brand);
  const f = m.files || {};
  const st = f.status || {};
  const i = { id: c.id, title: c.title, send: c.send };
  const job = (body, msg) => async () => { await X.api('/api/jobs', { method: 'POST', body: { brand: c.brand, target: c.id, ...body } }); X.toast(msg); await reload(); };
  const next = {
    brief: () => h('div', { class: 'cv-next' },
      h('div', {}, h('h3', {}, 'Waiting on the brief'), h('p', { class: 'small muted' }, c.flags?.length ? 'It’s missing what the studio needs to design it. Once the task or its linked doc has it, read it again.' : 'The board doesn’t mark it ready yet.')),
      h('div', { class: 'row' }, X.act('Read the brief again', async () => { await X.api(`/api/brands/${c.brand}/sync`, { method: 'POST' }); await reload(); X.toast('Read again.'); }, 'primary'), h('button', { class: 'ghost', onclick: () => { m.mode = 'search'; refreshModal(); } }, 'Find a design anyway')),
    ),
    design: () => h('div', { class: 'cv-next' },
      h('div', {}, h('h3', {}, 'Find the approved email to build from'), h('p', { class: 'small muted' }, c.template ? `The brief names “${c.template}”. Search for it, or let the studio suggest three.` : 'Search the brand’s approved emails, or let the studio suggest three for this brief.')),
      h('div', { class: 'row' }, h('button', { class: 'primary', 'data-autofocus': '', onclick: () => { m.mode = 'search'; refreshModal(); } }, 'Find a design'), suggestButton(m, 'ghost')),
    ),
    build: () => h('div', { class: 'cv-next' },
      h('div', {}, h('h3', {}, `Build from “${c.precedent || 'the planned design'}”`), h('p', { class: 'small muted' }, 'The maker clones it in Figma and swaps in the brief’s copy and products. Then the reviewer checks the copy against the brief and every comment.')),
      h('div', { class: 'row' }, X.act('Build', job({ type: 'build', title: `Build · ${shortTitle(c.title, b.name)}` }, 'Building: it appears on the card as it goes.'), 'primary'), h('button', { class: 'ghost', onclick: () => { m.mode = 'search'; refreshModal(); } }, 'Choose another design')),
    ),
    designing: () => h('div', { class: 'cv-next' },
      h('div', {}, h('h3', {}, 'Designing now'), h('p', { class: 'small muted' }, X.liveText(c) || 'Follow each step in Activity.')),
      h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: () => { closeModal(); X.go('activity'); } }, 'Open Activity')),
    ),
    blocked: () => h('div', { class: 'cv-next bad' },
      h('div', {}, h('h3', {}, 'Nothing was built'), h('p', { class: 'small' }, st.summary || 'The maker stopped: open the reasons and the questions for the client.')),
      h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => { closeModal(); X.openReview(b, i); } }, 'See why'), X.act('Build again', job({ type: 'build', title: `Build · ${shortTitle(c.title, b.name)}` }, 'Queued: it reads the brief and its linked docs again.'), 'ghost')),
    ),
    checking: () => h('div', { class: 'cv-next' },
      h('div', {}, h('h3', {}, 'The reviewer is checking it'), h('p', { class: 'small muted' }, X.liveText(c) || 'Reading every client comment, then every word on the email against the brief. You review after it.')),
      h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: () => { closeModal(); X.go('activity'); } }, 'Open Activity')),
    ),
    review: () => (c.email?.copyVerdict === 'BOUNCE'
      ? h('div', { class: 'cv-next bad' },
        h('div', {}, h('h3', {}, `The reviewer bounced v${c.email?.version || 1}: ${c.email.copyFindings || 'some'} line${c.email.copyFindings === 1 ? '' : 's'} to fix`), h('p', { class: 'small' }, c.email.copySummary || 'Some copy on the email is not the brief.')),
        h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => { closeModal(); X.openReview(b, i); } }, 'See the lines'), h('span', { class: 'small muted' }, 'Send them to the maker, or leave a line as is.')))
      : h('div', { class: 'cv-next' },
        h('div', {}, h('h3', {}, `v${c.email?.version || 1} is ready for your review`), h('p', { class: 'small muted' }, c.email?.summary || ''), h('div', { class: 'row' }, X.verdictPill(c.email?.verdict), X.copyPill(c.email))),
        h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => { closeModal(); X.openReview(b, i); } }, 'Open review')))),
    approved: () => h('div', { class: 'cv-next ok' }, h('div', {}, h('h3', {}, 'Approved'), h('p', { class: 'small muted' }, 'Set the links and export with your email plugin.')), c.email?.figmaUrl ? h('a', { class: 'btn primary', href: c.email.figmaUrl, target: '_blank', rel: 'noopener' }, 'Open in Figma ↗') : null),
    done: () => h('div', { class: 'cv-next ok' }, h('div', {}, h('h3', {}, 'Done on the board'), h('p', { class: 'small muted' }, 'The task is past design (approved, loaded or sent).'))),
  }[c.stage]();

  const docs = c.docs || [];
  const brief = h('div', { class: 'cv-sec' },
    h('h3', {}, 'The brief'),
    h('dl', { class: 'cv-dl' },
      row('Subject', c.subject), row('Preview', c.preview), row('Template', c.template), row('Products', c.products ? `${c.products} linked` : null),
      row('Send', c.send), c.due && c.due !== c.send ? row('Design due', c.due) : null,
    ),
    docs.length ? h('div', { class: 'small', style: { marginTop: '6px' } }, docs.map((d) => h('div', { class: d.error ? 'chip flag' : 'chip', style: { marginRight: '6px' } }, d.error ? `Doc not opened: ${d.error}` : `Read: ${d.name || 'linked doc'}`))) : null,
    c.flags?.length ? h('div', { class: 'row', style: { marginTop: '8px' } }, c.flags.map((x) => h('span', { class: 'chip flag' }, x))) : null,
  );
  const sugg = f.suggestions?.suggestions || [];
  const design = h('div', { class: 'cv-sec' },
    h('div', { class: 'row spread' }, h('h3', {}, 'Design'), h('button', { class: 'small ghost', onclick: () => { m.mode = 'search'; refreshModal(); } }, c.precedent ? 'Change' : 'Find a design')),
    c.precedent ? h('p', {}, h('span', { class: 'muted small' }, f.pick ? 'You picked ' : 'Planned: '), h('b', {}, c.precedent)) : h('p', { class: 'muted small' }, 'No design chosen yet.'),
    st.suggestState === 'thinking' ? h('p', { class: 'small muted' }, h('span', { class: 'spin' }), ' The studio is choosing three…') : null,
    sugg.length && !f.pick ? suggestionList(m, sugg) : null,
  );
  const comments = f.comments?.comments || [];
  const talk = h('div', { class: 'cv-sec' },
    h('div', { class: 'row spread' }, h('h3', {}, 'Client comments'), h('span', { class: 'muted small' }, f.comments ? `${comments.length} · read ${X.ago(f.comments.at)}` : 'not read yet')),
    comments.slice(-3).reverse().map((x) => h('div', { class: 'cv-comment' }, h('span', { class: 'chip' }, x.source), h('div', {}, h('div', { class: 'small muted' }, `${x.by} · ${X.ago(x.at)}`), h('div', { class: 'small' }, String(x.text).slice(0, 220))))),
    X.act(f.comments ? 'Read again' : 'Read comments now', async () => { await X.api(`/api/emails/${c.brand}/${c.id}/comments`, { method: 'POST' }); refreshModal(); }, 'small ghost'),
  );
  // the reviewer: its verdict, the lines to fix, what it read and couldn't read
  const e = c.email;
  const fx = f.review?.findings || [];
  const reviewer = h('div', { class: 'cv-sec' },
    h('div', { class: 'row spread' }, h('h3', {}, 'Reviewer'), e?.version ? h('div', { class: 'row' }, X.copyPill(e), !['queued', 'checking'].includes(e.copyState) ? X.act(e.copyVerdict ? 'Check again' : 'Check copy', async () => { await X.api(`/api/emails/${c.brand}/${c.id}/copy-check`, { method: 'POST' }); X.toast('The reviewer is on it.'); await reload(); }, 'small ghost') : null) : null),
    !e?.version ? h('p', { class: 'muted small' }, 'Runs right after the build: reads every client comment, then checks every word on the email against the brief.')
      : ['queued', 'checking'].includes(e.copyState) ? h('p', { class: 'small muted' }, h('span', { class: 'spin' }), ' Checking the copy and reading the comments…')
        : e.copyVerdict ? [
          e.copySummary ? h('p', { class: 'small' }, e.copySummary) : null,
          fx.length ? h('ul', { class: 'checks findings' }, fx.slice(0, 3).map((x) => h('li', {}, h('span', { class: `r ${x.sev === 'HIGH' ? 'r-FAIL' : x.sev === 'MEDIUM' ? 'r-WARN' : ''}` }, x.sev === 'HIGH' ? 'FIX' : x.sev === 'MEDIUM' ? 'CHECK' : 'NOTE'), h('div', { class: 'small' }, x.title)))) : h('p', { class: 'small' }, 'Every word on the email is in the brief or in a client change.'),
          fx.length > 3 ? h('p', { class: 'small muted' }, `+ ${fx.length - 3} more in the review`) : null,
          h('p', { class: 'small muted' }, `${e.comments ?? 0} client comment${e.comments === 1 ? '' : 's'} read${(e.notChecked || []).length ? ` · ${e.notChecked.length} source${e.notChecked.length > 1 ? 's' : ''} not read` : ''}${e.copyVersion && e.copyVersion !== e.version ? ` · checked on v${e.copyVersion}` : ''}`),
        ] : h('p', { class: 'muted small' }, e.copyState === 'failed' ? 'The last check failed: see Activity, then Check copy.' : 'Not checked yet.'),
  );
  return [
    h('header', { class: 'cv-head' },
      h('div', {}, h('div', { class: 'muted small' }, `${b.name} · ${c.send ? new Date(`${c.send}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }) : 'no send date'}`), h('h2', {}, shortTitle(c.title, b.name))),
      h('div', { class: 'row' }, c.url ? h('a', { class: 'btn small ghost', href: c.url, target: '_blank', rel: 'noopener' }, 'Task ↗') : null, (c.also || []).map((a) => (a.url ? h('a', { class: 'btn small ghost', href: a.url, target: '_blank', rel: 'noopener', title: a.name || '' }, `${({ asana: 'Asana', clickup: 'ClickUp', monday: 'Monday' })[a.tool] || 'Board'} ↗`) : null)), c.email?.figmaUrl ? h('a', { class: 'btn small ghost', href: c.email.figmaUrl, target: '_blank', rel: 'noopener' }, 'Figma ↗') : null, h('button', { class: 'small ghost', 'aria-label': 'Close', onclick: closeModal }, '✕')),
    ),
    stepper(c.stage),
    h('div', { class: 'cv-scroll' }, next, h('div', { class: 'cv-grid' }, h('div', {}, brief, h('div', { class: 'cv-sec' }, X.assetsPanel(c.brand, c.id, f.assets, { compact: true })), design), h('div', {}, reviewer, talk))),
  ];
  function row(k, v) {
    return v ? [h('dt', {}, k), h('dd', {}, v)] : null;
  }
}

function suggestButton(m, cls = 'small ghost') {
  const c = m.card;
  return X.act('Let the studio suggest 3', async () => {
    await X.api('/api/jobs', { method: 'POST', body: { type: 'suggest', brand: c.brand, target: c.id, notes: m.ask || null, title: `Suggest designs · ${shortTitle(c.title, brandOf(c.brand).name)}` } });
    X.toast('The studio is choosing three approved emails (about a minute).');
    m.mode = 'main';
    refreshModal();
  }, cls);
}
function suggestionList(m, sugg) {
  const h = X.h;
  return h('div', { class: 'cv-sugg' }, h('div', { class: 'small', style: { fontWeight: 500 } }, 'The studio suggests'), sugg.map((s, n) => h('div', { class: 'cv-sugg-row' },
    h('span', { class: 'n' }, n + 1),
    h('div', {}, h('div', {}, s.name), h('div', { class: 'small muted' }, s.why)),
    X.act('Pick', () => pick(m, { id: s.id, name: s.name, fileKey: s.fileKey, why: s.why }), 'small'),
  )));
}
async function pick(m, p) {
  await X.api(`/api/emails/${m.card.brand}/${m.card.id}/pick`, { method: 'POST', body: p });
  X.toast(`Picked “${p.name}”. Press Build when you’re ready.`);
  if (C.onPick) { const fn = C.onPick; C.onPick = null; closeModal(); return fn(p); }
  m.mode = 'main';
  await reload();
  refreshModal();
}

// ---- find a design: search the library (no AI), or ask for three suggestions (AI) ----------------------------------------------
function searchView(m) {
  const h = X.h;
  const c = m.card;
  const b = brandOf(c.brand);
  const grid = h('div', { class: 'cv-results' });
  const info = h('span', { class: 'muted small' });
  let kind = '';
  const input = h('input', { type: 'search', 'data-autofocus': '', placeholder: `Search ${b.name}’s approved emails: name, month, “sale”, “gift”…`, value: m.q ?? (c.template ? String(c.template).replace(/^\d{6}\s*\([^)]*\)\s*/, '') : '') });
  const ask = h('input', { type: 'text', placeholder: 'Optional: what should it look like? (e.g. “a product grid, no model shots”)', value: m.ask || '', oninput: (e) => (m.ask = e.target.value) });
  let timer = null;
  const run = async () => {
    m.q = input.value;
    const r = await X.api(`/api/brands/${c.brand}/library?q=${encodeURIComponent(input.value)}&kind=${kind}`);
    info.textContent = `${r.results.length}${r.results.length === 60 ? '+' : ''} of ${r.total} approved emails`;
    X.put(grid, r.results.map((e) => h('div', { class: 'cv-res' },
      h('div', { class: 'cv-res-thumb', 'data-id': e.id }, '✉'),
      h('div', { class: 'cv-res-name small' }, e.name),
      h('div', { class: 'muted small' }, [e.date, e.rowCount ? `${e.rowCount} rows` : null, e.store ? 'store' : null].filter(Boolean).join(' · ')),
      h('div', { class: 'row' },
        X.act('Pick', () => pick(m, { id: e.id, name: e.name, fileKey: e.fileKey }), 'small primary'),
        e.fileKey ? h('a', { class: 'btn small ghost', href: `https://www.figma.com/design/${e.fileKey}/?node-id=${String(e.id).replace(':', '-')}`, target: '_blank', rel: 'noopener' }, 'Figma ↗') : null,
      ),
    )));
    if (!r.results.length) X.put(grid, h('p', { class: 'muted' }, r.total ? 'Nothing matches. Try fewer words.' : 'No approved emails yet: the Design tab looks through the brand’s Figma files, or paste where they are there.'));
    // previews (Figma token): fetched for what's on screen
    const items = r.results.slice(0, 24).map((e) => ({ id: e.id, fileKey: e.fileKey }));
    if (items.length) X.api(`/api/brands/${c.brand}/thumbs`, { method: 'POST', body: { items } }).then((t) => {
      for (const [id, url] of Object.entries(t.thumbs || {})) {
        const el = grid.querySelector(`[data-id="${CSS.escape(id)}"]`);
        if (el) { el.style.backgroundImage = `url(${url})`; el.textContent = ''; }
      }
    }).catch(() => {});
  };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 220); });
  const chips = h('div', { class: 'seg' }, [['', 'All'], ['email', 'Emails'], ['store', 'Store']].map(([k, label]) => h('button', { type: 'button', class: k === kind ? 'on' : '', onclick: (e) => { kind = k; chips.querySelectorAll('button').forEach((x) => x.classList.remove('on')); e.target.classList.add('on'); run(); } }, label)));
  setTimeout(run, 0);
  const sugg = m.files?.suggestions?.suggestions || [];
  return [
    h('header', { class: 'cv-head' },
      h('div', {}, h('button', { class: 'small ghost', onclick: () => { m.mode = 'main'; refreshModal(); } }, '← Back'), h('h2', {}, 'Search every design'), h('div', { class: 'muted small' }, shortTitle(c.title, b.name))),
      h('button', { class: 'small ghost', 'aria-label': 'Close', onclick: closeModal }, '✕'),
    ),
    h('div', { class: 'cv-scroll' },
      h('div', { class: 'cv-suggest card flat' },
        h('div', { class: 'row spread' }, h('div', {}, h('h3', {}, 'Let the studio suggest three'), h('p', { class: 'small muted' }, 'It reads the brief and its linked doc, the brand’s rules and what was sent lately, and picks three approved emails with a reason each.')), suggestButton(m, 'small primary')),
        ask,
        sugg.length ? suggestionList(m, sugg) : null,
      ),
      h('div', { class: 'row spread', style: { margin: '18px 0 10px' } }, h('div', { class: 'row', style: { flex: 1 } }, input, chips), info),
      grid,
    ),
  ];
}
