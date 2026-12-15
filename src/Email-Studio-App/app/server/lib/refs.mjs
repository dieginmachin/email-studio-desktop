// References: everything the studio can design from, in one place, and what each one is good for.
//
// A reference is one email design the studio knows about. Where it came from decides what you can do with it:
//   direct       an approved email of one of your brands, as a Figma frame: the studio duplicates it and changes only
//                what the brief asks (used for another brand it lends its structure, never its look)
//   structure    a Figma frame from a reference file, or an email that lives in Klaviyo as HTML: the studio keeps its
//                structure (row order, layout) and rebuilds it from the brand's own approved parts
//   inspiration  a picture (a screenshot, a save from a public or private library): the studio reads it for its
//                pattern and rebuilds from the brand's own parts; nothing is copied from it
//   pending      submitted, waiting on the client's OK: not a reference yet
//
// Sources: your brands' libraries (live, nothing to add), Figma files (read again on every check), Klaviyo (read again
// on every check), screenshots, and public or private libraries (a link you keep + the designs you save from it; those
// sites have no connection here, so their designs come in as screenshots).
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BRANDS_DIR, STUDIO_DIR, brandSlugs } from './paths.mjs';
import { readJson, tokenOf, writeJson } from './store.mjs';
import { brandOf } from './pipeline.mjs';
import { TAKES, blendNotes, normalize } from './blend.mjs';

export const REFS_DIR = join(STUDIO_DIR, 'references');
export const REF_FILES = join(REFS_DIR, 'files');
const INDEX = () => join(REFS_DIR, 'index.json');
const EVENTS = () => join(REFS_DIR, 'events.json');
const tool = async (name) => import(pathToFileURL(join(STUDIO_DIR, 'tools', `${name}.mjs`)).href);
const now = () => new Date().toISOString();
const uid = (p = 'r') => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const safeName = (n) => String(n || 'file').normalize('NFKD').replace(/[^\w.-]+/g, '_').replace(/^[._]+/, '').slice(-80) || 'file';

export const SOURCE_KINDS = {
  library: 'Your brands',
  figma: 'Figma file',
  klaviyo: 'Klaviyo',
  shots: 'Screenshots',
  public: 'Public library',
  private: 'Private library',
};
export const USES = {
  direct: { label: 'Build from it', line: 'Your own approved email, as a Figma frame. The studio duplicates it and changes only what the brief asks.' },
  structure: { label: 'Lends its structure', line: 'The studio keeps its row order and layout, and rebuilds it from the brand’s own approved parts.' },
  inspiration: { label: 'Inspiration', line: 'A picture. The studio reads its pattern and rebuilds from the brand’s own parts. Nothing is copied from it.' },
  pending: { label: 'Waiting on the client', line: 'Submitted, not approved yet. It becomes a reference on the client’s OK.' },
};
// the patterns a person can ask a remix for (also what the tagging step may answer)
export const PATTERNS = ['Full-bleed hero', 'Split hero', 'Text-first hero', 'GIF hero', 'Product grid 2×2', 'Product grid 3-up', 'Single product spotlight', 'Editorial letter', 'Founder note', 'Countdown / urgency bar', 'Announcement bar', 'Reviews / UGC', 'Before / after', 'Steps / how-to', 'Bundle builder', 'Comparison table', 'Category tiles', 'Discount code block', 'Free-shipping bar', 'Lifestyle gallery', 'Quote block', 'Plain-text style'];
// the kinds of email a studio is asked for; "Product" is the everyday campaign
const KINDS = [
  ['Welcome', /\bwelcome|bienvenid/i],
  ['Abandoned cart', /\babandon(?:ed)?\s*(?:cart|checkout)|carrito/i],
  ['Browse abandonment', /\bbrowse\s*abandon/i],
  ['Post-purchase', /\bpost[- ]?purchase|thank you for your order|order confirm|review request/i],
  ['Win-back', /\bwin[- ]?back|we miss you|sunset|re-?engage/i],
  ['Sale', /\b(sale|% ?off|\d+\s?%|black\s*friday|cyber|bfcm|early access|last chance|final hours|clearance|deal|promo|rebajas|descuento)\b/i],
  ['Launch', /\b(launch|new arrivals?|drop|introducing|meet the|just landed|preview)\b/i],
  ['Holiday', /\b(holiday|christmas|xmas|gift(?:ing| guide)?|valentine|mother'?s day|father'?s day|thanksgiving|navidad)\b/i],
  ['Letter', /\b(letter|note from|founder|our story|dear)\b/i],
  ['Newsletter', /\b(newsletter|digest|journal|roundup|edit)\b/i],
];
export const KIND_NAMES = [...KINDS.map(([k]) => k), 'Product'];
export const kindOf = (text, fallback = 'Product') => (KINDS.find(([, re]) => re.test(String(text || ''))) || [fallback])[0];

function load() {
  const d = readJson(INDEX(), null) || {};
  return { sources: d.sources || [], items: d.items || [], presentations: d.presentations || [], checkedAt: d.checkedAt || null };
}
function save(d) {
  mkdirSync(REFS_DIR, { recursive: true });
  writeJson(INDEX(), d);
}
function event(text, extra = {}) {
  const all = readJson(EVENTS(), []) || [];
  all.unshift({ at: now(), text, ...extra });
  mkdirSync(REFS_DIR, { recursive: true });
  writeJson(EVENTS(), all.slice(0, 120));
}
const figmaUrl = (fileKey, id) => (fileKey && id ? `https://www.figma.com/design/${fileKey}/?node-id=${String(id).replace(':', '-')}` : null);
const thumbFile = (id) => `${String(id).replace(/[^0-9A-Za-z-]/g, '-')}.png`;

// ---- your brands' libraries, read live (never stored twice) -------------------------------------------------------------
async function libraryItems() {
  const L = await tool('library');
  const out = [];
  const sources = [];
  for (const slug of brandSlugs()) {
    const b = brandOf(slug);
    let d = { templates: [] };
    try { d = L.loadLibrary(slug); } catch {}
    const have = new Set(existsSync(join(BRANDS_DIR, slug, 'thumbs')) ? readdirSync(join(BRANDS_DIR, slug, 'thumbs')) : []);
    const list = d.templates || [];
    sources.push({ id: `library:${slug}`, kind: 'library', name: b.name, brand: slug, live: true, count: list.length, note: list.length ? null : 'Not learned yet: Brands → Learn.' });
    for (const t of list) {
      if (t.missing) continue;
      const tf = thumbFile(t.id);
      out.push({
        id: `lib:${slug}:${t.id}`, source: `library:${slug}`, sourceKind: 'library', brand: slug, brandName: b.name,
        title: t.title || t.name, name: t.name, date: t.date || null,
        kind: t.kind === 'flow' ? kindOf(`${t.group} ${t.name}`, t.category || 'Product') : kindOf(t.name, t.category || 'Product'),
        flow: t.kind === 'flow', patterns: [t.signature].filter(Boolean), length: t.length || null, rowCount: Number(t.rows) || null, height: t.height || null,
        thumb: have.has(tf) ? `/thumbs/${slug}/${tf}` : t.thumb ? `/thumbs/${slug}/${String(t.thumb).split('/').pop()}` : null,
        figma: { fileKey: t.fileKey || b.figma?.fileKey || null, nodeId: t.nodeId || t.id }, link: figmaUrl(t.fileKey || b.figma?.fileKey, t.nodeId || t.id),
        use: t.status === 'submitted' ? 'pending' : 'direct', studio: t.source === 'studio', builtFrom: t.builtFromId || null, parts: t.parts || 0,
      });
    }
  }
  return { items: out, sources };
}

// ---- the whole picture ----------------------------------------------------------------------------------------------------
export async function refsData() {
  const d = load();
  const lib = await libraryItems();
  const srcById = Object.fromEntries(d.sources.map((s) => [s.id, s]));
  const stored = d.items.filter((i) => srcById[i.source]).map((i) => {
    const s = srcById[i.source];
    return { ...i, sourceKind: s.kind, sourceName: s.name, thumb: i.file && /\.(png|jpe?g|webp|gif)$/i.test(i.file) ? `/refs/file/${encodeURIComponent(i.file)}` : i.thumb || null, html: i.file && /\.html$/i.test(i.file) ? `/refs/file/${encodeURIComponent(i.file)}` : null, link: i.link || figmaUrl(i.figma?.fileKey, i.figma?.nodeId) };
  });
  const items = [...lib.items.map((i) => ({ ...i, sourceName: i.brandName })), ...stored];
  // how many designs were built from each reference (the library records what every studio email came from)
  const used = {};
  for (const i of lib.items) if (i.builtFrom) used[i.builtFrom] = (used[i.builtFrom] || 0) + 1;
  for (const i of items) i.used = used[i.figma?.nodeId] || used[String(i.id).split(':').pop()] || 0;
  const sources = [...lib.sources, ...d.sources.map((s) => ({ ...s, count: stored.filter((i) => i.source === s.id).length }))];
  return { sources, items, summary: summarize(items, sources), patterns: PATTERNS, kinds: KIND_NAMES, uses: USES, takes: TAKES, sourceKinds: SOURCE_KINDS, presentations: d.presentations.slice().reverse(), events: (readJson(EVENTS(), []) || []).slice(0, 30), checkedAt: d.checkedAt, connections: { figma: !!tokenOf('figma'), klaviyo: !!tokenOf('klaviyo') } };
}

// what the references mean for the person: what can be built today, from what, and where the holes are
export function summarize(items, sources = []) {
  const usable = items.filter((i) => i.use !== 'pending');
  const by = (k) => usable.filter((i) => i.use === k).length;
  const kinds = KIND_NAMES.map((k) => {
    const list = usable.filter((i) => i.kind === k);
    return { kind: k, total: list.length, direct: list.filter((i) => i.use === 'direct').length, structure: list.filter((i) => i.use === 'structure').length, inspiration: list.filter((i) => i.use === 'inspiration').length };
  });
  const gaps = kinds.filter((k) => !k.total).map((k) => k.kind);
  const thin = kinds.filter((k) => k.total && !k.direct).map((k) => k.kind);
  const untagged = usable.filter((i) => ['shots', 'public', 'private'].includes(i.sourceKind) && !i.tagged).length;
  const lines = [];
  const d = by('direct'), s = by('structure'), n = by('inspiration');
  if (!usable.length) lines.push('No references yet. Learn a brand (Brands → Learn), or add a Figma file, screenshots or Klaviyo here.');
  else {
    lines.push(`${usable.length} reference${usable.length === 1 ? '' : 's'}: ${d} you can build from as they are, ${s} that lend their structure, ${n} for inspiration.`);
    const strong = kinds.filter((k) => k.direct >= 3).map((k) => k.kind);
    if (strong.length) lines.push(`Strongest: ${strong.join(', ')}. With 3 or more approved designs of a kind, new emails of that kind can rotate layouts and not repeat.`);
    if (thin.length) lines.push(`None of your own yet: ${thin.join(', ')}. The studio can still design these from a borrowed structure or a picture, so expect more review.`);
    if (gaps.length) lines.push(`No reference at all: ${gaps.join(', ')}. A brief of this kind starts from the closest other layout. Add one design of each to fix that.`);
    if (untagged) lines.push(`${untagged} not read yet. “Read new references” tags them (kind and patterns) so the studio can pick them.`);
  }
  return { total: usable.length, direct: d, structure: s, inspiration: n, pending: items.length - usable.length, kinds, gaps, thin, untagged, lines, sources: sources.length };
}

// ---- sources ----------------------------------------------------------------------------------------------------------------
export async function addSource(b = {}) {
  const kind = String(b.kind || '');
  if (!['figma', 'klaviyo', 'shots', 'public', 'private'].includes(kind)) throw new Error('Pick what kind of source this is.');
  const d = load();
  const src = { id: uid('s'), kind, name: String(b.name || '').trim().slice(0, 80), url: String(b.url || '').trim() || null, brand: brandSlugs().includes(b.brand) ? b.brand : null, addedAt: now(), checkedAt: null, note: null };
  if (kind === 'figma') {
    const { parseFigmaUrl } = await tool('figma');
    const f = parseFigmaUrl(src.url);
    if (!f) throw new Error('Paste a Figma link (the file, one of its pages, or a section).');
    if (!tokenOf('figma')) throw new Error('Reading a Figma file needs a Figma token. Add one in Settings → Connections.');
    if (d.sources.some((s) => s.kind === 'figma' && s.fileKey === f.fileKey && (s.nodeId || null) === (f.nodeId || null))) throw new Error('That Figma link is already a source.');
    Object.assign(src, f);
  } else if (kind === 'klaviyo') {
    if (!tokenOf('klaviyo')) throw new Error('Connect Klaviyo first: Settings → Connections → Klaviyo.');
    if (d.sources.some((s) => s.kind === 'klaviyo')) throw new Error('Klaviyo is already a source.');
    src.name ||= 'Klaviyo';
  } else if (kind !== 'shots' && src.url && !/^https?:\/\//i.test(src.url)) throw new Error('That link doesn’t look right. It should start with https://');
  src.name ||= { shots: 'Screenshots', public: 'Public library', private: 'Private library', figma: 'Figma file' }[kind];
  d.sources.push(src);
  save(d);
  event(`Source added: ${src.name}`, { source: src.id });
  if (kind === 'figma' || kind === 'klaviyo') { try { await syncSource(src.id); } catch (e) { setNote(src.id, e.message); } }
  return load().sources.find((s) => s.id === src.id);
}
function setNote(id, note) {
  const d = load();
  const s = d.sources.find((x) => x.id === id);
  if (s) { s.note = note; s.checkedAt = now(); save(d); }
}
export function removeSource(id) {
  const d = load();
  const s = d.sources.find((x) => x.id === id);
  if (!s) throw new Error('That source is already gone.');
  for (const i of d.items.filter((x) => x.source === id)) if (i.file) rmSync(join(REF_FILES, i.file), { force: true });
  d.items = d.items.filter((x) => x.source !== id);
  d.sources = d.sources.filter((x) => x.id !== id);
  save(d);
  event(`Source removed: ${s.name}`);
  return { ok: true };
}

// read one source again: new designs come in, ones that are gone leave, tags a person set are kept
export async function syncSource(id) {
  const d = load();
  const s = d.sources.find((x) => x.id === id);
  if (!s) throw new Error('That source is gone.');
  const mine = d.items.filter((i) => i.source === id);
  const prev = Object.fromEntries(mine.map((i) => [i.key, i]));
  let fresh = null;
  if (s.kind === 'figma') {
    const tok = tokenOf('figma');
    if (!tok) throw new Error('No Figma token: add one in Settings → Connections.');
    const { emailsAt } = await tool('scan');
    const r = await emailsAt(s.fileKey, s.nodeId, { tok });
    if (!s.name || s.name === 'Figma file') s.name = r.place || r.file || s.name;
    s.fileName = r.file || null;
    fresh = (r.emails || []).map((e) => ({ key: e.id, title: String(e.name || '').replace(/^\S*\d{6}\s*(\([A-Z0-9]{1,6}\))?\s*/, '').trim() || e.name, name: e.name, date: e.date || null, figma: { fileKey: e.fileKey || s.fileKey, nodeId: e.id }, kind: kindOf(`${e.name} ${e.section || ''} ${e.pageName || ''}`), group: e.section || e.pageName || null, use: 'structure', height: e.height || null }));
    s.note = r.note || (fresh.length ? null : 'No email frames found there (about 600 wide).');
    await figmaThumbs(s, fresh).catch((e) => { s.note = `Previews not read: ${e.message}`; });
  } else if (s.kind === 'klaviyo') {
    const K = await tool('klaviyo');
    const tok = tokenOf('klaviyo');
    if (!tok) throw new Error('No Klaviyo key: add one in Settings → Connections.');
    const [tpl, fl, ca] = await Promise.all([K.templates(tok), K.flows(tok).catch(() => []), K.campaigns(tok).catch(() => [])]);
    mkdirSync(REF_FILES, { recursive: true });
    fresh = tpl.map((t) => {
      const file = `kl-${safeName(t.id)}.html`;
      if (t.html) writeFileSync(join(REF_FILES, file), t.html);
      return { key: t.id, title: t.name, name: t.name, date: (t.updated || '').slice(0, 10) || null, kind: kindOf(t.name), file: t.html ? file : null, use: 'structure', editor: t.editor || null };
    });
    s.flows = fl.map((f) => ({ name: f.name, status: f.status, trigger: f.trigger })).slice(0, 80);
    s.campaigns = ca.length;
    s.note = `${tpl.length} templates · ${fl.length} flows (${fl.filter((f) => f.status === 'live').length} live) · ${ca.length} campaigns`;
  } else return s; // screenshots and library links have nothing to read again
  const keep = new Set(fresh.map((f) => f.key));
  const added = fresh.filter((f) => !prev[f.key]).length;
  const gone = mine.filter((i) => !keep.has(i.key)).length;
  d.items = [...d.items.filter((i) => i.source !== id), ...fresh.map((f) => ({ id: prev[f.key]?.id || uid(), source: id, addedAt: prev[f.key]?.addedAt || now(), ...f,
    // what a person or the tagging step said wins over what the name suggests
    ...(prev[f.key]?.tagged ? { kind: prev[f.key].kind, patterns: prev[f.key].patterns, note: prev[f.key].note, tagged: prev[f.key].tagged, brand: prev[f.key].brand } : { patterns: prev[f.key]?.patterns || [] }),
    file: f.file || prev[f.key]?.file || null }))];
  s.checkedAt = now();
  save(d);
  if (added || gone) event(`${s.name}: ${added ? `${added} new` : ''}${added && gone ? ', ' : ''}${gone ? `${gone} gone` : ''}`, { source: id });
  return { ...s, added, gone, count: fresh.length };
}
async function figmaThumbs(s, fresh) {
  const tok = tokenOf('figma');
  mkdirSync(REF_FILES, { recursive: true });
  const { getJson } = await tool('lib');
  const API = process.env.EMAIL_STUDIO_FIGMA_API || 'https://api.figma.com/v1';
  const need = fresh.filter((f) => !existsSync(join(REF_FILES, `fg-${s.fileKey}-${thumbFile(f.key)}`))).slice(0, 40);
  for (let i = 0; i < need.length; i += 6) {
    const batch = need.slice(i, i + 6);
    const r = await getJson(`${API}/images/${s.fileKey}?ids=${encodeURIComponent(batch.map((b) => b.key).join(','))}&format=png&scale=0.5`, { 'x-figma-token': tok }, { timeoutMs: 90000 });
    for (const [id, url] of Object.entries(r.images || {})) {
      if (!url) continue;
      const res = await fetch(url);
      if (res.ok) writeFileSync(join(REF_FILES, `fg-${s.fileKey}-${thumbFile(id)}`), Buffer.from(await res.arrayBuffer()));
    }
  }
  for (const f of fresh) { const file = `fg-${s.fileKey}-${thumbFile(f.key)}`; if (existsSync(join(REF_FILES, file))) f.file = file; }
}

// every source that can be read again (the timer calls this; "Check sources now" too)
let checking = false;
export async function syncRefs() {
  if (checking) return { busy: true };
  checking = true;
  const out = { checked: 0, added: 0, gone: 0, failed: [] };
  try {
    for (const s of load().sources.filter((x) => ['figma', 'klaviyo'].includes(x.kind))) {
      try { const r = await syncSource(s.id); out.checked++; out.added += r.added || 0; out.gone += r.gone || 0; }
      catch (e) { out.failed.push(`${s.name}: ${e.message}`); setNote(s.id, e.message); }
    }
    const d = load();
    d.checkedAt = now();
    save(d);
  } finally { checking = false; }
  return out;
}

// ---- screenshots and saves from a library -----------------------------------------------------------------------------------
export function addShots({ source, files = [], link = null, brand = null } = {}) {
  const d = load();
  let s = d.sources.find((x) => x.id === source && ['shots', 'public', 'private'].includes(x.kind));
  if (!s) {
    s = d.sources.find((x) => x.kind === 'shots') || { id: uid('s'), kind: 'shots', name: 'Screenshots', url: null, addedAt: now() };
    if (!d.sources.includes(s)) d.sources.push(s);
  }
  mkdirSync(REF_FILES, { recursive: true });
  const added = [];
  for (const f of (Array.isArray(files) ? files : []).slice(0, 40)) {
    const buf = Buffer.from(String(f?.data || '').replace(/^data:[^,]*,/, ''), 'base64');
    const name = safeName(f?.name);
    if (!buf.length || !/\.(png|jpe?g|webp|gif)$/i.test(name)) continue;
    if (buf.length > 20e6) throw new Error(`${name} is over 20 MB.`);
    const id = uid();
    const file = `${id}-${name}`;
    writeFileSync(join(REF_FILES, file), buf);
    const title = name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim();
    const item = { id, source: s.id, key: id, title, name, file, kind: kindOf(title), patterns: [], use: 'inspiration', link: link && /^https?:\/\//i.test(link) ? link : null, brand: brandSlugs().includes(brand) ? brand : null, addedAt: now() };
    d.items.push(item);
    added.push(item.id);
  }
  if (!added.length) throw new Error('Drop PNG, JPG, WebP or GIF pictures.');
  save(d);
  event(`${added.length} picture${added.length === 1 ? '' : 's'} added to ${s.name}`, { source: s.id });
  return { added, source: s.id };
}
// pictures kept from a live search (find.mjs): each with the page it was found on. Inspiration, like any picture.
export function addFound(list = []) {
  const d = load();
  let s = d.sources.find((x) => x.kind === 'public' && x.found);
  if (!s) { s = { id: uid('s'), kind: 'public', name: 'Found online', url: null, found: true, addedAt: now(), note: 'Kept from Find references. Each one links to the page it was found on.' }; d.sources.push(s); }
  mkdirSync(REF_FILES, { recursive: true });
  const added = [], had = [], map = {};
  for (const f of list.slice(0, 40)) {
    const old = d.items.find((i) => i.source === s.id && i.key === f.key);
    if (old) { had.push(old.id); if (f.fid) map[f.fid] = old.id; continue; }
    const id = uid();
    const file = `${id}-${safeName(f.title).slice(0, 40)}.${f.ext}`;
    writeFileSync(join(REF_FILES, file), f.buf);
    d.items.push({ id, source: s.id, key: f.key, title: f.title, name: f.title, file, kind: kindOf(`${f.title} ${f.q || ''}`), patterns: [], use: 'inspiration', link: f.page || null, format: f.lens || null, found: { on: f.source, by: f.by || null, q: f.q || null }, addedAt: now() });
    added.push(id);
    if (f.fid) map[f.fid] = id;
  }
  save(d);
  if (added.length) event(`${added.length} reference${added.length === 1 ? '' : 's'} kept from a search`, { source: s.id });
  return { added, had, map, source: s.id };
}
export function updateItem(id, patch = {}) {
  const d = load();
  const i = d.items.find((x) => x.id === id);
  if (!i) throw new Error('Your brands’ own templates are sorted in Brands. Only added references can be changed here.');
  if (patch.title != null) i.title = String(patch.title).trim().slice(0, 140) || i.title;
  if (patch.kind != null && KIND_NAMES.includes(patch.kind)) i.kind = patch.kind;
  if (Array.isArray(patch.patterns)) i.patterns = patch.patterns.map((p) => String(p).trim().slice(0, 60)).filter(Boolean).slice(0, 8);
  if (patch.note != null) i.note = String(patch.note).slice(0, 600);
  if (patch.link != null) i.link = /^https?:\/\//i.test(patch.link) ? String(patch.link) : null;
  i.tagged = i.tagged || 'you';
  if (patch.kind != null || patch.patterns) i.tagged = 'you';
  save(d);
  return i;
}
export function removeItem(id) {
  const d = load();
  const i = d.items.find((x) => x.id === id);
  if (!i) throw new Error('Only added references can be removed here.');
  if (i.file && d.sources.find((s) => s.id === i.source)?.kind !== 'figma') rmSync(join(REF_FILES, i.file), { force: true });
  d.items = d.items.filter((x) => x.id !== id);
  save(d);
  return { ok: true };
}

// ---- the tagging step (Claude reads the pictures and says what each one is) -------------------------------------------------
export function untagged(limit = 24) {
  const d = load();
  return d.items.filter((i) => !i.tagged && i.file && /\.(png|jpe?g|webp)$/i.test(i.file)).slice(0, limit).map((i) => ({ id: i.id, title: i.title, file: `references/files/${i.file}` }));
}
export function applyTags(list = []) {
  const d = load();
  let n = 0;
  for (const t of list) {
    const i = d.items.find((x) => x.id === t.id);
    if (!i || i.tagged === 'you') continue;
    if (KIND_NAMES.includes(t.kind)) i.kind = t.kind;
    i.patterns = (t.patterns || []).map((p) => String(p).slice(0, 60)).filter(Boolean).slice(0, 8);
    if (t.title && (!i.title || /^(screenshot|screen shot|image|img|untitled|captura)/i.test(i.title))) i.title = String(t.title).slice(0, 140);
    if (t.note) i.note = String(t.note).slice(0, 600);
    i.tagged = 'claude';
    n++;
  }
  save(d);
  if (n) event(`${n} reference${n === 1 ? '' : 's'} read and tagged`);
  return n;
}

// ---- remix: a new design for a brand, from one or more references and the patterns asked for --------------------------------
// Returns what the app's "New design" needs (server.mjs quickDesign): the Figma frame to start from when there is one,
// and the notes the maker follows.
export async function remixPlan({ ids = [], brand, patterns = [], ask = '', weights = null, takes = null } = {}) {
  const data = await refsData();
  const chosen = ids.map((id) => data.items.find((i) => i.id === id)).filter(Boolean);
  if (!chosen.length) throw new Error('Pick at least one reference.');
  if (!brandSlugs().includes(brand)) throw new Error('Pick the brand this design is for.');
  // the blend: each reference's share (they add up to 100). The design starts from the heaviest one that is a Figma frame.
  const blend = chosen.length > 1 ? normalize(chosen.map((i) => ({ id: i.id, title: i.title, weight: weights?.[i.id], take: takes?.[i.id] }))) : [];
  const order = blend.length ? blend.map((p) => chosen.find((i) => i.id === p.id)) : chosen;
  const base = order.find((i) => i.figma?.nodeId && i.figma?.fileKey && (!blend.length || blend.find((p) => p.id === i.id).weight > 0)) || null;
  const pct = (i) => (blend.length ? ` · ${blend.find((p) => p.id === i.id).weight}%` : '');
  const line = (i) => `- ${i.title} (${i.sourceName}${i.kind ? `, ${i.kind}` : ''})${i.patterns?.length ? ` · patterns: ${i.patterns.join(', ')}` : ''}${i.figma?.nodeId ? ` · Figma frame ${i.figma.nodeId} in file ${i.figma.fileKey}` : i.file ? ` · ${/\.html$/i.test(i.file) ? 'HTML' : 'picture'}: references/files/${i.file}` : ''}${i.link && !i.figma ? ` · ${i.link}` : ''}`;
  const notes = [
    base ? `Start from the Figma frame of “${base.title}”${base.brand && base.brand !== brand ? ' (another brand: it lends its structure only; colours, fonts, logo, photos and copy come from this brand)' : ''}.` : 'There is no Figma frame to start from: read the reference files below for their structure (row order, layout, proportions) and rebuild it from this brand’s own approved rows.',
    'References:', ...order.map((i) => line(i) + pct(i)),
    blend.length ? blendNotes(blend) : null,
    blend.length && base && base.id !== blend[0].id ? `The leading reference (“${blend[0].title}”) is not a Figma frame, so the build starts from “${base.title}” and reshapes it toward the leader.` : null,
    patterns.length ? `Patterns asked for: ${patterns.join(', ')}. Use this brand’s own approved row for each pattern (the library’s parts); if the brand has no row for one, say so in DECISION.md and use the closest it has.` : null,
    String(ask || '').trim() ? `In the person’s words: ${String(ask).trim()}` : null,
    'A reference that is a picture or HTML is read for its pattern only. Never copy its images, logo or words.',
  ].filter(Boolean).join('\n');
  return { chosen, base, blend, notes, pick: base ? { id: base.figma.nodeId, name: `${base.sourceName} · ${base.title}`, fileKey: base.figma.fileKey, why: 'Picked on the References canvas', brand: base.brand || null, brandName: base.brandName || base.sourceName } : null };
}

// ---- presentations: a deck of chosen designs, in the app at once, and in Figma when asked -----------------------------------
export async function createPresentation({ ids = [], title = '', brand = null, model = null, notes = '', by = null } = {}) {
  const data = await refsData();
  const chosen = ids.map((id) => data.items.find((i) => i.id === id)).filter(Boolean);
  if (!chosen.length) throw new Error('Pick the designs to present.');
  const d = load();
  const b = brandSlugs().includes(brand) ? brandOf(brand) : null;
  const p = {
    id: uid('p'), title: String(title).trim().slice(0, 120) || `${b?.name || chosen[0].sourceName} · ${chosen.length} design${chosen.length === 1 ? '' : 's'}`,
    brand: b ? brand : null, brandName: b?.name || null, model: /^https?:\/\//i.test(model || '') ? model : null, notes: String(notes).slice(0, 1200), by, at: now(), figma: null,
    slides: chosen.map((i) => ({ ref: i.id, title: i.title, kind: i.kind, source: i.sourceName, use: i.use, img: i.thumb, html: i.html || null, link: i.link, patterns: i.patterns || [], points: [], date: i.date || null })),
  };
  d.presentations.push(p);
  d.presentations = d.presentations.slice(-60);
  save(d);
  event(`Presentation made: ${p.title}`);
  return p;
}
export function presentation(id) {
  const p = load().presentations.find((x) => x.id === id);
  if (!p) throw new Error('That presentation is gone.');
  return p;
}
export function patchPresentation(id, patch) {
  const d = load();
  const p = d.presentations.find((x) => x.id === id);
  if (!p) return null;
  if (patch.figma !== undefined) p.figma = patch.figma;
  if (patch.summary !== undefined) p.summary = patch.summary;
  for (const s of patch.slides || []) { const t = p.slides.find((x) => x.ref === s.ref); if (t) { t.points = (s.points || []).slice(0, 4).map((x) => String(x).slice(0, 200)); if (s.headline) t.headline = String(s.headline).slice(0, 120); } }
  save(d);
  return p;
}
export function removePresentation(id) {
  const d = load();
  d.presentations = d.presentations.filter((x) => x.id !== id);
  save(d);
  return { ok: true };
}

// ---- a reference's dossier, by code: what it is, where it came from, what it is good for, what came out of it ----------------
export async function refDossier(id) {
  const data = await refsData();
  const i = data.items.find((x) => x.id === id);
  if (!i) throw new Error('That reference is gone.');
  const nodeId = i.figma?.nodeId || null;
  const children = data.items.filter((x) => x.builtFrom && nodeId && x.builtFrom === nodeId).map((x) => ({ id: x.id, title: x.title, brandName: x.brandName, date: x.date, thumb: x.thumb, link: x.link }));
  const siblings = data.items.filter((x) => x.id !== i.id && x.kind === i.kind && x.use !== 'pending').slice(0, 6).map((x) => ({ id: x.id, title: x.title, source: x.sourceName, use: x.use, thumb: x.thumb }));
  const src = data.sources.find((s) => s.id === i.source) || {};
  return {
    item: i,
    facts: [
      ['Source', `${SOURCE_KINDS[i.sourceKind] || i.sourceKind} · ${i.sourceName}`],
      ['Kind of email', `${i.kind}${i.flow ? ' (flow)' : ''}`],
      ['Patterns', (i.patterns || []).join(', ') || (i.tagged ? 'none named' : 'not read yet')],
      ['Dated', i.date || null], ['Length', i.length || (i.height ? `${i.height} px` : null)],
      ['Added', i.addedAt ? i.addedAt.slice(0, 10) : null], ['Last checked', src.checkedAt ? src.checkedAt.slice(0, 10) : src.live ? 'live' : null],
      ['Tagged by', i.sourceKind === 'library' ? 'the library sorter' : i.tagged === 'you' ? 'you' : i.tagged === 'claude' ? 'Claude (read from the picture)' : 'its name only'],
    ].filter(([, v]) => v),
    use: { key: i.use, ...USES[i.use] },
    can: i.use === 'direct' ? ['Build a new email from it for the same brand (duplicate, change only what the brief names).', 'Lend its structure to another brand.', 'Remix it with patterns from other references.', 'Put it in a presentation.']
      : i.use === 'structure' ? ['Rebuild its structure for any brand from that brand’s own approved parts.', 'Remix it with patterns from other references.', 'Put it in a presentation.']
        : i.use === 'inspiration' ? ['Ask for its pattern in a remix (the studio reads the picture).', 'Put it in a presentation as a reference.'] : ['Nothing yet: it waits on the client’s OK.'],
    cannot: i.use === 'direct' ? ['Carry its look, photos or copy to another brand.'] : i.use === 'pending' ? [] : ['Be duplicated as it is: there is no approved frame of your brand behind it.', 'Lend its images, logo or words.'],
    builtFromIt: children, sameKind: siblings, note: i.note || null,
  };
}
