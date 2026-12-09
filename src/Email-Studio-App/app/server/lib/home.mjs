// Home: every request the studio caught (board tasks, Slack messages, briefs added by hand) and what it ran for each,
// newest first. Read-only: it only reads the studio's own files, so it costs nothing and changes nothing.
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BRANDS_DIR, brandSlugs } from './paths.mjs';
import { listEmails } from './pipeline.mjs';
import { loadJobs, readJson } from './store.mjs';
import { inbox } from './slack.mjs';

const SOURCE = { clickup: 'ClickUp', asana: 'Asana', monday: 'Monday', doc: 'A doc link', text: 'Pasted text' };
const born = (p) => {
  try {
    const s = statSync(p);
    return (s.birthtimeMs ? s.birthtime : s.mtime).toISOString();
  } catch {
    return null;
  }
};
const latest = (...xs) => xs.filter(Boolean).sort().slice(-1)[0] || null;
const costOf = (j) => (j.steps || []).reduce((n, s) => n + (s.costUsd || 0), 0);

// the steps the studio executed for one email, in order, from its own record (jobs are pruned; the record is not)
function stepsOf(e, task, jobs) {
  const out = [];
  if (task.readiness) out.push({ label: task.readiness === 'ready' ? 'Brief read: ready' : `Brief read: ${task.readiness}`, tone: task.readiness === 'ready' ? 'ok' : 'warn', note: (task.flags || []).slice(0, 2).join(' · ') || null });
  if (e.match?.chosen) out.push({ label: 'Layout picked', tone: 'ok', note: e.match.chosen.name });
  for (const v of e.versions || []) out.push({ label: `Built v${v.v}`, at: v.at, tone: v.verdict === 'READY' ? 'ok' : 'warn', note: v.verdict ? `Checks: ${v.verdict.toLowerCase()}` : null, link: v.figmaUrl || null });
  if (e.copyVerdict) out.push({ label: `Copy checked v${e.copyVersion || e.version || 1}`, at: e.reviewedAt || null, tone: e.copyVerdict === 'ADMIT' ? 'ok' : e.copyVerdict === 'BOUNCE' ? 'bad' : 'warn', note: e.copyVerdict === 'ADMIT' ? 'on brief' : e.copyVerdict === 'BOUNCE' ? `${e.copyBlocking || 0} blocking` : 'small patches' });
  if (e.state === 'approved') out.push({ label: 'Approved', at: e.approvedAt || e.updatedAt, tone: 'ok' });
  const known = new Set(out.map((s) => s.at).filter(Boolean));
  for (const j of jobs) if (j.status === 'failed' || j.status === 'stopped') out.push({ label: `${j.title} ${j.status}`, at: j.endedAt || j.createdAt, tone: 'bad', note: (j.error || '').slice(0, 140) || null });
  else if (j.status === 'done' && !known.has(j.endedAt) && !/^(Build|New version|Check copy)/.test(j.title || '')) out.push({ label: j.title, at: j.endedAt, tone: 'ok' });
  return out;
}

// what the email is waiting on now, in plain words
function nextOf(e) {
  if (e.state === 'approved') return { who: 'done', text: 'Approved' };
  if (e.state === 'blocked') return { who: 'client', text: e.error || 'The brief is missing something' };
  if (e.state === 'building' || e.state === 'queued') return { who: 'studio', text: e.state === 'building' ? 'Building now' : 'In the queue' };
  if (e.state === 'with-designer') return { who: 'designer', text: 'With the designer' };
  if (e.state === 'in-review' || e.state === 'designed' || e.state === 'hand-in') return { who: 'you', text: e.copyVerdict === 'BOUNCE' ? 'Copy bounced: review it' : 'Ready for your review' };
  if (e.state === 'planned') return { who: 'studio', text: 'Planned, not built yet' };
  return { who: 'studio', text: 'Caught, not started' };
}

export function homeFeed() {
  const jobs = loadJobs().jobs || [];
  const items = [];
  let slackAll = [];
  try {
    slackAll = inbox({ all: true });
  } catch {}
  const fromSlack = new Map(slackAll.flatMap((x) => (x.briefs || []).map((id) => [id, x])));
  for (const slug of brandSlugs()) {
    const brandName = readJson(join(BRANDS_DIR, slug, 'brand.json'), {})?.name || slug;
    const board = new Map(((readJson(join(BRANDS_DIR, slug, 'board.json'), {}) || {}).tasks || []).map((t) => [t.id, t]));
    const built = new Set();
    for (const e of listEmails(slug)) {
      built.add(e.id);
      const dir = join(BRANDS_DIR, slug, 'emails', e.id);
      const task = { ...(board.get(e.id) || {}), ...(readJson(join(dir, 'task.json'), {}) || {}) };
      const mine = jobs.filter((j) => j.brand === slug && j.target === e.id).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
      const detectedAt = board.get(e.id)?.firstSeen || born(existsSync(join(dir, 'task.json')) ? join(dir, 'task.json') : dir);
      const sl = fromSlack.get(e.id);
      const steps = stepsOf(e, task, mine);
      if (sl) steps.unshift({ label: sl.auto ? 'Brief made automatically' : 'Brief made from Slack', at: sl.doneAt, tone: 'ok' });
      items.push({
        kind: 'email',
        brand: slug,
        brandName,
        id: e.id,
        title: e.title || task.name || e.id,
        source: sl || /From Slack:/.test(task.notes || '') ? 'Slack' : SOURCE[task.tool] || 'Added by hand',
        sourceNote: sl ? `${sl.userName} in #${sl.channelName}` : null,
        url: sl?.link || task.url || null,
        detectedAt,
        lastAt: latest(detectedAt, e.updatedAt, ...steps.map((s) => s.at)),
        send: e.send || task.send || task.due || null,
        state: e.state || 'new',
        version: e.version || 0,
        thumb: e.thumb || null,
        figmaUrl: e.figmaUrl || null,
        summary: e.summary ? String(e.summary).slice(0, 400) : null,
        cost: Math.round(mine.reduce((n, j) => n + costOf(j), 0) * 100) / 100,
        steps,
        next: nextOf(e),
      });
    }
    // caught on the board, not built yet (tasks a designer already did by hand, outside the studio, are left out)
    for (const t of board.values()) {
      if (built.has(t.id) || t.phase === 'approved' || t.state === 'designed') continue;
      const sl = fromSlack.get(t.id);
      const flags = (t.flags || []).slice(0, 2).join(' · ') || null;
      items.push({
        kind: 'email',
        brand: slug,
        brandName,
        id: t.id,
        title: t.name || t.id,
        source: sl ? 'Slack' : SOURCE[t.tool] || 'Added by hand',
        sourceNote: sl ? `${sl.userName} in #${sl.channelName}` : null,
        url: sl?.link || t.url || null,
        detectedAt: t.firstSeen || null,
        lastAt: t.firstSeen || t.modifiedAt || null,
        send: t.send || t.due || null,
        state: t.state || 'new',
        version: 0,
        steps: [...(sl ? [{ label: sl.auto ? 'Brief made automatically' : 'Brief made from Slack', at: sl.doneAt, tone: 'ok' }] : []), { label: t.state === 'ready' ? 'Brief read: ready' : t.state === 'missing' ? 'Brief read: something is missing' : 'Brief read: waiting on the client', tone: t.state === 'ready' ? 'ok' : 'warn', note: flags }],
        next: t.state === 'ready' ? { who: 'studio', text: 'Ready to build' } : { who: 'client', text: t.state === 'missing' ? flags || 'The brief is missing something' : 'Waiting on the client' },
      });
    }
  }
  // Slack messages not turned into anything yet (the ones that were are already above, as emails or feedback)
  const slack = slackAll.filter((x) => x.state === 'new' || x.doneAs === 'feedback');
  for (const s of slack) {
    items.push({
      kind: 'slack',
      key: s.key,
      brand: s.brand,
      brandName: s.brand ? readJson(join(BRANDS_DIR, s.brand, 'brand.json'), {})?.name || s.brand : null,
      title: s.text.slice(0, 140),
      source: 'Slack',
      sourceNote: `${s.userName} in #${s.channelName}`,
      url: s.link,
      detectedAt: s.at,
      lastAt: s.doneAt || s.at,
      state: s.state === 'new' ? 'new' : 'done',
      slackKind: s.kind,
      steps: s.state === 'new' ? [] : [{ label: 'Added as feedback on an email', at: s.doneAt, tone: 'ok' }],
      next: s.state === 'new' ? { who: 'you', text: s.kind === 'request' ? 'New request: turn it into a brief' : s.kind === 'approval' ? 'Approval: note it on the email' : 'Feedback: add it to the email' } : { who: 'done', text: 'Added as feedback' },
    });
  }
  items.sort((a, b) => String(b.lastAt || '').localeCompare(String(a.lastAt || '')));
  const week = Date.now() - 7 * 864e5;
  const inWeek = items.filter((x) => Date.parse(x.detectedAt || 0) > week);
  return {
    totals: {
      caught: inWeek.length,
      built: items.filter((x) => (x.steps || []).some((s) => /^Built/.test(s.label) && Date.parse(s.at || 0) > week)).length,
      you: items.filter((x) => x.next.who === 'you').length,
      client: items.filter((x) => x.next.who === 'client').length,
      approved: items.filter((x) => x.state === 'approved').length,
      all: items.length,
    },
    items: items.slice(0, 80),
  };
}
