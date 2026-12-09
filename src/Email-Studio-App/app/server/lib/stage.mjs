// Design stage: every new design waiting for a review, from both places they come from, in one queue.
//   studio · an email the studio built from a brief (brands/<slug>/emails/<id>/), reviewed in its card
//   desk   · a design from a Review Desk batch (review-desk/<batch>/data.json), reviewed on the desk page
// Discarding a design only takes it off this queue (kept in data/stage.json with the version and the reason): nothing
// changes in Figma or the task, and it can be put back. A newer version of a discarded design comes back on its own.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './paths.mjs';
import { deskBatchDir, deskBatches, versionOf } from './desk.mjs';

const FILE = join(DATA_DIR, 'stage.json');
const readJson = (f, d) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
const load = () => readJson(FILE, { discarded: {} }) || { discarded: {} };
const store = (s) => writeFileSync(FILE, JSON.stringify(s, null, 1) + '\n');
const OK_KEY = /^(studio|desk):[A-Za-z0-9][A-Za-z0-9_.-]{0,80}\/[A-Za-z0-9][A-Za-z0-9_.-]{0,120}$/;

const shortTitle = (t, brand) => {
  let s = String(t || '').replace(/^\([A-Z0-9]{1,6}\)\s*\d{6}\s*\|\s*/, '');
  if (brand) s = s.replace(new RegExp(`^${brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–·:]\\s*`, 'i'), '');
  return s || t;
};

// canvas = the Studio's board (canvasData() in server.mjs); jobs = { current, queue } of the pipeline
export function stageQueue(canvas, jobs = {}) {
  const { discarded } = load();
  const items = [];
  const busy = (brand, id) => {
    if (jobs.current && jobs.current.brand === brand && jobs.current.target === id) return { state: 'running', title: jobs.current.title };
    const q = (jobs.queue || []).find((j) => j.brand === brand && j.target === id);
    return q ? { state: 'queued', title: q.title } : null;
  };
  for (const b of canvas?.brands || []) {
    for (const c of b.cards || []) {
      const e = c.email || {};
      if (!e.version) continue; // nothing designed yet: that's the pipeline's job, not a review
      const job = busy(b.slug, c.id);
      const state = ['approved', 'delivered'].includes(e.state) ? 'approved' : job || ['queued', 'building'].includes(e.state) ? 'working' : e.state === 'in-review' || e.state === 'with-designer' ? 'needs' : 'other';
      if (state === 'other') continue;
      items.push({
        key: `studio:${b.slug}/${c.id}`, source: 'studio', id: c.id, batch: 'studio', deskId: `${b.slug}.${c.id}`, brand: b.slug, group: b.name, groupKey: `brand:${b.slug}`,
        title: shortTitle(c.title, b.name), fullTitle: c.title, v: e.version, state, job,
        verdict: e.verdict || null, copyVerdict: e.copyVerdict || null,
        thumb: `/render/${b.slug}/${c.id}/v${e.version}.jpg`, thumbFallback: e.thumb ? `/thumbs/${b.slug}/${String(e.thumb).split('/').pop()}` : null,
        send: c.send || null, task: c.url || null, figma: e.figmaUrl || null,
        open: c.decisionsOpen || 0, at: e.updatedAt || null, line: c.cells?.[5]?.text || c.cells?.[3]?.text || '',
      });
    }
  }
  for (const bt of deskBatches()) {
    if (bt.batch === 'studio') continue; // the studio's own emails, already listed above
    const dir = deskBatchDir(bt.batch);
    const data = readJson(join(dir, 'data.json'), null);
    const st = readJson(join(dir, 'store.json'), {});
    for (const e of data?.emails || []) {
      const req = st.requests?.[e.id];
      const after = st.after?.[e.id];
      const working = (req && ['queued', 'running'].includes(req.status)) || (after && ['queued', 'running'].includes(after.status));
      const approved = /^APPROVED\b/.test(String(e.designVerdict || '')) || after?.status === 'done';
      const open = (e.findings || []).filter((f) => !(st.decisions?.[e.id]?.findings || {})[f.n]).length;
      items.push({
        key: `desk:${bt.batch}/${e.id}`, source: 'desk', id: e.id, batch: bt.batch, deskId: e.id, brand: e.brand || e.client, group: bt.title, groupKey: `batch:${bt.batch}`,
        title: e.name, fullTitle: e.name, v: versionOf(e), state: approved ? 'approved' : working ? 'working' : 'needs',
        job: working ? { state: req?.status === 'running' || after?.status === 'running' ? 'running' : 'queued', title: req?.step || after?.steps?.find((s) => s.status === 'running')?.label || 'Queued' } : null,
        verdict: e.designVerdict || null, copyVerdict: e.copyVerdict || null,
        thumb: e.image?.url ? `/desk/${encodeURIComponent(bt.batch)}/${e.image.url}` : null, thumbFallback: null,
        send: null, task: e.task || null, figma: e.figma || null, open, at: data.builtAt || null, line: e.status?.label || e.headline || '',
      });
    }
  }
  for (const it of items) {
    const d = discarded[it.key];
    if (!d) continue;
    if ((d.v || 0) >= (it.v || 0)) { it.discarded = d; it.state = 'discarded'; }
    else it.returned = d; // a newer version came after the discard: back on the queue, flagged
  }
  const rank = { needs: 0, working: 1, approved: 2, discarded: 3 };
  items.sort((a, b) => rank[a.state] - rank[b.state] || String(b.at || '').localeCompare(String(a.at || '')));
  const count = (s) => items.filter((x) => x.state === s).length;
  return { items, counts: { needs: count('needs'), working: count('working'), approved: count('approved'), discarded: count('discarded') } };
}

export function stageDiscard({ key, v, reason, by }) {
  if (!OK_KEY.test(String(key || ''))) throw Object.assign(new Error('Unknown design'), { status: 400 });
  const s = load();
  s.discarded[key] = { v: Number(v) || 1, reason: String(reason || '').slice(0, 500), by: String(by || '').slice(0, 80), at: new Date().toISOString() };
  store(s);
  return { ok: true };
}
export function stageRestore({ key }) {
  const s = load();
  if (!s.discarded[key]) return { ok: true };
  delete s.discarded[key];
  store(s);
  return { ok: true };
}
export const stageFileExists = () => existsSync(FILE);
