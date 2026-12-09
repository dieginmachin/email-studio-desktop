#!/usr/bin/env node
// The studio-wide layout library and the matcher (code, no AI, runs before every build).
//
// Every email starts from a design the studio already made or a client already approved. The pool is every brand in the
// studio: its approved emails (library.json), its sorted templates (templates.json) and the emails the studio built
// (emails/<id>/build.json). A brief is matched on what it is (welcome flow, sale, letter, launch…), how many products it
// shows, its language and how recently each layout was used, so a batch of 20 emails doesn't come out as 20 copies of
// the same layout. A layout from another brand is used for its structure only: the email is dressed in its own brand.
//
//   node tools/layouts.mjs index                    how many layouts, per brand
//   node tools/layouts.mjs match <brand> <emailId>  the top 3 for one brief (writes emails/<id>/match.json)
//   node tools/layouts.mjs figma <brand>            list the brand's emails from its Figma pages into library.json
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { args, BRANDS, brand as brandOf, main, print, readJson, writeJson } from './lib.mjs';

const RX = {
  welcome: /\b(welcome|bienvenue|bienvenido|willkommen|welkom|benvenut)/i,
  flow: /\b(welcome|bienvenue|abandon|panier|browse|post[- ]?purchase|win[- ]?back|replenish|birthday|anniversaire|sunset|flow)\b/i,
  sale: /\b(black\s*friday|cyber|bfcm|sale|soldes|% ?off|-\s?\d+\s?%|\d+\s?%|early access|last chance|ends tonight|clearance|promo|code|offre|descuento|rebajas)\b/i,
  letter: /\b(letter|lettre|note from|founder|fondat|our story|notre histoire|dear|cher|chère)\b/i,
  launch: /\b(new|nouveau|nouvelle|launch|lancement|drop|arrivals|introducing|découvr|meet the)\b/i,
  grid: /\b(grid|grille|gift guide|selection|sélection|best[- ]?sellers?)\b/i,
  fr: /\b(vous|votre|nos|découvr|commande|bienvenue|livraison)\b/i,
  es: /\b(tu|nuestro|envío|gratis|colección|bienvenid)\b|ñ/i,
  de: /\b(ihre|unsere|versand|willkommen)\b/i,
  nl: /\b(jouw|onze|verzending|welkom)\b/i,
};

const lang = (s) => (RX.fr.test(s) ? 'FR' : RX.es.test(s) ? 'ES' : RX.de.test(s) ? 'DE' : RX.nl.test(s) ? 'NL' : 'EN');

// what a layout is, from its name and whatever the library digest recorded
function traitsOf(e) {
  const text = `${e.name || ''} ${e.group || ''} ${e.fits || ''} ${Array.isArray(e.fits) ? e.fits.join(' ') : ''}`;
  const welcome = RX.welcome.test(text) || /flow · welcome/i.test(e.group || '');
  const flow = welcome || e.kind === 'flow' || RX.flow.test(text);
  const category = welcome ? 'Welcome' : e.category || (RX.sale.test(text) ? 'Sale' : RX.letter.test(text) ? 'Letter' : RX.launch.test(text) ? 'Launch' : 'Product');
  const cap = Number(String(e.capacity ?? '').match(/\d+/g)?.pop()) || null;
  return { flow, welcome, category, capacity: cap, rows: e.rowCount || e.rows?.length || null };
}
// a layout family: one brand's designs of one kind (its welcome emails, its sale campaigns…) usually share one skeleton,
// so twenty prospect welcomes built one from the other are one layout, not twenty. Variety is counted per family.
export const familyOf = (e) => `${e.brand}:${e.welcome ? 'welcome' : `${e.flow ? 'flow' : 'campaign'}-${String(e.category || '').toLowerCase()}`}`;

// every layout in the studio, newest first
export function layoutIndex() {
  const out = [];
  const seen = new Set();
  const slugs = existsSync(BRANDS) ? readdirSync(BRANDS, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('_') && existsSync(join(BRANDS, d.name, 'brand.json'))).map((d) => d.name) : [];
  for (const slug of slugs) {
    const b = readJson(join(BRANDS, slug, 'brand.json'), {}) || {};
    const add = (e, source) => {
      const id = String(e.nodeId || e.id || '');
      const fileKey = e.fileKey || b.figma?.fileKey || '';
      if (!id || !fileKey || seen.has(`${fileKey}:${id}`)) return;
      seen.add(`${fileKey}:${id}`);
      out.push({
        brand: slug, brandName: b.name || slug, agency: b.agency?.name || null, id, fileKey, name: e.name || id, date: e.date || null,
        status: e.status || (source === 'library' ? 'approved' : 'submitted'), source,
        hero: e.hero || null, modules: e.modules || null, fits: e.fits || null, thumb: e.thumb || null, height: e.height || null,
        group: e.group || null, ...traitsOf(e),
      });
      out[out.length - 1].family = familyOf({ brand: slug, ...out[out.length - 1] });
    };
    const tpl = readJson(join(BRANDS, slug, 'templates.json'), null);
    const lib = readJson(join(BRANDS, slug, 'library.json'), null);
    const libEmails = Array.isArray(lib) ? lib : lib?.emails || [];
    const digest = Object.fromEntries(libEmails.map((e) => [String(e.id), e]));
    for (const t of tpl?.templates || []) add({ ...(digest[String(t.nodeId || t.id)] || {}), ...t }, t.source || 'library');
    for (const e of libEmails) add(e, 'library');
    // what the studio built here (approved or not yet): the newest designs, kept so a batch can learn from its own runs
    const dir = join(BRANDS, slug, 'emails');
    for (const id of existsSync(dir) ? readdirSync(dir) : []) {
      const st = readJson(join(dir, id, 'status.json'), null);
      const build = readJson(join(dir, id, 'build.json'), null);
      if (!st?.nodeId || ['building', 'queued', 'blocked'].includes(st.state)) continue;
      add({ nodeId: st.nodeId, fileKey: build?.fileKey, name: st.title || id, date: st.send || null, thumb: st.thumb || null, status: st.state === 'approved' || st.clientApproved ? 'approved' : 'studio' }, 'studio');
    }
  }
  return out.sort((x, y) => String(y.date || '').localeCompare(String(x.date || '')));
}

// a brand's approved emails, listed from its Figma pages by code (Figma token): fills library.json for a brand that has
// never been learned, so the matcher always has its emails. Keeps what a full "Learn" wrote (rows, hero, modules…).
const NOT_EMAIL = /^(box details|_|🤖|decision|dossier|notes?\b|assets?\b|cover)|\bnot for build\b|presenter/i;
export async function indexFigma(slug) {
  const b = brandOf(slug);
  const fig = await import('./figma.mjs');
  const places = [];
  if (b.figma?.fileKey) places.push({ fileKey: b.figma.fileKey, pages: b.figma.brandPageId ? [{ id: b.figma.brandPageId }] : null });
  for (const x of b.figma?.sources || []) places.push({ fileKey: x.fileKey, pages: x.pages || null });
  const width = Number(b.frame?.width) || 600;
  const found = [];
  for (const pl of places) {
    let pages = pl.pages;
    if (!pages?.length) pages = ((await fig.pages(pl.fileKey)).pages || []).filter((p) => !/^(cover|🤖|presentation|archive|old|test)/i.test(p.name));
    for (const p of pages) {
      const fr = await fig.frames(pl.fileKey, p.id).catch(() => []);
      for (const f of fr) {
        if (NOT_EMAIL.test(f.name.replace(/^[^A-Za-z_]+/, '')) || Math.abs(f.width - width) > 60 || f.height < 900) continue;
        const name = f.name.replace(/^✉️\s*Email\s*[—-]\s*/, '');
        found.push({ id: f.id, fileKey: pl.fileKey, pageId: p.id, name, height: f.height, rowCount: f.rows, section: f.section, status: /approved|✅/i.test(`${p.name || ''} ${f.section || ''}`) ? 'approved' : 'designed' });
      }
    }
  }
  const file = join(BRANDS, slug, 'library.json');
  const cur = readJson(file, null);
  const old = Array.isArray(cur) ? cur : cur?.emails || [];
  const byId = Object.fromEntries(old.map((e) => [`${e.fileKey || b.figma?.fileKey}:${e.id}`, e]));
  const emails = found.map((e) => ({ ...e, ...(byId[`${e.fileKey}:${e.id}`] || {}) }));
  for (const e of old) if (!emails.some((x) => x.id === e.id)) emails.push(e);
  writeJson(file, { ...(Array.isArray(cur) ? {} : cur || {}), brand: slug, indexedAt: new Date().toISOString(), source: cur?.source || 'figma index (code)', emails });
  return { brand: slug, emails: emails.length, added: found.filter((e) => !byId[`${e.fileKey}:${e.id}`]).length };
}

// what the brief asks for
export function briefSignals(task = {}) {
  const parsed = task.parsed || {};
  const text = `${task.name || ''}\n${String(task.notes || '').slice(0, 6000)}`;
  const title = String(task.name || '');
  const welcome = RX.welcome.test(title) || (RX.welcome.test(text) && /flow|pop-?up|subscri|abonn/i.test(text));
  const flow = welcome || RX.flow.test(title);
  const category = welcome ? 'Welcome' : RX.sale.test(title) ? 'Sale' : RX.letter.test(title) ? 'Letter' : RX.launch.test(title) ? 'Launch' : RX.sale.test(text) ? 'Sale' : 'Product';
  const products = (parsed.productLinks || []).length || (parsed.productNames || []).length || 0;
  return { title, flow, welcome, category, products, language: lang(text), template: parsed.template || null, offer: RX.sale.test(text) };
}

// how often each layout was the starting point lately (studio-wide), so a batch spreads across layouts
// `skip` ("<brand>/<emailId>") leaves out the email being matched: its own earlier match is not a use by another email.
function recentUse(days = 21, skip = null) {
  const since = Date.now() - days * 864e5;
  const n = {};
  if (!existsSync(BRANDS)) return n;
  for (const slug of readdirSync(BRANDS)) {
    const dir = join(BRANDS, slug, 'emails');
    if (!existsSync(dir)) continue;
    for (const id of readdirSync(dir)) {
      if (skip === `${slug}/${id}`) continue;
      const m = readJson(join(dir, id, 'match.json'), null);
      if (!m?.chosen?.id || Date.parse(m.at || 0) < since) continue;
      // an email a person designed outside the studio never started from the layout the matcher would have given it
      const st = readJson(join(dir, id, 'status.json'), null);
      if (st?.state === 'designed' && !st.version) continue;
      const k = `${m.chosen.fileKey}:${m.chosen.id}`;
      n[k] = (n[k] || 0) + 1;
    }
  }
  return n;
}

// score every layout for a brief; best first, each with one line per reason
// exported for the Review Desk's layout swapper: every layout, scored for one brief
export { recentUse };
export function score(sig, entries, { slug, agency, used = {}, exclude = new Set() } = {}) {
  const now = Date.now();
  // how often each family was the starting point lately: a family used 5 times in 3 weeks gives way to another one
  const famOfKey = new Map(entries.map((e) => [`${e.fileKey}:${e.id}`, e.family || familyOf(e)]));
  const famUsed = {};
  for (const [k, n] of Object.entries(used)) { const f = famOfKey.get(k); if (f) famUsed[f] = (famUsed[f] || 0) + n; }
  return entries.filter((e) => !exclude.has(`${e.fileKey}:${e.id}`)).map((e) => {
    let s = 0;
    const why = [];
    if (sig.template && e.name.toLowerCase().includes(String(sig.template).toLowerCase())) { s += 100; why.push('named in the brief'); }
    if (sig.welcome && e.welcome) { s += 45; why.push('a welcome email too'); }
    else if (sig.flow && e.flow) { s += 25; why.push('a flow email too'); }
    else if (sig.flow !== e.flow) s -= 10;
    if (sig.category === e.category && !(sig.welcome && e.welcome)) { s += 25; why.push(`same kind (${e.category.toLowerCase()})`); }
    if (sig.offer && (e.category === 'Sale' || e.welcome)) { s += 6; }
    if (sig.products && e.capacity) {
      if (Math.abs(e.capacity - sig.products) <= 1) { s += 20; why.push(`fits ${sig.products} products`); }
      else s -= 6;
    }
    if (e.status === 'approved') { s += 10; why.push('client-approved'); }
    if (e.brand === slug) { s += 8; why.push('this brand’s own'); }
    else if (agency && e.agency === agency) { s += 4; why.push('same client'); }
    if (lang(e.name) === sig.language) s += 3;
    const k = `${e.fileKey}:${e.id}`;
    if (used[k]) { s -= 14 * used[k]; why.push(`used ${used[k]}× in the last 3 weeks`); }
    const fam = e.family || familyOf(e), fu = (famUsed[fam] || 0) - (used[k] || 0);
    if (fu > 0) { s -= Math.min(48, 9 * fu); why.push(`its layout family started ${fu} other email${fu > 1 ? 's' : ''} lately`); }
    const age = e.date ? (now - Date.parse(e.date)) / 864e5 : null;
    if (age != null && age > 90 && !used[k]) { s += 5; why.push('fresh: not used for 90+ days'); }
    if (age != null && age < 400) s += 2;
    return { ...e, score: s, why };
  }).sort((x, y) => y.score - x.score || String(y.date || '').localeCompare(String(x.date || '')));
}

// the top 3 for one brief, written to emails/<id>/match.json. A person's pick (pick.json) always wins.
// The matcher's earlier choice stands while the brief reads the same (same signals) and that layout is still in the
// studio: looking at a task, or building it, never swaps the layout a person was just shown. `fresh` picks again.
export function match(slug, emailId, { limit = 3, task = null, fresh = false } = {}) {
  const dir = join(BRANDS, slug, 'emails', emailId);
  const b = brandOf(slug);
  const t = task || readJson(join(dir, 'task.json'), {}) || {};
  const sig = briefSignals(t);
  let entries = layoutIndex();
  // a lead set up in the chat can say whose designs to start from (its brand card → layoutsFrom): only those, when they exist
  const only = [].concat((readJson(join(dir, 'prospect.json'), null) || {}).layoutsFrom || []).filter(Boolean);
  if (only.length && entries.some((e) => only.includes(e.brand))) entries = entries.filter((e) => only.includes(e.brand));
  // never start from this email's own earlier versions
  const own = new Set(((readJson(join(dir, 'status.json'), {}) || {}).versions || []).map((v) => `${v.fileKey || b.figma?.fileKey}:${v.nodeId}`));
  // an email for a prospect never starts from that same prospect's earlier emails: it learns from the others
  const prospect = (readJson(join(dir, 'prospect.json'), null) || {}).name || (String(t.name || '').match(/["“«]([^"”»]{2,40})["”»]/) || [])[1] || null;
  const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  for (const e of entries) if (prospect && norm(e.name).includes(norm(prospect))) own.add(`${e.fileKey}:${e.id}`);
  // the best first, then spread: no more than 2 of the shortlist from one layout family
  const ranked = score(sig, entries, { slug, agency: b.agency?.name || null, used: recentUse(21, `${slug}/${emailId}`), exclude: own });
  let top = [];
  const perFam = {};
  for (const c of ranked) { if (top.length >= limit) break; if ((perFam[c.family] || 0) >= 2) continue; perFam[c.family] = (perFam[c.family] || 0) + 1; top.push(c); }
  const pick = readJson(join(dir, 'pick.json'), null);
  const prev = fresh ? null : readJson(join(dir, 'match.json'), null);
  const kept = prev?.chosen?.id && prev.chosen.by !== 'person' && JSON.stringify(prev.signals || null) === JSON.stringify(sig)
    ? ranked.find((c) => c.id === prev.chosen.id && c.fileKey === prev.chosen.fileKey) || null : null;
  if (kept) top = [kept, ...top.filter((c) => c !== kept)].slice(0, limit);
  const chosen = pick?.id ? { ...pick, by: 'person' } : top[0] ? { ...top[0], by: 'matcher' } : null;
  const out = {
    at: kept && prev.at ? prev.at : new Date().toISOString(), signals: sig, pool: entries.length, brands: [...new Set(entries.map((e) => e.brand))].length,
    candidates: top.map((c) => ({ id: c.id, fileKey: c.fileKey, name: c.name, brand: c.brand, brandName: c.brandName, thumb: c.thumb, score: c.score, why: c.why, status: c.status, family: c.family })),
    chosen: chosen ? { id: chosen.id, fileKey: chosen.fileKey, name: chosen.name, brand: chosen.brand || slug, brandName: chosen.brandName || b.name, by: chosen.by, why: chosen.why || [] } : null,
  };
  writeJson(join(dir, 'match.json'), out);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(async () => {
    const a = args();
    const [cmd, slug, id] = a._;
    if (cmd === 'index') {
      const all = layoutIndex();
      const per = {};
      for (const e of all) per[e.brandName] = (per[e.brandName] || 0) + 1;
      return print({ layouts: all.length, perBrand: per });
    }
    if (cmd === 'match') return print(match(slug, id));
    if (cmd === 'figma') return print(await indexFigma(slug));
    throw new Error('Usage: layouts.mjs index | match <brand> <emailId>');
  });
}
