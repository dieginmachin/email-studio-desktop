// Brands & library: the template intelligence map. Every brand is a lane; its templates stand in columns sorted by the
// dimension you choose (campaign or flow, category, length, year, month, status), newest first; its parts sit on
// shelves at the end of the lane. Lines show how things connect: an email the studio built → the template it came
// from; a selected template → its parts. Click a template to see everything about it (when it was sent, submitted,
// approved, how it was sorted, what it came from, what was built from it, its parts and its history).
//
// Zooming never hides a template's information: the previews shrink, the words keep a readable size, and the layout
// reflows from cards (close) to dense rows (far). Drag or scroll to move, Ctrl/⌘ + scroll or − + to zoom, Fit.

const SHELVES = ['Heroes', 'Product grids', 'Text + CTA', 'Headers', 'Images', 'Footers', 'Other rows'];
const DIMS = [['group', 'Campaign or flow'], ['category', 'Category'], ['length', 'Length'], ['language', 'Language'], ['year', 'Year'], ['status', 'Status']];
const ARRANGE = [['group', 'Campaign'], ['category', 'Category'], ['month', 'Month'], ['length', 'Length'], ['status', 'Status']];
const MIN_TEXT = 9.5; // px on screen: the smallest the words ever get

let X = null;
const B = { root: null, world: null, links: null, data: null, view: { x: 40, y: 90, z: 0.55 }, filters: {}, arrange: 'group', sel: null, viewSet: false, asked: new Set(), nodes: new Map(), lanes: [], size: { w: 0, h: 0 } };
try { const v = JSON.parse(localStorage.getItem('es.brands.view') || 'null'); if (v) { B.view = v; B.viewSet = true; } } catch {}
try { B.arrange = localStorage.getItem('es.brands.arrange') || 'group'; } catch {}
const keep = () => { try { localStorage.setItem('es.brands.view', JSON.stringify(B.view)); localStorage.setItem('es.brands.arrange', B.arrange); } catch {} };

export function viewBrandsCanvas(main, helpers) {
  X = helpers;
  main.classList.add('main-canvas');
  if (!B.root) build();
  main.append(B.root);
  load();
}

async function load() {
  try {
    B.data = await X.api('/api/library');
    draw();
    askThumbs();
  } catch (e) {
    X.toast(e.message, true);
  }
}

// ---- shell -------------------------------------------------------------------------------------------------------------
function build() {
  const h = X.h;
  B.links = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  B.links.setAttribute('class', 'bl-links');
  B.world = h('div', { class: 'cv-world bl-world' });
  B.zoomLabel = h('span', { class: 'cv-zoom mono' });
  B.side = h('aside', { class: 'bl-side' });
  B.root = h('div', { class: 'cv bl' }, B.world,
    h('div', { class: 'cv-tools' },
      h('h1', { class: 'bl-title' }, 'Brands & library'),
      h('div', { class: 'cv-group' }, h('button', { class: 'small ghost', title: 'Zoom out', onclick: () => zoomBy(1 / 1.25) }, '−'), B.zoomLabel, h('button', { class: 'small ghost', title: 'Zoom in', onclick: () => zoomBy(1.25) }, '+'), h('button', { class: 'small ghost', onclick: fit }, 'Fit')),
      h('button', { class: 'small primary', onclick: () => X.openExtract() }, 'Extract a brand'),
      h('button', { class: 'small', onclick: () => X.addByHand() }, '+ Add by hand')),
    B.side);
  B.root.addEventListener('wheel', (e) => {
    if (e.target.closest('.bl-side')) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) zoomAt(B.view.z * Math.exp(-e.deltaY * 0.0025), e.clientX, e.clientY);
    else { B.view.x -= e.deltaX; B.view.y -= e.deltaY; apply(); }
  }, { passive: false });
  B.root.addEventListener('dblclick', (e) => {
    if (e.target.closest('button, a, select, .bl-side, .cv-tools')) return;
    const n = e.target.closest('.bl-node');
    if (n?.dataset.figma) window.open(n.dataset.figma, '_blank', 'noopener');
    else { const lane = e.target.closest('.bl-lane-head'); if (lane) flyTo(lane.dataset.brand); }
  });
  B.root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button, a, input, select, .bl-side, .cv-tools')) return;
    const sx = e.clientX, sy = e.clientY, vx = B.view.x, vy = B.view.y;
    const node = e.target.closest('.bl-node');
    let moved = false;
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
      if (!moved) { moved = true; B.root.classList.add('panning'); B.root.setPointerCapture(e.pointerId); }
      B.view.x = vx + ev.clientX - sx; B.view.y = vy + ev.clientY - sy; apply();
    };
    const up = () => {
      B.root.classList.remove('panning');
      B.root.removeEventListener('pointermove', move);
      B.root.removeEventListener('pointerup', up);
      if (!moved) select(node ? node.dataset.id : null);
      else askThumbs();
    };
    B.root.addEventListener('pointermove', move);
    B.root.addEventListener('pointerup', up);
  });
  B.root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && B.sel) { e.preventDefault(); select(null); } });
  // focusing a template must never scroll the map's frame (the view is moved by its transform only)
  B.root.addEventListener('scroll', () => { if (B.root.scrollTop || B.root.scrollLeft) { B.root.scrollTop = 0; B.root.scrollLeft = 0; } });
}

// ---- data → nodes ------------------------------------------------------------------------------------------------------
const brands = () => B.data?.brands || [];
const matches = (t) => Object.entries(B.filters).every(([k, v]) => !v || String(t[k] ?? '') === v);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmt = (d, y = true) => { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${MONTHS[+m[2] - 1]} ${+m[3]}${y ? `, ${m[1]}` : ''}` : ''; };
const monthOf = (t) => { const m = String(t.date || '').match(/^(\d{4})-(\d{2})/); return m ? `${MONTHS[+m[2] - 1]} ${m[1]}` : 'No date'; };
const keyOf = (t) => (B.arrange === 'month' ? monthOf(t) : B.arrange === 'status' ? (t.status === 'submitted' ? 'Submitted, waiting on the client' : t.missing ? 'Missing in Figma' : 'Approved') : t[B.arrange] || 'Unsorted');
const figmaOf = (fileKey, id) => (fileKey && id ? `https://www.figma.com/design/${fileKey}/?node-id=${String(id).replace(':', '-')}` : '');
const short = (n) => String(n || '').replace(/^\d{6}\s*\([^)]*\)\s*/, '');
const statusOf = (t) => (t.missing ? ['bad', '×', 'missing in Figma'] : t.status === 'submitted' ? ['warn', '◐', `submitted${t.submittedAt ? ` ${fmt(t.submittedAt.slice(0, 10), false)}` : ''}`] : ['ok', '●', `approved${t.approvedAt ? ` ${fmt(t.approvedAt.slice(0, 10), false)}` : ''}`]);

function draw() {
  const h = X.h;
  drawSide();
  B.nodes.clear();
  const els = [B.links];
  // agencies A–Z, their brands A–Z; an agency title above its first brand
  const groups = new Map();
  for (const b of brands()) { const a = b.agency?.name || ''; if (!groups.has(a)) groups.set(a, []); groups.get(a).push(b); }
  const ordered = [...groups.entries()].sort((x, y) => (!x[0]) - (!y[0]) || x[0].localeCompare(y[0])).flatMap(([a, list]) => list.sort((x, y) => x.name.localeCompare(y.name)).map((b, i) => ({ b, agency: i === 0 && (a || groups.size > 1) ? { name: a || 'Other brands', brands: list.length, templates: list.reduce((n, x) => n + x.templates.length, 0) } : null })));
  B.lanes = ordered.map(({ b, agency }) => {
    const lane = { b, head: null, cols: [], line: h('div', { class: 'bl-lane-line' }) };
    if (agency) { lane.agencyHead = h('div', { class: 'bl-agency' }, h('div', { class: 'bl-aname' }, agency.name), h('div', { class: 'bl-ameta muted' }, `agency · ${agency.brands} brand${agency.brands === 1 ? '' : 's'} · ${agency.templates} templates`)); els.push(lane.agencyHead); }
    lane.head = h('div', { class: 'bl-lane-head', 'data-brand': b.slug },
      h('div', { class: 'bl-lname' }, b.name, b.code ? h('span', { class: 'chip mono' }, b.code) : null),
      h('div', { class: 'bl-lmeta muted' }, `${b.templates.length} templates · ${b.templates.filter((t) => t.status === 'approved').length} approved · ${b.templates.filter((t) => t.status === 'submitted').length} submitted · ${b.parts.length} parts`),
      h('div', { class: 'bl-lrow' },
        b.colours.map((c) => h('span', { class: 'bl-sw', style: { background: c }, title: c })),
        b.fonts.map((f) => h('span', { class: 'chip' }, f)),
        h('button', { class: 'small', onclick: () => X.editBrand(b.slug) }, 'Rule book + sources'),
        X.act('Learn again', async () => { await X.api('/api/jobs', { method: 'POST', body: { type: 'learn', brand: b.slug, title: `Learn · ${b.name}` } }); X.toast('Queued: follow it in Activity.'); }, 'small ghost'),
        X.act(b.parts.length ? 'Split more into parts' : 'Split into parts', async () => { await X.api(`/api/library/${b.slug}/split`, { method: 'POST', body: { count: 12 } }); X.toast('Splitting the 12 most recent approved emails into parts.'); }, 'small ghost')));
    els.push(lane.line, lane.head);
    // template columns, by the chosen dimension, newest first
    const groups = {};
    for (const t of b.templates) (groups[keyOf(t)] ||= []).push(t);
    const order = Object.entries(groups).map(([k, list]) => [k, list.sort((x, y) => String(y.date || '').localeCompare(String(x.date || '')))]).sort((a, z) => String(z[1][0]?.date || '').localeCompare(String(a[1][0]?.date || '')));
    for (const [k, list] of order) {
      const dates = list.map((t) => t.date).filter(Boolean).sort();
      const head = h('div', { class: 'bl-colhead' }, h('div', { class: 'bl-cname' }, k), h('div', { class: 'bl-cmeta muted' }, [list[0]?.kind && B.arrange === 'group' ? list[0].kind : null, `${list.length}`, dates.length ? (dates[0].slice(0, 7) === dates.at(-1).slice(0, 7) ? monthOf({ date: dates[0] }) : `${monthOf({ date: dates[0] })} – ${monthOf({ date: dates.at(-1) })}`) : null].filter(Boolean).join(' · ')));
      const col = { kind: 't', head, items: list.map((t) => tplNode(b, t)) };
      lane.cols.push(col);
      els.push(head, ...col.items.map((n) => n.el));
    }
    // parts on shelves, at the end of the lane
    for (const s of SHELVES) {
      const list = b.parts.filter((p) => p.shelf === s);
      if (!list.length) continue;
      const head = h('div', { class: 'bl-colhead parts' }, h('div', { class: 'bl-cname' }, s), h('div', { class: 'bl-cmeta muted' }, `parts · ${list.length}`));
      const col = { kind: 'p', head, items: list.map((p) => partNode(b, p)) };
      lane.cols.push(col);
      els.push(head, ...col.items.map((n) => n.el));
    }
    if (!b.templates.length) lane.empty = h('p', { class: 'bl-empty muted' }, 'No templates yet: open an email’s Design tab, or Learn the brand.');
    if (lane.empty) els.push(lane.empty);
    return lane;
  });
  X.put(B.world, els);
  layout();
  if (!B.viewSet) { B.viewSet = true; setTimeout(fit, 30); }
  else apply();
  if (B.sel && !B.nodes.has(B.sel)) B.sel = null;
  drawInspector();
}

function tplNode(b, t) {
  const h = X.h;
  const [tone, icon, label] = statusOf(t);
  const el = h('div', { class: `bl-node t${t.status === 'submitted' ? ' sub' : ''}${t.missing ? ' missing' : ''}${matches(t) ? '' : ' dim'}${t.source === 'studio' ? ' studio' : ''}`, 'data-id': t.id, 'data-brand': b.slug, 'data-file': t.fileKey || '', 'data-figma': figmaOf(t.fileKey, t.nodeId || t.id), tabindex: '0' },
    h('div', { class: 'bl-shot', style: t.thumb ? { backgroundImage: `url("${t.thumb}")` } : {} }, t.thumb ? '' : '✉'),
    h('div', { class: 'bl-info' },
      h('div', { class: 'bl-tname' }, t.source === 'studio' ? h('span', { class: 'bl-st', title: 'Built in the studio' }, '✦ ') : null, t.title || short(t.name)),
      h('div', { class: 'bl-meta' }, h('span', {}, fmt(t.date) || 'no date'), h('span', { class: `bl-stat ${tone}` }, `${icon} ${label}`)),
      h('div', { class: 'bl-tags' }, [t.category, t.length, [t.language, t.year].filter(Boolean).join(' '), t.signature, t.parts ? `${t.parts} parts` : null].filter(Boolean).join(' · '))));
  const n = { el, t, b, kind: 't' };
  B.nodes.set(t.id, n);
  return n;
}
function partNode(b, p) {
  const h = X.h;
  const el = h('div', { class: 'bl-node p', 'data-id': `part:${p.id}`, 'data-brand': b.slug, 'data-figma': figmaOf(p.fileKey, p.id), title: p.text ? `“${p.text}”` : '' },
    h('div', { class: 'bl-shot', style: p.thumb ? { backgroundImage: `url("${p.thumb}")` } : {} }, p.thumb ? '' : p.shelf),
    h('div', { class: 'bl-info' }, h('div', { class: 'bl-tname' }, short(p.templateName)), h('div', { class: 'bl-meta' }, `row ${p.index}${p.height ? ` · ${p.height} px` : ''}`)));
  const n = { el, p, b, kind: 'p' };
  B.nodes.set(`part:${p.id}`, n);
  return n;
}

// ---- layout: sizes follow the zoom so the words stay readable --------------------------------------------------------
function dims(z) {
  const F = Math.max(12, MIN_TEXT / z); // world px of the body text
  const lh = F * 1.38;
  if (z >= 0.55) {
    return { F, mode: 'card', t: { w: 176, h: 264 + 6 * lh + 14, shot: [176, 264] }, p: { w: 250, h: 104 + 2 * lh + 10, shot: [250, 104] }, gap: 18, colGap: 34 };
  }
  const th = 4 * lh; // a row: the preview as tall as the four lines beside it
  const ph = 2 * lh;
  return { F, mode: 'row', t: { w: th * 0.64 + F * 0.8 + F * 19, h: th, shot: [th * 0.64, th] }, p: { w: ph * 2.6 + F * 0.8 + F * 11, h: ph, shot: [ph * 2.6, ph] }, gap: F * 0.75, colGap: F * 2.6 };
}
function layout() {
  const z = B.view.z;
  const d = dims(z);
  B.root.classList.toggle('mode-card', d.mode === 'card');
  B.root.classList.toggle('mode-row', d.mode === 'row');
  B.world.style.setProperty('--F', `${d.F}px`);
  B.world.style.setProperty('--shotW', `${d.t.shot[0]}px`);
  B.world.style.setProperty('--shotH', `${d.t.shot[1]}px`);
  B.world.style.setProperty('--pshotW', `${d.p.shot[0]}px`);
  B.world.style.setProperty('--pshotH', `${d.p.shot[1]}px`);
  const place = (el, x, y, w, h) => { el.style.left = `${x}px`; el.style.top = `${y}px`; if (w != null) el.style.width = `${w}px`; if (h != null) el.style.height = `${h}px`; };
  let y = 0, maxW = 0;
  for (const lane of B.lanes) {
    if (lane.agencyHead) { if (y) y += d.F * 4; place(lane.agencyHead, 0, y, null, null); y += d.F * 7; }
    lane.y = y;
    const headH = d.F * 7.2;
    place(lane.head, 0, y, null, null);
    y += headH;
    let x = 0, laneH = 0;
    const colHeadH = d.F * 3.4;
    let partsStarted = false;
    for (const col of lane.cols) {
      const s = col.kind === 't' ? d.t : d.p;
      if (col.kind === 'p' && !partsStarted) { partsStarted = true; x += d.colGap * 1.5; }
      place(col.head, x, y, s.w, null);
      let cy = y + colHeadH;
      for (const n of col.items) {
        place(n.el, x, cy, s.w, s.h);
        Object.assign(n, { x, y: cy, w: s.w, h: s.h });
        cy += s.h + d.gap;
      }
      laneH = Math.max(laneH, cy - y);
      x += s.w + d.colGap;
    }
    if (lane.empty) { place(lane.empty, 0, y, null, null); laneH = Math.max(laneH, d.F * 3); x = Math.max(x, d.F * 30); }
    lane.w = Math.max(x, d.F * 40);
    lane.h = headH + laneH;
    place(lane.line, 0, lane.y - d.F * 1.6, lane.w, null);
    maxW = Math.max(maxW, lane.w);
    y += laneH + d.F * 5;
  }
  B.size = { w: maxW, h: y };
  drawLinks();
}

// ---- connections -------------------------------------------------------------------------------------------------------
function builtFromOf(n) {
  const t = n.t;
  if (!t?.builtFrom && !t?.builtFromId) return null;
  if (t.builtFromId && B.nodes.has(t.builtFromId) && t.builtFromId !== t.id) return B.nodes.get(t.builtFromId);
  for (const m of B.nodes.values()) if (m.kind === 't' && m !== n && m.b === n.b && (m.t.name === t.builtFrom || short(m.t.name) === short(t.builtFrom))) return m;
  return null;
}
function drawLinks() {
  const svg = B.links;
  const { w, h } = B.size;
  svg.setAttribute('width', w + 400);
  svg.setAttribute('height', h + 400);
  svg.setAttribute('viewBox', `0 0 ${w + 400} ${h + 400}`);
  const d = dims(B.view.z);
  const sw = Math.max(1.5, 1.4 / B.view.z);
  const curve = (a, b, cls) => {
    // from the right edge of the one it came from to the left edge of the new one (or around, in the same column)
    const ax = a.x + a.w, ay = a.y + a.h / 2, bx = b.x, by = b.y + b.h / 2;
    const same = Math.abs(a.x - b.x) < 2;
    const p = same ? `M ${a.x + a.w} ${ay} C ${a.x + a.w + d.colGap * 1.4} ${ay}, ${b.x + b.w + d.colGap * 1.4} ${by}, ${b.x + b.w} ${by}` : `M ${ax} ${ay} C ${ax + (bx - ax) / 2} ${ay}, ${ax + (bx - ax) / 2} ${by}, ${bx} ${by}`;
    return `<path class="${cls}" d="${p}" stroke-width="${sw}"/>`;
  };
  let out = '';
  const sel = B.sel ? B.nodes.get(B.sel) : null;
  for (const n of B.nodes.values()) {
    if (n.kind !== 't') continue;
    const from = builtFromOf(n);
    if (from) out += curve(from, n, `bl-link built${sel && (sel === n || sel === from) ? ' on' : ''}`);
  }
  if (sel?.kind === 't') for (const m of B.nodes.values()) if (m.kind === 'p' && m.p.template === sel.t.id) out += curve(sel, m, 'bl-link part on');
  svg.innerHTML = `<defs></defs>${out}`;
}

// ---- view --------------------------------------------------------------------------------------------------------------
function apply() {
  B.world.style.transform = `translate(${B.view.x}px, ${B.view.y}px) scale(${B.view.z})`;
  B.zoomLabel.textContent = `${Math.round(B.view.z * 100)}%`;
  keep();
}
// zoom keeping what's under the pointer under the pointer, even though the layout reflows
function zoomAt(z, cx, cy) {
  const nz = Math.max(0.06, Math.min(2.5, z));
  const r = B.root.getBoundingClientRect();
  const px = cx - r.left, py = cy - r.top;
  const under = document.elementsFromPoint(cx, cy).map((el) => el.closest?.('.bl-node')).find(Boolean);
  const n = under && B.nodes.get(under.dataset.id);
  let anchor = null;
  if (n) {
    const q = under.getBoundingClientRect();
    anchor = { n, fx: (cx - q.left) / q.width, fy: (cy - q.top) / q.height };
  } else {
    // the nearest node to the pointer, kept at the same offset
    let best = null;
    for (const m of B.nodes.values()) {
      const sx = B.view.x + m.x * B.view.z, sy = B.view.y + m.y * B.view.z;
      const dd = (sx - px) ** 2 + (sy - py) ** 2;
      if (!best || dd < best.dd) best = { m, dd, ox: (px - sx) / B.view.z, oy: (py - sy) / B.view.z };
    }
    if (best) anchor = { n: best.m, ox: best.ox, oy: best.oy };
  }
  const oldF = dims(B.view.z).F;
  B.view.z = nz;
  layout();
  if (anchor?.fx != null) {
    B.view.x = px - (anchor.n.x + anchor.fx * anchor.n.w) * nz;
    B.view.y = py - (anchor.n.y + anchor.fy * anchor.n.h) * nz;
  } else if (anchor) {
    const k = dims(nz).F / oldF; // offsets in "text units" so the gap scales with the reflow
    B.view.x = px - (anchor.n.x + anchor.ox * k) * nz;
    B.view.y = py - (anchor.n.y + anchor.oy * k) * nz;
  } else {
    B.view.x = px - ((px - B.view.x) * nz) / (B.view.z || nz);
  }
  apply();
  clearTimeout(B.thumbT);
  B.thumbT = setTimeout(askThumbs, 200);
}
function zoomBy(f) { const r = B.root.getBoundingClientRect(); zoomAt(B.view.z * f, r.left + (r.width - 280) / 2, r.top + r.height / 2); }
function animateTo(v) {
  B.world.classList.add('cv-smooth');
  B.view = v;
  layout();
  apply();
  setTimeout(() => { B.world.classList.remove('cv-smooth'); askThumbs(); }, 300);
}
function flyTo(slug) {
  const r = B.root.getBoundingClientRect();
  const z = 0.75;
  B.view.z = z;
  layout();
  const lane = B.lanes.find((l) => l.b.slug === slug);
  if (lane) animateTo({ x: 40, y: 110 - lane.y * z, z });
}
function fit() {
  const r = B.root.getBoundingClientRect();
  const W = r.width - 330, H = r.height - 140;
  let z = B.view.z;
  for (let i = 0; i < 6; i++) { B.view.z = z; layout(); z = Math.max(0.06, Math.min(1, Math.min(W / Math.max(1, B.size.w), H / Math.max(1, B.size.h)))); }
  animateTo({ x: 40, y: 110, z });
}
function focusNode(id) {
  const n = B.nodes.get(id);
  if (!n) return;
  const r = B.root.getBoundingClientRect();
  const z = Math.max(B.view.z, 0.6);
  B.view.z = z;
  layout();
  animateTo({ x: (r.width - 300) / 2 - (n.x + n.w / 2) * z, y: r.height / 2 - (n.y + n.h / 2) * z, z });
}

// ---- side: arrange + filter, the selected template, the live feed --------------------------------------------------------
function drawSide() {
  const h = X.h;
  const all = brands().flatMap((b) => b.templates);
  const on = Object.values(B.filters).filter(Boolean).length;
  B.inspector = h('section', { class: 'bl-panel bl-insp' });
  const ev = B.data?.events || [];
  X.put(B.side,
    h('section', { class: 'bl-panel' },
      h('div', { class: 'small', style: { fontWeight: 500 } }, 'Arrange by'),
      h('div', { class: 'seg bl-seg' }, ARRANGE.map(([k, l]) => h('button', { type: 'button', class: B.arrange === k ? 'on' : '', onclick: () => { B.arrange = k; keep(); draw(); } }, l))),
      h('details', { class: 'bl-filter', open: on > 0 },
        h('summary', { class: 'small' }, `Filter${on ? ` · ${on} on` : ''} · ${all.filter(matches).length} of ${all.length}`),
        DIMS.map(([k, l]) => {
          const vals = [...new Set(all.map((t) => t[k]).filter(Boolean))].sort((a, b) => (k === 'group' || k === 'year' ? String(b).localeCompare(String(a)) : String(a).localeCompare(String(b))));
          return h('label', { class: 'field' }, h('span', {}, l), h('select', { onchange: (e) => { B.filters[k] = e.target.value; draw(); } }, h('option', { value: '' }, 'All'), vals.map((v) => h('option', { value: v, selected: B.filters[k] === v }, v))));
        }),
        on ? h('button', { class: 'small ghost', onclick: () => { B.filters = {}; draw(); } }, 'Clear filters') : null),
      h('div', { class: 'bl-legend small muted' }, h('span', {}, h('i', { class: 'bl-stat ok' }, '●'), ' approved'), h('span', {}, h('i', { class: 'bl-stat warn' }, '◐'), ' submitted'), h('span', {}, '✦ built in the studio'), h('span', {}, h('i', { class: 'bl-key' }), ' built from'))),
    B.inspector,
    h('details', { class: 'bl-panel bl-feed' },
      h('summary', { class: 'small' }, h('b', {}, 'Library, live'), ev[0] ? h('span', { class: 'muted' }, ` · ${X.ago(ev[0].at)}`) : null),
      ev.length ? h('div', { class: 'bl-feed-list' }, ev.slice(0, 30).map((e) => h('div', { class: 'small' }, h('span', { class: 'muted' }, `${X.ago(e.at)} · ${brands().find((b) => b.slug === e.brand)?.name || e.brand}`), h('div', {}, e.text))))
        : h('p', { class: 'muted small' }, 'Approving an email sorts it here; the client’s final OK saves its parts.')));
}
function select(id) {
  if (id && id.startsWith('part:')) {
    const n = B.nodes.get(id);
    id = n?.p?.template || null;
  }
  B.sel = id && B.nodes.has(id) ? id : null;
  for (const el of B.world.querySelectorAll('.bl-node.on, .bl-node.rel')) el.classList.remove('on', 'rel');
  const n = B.sel && B.nodes.get(B.sel);
  if (n) {
    n.el.classList.add('on');
    n.el.focus({ preventScroll: true });
    const from = builtFromOf(n);
    if (from) from.el.classList.add('rel');
    for (const m of B.nodes.values()) if ((m.kind === 'p' && m.p.template === n.t.id) || (m.kind === 't' && builtFromOf(m) === n)) m.el.classList.add('rel');
  }
  B.root.classList.toggle('has-sel', !!n);
  drawLinks();
  drawInspector();
}
function drawInspector() {
  const h = X.h;
  if (!B.inspector) return;
  const n = B.sel && B.nodes.get(B.sel);
  if (!n) { X.put(B.inspector, h('p', { class: 'small muted' }, 'Click a template to see where it came from, how it was sorted, when it was sent and submitted, what was built from it and its parts. Double-click opens it in Figma.')); return; }
  const t = n.t;
  const from = builtFromOf(n);
  const kids = [...B.nodes.values()].filter((m) => m.kind === 't' && builtFromOf(m) === n);
  const parts = [...B.nodes.values()].filter((m) => m.kind === 'p' && m.p.template === t.id);
  const events = (B.data?.events || []).filter((e) => e.template === t.id || (e.brand === n.b.slug && String(e.text).includes(t.name)));
  const [tone, icon, label] = statusOf(t);
  const row = (k, v) => (v ? [h('dt', {}, k), h('dd', {}, v)] : null);
  const link = (m) => h('button', { class: 'linklike small', onclick: () => { select(m.t.id); focusNode(m.t.id); } }, m.t.title || short(m.t.name));
  X.put(B.inspector,
    h('div', { class: 'row spread' }, h('span', { class: 'muted small' }, n.b.name), h('button', { class: 'small ghost', 'aria-label': 'Close', onclick: () => select(null) }, '✕')),
    h('div', { class: 'bl-ishot', style: t.thumb ? { backgroundImage: `url("${t.thumb}")` } : {} }),
    h('h3', { class: 'bl-ititle' }, t.title || short(t.name)),
    h('div', { class: 'muted small mono' }, t.name),
    h('div', { class: 'row', style: { margin: '6px 0' } }, h('span', { class: `bl-stat ${tone} small` }, `${icon} ${label}`), t.source === 'studio' ? h('span', { class: 'chip' }, t.adopted ? '✦ studio · was already designed' : '✦ built in the studio') : null),
    h('dl', { class: 'bl-dl small' },
      row('Sent', fmt(t.date)),
      row('Submitted', t.submittedAt ? fmt(t.submittedAt.slice(0, 10)) : t.source === 'studio' ? 'not yet' : null),
      row('Client OK', t.approvedAt ? fmt(t.approvedAt.slice(0, 10)) : t.status === 'approved' ? 'yes (approved in Figma)' : 'waiting'),
      row('Sorted into', [t.group, t.kind].filter(Boolean).join(' · ')),
      row('Category', t.category), row('Length', [t.length, t.height ? `${t.height} px` : null, t.rows ? `${t.rows} rows` : null].filter(Boolean).join(' · ')),
      row('Language', [t.language, t.year].filter(Boolean).join(' ')), row('Signature', t.signature)),
    h('div', { class: 'bl-isec' }, h('div', { class: 'small', style: { fontWeight: 500 } }, 'Connections'),
      from ? h('div', { class: 'small' }, '← built from ', link(from)) : t.builtFrom ? h('div', { class: 'small muted' }, `← built from ${t.builtFrom}`) : null,
      kids.length ? h('div', { class: 'small' }, `→ ${kids.length} built from it: `, kids.map((m, i) => [i ? ', ' : '', link(m)])) : null,
      h('div', { class: 'small' }, parts.length ? `▤ ${parts.length} parts on the shelves (lines on the map)` : t.status === 'approved' ? '▤ not split into parts yet' : '▤ parts are saved on the client’s OK'),
      !from && !t.builtFrom && !kids.length ? h('div', { class: 'small muted' }, 'Nothing built from it yet.') : null),
    parts.length ? h('div', { class: 'bl-iparts' }, parts.slice(0, 12).map((m) => h('div', { class: 'bl-ipart', title: `${m.p.shelf} · row ${m.p.index}`, style: m.p.thumb ? { backgroundImage: `url("${m.p.thumb}")` } : {} }))) : null,
    events.length ? h('div', { class: 'bl-isec' }, h('div', { class: 'small', style: { fontWeight: 500 } }, 'History'), events.slice(0, 8).map((e) => h('div', { class: 'small' }, h('span', { class: 'muted' }, `${X.ago(e.at)} · `), e.text))) : null,
    h('div', { class: 'row', style: { marginTop: '10px' } }, figmaOf(t.fileKey, t.nodeId || t.id) ? h('a', { class: 'btn small primary', href: figmaOf(t.fileKey, t.nodeId || t.id), target: '_blank', rel: 'noopener' }, 'Open in Figma ↗') : null, h('button', { class: 'small ghost', onclick: () => focusNode(t.id) }, 'Center it')));
}

// ---- previews for the templates on screen, asked once each (Figma token; cached by the app) -----------------------------
let asking = false;
async function askThumbs() {
  if (asking || !B.data) return;
  const r = B.root.getBoundingClientRect();
  const want = {};
  for (const el of B.world.querySelectorAll('.bl-node.t')) {
    if (el.querySelector('.bl-shot').style.backgroundImage || B.asked.has(el.dataset.id)) continue;
    const q = el.getBoundingClientRect();
    if (q.bottom < r.top - 200 || q.top > r.bottom + 200 || q.right < r.left || q.left > r.right) continue;
    (want[el.dataset.brand] ||= []).push({ id: el.dataset.id, fileKey: el.dataset.file });
  }
  const list = Object.entries(want).filter(([, l]) => l.length);
  if (!list.length) return;
  asking = true;
  try {
    for (const [slug, items] of list) {
      const batch = items.slice(0, 6); // Figma renders a few tall emails at a time; the rest follow
      for (const it of batch) B.asked.add(it.id);
      const t = await X.api(`/api/brands/${slug}/thumbs`, { method: 'POST', body: { items: batch } }).catch(() => ({ thumbs: {} }));
      for (const [id, url] of Object.entries(t.thumbs || {})) {
        const n = B.nodes.get(id);
        if (n) { const s = n.el.querySelector('.bl-shot'); s.style.backgroundImage = `url("${url}")`; s.textContent = ''; n.t.thumb = url; }
      }
    }
  } finally {
    asking = false;
  }
  setTimeout(askThumbs, 50);
}
