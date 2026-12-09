// 0 · Brief: everything before a design exists. The boards' tasks synced in, each brief's readiness (is the copy there,
// are the assets, is anything flagged), the brand's context and rules, and the brief vault to start a brief from.
//   Next up   · what to design next, by send date, each with what it still needs
//   Every email of every brand, as a list, board, calendar or gallery, is the next stage: 1 · Design
import { openEmail } from './flow.js';

const B = { root: null, data: null, lib: null, vault: null, vq: '', vcat: '', X: null };

const short = (t, brand) => {
  let s = String(t || '').replace(/^\([A-Z0-9]{1,6}\)\s*\d{6}\s*\|\s*/, '');
  if (brand) s = s.replace(new RegExp(`^${brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–·:]\\s*`, 'i'), '');
  return s || t;
};
const days = (s) => { if (!s) return null; const d = new Date(`${s}T00:00:00`), t = new Date(); t.setHours(0, 0, 0, 0); return Math.round((d - t) / 864e5); };
const when = (s) => { const n = days(s); return n == null ? 'No send date' : n < 0 ? `Sent ${-n}d ago` : n === 0 ? 'Sends today' : n === 1 ? 'Sends tomorrow' : `Sends in ${n}d`; };

// what a brief still needs, read from its first two stages (brief, assets) and its flags
function readiness(c) {
  const [brief = {}, assets = {}] = c.cells || [];
  const items = [];
  const cell = (x, name) => {
    if (x.s === 'done') items.push(['ok', `${name} ✓`]);
    else if (x.s === 'blocked') items.push(['bad', `${name}: ${x.text || 'blocked'}`]);
    else if (x.s === 'needs') items.push(['warn', `${name}: ${x.text || 'needs you'}`]);
    else if (x.s === 'working') items.push(['info', `${name}: reading…`]);
    else items.push(['', `${name}: ${x.text || 'not read yet'}`]);
  };
  cell(brief, 'Brief'); cell(assets, 'Assets');
  for (const f of c.flags || []) items.push(['warn', f]);
  const bad = items.some(([t]) => t === 'bad'), warn = items.some(([t]) => t === 'warn');
  const state = bad ? ['bad', 'Blocked'] : warn ? ['warn', 'Needs you'] : brief.s === 'done' ? ['ok', 'Ready to design'] : ['', 'Not read yet'];
  return { items, state };
}

export async function viewBrief(main, X) {
  B.X = X;
  main.classList.add('main-brief');
  if (!B.root) B.root = X.h('div', { class: 'bf' });
  main.append(B.root);
  draw();
  try {
    [B.data, B.lib] = await Promise.all([X.api('/api/canvas'), X.api('/api/library').catch(() => null)]);
    if (!B.vault) B.vault = await X.api('/api/brief-template').catch(() => null);
  } catch (e) { return X.toast(e.message, true); }
  if (B.root.isConnected) draw();
}

function draw() {
  const X = B.X, h = X.h;
  const brands = B.data?.brands || [];
  const head = h('div', { class: 'bf-head' },
    h('div', {}, h('h2', {}, 'Brief'), h('p', { class: 'muted small' }, 'Tasks from your boards, what each brief still needs, and the brand rules the design will follow.')),
    h('div', { class: 'row' },
      X.act('Sync boards', async () => { for (const b of brands) await X.api(`/api/brands/${b.slug}/sync`, { method: 'POST' }); B.data = await X.api('/api/canvas'); draw(); X.toast('Every board read again: tasks, linked docs and comments.'); }, 'small'),
      h('button', { class: 'small primary', onclick: () => X.openAddBriefs(X.currentBrand?.() || brands[0]?.slug, async () => { B.data = await X.api('/api/canvas'); draw(); }) }, '＋ Add a brief')));
  X.put(B.root, head, h('div', { class: 'bf-cols' }, h('div', { class: 'bf-main' }, contextStrip(brands), nextUp(brands)), vaultPanel()));
}

// each brand: when its board was last read, anything that failed, how much of its library the designs can draw on
function contextStrip(brands) {
  const X = B.X, h = X.h;
  if (!brands.length) return h('p', { class: 'muted' }, B.data ? 'No brands yet.' : 'Loading…');
  const lib = Object.fromEntries((B.lib?.brands || []).map((b) => [b.slug, b]));
  return h('div', { class: 'bf-brands' }, brands.map((b) => {
    const L = lib[b.slug], errs = (b.errors || []).length;
    return h('div', { class: `bf-brand${errs ? ' bad' : ''}`, title: errs ? b.errors.map((e) => e.message || e).join('\n') : '' },
      h('b', {}, b.name),
      h('span', { class: 'muted small' }, b.syncedAt ? `Board read ${X.ago(b.syncedAt)}` : 'Board not read yet'),
      h('span', { class: 'small' }, `${(L?.templates || []).length} in the library${(L?.fonts || []).length || (L?.colours || []).length ? ' · brand kit' : ''}`),
      errs ? h('span', { class: 'small bad-t' }, `${errs} couldn't be read`) : null);
  }));
}

// what to design next: briefs without a design yet (or still before Build), by send date
function nextUp(brands) {
  const X = B.X, h = X.h;
  const list = brands.flatMap((b) => b.cards.map((c) => ({ b, c })))
    .filter(({ c }) => !c.email?.version && (c.current == null || c.current < 4))
    .sort((a, b2) => String(a.c.send || a.c.due || '9999').localeCompare(String(b2.c.send || b2.c.due || '9999')));
  if (!list.length) return h('div', { class: 'bf-empty' }, h('b', {}, 'Every brief has a design.'), h('p', { class: 'muted small' }, 'New tasks show up here when the boards are read. Start one from the brief vault, or add one by hand.'));
  const groups = [['Ready to design', 'ok'], ['Needs you', 'warn'], ['Blocked', 'bad'], ['Not read yet', ''], ['Past their send date', '']];
  const by = new Map(groups.map(([g]) => [g, []]));
  for (const x of list) { const r = readiness(x.c); const late = (days(x.c.send || x.c.due) ?? 0) < 0; by.get(late ? 'Past their send date' : r.state[1]).push({ ...x, r }); }
  const upcoming = list.length - by.get('Past their send date').length;
  return h('div', { class: 'bf-next' }, upcoming ? null : h('div', { class: 'bf-empty' }, h('b', {}, 'Nothing new to design.'), h('p', { class: 'muted small' }, 'Every upcoming brief has a design. New tasks show up here when the boards are read; or start one from the brief vault.')), groups.filter(([g]) => by.get(g).length).map(([g, tone]) => h('section', {},
    h('h3', {}, h('span', { class: `dot ${tone}` }), `${g} · ${by.get(g).length}`),
    by.get(g).map(({ b, c, r }) => h('div', { class: 'bf-row' },
      h('div', { class: 'bf-when' }, h('b', {}, c.send ? c.send.slice(5).replace('-', '/') : '—'), h('span', { class: 'muted small' }, when(c.send || c.due))),
      h('div', { class: 'bf-what' },
        h('div', { class: 'bf-title' }, h('span', { class: 'muted' }, `${b.name} · `), short(c.title, b.name)),
        h('div', { class: 'bf-chips' }, r.items.map(([t, l]) => h('span', { class: `chip ${t}` }, l)), c.template ? h('span', { class: 'chip' }, `Layout: ${c.template.name || c.template}`) : null)),
      h('div', { class: 'bf-acts' },
        c.url ? h('a', { class: 'btn small ghost', href: c.url, target: '_blank', rel: 'noopener' }, 'Task ↗') : null,
        h('button', { class: 'small', onclick: () => openEmail(X, c, B.data) }, 'Open brief')))))));
}

// the brief vault: one studio brief per kind of email, with the angles that work. Pick one to start from.
function vaultPanel() {
  const X = B.X, h = X.h;
  const all = B.vault?.vault || [];
  const cats = [...new Set(all.map((x) => x.category))];
  const q = B.vq.trim().toLowerCase();
  const shown = all.filter((x) => (!B.vcat || x.category === B.vcat) && (!q || `${x.name} ${x.when} ${x.category}`.toLowerCase().includes(q)));
  const input = h('input', { type: 'search', placeholder: 'Find a kind of email', value: B.vq, 'aria-label': 'Search the brief vault' });
  input.addEventListener('input', () => { B.vq = input.value; const p = vaultPanel(); document.querySelector('.bf-vault')?.replaceWith(p); p.querySelector('input')?.focus(); const el = p.querySelector('input'); el?.setSelectionRange(el.value.length, el.value.length); });
  return h('aside', { class: 'bf-vault' },
    h('div', { class: 'bf-vh' }, h('h3', {}, 'Brief vault'), h('span', { class: 'muted small' }, `${all.length} templates`)),
    h('p', { class: 'muted small' }, 'Start a brief from the kind of email it is: the labels the studio reads, the angles that work, the blocks to use.'),
    input,
    h('div', { class: 'bf-cats' }, h('button', { class: `chip${!B.vcat ? ' on' : ''}`, onclick: () => { B.vcat = ''; draw(); } }, 'All'), cats.map((c) => h('button', { class: `chip${B.vcat === c ? ' on' : ''}`, onclick: () => { B.vcat = B.vcat === c ? '' : c; draw(); } }, c))),
    h('div', { class: 'bf-vlist' }, B.vault ? (shown.length ? shown.map((x) => h('button', { class: 'bf-vi', onclick: () => X.openBriefTemplate(x.id) }, h('b', {}, x.name), h('span', { class: 'muted small' }, x.when))) : h('p', { class: 'muted small' }, 'Nothing matches.')) : h('p', { class: 'muted small' }, 'Loading…')),
    h('div', { class: 'row' }, h('button', { class: 'small ink', onclick: () => X.openBriefTemplate() }, 'Open the vault: real briefs → designs'), h('button', { class: 'small ghost', onclick: () => X.openBriefTemplate('studio-brief') }, 'The full studio brief')));
}
