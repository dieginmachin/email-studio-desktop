// Batches: many emails in one go, possibly for many brands, run one at a time on the owner's own Claude plan.
// A batch pauses itself when Claude's usage limit is reached and resumes when the window resets; "overnight" batches only
// run inside a time window so the owner's daytime Claude stays free. Nothing here talks to Claude or Figma: the pipeline
// asks `held()` before taking a batch's next job, and calls `pauseForLimit()` when a step hits the limit.
import { join } from 'node:path';
import { DATA_DIR } from './paths.mjs';
import { readJson, writeJson } from './store.mjs';

const FILE = () => join(DATA_DIR, 'batches.json');
const now = () => new Date().toISOString();
const uid = () => `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const loadBatches = () => (readJson(FILE(), { batches: [] }) || { batches: [] });
function save(data) {
  writeJson(FILE(), { batches: data.batches.slice(-60) });
}
export const getBatch = (id) => loadBatches().batches.find((b) => b.id === id) || null;
export function updateBatch(id, patch) {
  const data = loadBatches();
  const b = data.batches.find((x) => x.id === id);
  if (!b) return null;
  Object.assign(b, typeof patch === 'function' ? patch(b) : patch, { updatedAt: now() });
  save(data);
  return b;
}

export function newBatch({ name, brand, emails, quality = 'quality', pace = 'steady', window = { from: 22, to: 7 }, by = null }) {
  const data = loadBatches();
  const b = { id: uid(), name: name || 'Batch', brand, emails, quality, pace, window, by, state: 'running', createdAt: now(), startedAt: now(), pausedUntil: null, pauseReason: null, limitHits: 0 };
  data.batches.push(b);
  save(data);
  return b;
}

// inside the overnight window? (from 22 to 7 wraps midnight)
export function inWindow(w = { from: 22, to: 7 }, d = new Date()) {
  const h = d.getHours();
  return w.from <= w.to ? h >= w.from && h < w.to : h >= w.from || h < w.to;
}

// may this batch start its next job now? Returns null (go) or the reason it waits
export function held(id, d = new Date()) {
  if (!id) return null;
  const b = getBatch(id);
  if (!b) return null;
  if (['stopped', 'stopping', 'done'].includes(b.state)) return b.state;
  if (b.state === 'paused') {
    if (b.pausedUntil && Date.parse(b.pausedUntil) <= d.getTime() && b.pauseReason === 'limit') {
      updateBatch(id, { state: 'running', pausedUntil: null, pauseReason: null, resumedAt: now() });
      return null;
    }
    return 'paused';
  }
  if (b.pace === 'overnight' && !inWindow(b.window, d)) return 'outside its hours';
  return null;
}

// Claude's limit message → when the window resets. Formats seen: "…usage limit reached|1764583200" (epoch seconds),
// "5-hour limit reached ∙ resets 3am", "Your limit will reset at 3:30pm (Europe/Paris)". Unknown → 30 minutes.
export function parseReset(text, from = new Date()) {
  const s = String(text || '');
  const epoch = s.match(/\|(\d{10})\b/);
  if (epoch) return new Date(Number(epoch[1]) * 1000);
  const m = s.match(/resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (m) {
    let h = Number(m[1]) % 24;
    if (m[3]) h = (h % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0);
    const d = new Date(from);
    d.setHours(h, Number(m[2] || 0), 0, 0);
    if (d <= from) d.setDate(d.getDate() + 1);
    return new Date(d.getTime() + 60000); // a minute of margin
  }
  return new Date(from.getTime() + 30 * 60000);
}

export function pauseForLimit(id, message) {
  const until = parseReset(message);
  return updateBatch(id, (b) => ({ state: 'paused', pauseReason: 'limit', pausedUntil: until.toISOString(), limitHits: (b.limitHits || 0) + 1, lastLimit: String(message || '').slice(0, 200) }));
}

export function setBatchState(id, action) {
  if (action === 'pause') return updateBatch(id, { state: 'paused', pauseReason: 'you', pausedUntil: null });
  if (action === 'resume') return updateBatch(id, { state: 'running', pauseReason: null, pausedUntil: null, resumedAt: now() });
  if (action === 'stop') return updateBatch(id, { state: 'stopped', endedAt: now() });
  if (action === 'stop-after') return updateBatch(id, { state: 'stopping' });
  throw new Error(`Unknown batch action "${action}"`);
}
