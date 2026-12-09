// Review Desk: one page to review a batch of designs (design + pins, copy vs brief, compare, dossier, decisions) and the
// client comments feed. A batch is a folder in studio/review-desk/<batch>/ with data.json and img/ (written by the
// reviewer's build step). The page is gui/desk/index.html; what the person decides is kept next to the batch in
// store.json (collections: decisions, applied, requests), so Claude can read it from the studio folder.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { STUDIO_DIR } from './paths.mjs';

export const DESK_DIR = join(STUDIO_DIR, 'review-desk');
const OK_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$/;
const COLLECTIONS = ['decisions', 'applied', 'requests', 'after'];

const readJson = (f, d) => {
  try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; }
};
export const deskBatchDir = (batch) => (OK_ID.test(batch || '') && !batch.includes('..') ? join(DESK_DIR, batch) : null);

// newest first, with what still waits on the person
export function deskBatches() {
  if (!existsSync(DESK_DIR)) return [];
  const out = [];
  for (const name of readdirSync(DESK_DIR)) {
    const dir = deskBatchDir(name);
    if (!dir || !existsSync(join(dir, 'data.json'))) continue;
    const d = readJson(join(dir, 'data.json'), null);
    if (!d) continue;
    const store = readJson(join(dir, 'store.json'), {});
    const emails = d.emails || [];
    const decided = Object.keys(store.decisions || {}).length;
    out.push({
      batch: name,
      title: d.title || name,
      builtAt: d.builtAt || statSync(join(dir, 'data.json')).mtime.toISOString(),
      designs: emails.length,
      brands: [...new Set(emails.map((e) => e.brand || e.client).filter(Boolean))],
      decided,
      clientAsks: (d.comments?.items || []).filter((i) => i.needsAction).length,
    });
  }
  return out.sort((a, b) => String(b.builtAt).localeCompare(String(a.builtAt)));
}

export function deskCollection(batch, name) {
  const dir = deskBatchDir(batch);
  if (!dir || !COLLECTIONS.includes(name)) throw Object.assign(new Error('Unknown review desk collection'), { status: 400 });
  const all = readJson(join(dir, 'store.json'), {});
  return Object.entries(all[name] || {}).map(([id, data]) => ({ id, data }));
}

export function deskSave(batch, name, id, data) {
  const dir = deskBatchDir(batch);
  if (!dir || !existsSync(dir) || !COLLECTIONS.includes(name) || !OK_ID.test(id || '')) throw Object.assign(new Error('Unknown review desk item'), { status: 400 });
  const f = join(dir, 'store.json');
  const all = readJson(f, {});
  (all[name] ||= {})[id] = { ...data, savedAt: new Date().toISOString() };
  mkdirSync(dir, { recursive: true });
  writeFileSync(f, JSON.stringify(all, null, 1) + '\n');
  return { ok: true };
}

// ---- the fix loop: "Fix first" on the desk → a maker job edits a copy of the frame in Figma → the new render comes back
export function deskEmail(batch, id) {
  const dir = deskBatchDir(batch);
  const data = dir && readJson(join(dir, 'data.json'), null);
  const e = data?.emails?.find((x) => x.id === id);
  if (!e) throw Object.assign(new Error('Unknown review desk email'), { status: 404 });
  return { dir, data, e };
}
function deskPatch(coll, batch, id, patch) {
  const dir = deskBatchDir(batch);
  if (!dir || !existsSync(dir)) return null;
  const f = join(dir, 'store.json');
  const all = readJson(f, {});
  all[coll] ||= {};
  all[coll][id] = { ...(all[coll][id] || {}), ...patch, savedAt: new Date().toISOString() };
  writeFileSync(f, JSON.stringify(all, null, 1) + '\n');
  return all[coll][id];
}
export const deskRequest = (batch, id, patch) => deskPatch('requests', batch, id, patch);
// "After approve": what the person asked to happen once they approved (place in Figma, update the task) and how far it got
export const deskAfter = (batch, id, patch) => deskPatch('after', batch, id, patch);
export function deskAfterStep(batch, id, key, patch) {
  const cur = deskPatch('after', batch, id, {}) || {};
  const steps = (cur.steps || []).map((s) => (s.key === key ? { ...s, ...patch } : s));
  return deskPatch('after', batch, id, { steps });
}
export function parseFigma(url) {
  const m = String(url || '').match(/figma\.com\/(?:design|file|proto)\/([A-Za-z0-9]+)(?:\/branch\/([A-Za-z0-9]+))?/);
  if (!m) return null;
  let node = null;
  try { node = new URL(url).searchParams.get('node-id'); } catch {}
  return { fileKey: m[2] || m[1], nodeId: node ? node.replace('-', ':') : null };
}
export const versionOf = (e) => e.version || +((/\(v(\d+)\)/.exec(e.name || '') || [])[1] || 1);

export const deskFixSchema = {
  type: 'object',
  properties: {
    nodeId: { type: 'string' }, figmaUrl: { type: 'string' }, summary: { type: 'string' },
    done: { type: 'array', items: { type: 'string' } }, skipped: { type: 'array', items: { type: 'string' } },
    kept: { type: 'array', items: { type: 'string' } },
  },
  required: ['nodeId', 'summary', 'done'],
};
export function deskFixPrompt({ e, fig, version, notes }) {
  return `You are the maker of the Email Studio. Apply a reviewer's fixes to one email design in Figma.
Design: ${e.brand || e.client || ''} · ${e.name}
Frame: ${e.figma} (file ${fig.fileKey}, node ${fig.nodeId})
Read the MCP resource skill://figma/figma-use/SKILL.md before your first use_figma call. If the brand has a folder in brands/, read its BRAND.md and RULES.md first.
1. Duplicate the frame. Same parent, same y, to the right of the original in the first spot where it overlaps no other frame (check the bounds of every sibling; 100 px gap). Name it like the original with " · v${version + 1}" at the end. Never change the original.
   The copy must render as the email will send: set its opacity to 100 % and make it visible, even if the original is faded or hidden on the canvas (say so in the summary).
2. On the copy, apply ONLY these fixes. Areas are given in % of the frame: x across from the left, y down from the top.
"""
${notes}
"""
   A fix may be written as a question or a complaint ("why is this opaque?", "the logo looks faded"): find the cause in Figma, fix it on the copy, and say in the summary what the cause was.
   Keep every line of copy word for word unless a fix names new copy. Keep the brand's fonts, colours and rows. Use images that are already in the file or on the brand's site; never hand-cut products or invent assets.
3. Screenshot the copy and check every fix is visible and nothing else moved or broke. Fix what broke.
If a fix can't be done without inventing copy or assets, skip it and say why.
Answer with the JSON schema: nodeId (the copy), figmaUrl (https://www.figma.com/design/${fig.fileKey}/?node-id=<id with - instead of :>), summary (one or two plain sentences), done (one short line per fix applied: what changed and where, e.g. "Header: hid the ghost white logo, row 146 → 89 px"), skipped (one line per fix not done, with why), kept (one line per finding the reviewer said to leave as is; never put those in done).`;
}

export async function figmaRender(fileKey, nodeId, token, scale = 1.5) {
  const r = await fetch(`https://api.figma.com/v1/images/${fileKey}?ids=${encodeURIComponent(nodeId)}&format=png&scale=${scale}`, { headers: { 'x-figma-token': token }, signal: AbortSignal.timeout(90000) });
  if (!r.ok) throw new Error(`Figma render failed (${r.status})`);
  const url = (await r.json()).images?.[nodeId];
  if (!url) throw new Error('Figma returned no image for the new frame');
  const img = await fetch(url, { signal: AbortSignal.timeout(90000) });
  if (!img.ok) throw new Error(`Figma image download failed (${img.status})`);
  return Buffer.from(await img.arrayBuffer());
}
const pngSize = (b) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

// the new version replaces the design on the desk: the old one moves to Compare, fixed findings and applied comments
// close, the final call opens again for the new version
export function deskApplyFix(batch, id, a, png, scale = 1.5) {
  const { dir, data, e } = deskEmail(batch, id);
  const v = versionOf(e) + 1;
  const file = `img/${id}-v${v}.png`;
  mkdirSync(join(dir, 'img'), { recursive: true });
  writeFileSync(join(dir, file), png);
  const px = pngSize(png);
  const store = readJson(join(dir, 'store.json'), {});
  const d = store.decisions?.[id] || {};
  const fixed = new Set(Object.entries(d.findings || {}).filter(([, o]) => o === 'Fix').map(([n]) => +n));
  e.compare = [{ url: e.image.url, size: e.image.size, label: `v${v - 1}`, note: 'before the fixes', figma: e.figma }, ...(e.compare || [])].slice(0, 4);
  e.image = { url: file, size: { w: Math.round(px.w / scale), h: Math.round(px.h / scale) }, width: px.w };
  e.version = v;
  e.name = /\(v\d+\)/.test(e.name) ? e.name.replace(/\(v\d+\)/, `(v${v})`) : `${e.name} (v${v})`;
  e.figma = a.figmaUrl || e.figma;
  e.designVerdict = 'READY FOR YOUR REVIEW';
  e.status = { label: `v${v} by Claude · review it`, when: new Date().toISOString().slice(0, 10), note: a.summary || '' };
  e.headline = a.summary || e.headline;
  // "Left as is, per your calls: …" lines are not changes: they go in kept
  const isKept = (t) => /^\s*(left as is|kept as is|not changed)/i.test(t);
  e.changes = (a.done || []).filter((t) => !isKept(t)).map((t) => ({ what: 'Fixed', before: '', after: t }));
  e.kept = [...(a.kept || []), ...(a.done || []).filter(isKept)];
  e.reason = a.summary || '';
  e.skipped = a.skipped || [];
  e.findings = (e.findings || []).filter((f) => !fixed.has(f.n));
  (e.passed ||= []).unshift(...(a.done || []).map((t) => `Fixed in v${v}: ${t}`));
  writeFileSync(join(dir, 'data.json'), JSON.stringify(data, null, 1) + '\n');
  // a fresh round: fixed findings, applied comments and the final call clear; "leave"/"ask" picks stay
  if (store.decisions?.[id]) {
    const nd = store.decisions[id];
    (nd.history ||= []).push({ v: v - 1, findings: nd.findings, choices: nd.choices, marks: nd.marks, at: new Date().toISOString() });
    for (const n of fixed) delete nd.findings[n];
    nd.choices = {};
    nd.marks = [];
  }
  (store.applied ||= {})[id] = { at: new Date().toISOString(), v, done: a.done || [], skipped: a.skipped || [], summary: a.summary || '' };
  writeFileSync(join(dir, 'store.json'), JSON.stringify(store, null, 1) + '\n');
  return { v, file };
}

// ---- After approve: the person picks what happens next; the app does it (Figma placement by the maker, the task by code)
export const taskFromUrl = (url) => {
  const u = String(url || '');
  if (/clickup\.com/.test(u)) { const m = u.match(/\/t\/(?:\d+\/)?([A-Za-z0-9_-]+)/); return m ? { tool: 'clickup', id: m[1], url: u } : null; }
  if (/asana\.com/.test(u)) { const m = u.match(/(\d{6,})(?:\/f)?\/?(?:[?#].*)?$/); return m ? { tool: 'asana', id: m[1], url: u } : null; }
  if (/monday\.com/.test(u)) { const m = u.match(/pulses\/(\d+)/); return m ? { tool: 'monday', id: m[1], url: u } : null; }
  return null;
};
export function deskApproveMessage(e, { note = '', reviewer = '', figmaUrl = '' } = {}) {
  const v = versionOf(e);
  return [
    `✅ Internal review: v${v} approved. Ready for the client.`,
    String(note || '').trim(),
    `Latest Figma (v${v}): ${figmaUrl || e.figma}`,
    `— ${reviewer ? `${reviewer}, ` : ''}from the Email Studio`,
  ].filter(Boolean).join('\n\n');
}
export const deskPlaceSchema = {
  type: 'object',
  properties: { nodeId: { type: 'string' }, figmaUrl: { type: 'string' }, summary: { type: 'string' }, moved: { type: 'array', items: { type: 'string' } } },
  required: ['nodeId', 'summary'],
};
export function deskPlacePrompt({ e, fig, prev }) {
  const v = versionOf(e);
  return `You are the maker of the Email Studio. ${e.brand || e.client || ''} · ${e.name} was just approved at v${v}. Put it in Figma where the PM and the client will look for it.
Approved frame: ${e.figma} (file ${fig.fileKey}, node ${fig.nodeId})
${prev.length ? `Earlier versions of the same email: ${prev.map((p) => `${p.label} ${p.figma}`).join(' · ')}` : 'Earlier versions: find them next to the approved frame (same name without the " · vN" ending).'}
Read the MCP resource skill://figma/figma-use/SKILL.md before your first use_figma call. Never delete anything and never change the design inside the frames.
1. The approved frame renders as it will send: opacity 100 %, visible.
2. Place it where this email belongs: the spot the original (v1) frame had, in the same parent, so it sits in its date order with the other emails on that page. If the page has a section or column for approved or final designs (named like Approved, ✅, Final, Ready for client), use that instead and match how its neighbours are spaced.
3. Move the earlier versions out of the way: right next to the approved frame, or into a Superseded/Old section if the page has one. Add " (superseded)" to their names. They must not overlap any frame.
4. Rename the approved frame to the original's name with " · v${v} ✅" at the end.
5. Check the bounds of every frame on that page: nothing overlaps. Screenshot the area to confirm.
Answer with the JSON schema: nodeId (the approved frame's id, it may be unchanged), figmaUrl (https://www.figma.com/design/${fig.fileKey}/?node-id=<id with - instead of :>), summary (one or two plain sentences: where it is now), moved (one line per frame you moved or renamed).`;
}
export function deskMarkApproved(batch, id, { by = '', figmaUrl = '' } = {}) {
  const { dir, data, e } = deskEmail(batch, id);
  e.designVerdict = 'APPROVED';
  e.approvedAt = new Date().toISOString();
  e.approvedBy = by || null;
  if (figmaUrl) e.figma = figmaUrl;
  e.status = { label: `Approved · v${versionOf(e)}`, when: e.approvedAt.slice(0, 10), note: '' };
  writeFileSync(join(dir, 'data.json'), JSON.stringify(data, null, 1) + '\n');
  return e;
}
