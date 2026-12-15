// Two answers to "where did this come from?"
//
//   sourcesOf()  one email: the design its layout was borrowed from, every row with what it was built from, every picture
//                with the page it was found on and the rows that use it, every price or offer with the page that says it.
//                Read from what the build already writes (pick.json, build.json, assets/index.json, the prospect card).
//   the board    one lead: the pictures the studio could find for it (its website, its products, its about page, the
//                reference designs it starts from, images Claude found through a connector, Pomelli images, files you drop),
//                each with where it came from. You pick which ones the emails may use; the next build gets exactly those.
//
// No AI here. Files live beside the lead's brand card: brands/<workspace>/prospects/<lead>.board/ (index.json + pictures).
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { BRANDS_DIR, STUDIO_DIR, brandSlugs } from './paths.mjs';
import { readJson, writeJson } from './store.mjs';
import { isBlocked } from './capture.mjs';
import { TAKES, blendNotes, normalize } from './blend.mjs';
import { editPrompt, genPrompt, kit, runSheet, shotOf } from './shots.mjs';

const UA = { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36' };
const tf = (id) => `${String(id).replace(/[^0-9A-Za-z-]/g, '-')}.png`;
const figmaUrl = (fileKey, id) => (fileKey && id ? `https://www.figma.com/design/${fileKey}/?node-id=${String(id).replace(':', '-')}` : null);
const safeName = (s) => String(s || 'image').replace(/[^\w.\- ()]+/g, '_').slice(0, 80);
const okSlug = (s) => /^[a-z0-9-]{1,60}$/.test(String(s || ''));

export const KINDS = {
  site: 'From the website', product: 'Product photo', about: 'About page', logo: 'Logo', social: 'Social media',
  found: 'Found online', reference: 'Reference design', pomelli: 'Pomelli', generated: 'AI image', upload: 'Added by you',
  competitor: 'Competitor', lookalike: 'Lookalike site', pinterest: 'Pinterest', emailref: 'Email reference', adref: 'Ad reference', link: 'Link',
};
// what each kind is for, said on the board and in the lead doc
export const REFERENCE_KINDS = new Set(['reference', 'competitor', 'lookalike', 'pinterest', 'emailref', 'adref', 'link']);
// pictures the emails may show; reference designs are inspiration only (they belong to another brand)
const USABLE = new Set(['site', 'product', 'about', 'logo', 'social', 'found', 'pomelli', 'generated', 'upload']);

// ---- the design a layout came from: its picture, wherever the studio keeps it --------------------------------------------
function designPicture(fileKey, id) {
  for (const b of brandSlugs()) {
    const tpls = readJson(join(BRANDS_DIR, b, 'templates.json'), null)?.templates || [];
    const t = tpls.find((x) => String(x.id) === String(id) && (!fileKey || !x.fileKey || x.fileKey === fileKey));
    if (t && existsSync(join(BRANDS_DIR, b, 'thumbs', tf(id)))) return { url: `/thumbs/${b}/${tf(id)}`, brand: b, brandName: readJson(join(BRANDS_DIR, b, 'brand.json'), {})?.name || b };
    if (t) return { url: null, brand: b, brandName: readJson(join(BRANDS_DIR, b, 'brand.json'), {})?.name || b };
  }
  return { url: null, brand: null, brandName: null };
}

// ---- one email: where each part came from ----------------------------------------------------------------------------------
export function sourcesOf(slug, id) {
  if (!okSlug(slug) || !/^[A-Za-z0-9_.-]+$/.test(String(id))) throw new Error('Bad email.');
  const dir = join(BRANDS_DIR, slug, 'emails', id);
  if (!existsSync(dir)) return { built: false, inspiration: [], rows: [], pictures: [], claims: [], copy: null, board: null };
  const build = readJson(join(dir, 'build.json'), null) || {};
  const pick = readJson(join(dir, 'pick.json'), null);
  const assets = readJson(join(dir, 'assets', 'index.json'), null);
  const card = readJson(join(dir, 'prospect.json'), null);
  const fileUrl = (f) => `/assets/${slug}/${id}/${encodeURIComponent(String(f).replace(/^assets\//, ''))}`;

  // the layout: the design picked for it, else the precedent the build names
  const inspiration = [];
  const prec = pick?.id ? { id: pick.id, fileKey: pick.fileKey, name: pick.name, why: pick.why } : build.precedent?.nodeId ? { id: build.precedent.nodeId, fileKey: build.precedent.fileKey, name: build.precedent.name, why: null } : null;
  if (prec) {
    const pic = designPicture(prec.fileKey, prec.id);
    inspiration.push({ what: 'Layout', name: prec.name, why: prec.why, figma: figmaUrl(prec.fileKey, prec.id), thumb: pic.url, brand: build.precedentBrand || pic.brandName });
  }
  // rows: what each one was built from (another design's row, the brief, a remix) and the file it shows
  const rows = (build.rows || []).map((r) => {
    const files = String(r.asset || '').split(/[;,]/).map((x) => (x.match(/(assets|images)\/[^()]+?\.(?:jpe?g|png|webp|gif)/i) || [])[0]?.trim()).filter(Boolean);
    return { name: r.name, how: r.provenance || null, from: r.from || null, note: r.note || null, files };
  });
  // a row borrowed from the layout's own brand belongs to the layout; from another brand the studio knows, it gets its own line
  const known = brandSlugs().map((b) => readJson(join(BRANDS_DIR, b, 'brand.json'), {})?.name).filter(Boolean);
  const lay = inspiration[0];
  for (const r of rows) {
    if (!r.from) continue;
    const f = r.from.toLowerCase();
    if (lay?.brand && f.startsWith(String(lay.brand).toLowerCase())) { (lay.rows ||= []).push(r.name); continue; }
    const other = known.find((n) => f.startsWith(n.toLowerCase()));
    if (!other) continue;
    const line = inspiration.find((x) => x.what === 'Row' && x.brand === other);
    if (line) line.rows.push(r.name); else inspiration.push({ what: 'Row', name: r.from.slice(0, 90), brand: other, rows: [r.name] });
  }
  // pictures: every file the build had, where it was found, and the rows that show it
  const pictures = (assets?.assets || []).filter((x) => x.file && (x.kind === 'image' || /\.(jpe?g|png|webp|gif)$/i.test(x.file))).map((x) => {
    const used = rows.filter((r) => r.files.includes(x.file)).map((r) => r.name);
    const isHost = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(String(x.from || ''));
    const where = x.board ? KINDS[x.board] || 'Lead board' : isHost ? `Found on ${x.from}` : x.from === 'you' ? 'Added by you' : x.from === 'task' ? 'Attached to the task' : x.from === 'linked task' ? 'A linked task' : x.from || 'Unknown';
    return { name: x.name, url: fileUrl(x.forFigma || x.file), where, page: x.page || (x.view && /^https?:/.test(x.view) ? x.view : isHost ? `https://${x.from}` : null), ai: !!x.ai || ['pomelli', 'generated'].includes(x.board), used };
  });
  // claims: prices, offers and facts, each with the page that says it
  const claims = [];
  for (const s of build.siteCheck || []) claims.push({ text: [s.title, s.price ? `${s.price}${s.currency ? ` ${s.currency}` : ''}` : null].filter(Boolean).join(' · '), page: s.link || null, note: s.note || null });
  for (const o of card?.offers || []) claims.push({ text: typeof o === 'string' ? o : o.text || JSON.stringify(o), page: (typeof o === 'object' && o.url) || card.website || null, note: 'On the brand’s website' });
  for (const s of card?.research?.sources || []) claims.push({ text: s.title || s.what || s.url, page: s.url || null, note: s.note || 'Research' });
  const copy = build.copyDrafted ? { how: 'drafted', text: card ? 'Drafted by Claude from the brief and what the brand says on its website' : 'Drafted by Claude from the brief' } : build.briefCopy?.length ? { how: 'brief', text: 'Taken from the brief, word for word' } : null;
  const shown = rows.filter((r) => r.from || r.how).length;
  return {
    built: !!build.rows, inspiration, rows, pictures, claims, copy,
    lead: card ? { name: card.name, website: card.website || null, slug: card.slug || null, board: card.slug ? boardSummary(slug, card.slug) : null } : null,
    told: { rows: rows.length, withSource: shown, pictures: pictures.length, unused: pictures.filter((p) => !p.used.length).length },
  };
}

// ---- the lead's board -------------------------------------------------------------------------------------------------------
const boardDir = (ws, lead) => {
  if (!okSlug(ws) || !okSlug(lead)) throw new Error('Bad board.');
  return join(BRANDS_DIR, ws, 'prospects', `${lead}.board`);
};
const indexOf = (ws, lead) => readJson(join(boardDir(ws, lead), 'index.json'), null) || { items: [], at: null };
const saveIndex = (ws, lead, idx) => { mkdirSync(boardDir(ws, lead), { recursive: true }); writeJson(join(boardDir(ws, lead), 'index.json'), { ...idx, at: new Date().toISOString() }); return idx; };
const cardOf = (ws, lead) => readJson(join(BRANDS_DIR, ws, 'prospects', `${lead}.json`), null);
const withUrls = (ws, lead, idx) => ({ ...idx, ws, lead, items: idx.items.map((x) => ({ ...x, label: KINDS[x.kind] || x.kind, url: x.file ? `/inspo/${ws}/${lead}/${encodeURIComponent(x.file)}` : x.src || null, usable: USABLE.has(x.kind) })) });

export function boardSummary(ws, lead) {
  try {
    const idx = indexOf(ws, lead);
    return { items: idx.items.length, picked: idx.items.filter((x) => x.pick).length, at: idx.at };
  } catch { return null; }
}
export function getBoard(ws, lead) {
  const card = cardOf(ws, lead);
  const b = withUrls(ws, lead, indexOf(ws, lead));
  return { ...b, name: card?.name || lead, website: card?.website || null, folder: boardDir(ws, lead), pomelli: watchState(ws, lead), blend: boardBlend(b.items), kit: kit(card, b.items), takes: TAKES };
}
// the references that carry a share, as a blend adding up to 100 (none set = no blend yet)
export function boardBlend(items = []) {
  const refs = items.filter((x) => REFERENCE_KINDS.has(x.kind) && Number.isFinite(x.weight));
  return refs.length > 1 ? normalize(refs.map((x) => ({ id: x.id, title: x.title || KINDS[x.kind], weight: x.weight, take: x.take }))) : [];
}
export function boardFile(ws, lead, name) {
  const f = join(boardDir(ws, lead), basename(String(name)));
  return f.startsWith(boardDir(ws, lead)) && existsSync(f) ? f : null;
}

// a page's own picture (og:image / twitter:image), for a link pasted without a picture
async function pagePicture(page) {
  const r = await fetch(page, { headers: { ...UA, accept: 'text/html,*/*' }, redirect: 'follow', signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`the page answered ${r.status}`);
  const html = (await r.text()).slice(0, 400000);
  const m = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image)["'][^>]*content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/i);
  const title = (html.match(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']+)["']/i) || html.match(/<title[^>]*>([^<]{1,140})/i) || [])[1] || '';
  return { src: m ? new URL(m[1].replace(/&amp;/g, '&'), r.url).href : null, title: title.replace(/&amp;/g, '&').replace(/&#0?39;/g, '’').replace(/&quot;/g, '"').trim() };
}
async function download(url) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15000) });
  const type = r.headers.get('content-type') || '';
  const ext = /png/.test(type) ? 'png' : /webp/.test(type) ? 'webp' : /gif/.test(type) ? 'gif' : /jpe?g/.test(type) ? 'jpg' : /svg/.test(type) ? 'svg' : null;
  const buf = Buffer.from(await r.arrayBuffer());
  if (!r.ok) throw new Error(`the page answered ${r.status}`);
  if (!ext) throw new Error('not a picture');
  if (buf.length < 1500 || buf.length > 15e6) throw new Error('too small or too big');
  return { buf, ext };
}
// one picture onto the board: a link (downloaded now, so it can't vanish) or a file's bytes
async function put(ws, lead, idx, { kind = 'found', title = '', src = null, page = null, data = null, name = null, file = null, by = 'studio', pick = null, note = null, extra = null }) {
  if (src && idx.items.some((x) => x.src === src)) return null;
  if (!src && !data && !file && page && idx.items.some((x) => x.page === page)) return null;
  const n = idx.items.reduce((m, x) => Math.max(m, x.n || 0), 0) + 1;
  let buf, ext;
  // a page without a picture (a competitor's site, an Instagram profile, a pin): its own share picture, else the link alone
  if (!src && !data && !file && page && /^https?:\/\//i.test(page)) {
    let pp = { src: null, title: '' };
    try { pp = await pagePicture(page); } catch {}
    title = title || pp.title;
    if (pp.src) { try { ({ buf, ext } = await download(pp.src)); src = pp.src; } catch {} }
    if (!buf) {
      const item = { id: `i${n}`, n, kind, title: String(title || page).slice(0, 120), src: null, page, file: null, by, note: note || 'Link only: the page shows no picture to a reader', pick: false, at: new Date().toISOString() };
      idx.items.push(item);
      return item;
    }
  }
  else if (data) { buf = Buffer.from(String(data), 'base64'); ext = (String(name || '').match(/\.(jpe?g|png|webp|gif|svg)$/i)?.[1] || 'png').toLowerCase().replace('jpeg', 'jpg'); }
  else if (file) { ext = (file.match(/\.(\w+)$/)?.[1] || 'png').toLowerCase(); }
  else if (src) ({ buf, ext } = await download(src));
  else throw new Error('Give a link or a file.');
  const fname = `${String(n).padStart(2, '0')}-${kind}-${safeName((title || name || 'image').replace(/\.\w+$/, '')).slice(0, 40)}.${ext}`;
  mkdirSync(boardDir(ws, lead), { recursive: true });
  if (buf) writeFileSync(join(boardDir(ws, lead), fname), buf); else copyFileSync(file, join(boardDir(ws, lead), fname));
  const item = { id: `i${n}`, n, kind, title: String(title || name || '').slice(0, 120), src, page, file: fname, by, note, pick: pick ?? USABLE.has(kind), at: new Date().toISOString(), ...(extra || {}) };
  idx.items.push(item);
  return item;
}

// gather what the studio can find by itself: the website (read already by the lead card), its products and about page,
// and the reference designs the emails start from
export async function gatherBoard(ws, lead, { readLead } = {}) {
  const card = cardOf(ws, lead);
  if (!card) throw new Error(`No brand card for "${lead}" in ${ws}.`);
  const idx = indexOf(ws, lead);
  const got = [], failed = [];
  const add = async (x) => { try { const it = await put(ws, lead, idx, x); if (it) got.push(it); } catch (e) { failed.push({ src: x.src || x.title, error: e.message }); } };
  let site = card;
  if (card.website && readLead && !card.captured) { try { site = { ...card, ...(await readLead(card.website)) }; } catch {} }
  // a site that blocks automated readers: nothing to download from it; your browser reads it instead (capture.mjs)
  if ((isBlocked(site) || (isBlocked(card) && site.error)) && !site.captured) return { ...getBoard(ws, lead), added: 0, failed: [], blocked: true, why: site.error };
  if (site.captured) site = { ...site, logo: null, shareImage: null, products: [], about: null }; // its pictures came with the capture
  if (site.logo && /^https?:/.test(site.logo)) await add({ kind: 'logo', title: `${site.name || lead} logo`, src: site.logo, page: site.website, pick: false });
  if (site.shareImage) await add({ kind: 'site', title: 'Picture the site shares (social preview)', src: site.shareImage, page: site.website });
  for (const p of (site.products || []).slice(0, 10)) if (p.image) await add({ kind: 'product', title: [p.name || p.title, p.price].filter(Boolean).join(' · '), src: p.image, page: p.url || p.link || site.website });
  for (const a of site.about?.pictures || []) {
    const local = a.file && existsSync(join(STUDIO_DIR, a.file)) ? join(STUDIO_DIR, a.file) : null;
    if (local && !idx.items.some((x) => x.src === a.url)) await add({ kind: 'about', title: 'About page', src: a.url, page: site.about?.url, file: local });
    else if (a.url) await add({ kind: 'about', title: 'About page', src: a.url, page: site.about?.url });
  }
  // the reference designs: the layouts the emails start from (inspiration, never shown in the emails)
  const from = card.layoutsFrom || card.lead?.layoutsFrom;
  if (from && okSlug(from)) {
    const tpls = readJson(join(BRANDS_DIR, from, 'templates.json'), null)?.templates || [];
    const name = readJson(join(BRANDS_DIR, from, 'brand.json'), {})?.name || from;
    for (const t of tpls.filter((t) => existsSync(join(BRANDS_DIR, from, 'thumbs', tf(t.id)))).slice(0, 6)) {
      const src = `design:${from}/${t.id}`;
      if (idx.items.some((x) => x.src === src)) continue;
      await add({ kind: 'reference', title: `${name} · ${t.name || t.title || t.id}`, src, page: figmaUrl(t.fileKey, t.id), file: join(BRANDS_DIR, from, 'thumbs', tf(t.id)), pick: false });
    }
  }
  saveIndex(ws, lead, idx);
  return { ...getBoard(ws, lead), added: got.length, failed };
}

export async function addToBoard(ws, lead, body = {}) {
  if (!cardOf(ws, lead)) throw new Error(`No brand card for "${lead}" in ${ws}.`);
  const kind = KINDS[body.kind] ? body.kind : body.data ? 'upload' : 'found';
  const idx = indexOf(ws, lead);
  const list = Array.isArray(body.items) ? body.items : [body];
  const added = [], failed = [];
  for (const x of list.slice(0, 20)) {
    try {
      if (!x.url && !x.src && !x.data && !x.page) throw new Error('Give a picture, a link to one, or a page.');
      const it = await put(ws, lead, idx, { kind: KINDS[x.kind] ? x.kind : kind, title: x.title, src: x.url || x.src || null, page: x.page || null, data: x.data || null, name: x.name || null, by: x.by || body.by || 'you', note: x.note || null, pick: x.kind === 'logo' ? false : null });
      if (it) added.push(it.id);
    } catch (e) { failed.push({ src: x.url || x.name, error: e.message }); }
  }
  saveIndex(ws, lead, idx);
  return { ...getBoard(ws, lead), added, failed };
}
export function changeBoard(ws, lead, id, { pick, remove = false, title, weight, take, shot } = {}) {
  const idx = indexOf(ws, lead);
  const it = idx.items.find((x) => x.id === id);
  if (!it) throw new Error('Not on the board.');
  if (remove) {
    idx.items = idx.items.filter((x) => x !== it);
    if (it.file) rmSync(join(boardDir(ws, lead), it.file), { force: true });
  } else {
    if (pick != null) it.pick = !!pick && USABLE.has(it.kind);
    if (title != null) it.title = String(title).slice(0, 120);
    // a reference's share of the blend (0 to 100; the board shows them adding up to 100) and what to take from it
    if (weight != null && REFERENCE_KINDS.has(it.kind)) it.weight = Math.max(0, Math.min(100, Math.round(Number(weight) || 0)));
    if (Array.isArray(take) && REFERENCE_KINDS.has(it.kind)) it.take = take.map(String).slice(0, 4);
    // a picture already on the board named as one of the standard product shots ('' takes the name away)
    if (shot != null && USABLE.has(it.kind)) { if (shotOf(shot)) { it.shot = shot; it.stage = it.stage || 'base'; } else { delete it.shot; delete it.stage; } }
  }
  saveIndex(ws, lead, idx);
  return getBoard(ws, lead);
}
// the board's chosen pictures, for a build: [{ path, name, kind, page, title, src }]
export function boardPicks(ws, lead) {
  try {
    return indexOf(ws, lead).items.filter((x) => x.pick && USABLE.has(x.kind) && x.file && existsSync(join(boardDir(ws, lead), x.file)))
      .map((x) => ({ path: join(boardDir(ws, lead), x.file), name: x.file, kind: x.kind, page: x.page, title: x.title, src: x.src }));
  } catch { return []; }
}
export function boardList(ws) {
  const d = join(BRANDS_DIR, ws, 'prospects');
  return existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.board')).map((f) => f.replace(/\.board$/, '')) : [];
}

// ---- Pomelli (Google Labs): no API, so it runs in the browser. The app writes the brief and opens Pomelli; every picture
// you download from it while the watch is on lands on the board as a Pomelli image, with the brief it was made from ----
export const POMELLI_URL = 'https://labs.google.com/pomelli';
const watches = new Map(); // `${ws}/${lead}` -> { until, timer, got, want, since }
export function pomelliBrief(ws, lead, { count = 6, idea = '' } = {}) {
  const c = cardOf(ws, lead);
  if (!c) throw new Error(`No brand card for "${lead}" in ${ws}.`);
  const n = Math.max(4, Math.min(8, Number(count) || 6));
  const prods = (c.products || []).slice(0, 4).map((p) => p.name || p.title).filter(Boolean);
  return [
    `Website: ${c.website || ''}`,
    `Make ${n} images for ${c.name}'s email campaign${idea ? `: ${idea}` : ''}.`,
    prods.length ? `Show these products as they really are: ${prods.join(', ')}. Use the product photos from the website; don't invent new products or packaging.` : null,
    c.colours?.length ? `Brand colours: ${c.colours.slice(0, 5).map((x) => x.value || x.hex || x).join(', ')}.` : null,
    c.says?.length ? `How the brand talks: "${c.says.slice(0, 2).join('" / "')}"` : null,
    `No text, prices or logos inside the images (the email adds them). Mix: ${Math.ceil(n / 2)} lifestyle scenes, ${Math.floor(n / 2)} close product shots. Vertical 4:5 and wide 3:2.`,
    c.language?.name && !/english/i.test(c.language.name) ? `The audience speaks ${c.language.name}: scenes should feel local to them.` : null,
  ].filter(Boolean).join('\n');
}
export function watchDownloads(ws, lead, { count = 6, minutes = 30, dir = join(process.env.HOME || '', 'Downloads'), onAdd = () => {}, tag = null } = {}) {
  const key = `${ws}/${lead}`;
  stopWatch(ws, lead);
  const w = { since: Date.now() - 2000, until: Date.now() + minutes * 60000, want: Math.max(1, Math.min(12, Number(count) || 6)), got: [], seen: new Set(), dir, tag };
  const tick = async () => {
    if (Date.now() > w.until || w.got.length >= w.want) return stopWatch(ws, lead);
    let names = [];
    try { names = readdirSync(dir); } catch { return; }
    for (const f of names) {
      if (w.seen.has(f) || !/\.(jpe?g|png|webp)$/i.test(f)) continue;
      const full = join(dir, f);
      let st; try { st = statSync(full); } catch { continue; }
      if (st.mtimeMs < w.since || st.size < 5000) { w.seen.add(f); continue; }
      if (Date.now() - st.mtimeMs < 1500) continue; // still being written
      w.seen.add(f);
      const idx = indexOf(ws, lead);
      const tag = Array.isArray(w.tag) ? w.tag[w.got.length] || null : w.tag; // a run sheet names its shots in order
      try {
        const it = await put(ws, lead, idx, { kind: 'pomelli', title: f.replace(/\.\w+$/, ''), file: full, by: 'Pomelli', note: tag?.note || 'Made in Pomelli from the brief the app wrote', src: `pomelli:${f}:${st.size}`, extra: tag ? { shot: tag.shot || null, stage: tag.stage || 'base', of: tag.of || null, ref: tag.ref || null, prompt: tag.prompt || null } : null });
        saveIndex(ws, lead, idx);
        if (it) { w.got.push(it.id); onAdd(it); }
      } catch {}
    }
  };
  w.timer = setInterval(tick, 2500);
  watches.set(key, w);
  return watchState(ws, lead);
}
export function stopWatch(ws, lead) {
  const w = watches.get(`${ws}/${lead}`);
  if (w) { clearInterval(w.timer); watches.delete(`${ws}/${lead}`); }
  return { watching: false };
}
export function watchState(ws, lead) {
  const w = watches.get(`${ws}/${lead}`);
  return w ? { watching: true, want: w.want, got: w.got.length, until: new Date(w.until).toISOString(), dir: w.dir, shot: (Array.isArray(w.tag) ? w.tag[w.got.length] : w.tag)?.shot || null, stage: (Array.isArray(w.tag) ? w.tag[w.got.length] : w.tag)?.stage || null, sheet: Array.isArray(w.tag) } : { watching: false };
}

// ---- product shots: the standard list, one prompt per shot for Pomelli, and the edit that places the product like a reference
export function shotPrompt(ws, lead, shot, { product = '' } = {}) {
  const c = cardOf(ws, lead);
  if (!c) throw new Error(`No brand card for "${lead}" in ${ws}.`);
  return genPrompt(c, shot, product);
}
export function shotEdit(ws, lead, { base, ref = null, place, space = null, background = '', light = '', notes = '', product = '', ratio = null } = {}) {
  const idx = indexOf(ws, lead);
  const b = idx.items.find((x) => x.id === base && x.file);
  if (!b) throw new Error('Pick the picture to edit: one already on the board.');
  const r = ref ? idx.items.find((x) => x.id === ref) : null;
  const c = cardOf(ws, lead);
  const prompt = editPrompt({ shot: b.shot || null, product: product || c?.products?.[0]?.name || '', ratio, place, space, background, light, notes, ref: r ? r.title || KINDS[r.kind] : '' });
  return { prompt, base: b.id, baseFile: join(boardDir(ws, lead), b.file), ref: r?.id || null, shot: b.shot || null };
}
export function shotSheet(ws, lead, opts = {}) {
  const c = cardOf(ws, lead);
  if (!c) throw new Error(`No brand card for "${lead}" in ${ws}.`);
  return runSheet(c, indexOf(ws, lead).items, { ...opts, url: POMELLI_URL });
}

// the blend, in words, for the build of a lead's email: which references count and how much (empty when no shares are set)
export function boardBlendNotes(ws, lead) {
  try {
    if (!okSlug(ws) || !okSlug(lead)) return '';
    const idx = indexOf(ws, lead);
    const blend = boardBlend(idx.items);
    if (blend.length < 2) return '';
    const files = blend.map((p) => { const it = idx.items.find((x) => x.id === p.id); return `- “${p.title}”: ${it?.file ? `brands/${ws}/prospects/${lead}.board/${it.file}` : it?.page || 'link only'}${it?.page && it?.file ? ` (${it.page})` : ''}`; });
    return `\nThe person set how much each reference on the lead's board counts. Read these pictures for their structure only (never their images, logo or words):\n${files.join('\n')}\n${blendNotes(blend)}`;
  } catch { return ''; }
}
