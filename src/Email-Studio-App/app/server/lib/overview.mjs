// Overview: the one screen that says what is pending, what is running right now, and what just happened.
// Read-only and code-only (0 tokens): it folds the Home feed (every email the studio knows, with who it waits on),
// the job queue (live progress) and the batches into one answer for /api/overview.
import { homeFeed } from './home.mjs';
import { batches, emailFiles, snapshot } from './pipeline.mjs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { BRANDS_DIR, STUDIO_DIR } from './paths.mjs';
import { existsSync, readFileSync } from 'node:fs';

const tool = async (name) => import(pathToFileURL(join(STUDIO_DIR, 'tools', `${name}.mjs`)).href);
import { schedulerState } from './scheduler.mjs';
import { loadJobs } from './store.mjs';

const DAY = 864e5;
const readJson = (f) => { try { return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; } catch { return null; } };
// where an email not built yet will start from: a person's pick first, else the matcher's choice (no Figma call here)
const startOf = (slug, id) => {
  const dir = join(BRANDS_DIR, slug, 'emails', id);
  const p = readJson(join(dir, 'pick.json'));
  if (p?.id) return { id: p.id, fileKey: p.fileKey || null, name: p.name, by: 'you' };
  const m = readJson(join(dir, 'match.json'))?.chosen;
  return m?.id ? { id: m.id, fileKey: m.fileKey || null, name: m.name, by: 'matcher', brand: m.brand || slug } : null;
};
// an email a person designed outside the studio (state "designed", no version here): its real frame, found by name in
// the brand's library, so the card shows the design itself and not the layout the matcher would have started it from
const frameOf = (slug, id) => {
  const name = readJson(join(BRANDS_DIR, slug, 'emails', id, 'status.json'))?.precedent;
  if (!name) return null;
  const lib = readJson(join(BRANDS_DIR, slug, 'library.json'));
  const hit = (lib?.emails || []).find((x) => x.name === name);
  const fileKey = hit?.fileKey || lib?.source?.fileKey || readJson(join(BRANDS_DIR, slug, 'brand.json'))?.figma?.fileKey || null;
  return hit?.id && fileKey ? { id: String(hit.id), fileKey, name: hit.name, brand: slug, url: `https://www.figma.com/design/${fileKey}/?node-id=${String(hit.id).replace(/:/g, '-')}` } : null;
};
const today = () => new Date(new Date().toDateString()).getTime();
const daysTo = (d) => (d ? Math.round((Date.parse(`${String(d).slice(0, 10)}T00:00:00`) - today()) / DAY) : null);

// how long a job of this type usually takes, from the last runs that finished (for the progress bar, the buttons that
// say "~18 min" and the turnarounds list). The median of the last 12: one stuck run doesn't skew it.
const FALLBACK_MS = { build: 18 * 60000, remix: 12 * 60000, review: 4 * 60000, fit: 2 * 60000, plan: 6 * 60000, learn: 15 * 60000 };
const TURN = [['build', 'Build a design'], ['remix', 'New version'], ['review', 'Check the copy'], ['fit', 'Fit a brief'], ['plan', 'Plan a week'], ['learn', 'Learn a brand']];
function samples() {
  const per = {};
  for (const j of loadJobs().jobs || []) {
    if (j.status !== 'done' || !j.startedAt || !j.endedAt || j.result?.skipped) continue;
    const ms = Date.parse(j.endedAt) - Date.parse(j.startedAt);
    if (ms < 5000 && FALLBACK_MS[j.type]) continue; // a run that did nothing (skipped, already built) is not how long the work takes
    (per[j.type] ||= []).push(ms);
  }
  for (const t of Object.keys(per)) per[t] = per[t].slice(-12).sort((a, b) => a - b);
  return per;
}
function typicalMs() {
  const out = {};
  for (const [t, xs] of Object.entries(samples())) out[t] = xs[Math.floor(xs.length / 2)];
  return out;
}
// the same numbers as a list a person can read: what each action takes here, and whether that is measured or a guess
export function turnarounds() {
  const per = samples();
  const snap = snapshot();
  const list = TURN.map(([type, label]) => { const xs = per[type] || []; return { type, label, ms: xs.length ? xs[Math.floor(xs.length / 2)] : FALLBACK_MS[type], runs: xs.length, fastest: xs[0] || null, slowest: xs[xs.length - 1] || null }; });
  const est = (j) => list.find((t) => t.type === j.type)?.ms || 5 * 60000;
  const cur = snap.current, queue = snap.queue || [];
  const left = cur ? Math.max(0, est(cur) - (Date.now() - Date.parse(cur.startedAt || cur.createdAt))) : 0;
  return { list, running: cur ? { type: cur.type, title: cur.title, startedAt: cur.startedAt || cur.createdAt, typicalMs: est(cur) } : null, queued: queue.length, clearInMs: left + queue.reduce((n, j) => n + est(j), 0) };
}

// who made the version on the table: a designer who handed it in, a frame that was already in Figma, or the studio
// (Claude). The review says it before anything else: a person's work and a generated one are read differently.
function makerOf(slug, id, x) {
  if (!x.version && x.state === 'designed') return { by: 'figma', name: null, at: null, copy: null }; // designed by hand, outside the studio
  if (!x.version && x.state !== 'hand-in') return null;
  const st = readJson(join(BRANDS_DIR, slug, 'emails', id, 'status.json')) || {};
  const vs = st.versions || [];
  const last = vs.find((v) => v.v === st.version) || vs[vs.length - 1] || null;
  const byHand = last ? last.job === 'adopt' || /^designer/i.test(String(last.from || '')) : !!st.handIn;
  const copy = st.copyVerdict && (!st.copyVersion || st.copyVersion === st.version) ? st.copyVerdict : null;
  if (st.handIn && byHand) return { by: 'designer', name: st.handIn.designer || null, round: st.handIn.round || 1, at: st.handIn.at || last?.at || null, copy };
  if (byHand || (st.adopted && vs.length <= 1)) return { by: 'figma', name: typeof st.adopted === 'string' ? st.adopted : null, at: last?.at || null, copy };
  return { by: 'studio', job: last?.job || 'build', at: last?.at || null, onHandIn: !!st.handIn, copy };
}

// the bucket each email sits in, in the order an email moves through the studio
const STAGES = [
  ['brief', 'Brief needs something', 'Waiting on the client or missing copy'],
  ['ready', 'Ready to design', 'The brief reads clean: one click builds it'],
  ['working', 'Designing now', 'Building, queued or with a designer'],
  ['review', 'Needs your review', 'Built and checked: your call'],
  ['approved', 'Approved', 'Done this week'],
];
function stageOf(x) {
  if (x.state === 'approved' || x.next.who === 'done') return 'approved';
  if (x.next.who === 'you') return 'review';
  if (x.next.who === 'client') return 'brief';
  if (x.next.who === 'designer' || ['building', 'queued'].includes(x.state)) return 'working';
  return 'ready';
}

// the six steps every email goes through (the studio's process, per email), and where this one is in them.
// States: done · now (yours to do) · wait (on the client or a designer) · live (Claude is on it) · bad (bounced) · todo.
export const STEPS = [['brief', 'Brief'], ['copy', 'Copy'], ['layout', 'Layout'], ['design', 'Design'], ['review', 'Review'], ['deliver', 'Deliver']];
function trackOf(e) {
  const built = e.version > 0, ap = e.stage === 'approved', live = !!e.live;
  const s = {};
  s.brief = e.stage === 'brief' ? 'wait' : 'done';
  s.copy = e.stage === 'brief' ? 'todo' : built && !ap && /bounced/i.test(e.next?.text || '') ? 'bad' : 'done';
  s.layout = built || ap || live ? 'done' : e.stage === 'brief' ? 'todo' : e.start?.by === 'you' ? 'done' : 'now';
  s.design = live ? 'live' : ap || built ? 'done' : e.stage === 'working' ? 'wait' : e.stage === 'ready' && s.layout === 'done' ? 'now' : 'todo';
  s.review = ap ? 'done' : e.stage === 'review' && !live ? 'now' : 'todo';
  s.deliver = ap ? 'done' : 'todo';
  const step = ap ? 'deliver' : live || e.stage === 'working' ? 'design' : e.stage === 'brief' ? 'brief' : e.stage === 'review' ? 'review' : s.layout === 'now' ? 'layout' : 'design';
  return { step, states: STEPS.map(([k]) => s[k]) };
}

// the one thing to do next on an email, as a button the page can run
function actionOf(x, stage, live) {
  if (live) return { kind: 'watch', label: live.state === 'running' ? 'Watch' : 'Queued' };
  if (stage === 'review') return { kind: 'review', label: 'Review' };
  if (stage === 'ready') return { kind: 'build', label: 'Build' };
  if (stage === 'brief') return { kind: 'brief', label: x.url ? 'Open brief' : 'See why' };
  return { kind: 'open', label: 'Open' };
}

export function overview() {
  const home = homeFeed();
  const snap = snapshot();
  const typical = typicalMs();
  const now = Date.now();
  const cur = snap.current;
  const queue = snap.queue || [];

  const liveOf = (x) => {
    if (cur && cur.brand === x.brand && cur.target === x.id) return { state: 'running' };
    const i = queue.findIndex((j) => j.brand === x.brand && j.target === x.id);
    return i >= 0 ? { state: 'queued', ahead: i + (cur ? 1 : 0) } : null;
  };

  const emails = home.items.filter((x) => x.kind === 'email').map((x) => {
    const stage = stageOf(x);
    const live = liveOf(x);
    const byHand = !x.version && x.state === 'designed';
    const frame = byHand ? frameOf(x.brand, x.id) : null;
    // a store variant with no name of its own takes the name of the email it is the store version of
    const twin = x.title === x.id && /-store$/.test(x.id) ? home.items.find((y) => y.kind === 'email' && y.brand === x.brand && y.id === x.id.replace(/-store$/, '')) : null;
    return {
      brand: x.brand, brandName: x.brandName, id: x.id, title: twin?.title && twin.title !== twin.id ? `${twin.title} (Store)` : x.title, state: x.state, stage, next: x.next,
      send: x.send, inDays: daysTo(x.send), version: x.version || 0, thumb: x.thumb || null, figmaUrl: x.figmaUrl || frame?.url || null, frame,
      url: x.url || null, source: x.source, lastAt: x.lastAt, live, action: actionOf(x, stage, live),
      // a picture for every card: the render of the version, the Figma thumb, or the layout it starts from
      img: x.version ? `/render/${x.brand}/${x.id}/v${x.version}.jpg` : null,
      imgFallback: x.thumb ? `/thumbs/${x.brand}/${String(x.thumb).split('/').pop()}` : null,
      start: !x.version && !byHand && stage !== 'approved' ? startOf(x.brand, x.id) : null,
      maker: makerOf(x.brand, x.id, x),
    };
  }).map((e) => ({ ...e, track: trackOf(e) }));
  const week = now - 7 * DAY;
  const pending = emails.filter((e) => e.stage !== 'approved');
  const approvedWeek = emails.filter((e) => e.stage === 'approved' && Date.parse(e.lastAt || 0) > week);

  // the pipeline: how many emails sit in each stage (approved = this week only)
  const stages = STAGES.map(([key, label, hint]) => ({ key, label, hint, n: key === 'approved' ? approvedWeek.length : pending.filter((e) => e.stage === key).length }));

  // what to do first: your reviews, then what's ready, then what sends soonest; late sends float to the top
  const RANK = { review: 0, ready: 1, brief: 2, working: 3 };
  const urgency = (e) => (e.inDays === null ? 99 : e.inDays < 0 ? -1 : e.inDays);
  const todo = pending.slice().sort((a, b) => {
    const late = (e) => (e.inDays !== null && e.inDays <= 2 ? 0 : 1);
    return late(a) - late(b) || RANK[a.stage] - RANK[b.stage] || urgency(a) - urgency(b) || String(b.lastAt).localeCompare(String(a.lastAt));
  });

  // per brand: what each one still has open, so a busy brand stands out
  const brands = new Map();
  for (const e of pending) {
    const b = brands.get(e.brand) || { slug: e.brand, name: e.brandName, open: 0, review: 0, brief: 0, late: 0, next: null };
    b.open++;
    if (e.stage === 'review') b.review++;
    if (e.stage === 'brief') b.brief++;
    if (e.inDays !== null && e.inDays < 0) b.late++;
    if (e.inDays !== null && (b.next === null || (e.inDays >= 0 && e.inDays < b.next))) b.next = e.inDays;
    brands.set(e.brand, b);
  }

  // the next 14 days, one column per day, so a crowded day is visible at a glance
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(today() + i * DAY);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const on = emails.filter((e) => String(e.send || '').slice(0, 10) === iso);
    return { iso, n: on.length, done: on.filter((e) => e.stage === 'approved').length, review: on.filter((e) => e.stage === 'review').length };
  });

  // live: the job running now with a progress estimate, what waits behind it, and the batches still going
  const est = (j) => typical[j.type] || FALLBACK_MS[j.type] || 5 * 60000;
  const running = cur ? (() => {
    const started = Date.parse(cur.startedAt || cur.createdAt);
    const elapsed = now - started;
    const steps = (cur.steps || []).map((s) => ({ label: s.label, status: s.status, now: s.status === 'running' ? s.now || null : null, agent: s.agent || null }));
    return {
      id: cur.id, type: cur.type, title: cur.title, brand: cur.brand, target: cur.target, startedAt: cur.startedAt || cur.createdAt,
      typicalMs: est(cur), progress: Math.min(0.95, elapsed / est(cur)), steps, now: steps.slice(-1)[0]?.now || steps.slice(-1)[0]?.label || 'Starting',
      costUsd: cur.costUsd || 0,
    };
  })() : null;
  let wait = running ? Math.max(0, running.typicalMs - (now - Date.parse(running.startedAt))) : 0;
  const waiting = queue.slice(0, 8).map((j) => {
    const startsIn = wait;
    wait += est(j);
    return { id: j.id, type: j.type, title: j.title, brand: j.brand, target: j.target, startsInMs: startsIn };
  });
  const activeBatches = (batches() || []).filter((b) => b && ['running', 'paused', 'stopping'].includes(b.state) && (b.counts.queued || b.counts.building || b.counts.checking))
    .slice(0, 4)
    .map((b) => ({ id: b.id, name: b.name, state: b.state, counts: b.counts, etaMin: b.etaMin, pausedUntil: b.pausedUntil || null }));

  // what just happened: finished and failed runs, newest first
  const recent = (snap.recent || []).filter((j) => ['done', 'failed', 'stopped'].includes(j.status)).slice(0, 14).map((j) => ({
    id: j.id, type: j.type, title: j.title, brand: j.brand, target: j.target, status: j.status, at: j.endedAt || j.createdAt,
    ms: j.startedAt && j.endedAt ? Date.parse(j.endedAt) - Date.parse(j.startedAt) : null, costUsd: j.costUsd || 0,
    note: j.status === 'failed' ? String(j.error || '').slice(0, 160) : j.result?.summary ? String(j.result.summary).slice(0, 160) : null,
    verdict: j.result?.verdict || null,
  }));

  const done24 = (snap.recent || []).filter((j) => j.status === 'done' && Date.parse(j.endedAt || 0) > now - DAY);
  return {
    at: new Date().toISOString(),
    totals: {
      pending: pending.length,
      review: pending.filter((e) => e.stage === 'review').length,
      ready: pending.filter((e) => e.stage === 'ready').length,
      brief: pending.filter((e) => e.stage === 'brief').length,
      late: pending.filter((e) => e.inDays !== null && e.inDays < 0).length,
      soon: pending.filter((e) => e.inDays !== null && e.inDays >= 0 && e.inDays <= 2).length,
      approvedWeek: approvedWeek.length,
      // how long the oldest design has waited on you (hours): the number that says the desk is backing up
      reviewOldestH: (() => { const t = pending.filter((e) => e.stage === 'review').map((e) => Date.parse(e.lastAt || 0)).filter(Boolean); return t.length ? Math.round((now - Math.min(...t)) / 36e5) : null; })(),
      building: pending.filter((e) => e.stage === 'working').length,
      ran24: done24.length,
      spent24: Math.round(done24.reduce((n, j) => n + (j.costUsd || 0), 0) * 100) / 100,
    },
    stages,
    todo: todo.slice(0, 60),
    approved: approvedWeek.sort((a, b) => String(b.lastAt).localeCompare(String(a.lastAt))).slice(0, 12),
    brands: [...brands.values()].sort((a, b) => b.late - a.late || b.review - a.review || b.open - a.open),
    days,
    live: { running, waiting, queued: queue.length, batches: activeBatches },
    turn: Object.fromEntries(TURN.map(([t]) => [t, typical[t] || FALLBACK_MS[t]])),
    recent,
    scheduler: (() => { try { const s = schedulerState(); return { enabled: !!s.enabled, everyMin: s.everyMin, lastRun: s.lastRun || null, nextAt: s.nextRun || null }; } catch { return null; } })(),
  };
}

// ---- focus: the one email in the checklist, with what the Bouncer suggests and what one click can do ---------------------------
// Same rules as the Reviewer tab (gui/flow.js): open calls on this version, the suggested call for each, and why Approve is locked.
export async function focus(slug, id) {
  const f = await emailFiles(slug, id);
  const st = f.status || {};
  const v = st.version || 0;
  const decided = (f.decisions || []).filter((d) => d.version === v);
  const isDecided = (x) => decided.some((d) => d.finding && d.finding.title === x.title && (d.finding.design || '') === (x.design || ''));
  const fx = (f.review?.findings || []).filter((x) => x.sev !== 'INFO');
  const extra = [
    ...((f.assets?.assets || []).filter((a) => !a.file).map((a) => ({ sev: 'MEDIUM', title: `Asset not downloaded: ${a.name}` }))),
    ...((f.assets?.assets || []).filter((a) => a.ai).map((a) => ({ sev: 'MEDIUM', title: `AI-generated file: ${a.name}`, why: 'Needs the client’s OK before it can be used.' }))),
    ...(st.blockers || []).map((b) => ({ sev: 'HIGH', title: b })),
  ];
  const open = [...fx, ...extra].filter((x) => !isDecided(x)).map((x) => ({
    title: x.title, sev: x.sev, design: x.design || '', brief: x.brief || '', units: x.units || [],
    call: x.suggest?.call || null, why: x.suggest?.why || x.why || null, seenIn: (x.suggest?.seenIn || []).length,
  }));
  const openFix = (f.decisions || []).filter((d) => !d.sent && ['fix', 'pin'].includes(d.call) && d.version === v).length;
  const blocking = fx.filter((x) => x.sev === 'HIGH');
  const leftAll = blocking.length && blocking.every((x) => decided.some((d) => d.call === 'leave' && d.finding?.title === x.title && (d.finding?.design || '') === (x.design || '')));
  const bounce = st.copyVerdict === 'BOUNCE' && (!st.copyVersion || st.copyVersion === v) && !leftAll;
  const approveLock = !v ? 'Nothing built yet.' : st.state === 'approved' ? 'Already approved.' : bounce ? 'The Bouncer bounced this version: fix the lines or leave them as is first.' : openFix ? `${openFix} Fix it call${openFix > 1 ? 's are' : ' is'} open: run them first.` : null;
  const leave = open.filter((x) => x.call === 'leave');
  const fix = open.filter((x) => x.call === 'fix');
  const yours = open.filter((x) => !x.call);
  // the few lines that say how to get this one off your desk fastest
  const tips = [];
  if (leave.length) tips.push({ tone: 'ok', text: `${leave.length} line${leave.length > 1 ? 's are' : ' is'} brand standard (in 3+ other emails): leave ${leave.length > 1 ? 'them' : 'it'}.` });
  if (fix.length) tips.push({ tone: 'warn', text: `${fix.length} line${fix.length > 1 ? 's' : ''} not in the brief: ${fix.some((x) => x.seenIn) ? 'left over from the precedent' : 'someone added it'}, take ${fix.length > 1 ? 'them' : 'it'} out.` });
  if (yours.length) tips.push({ tone: 'plain', text: `${yours.length} call${yours.length > 1 ? 's' : ''} only you can make: ${yours[0].title}${yours.length > 1 ? '…' : ''}` });
  if (openFix) tips.push({ tone: 'info', text: `${openFix} fix${openFix > 1 ? 'es' : ''} marked: run ${openFix > 1 ? 'them' : 'it'} and v${v + 1} comes back checked.` });
  if (!open.length && !openFix && !approveLock) tips.push({ tone: 'ok', text: st.copyVerdict ? `Copy ${String(st.copyVerdict).toLowerCase().replace(/_/g, ' ')} and nothing open: it can go.` : 'Nothing open: it can go.' });
  return { brand: slug, id, version: v, state: st.state || null, copyVerdict: st.copyVerdict || null, figmaUrl: st.figmaUrl || null, handIn: !!st.handIn, open, counts: { leave: leave.length, fix: fix.length, yours: yours.length }, openFix, approveLock, tips, made: decided.map((d) => ({ n: d.n, call: d.call, title: d.finding?.title || String(d.note || '').slice(0, 80), sent: !!d.sent })) };
}

// ---- review: everything the reviewer shows for one email, in one answer (code only, 0 tokens) -------------------------------
export async function review(slug, id) {
  if (!/^[a-z0-9-]{1,80}$/.test(String(slug || '')) || !/^[A-Za-z0-9_.-]{1,80}$/.test(String(id || '')) || String(id).includes('..')) throw new Error('No such email.');
  const ov = overview();
  const e = [...ov.todo, ...(ov.approved || [])].find((x) => x.brand === slug && x.id === id);
  if (!e) throw new Error('No such email.');
  const st = readJson(join(BRANDS_DIR, slug, 'emails', id, 'status.json')) || {};
  const versions = (st.versions || []).map((v) => ({ v: v.v, at: v.at || null, job: v.job || null, verdict: v.verdict || null })).filter((v) => v.v > 0).sort((a, b) => a.v - b.v);
  if (e.version && !versions.some((v) => v.v === e.version)) versions.push({ v: e.version, at: null, job: null, verdict: null });
  const fo = e.version ? await focus(slug, id) : null;
  return {
    brand: slug, id, title: e.title, brandName: e.brandName, stage: e.stage, send: e.send, inDays: e.inDays, live: e.live, maker: e.maker, url: e.url,
    version: e.version, versions, img: e.img, imgFallback: e.imgFallback, figmaUrl: e.figmaUrl, summary: st.summary ? String(st.summary).slice(0, 400) : null,
    review: fo, turn: ov.turn,
  };
}

// ---- option: one ready brief and the layouts the matcher would start it from (code only, 0 tokens) -------------------------
export async function option(skip = 0) {
  const ready = overview().todo.filter((e) => e.stage === 'ready' && !e.live);
  if (!ready.length) return { total: 0, email: null };
  const i = ((skip % ready.length) + ready.length) % ready.length;
  const e = ready[i];
  let m = null;
  try { m = (await tool('layouts')).match(e.brand, e.id, { limit: 3 }); } catch (err) { m = { error: String(err.message || err) }; }
  return { total: ready.length, index: i, email: e, signals: m?.signals || null, pool: m?.pool || 0, chosen: m?.chosen || null, candidates: m?.candidates || [], error: m?.error || null };
}


// ---- task: one email's whole process, step by step (code only, 0 tokens) ------------------------------------------------------
// What the home page shows for the task in focus: what the brief says and still needs, where the copy stands, the layouts
// it can start from, the build, the review's open calls, and the hand-off. Each step reads the studio's own files.
export async function task(slug, id) {
  if (!/^[a-z0-9-]{1,80}$/.test(String(slug || '')) || !/^[A-Za-z0-9_.-]{1,80}$/.test(String(id || '')) || String(id).includes('..')) throw new Error('No such email.');
  const ov = overview();
  const e = [...ov.todo, ...(ov.approved || [])].find((x) => x.brand === slug && x.id === id);
  if (!e) throw new Error('No such email.');
  const dir = join(BRANDS_DIR, slug, 'emails', id);
  const t = { ...((readJson(join(BRANDS_DIR, slug, 'board.json'))?.tasks || []).find((x) => x.id === id) || {}), ...(readJson(join(dir, 'task.json')) || {}) };
  const st = readJson(join(dir, 'status.json')) || {};
  const flags = (t.flags || []).map(String);
  const isCopy = (f) => /subject|preview|copy|headline|cta|text|wording/i.test(f);
  let layouts = null;
  if (!e.version && e.state !== 'designed') { try { layouts = (await tool('layouts')).match(slug, id, { limit: 4 }); } catch (err) { layouts = { error: String(err.message || err), candidates: [] }; } }
  const pick = readJson(join(dir, 'pick.json'));
  const used = readJson(join(dir, 'match.json'))?.chosen || null;
  let review = null;
  if (e.version) { try { review = await focus(slug, id); } catch {} }
  const lite = (c) => c && { id: c.id, fileKey: c.fileKey || null, name: c.name, brand: c.brand || slug, thumb: c.thumb || null, why: (c.why || []).slice(0, 3), score: c.score ?? null };
  return {
    ...e,
    brief: {
      status: t.status || null, subject: t.subject || null, preview: t.preview || null, kind: t.kind || null, products: t.products || 0, template: t.template || null,
      source: e.source || null, flags: flags.filter((f) => !isCopy(f)), docs: (t.docs || []).filter((d) => d.error).map((d) => String(d.error).slice(0, 200)), fitted: !!t.fitted,
    },
    copy: {
      subject: t.subject || null, preview: t.preview || null, missing: flags.filter(isCopy),
      verdict: st.copyVerdict || null, checkedVersion: st.copyVersion || (st.copyVerdict ? e.version : null), stale: !!(st.copyVerdict && st.copyVersion && st.copyVersion !== e.version),
    },
    layout: {
      // the layout the home page already names (a person's pick, else what the matcher stored) is the chosen one here too
      picked: pick?.id ? lite(pick) : null, chosen: lite(e.start && ((layouts?.candidates || []).find((c) => c.id === e.start.id) || e.start)) || lite(layouts?.chosen) || lite(used),
      candidates: (() => { const c = (layouts?.candidates || []).map(lite); const s0 = e.start && !c.some((x) => x.id === e.start.id) ? [lite(e.start)] : []; return [...s0, ...c].slice(0, 4); })(), pool: layouts?.pool || 0,
      kind: layouts?.signals?.category || null, error: layouts?.error || null,
    },
    review,
    checks: st.verdict || null,
  };
}
