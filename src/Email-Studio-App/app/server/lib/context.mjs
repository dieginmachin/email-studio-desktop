// What the chat can point at: every email the studio knows, every layout it can start from, the brands and the brief
// templates. Read-only and code-only (0 tokens). The composer matches what you type against this, so a design or a
// layout becomes a chip you attach while you write; the chat sends the chips to Claude as plain references.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { STUDIO_DIR } from './paths.mjs';
import { overview } from './overview.mjs';

const tool = async (name) => import(pathToFileURL(join(STUDIO_DIR, 'tools', `${name}.mjs`)).href);
const base = (p) => String(p || '').split('/').pop();

export async function contextIndex() {
  const ov = overview();
  const emails = [...ov.todo, ...(ov.approved || [])].map((e) => ({
    kind: 'email', key: `${e.brand}/${e.id}`, brand: e.brand, brandName: e.brandName, id: e.id, name: e.title, stage: e.stage, version: e.version || 0,
    send: e.send || null, inDays: e.inDays, img: e.img, imgFallback: e.imgFallback, next: e.next?.text || null, action: e.action, url: e.url || null, maker: e.maker || null, figmaUrl: e.figmaUrl || null, start: e.start?.name || null,
  }));
  let layouts = [];
  try {
    layouts = (await tool('layouts')).layoutIndex().slice(0, 600).map((l) => ({
      kind: 'layout', key: `${l.fileKey}:${l.id}`, brand: l.brand, brandName: l.brandName, id: l.id, fileKey: l.fileKey, name: l.name, date: l.date || null,
      status: l.status, category: l.category || null, hero: l.hero || null, img: l.thumb ? `/thumbs/${l.brand}/${base(l.thumb)}` : null,
    }));
  } catch {}
  let briefs = [];
  try {
    const dir = join(STUDIO_DIR, 'briefs', 'vault');
    if (existsSync(dir)) briefs = (await tool('vault')).loadVault(dir).map((b) => ({ kind: 'brief', key: b.id, id: b.id, name: b.name || b.id, category: b.category || null, when: b.when || null }));
  } catch {}
  const brands = ov.brands.map((b) => ({ kind: 'brand', key: b.slug, brand: b.slug, name: b.name, open: b.open, review: b.review, late: b.late }));
  const known = new Set(brands.map((b) => b.key));
  for (const e of emails) if (!known.has(e.brand)) { known.add(e.brand); brands.push({ kind: 'brand', key: e.brand, brand: e.brand, name: e.brandName, open: 0, review: 0, late: 0 }); }
  for (const l of layouts) if (!known.has(l.brand)) { known.add(l.brand); brands.push({ kind: 'brand', key: l.brand, brand: l.brand, name: l.brandName, open: 0, review: 0, late: 0 }); }
  return { at: new Date().toISOString(), emails, layouts, brands, briefs, turn: ov.turn };
}

// the chips attached to a message, as lines Claude can act on (ids are what its studio tools take)
const clip = (s, n = 140) => String(s || '').replace(/\s+/g, ' ').slice(0, n);
export function cleanContext(list) {
  return (Array.isArray(list) ? list : []).slice(0, 12).map((c) => ({
    kind: ['email', 'layout', 'brand', 'brief'].includes(c?.kind) ? c.kind : null, key: clip(c?.key, 120), brand: clip(c?.brand, 60) || null, brandName: clip(c?.brandName, 80) || null,
    id: clip(c?.id, 80) || null, fileKey: clip(c?.fileKey, 60) || null, name: clip(c?.name), img: /^\/(render|thumbs)\//.test(String(c?.img || '')) ? String(c.img).slice(0, 200) : null,
    stage: clip(c?.stage, 20) || null, version: Number(c?.version) || 0,
  })).filter((c) => c.kind && c.name);
}
export function contextLines(ctx) {
  if (!ctx.length) return '';
  const line = (c) => c.kind === 'email' ? `- Email “${c.name}” of ${c.brandName || c.brand} [${c.brand}/${c.id}]${c.stage ? `, stage: ${c.stage}` : ''}${c.version ? `, v${c.version}` : ''}`
    : c.kind === 'layout' ? `- Layout “${c.name}” of ${c.brandName || c.brand} (Figma node ${c.id}${c.fileKey ? `, file ${c.fileKey}` : ''}): a design to start from`
    : c.kind === 'brand' ? `- Brand ${c.name} [${c.brand}]`
    : `- Brief template “${c.name}” (briefs/vault/${c.id}.md)`;
  return `\n\nAttached from the studio (the person picked these; act on them):\n${ctx.map(line).join('\n')}`;
}
