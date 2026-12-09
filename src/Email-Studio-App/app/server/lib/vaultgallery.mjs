// The brief vault, from real emails: every email the studio built, as the brief that asked for it next to the design it
// became. Code only (0 tokens): it reads what each build already wrote (BRIEF / review report, build.json, the render).
// "Use it for another brand" is in server.mjs (quickDesign with a precedent): same rows, same order, the other brand's
// look and voice, built from the very frame shown here.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BRANDS_DIR, brandSlugs } from './paths.mjs';
import { brandOf } from './pipeline.mjs';

const readJson = (f) => { try { return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; } catch { return null; } };
const KIND = (t) => {
  const s = String(t || '').toLowerCase();
  if (/welcome|bienvenue|bienvenido/.test(s)) return 'Welcome';
  if (/black friday|bfcm|cyber|sale|off\b|%|promo|soldes|korting/.test(s)) return 'Sale';
  if (/launch|new|drop|nouveau|nieuw/.test(s)) return 'Launch';
  if (/gift|christmas|holiday|thanksgiving|noël|kerst/.test(s)) return 'Seasonal';
  if (/abandon|cart|browse|flow|post.?purchase/.test(s)) return 'Flow';
  return 'Story';
};

export function gallery() {
  const out = [];
  for (const slug of brandSlugs()) {
    const dir = join(BRANDS_DIR, slug, 'emails');
    if (!existsSync(dir)) continue;
    const b = brandOf(slug);
    for (const id of readdirSync(dir)) {
      const d = join(dir, id);
      const st = readJson(join(d, 'status.json'));
      const build = readJson(join(d, 'build.json'));
      if (!st?.version || !build?.nodeId) continue;
      const rep = readJson(join(d, 'review', 'report.json'));
      const task = readJson(join(d, 'task.json')) || {};
      const sig = readJson(join(d, 'match.json'))?.signals;
      const lines = (rep?.brief_lines || []).map((l) => ({ section: l.section || '', label: l.label || '', text: l.effective || l.text || '' })).filter((l) => l.text);
      const v = st.version;
      const render = existsSync(join(d, 'renders', `v${v}@2x.jpg`)) || existsSync(join(d, 'renders', `v${v}.jpg`));
      let at = st.updatedAt || null;
      try { at ||= statSync(join(d, 'build.json')).mtime.toISOString(); } catch {}
      out.push({
        brand: slug, brandName: b.name, id, title: st.title || task.name || id, version: v,
        state: st.state || null, approved: ['approved', 'delivered'].includes(st.state) || !!st.clientApproved,
        copyVerdict: st.copyVerdict || null, kind: sig?.category && sig.category !== 'Other' ? sig.category : KIND(st.title || task.name),
        img: render ? `/render/${slug}/${id}/v${v}.jpg` : st.thumb ? `/thumbs/${slug}/${String(st.thumb).split('/').pop()}` : null,
        frame: { id: build.nodeId, fileKey: build.fileKey || b.figma?.fileKey || null, name: build.frameName || st.title || id },
        figmaUrl: st.figmaUrl || null,
        subject: lines.find((l) => /subject/i.test(`${l.section} ${l.label}`))?.text || st.subject || null,
        preview: lines.find((l) => /preview|preheader/i.test(`${l.section} ${l.label}`))?.text || null,
        lines: lines.filter((l) => !/subject|preview|preheader/i.test(`${l.section} ${l.label}`)).slice(0, 40),
        rows: (build.rows || []).map((r) => ({ name: r.name, provenance: r.provenance || '', note: r.note || '' })),
        precedent: build.precedent?.name || null,
        at,
      });
    }
  }
  // client-approved first (proven), then the newest
  return out.sort((a, b) => Number(b.approved) - Number(a.approved) || String(b.at).localeCompare(String(a.at)));
}

// the brief for another brand: the same structure, slot by slot, for the studio to fill in that brand's voice
export function replicaNotes(src) {
  const slots = [];
  let last = '';
  for (const l of src.lines) { const k = [l.section, l.label].filter(Boolean).join(' · '); if (k && k !== last) slots.push(k); last = k; }
  return [
    `Replicate the design of “${src.title}” (${src.brandName}, v${src.version}): build from that exact frame, same rows in the same order${src.rows.length ? ` (${src.rows.map((r) => r.name).join(' → ')})` : ''}.`,
    'Make it this brand’s own: its logo, colours, type, photos and voice from BRAND.md / VOICE.md. Keep the layout, the rhythm and the hierarchy; change nothing structural unless a row can’t work for this brand (say why in DECISION.md).',
    slots.length ? `The source brief had these copy slots, in this order: ${slots.slice(0, 30).join('; ')}. Fill the same slots.` : null,
  ].filter(Boolean).join('\n');
}
