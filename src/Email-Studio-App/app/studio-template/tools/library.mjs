#!/usr/bin/env node
// The brand's template library, kept by code (no AI): every approved email (library.json) and every email the studio
// delivered, each sorted the Auto-Sorter way (campaign or flow, category, signature section, language, year, length),
// and approved emails split into parts (hero, product grid, text + CTA, footer…) that can be browsed and reused.
//
//   brands/<brand>/templates.json   { templates: [...], parts: [...] }
//   data/library-events.json        the live feed ("sorted…", "6 parts saved")
//
// Triggers: Approve in the app (delivery) → the email joins as "submitted". The client's final OK (the task moves to a
// "designed / approved / sent" status on the board) → promoted to "approved" and split into parts.
//
//   node tools/library.mjs <brand> [--split N]     sort everything, split the N most recent approved emails into parts
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { args, brand, brandDir, main, print, readJson, STUDIO, token, writeJson } from './lib.mjs';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const RX = {
  flow: /\b(welcome|abandon(?:ed)?(?:\s+cart|\s+checkout)?|browse abandon|post[- ]purchase|win[- ]?back|replenish|birthday|sunset|flow)\b/i,
  bfcm: /\b(black\s*friday|cyber\s*(?:monday|week)|bfcm)\b/i,
  holiday: /\b(holiday|christmas|xmas|gift(?:ing| guide)?|stocking|hanukkah|navidad|regalo)\b/i,
  newyear: /\bnew year|año nuevo\b/i,
  thanks: /\bthanksgiving\b/i,
  valentine: /\bvalentine/i,
  mothers: /\bmother'?s day\b/i,
  fathers: /\bfather'?s day\b/i,
  season: /\b(spring|summer|fall|autumn|winter)\b/i,
  sale: /\b(sale|% ?off|\d+\s?%|early access|last chance|final hours|ends tonight|clearance|deal|offer|promo|rebajas|descuento)\b/i,
  letter: /\b(letter|note from|a message|founder|thank you|our story|dear)\b/i,
  launch: /\b(new|launch|drop|arrivals|introducing|meet the|preview)\b/i,
  spanish: /\b(de|para|nuevo|nueva|regalo|rebajas|envío|gratis|colección|ofertas)\b|[ñáéíóú]/i,
};

// the Auto-Sorter dimensions for one email, from what is known about it (no AI)
export function sortOf(e) {
  const name = String(e.name || '');
  const title = name.replace(/^\S*\d{6}\s*(\([A-Z0-9]{1,6}\))?\s*/, '').replace(/[·|].*$/, '').trim();
  const year = (e.date || '').slice(0, 4) || null;
  const month = e.date ? MONTHS[Number(e.date.slice(5, 7)) - 1] : null;
  const flow = name.match(RX.flow);
  const group = flow ? `Flow · ${flow[1].replace(/\b\w/g, (c) => c.toUpperCase())}`
    : RX.bfcm.test(name) ? `Black Friday / Cyber ${year || ''}`.trim()
      : RX.thanks.test(name) ? `Thanksgiving ${year || ''}`.trim()
        : RX.newyear.test(name) ? `New Year ${year || ''}`.trim()
        : RX.holiday.test(name) ? `Holiday ${year || ''}`.trim()
          : RX.valentine.test(name) ? `Valentine's ${year || ''}`.trim()
            : RX.mothers.test(name) ? `Mother's Day ${year || ''}`.trim()
              : RX.fathers.test(name) ? `Father's Day ${year || ''}`.trim()
                : month ? `${month} ${year}` : 'Undated';
  const category = e.store || /\bstore\b/i.test(name) ? 'Store' : RX.sale.test(name) || RX.bfcm.test(name) ? 'Sale' : RX.letter.test(name) ? 'Letter' : RX.launch.test(name) ? 'Launch' : 'Product';
  const h = Number(e.height) || 0;
  return {
    title,
    group,
    kind: flow ? 'flow' : 'campaign',
    category,
    signature: e.hero ? String(e.hero).split(/[;,.]/)[0].slice(0, 40) : e.rows ? String(Array.isArray(e.rows) ? e.rows[0] : e.rows).split(/[·,]/)[0].trim().slice(0, 40) : null,
    language: RX.spanish.test(title) ? 'ES' : 'EN',
    year,
    length: !h ? null : h < 2200 ? 'Short' : h < 4200 ? 'Medium' : 'Long',
  };
}

// a row of an email, as a reusable part: which shelf it goes on
export function shelfOf(name, i, n, texts = '') {
  // the email plugin's own suffix ("(Row For Content Columns)") and emoji say nothing about the row
  const nm = String(name).replace(/\([^)]*\)/g, '').replace(/[^\p{L}\p{N}\s,&+-]/gu, ' ').toLowerCase();
  const s = `${nm} ${String(texts).toLowerCase()}`;
  if (/footer|legal|unsubscribe|privacy|©|social|image gallery wrapper/.test(s) || (i === n - 1 && /gallery|wrapper/.test(s))) return 'Footers';
  if (/logo|nav|header bar|announcement|preheader/.test(nm) && i < 2) return 'Headers';
  if (/hero/.test(nm) || (i <= 1 && /image|photo|banner/.test(nm))) return 'Heroes';
  if (/grid|product|captioned|two images|three images|tiles?|gallery|cards?|columns? of/.test(nm)) return 'Product grids';
  if (/title|paragraph|button|text|cta|copy|headline|heading/.test(nm)) return 'Text + CTA';
  if (/image|photo|banner/.test(s)) return 'Images';
  return 'Other rows';
}

const libFile = (slug) => join(brandDir(slug), 'templates.json');
export function loadLibrary(slug) {
  return readJson(libFile(slug), { templates: [], parts: [] }) || { templates: [], parts: [] };
}
const EVENTS = () => join(STUDIO, 'data', 'library-events.json');
export function libraryEvent(slug, text, extra = {}) {
  const all = readJson(EVENTS(), []) || [];
  all.push({ at: new Date().toISOString(), brand: slug, text, ...extra });
  writeJson(EVENTS(), all.slice(-200));
}
export const libraryEvents = () => (readJson(EVENTS(), []) || []).slice().reverse();

// every approved email of library.json + every email the studio delivered, sorted; keeps statuses and parts already made
export function refreshLibrary(slug) {
  const b = brand(slug);
  const lib = readJson(join(brandDir(slug), 'library.json'), null);
  const approved = Array.isArray(lib) ? lib : lib?.emails || [];
  const cur = loadLibrary(slug);
  const byId = Object.fromEntries((cur.templates || []).map((t) => [t.id, t]));
  const out = [];
  for (const e of approved) {
    const id = String(e.id);
    out.push({ ...(byId[id] || {}), id, nodeId: id, fileKey: e.fileKey || b.figma?.fileKey || '', name: e.name, date: e.date || null, height: e.height || null, rows: e.rowCount || null, status: 'approved', source: 'library', ...sortOf(e) });
  }
  // emails the studio built and the person approved (delivered): "submitted" until the client's final OK
  const dir = join(brandDir(slug), 'emails');
  for (const id of existsSync(dir) ? readdirSync(dir) : []) {
    const st = readJson(join(dir, id, 'status.json'), null);
    if (!st?.nodeId || !['approved', 'delivered'].includes(st.state)) continue;
    const prev = byId[st.nodeId] || byId[`email:${id}`] || {};
    const build = readJson(join(dir, id, 'build.json'), {}) || {};
    const name = `${(st.send || '').replace(/^20(\d\d)-(\d\d)-(\d\d)$/, '$1$2$3')} ${b.code || ''} ${String(st.title || id).replace(/^\([A-Z0-9]{1,6}\)\s*\d{6}\s*\|\s*/, '').replace(new RegExp(`^${b.name}\\s*-\\s*`, 'i'), '')} · v${st.version}`.trim();
    out.push({ ...prev, id: st.nodeId, nodeId: st.nodeId, email: id, fileKey: build.fileKey || b.figma?.fileKey || '', name, date: st.send || null, thumb: st.thumb || prev.thumb || null, status: prev.status === 'approved' || st.clientApproved ? 'approved' : 'submitted', source: 'studio', builtFrom: build.precedent?.name || st.picked?.name || st.precedent || null, builtFromId: build.precedent?.nodeId || st.picked?.id || null, submittedAt: st.approvedAt || prev.submittedAt || null, adopted: !!st.adopted, ...sortOf({ name, date: st.send }) });
  }
  const seen = new Set();
  const templates = out.filter((t) => (seen.has(t.id) ? false : seen.add(t.id))).sort((x, y) => String(y.date || '').localeCompare(String(x.date || '')));
  const data = { brand: slug, at: new Date().toISOString(), templates, parts: cur.parts || [] };
  writeJson(libFile(slug), data);
  return data;
}

// split one approved email into parts: its rows, each on a shelf, with a preview (Figma token)
export async function splitIntoParts(slug, t) {
  if (!token('figma') || !t.fileKey || !t.nodeId) return [];
  const fig = await import('./figma.mjs');
  const root = await fig.node(t.fileKey, t.nodeId);
  let parent = root;
  while (parent.children?.length === 1 && parent.children[0].children) parent = parent.children[0];
  const rows = (parent.children || []).filter((r) => r.visible !== false);
  const texts = (n) => { const out = []; const walk = (x) => { if (x.type === 'TEXT') out.push(x.characters || ''); for (const c of x.children || []) walk(c); }; walk(n); return out.join(' ').slice(0, 300); };
  const parts = rows.map((r, i) => ({ id: r.id, name: r.name, shelf: shelfOf(r.name, i, rows.length, texts(r)), template: t.id, templateName: t.name, fileKey: t.fileKey, index: i + 1, height: Math.round(r.absoluteBoundingBox?.height || 0), text: texts(r).slice(0, 140) }));
  // previews of the parts (one Figma call for the whole email)
  try {
    const saved = await fig.thumbs(slug, t.fileKey, parts.map((p) => p.id), { scale: 1 });
    for (const p of parts) if (saved[p.id]) p.thumb = `${p.id.replace(/[^0-9A-Za-z-]/g, '-')}.png`;
  } catch {}
  return parts;
}

// the client's final OK: promote the email to approved and save its parts
export async function promote(slug, templateId) {
  const data = loadLibrary(slug);
  const t = data.templates.find((x) => x.id === templateId);
  if (!t) return null;
  t.status = 'approved';
  t.approvedAt = new Date().toISOString();
  libraryEvent(slug, `${t.name} · client approved · sorting…`, { template: t.id });
  libraryEvent(slug, `→ ${t.group} · ${t.category} · ${t.length || '—'} · ${t.language} ${t.year || ''}`, { template: t.id });
  const parts = await splitIntoParts(slug, t).catch(() => []);
  data.parts = [...(data.parts || []).filter((p) => p.template !== t.id), ...parts];
  t.parts = parts.length;
  writeJson(libFile(slug), data);
  libraryEvent(slug, parts.length ? `${parts.length} parts saved` : 'Parts not split (no Figma token)', { template: t.id });
  return t;
}

// split the N most recent approved templates that have no parts yet (first fill of a brand's shelves)
export async function splitRecent(slug, n = 12) {
  const data = loadLibrary(slug);
  const todo = data.templates.filter((t) => t.status === 'approved' && !t.parts).slice(0, n);
  let saved = 0;
  for (const t of todo) {
    const parts = await splitIntoParts(slug, t).catch((e) => {
      if (/not found/i.test(e.message)) t.missing = 'not found in Figma (moved or deleted)';
      return [];
    });
    data.parts = [...(data.parts || []).filter((p) => p.template !== t.id), ...parts];
    t.parts = parts.length;
    saved += parts.length;
  }
  writeJson(libFile(slug), data);
  if (todo.length) libraryEvent(slug, `${todo.length} approved emails split · ${saved} parts saved`);
  return { emails: todo.length, parts: saved };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(async () => {
    const a = args();
    const slug = a._[0];
    if (!slug) throw new Error('Usage: node tools/library.mjs <brand> [--split N]');
    const d = refreshLibrary(slug);
    const s = a.split ? await splitRecent(slug, Number(a.split) || 12) : null;
    const groups = {};
    for (const t of d.templates) groups[t.group] = (groups[t.group] || 0) + 1;
    return print({ templates: d.templates.length, groups, split: s });
  });
}
