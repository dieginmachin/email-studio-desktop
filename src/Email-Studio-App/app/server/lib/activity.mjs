// Activity: one live picture of everything the studio is doing, for the activity command (the card in the menu and the
// panel it opens from any page). Plain code, no AI: the job running now and its steps, what waits behind it in order,
// what is being watched (boards, Slack, reference sources) and when each is checked next, what waits on the person,
// and today's numbers. Every design in it carries what is known about its layout, so the app can draw a wireframe.
import { join } from 'node:path';
import { BRANDS_DIR } from './paths.mjs';
import { loadJobs, readJson } from './store.mjs';
import { batches, snapshot } from './pipeline.mjs';
import { turnarounds } from './overview.mjs';
import { homeFeed } from './home.mjs';
import { schedulerBusy, schedulerState } from './scheduler.mjs';
import { slackState } from './slack.mjs';
import { listChats } from './chat.mjs';

const AGENT_OF = { build: 'maker', remix: 'maker', review: 'reviewer', fit: 'sorter', plan: 'lead', learn: 'librarian', library: 'librarian', approve: 'lead', reftag: 'librarian', present: 'maker', refdossier: 'maker' };
const brandName = (slug) => (slug ? readJson(join(BRANDS_DIR, slug, 'brand.json'), null)?.name || slug : null);

// What is known about how one email is laid out: its rows when it was built, else the design it starts from, else its kind.
const wireCache = new Map();
export function wireOf(brand, id) {
  if (!brand || !id) return null;
  const key = `${brand}/${id}`;
  const hit = wireCache.get(key);
  if (hit && Date.now() - hit.at < 20000) return hit.v;
  const dir = join(BRANDS_DIR, brand, 'emails', String(id));
  let v = null;
  const build = readJson(join(dir, 'build.json'), null);
  const rows = (build?.rows || []).map((r) => (typeof r === 'string' ? r : r?.name)).filter(Boolean);
  const tpls = readJson(join(BRANDS_DIR, brand, 'templates.json'), null)?.templates || [];
  const own = tpls.find((t) => String(t.email || '') === String(id));
  if (rows.length >= 3) v = { rows: rows.slice(0, 24), exact: true }; // fewer than three is a build still under way
  else {
    const match = readJson(join(dir, 'match.json'), null);
    const from = own || tpls.find((t) => t.nodeId && (t.nodeId === build?.precedent?.nodeId || t.nodeId === match?.chosen?.nodeId || t.id === match?.chosen?.id));
    const task = readJson(join(dir, 'task.json'), null);
    v = { signature: from?.signature || null, kind: from?.category || match?.signals?.category || task?.category || null, length: from?.length || null, rowCount: Number(from?.rows) || null, height: from?.height || null, exact: false };
  }
  if (own?.signature && !v.signature) v.signature = own.signature;
  wireCache.set(key, { at: Date.now(), v });
  return v;
}

// a job named only by its email's id reads as nothing: give it the email's own title
const titleOf = (brand, id) => { if (!brand || !id) return null; const d = join(BRANDS_DIR, brand, 'emails', String(id)); return readJson(join(d, 'status.json'), null)?.title || readJson(join(d, 'task.json'), null)?.name || null; };
const tokensOf = (j) => (j.steps || []).reduce((n, s) => n + (s.tokens?.input || 0) + (s.tokens?.output || 0) + (s.tokens?.cacheRead || 0) + (s.tokens?.cacheWrite || 0), 0);
function jobView(j, typical) {
  const started = Date.parse(j.startedAt || '') || null, ended = Date.parse(j.endedAt || '') || null;
  const steps = (j.steps || []).map((s) => ({ label: s.label, now: s.now || null, status: s.status, agent: s.agent || null, ai: !s.code, ms: s.ms || (s.endedAt && s.startedAt ? Date.parse(s.endedAt) - Date.parse(s.startedAt) : null), startedAt: s.startedAt || null, costUsd: s.costUsd || 0, error: s.error || null }));
  return {
    id: j.id, type: j.type, title: (j.target && String(j.title || '').includes(String(j.target)) && titleOf(j.brand, j.target) ? String(j.title).replace(String(j.target), titleOf(j.brand, j.target)) : j.title) || j.type, brand: j.brand || null, brandName: brandName(j.brand), target: j.target || null, status: j.status, by: j.by || null,
    agent: steps.filter((s) => s.agent).slice(-1)[0]?.agent || AGENT_OF[j.type] || 'studio', model: j.model || null,
    createdAt: j.createdAt, startedAt: j.startedAt || null, endedAt: j.endedAt || null, ms: started && ended ? ended - started : null,
    typicalMs: typical(j.type), costUsd: j.costUsd || steps.reduce((n, s) => n + s.costUsd, 0), tokens: tokensOf(j), steps, error: j.error || null,
    wire: j.brand && j.target && !String(j.target).includes('/') ? wireOf(j.brand, j.target) : null,
  };
}

export function activity() {
  const snap = snapshot();
  const all = loadJobs().jobs || [];
  const turn = turnarounds();
  const typical = (type) => turn.list.find((t) => t.type === type)?.ms || 5 * 60000;
  const now = Date.now();

  const running = snap.current ? [jobView(snap.current, typical)] : [];
  let ahead = running[0] ? Math.max(0, running[0].typicalMs - (now - (Date.parse(running[0].startedAt || running[0].createdAt) || now))) : 0;
  const queue = (snap.queue || []).map((j, n) => { const v = { ...jobView(j, typical), place: n + 1, startsInMs: ahead }; ahead += v.typicalMs; return v; });
  let chats = [];
  try { chats = listChats().filter((c) => c.running).map((c) => ({ id: c.id, title: c.title || 'A question in the chat', updatedAt: c.updatedAt })); } catch {}

  // today, hour by hour (local time), and the last seven days
  const day0 = new Date(); day0.setHours(0, 0, 0, 0);
  const hours = Array.from({ length: 24 }, (_, h) => ({ h, done: 0, failed: 0, costUsd: 0 }));
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(day0); d.setDate(d.getDate() - (6 - i)); return { day: d.toISOString().slice(0, 10), label: d.toLocaleDateString([], { weekday: 'short' }), runs: 0, failed: 0, costUsd: 0, emails: 0 }; });
  const today = { runs: 0, done: 0, failed: 0, stopped: 0, costUsd: 0, tokens: 0, workMs: 0, emails: 0, byType: {} };
  for (const j of all) {
    const end = Date.parse(j.endedAt || '');
    if (!end) continue;
    const d = new Date(end), bucket = new Date(d); bucket.setHours(0, 0, 0, 0);
    const di = 6 - Math.round((day0 - bucket) / 864e5);
    const bad = j.status === 'failed';
    if (days[di]) { days[di].runs++; days[di].costUsd += j.costUsd || 0; if (bad) days[di].failed++; if (['build', 'remix'].includes(j.type) && j.status === 'done') days[di].emails++; }
    if (end < day0.getTime()) continue;
    today.runs++;
    today[j.status === 'done' ? 'done' : bad ? 'failed' : 'stopped']++;
    today.costUsd += j.costUsd || 0;
    today.tokens += tokensOf(j);
    today.workMs += end - (Date.parse(j.startedAt || j.endedAt) || end);
    if (['build', 'remix'].includes(j.type) && j.status === 'done') today.emails++;
    today.byType[j.type] = (today.byType[j.type] || 0) + 1;
    const hb = hours[d.getHours()];
    hb[bad ? 'failed' : 'done']++;
    hb.costUsd += j.costUsd || 0;
  }

  // what waits on the person, most urgent first (a send date that is closest, then the newest)
  let needs = [], totals = {};
  try {
    const home = homeFeed();
    totals = home.totals || {};
    needs = (home.items || []).filter((x) => x.next?.who === 'you')
      .sort((a, b) => String(a.send || '9999').localeCompare(String(b.send || '9999')) || String(b.detectedAt || '').localeCompare(String(a.detectedAt || '')))
      .slice(0, 8)
      .map((x) => ({ kind: x.kind, brand: x.brand || null, brandName: x.brandName || null, id: x.id || null, title: x.title, text: x.next.text, send: x.send || null, source: x.source || null, url: x.url || null, wire: x.kind === 'email' ? wireOf(x.brand, x.id) : null }));
  } catch {}

  // what is being watched, and when each is looked at next
  const sch = schedulerState();
  const last = sch.last || {};
  const boards = Object.entries(last.brands || {}).map(([slug, r]) => ({ slug, name: brandName(slug), open: r.open ?? null, becameReady: r.becameReady || 0, clientApproved: Array.isArray(r.clientApproved) ? r.clientApproved.length : r.clientApproved || 0, handIns: r.handIns || 0, skipped: r.skipped || null, error: r.error || null }));
  let slack = null;
  try { const s = slackState(); slack = { connected: !!s.connected, enabled: !!s.enabled, everyMin: s.everyMin || null, lastCheck: s.lastCheck || null, lastError: s.lastError || null, waiting: s.waiting || 0, channels: (s.channels || []).length }; } catch {}
  const refs = last.references || null;
  const watch = {
    scheduler: { enabled: !!sch.enabled, everyMin: sch.everyMin || null, lastRun: sch.lastRun || null, nextRun: sch.enabled ? sch.nextRun || null : null, busy: schedulerBusy(), queued: (last.queued || []).length },
    boards, slack,
    references: refs ? { error: refs.error || (refs.failed || [])[0] || null, checked: refs.checked ?? null, added: refs.added || 0, busy: !!refs.busy } : null,
  };

  // builds queued together that are on hold (Claude's usage limit, or paused by the person): say so, or the line looks stuck
  let held = [];
  try {
    held = (batches() || []).filter((b) => b && b.state === 'paused').map((b) => ({ id: b.id, name: b.name, reason: b.pauseReason === 'limit' ? 'limit' : 'you', until: b.pausedUntil || null, waiting: all.filter((j) => j.batch === b.id && j.status === 'queued').length })).filter((b) => b.waiting);
  } catch {}

  const recent = all.filter((j) => j.endedAt).slice(-14).reverse().map((j) => jobView(j, typical));
  return { at: new Date().toISOString(), running, queue, held, chats, clearInMs: ahead, watch, today, days, hours, needs, totals, recent, turn: turn.list };
}
