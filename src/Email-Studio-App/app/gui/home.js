// Home: the latest requests the studio caught (board, Slack, pasted) and what it executed for each, newest first.
// One row per request: where it came from, the steps that ran, and who it waits on now. Clicking opens the email's card.
import { openEmail } from './flow.js';
import { slackState } from './slack.js';

const H = { data: null, canvas: null, filter: 'all', X: null, more: 25 };
try { H.filter = localStorage.getItem('es.home') || 'all'; } catch {}

const FILTERS = [
  ['all', 'Everything'],
  ['you', 'Needs me'],
  ['studio', 'Studio’s turn'],
  ['client', 'Waiting on the client'],
  ['done', 'Done'],
];
const WHO = { you: ['warn', 'Needs you'], studio: ['info', 'Studio'], client: ['plain', 'Client'], designer: ['info', 'Designer'], done: ['ok', 'Done'] };
const SRC = { ClickUp: 'CU', Asana: 'AS', Monday: 'MO', Slack: 'SL', 'A doc link': 'DOC', 'Pasted text': 'TXT', 'Added by hand': 'YOU' };

const short = (t, brand) => {
  let s = String(t || '').replace(/^\([A-Z0-9]{1,6}\)\s*\d{6}\s*\|\s*/, '');
  if (brand) s = s.replace(new RegExp(`^${brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–·:|]\\s*`, 'i'), '');
  return s || t;
};
const hello = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};
const sendLabel = (s) => {
  if (!s) return null;
  const d = new Date(`${s}T00:00:00`);
  const days = Math.round((d - new Date(new Date().toDateString())) / 864e5);
  const label = d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  return days === 0 ? 'sends today' : days === 1 ? 'sends tomorrow' : days < 0 ? `send date ${label} passed` : `sends ${label}`;
};

export async function viewHome(main, X) {
  H.X = X;
  const h = X.h;
  main.classList.add('main-home');
  const root = h('div', { class: 'hm' });
  main.append(root);
  const draw = () => X.put(root, page(h));
  if (H.data) draw();
  else X.put(root, h('p', { class: 'muted' }, 'Reading the studio…'));
  try {
    H.data = await X.api('/api/home');
    draw();
  } catch (e) {
    X.put(root, h('p', { class: 'bad' }, e.message));
  }
  // the card needs the Studio's data; load it quietly for clicks
  X.api('/api/canvas').then((d) => (H.canvas = d)).catch(() => {});
}

function page(h) {
  const X = H.X;
  const { totals, items } = H.data;
  const live = X.live?.() || {};
  const name = X.name();
  const shown = items.filter((x) => H.filter === 'all' || (H.filter === 'studio' ? ['studio', 'designer'].includes(x.next.who) : x.next.who === H.filter));
  const count = (k) => (k === 'all' ? items.length : items.filter((x) => (k === 'studio' ? ['studio', 'designer'].includes(x.next.who) : x.next.who === k)).length);
  const tile = (n, label, k, tone) => h('button', { class: `hm-tile${tone ? ` ${tone}` : ''}${H.filter === k ? ' on' : ''}`, onclick: () => setFilter(k) }, h('b', {}, String(n)), h('span', {}, label));

  return [
    h('header', { class: 'hm-head' },
      h('div', {},
        h('h1', {}, `${hello()}${name ? `, ${name}` : ''}.`),
        h('p', { class: 'muted' }, totals.you ? `${totals.you} email${totals.you === 1 ? '' : 's'} wait${totals.you === 1 ? 's' : ''} on you. Everything else the studio caught is below, with what it ran.` : 'Nothing waits on you. Here is everything the studio caught and what it ran.')),
      h('div', { class: 'row' },
        X.act('Check boards + Slack', async () => {
          await X.api('/api/scheduler/run', { method: 'POST' }).catch(() => {});
          await X.api('/api/slack/check', { method: 'POST' }).catch(() => {});
          H.data = await X.api('/api/home');
          X.refresh();
        }, 'small'),
        h('button', { class: 'small', onclick: () => X.askClaude('What needs me today? Look at the studio and the new Slack messages, and give me a short list in order, each with what to do.') }, 'Ask Claude what’s next'))),

    h('div', { class: 'hm-tiles' },
      tile(totals.caught, 'caught this week', 'all'),
      tile(totals.built, 'built this week', 'studio', 'info'),
      tile(totals.you, 'need you', 'you', 'warn'),
      tile(totals.client, 'wait on the client', 'client'),
      tile(totals.approved, 'approved', 'done', 'ok')),

    live.current ? h('section', { class: 'hm-live' },
      h('span', { class: 'hm-pulse' }),
      h('b', {}, live.current.title),
      h('span', { class: 'muted' }, ` · ${(live.current.steps || []).slice(-1)[0]?.now || (live.current.steps || []).slice(-1)[0]?.label || 'Starting'}`),
      live.queue?.length ? h('span', { class: 'muted small' }, ` · ${live.queue.length} more in the queue`) : null) : null,

    h('div', { class: 'row spread hm-bar' },
      h('h2', {}, 'Latest requests detected and executed'),
      h('div', { class: 'hm-filters', role: 'tablist' }, FILTERS.map(([k, label]) => h('button', { role: 'tab', 'aria-selected': String(H.filter === k), class: H.filter === k ? 'on' : '', onclick: () => setFilter(k) }, label, h('span', { class: 'muted' }, ` ${count(k)}`))))),

    shown.length
      ? h('ol', { class: 'hm-list' }, shown.slice(0, H.more).map((x) => row(h, x)))
      : h('p', { class: 'muted hm-empty' }, H.filter === 'you' ? 'Nothing waits on you.' : 'Nothing here.'),
    shown.length > H.more ? h('button', { class: 'small ghost hm-more', onclick: () => { H.more += 25; X.refresh(); } }, `Show ${Math.min(25, shown.length - H.more)} more`) : null,
  ];
}

function setFilter(k) {
  H.filter = k;
  H.more = 25;
  try { localStorage.setItem('es.home', k); } catch {}
  H.X.refresh();
}

function row(h, x) {
  const X = H.X;
  const [tone, who] = WHO[x.next.who] || WHO.studio;
  const live = x.kind === 'email' ? X.liveJob?.({ brand: x.brand, id: x.id }) : null;
  const caught = x.detectedAt ? X.ago(x.detectedAt) : null;
  const open = () => openIt(x);
  const steps = [{ label: `Caught${x.sourceNote ? ` from ${x.sourceNote}` : ''}`, tone: 'ok', at: x.detectedAt }, ...(x.steps || [])];
  return h('li', { class: `hm-row${x.next.who === 'you' ? ' you' : ''}`, tabindex: 0, onclick: (e) => { if (!e.target.closest('a,button')) open(); }, onkeydown: (e) => { if (e.key === 'Enter') open(); } },
    h('div', { class: 'hm-src', title: x.source }, SRC[x.source] || '•'),
    h('div', { class: 'hm-body' },
      h('div', { class: 'hm-title' },
        h('b', {}, x.kind === 'slack' ? `“${x.title}”` : short(x.title, x.brandName)),
        h('span', { class: 'muted small' }, [x.brandName, x.source, caught ? `caught ${caught}` : null, sendLabel(x.send)].filter(Boolean).join(' · '))),
      h('div', { class: 'hm-steps' },
        steps.map((s, i) => h('span', { class: `hm-step ${s.tone || ''}`, title: [s.note, s.at ? new Date(s.at).toLocaleString() : null].filter(Boolean).join('\n') || null }, i ? h('i', { 'aria-hidden': 'true' }, '→') : null, s.label)),
        live ? h('span', { class: 'hm-step live' }, h('i', { 'aria-hidden': 'true' }, '→'), live.state === 'running' ? `Running: ${live.step}` : `Queued (${live.ahead} ahead)`) : null)),
    h('div', { class: 'hm-side' },
      h('span', { class: `pill ${tone}` }, x.next.who === 'done' ? x.next.text : `${who}: ${x.next.text}`),
      h('div', { class: 'row' },
        x.url ? h('a', { href: x.url, target: '_blank', rel: 'noopener', class: 'small' }, x.source === 'Slack' ? 'Slack ↗' : `${x.source} ↗`) : null,
        x.figmaUrl ? h('a', { href: x.figmaUrl, target: '_blank', rel: 'noopener', class: 'small' }, 'Figma ↗') : null,
        x.cost ? h('span', { class: 'muted small mono' }, `$${x.cost.toFixed(2)}`) : null)),
  );
}

function openIt(x) {
  const X = H.X;
  if (x.kind === 'slack') {
    slackState.open = true;
    X.refresh();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  const b = (H.canvas?.brands || []).find((y) => y.slug === x.brand);
  const c = b?.cards.find((y) => y.id === x.id);
  if (c) openEmail(X, c, H.canvas);
  else if (x.url) window.open(x.url, '_blank', 'noopener');
  else X.toast('Open the Studio to see this email.', true);
}
