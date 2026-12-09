// A brief "fitted" to the studio brief (briefs/STUDIO-BRIEF.md) by the fit job: the client's own words, re-laid into the
// studio's labels so the brief is read the same way every time. The client's original stays the source of truth: the
// fitted text is put ABOVE it, never instead of it, and if the original changes later it's flagged to fit again.
//   brands/<brand>/fitted/<taskId>.md     the fitted brief
//   brands/<brand>/fitted/<taskId>.json   { at, fromHash, by }
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brandDir, readJson, writeJson } from './lib.mjs';

const safe = (id) => String(id).replace(/[^A-Za-z0-9_.-]/g, '_');
const dir = (slug) => join(brandDir(slug), 'fitted');
export const hashOf = (text) => createHash('sha1').update(String(text || '').replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 16);

export function fittedOf(slug, id) {
  const md = join(dir(slug), `${safe(id)}.md`);
  if (!existsSync(md)) return null;
  return { text: readFileSync(md, 'utf8'), ...(readJson(join(dir(slug), `${safe(id)}.json`), {}) || {}) };
}

// meta: { missing: [...], questions: [...] } from the fit job, shown on the Brief tab
export function saveFitted(slug, id, text, original, meta = {}) {
  mkdirSync(dir(slug), { recursive: true });
  writeFileSync(join(dir(slug), `${safe(id)}.md`), String(text).trim() + '\n');
  writeJson(join(dir(slug), `${safe(id)}.json`), { at: new Date().toISOString(), fromHash: hashOf(original), by: 'fit', missing: meta.missing || [], questions: meta.questions || [], vault: meta.vault || null });
}

export function dropFitted(slug, id) {
  for (const ext of ['md', 'json']) rmSync(join(dir(slug), `${safe(id)}.${ext}`), { force: true });
}

// the task with its fitted brief on top (if there is one). `notes` must already hold the linked docs' text.
export function withFitted(task, slug) {
  if (!slug || !task?.id) return task;
  const f = fittedOf(slug, task.id);
  if (!f) return task;
  const stale = f.fromHash && f.fromHash !== hashOf(task.notes);
  return {
    ...task,
    fitted: { at: f.at, stale },
    notes: `--- Studio brief (fitted${stale ? ', stale' : ''}) ---\n${f.text.trim()}\n--- end studio brief ---\n\n--- Original brief ---\n${task.notes || ''}`,
  };
}
