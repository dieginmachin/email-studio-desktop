#!/usr/bin/env node
// The brand's latest emails, newest first, as small previews: what the reviewer scans next to the email in review, to see
// that it is in line with the latest designs. Free: no AI (Figma REST, the owner's token).
//   node tools/recent.mjs <brand> [--refresh] [--count 30]
// Source, in order: the client's own file (brand.figma.clientFile: where approved emails end up) → the studio's file
// (brand.figma.fileKey). A client file Figma refuses (a View seat's call limit, no access) is remembered with the time it
// opens again, and the studio's file is shown instead, labelled as such. Writes brands/<brand>/recent.json; previews are
// brands/<brand>/thumbs/r-<file>-<node>.png.
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { args, brand, brandDir, main, print, readJson, token, writeJson } from './lib.mjs';

const API = process.env.EMAIL_STUDIO_FIGMA_API || 'https://api.figma.com/v1';
const SKIP_PAGE = /^(cover|-+|popups?|archive|old|components?|assets?|library|parts|🧪)/i;
const SKIP_FRAME = /box flows|^cover|template|component|header only|footer only|^frame \d+$/i;

// one call, no retries: a refused client file must not spend more of a small allowance
async function fig(path) {
  const tok = token('figma');
  if (!tok) throw Object.assign(new Error('No Figma token (Settings → Connections).'), { status: 401 });
  const res = await fetch(`${API}${path}`, { headers: { 'x-figma-token': tok, accept: 'application/json' } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(body.err || body.message || `HTTP ${res.status}`);
    e.status = res.status;
    e.retryAfter = Number(res.headers.get('retry-after')) || 0;
    e.limitType = res.headers.get('x-figma-rate-limit-type') || '';
    throw e;
  }
  return body;
}

// "261124 (MM) …", "08/11 - …", "2026-11-08 …" → YYYY-MM-DD (day/month without a year: the year that puts it nearest today)
export function dateOf(name, today = new Date()) {
  const s = String(name);
  let m = s.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^\s*(\d{2})(\d{2})(\d{2})\b/);
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) return iso(2000 + +m[1], +m[2], +m[3]);
  m = s.match(/(?:^|[^\d/])(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?![\d/])/);
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31) {
    if (m[3]) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
    const y = today.getFullYear();
    const cands = [y - 1, y, y + 1].map((yy) => iso(yy, +m[2], +m[1]));
    return cands.sort((a, b) => Math.abs(new Date(a) - today) - Math.abs(new Date(b) - today))[0];
  }
  return null;
}
const iso = (y, mo, d) => `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

async function framesOf(fileKey) {
  const r = await fig(`/files/${fileKey}?depth=3`);
  const out = [];
  r.document.children.forEach((pg, pi) => {
    if (SKIP_PAGE.test(pg.name.trim())) return;
    let order = 0;
    const walk = (n, section) => {
      for (const c of n.children || []) {
        if (c.type === 'SECTION') walk(c, section ? `${section} / ${c.name}` : c.name);
        else if (['FRAME', 'COMPONENT', 'INSTANCE'].includes(c.type)) {
          const bb = c.absoluteBoundingBox || {};
          const w = Math.round(bb.width || 0), hgt = Math.round(bb.height || 0);
          if (w < 480 || w > 760 || hgt < 700 || SKIP_FRAME.test(c.name)) continue;
          out.push({ id: c.id, name: c.name, page: pg.name, section: section || null, w, h: hgt, x: bb.x || 0, y: bb.y || 0, pageIndex: pi, order: order++ });
        }
      }
    };
    walk(pg, null);
  });
  return { name: r.name, lastModified: r.lastModified, frames: out };
}

const thumbName = (fileKey, id) => `r-${fileKey.slice(0, 8)}-${id.replace(/[^0-9A-Za-z-]/g, '-')}.png`;

export async function recent(slug, { refresh = false, count = 30 } = {}) {
  const b = brand(slug);
  const file = join(brandDir(slug), 'recent.json');
  const prev = readJson(file, null);
  if (prev && !refresh) return prev;
  const blocked = { ...(prev?.blocked || {}) };
  const sources = [];
  const client = b.figma?.clientFile;
  if (client?.fileKey) sources.push({ kind: 'client', fileKey: client.fileKey, fileName: client.fileName || 'Client file' });
  if (b.figma?.fileKey) sources.push({ kind: 'studio', fileKey: b.figma.fileKey, fileName: b.figma.fileName || 'Studio file' });
  if (!sources.length) throw new Error(`${b.name} has no Figma file yet.`);
  let got = null;
  const tried = [];
  for (const s of sources) {
    const until = blocked[s.fileKey]?.until;
    if (until && new Date(until) > new Date()) { tried.push({ ...s, skipped: `Figma refuses this file until ${until}` }); continue; }
    try {
      got = { src: s, ...(await framesOf(s.fileKey)) };
      delete blocked[s.fileKey];
      break;
    } catch (e) {
      const why = e.status === 429 ? `Figma's call limit for your seat${e.limitType === 'low' ? ' (a View seat in the client’s team)' : ''}` : e.status === 403 || e.status === 404 ? 'no access to this file' : e.message;
      if (e.status === 429 || e.status === 403) blocked[s.fileKey] = { until: new Date(Date.now() + (e.retryAfter || 3600) * 1000).toISOString(), why };
      tried.push({ ...s, error: why });
    }
  }
  if (!got) {
    const out = { ...(prev || { emails: [] }), at: prev?.at || null, checkedAt: new Date().toISOString(), blocked, tried };
    writeJson(file, out);
    return out;
  }
  // newest first: dated names by date, the rest by their place on the canvas (later pages and lower/righter = newer)
  const today = new Date();
  const list = got.frames.map((f) => ({ ...f, date: dateOf(f.name, today) }));
  list.sort((a, b2) => (b2.date || '').localeCompare(a.date || '') || b2.pageIndex - a.pageIndex || b2.y - a.y || b2.x - a.x);
  const pick = list.slice(0, count);
  const dir = join(brandDir(slug), 'thumbs');
  mkdirSync(dir, { recursive: true });
  const need = pick.filter((f) => refresh || !existsSync(join(dir, thumbName(got.src.fileKey, f.id))));
  if (need.length) {
    try {
      const r = await fig(`/images/${got.src.fileKey}?ids=${encodeURIComponent(need.map((f) => f.id).join(','))}&format=png&scale=0.5`);
      for (const [id, url] of Object.entries(r.images || {})) {
        if (!url) continue;
        const res = await fetch(url);
        if (res.ok) writeFileSync(join(dir, thumbName(got.src.fileKey, id)), Buffer.from(await res.arrayBuffer()));
      }
    } catch (e) {
      tried.push({ ...got.src, error: `previews: ${e.message}` });
    }
  }
  const out = {
    brand: slug, at: new Date().toISOString(), checkedAt: new Date().toISOString(),
    source: { ...got.src, name: got.name, lastModified: got.lastModified, total: got.frames.length },
    blocked, tried,
    emails: pick.map((f) => ({
      id: f.id, name: f.name, date: f.date, page: f.page, section: f.section, w: f.w, h: f.h,
      thumb: existsSync(join(dir, thumbName(got.src.fileKey, f.id))) ? thumbName(got.src.fileKey, f.id) : null,
      url: `https://www.figma.com/design/${got.src.fileKey}/?node-id=${f.id.replace(':', '-')}`,
    })),
  };
  writeJson(file, out);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(async () => {
    const a = args();
    const [slug] = a._;
    if (!slug) throw new Error('Usage: node tools/recent.mjs <brand> [--refresh] [--count 30]');
    return print(await recent(slug, { refresh: !!a.refresh, count: Number(a.count) || 30 }));
  });
}
