// Pulse: one live picture of the studio that every surface shares. The job that runs now, what waits behind it, and what
// each agent just said. Anything on screen that stands for an email carries data-ref="brand/id"; when a job touches that
// email, every one of them lights up at once (the row in Designs, the card in the chat, the chip in the composer, the
// line in Activity), and hovering one of them points at the others. Nothing here costs tokens: it only follows events.
const P = { cur: null, queue: [], recent: [], feed: [], subs: new Set(), done: new Map(), seen: false, turn: {} };
// how long each kind of job usually takes here (median of past runs, from the server): drives the bars and "~4 min left"
export function setTurn(t) { if (t && typeof t === 'object') P.turn = t; markProg(); }
const typical = (j) => P.turn[j?.type] || 5 * 60000;
const startOf = (j) => Date.parse(j?.startedAt || j?.steps?.[0]?.startedAt || j?.createdAt || '') || Date.now();
const mins = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? 'under a minute' : m === 1 ? '~1 min' : `~${m} min`; };
const VERB = { build: 'Building', remix: 'New version', review: 'Copy check', fit: 'Matching layouts', learn: 'Learning', plan: 'Planning' };
// the bar: live job → % of its usual time and what is left; queued → its place and when it starts
export function markProg(root = document) {
  const live = refOf(P.cur);
  const els = root.querySelectorAll?.('[data-ref-prog]') || [];
  if (!els.length) return;
  let ahead = P.cur ? Math.max(0, typical(P.cur) - (Date.now() - startOf(P.cur))) : 0;
  const waits = {};
  P.queue.forEach((j, n) => { const r = refOf(j); if (r && !(r in waits)) waits[r] = { at: ahead, n: n + 1, type: j.type }; ahead += typical(j); });
  for (const el of els) {
    const r = el.dataset.refProg;
    let pct = 0, text = '', on = '';
    if (r === live) {
      const spent = Date.now() - startOf(P.cur), typ = typical(P.cur);
      pct = Math.min(96, Math.max(3, (spent / typ) * 100));
      const left = typ - spent, steps = (P.cur.steps || []).length;
      text = `${VERB[P.cur.type] || 'Working'}${steps ? ` · step ${steps}` : ''} · ${left > 15000 ? `${mins(left)} left` : 'almost done'}`;
      on = 'live';
    } else if (waits[r]) {
      text = `${VERB[waits[r].type] || 'Queued'} · #${waits[r].n} in line · starts in ${mins(waits[r].at)}`;
      on = 'queued';
    } else if (P.done.get(r)) { pct = 100; text = P.done.get(r) === 'bad' ? 'Failed: open it to see why' : 'Done'; on = P.done.get(r) === 'bad' ? 'bad' : 'done'; }
    el.className = `cx-prog${on ? ` on ${on}` : ''}`;
    const bar = el.querySelector('i'), t = el.querySelector('.cx-prog-t');
    if (bar) bar.style.width = `${pct}%`;
    if (t && t.textContent !== text) t.textContent = text;
  }
}
if (typeof window !== 'undefined') setInterval(() => { if (P.cur || P.queue.length) markProg(); }, 1000);

export const AGENTS = {
  lead: { name: 'Studio lead', mark: 'L', tone: 'ink' },
  sorter: { name: 'Sorter', mark: 'S', tone: 'teal' },
  maker: { name: 'Maker', mark: 'M', tone: 'clay' },
  reviewer: { name: 'Bouncer', mark: 'B', tone: 'amber' },
  librarian: { name: 'Librarian', mark: 'Li', tone: 'green' },
  studio: { name: 'Studio', mark: '✉', tone: 'ink' },
};
export const agentOf = (k) => AGENTS[k] || { name: k || 'Studio', mark: String(k || 'S').slice(0, 1).toUpperCase(), tone: 'ink' };

const refOf = (j) => (j?.brand && j?.target ? `${j.brand}/${j.target}` : null);
export const pulse = () => P;
export const liveRef = () => refOf(P.cur);
export const queuedRefs = () => P.queue.map(refOf).filter(Boolean);
export function onPulse(fn) { P.subs.add(fn); return () => P.subs.delete(fn); }
const tell = (what) => { for (const fn of P.subs) { try { fn(what); } catch {} } };

// the step line of the job that runs now (what the agent is doing this second)
export function nowLine() {
  const s = (P.cur?.steps || []).slice(-1)[0];
  return s?.now || s?.label || (P.cur ? 'Starting' : null);
}
// the conversation of one job: what each agent said, in order, with a hand-off line where the work changed hands
export function roomLines(jobId, max = 7) {
  const out = [];
  let last = null;
  for (const it of P.feed) {
    if (jobId && it.jobId !== jobId) continue;
    if (last && last !== it.agent) out.push({ handoff: true, from: last, to: it.agent, at: it.at });
    last = it.agent;
    const prev = out[out.length - 1];
    // tool lines of the same agent fold into one (the newest wins): the room reads as talk, not as a log
    if (it.tool && prev && prev.tool && prev.agent === it.agent) { prev.text = it.text; prev.at = it.at; prev.n = (prev.n || 1) + 1; continue; }
    out.push({ ...it });
  }
  return out.slice(-max);
}

// from the app: the studio's state after every job event (and once at start)
export function pulseSync(live) {
  const was = refOf(P.cur), wasId = P.cur?.id;
  P.cur = live?.current || null;
  P.queue = live?.queue || [];
  P.recent = live?.recent || [];
  if (!P.seen && live?.feed?.length) P.feed = live.feed.slice(-160);
  P.seen = true;
  // the job that just ended: its email flashes once everywhere (green = done, red = failed)
  if (wasId && wasId !== P.cur?.id) {
    const j = P.recent.find((x) => x.id === wasId);
    if (was && j) { P.done.set(was, j.status === 'failed' ? 'bad' : 'ok'); setTimeout(() => { P.done.delete(was); mark(); }, 2600); }
  }
  mark();
  tell('job');
}
// from the app: one line an agent said
export function pulseFeed(item) {
  P.feed.push(item);
  if (P.feed.length > 240) P.feed.shift();
  const ref = liveRef();
  if (ref && item.jobId === P.cur?.id) for (const el of document.querySelectorAll(`[data-ref-now="${CSS.escape(ref)}"]`)) swap(el, item.text);
  tell('feed');
}
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function swap(el, text) {
  if (el.textContent === text) return;
  el.textContent = text;
  if (reduce()) return;
  el.classList.remove('pl-swap'); void el.offsetWidth; el.classList.add('pl-swap');
}

// paint the live marks on whatever is on screen now (call it after a redraw: marks are classes, not state)
export function mark(root = document) {
  const live = liveRef(), queued = new Set(queuedRefs());
  const line = nowLine();
  for (const el of root.querySelectorAll('[data-ref]')) {
    const r = el.dataset.ref;
    el.classList.toggle('is-live', r === live);
    el.classList.toggle('is-queued', r !== live && queued.has(r));
    const done = P.done.get(r);
    el.classList.toggle('ref-done', done === 'ok');
    el.classList.toggle('ref-failed', done === 'bad');
  }
  markProg(root);
  for (const el of root.querySelectorAll('[data-ref-now]')) {
    const r = el.dataset.refNow;
    const text = r === live ? line : queued.has(r) ? 'Waiting to start' : '';
    if (el.textContent !== text) el.textContent = text;
  }
}

// pointing: hover (or focus) anything that stands for an email and every other place it lives answers
let hot = null;
function point(ref) {
  if (hot === ref) return;
  if (hot) for (const el of document.querySelectorAll('.ref-hot')) el.classList.remove('ref-hot');
  hot = ref;
  if (ref) for (const el of document.querySelectorAll(`[data-ref="${CSS.escape(ref)}"]`)) el.classList.add('ref-hot');
}
if (typeof document !== 'undefined') {
  document.addEventListener('pointerover', (e) => { if (e.pointerType === 'touch') return; point(e.target.closest?.('[data-ref]')?.dataset.ref || null); });
  document.addEventListener('focusin', (e) => point(e.target.closest?.('[data-ref]')?.dataset.ref || null));
  document.addEventListener('pointerleave', () => point(null));
}
