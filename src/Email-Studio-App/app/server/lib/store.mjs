// Settings, job history, reviews and connection tokens: small JSON files in studio/data and studio/secrets.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DATA_DIR, SECRETS_DIR } from './paths.mjs';

export function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}
export function writeJson(file, data, mode) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', mode ? { mode } : undefined);
  renameSync(tmp, file);
  if (mode) try { chmodSync(file, mode); } catch {}
}

// ---- settings ---------------------------------------------------------------------------------
export const JOB_TYPES = ['library', 'extract', 'learn', 'plan', 'suggest', 'build', 'remix', 'review', 'approve', 'ping', 'ask', 'fit', 'reftag', 'present', 'refdossier'];
export const DEFAULT_SETTINGS = {
  setupDone: false,
  reviewer: '',
  // review: you approve the week plan before anything is built. autopilot: ready briefs are built as soon as they're planned.
  mode: 'review',
  models: { extract: 'sonnet', learn: 'sonnet', plan: 'sonnet', suggest: 'sonnet', build: 'opus', remix: 'opus', review: 'sonnet', approve: 'sonnet', ping: 'haiku', ask: 'sonnet', fit: 'sonnet', reftag: 'sonnet', present: 'sonnet', refdossier: 'sonnet', help: 'haiku' },
  effort: { extract: 'medium', learn: 'medium', plan: 'medium', suggest: 'low', build: 'high', remix: 'high', review: 'medium', approve: 'low', ping: 'low', ask: 'medium', fit: 'low', reftag: 'low', present: 'medium', refdossier: 'low' },
  budgetUsd: { extract: 8, learn: 6, plan: 3, suggest: 1, build: 10, remix: 6, review: 3, approve: 1, ping: 0.5, ask: 3, fit: 2, reftag: 2, present: 5, refdossier: 3 },
  timeoutMin: { extract: 60, learn: 45, plan: 30, suggest: 10, build: 60, remix: 45, review: 25, approve: 15, ping: 5, ask: 20, fit: 15, reftag: 15, present: 30, refdossier: 20 },
  fixRounds: 1,
  // the reviewer checks the copy and reads every client comment after each build and new version
  autoReview: true,
  automation: {
    enabled: false, // check the boards on a timer (no AI unless there's work)
    everyMin: 15,
    autoPlan: true, // a brief that becomes ready is added to its week's plan
    autoBuild: false, // ...and built right away (autopilot only)
    weekly: { enabled: false, day: 5, hour: 10 }, // plan next week every Friday 10:00
  },
  notifications: true,
};

const SETTINGS = () => join(DATA_DIR, 'settings.json');

function merge(base, patch) {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch || {})) out[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' ? merge(base[k], v) : v;
  return out;
}
export function loadSettings() {
  return merge(DEFAULT_SETTINGS, readJson(SETTINGS(), {}));
}
export function saveSettings(patch) {
  const next = merge(loadSettings(), patch);
  next.automation.everyMin = Math.max(5, Math.min(240, Number(next.automation.everyMin) || 15));
  next.fixRounds = Math.max(0, Math.min(3, Number(next.fixRounds) || 0));
  if (!['review', 'autopilot'].includes(next.mode)) next.mode = 'review';
  writeJson(SETTINGS(), next);
  return next;
}

// ---- jobs history ------------------------------------------------------------------------------
const JOBS = () => join(DATA_DIR, 'jobs.json');
let jobsCache = null;
export function loadJobs() {
  if (!jobsCache) jobsCache = readJson(JOBS(), { jobs: [] });
  return jobsCache;
}
export function saveJobs() {
  const j = loadJobs();
  if (j.jobs.length > 2000) j.jobs = j.jobs.slice(-2000);
  // the running job carries its AbortController: never write that to disk
  writeJson(JOBS(), { jobs: j.jobs.map(({ controller, ...rest }) => rest) });
}

export function metrics() {
  const jobs = loadJobs().jobs.filter((j) => j.endedAt);
  const by = {};
  for (const j of jobs) {
    const m = (by[j.type] ||= { type: j.type, count: 0, done: 0, failed: 0, costUsd: 0, ms: 0, tokensIn: 0, tokensOut: 0 });
    m.count++;
    if (j.status === 'done') m.done++;
    if (j.status === 'failed') m.failed++;
    m.costUsd += j.costUsd || 0;
    m.ms += Date.parse(j.endedAt) - Date.parse(j.startedAt || j.endedAt);
    for (const s of j.steps || []) {
      m.tokensIn += (s.tokens?.input || 0) + (s.tokens?.cacheRead || 0) + (s.tokens?.cacheWrite || 0);
      m.tokensOut += s.tokens?.output || 0;
    }
  }
  const week = {};
  for (const j of jobs) {
    const d = new Date(j.endedAt);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const k = d.toISOString().slice(0, 10);
    const w = (week[k] ||= { week: k, jobs: 0, emails: 0, costUsd: 0 });
    w.jobs++;
    if (['build', 'remix'].includes(j.type) && j.status === 'done') w.emails++;
    w.costUsd += j.costUsd || 0;
  }
  return { byType: Object.values(by), byWeek: Object.values(week).sort((a, b) => b.week.localeCompare(a.week)).slice(0, 12), total: jobs.reduce((s, j) => s + (j.costUsd || 0), 0) };
}

// ---- reviews (a person's decisions in the app) ------------------------------------------------------------
const REVIEWS = () => join(DATA_DIR, 'reviews.json');
export function loadReviews() {
  return readJson(REVIEWS(), {});
}
export function saveReview(key, review) {
  const all = loadReviews();
  (all[key] ||= []).push(review);
  writeJson(REVIEWS(), all);
  return all[key];
}

// ---- connection tokens (studio/secrets, 0600, agents are denied reading it) --------------------------------
const SECRETS = () => join(SECRETS_DIR, 'connections.json');
export const TOOLS = ['asana', 'clickup', 'monday', 'figma', 'slack', 'klaviyo', 'apify'];
export function loadSecrets() {
  return readJson(SECRETS(), {});
}
export function setSecret(tool, data) {
  if (!TOOLS.includes(tool)) throw new Error(`Unknown connection ${tool}`);
  const all = loadSecrets();
  if (data) all[tool] = { ...data, savedAt: new Date().toISOString() };
  else delete all[tool];
  writeJson(SECRETS(), all, 0o600);
}
export function tokenOf(tool) {
  return loadSecrets()?.[tool]?.token || null;
}
// what the GUI may see: never the token itself
export function publicConnections() {
  const s = loadSecrets();
  return Object.fromEntries(TOOLS.map((t) => [t, s[t]?.token ? { set: true, last4: s[t].token.slice(-4), name: s[t].name || null, email: s[t].email || null, savedAt: s[t].savedAt } : { set: false }]));
}

export const exists = existsSync;
