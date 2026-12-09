// Automation: check every brand's board on a timer with plain code (0 AI), and only queue an AI job when there's work:
// a brief that just became ready gets planned (and, on autopilot, built); every Friday the next week gets planned.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BRANDS_DIR, DATA_DIR, STUDIO_DIR, brandSlugs } from './paths.mjs';
import { loadSettings, readJson, tokenOf, writeJson } from './store.mjs';
import { brandOf, bus, clientApprovals, designerHandIns, enqueue } from './pipeline.mjs';

const STATE = () => join(DATA_DIR, 'scheduler.json');
const tool = async (name) => import(pathToFileURL(join(STUDIO_DIR, 'tools', `${name}.mjs`)).href);
let timer = null;
let running = false;

// what the check is looking at this second (a brand's board, the reference sources), for the activity command
let checking = null;
export const schedulerBusy = () => (running ? { what: checking || 'Starting the check' } : null);
const look = (what) => { checking = what; bus.emit('scheduler', { ...schedulerState(), busy: { what } }); };

export function schedulerState() {
  const s = loadSettings().automation;
  return { ...readJson(STATE(), {}), enabled: s.enabled, everyMin: s.everyMin };
}

export async function tick({ manual = false } = {}) {
  if (running) return schedulerState();
  running = true;
  const st = readJson(STATE(), {});
  const settings = loadSettings();
  const out = { at: new Date().toISOString(), brands: {}, queued: [] };
  try {
    const { syncBoard } = await tool('board');
    const { mondayOf, addDays } = await tool('lib');
    for (const slug of brandSlugs()) {
      const b = brandOf(slug);
      look(`${b.name || slug}: reading its board`);
      // a brand with no board still syncs its briefs added by link or text (a doc may have changed)
      const byHand = (readJson(join(BRANDS_DIR, slug, 'briefs-by-hand.json'), []) || []).length > 0;
      if ((!b.pm?.tool || !tokenOf(b.pm.tool)) && !byHand) {
        out.brands[slug] = { skipped: 'no board connected' };
        continue;
      }
      try {
        const r = await syncBoard(slug);
        out.brands[slug] = { open: r.count, becameReady: r.becameReady.length, clientApproved: clientApprovals(slug, r.tasks), handIns: (await designerHandIns(slug, r.tasks).catch(() => [])).length };
        if (settings.automation.autoPlan && r.becameReady.length) {
          // group the newly ready briefs by their week, one plan job per week
          const weeks = {};
          for (const id of r.becameReady) {
            const t = r.tasks.find((x) => x.id === id);
            const wk = t?.due ? mondayOf(new Date(`${t.due}T12:00:00`)) : mondayOf();
            (weeks[wk] ||= []).push(id);
          }
          for (const [week, only] of Object.entries(weeks)) {
            const j = enqueue({ type: 'plan', brand: slug, week, only, title: `Plan · ${b.name} · ${only.length} new brief${only.length > 1 ? 's' : ''}` });
            out.queued.push(j.id);
          }
        }
      } catch (e) {
        out.brands[slug] = { error: e.message };
      }
    }
    // the weekly pre-week plan (e.g. Friday 10:00 → next week)
    const w = settings.automation.weekly;
    const d = new Date();
    const thisWeek = mondayOf(d);
    if (w.enabled && d.getDay() === Number(w.day) && d.getHours() >= Number(w.hour) && st.weeklyFor !== thisWeek) {
      const next = addDays(thisWeek, 7);
      for (const slug of brandSlugs()) {
        const b = brandOf(slug);
        if (b.pm?.tool && tokenOf(b.pm.tool)) out.queued.push(enqueue({ type: 'plan', brand: slug, week: next, title: `Plan next week · ${b.name}` }).id);
      }
      st.weeklyFor = thisWeek;
    }
    // the References canvas: read its Figma files and Klaviyo again (code only, no AI)
    look('Reference sources: Figma files and Klaviyo');
    try { out.references = await (await import('./refs.mjs')).syncRefs(); } catch (e) { out.references = { error: e.message }; }
  } finally {
    running = false;
    checking = null;
  }
  const next = { ...st, lastRun: out.at, lastManual: manual || undefined, last: out, nextRun: timer ? new Date(Date.now() + loadSettings().automation.everyMin * 60000).toISOString() : null };
  writeJson(STATE(), next);
  bus.emit('scheduler', schedulerState());
  return schedulerState();
}

export function startScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
  const a = loadSettings().automation;
  if (!a.enabled) {
    bus.emit('scheduler', schedulerState());
    return;
  }
  timer = setInterval(() => tick().catch(() => {}), a.everyMin * 60000);
  timer.unref?.();
  setTimeout(() => tick().catch(() => {}), 5000);
}
