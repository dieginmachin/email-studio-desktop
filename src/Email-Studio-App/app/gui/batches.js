// Batches: many emails in one go (any mix of brands), run one at a time on the owner's own Claude plan.
// The page shows the batch at a glance (one segment per email), what's being built right now in plain words, Claude's usage
// window, and what waits on the person. A thin strip on every page says a batch is running.
let X = null;
const B = { list: [], loaded: false, open: null, details: false };

export const batchesState = B;
export async function loadBatches(helpers) {
  X = X || helpers;
  try { B.list = await X.api('/api/batches'); } catch { B.list = []; }
  B.loaded = true;
  return B.list;
}
const active = () => B.list.find((b) => ['running', 'paused', 'stopping'].includes(b.state)) || null;
const clock = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');
const dur = (min) => (min >= 90 ? `${Math.round(min / 60)} h${min % 60 >= 15 && min < 600 ? ` ${Math.round(min % 60)}` : ''}` : `${min} min`);

const PHASE = {
  queued: ['', 'In line'], building: ['info', 'Building'], checking: ['info', 'Checking copy'], ready: ['ok', 'Ready'],
  fixes: ['warn', 'Copy fixes'], blocked: ['warn', 'Needs you'], failed: ['bad', 'Failed'], stopped: ['', 'Stopped'], skipped: ['', 'Designer has it'],
};
// the five steps every email walks: brand card (prospects) → layout → build → gate → copy
const STEPS = [['card', 'Card'], ['layout', 'Layout'], ['build', 'Build'], ['gate', 'Gate'], ['copy', 'Copy']];
function stepDots(e) {
  const order = STEPS.map((s) => s[0]);
  const at = e.phase === 'building' ? Math.max(order.indexOf(e.step), 0) : e.phase === 'checking' ? 4 : ['ready', 'fixes'].includes(e.phase) ? 5 : -1;
  return X.h('span', { class: 'bt-steps', 'aria-hidden': 'true' }, STEPS.map(([k], i) => {
    const s = i < at ? 'done' : i === at && e.phase !== 'ready' ? (e.phase === 'fixes' && k === 'copy' ? 'warn' : 'now') : at >= 5 && k === 'copy' && e.phase === 'fixes' ? 'warn' : at >= 5 ? 'done' : '';
    return X.h('i', { class: s, title: STEPS[i][1] });
  }));
}

// ---- the strip on every page ------------------------------------------------------------------------------------------
export function batchStrip(helpers) {
  X = X || helpers;
  const b = active();
  if (!b) return null;
  const c = b.counts;
  const paused = b.state === 'paused';
  const now = b.emails.find((e) => e.phase === 'building');
  const seg = (n, cls) => (n ? X.h('span', { class: cls, style: { flexGrow: n } }) : null);
  return X.h('button', { class: `bt-strip${paused ? ' paused' : ''}`, onclick: () => X.go('batches'), 'aria-label': `Open the batch ${b.name}` },
    X.h('span', { class: 'bt-live' }),
    X.h('span', { class: 'bt-strip-text' },
      X.h('b', {}, b.name), ' · ',
      paused ? (b.pauseReason === 'limit' ? `paused at ${c.ready + c.fixes} of ${c.total} · Claude’s usage window resets ${clock(b.pausedUntil)}` : `paused by you at ${c.ready + c.fixes} of ${c.total}`)
        : `${c.ready + c.fixes} of ${c.total} done${now ? ` · building ${now.prospect?.name || now.title.replace(/^.*?["“«]([^"”»]+)["”»].*$/, '$1')}` : b.held === 'outside its hours' ? ' · waits for its hours' : ''}`),
    X.h('span', { class: 'bt-bar' }, seg(c.ready, 'ok'), seg(c.fixes, 'warn'), seg(c.building + c.checking, 'run'), seg(c.queued + c.problems, '')),
    X.h('span', { class: 'muted small' }, paused ? '' : b.etaMin ? `~${dur(b.etaMin)} left` : ''),
  );
}

// ---- the page ---------------------------------------------------------------------------------------------------------
export async function viewBatches(main, helpers) {
  X = helpers;
  if (!B.loaded) await loadBatches(X);
  const cur = B.open ? B.list.find((b) => b.id === B.open) : active() || B.list[0] || null;
  X.add(main,
    X.h('div', { class: 'head' },
      X.h('div', {}, X.h('h1', {}, 'Batches'), X.h('p', { class: 'muted' }, 'Many emails at once, one at a time on your Claude plan. Every email starts from one of your own designs.')),
      X.h('div', { class: 'row' }, X.h('button', { class: 'primary', onclick: () => openNewBatch(X) }, 'New batch'))),
    cur ? batchBody(cur) : X.h('div', { class: 'card empty' }, X.h('h2', {}, 'No batch yet'), X.h('p', {}, 'Pick the emails that are ready on a board and the studio builds them one after another, overnight if you like.'), X.h('button', { class: 'primary', onclick: () => openNewBatch(X) }, 'Design a batch')),
    B.list.length > 1 ? X.h('div', { class: 'stack', style: { marginTop: '36px' } }, X.h('h3', {}, 'Earlier batches'),
      X.h('div', { class: 'bt-rows' }, B.list.filter((b) => b !== cur).slice(0, 8).map((b) => X.h('button', { class: 'bt-past', onclick: () => { B.open = b.id; X.refresh(); } },
        X.h('span', {}, b.name), X.h('span', { class: 'muted small' }, `${b.counts.ready + b.counts.fixes}/${b.counts.total} · ${new Date(b.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}`), X.h('span', { class: `pill ${b.state === 'done' ? 'ok' : b.state === 'paused' ? 'warn' : ''}` }, b.state))))) : null,
    // the old Activity page lives here now: every job, the agents' feed, the logs
    X.h('details', { class: 'bt-details', open: B.details || undefined, ontoggle: (e) => { B.details = e.target.open; } },
      X.h('summary', {}, 'Everything that ran', X.h('span', { class: 'muted small' }, ' · jobs, the agents’ feed, logs')),
      X.activity()),
  );
}

function batchBody(b) {
  const c = b.counts;
  const paused = b.state === 'paused';
  const now = b.emails.find((e) => ['building', 'checking'].includes(e.phase));
  const needs = b.emails.filter((e) => ['fixes', 'blocked', 'failed'].includes(e.phase));
  const controls = ['running', 'stopping'].includes(b.state)
    ? [X.act('Pause', () => X.api(`/api/batches/${b.id}/pause`, { method: 'POST' })), b.state === 'running' ? X.act('Stop after this one', () => X.api(`/api/batches/${b.id}/stop-after`, { method: 'POST' })) : null]
    : paused ? [X.act(b.pauseReason === 'limit' ? 'Resume now' : 'Resume', () => X.api(`/api/batches/${b.id}/resume`, { method: 'POST' }), 'primary'), X.act('Stop', () => X.api(`/api/batches/${b.id}/stop`, { method: 'POST' }), 'danger')] : [];
  return X.h('section', { class: 'bt' },
    X.h('div', { class: 'row spread', style: { alignItems: 'flex-end' } },
      X.h('div', {}, X.h('h2', {}, b.name), X.h('p', { class: 'muted small' }, [`${c.total} email${c.total > 1 ? 's' : ''}`, `started ${clock(b.startedAt)}`, b.pace === 'overnight' ? `runs ${b.window.from}:00–${b.window.to}:00` : 'steady', b.quality === 'volume' ? 'Sonnet builds' : 'Opus builds'].join(' · '))),
      X.h('div', { class: 'row' }, controls)),
    paused && b.pauseReason === 'limit' ? X.h('p', { class: 'bt-note warn' }, `Claude’s usage limit was reached. The batch saved its place and picks up at ${clock(b.pausedUntil)} by itself. Your own Claude chats keep working meanwhile.`) : null,
    X.h('div', { class: 'bt-seg', role: 'img', 'aria-label': `${c.ready} ready, ${c.fixes} need copy fixes, ${c.building + c.checking} in progress, ${c.queued} in line` },
      b.emails.map((e) => X.h('span', { class: { ready: 'ok', fixes: 'warn', blocked: 'warn', failed: 'bad', building: 'run', checking: 'run' }[e.phase] || '', title: `${e.prospect?.name || e.title} · ${PHASE[e.phase]?.[1] || e.phase}` }))),
    X.h('div', { class: 'bt-stats' },
      stat(c.ready, 'ready for review'), stat(c.fixes, 'need copy fixes'), stat(c.building + c.checking, paused ? 'paused' : 'in progress'), stat(c.queued, 'in line'),
      stat(b.avgMin ? dur(b.avgMin) : '—', 'per email so far'), stat(b.etaMin && !['done', 'stopped'].includes(b.state) ? `~${dur(b.etaMin)}` : '—', 'left')),
    X.h('div', { class: 'bt-cols' },
      X.h('div', { class: 'bt-list', role: 'list' }, b.emails.map((e) => row(e))),
      X.h('aside', { class: 'stack' },
        now ? X.h('div', { class: 'card bt-now' },
          X.h('div', { class: 'muted small' }, now.phase === 'checking' ? 'Checking the copy' : 'Building now'),
          X.h('h3', {}, now.prospect?.name || now.title),
          now.layout ? X.h('p', { class: 'small muted' }, `From “${now.layout.name}”${now.layout.brandName ? ` · ${now.layout.brandName}` : ''}`) : null,
          X.h('p', { class: 'bt-now-line', 'data-now-batch': '1' }, now.now || 'Starting…')) : null,
        X.h('div', { class: 'card' },
          X.h('h3', {}, 'Waiting on you'),
          needs.length ? X.h('ul', { class: 'bt-needs' }, needs.map((e) => X.h('li', {}, X.h('b', {}, e.prospect?.name || short(e.title)), X.h('span', { class: 'muted small' }, e.phase === 'fixes' ? `${e.copyFindings || ''} copy line${e.copyFindings === 1 ? '' : 's'} to fix` : e.error || e.summary || 'needs a look'))))
            : X.h('p', { class: 'small muted' }, 'Nothing yet. Finished emails wait in Review; nothing goes to a client or a board without you.')),
        X.h('div', { class: 'card' },
          X.h('h3', {}, 'Your Claude plan'),
          X.h('p', { class: 'small muted' }, `${(b.usage || 0) >= 0.01 ? `About $${b.usage.toFixed(2)} of API-equivalent usage so far, taken from your plan (not billed). ` : ''}${b.limitHits ? `Hit the usage limit ${b.limitHits}× and waited each time.` : 'When Claude’s 5-hour limit is reached, the batch pauses and resumes on its own.'}`)),
      )),
  );
}
const stat = (v, label) => X.h('div', { class: 'bt-stat' }, X.h('b', {}, String(v)), X.h('span', {}, label));
const short = (t) => String(t || '').replace(/^\([A-Z0-9]+\)\s*\d{6}\s*\|\s*/, '').replace(/^Prospects\s*-\s*/i, '');
function row(e) {
  const [cls, label] = PHASE[e.phase] || ['', e.phase];
  const colour = e.prospect?.colour || null;
  return X.h('div', { class: `bt-row${e.phase === 'building' ? ' live' : ''}`, role: 'listitem' },
    e.thumb ? X.h('img', { class: 'bt-thumb', src: `/${e.thumb.replace(/^brands\//, 'thumbs/').replace(/\/thumbs\//, '/')}`, alt: '', loading: 'lazy', onerror: (ev) => ev.target.replaceWith(X.h('span', { class: 'bt-thumb' }, initials(e))) })
      : X.h('span', { class: 'bt-thumb', style: colour ? { background: colour } : null }, initials(e)),
    X.h('div', { class: 'bt-what' },
      X.h('div', { class: 'bt-title' }, e.prospect?.name ? X.h('b', {}, e.prospect.name, ' ') : null, X.h('span', {}, short(e.title).replace(/^["“«][^"”»]+["”»]\s*-?\s*/, ''))),
      X.h('div', { class: 'muted small bt-sub' }, e.phase === 'building' || e.phase === 'checking' ? (e.now || 'Working…') : e.layout ? `Layout: ${e.layout.name}${e.layout.brandName ? ` (${e.layout.brandName})` : ''}` : e.error || '—')),
    stepDots(e),
    X.h('span', { class: `pill ${cls}` }, label),
    e.figmaUrl ? X.h('a', { class: 'btn small ghost', href: e.figmaUrl, target: '_blank', rel: 'noopener' }, 'Figma') : X.h('span'),
  );
}
const initials = (e) => (e.prospect?.name || short(e.title).replace(/^["“«]([^"”»]+).*$/, '$1')).replace(/[^\p{L} ]/gu, '').split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

// ---- new batch ----------------------------------------------------------------------------------------------------------
export async function openNewBatch(helpers, { brand = null } = {}) {
  X = X || helpers;
  const data = await X.api('/api/canvas');
  const onBoard = (c) => c.board && c.title && c.title !== c.id;
  const brands = (data.brands || []).map((b) => ({ ...b, cards: (b.cards || []).filter(onBoard) })).filter((b) => b.cards.length);
  const picked = new Set();
  let quality = 'quality';
  let pace = 'steady';
  const listEl = X.h('div', { class: 'bt-pick' });
  const est = X.h('p', { class: 'small muted' });
  const isEmail = (c) => !/\bpop-?up\b/i.test(c.title);
  const buildable = (c) => ['ready', 'edits'].includes(c.board) && !['approved', 'delivered'].includes(c.email?.state || '') && isEmail(c);
  // open on the brand with the most emails ready to build
  let slug = brand || brands.slice().sort((a, b) => b.cards.filter(buildable).length - a.cards.filter(buildable).length)[0]?.slug;
  function draw() {
    const b = brands.find((x) => x.slug === slug);
    const cards = (b?.cards || []).filter((c) => !['approved', 'delivered'].includes(c.email?.state || ''));
    if (!picked.size) cards.filter(buildable).forEach((c) => picked.add(c.id));
    const skipped = cards.filter((c) => !isEmail(c));
    X.put(listEl,
      cards.filter(isEmail).map((c) => X.h('label', { class: 'bt-pick-row' },
        X.h('input', { type: 'checkbox', checked: picked.has(c.id) || undefined, onchange: (e) => { e.target.checked ? picked.add(c.id) : picked.delete(c.id); sum(); } }),
        X.h('span', {}, short(c.title)),
        X.h('span', { class: 'muted small' }, c.email?.version ? `v${c.email.version} exists → builds v${c.email.version + 1}` : c.board === 'ready' ? 'ready' : c.board))),
      skipped.length ? X.h('p', { class: 'small muted', style: { marginTop: '8px' } }, `Left out: ${skipped.length} pop-up${skipped.length > 1 ? 's' : ''} (the studio builds emails).`) : null);
    sum();
  }
  function sum() {
    const n = picked.size;
    const per = 30;
    const hours = Math.max(1, Math.round((n * per) / 60));
    X.put(est, n ? `${n} email${n > 1 ? 's' : ''} · about ${hours} h of building${n > 6 ? `, likely across ${Math.ceil(hours / 4)} Claude usage windows (it pauses and resumes by itself)` : ''}.` : 'Pick at least one email.');
  }
  const seg = (name, opts, get, set) => X.h('div', { class: 'bt-choice', role: 'radiogroup', 'aria-label': name }, opts.map(([v, t, d]) => X.h('label', {}, X.h('input', { type: 'radio', name, checked: get() === v || undefined, onchange: () => set(v) }), X.h('span', {}, X.h('b', {}, t), X.h('span', { class: 'muted small' }, d)))));
  X.sidePanel('Batches', 'New batch', (close) => [
    brands.length > 1 ? X.h('label', { class: 'field' }, X.h('span', {}, 'Brand or client'), X.h('select', { onchange: (e) => { slug = e.target.value; picked.clear(); draw(); } }, brands.map((b) => X.h('option', { value: b.slug, selected: b.slug === slug || undefined }, b.name)))) : null,
    X.h('h3', {}, 'Emails'), listEl,
    X.h('h3', {}, 'Pace'),
    seg('pace', [['steady', 'Steady', 'One at a time. Pauses at Claude’s usage limit and resumes on its own.'], ['overnight', 'Overnight', 'Only runs 22:00–07:00, so your daytime Claude stays free.']], () => pace, (v) => (pace = v)),
    X.h('h3', {}, 'Quality'),
    seg('quality', [['quality', 'Opus builds', 'Best design. Copy checks on Sonnet.'], ['volume', 'Sonnet builds', '2–3× more emails per usage window.']], () => quality, (v) => (quality = v)),
    est,
    X.h('p', { class: 'small muted' }, 'Every email starts from the closest design in your studio (all brands), shown with its reasons. Prospects get a brand card from their website. Nothing is posted to a board or a client.'),
    X.h('div', { class: 'row' },
      X.act('Start the batch', async () => {
        if (!picked.size) throw new Error('Pick at least one email.');
        const b = brands.find((x) => x.slug === slug);
        const emails = b.cards.filter((c) => picked.has(c.id)).map((c) => ({ id: c.id, title: c.title, force: c.email?.version ? true : undefined }));
        const r = await X.api('/api/batches', { method: 'POST', body: { brand: slug, emails, name: `${b.name} · ${new Date().toLocaleDateString([], { month: 'short', day: 'numeric' })}`, quality, pace } });
        B.open = r.id;
        await loadBatches(X);
        close();
        X.go('batches');
      }, 'primary'),
      X.h('button', { class: 'ghost', onclick: close }, 'Cancel')),
  ]);
  draw();
}
