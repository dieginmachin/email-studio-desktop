// References: every design the studio can work from, on one board, with what each one is good for.
//   Top      · what the references mean for you today: how many you can build from, borrow from or only look at,
//              per kind of email, and where the holes are
//   Board    · one lane per source (your brands, Figma files, Klaviyo, screenshots, public and private libraries), or
//              arranged by kind of email or by what you can do with them. Click picks one, ⌘/Shift-click picks several.
//              Drop or paste pictures anywhere to add them.
//   Side     · the picked reference's dossier (what it is, what it can and can't do, what was built from it), its tags,
//              and the actions: Remix, Presentation, Dossier in Figma
import { WIRE_NAMES, patternWire, wire, wireBlocks } from './wire.js';
import { blendBody, blendControl } from './blend.js';
const R = { X: null, root: null, data: null, sel: new Set(), arrange: 'source', zoom: 150, q: '', use: '', dossier: null, dossierFor: null, modal: null, deck: null, slim: false };
try { R.slim = localStorage.getItem('es.refs.slim') === '1'; } catch {}
try { R.arrange = localStorage.getItem('es.refs.arrange') || 'source'; R.zoom = Number(localStorage.getItem('es.refs.zoom')) || 150; } catch {}
const keep = () => { try { localStorage.setItem('es.refs.arrange', R.arrange); localStorage.setItem('es.refs.zoom', String(R.zoom)); } catch {} };
const USE_TONE = { direct: 'ok', structure: 'info', inspiration: 'plain', pending: 'warn' };
const USE_ICON = { direct: '●', structure: '◐', inspiration: '○', pending: '…' };
const SRC_ICON = { library: '◈', figma: '❖', klaviyo: '✉', shots: '▣', public: '◎', private: '◍' };
const ARR = [['source', 'Source'], ['kind', 'Kind of email'], ['use', 'What you can do']];

export function viewReferences(main, helpers) {
  R.X = helpers;
  hook(helpers);
  main.classList.add('main-canvas');
  if (!R.root) build();
  main.append(R.root);
  load();
}

// what the finder calls: open the remix window on references it just kept, and show new ones on the board
export function hook(X) {
  if (X.remixRefs) return;
  R.X = R.X || X;
  X.remixRefs = async (ids, blend = null) => {
    try { R.data = await X.api('/api/refs'); } catch (e) { return X.toast(e.message, true); }
    const picked = ids.map((id) => R.data.items.find((i) => i.id === id)).filter(Boolean);
    if (!picked.length) return X.toast('Those references are gone.', true);
    R.sel = new Set(picked.map((i) => i.id));
    if (R.root?.isConnected) draw();
    openRemix(picked, blend);
  };
  X.refsChanged = (ids = []) => { if (R.root?.isConnected) { R.sel = new Set(ids.slice(0, 12)); load(); } };
}
async function load() {
  try {
    R.data = await R.X.api('/api/refs');
    for (const id of [...R.sel]) if (!R.data.items.some((i) => i.id === id)) R.sel.delete(id);
    draw();
  } catch (e) { R.X.toast(e.message, true); }
}

// an HTML reference (Klaviyo) is a 600-wide page, scaled to the box that shows it
const FIT = typeof ResizeObserver === 'function' ? new ResizeObserver((list) => { for (const e of list) e.target.style.setProperty('--s', String(Math.max(0.05, e.contentRect.width / 600))); }) : null;
const fitted = (cls, src, title = '', quiet = false) => {
  const h = R.X.h;
  const box = h('span', { class: `rf-fit ${cls}` }, h('iframe', quiet ? { src, tabindex: '-1', 'aria-hidden': 'true', loading: 'lazy', title: '' } : { src, title, loading: 'lazy' }));
  FIT?.observe(box);
  return box;
};

function build() {
  const h = R.X.h;
  R.top = h('header', { class: 'rf-top' });
  R.board = h('div', { class: 'rf-board', tabindex: '0' });
  R.side = h('aside', { class: 'rf-side' });
  R.root = h('div', { class: 'rf' }, R.top, h('div', { class: 'rf-body' }, R.board, R.side));
  // drop or paste pictures anywhere on the page
  const over = (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); R.root.classList.add('dropping'); } };
  R.root.addEventListener('dragover', over);
  R.root.addEventListener('dragleave', (e) => { if (!R.root.contains(e.relatedTarget)) R.root.classList.remove('dropping'); });
  R.root.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    R.root.classList.remove('dropping');
    const lane = e.target.closest?.('.rf-lane');
    addPictures([...e.dataTransfer.files], lane?.dataset.source || null);
  });
  R.root.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (files.length && !e.target.closest?.('input, textarea')) { e.preventDefault(); addPictures(files, null); }
  });
  R.board.addEventListener('keydown', (e) => { if (e.key === 'Escape' && R.sel.size) { R.sel.clear(); draw(); } });
  R.board.addEventListener('wheel', (e) => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); setZoom(R.zoom * Math.exp(-e.deltaY * 0.004)); }, { passive: false });
}
function setZoom(z) {
  R.zoom = Math.round(Math.max(70, Math.min(320, z)));
  R.board.style.setProperty('--rf-w', `${R.zoom}px`);
  R.board.classList.toggle('dense', R.zoom < 110);
  if (R.zoomLabel) R.zoomLabel.textContent = `${Math.round((R.zoom / 150) * 100)}%`;
  keep();
}

const fileData = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res({ name: f.name || `pasted-${Date.now()}.png`, data: r.result }); r.onerror = rej; r.readAsDataURL(f); });
async function addPictures(files, source) {
  const pics = files.filter((f) => /^image\/(png|jpeg|webp|gif)$/.test(f.type));
  if (!pics.length) return R.X.toast('Drop PNG, JPG, WebP or GIF pictures.', true);
  try {
    const src = R.data?.sources.find((s) => s.id === source && ['shots', 'public', 'private'].includes(s.kind));
    const r = await R.X.api('/api/refs/shots', { method: 'POST', body: { source: src?.id || null, files: await Promise.all(pics.map(fileData)) } });
    R.X.toast(`${r.added.length} picture${r.added.length === 1 ? '' : 's'} added${src ? ` to ${src.name}` : ''}. “Read new references” tags them.`);
    R.sel = new Set(r.added.slice(0, 1));
    await load();
  } catch (e) { R.X.toast(e.message, true); }
}

// ---- drawing ----------------------------------------------------------------------------------------------------------------
const shown = () => (R.data?.items || []).filter((i) => (!R.use || i.use === R.use) && (!R.q || `${i.title} ${i.sourceName} ${i.kind} ${(i.patterns || []).join(' ')} ${i.brandName || ''}`.toLowerCase().includes(R.q.toLowerCase())));
function draw() {
  drawTop();
  drawBoard();
  drawSide();
}

function drawTop() {
  const X = R.X, h = X.h, d = R.data, s = d.summary;
  const tile = (k, n, label, line) => h('button', { class: `rf-tile ${USE_TONE[k] || ''}${R.use === k ? ' on' : ''}`, title: line, onclick: () => { R.use = R.use === k ? '' : k; draw(); } }, h('b', {}, String(n)), h('span', {}, label));
  R.zoomLabel = h('span', { class: 'cv-zoom mono' }, `${Math.round((R.zoom / 150) * 100)}%`);
  R.root.classList.toggle('slim', R.slim);
  X.put(R.top,
    h('div', { class: 'rf-head' },
      h('div', {}, h('h1', {}, 'References'), h('p', { class: 'muted small' }, `Everything the studio can design from. ${d.checkedAt ? `Sources checked ${X.ago(d.checkedAt)}.` : 'Your brands are read live.'}`)),
      h('div', { class: 'row' },
        h('input', { class: 'rf-q', type: 'search', placeholder: 'Find a reference', value: R.q, 'aria-label': 'Find a reference', oninput: (e) => { R.q = e.target.value; drawBoard(); } }),
        h('div', { class: 'seg' }, ARR.map(([k, l]) => h('button', { type: 'button', class: R.arrange === k ? 'on' : '', onclick: () => { R.arrange = k; keep(); drawBoard(); drawTop(); } }, l))),
        h('div', { class: 'cv-group' }, h('button', { class: 'small ghost', title: 'Smaller', 'aria-label': 'Smaller', onclick: () => setZoom(R.zoom / 1.25) }, '−'), R.zoomLabel, h('button', { class: 'small ghost', title: 'Bigger', 'aria-label': 'Bigger', onclick: () => setZoom(R.zoom * 1.25) }, '+')),
        h('button', { class: 'small ghost', 'aria-expanded': String(!R.slim), onclick: () => { R.slim = !R.slim; try { localStorage.setItem('es.refs.slim', R.slim ? '1' : ''); } catch {} drawTop(); } }, R.slim ? 'Show the summary' : 'Hide the summary'),
        X.act('Check sources now', async () => { const r = await X.api('/api/refs/check', { method: 'POST' }); X.toast(r.failed?.length ? r.failed[0] : `${r.checked} source${r.checked === 1 ? '' : 's'} read · ${r.added} new · ${r.gone} gone`, !!r.failed?.length); await load(); }, 'small'),
        h('button', { class: 'small', onclick: () => openAdd() }, '+ Add a source'),
        h('button', { class: 'small primary rf-find', title: 'Search Pinterest, Instagram and Meta’s Ad Library, and your own references, in one place', onclick: () => X.openFind({ q: R.q }) }, 'Find references'))),
    h('div', { class: 'rf-mean' },
      h('div', { class: 'rf-tiles' },
        tile('direct', s.direct, 'build from as they are', d.uses.direct.line),
        tile('structure', s.structure, 'lend their structure', d.uses.structure.line),
        tile('inspiration', s.inspiration, 'for inspiration', d.uses.inspiration.line),
        s.pending ? tile('pending', s.pending, 'waiting on a client', d.uses.pending.line) : null),
      h('div', { class: 'rf-lines' },
        h('div', { class: 'small', style: { fontWeight: 500 } }, 'What this means for you'),
        s.lines.map((l) => h('p', { class: 'small' }, l)),
        s.untagged ? X.act(`Read ${s.untagged} new reference${s.untagged === 1 ? '' : 's'}`, async () => { await X.api('/api/refs/read', { method: 'POST' }); X.toast('Claude is reading them. They get a kind and patterns in a minute or two.'); }, 'small') : null),
      h('div', { class: 'rf-cover' },
        h('div', { class: 'small', style: { fontWeight: 500 } }, 'By kind of email'),
        h('div', { class: 'rf-kinds' }, s.kinds.map((k) => h('button', { class: `rf-kind${k.total ? '' : ' gap'}${R.q === k.kind ? ' on' : ''}`, title: k.total ? `${k.direct} to build from · ${k.structure} structure · ${k.inspiration} inspiration` : 'No reference of this kind yet', onclick: () => { R.q = R.q === k.kind ? '' : k.kind; draw(); } },
          h('span', {}, k.kind), h('span', { class: 'rf-bar' }, ['direct', 'structure', 'inspiration'].map((u) => (k[u] ? h('i', { class: u, style: { flex: String(k[u]) } }) : null))), h('b', { class: 'mono' }, k.total ? String(k.total) : '—')))))));
}

function lanes() {
  const d = R.data, list = shown();
  if (R.arrange === 'kind') return d.kinds.map((k) => ({ key: k, name: k, meta: '', items: list.filter((i) => i.kind === k) })).filter((l) => l.items.length || !R.q);
  if (R.arrange === 'use') return Object.entries(d.uses).map(([k, u]) => ({ key: k, name: u.label, meta: u.line, items: list.filter((i) => i.use === k) })).filter((l) => l.items.length);
  return d.sources.map((s) => ({ key: s.id, source: s, name: s.name, items: list.filter((i) => i.source === s.id) })).filter((l) => l.items.length || !(R.q || R.use));
}
function drawBoard() {
  const X = R.X, h = X.h, d = R.data;
  const out = lanes().map((l) => {
    const s = l.source;
    const head = s
      ? h('div', { class: 'rf-lhead' },
        h('span', { class: 'rf-sico', 'aria-hidden': 'true' }, SRC_ICON[s.kind] || '•'),
        h('div', { class: 'rf-lname' }, s.name, h('span', { class: 'chip' }, d.sourceKinds[s.kind] || s.kind), s.live ? h('span', { class: 'chip live' }, 'live') : null),
        h('div', { class: 'muted small' }, [`${l.items.length}${l.items.length !== s.count ? ` of ${s.count}` : ''} design${s.count === 1 ? '' : 's'}`, s.checkedAt ? `checked ${X.ago(s.checkedAt)}` : null, s.note].filter(Boolean).join(' · ')),
        h('div', { class: 'row rf-lacts' },
          s.url ? h('a', { class: 'btn small ghost', href: s.url, target: '_blank', rel: 'noopener' }, 'Open ↗') : null,
          ['shots', 'public', 'private'].includes(s.kind) ? h('button', { class: 'small ghost', onclick: () => pickFiles(s.id) }, '+ Pictures') : null,
          ['figma', 'klaviyo'].includes(s.kind) ? X.act('Check now', async () => { const r = await X.api(`/api/refs/sources/${s.id}/check`, { method: 'POST' }); X.toast(`${r.count} designs · ${r.added} new · ${r.gone} gone`); await load(); }, 'small ghost') : null,
          s.kind === 'library' ? h('button', { class: 'small ghost', onclick: () => X.go('brands') }, 'Open in Brands') : X.act('Remove', async () => { if (!confirm(`Remove “${s.name}” and its ${s.count} reference${s.count === 1 ? '' : 's'} from the studio? Nothing is deleted in Figma or Klaviyo.`)) return; await X.api(`/api/refs/sources/${s.id}`, { method: 'DELETE' }); await load(); }, 'small ghost')))
      : h('div', { class: 'rf-lhead' }, h('div', { class: 'rf-lname' }, l.name, h('span', { class: 'chip' }, String(l.items.length))), l.meta ? h('div', { class: 'muted small' }, l.meta) : null);
    const empty = !l.items.length ? h('p', { class: 'muted small rf-empty' }, s?.kind === 'library' ? 'Not learned yet. Brands → Learn reads this brand’s approved emails.' : ['shots', 'public', 'private'].includes(s?.kind) ? 'Drop pictures here, or paste one (⌘V).' : s?.note || 'Nothing here yet.') : null;
    return h('section', { class: 'rf-lane', 'data-source': s?.id || '' }, head, empty || h('div', { class: 'rf-grid' }, l.items.map(card)));
  });
  X.put(R.board, out.length ? out : h('p', { class: 'muted rf-none' }, R.q || R.use ? 'Nothing matches. Clear the search or the filter.' : 'No references yet.'));
  setZoom(R.zoom);
}
// the layout of a reference as a picture and in words: each row, top to bottom
function layoutOf(i) {
  const h = R.X.h, { blocks, exact } = wireBlocks(i);
  const rows = [];
  for (const t of blocks) { const last = rows[rows.length - 1]; if (last && last.t === t) last.n++; else rows.push({ t, n: 1 }); }
  return h('div', { class: 'rf-sec rf-lay' },
    h('span', { class: 'rf-lay-wf' }, wire(h, i)),
    h('div', {}, h('div', { class: 'small', style: { fontWeight: 500 } }, exact ? 'Layout, row by row' : 'Layout (a likeness)'),
      h('ol', { class: 'small muted rf-lay-rows' }, rows.map((r) => h('li', {}, WIRE_NAMES[r.t], r.n > 1 ? ` ×${r.n}` : ''))),
      exact ? null : h('div', { class: 'small muted' }, 'Drawn from its type and length. It becomes exact once the design is read row by row.')));
}
function card(i) {
  const h = R.X.h;
  const on = R.sel.has(i.id);
  return h('button', { class: `rf-card${on ? ' on' : ''}${i.use === 'pending' ? ' pending' : ''}`, 'aria-pressed': String(on), title: i.title,
    onclick: (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) { on ? R.sel.delete(i.id) : R.sel.add(i.id); } else R.sel = new Set(on && R.sel.size === 1 ? [] : [i.id]); drawBoard(); drawSide(); },
    ondblclick: () => { if (i.link) window.open(i.link, '_blank', 'noopener'); } },
  // the picture when there is one; under it (and instead of it) the wireframe of the layout, so a card is never blank
  !i.thumb && i.html ? fitted('rf-shot html', i.html, '', true) : h('span', { class: 'rf-shot wfbox' }, wire(h, i), i.thumb ? h('span', { class: 'rf-pic', style: { backgroundImage: `url("${i.thumb}")` } }) : h('span', { class: 'rf-wftag' }, 'wireframe')),
  h('span', { class: 'rf-ctitle' }, i.title),
  h('span', { class: 'rf-cmeta' }, h('i', { class: `rf-use ${i.use}`, title: R.data.uses[i.use]?.label }, USE_ICON[i.use]), ` ${i.kind}`, i.used ? h('span', { class: 'rf-used', title: `${i.used} built from it` }, ` · ↳${i.used}`) : null),
  i.patterns?.length ? h('span', { class: 'rf-cpat' }, i.patterns.slice(0, 2).join(' · ')) : null);
}
function pickFiles(source) {
  const inp = R.X.h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', multiple: true, style: { display: 'none' }, onchange: () => { addPictures([...inp.files], source); inp.remove(); } });
  document.body.append(inp);
  inp.click();
}

// ---- the side: one reference's dossier, or the picked set, and the actions -----------------------------------------------------
async function drawSide() {
  const X = R.X, h = X.h, d = R.data;
  const picked = [...R.sel].map((id) => d.items.find((i) => i.id === id)).filter(Boolean);
  const feed = h('details', { class: 'rf-panel' }, h('summary', { class: 'small' }, h('b', {}, 'References, live'), d.events[0] ? h('span', { class: 'muted' }, ` · ${X.ago(d.events[0].at)}`) : null),
    d.events.length ? d.events.slice(0, 20).map((e) => h('div', { class: 'small' }, h('span', { class: 'muted' }, `${X.ago(e.at)} · `), e.text)) : h('p', { class: 'muted small' }, 'New designs from your sources show up here.'));
  const decks = d.presentations.length ? h('details', { class: 'rf-panel', open: !picked.length }, h('summary', { class: 'small' }, h('b', {}, 'Presentations'), h('span', { class: 'muted' }, ` · ${d.presentations.length}`)),
    d.presentations.slice(0, 12).map((p) => h('button', { class: 'rf-deckrow', onclick: () => openDeck(p.id) }, h('span', {}, p.title), h('span', { class: 'muted small' }, `${p.slides.length} designs · ${X.ago(p.at)}${p.figma ? ' · in Figma' : ''}`)))) : null;
  if (!picked.length) {
    R.dossier = null; R.dossierFor = null;
    return X.put(R.side, h('section', { class: 'rf-panel' },
      h('p', { class: 'small' }, h('b', {}, 'Pick a reference'), ' to see what it is and what you can do with it.'),
      h('p', { class: 'small muted' }, '⌘-click or Shift-click picks several: remix them together or put them in a presentation. Double-click opens the original. Drop or paste pictures anywhere to add them.'),
      h('div', { class: 'rf-legend small' }, Object.entries(d.uses).map(([k, u]) => h('div', {}, h('i', { class: `rf-use ${k}` }, USE_ICON[k]), ' ', h('b', {}, u.label), h('div', { class: 'muted' }, u.line))))), decks, feed);
  }
  const acts = h('div', { class: 'rf-acts' },
    h('button', { class: 'primary', disabled: picked.every((i) => i.use === 'pending') ? '' : null, onclick: () => openRemix(picked) }, picked.length > 1 ? `Remix these ${picked.length}` : 'Remix it'),
    h('button', { onclick: () => openPresent(picked) }, picked.length > 1 ? 'Present them' : 'Present it'));
  if (picked.length > 1) {
    R.dossier = null; R.dossierFor = null;
    return X.put(R.side, h('section', { class: 'rf-panel' },
      h('div', { class: 'row spread' }, h('b', {}, `${picked.length} references picked`), h('button', { class: 'small ghost', onclick: () => { R.sel.clear(); draw(); } }, 'Clear')),
      h('div', { class: 'rf-picked' }, picked.map((i) => h('div', { class: 'rf-prow' }, h('span', { class: 'rf-pthumb', style: i.thumb ? { backgroundImage: `url("${i.thumb}")` } : {} }), h('div', {}, h('div', { class: 'small' }, i.title), h('div', { class: 'muted small' }, `${i.sourceName} · ${d.uses[i.use].label}`)), h('button', { class: 'small ghost', 'aria-label': `Unpick ${i.title}`, onclick: () => { R.sel.delete(i.id); draw(); } }, '✕')))),
      h('p', { class: 'small muted' }, picked.some((i) => i.figma?.nodeId) ? 'The remix starts from the first one that is a Figma frame and takes patterns from the others.' : 'None of these is a Figma frame: the remix rebuilds their pattern from the brand’s own approved parts.'),
      acts), decks, feed);
  }
  const i = picked[0];
  if (R.dossierFor !== i.id) { R.dossierFor = i.id; R.dossier = null; X.api(`/api/refs/dossier?id=${encodeURIComponent(i.id)}`).then((z) => { if (R.dossierFor === i.id) { R.dossier = z; drawSide(); } }).catch(() => {}); }
  const z = R.dossier;
  const own = i.sourceKind !== 'library';
  const patIn = own ? h('input', { type: 'text', value: (i.patterns || []).join(', '), placeholder: 'Split hero, Product grid 2×2', 'aria-label': 'Patterns', list: 'rf-patterns' }) : null;
  const kindIn = own ? h('select', { 'aria-label': 'Kind of email' }, d.kinds.map((k) => h('option', { value: k, selected: i.kind === k }, k))) : null;
  X.put(R.side, h('section', { class: 'rf-panel rf-insp' },
    h('div', { class: 'row spread' }, h('span', { class: 'muted small' }, `${SRC_ICON[i.sourceKind] || ''} ${i.sourceName}`), h('button', { class: 'small ghost', 'aria-label': 'Close', onclick: () => { R.sel.clear(); draw(); } }, '✕')),
    h('h3', {}, i.title),
    h('div', { class: `rf-usebox ${i.use}` }, h('b', {}, `${USE_ICON[i.use]} ${d.uses[i.use].label}`), h('div', { class: 'small' }, d.uses[i.use].line)),
    acts,
    i.html && !i.thumb ? fitted('rf-ihtml', i.html, i.title) : i.thumb ? h('div', { class: 'rf-ishot', style: { backgroundImage: `url("${i.thumb}")` } }) : null,
    layoutOf(i),
    z ? [
      h('div', { class: 'rf-sec' }, h('div', { class: 'small', style: { fontWeight: 500 } }, 'You can'), h('ul', { class: 'small' }, z.can.map((c) => h('li', {}, c))), z.cannot.length ? [h('div', { class: 'small', style: { fontWeight: 500, marginTop: '6px' } }, 'It can’t'), h('ul', { class: 'small muted' }, z.cannot.map((c) => h('li', {}, c)))] : null),
      h('dl', { class: 'bl-dl small' }, z.facts.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
      z.note ? h('p', { class: 'small' }, z.note) : null,
      h('div', { class: 'rf-sec' }, h('div', { class: 'small', style: { fontWeight: 500 } }, 'Built from it'), z.builtFromIt.length ? z.builtFromIt.map((c) => h('button', { class: 'linklike small', onclick: () => { R.sel = new Set([c.id]); draw(); } }, `${c.title}${c.date ? ` · ${c.date}` : ''}`)) : h('div', { class: 'small muted' }, 'Nothing yet.')),
      z.sameKind.length ? h('div', { class: 'rf-sec' }, h('div', { class: 'small', style: { fontWeight: 500 } }, `Other ${i.kind} references`), h('div', { class: 'rf-sib' }, z.sameKind.map((c) => h('button', { class: 'rf-pthumb', title: `${c.title} · ${c.source}`, 'aria-label': c.title, style: c.thumb ? { backgroundImage: `url("${c.thumb}")` } : {}, onclick: (e) => { if (e.metaKey || e.shiftKey || e.ctrlKey) R.sel.add(c.id); else R.sel = new Set([c.id]); draw(); } })))) : null,
    ] : h('p', { class: 'small muted' }, 'Reading its dossier…'),
    own ? h('div', { class: 'rf-sec' }, h('div', { class: 'small', style: { fontWeight: 500 } }, 'Tags'),
      h('label', { class: 'field' }, h('span', {}, 'Kind of email'), kindIn),
      h('label', { class: 'field' }, h('span', {}, 'Patterns (commas between)'), patIn),
      h('datalist', { id: 'rf-patterns' }, d.patterns.map((p) => h('option', { value: p }))),
      h('div', { class: 'row' }, X.act('Save tags', async () => { await X.api(`/api/refs/items/${i.id}`, { method: 'PUT', body: { kind: kindIn.value, patterns: patIn.value.split(',').map((x) => x.trim()).filter(Boolean) } }); R.dossierFor = null; X.toast('Saved. Your tags win over Claude’s.'); await load(); }, 'small'),
        X.act('Remove', async () => { if (!confirm(`Remove “${i.title}” from the references?`)) return; await X.api(`/api/refs/items/${i.id}`, { method: 'DELETE' }); R.sel.clear(); await load(); }, 'small ghost'))) : null,
    h('div', { class: 'row', style: { marginTop: '10px' } },
      i.link ? h('a', { class: 'btn small', href: i.link, target: '_blank', rel: 'noopener' }, i.figma?.nodeId ? 'Open in Figma ↗' : 'Open the original ↗') : null,
      i.figma?.nodeId && i.figma?.fileKey ? X.act('Dossier in Figma', async () => { await X.api('/api/refs/dossier/figma', { method: 'POST', body: { id: i.id } }); X.toast('Queued: Claude draws the dossier next to the frame in Figma.'); }, 'small ghost') : null)),
  decks, feed);
}

// ---- modals -------------------------------------------------------------------------------------------------------------------
function modal(title, lead, body, foot) {
  const h = R.X.h;
  closeModal();
  const esc = (e) => { if (e.key === 'Escape') closeModal(); };
  const panel = h('div', { class: 'rf-mpanel', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('div', { class: 'row spread' }, h('h2', {}, title), h('button', { class: 'icon', 'aria-label': 'Close (Esc)', onclick: closeModal }, '✕')), lead ? h('p', { class: 'muted small' }, lead) : null, body, foot ? h('div', { class: 'rf-mfoot' }, foot) : null);
  R.modal = h('div', { class: 'rf-modal' }, h('div', { class: 'rf-mback', onclick: closeModal }), panel);
  R.modal._esc = esc;
  window.addEventListener('keydown', esc);
  document.body.append(R.modal);
  panel.querySelector('input, select, textarea')?.focus();
  return panel;
}
function closeModal() { if (!R.modal) return; window.removeEventListener('keydown', R.modal._esc); R.modal.remove(); R.modal = null; }
const field = (h, label, el, hint) => h('label', { class: 'field' }, h('span', {}, label), el, hint ? h('span', { class: 'muted small' }, hint) : null);
const brandSelect = (h, { any = false, pick = null } = {}) => h('select', {}, any ? h('option', { value: '' }, 'No brand') : null, R.X.brands().map((b) => h('option', { value: b.slug, selected: pick === b.slug }, b.name)));

function openRemix(picked, blend = null) {
  const X = R.X, h = X.h, d = R.data;
  const usable = picked.filter((i) => i.use !== 'pending');
  if (!X.brands().length) return X.toast('Add a brand first: the remix is always for one of your brands.', true);
  const base = usable.find((i) => i.figma?.nodeId && i.figma?.fileKey);
  const brand = brandSelect(h, { pick: usable.find((i) => i.brand)?.brand || X.currentBrand?.() });
  const name = h('input', { type: 'text', placeholder: 'What the email is about', value: usable.length === 1 ? `Remix · ${usable[0].title}`.slice(0, 80) : '' });
  const ask = h('textarea', { rows: '3', placeholder: 'Anything else, in your words: “hero like the second one, shorter, no reviews row”' });
  const copy = h('textarea', { rows: '4', placeholder: 'Paste the copy, or leave empty and the studio drafts it in the brand’s voice (marked “needs client OK”).' });
  // two or more references: how much each one counts. The shares add up to 100; the highest leads.
  const parts = usable.map((i) => ({ id: i.id, title: i.title, thumb: i.thumb, weight: blend?.weights?.[i.id], take: blend?.takes?.[i.id] || [] }));
  const mix = usable.length > 1 ? blendControl(h, parts, d.takes || {}) : null;
  const asked = new Set(usable.flatMap((i) => i.patterns || []).filter((p) => d.patterns.includes(p)).slice(0, 3));
  const chips = h('div', { class: 'rf-chips' });
  const drawChips = () => X.put(chips, d.patterns.map((p) => h('button', { type: 'button', class: `rf-chip${asked.has(p) ? ' on' : ''}`, 'aria-pressed': String(asked.has(p)), onclick: () => { asked.has(p) ? asked.delete(p) : asked.add(p); drawChips(); } }, patternWire(h, p, 'rf-chip-wf'), p)));
  drawChips();
  modal(usable.length > 1 ? `Remix ${usable.length} references` : 'Remix a reference',
    base ? `Starts from the Figma frame of “${base.title}”${usable.length > 1 ? ' and takes patterns from the others' : ''}. Colours, fonts, logo, photos and copy always come from the brand you pick.` : 'None of these is a Figma frame, so the studio reads their pattern and rebuilds it from the brand’s own approved parts.',
    h('div', { class: 'rf-form' },
      mix ? h('div', { class: 'field' }, h('span', {}, 'The blend: how much each reference counts'), mix)
        : h('div', { class: 'rf-picked' }, usable.map((i) => h('div', { class: 'rf-prow' }, h('span', { class: 'rf-pthumb', style: i.thumb ? { backgroundImage: `url("${i.thumb}")` } : {} }), h('div', {}, h('div', { class: 'small' }, i.title), h('div', { class: 'muted small' }, `${i.sourceName} · ${d.uses[i.use].label}`))))),
      field(h, 'For which brand', brand), field(h, 'Name of the email', name),
      h('div', { class: 'field' }, h('span', {}, 'Patterns to use'), chips, h('span', { class: 'muted small' }, 'Each pattern is built from that brand’s own approved row. If the brand has none, the studio says so and uses the closest.')),
      field(h, 'In your words (optional)', ask), field(h, 'Copy (optional)', copy)),
    [h('button', { class: 'ghost', onclick: closeModal }, 'Cancel'),
      X.act('Build the remix', async () => {
        const r = await X.api('/api/refs/remix', { method: 'POST', body: { ids: usable.map((i) => i.id), brand: brand.value, name: name.value, patterns: [...asked], ask: ask.value, copy: copy.value, ...(mix ? blendBody(parts) : {}) } });
        closeModal();
        X.toast(`${r.message} Follow it in Studio.`);
      }, 'primary')]);
}

function openPresent(picked) {
  const X = R.X, h = X.h;
  const title = h('input', { type: 'text', placeholder: 'e.g. Welcome flow · round 1' });
  const brand = brandSelect(h, { any: true, pick: picked.find((i) => i.brand)?.brand || '' });
  const model = h('input', { type: 'url', placeholder: 'https://www.figma.com/design/…' });
  const notes = h('textarea', { rows: '3', placeholder: 'What should it say? Who is it for? (optional)' });
  const fig = h('input', { type: 'checkbox' });
  modal(`Present ${picked.length} design${picked.length === 1 ? '' : 's'}`, 'The deck opens in the app at once. Claude then writes a headline and the points for every design, and builds it in Figma if you ask.',
    h('div', { class: 'rf-form' }, field(h, 'Title', title), field(h, 'Brand (its rule book and Figma file are used)', brand),
      field(h, 'Match a deck you already made (optional)', model, 'Paste the Figma link of a past presentation. Claude matches its slide size, order and type. It never copies its words or images.'),
      field(h, 'Notes', notes),
      h('label', { class: 'rf-check' }, fig, h('span', {}, 'Also build it in Figma'))),
    [h('button', { class: 'ghost', onclick: closeModal }, 'Cancel'),
      X.act('Make the presentation', async () => {
        const r = await X.api('/api/refs/presentations', { method: 'POST', body: { ids: picked.map((i) => i.id), title: title.value, brand: brand.value || null, model: model.value, notes: notes.value, figma: fig.checked } });
        closeModal();
        await load();
        openDeck(r.presentation.id);
      }, 'primary')]);
}

function openAdd(kind = 'figma') {
  const X = R.X, h = X.h, d = R.data;
  const KINDS = [['figma', 'Figma file'], ['shots', 'Screenshots'], ['public', 'Public library'], ['private', 'Private library'], ['klaviyo', 'Klaviyo']];
  const name = h('input', { type: 'text' }), url = h('input', { type: 'url' }), key = h('input', { type: 'password', autocomplete: 'off', placeholder: 'pk_…' });
  const HELP = {
    figma: ['Paste the link of a Figma file, one of its pages, or a section. The studio reads every email frame in it (about 600 wide) and reads it again on every check, so new designs show up by themselves.', d.connections.figma ? null : 'Needs a Figma token first: Settings → Connections.'],
    shots: ['A place for pictures of emails you like. After adding it, drop or paste pictures on the board. Claude reads each one and tags its kind and patterns.', null],
    public: ['A library anyone can browse (Really Good Emails, Milled, Email Love, a Pinterest board). The studio keeps the link and the designs you save from it as pictures. It does not browse the site for you.', null],
    private: ['A library behind your own login (TrendTrack, Panoramata and the like). The studio has no connection to these, so it keeps the link and the designs you save from it as pictures. Your login never enters the studio.', null],
    klaviyo: [d.connections.klaviyo ? 'Klaviyo is connected. Adding it as a source reads your email templates, flows and campaigns, and reads them again on every check. Read-only: the studio never writes to Klaviyo.' : 'Paste a private API key with read-only access (Klaviyo → Settings → API keys → Create private API key → Read-only). The studio reads your templates, flows and campaigns. It never writes to Klaviyo.', null],
  };
  const body = h('div', { class: 'rf-form' });
  const render = () => {
    name.placeholder = { figma: 'Name (optional: the file’s name is used)', shots: 'Screenshots', public: 'Really Good Emails', private: 'TrendTrack' }[kind] || '';
    url.placeholder = kind === 'figma' ? 'https://www.figma.com/design/…' : 'https://…';
    X.put(body,
      h('div', { class: 'seg rf-kindseg', role: 'tablist' }, KINDS.map(([k, l]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(kind === k), class: kind === k ? 'on' : '', onclick: () => { kind = k; render(); } }, l))),
      h('p', { class: 'small' }, HELP[kind][0]), HELP[kind][1] ? h('p', { class: 'small warn-text' }, HELP[kind][1]) : null,
      kind === 'klaviyo' ? (d.connections.klaviyo ? null : field(h, 'Klaviyo private API key (read-only)', key)) : [kind !== 'shots' ? field(h, kind === 'figma' ? 'Figma link' : 'Link', url) : null, field(h, 'Name', name)]);
  };
  render();
  modal('Add a source', null, body,
    [h('button', { class: 'ghost', onclick: closeModal }, 'Cancel'),
      X.act('Add it', async () => {
        if (kind === 'klaviyo' && !d.connections.klaviyo) { const r = await X.api('/api/connections/klaviyo', { method: 'PUT', body: { token: key.value } }); X.toast(`Klaviyo works: ${r.who.name}`); }
        else { const s = await X.api('/api/refs/sources', { method: 'POST', body: { kind, name: name.value, url: url.value } }); X.toast(s.note ? `${s.name}: ${s.note}` : `${s.name} added.`); }
        closeModal();
        await load();
        X.refresh();
      }, 'primary')]);
}

// ---- the deck: a presentation in the app, one design per slide ---------------------------------------------------------------
async function openDeck(id) {
  const X = R.X, h = X.h;
  closeDeck();
  const D = { id, p: null, at: 0, timer: null };
  const stage = h('div', { class: 'rf-stage' });
  const el = h('div', { class: 'rf-deck', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Presentation' }, stage);
  const key = (e) => { if (e.key === 'Escape') closeDeck(); else if (e.key === 'ArrowRight' || e.key === ' ') go(1); else if (e.key === 'ArrowLeft') go(-1); };
  const go = (n) => { if (!D.p) return; D.at = Math.max(0, Math.min(D.p.slides.length + 1, D.at + n)); render(); };
  const render = () => {
    const p = D.p, total = p.slides.length + 2, s = p.slides[D.at - 1];
    const waiting = p.slides.some((x) => !x.points?.length);
    const slide = D.at === 0
      ? h('div', { class: 'rf-slide cover' }, h('div', { class: 'muted' }, [p.brandName, new Date(p.at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })].filter(Boolean).join(' · ')), h('h1', {}, p.title), h('p', {}, `${p.slides.length} design${p.slides.length === 1 ? '' : 's'}`), h('div', { class: 'rf-strip' }, p.slides.slice(0, 8).map((x, n) => h('button', { class: 'rf-sthumb', 'aria-label': x.title, style: x.img ? { backgroundImage: `url("${x.img}")` } : {}, onclick: () => { D.at = n + 1; render(); } }))))
      : s ? h('div', { class: 'rf-slide' },
        x_design(h, s),
        h('div', { class: 'rf-stext' }, h('div', { class: 'muted small' }, `${D.at} of ${p.slides.length} · ${s.kind} · ${s.source}`), h('h2', {}, s.headline || s.title), s.headline ? h('div', { class: 'muted' }, s.title) : null,
          s.points?.length ? h('ul', {}, s.points.map((t) => h('li', {}, t))) : h('p', { class: 'muted' }, 'Claude is writing the points for this design…'),
          s.patterns?.length ? h('div', { class: 'rf-chips' }, s.patterns.map((t) => h('span', { class: 'rf-chip on' }, patternWire(h, t, 'rf-chip-wf'), t))) : null,
          s.link ? h('a', { class: 'btn small', href: s.link, target: '_blank', rel: 'noopener' }, 'Open the design ↗') : null))
        : h('div', { class: 'rf-slide cover' }, h('h1', {}, 'Summary'), p.summary ? h('p', {}, p.summary) : h('p', { class: 'muted' }, waiting ? 'Claude is writing the summary…' : 'No summary was written.'), p.notes ? h('p', { class: 'muted' }, p.notes) : null);
    X.put(stage,
      h('div', { class: 'rf-dbar' }, h('b', {}, p.title), h('span', { class: 'muted small' }, `${D.at + 1} / ${total}`),
        h('div', { class: 'row' },
          p.figma ? h('a', { class: 'btn small', href: p.figma, target: '_blank', rel: 'noopener' }, 'Open in Figma ↗') : X.act('Build it in Figma', async () => { await X.api(`/api/refs/presentations/${p.id}/figma`, { method: 'POST' }); X.toast('Queued: Claude builds the slides in Figma. The link shows up here when it is done.'); poll(); }, 'small'),
          X.act('Delete', async () => { if (!confirm('Delete this presentation from the app? Nothing is deleted in Figma.')) return; await X.api(`/api/refs/presentations/${p.id}`, { method: 'DELETE' }); closeDeck(); load(); }, 'small ghost'),
          h('button', { class: 'icon', 'aria-label': 'Close (Esc)', onclick: closeDeck }, '✕'))),
      slide,
      h('div', { class: 'rf-dnav' }, h('button', { class: 'small', disabled: D.at === 0 ? '' : null, onclick: () => go(-1) }, '← Back'), h('button', { class: 'small primary', disabled: D.at === total - 1 ? '' : null, onclick: () => go(1) }, 'Next →')));
  };
  const fetchIt = async () => { try { D.p = await X.api(`/api/refs/presentations/${id}`); render(); } catch (e) { X.toast(e.message, true); closeDeck(); } };
  const poll = () => { clearInterval(D.timer); let n = 0; D.timer = setInterval(async () => { if (!R.deck || ++n > 80) return clearInterval(D.timer); const was = JSON.stringify(D.p); await fetchIt(); if (D.p && JSON.stringify(D.p) !== was && D.p.slides.every((x) => x.points?.length) && (D.p.figma || n > 6)) clearInterval(D.timer); }, 4000); };
  R.deck = { el, key, D };
  window.addEventListener('keydown', key);
  document.body.append(el);
  await fetchIt();
  if (D.p && D.p.slides.some((x) => !x.points?.length)) poll();
}
function x_design(h, s) {
  return s.img ? h('div', { class: 'rf-sdesign' }, h('img', { src: s.img, alt: s.title })) : s.html ? fitted('rf-sdesign html', s.html, s.title) : h('div', { class: 'rf-sdesign none muted' }, 'No preview of this design');
}
function closeDeck() { if (!R.deck) return; clearInterval(R.deck.D.timer); window.removeEventListener('keydown', R.deck.key); R.deck.el.remove(); R.deck = null; }
