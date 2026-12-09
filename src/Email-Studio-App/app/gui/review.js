// The reviewer: one design, big, and the few calls it needs, one at a time. A modal over whatever page you are on
// (Esc closes it and you are back where you were). Left, the design itself at reading size. Right, who made it (a person
// or Claude), what the copy check said, then one call at a time: Fix it, Leave as is, or ask Claude. When nothing is
// open, one button approves it or runs the fixes, and the next design that waits on you slides in.
// Code only: every number here comes from /api/overview/review (0 tokens). Only "Run fixes" and "Ask for a change" start
// a job, and only when you press them.
import { makerBadge, makerInfo, copyTag, eta, kbd } from './maker.js';

const R = { X: null, el: null, box: null, brand: null, id: null, queue: [], d: null, v: 0, whole: false, i: 0, busy: false, err: null, n: 0, dirty: false, dir: 0 };
// what the page around the reviewer can do for it: talk to Claude about a call, reload itself, open the full review desk
export const reviewHooks = { ask: null, changed: null, full: null };
export const reviewerOpen = () => !!R.el;

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const short = (t, brand) => {
  let s = String(t || '').replace(/^\([A-Z0-9]{1,6}\)\s*\d{6}\s*\|\s*/, '');
  if (brand) s = s.replace(new RegExp(`^${String(brand).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–·:|]\\s*`, 'i'), '');
  return s.trim() || t;
};
const sendText = (d) => d == null ? null : d < -1 ? `${-d} days late` : d === -1 ? '1 day late' : d === 0 ? 'Sends today' : d === 1 ? 'Sends tomorrow' : d < 7 ? `Sends in ${d} days` : `Sends in ${Math.round(d / 7)} wk`;
const typing = (e) => !!e.target.closest?.('input, textarea, select, [contenteditable]');
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// queue: the designs that wait on you, in order ([{ brand, id }]); the one asked for is shown first
export function openReviewer(X, { brand, id, queue = [] } = {}) {
  R.X = X;
  const q = queue.filter((x) => x?.brand && x?.id);
  R.queue = q.some((x) => x.brand === brand && x.id === id) ? q : [{ brand, id }, ...q];
  if (!R.el) {
    const h = X.h;
    R.box = h('section', { class: 'rw', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Review' });
    R.el = h('div', { class: 'rw-modal' }, h('div', { class: 'rw-back', onclick: close }), R.box);
    R.box.addEventListener('click', onClick);
    document.body.append(R.el);
    window.addEventListener('keydown', onKey, true);
    requestAnimationFrame(() => R.el?.classList.add('open'));
    R.dirty = false;
  }
  show(brand, id, 0);
}
function close() {
  if (!R.el) return;
  const el = R.el;
  R.el = null; R.box = null; R.d = null;
  window.removeEventListener('keydown', onKey, true);
  el.classList.remove('open');
  setTimeout(() => el.remove(), 220);
  if (R.dirty) reviewHooks.changed?.();
}
function show(brand, id, dir) {
  R.brand = brand; R.id = id; R.d = null; R.err = null; R.i = 0; R.whole = false; R.dir = dir;
  draw();
  load();
}
async function load({ keep = false } = {}) {
  const n = ++R.n, { brand, id } = R;
  try {
    const d = await R.X.api(`/api/overview/review?brand=${encodeURIComponent(brand)}&id=${encodeURIComponent(id)}`);
    if (n !== R.n || !R.el) return;
    R.d = d;
    if (!keep || !d.versions.some((x) => x.v === R.v)) R.v = d.version;
    R.i = Math.min(R.i, Math.max(0, (d.review?.open.length || 1) - 1));
  } catch (e) {
    if (n !== R.n || !R.el) return;
    R.err = /No such email/i.test(e.message) ? 'This design is no longer on the desk.' : /not found|404/i.test(e.message) ? 'The reviewer needs the updated studio: quit Email Studio and start it again.' : e.message;
  }
  draw();
}

// ---- drawing ------------------------------------------------------------------------------------------------------------------
const at = () => R.queue.findIndex((x) => x.brand === R.brand && x.id === R.id);
function draw() {
  if (!R.box) return;
  const X = R.X, h = X.h, d = R.d, i = at(), n = R.queue.length;
  const scroll = R.box.querySelector('.rw-canvas')?.scrollTop || 0, sameImg = R.box.querySelector('.rw-img')?.dataset.k === `${R.brand}/${R.id}/${R.v}`;
  const keepImg = sameImg ? R.box.querySelector('.rw-canvas') : null;
  R.box.dataset.dir = R.dir > 0 ? 'next' : R.dir < 0 ? 'prev' : '';
  X.put(R.box,
    h('header', { class: 'rw-top' },
      h('div', { class: 'rw-who' },
        d ? makerBadge(h, d.maker) : h('span', { class: 'mk mk-wait' }, 'Opening…'),
        h('div', { class: 'rw-title' },
          h('h2', {}, d ? short(d.title, d.brandName) : ' '),
          d ? h('p', {}, [d.brandName, d.version ? `v${d.version}` : null, sendText(d.inDays)].filter(Boolean).join(' · ')) : null)),
      h('div', { class: 'rw-top-a' },
        n > 1 ? h('span', { class: 'rw-q', title: 'The designs that wait on you (← →)' },
          h('button', { class: 'icon', 'data-rw': 'prev', 'aria-label': 'Previous design', disabled: i <= 0 ? '' : null }, '‹'),
          h('span', {}, `${i + 1} of ${n}`),
          h('button', { class: 'icon', 'data-rw': 'next', 'aria-label': 'Next design', disabled: i >= n - 1 ? '' : null }, '›')) : null,
        d?.version ? h('button', { class: 'small ghost', title: 'The layout it borrowed, each picture with the page it was found on, each price with its page', onclick: () => X.openSources?.(R.brand, R.id) }, 'Where it came from') : null,
        d?.figmaUrl ? h('a', { class: 'btn small ghost', href: d.figmaUrl, target: '_blank', rel: 'noopener' }, 'Figma ↗') : null,
        h('button', { class: 'rw-x', 'data-rw': 'close', 'aria-label': 'Close the reviewer' }, kbd(h, 'Esc'), h('span', { 'aria-hidden': 'true' }, '✕')))),
    R.err ? h('div', { class: 'rw-err' }, h('b', {}, 'Can’t open this one'), h('p', {}, R.err), h('button', { 'data-rw': 'full' }, 'Open the full review desk'))
      : !d ? h('div', { class: 'rw-grid loading' }, h('div', { class: 'rw-stage' }, h('div', { class: 'rw-canvas' }, h('div', { class: 'rw-ph' }))), h('aside', { class: 'rw-side' }, h('div', { class: 'rw-skel' }, h('i'), h('i'), h('i'))))
      : h('div', { class: 'rw-grid' }, stage(h, d, keepImg), side(h, d)));
  const c = R.box.querySelector('.rw-canvas');
  if (c && sameImg) c.scrollTop = scroll;
  R.dir = 0;
}

// the design itself: reading size by default (600 px wide, you scroll it like the inbox would), or the whole email at once
function stage(h, d, keepImg) {
  const k = `${R.brand}/${R.id}/${R.v}`;
  let canvas = keepImg;
  if (canvas) canvas.classList.toggle('whole', R.whole);
  else {
    const img = h('img', { class: 'rw-img', alt: `${d.title}, version ${R.v}`, 'data-k': k, src: `/render/${R.brand}/${R.id}/v${R.v}.jpg`, draggable: 'false' });
    canvas = h('div', { class: `rw-canvas loading${R.whole ? ' whole' : ''}`, 'data-rw': 'zoom', title: 'Click to see the whole email, click again to read it' }, img);
    img.onload = () => canvas.classList.remove('loading');
    img.onerror = () => {
      if (d.imgFallback && R.v === d.version && !img.dataset.fb) { img.dataset.fb = '1'; img.src = d.imgFallback; return; }
      // a fresh node, not the old one emptied: the picture that failed leaves nothing painted behind
      canvas.replaceWith(h('div', { class: 'rw-canvas none' }, h('img', { class: 'rw-img', hidden: '', 'data-k': k }), h('div', { class: 'rw-none' }, h('b', {}, 'No picture of this version yet'), h('p', {}, 'Pictures come from Figma. Open the frame there to look at it.'), d.figmaUrl ? h('a', { class: 'btn', href: d.figmaUrl, target: '_blank', rel: 'noopener' }, 'Open in Figma ↗') : null)));
    };
  }
  return h('div', { class: 'rw-stage' },
    h('div', { class: 'rw-tools' },
      d.versions.length > 1 ? h('div', { class: 'seg rw-vs', role: 'tablist', 'aria-label': 'Versions' }, d.versions.map((x) => h('button', { class: `segb${x.v === R.v ? ' on' : ''}`, role: 'tab', 'aria-selected': String(x.v === R.v), 'data-rw': 'v', 'data-v': x.v, title: x.v === d.version ? 'The version on the table' : 'An earlier version' }, `v${x.v}`))) : h('span', { class: 'rw-v1' }, `v${R.v}`),
      R.v !== d.version ? h('span', { class: 'rw-old' }, `An earlier version. The calls are about v${d.version}.`) : null,
      h('button', { class: 'small ghost rw-zoom', 'data-rw': 'zoom' }, R.whole ? 'Reading size' : 'Whole email', kbd(h, 'Z'))),
    canvas);
}

function side(h, d) {
  const fo = d.review, mk = makerInfo(d.maker);
  const about = h('div', { class: `rw-about ${mk?.tone || ''}` },
    h('p', {}, mk ? mk.detail : 'Nothing is built yet.'),
    h('div', { class: 'rw-chips' }, copyTag(h, d.maker?.copy || fo?.copyVerdict), fo ? countChip(h, fo) : null));
  if (d.live) return h('aside', { class: 'rw-side' }, about, state(h, 'run', 'Claude is working on this one', d.live.state === 'running' ? 'The next version comes back checked. You can close this: it shows up in your tasks when it is ready.' : 'It is in the queue and starts when the job before it ends.'), foot(h, d, null));
  if (!d.version || !fo) return h('aside', { class: 'rw-side' }, about, d.stage === 'review' ? state(h, 'plain', 'Designed outside the studio', 'There is no version of it here yet. The full review desk has its frame and the brief.') : state(h, 'plain', 'Nothing to review yet', 'The review opens when the first version is built.'), foot(h, d, null));
  if (d.stage === 'approved') return h('aside', { class: 'rw-side' }, about, state(h, 'ok', `v${d.version} is approved`, 'It sits in ✅ Approved in Figma. Set the links, export, and post it yourself: the studio never posts to a client.'), foot(h, d, fo));
  const n = fo.open.length;
  return h('aside', { class: 'rw-side' }, about,
    n ? call(h, fo, fo.open[Math.min(R.i, n - 1)], Math.min(R.i, n - 1)) : clear(h, d, fo),
    change(h, d), foot(h, d, fo));
}
const countChip = (h, fo) => fo.open.length ? h('span', { class: `tag ${fo.open.some((x) => x.sev === 'HIGH') ? 'bad' : 'warn'}` }, `${plural(fo.open.length, 'call')} open`) : fo.openFix ? h('span', { class: 'tag info' }, `${plural(fo.openFix, 'fix', 'fixes')} marked`) : h('span', { class: 'tag ok' }, 'Nothing open');
const state = (h, tone, title, text) => h('div', { class: `rw-state ${tone}` }, h('i', { 'aria-hidden': 'true' }), h('b', {}, title), h('p', {}, text));

// one call: what is on the design, what the brief says, what the Bouncer would do, and the three answers
function call(h, fo, x, i) {
  const n = fo.open.length;
  const sev = x.sev === 'HIGH' ? ['bad', 'Blocks approval'] : x.sev === 'MEDIUM' ? ['warn', 'Worth a look'] : ['plain', 'Small'];
  const sug = x.call === 'fix' || x.call === 'leave' ? x.call : null;
  const choice = (k, label, hint, key) => h('button', { class: `rw-choice${sug === k ? ' sug' : ''}`, 'data-rw': 'call', 'data-call': k }, h('b', {}, label), h('span', {}, sug === k ? 'The Bouncer’s suggestion' : hint), kbd(h, key));
  return h('div', { class: 'rw-call', key: `${x.title}|${x.design}` },
    h('div', { class: 'rw-call-k' }, h('span', {}, `Call ${i + 1} of ${n}`), h('span', { class: `tag ${sev[0]}` }, sev[1]),
      // a few calls: a dot each. Many: just the way to the next one
      n > 1 && n <= 8 ? h('span', { class: 'rw-dots' }, fo.open.map((_, j) => h('button', { class: j === i ? 'on' : '', 'data-rw': 'goto', 'data-i': j, 'aria-label': `Call ${j + 1}` }))) : null,
      n > 1 ? h('span', { class: `rw-step${n <= 8 ? ' few' : ''}` },
        h('button', { class: 'icon', 'data-rw': 'goto', 'data-i': (i - 1 + n) % n, 'aria-label': 'Previous call', title: 'Previous call (↑)' }, '‹'),
        h('button', { class: 'icon', 'data-rw': 'goto', 'data-i': (i + 1) % n, 'aria-label': 'Next call', title: 'Leave this call for later (↓)' }, '›')) : null),
    h('h3', {}, x.title),
    x.design || x.brief ? h('div', { class: 'rw-diff' },
      x.design ? h('div', { class: 'now' }, h('span', {}, 'On the design'), h('q', {}, x.design)) : null,
      x.brief ? h('div', { class: 'brief' }, h('span', {}, 'In the brief'), h('q', {}, x.brief)) : null) : null,
    x.why ? h('p', { class: 'rw-why' }, x.why, x.seenIn ? ` Seen in ${plural(x.seenIn, 'other email')} of this brand.` : '') : null,
    h('div', { class: 'rw-choices' },
      choice('fix', 'Fix it', 'Goes into the next version', 'F'),
      choice('leave', 'Leave as is', 'Fine the way it is', 'L'),
      choice('ask', 'Ask Claude', 'Talk it through first', 'T')));
}
// nothing open: say so, big, with what happens next
function clear(h, d, fo) {
  const made = (fo.made || []).length;
  return h('div', { class: 'rw-clear' },
    h('i', { 'aria-hidden': 'true', html: '<svg viewBox="0 0 16 16"><path d="M3.5 8.5 6.6 11.5 12.5 5" /></svg>' }),
    h('b', {}, fo.openFix ? `${plural(fo.openFix, 'fix', 'fixes')} ready to run` : fo.approveLock ? 'Not ready to approve' : 'Nothing open'),
    h('p', {}, fo.openFix ? `Claude makes v${fo.version + 1} with ${fo.openFix > 1 ? 'them' : 'it'} and the Bouncer checks it again.` : fo.approveLock || (made ? `You made ${plural(made, 'call')} on v${fo.version}. It can go.` : `v${fo.version} is checked and clean. It can go.`)));
}
// a change in your own words: it becomes the next version
function change(h, d) {
  const input = h('input', { type: 'text', class: 'rw-change-in', placeholder: `Ask for a change… it becomes v${d.version + 1}`, 'aria-label': 'Ask for a change', maxlength: 600 });
  const go = h('button', { class: 'small', 'data-rw': 'change', disabled: '' }, `Send → v${d.version + 1}`);
  input.addEventListener('input', () => { go.disabled = !input.value.trim(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && input.value.trim()) { e.preventDefault(); go.click(); } });
  return h('div', { class: 'rw-change' }, input, go);
}
// the one button that finishes this design
function foot(h, d, fo) {
  const t = d.turn || {};
  let main = null, note = null, more = null;
  if (fo && d.stage !== 'approved' && !d.live) {
    const n = fo.open.length, sug = fo.counts.leave + fo.counts.fix;
    if (fo.handIn) { main = h('button', { class: 'ink rw-main', 'data-rw': 'full' }, 'Give the verdict', h('span', {}, 'in the full review desk')); note = 'A designer handed this in: the verdict goes back to them.'; }
    else if (n) {
      main = h('button', { class: 'ink rw-main', disabled: '' }, `Approve v${fo.version}`);
      note = `${plural(n, 'call')} to go`;
      if (sug) more = h('button', { class: 'rw-more', 'data-rw': 'accept', title: [fo.counts.leave ? `Leave ${fo.counts.leave} as is` : null, fo.counts.fix ? `mark ${fo.counts.fix} Fix it` : null].filter(Boolean).join(', ') }, `Accept all ${plural(sug, 'suggestion')}`);
    } else if (fo.openFix) main = h('button', { class: 'ink rw-main', 'data-rw': 'runfix' }, `Run ${plural(fo.openFix, 'fix', 'fixes')} → v${fo.version + 1}`, t.remix ? h('span', {}, eta(t.remix)) : null, kbd(h, '⏎'));
    else if (!fo.approveLock) main = h('button', { class: 'ink rw-main go', 'data-rw': 'approve' }, `Approve v${fo.version}`, kbd(h, 'A'));
    else { main = h('button', { class: 'ink rw-main', disabled: '' }, `Approve v${fo.version}`); note = fo.approveLock; }
  } else if (d.stage === 'approved' && d.figmaUrl) main = h('a', { class: 'btn ink rw-main', href: d.figmaUrl, target: '_blank', rel: 'noopener' }, 'Open in Figma ↗');
  return h('footer', { class: 'rw-foot' },
    h('div', { class: 'rw-foot-n' }, note ? h('span', {}, note) : null, more),
    main,
    h('button', { class: 'linkish rw-full', 'data-rw': 'full', title: 'Pins on the design, the brief line by line, the client’s comments, every version' }, 'Full review desk'));
}

// ---- actions ------------------------------------------------------------------------------------------------------------------
const post = (path, body) => R.X.api(`/api/emails/${R.brand}/${R.id}/${path}`, { method: 'POST', body });
async function run(btn, fn) {
  if (R.busy) return;
  R.busy = true; btn?.classList.add('busy');
  try { await fn(); R.dirty = true; } catch (e) { R.X.toast(e.message, true); }
  R.busy = false; btn?.classList.remove('busy');
}
// this design is off your desk: the next one that waits slides in, or the reviewer closes
function done() {
  const i = at();
  R.queue = R.queue.filter((x) => !(x.brand === R.brand && x.id === R.id));
  reviewHooks.changed?.();
  if (!R.queue.length) return close();
  const nx = R.queue[Math.min(Math.max(i, 0), R.queue.length - 1)];
  show(nx.brand, nx.id, 1);
}
function step(dir) {
  const i = at() + dir;
  if (i < 0 || i >= R.queue.length) return;
  show(R.queue[i].brand, R.queue[i].id, dir);
}
async function decide(k, btn) {
  const fo = R.d?.review, x = fo?.open[Math.min(R.i, fo.open.length - 1)];
  if (!x) return;
  if (k === 'ask') {
    const name = `“${short(R.d.title, R.d.brandName)}” v${fo.version}`;
    const text = `In ${name}, the review has this call: “${x.title}”${x.design ? `. On the design it says “${x.design}”` : ''}${x.brief ? `, the brief says “${x.brief}”` : ''}. Should I fix it or leave it as is, and why?`;
    const d = R.d;
    close();
    return reviewHooks.ask?.(text, { kind: 'email', key: `${d.brand}/${d.id}`, brand: d.brand, brandName: d.brandName, id: d.id, name: d.title, stage: d.stage, version: d.version, img: d.img, imgFallback: d.imgFallback, inDays: d.inDays });
  }
  await run(btn, async () => {
    await post('decisions', { call: k, note: '', finding: { title: x.title, design: x.design, brief: x.brief, units: x.units, sev: x.sev } });
    await load({ keep: true });
  });
}
async function onClick(ev) {
  const t = ev.target.closest('[data-rw]');
  if (!t || !R.box?.contains(t) || t.disabled) return;
  const k = t.dataset.rw, d = R.d, fo = d?.review, X = R.X;
  if (k === 'close') return close();
  if (k === 'prev') return step(-1);
  if (k === 'next') return step(1);
  if (k === 'full') { const { brand, id } = R; close(); return reviewHooks.full?.(brand, id); }
  if (!d) return;
  if (k === 'zoom') { if (ev.target.closest('a, button:not(.rw-zoom)')) return; R.whole = !R.whole; return draw(); }
  if (k === 'v') { R.v = Number(t.dataset.v); R.whole = false; return draw(); }
  if (k === 'goto') { R.i = Number(t.dataset.i); return draw(); }
  if (k === 'call') return decide(t.dataset.call, t);
  if (k === 'accept') return run(t, async () => {
    const calls = fo.open.filter((x) => x.call === 'fix' || x.call === 'leave');
    for (const x of calls) await post('decisions', { call: x.call, note: 'Accepted the Bouncer’s suggestion', finding: { title: x.title, design: x.design, brief: x.brief, units: x.units, sev: x.sev } });
    await load({ keep: true });
  });
  if (k === 'runfix') return run(t, async () => { await post('send-changes', {}); X.toast(`Making v${fo.version + 1}. The Bouncer checks it again after.`); done(); });
  if (k === 'approve') return run(t, async () => { await post('review', { decision: 'approve' }); X.toast(`v${fo.version} approved: moving it to ✅ Approved in Figma.`); done(); });
  if (k === 'change') return run(t, async () => {
    const note = R.box.querySelector('.rw-change-in')?.value.trim();
    if (!note) return;
    await post('review', { decision: 'changes', note });
    X.toast(`Making v${d.version + 1} with your change.`); done();
  });
}
// the keys are the reviewer's while it is open: nothing behind it hears them
function onKey(e) {
  if (!R.el) return;
  if (typing(e)) { if (e.key === 'Escape') { e.stopPropagation(); e.target.blur(); } return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const press = (sel) => { const b = R.box.querySelector(sel); if (b && !b.disabled) { if (!reduce()) { b.classList.add('pressed'); setTimeout(() => b.classList.remove('pressed'), 160); } b.click(); } };
  const map = { Escape: () => close(), ArrowLeft: () => step(-1), ArrowRight: () => step(1), ArrowDown: () => press('.rw-step button:last-child'), ArrowUp: () => press('.rw-step button:first-child'), z: () => press('.rw-zoom'), f: () => press('[data-call="fix"]'), l: () => press('[data-call="leave"]'), t: () => press('[data-call="ask"]'), a: () => press('[data-rw="approve"]'), Enter: () => press('.rw-main[data-rw="runfix"]'), '/': () => R.box.querySelector('.rw-change-in')?.focus() };
  e.stopPropagation();
  if (!map[k]) return;
  e.preventDefault();
  map[k]();
}
