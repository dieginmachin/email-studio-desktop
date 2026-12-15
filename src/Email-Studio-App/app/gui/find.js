// Find references: one search box, answered as a wall of pictures, from every place the studio can look.
//   Lens      what you are after (emails, static ads, Instagram posts, product shots): it shapes the question
//   Sources   your own studio (instant), Pinterest (live, no account), Instagram and Meta's Ad Library (through your
//             Apify account). Each answers on its own, so the quick ones show first.
//   Pick      click pictures to pick them. With two or more, set the blend: how much each one counts.
//   Keep      in References (a picture with its page), or on a lead's board as inspiration. "Keep and remix" opens the
//             remix window with the blend already set.
import { blendBody, blendControl } from './blend.js';
const F = { X: null, el: null, q: '', lens: 'email', to: null, setup: null, by: {}, off: new Set(), picks: new Map(), run: 0, blend: false, parts: [], busy: '' };
const ORDER = ['studio', 'pinterest', 'instagram', 'metaads'];
try { F.lens = localStorage.getItem('es.find.lens') || 'email'; } catch {}

export function initFind(X) {
  F.X = X;
  X.openFind = openFind;
}

export async function openFind({ q = '', lens = null, to = null } = {}) {
  if (F.el) closeFind();
  const h = F.X.h;
  Object.assign(F, { q: String(q || ''), lens: lens || F.lens, to, by: {}, picks: new Map(), blend: false, parts: [], busy: '' });
  F.input = h('input', { class: 'fd-q', type: 'search', placeholder: 'skincare welcome email, protein bar ad, candle product shot…', value: F.q, 'aria-label': 'What are you looking for', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } } });
  F.lenses = h('div', { class: 'fd-lenses', role: 'tablist', 'aria-label': 'What you are looking for' });
  F.srcs = h('div', { class: 'fd-srcs' });
  F.wall = h('div', { class: 'fd-wallbox', tabindex: '0' });
  F.tray = h('div', { class: 'fd-tray' });
  F.el = h('div', { class: 'ib-back fd-back', onmousedown: (e) => { if (e.target === F.el) closeFind(); } },
    h('div', { class: 'ib-panel fd-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Find references' },
      h('header', { class: 'fd-head' },
        h('div', { class: 'fd-headrow' },
          h('div', {}, h('div', { class: 'ib-kick' }, to ? `Find references for ${to.name || to.lead}` : 'Find references'), h('p', { class: 'meta' }, to ? 'What you pick goes on the lead’s board as inspiration: never shown in its emails.' : 'What you pick is kept in References with the page it came from.')),
          h('button', { class: 'small ghost', 'aria-label': 'Close', onclick: closeFind }, '✕')),
        h('div', { class: 'fd-bar' }, F.input, h('button', { class: 'primary', onclick: () => search() }, 'Search')),
        F.lenses, F.srcs),
      F.wall, F.tray));
  document.body.append(F.el);
  F.keys = (e) => { if (e.key === 'Escape' && F.el && !document.querySelector('.rf-modal')) { e.preventDefault(); e.stopPropagation(); closeFind(); } };
  document.addEventListener('keydown', F.keys, true);
  requestAnimationFrame(() => requestAnimationFrame(() => F.el?.classList.add('open')));
  drawWall();
  drawTray();
  try { F.setup = F.setup || await F.X.api('/api/find/setup'); } catch (e) { F.X.toast(e.message, true); }
  drawHead();
  F.input.focus();
  if (F.q.trim().length > 1) search();
}
export function closeFind() {
  if (!F.el) return;
  document.removeEventListener('keydown', F.keys, true);
  const el = F.el; F.el = null; F.run++;
  el.classList.remove('open');
  setTimeout(() => el.remove(), 220);
}

const live = () => (F.setup?.sources || []).filter((s) => s.on && !F.off.has(s.id));
function drawHead() {
  if (!F.el || !F.setup) return;
  const X = F.X, h = X.h;
  X.put(F.lenses, F.setup.lenses.map((l) => h('button', { type: 'button', role: 'tab', class: `fd-lens${F.lens === l.id ? ' on' : ''}`, 'aria-selected': String(F.lens === l.id), title: l.line,
    onclick: () => { F.lens = l.id; try { localStorage.setItem('es.find.lens', l.id); } catch {} drawHead(); if (F.q.trim().length > 1) search(); } }, l.name)));
  X.put(F.srcs, h('span', { class: 'meta' }, 'Looking in'), F.setup.sources.map((s) => {
    const r = F.by[s.id], off = F.off.has(s.id);
    const state = !s.on ? 'needs an Apify token' : off ? 'off' : !r ? '' : r.state === 'loading' ? 'searching…' : r.state === 'failed' ? 'no answer' : `${r.results.length}${r.ms != null ? ` · ${(r.ms / 1000).toFixed(1)} s` : ''}${r.cached ? ' · kept' : ''}`;
    return h('button', { type: 'button', class: `fd-src ${!s.on ? 'need' : off ? 'off' : r?.state || ''}`, title: !s.on ? s.needs : r?.state === 'failed' ? r.error : s.line, 'aria-pressed': String(s.on && !off),
      onclick: () => { if (!s.on) { closeFind(); return X.go('settings'); } off ? F.off.delete(s.id) : F.off.add(s.id); drawHead(); drawWall(); if (!off) return; if (F.q.trim().length > 1 && !F.by[s.id]) ask(s.id, F.run); } },
    h('i', { class: 'fd-dot' }), s.name, state ? h('span', { class: 'fd-st' }, state) : null);
  }));
}

function search() {
  F.q = F.input.value.trim();
  if (F.q.length < 2) return F.X.toast('Type what you are looking for.');
  const run = ++F.run;
  F.by = {};
  for (const s of live()) ask(s.id, run);
  drawHead();
  drawWall();
}
async function ask(source, run, more = null) {
  const was = F.by[source];
  F.by[source] = more ? { ...was, more: true } : { state: 'loading', results: [] };
  const qs = new URLSearchParams({ q: F.q, lens: F.lens, source, ...(more ? { more } : {}) });
  try {
    const r = await F.X.api(`/api/find?${qs}`);
    if (run !== F.run) return;
    const seen = new Set((more ? was.results : []).map((x) => x.id));
    F.by[source] = { state: 'ok', results: [...(more ? was.results : []), ...r.results.filter((x) => !seen.has(x.id))], next: r.next, ms: r.ms, cached: r.cached, emails: (more ? was.emails || 0 : 0) + (r.emails || 0) };
  } catch (e) {
    if (run !== F.run) return;
    F.by[source] = more ? { ...was, more: false, next: null } : { state: 'failed', results: [], error: e.message };
  }
  drawHead();
  drawWall();
}

// one wall: the sources take turns, so a slow source's pictures land among the others and not at the bottom
function merged() {
  const lists = ORDER.filter((s) => !F.off.has(s)).map((s) => F.by[s]?.results || []);
  const out = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out;
}
function drawWall() {
  if (!F.el) return;
  const X = F.X, h = X.h;
  const items = merged();
  const states = Object.values(F.by);
  const loading = states.some((r) => r.state === 'loading');
  const failed = Object.entries(F.by).filter(([, r]) => r.state === 'failed');
  const more = Object.entries(F.by).filter(([id, r]) => r.next && !F.off.has(id));
  if (!states.length) return X.put(F.wall, h('div', { class: 'fd-empty' }, h('b', {}, 'Search once, look everywhere'),
    h('p', {}, 'Type a product, a category or a brand and pick a lens. Your own references answer at once; Pinterest answers live in a few seconds.'),
    h('div', { class: 'fd-tries' }, ['skincare welcome', 'coffee subscription', 'black friday', 'supplement launch', 'candle gift guide'].map((t) => h('button', { class: 'small ghost', onclick: () => { F.input.value = t; search(); } }, t)))));
  // the Emails lens with specific words: say how many are really emails and offer broader words, one click each
  const pin = F.by.pinterest;
  const words = F.q.toLowerCase().split(/\s+/).filter((w) => w.length > 3 && !/^(email|emails|newsletter|design)$/.test(w));
  const few = F.lens === 'email' && pin?.state === 'ok' && pin.emails != null && pin.emails < 8 && words.length > 1;
  X.put(F.wall,
    few ? h('div', { class: 'fd-note fd-few' }, h('p', {}, h('b', {}, `Only ${pin.emails} of ${pin.results.length} are email designs. `), 'Pinterest has few emails for words this specific, so it shows ads for them. The emails are first, marked Email. Broader words find more:'),
      h('div', { class: 'fd-tries' }, words.map((w) => h('button', { class: 'small ghost', onclick: () => { F.input.value = w; search(); } }, w)))) : null,
    failed.length ? h('div', { class: 'fd-note' }, failed.map(([id, r]) => h('p', {}, h('b', {}, `${F.setup?.sources.find((s) => s.id === id)?.name || id}: `), r.error))) : null,
    items.length ? h('div', { class: 'fd-wall' }, items.map(card)) : loading ? h('div', { class: 'fd-wall' }, Array.from({ length: 12 }, (_, i) => h('div', { class: 'fd-card ghost', style: { paddingBottom: `${[150, 120, 180, 100][i % 4]}%` } }))) : h('div', { class: 'fd-empty' }, h('b', {}, 'Nothing came back'), h('p', {}, 'Try fewer words, or another lens.')),
    items.length && more.length ? h('div', { class: 'fd-more' }, h('button', { class: 'small', disabled: more.some(([, r]) => r.more) ? '' : null, onclick: () => { for (const [id, r] of more) ask(id, F.run, r.next); } }, more.some(([, r]) => r.more) ? 'Loading more…' : 'Show more')) : null);
}
function card(x) {
  const h = F.X.h;
  const on = F.picks.has(x.id);
  const ratio = Math.max(40, Math.min(260, ((x.h || 1) / (x.w || 1)) * 100));
  return h('div', { class: `fd-card${on ? ' on' : ''}`, style: { paddingBottom: `${ratio}%`, background: x.colour || '' } },
    h('button', { class: 'fd-hit', 'aria-pressed': String(on), 'aria-label': `${on ? 'Unpick' : 'Pick'}: ${x.title}`, onclick: () => toggle(x) },
      x.thumb ? h('img', { src: x.thumb, alt: '', loading: 'lazy', decoding: 'async' }) : h('span', { class: 'fd-nopic' }, x.title)),
    h('span', { class: `fd-tag ${x.source}` }, x.source === 'studio' ? 'Yours' : F.setup?.sources.find((s) => s.id === x.source)?.name || x.source),
    x.email ? h('span', { class: 'fd-mail' }, 'Email') : null,
    h('span', { class: 'fd-check', 'aria-hidden': 'true' }, on ? String([...F.picks.keys()].indexOf(x.id) + 1) : ''),
    h('div', { class: 'fd-cap' }, h('span', { class: 'fd-ctitle' }, x.title), h('span', { class: 'fd-cby' }, [x.by, x.note].filter(Boolean).join(' · ')),
      x.page ? h('a', { class: 'fd-open', href: x.page, target: '_blank', rel: 'noopener', title: 'Open where it came from', onclick: (e) => e.stopPropagation() }, 'Open ↗') : null));
}
function toggle(x) {
  if (F.picks.has(x.id)) F.picks.delete(x.id); else if (F.picks.size >= 12) return F.X.toast('Twelve at a time is the most a design can start from.'); else F.picks.set(x.id, x);
  syncParts();
  drawWall();
  drawTray();
}
// the blend follows the picks: a new pick gets an equal share, shares already set are kept in proportion
function syncParts() {
  const old = Object.fromEntries(F.parts.map((p) => [p.id, p]));
  const fresh = [...F.picks.values()].some((x) => !old[x.id]) || F.parts.length !== F.picks.size;
  F.parts = [...F.picks.values()].map((x) => ({ id: x.id, title: x.title, thumb: x.thumb, weight: fresh ? undefined : old[x.id]?.weight, take: old[x.id]?.take || [] }));
  if (F.picks.size < 2) F.blend = false;
}

function drawTray() {
  if (!F.el) return;
  const X = F.X, h = X.h, n = F.picks.size;
  F.tray.classList.toggle('show', n > 0);
  if (!n) return X.put(F.tray);
  const lead = F.to;
  X.put(F.tray,
    F.blend && n > 1 ? h('div', { class: 'fd-blend' }, h('div', { class: 'fd-blend-h' }, h('b', {}, 'The blend'), h('span', { class: 'meta' }, 'How much each reference counts in the design')), blendControl(h, F.parts, F.setup?.takes || {})) : null,
    h('div', { class: 'fd-trayrow' },
      h('div', { class: 'fd-picks' }, [...F.picks.values()].map((x) => h('button', { class: 'fd-pk', title: `Unpick: ${x.title}`, 'aria-label': `Unpick ${x.title}`, style: x.thumb ? { backgroundImage: `url("${x.thumb}")` } : {}, onclick: () => toggle(x) }))),
      h('span', { class: 'fd-count' }, `${n} picked`),
      n > 1 ? h('button', { class: `small${F.blend ? ' on' : ''}`, 'aria-expanded': String(F.blend), onclick: () => { F.blend = !F.blend; drawTray(); } }, F.blend ? 'Hide the blend' : 'Set the blend') : null,
      h('span', { class: 'ib-sp' }),
      h('button', { class: 'small ghost', onclick: () => { F.picks.clear(); syncParts(); drawWall(); drawTray(); } }, 'Clear'),
      lead ? h('button', { class: 'small primary', disabled: F.busy ? '' : null, onclick: () => keep('board') }, F.busy ? 'Adding…' : `Add to ${lead.name || 'the'} board`)
        : [h('button', { class: 'small', disabled: F.busy ? '' : null, onclick: () => keep('refs') }, F.busy === 'refs' ? 'Keeping…' : 'Keep in References'),
          h('button', { class: 'small primary', disabled: F.busy ? '' : null, onclick: () => keep('remix') }, F.busy === 'remix' ? 'Keeping…' : n > 1 ? 'Keep and remix…' : 'Keep and remix…')]));
}

async function keep(how) {
  const X = F.X;
  const picks = [...F.picks.values()];
  const mine = picks.filter((x) => x.source === 'studio'), found = picks.filter((x) => x.source !== 'studio');
  const body = { items: found.map((x) => ({ id: x.id, img: x.img, raw: x.raw || null, title: x.title, page: x.page, from: x.from || null, source: x.source, by: x.by, lens: F.lens, q: F.q })) };
  F.busy = how; drawTray();
  try {
    if (how === 'board') {
      if (!found.length) throw new Error('Those are already your own references. Pick pictures from the live sources for the board.');
      const r = await X.api('/api/find/keep', { method: 'POST', body: { ...body, to: { ws: F.to.ws, lead: F.to.lead } } });
      // the blend, when it was set, goes with them: each reference's share is saved on the board
      if (F.blend && picks.length > 1) for (const p of F.parts) {
        const x = F.picks.get(p.id), it = (r.items || []).find((i) => i.src === (x.raw || x.img));
        if (it) await X.api(`/api/inspo/${F.to.ws}/${F.to.lead}/${it.id}`, { method: 'PUT', body: { weight: p.weight, take: p.take } });
      }
      X.toast(`${r.added.length} added to the board as inspiration${r.failed?.length ? ` · ${r.failed.length} couldn’t be kept` : ''}${mine.length ? ` · ${mine.length} of your own left out: they stay in References, the board takes pictures from the live sources` : ''}.`, !!mine.length);
      F.picks.clear(); syncParts();
    } else {
      const r = found.length ? await X.api('/api/find/keep', { method: 'POST', body }) : { map: {}, failed: [] };
      const ids = picks.map((x) => (x.source === 'studio' ? x.ref : r.map?.[x.id])).filter(Boolean);
      if (r.failed?.length) X.toast(`${r.failed.length} couldn’t be kept: ${r.failed[0].error}`, true);
      if (how === 'remix' && ids.length) {
        const blend = picks.length > 1 ? blendBody(F.parts.map((p) => ({ ...p, id: F.picks.get(p.id).source === 'studio' ? F.picks.get(p.id).ref : r.map?.[p.id] })).filter((p) => p.id)) : null;
        closeFind();
        return X.remixRefs(ids, blend);
      }
      X.toast(`${ids.length - mine.length} kept in References${mine.length ? ` (${mine.length} were already yours)` : ''}. “Read new references” tags them.`);
      F.picks.clear(); syncParts();
      X.refsChanged?.(ids);
    }
  } catch (e) { X.toast(e.message, true); }
  F.busy = '';
  drawWall();
  drawTray();
}
