// The setup card for a brand the studio doesn't know yet (a lead, or a client that was never added).
// It shows in the chat the moment a message names a new website, before Claude is asked anything: the brand as the app
// just read it from its site (logo, colours, font, language, products, its story), and six quick choices. One press
// sends the lot to Claude, which then only has to write the briefs and queue the builds.
const LD = new Map(); // per card: what was read, what can be chosen, what is chosen
const KEEP = 'es.lead';
const saved = () => { try { return JSON.parse(localStorage.getItem(KEEP) || '{}') || {}; } catch { return {}; } };
const mins = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m < 90 ? `${m} min` : `${(m / 60).toFixed(1).replace(/\.0$/, '')} h`; };
const MAKES = [['one', 'One email'], ['welcome', 'Welcome series'], ['concepts', 'Campaign concepts'], ['deck', 'Replicate the deck']];

function stateOf(key, lead) {
  if (!LD.has(key)) {
    const s = saved();
    LD.set(key, { key, lead, card: null, opts: null, err: null, busy: false, name: null,
      // what they wrote wins ("a welcome series", "5 concepts", "replicate this deck"); then what they picked last time
      sel: { kind: s.kind === 'client' ? 'client' : 'lead', workspace: s.workspace || null, make: lead.guess?.make && (lead.guess.make !== 'deck' || lead.figma?.length) ? lead.guess.make : MAKES.some((m) => m[0] === s.make && m[0] !== 'deck') ? s.make : 'one', count: Math.min(12, Math.max(2, Number(lead.guess?.count) || Number(s.count) || 5)), from: s.from || 'closest', research: s.research !== false, copy: s.copy === 'mine' ? 'mine' : 'draft' } });
  }
  return LD.get(key);
}

// lead: the message's lead record · on: { start(settings), skip() } · redraw: draw this card again
export function leadCard(X, key, lead, on) {
  const h = X.h;
  if (lead.state !== 'setup') return doneCard(X, lead, LD.get(key)?.card);
  const st = stateOf(key, lead);
  const el = h('div', { class: 'ld-card', 'data-lead': key });
  const draw = () => { if (el.isConnected || !el.firstChild) paint(X, el, st, on, draw); };
  if (!st.opts && !st.loadingOpts) {
    st.loadingOpts = true;
    X.api('/api/lead/spot', { method: 'POST', body: { text: lead.url } }).then((r) => {
      st.opts = r.options || { workspaces: [], brands: [], designs: 0, build: { ms: 11 * 60000, usd: null } };
      if (!st.opts.workspaces.some((w) => w.slug === st.sel.workspace)) st.sel.workspace = st.opts.workspaces[0]?.slug || null;
      if (st.sel.from !== 'closest' && !st.opts.brands.some((b) => b.slug === st.sel.from)) st.sel.from = 'closest';
      draw();
    }).catch(() => { st.opts = { workspaces: [], brands: [], designs: 0, build: { ms: 11 * 60000, usd: null } }; draw(); });
  }
  if (!st.card && !st.reading) {
    st.reading = true;
    X.api('/api/lead/read', { method: 'POST', body: { url: lead.url } }).then((c) => { st.card = c; st.name = st.name ?? c.name; draw(); }).catch((e) => { st.card = { host: lead.host, name: lead.host, error: e.message, pages: [] }; st.name = st.name ?? lead.host; draw(); });
  }
  paint(X, el, st, on, draw);
  return el;
}

function logoOf(h, c, host) {
  const col = c?.themeColor || c?.colours?.[0]?.value || 'var(--surface-2)';
  if (c?.logo) return h('span', { class: 'ld-logo pic' }, h('img', { src: c.logo, alt: '', referrerpolicy: 'no-referrer', onerror: (e) => { const p = e.target.parentNode; p.classList.remove('pic'); p.style.background = col; p.textContent = (c.name || host || '?').slice(0, 1).toUpperCase(); } }));
  return h('span', { class: 'ld-logo', style: { background: col } }, (c?.name || host || '?').slice(0, 1).toUpperCase());
}
function facts(h, c) {
  if (!c) return h('div', { class: 'ld-facts reading' }, h('i', { class: 'cl-ring' }), 'Reading its website: logo, colours, products, its story…');
  if (c.error) return h('div', { class: 'ld-facts bad' }, c.error, ' You can still set it up; Claude will work from what you wrote.');
  const out = [];
  if (c.colours?.length) out.push(h('span', { class: 'ld-fact' }, h('span', { class: 'ld-sw' }, c.colours.slice(0, 5).map((x) => h('i', { style: { background: x.value }, title: x.value })))));
  if (c.fonts?.[0]) out.push(h('span', { class: 'ld-fact' }, h('b', {}, c.fonts[0].value), ' font'));
  if (c.language?.name) out.push(h('span', { class: 'ld-fact' }, c.language.name));
  if (c.platform) out.push(h('span', { class: 'ld-fact' }, c.platform));
  if (c.products?.length) out.push(h('span', { class: 'ld-fact ok' }, `${c.products.length} products with prices`));
  if (c.about) out.push(h('span', { class: `ld-fact ${c.about.error ? 'warn' : 'ok'}`, title: c.about.url }, c.about.text ? 'Its story: read' : c.about.pictures?.length ? `Its story: in ${c.about.pictures.length} picture${c.about.pictures.length === 1 ? '' : 's'}, kept for Claude` : 'Its story page couldn’t be read'));
  if (c.offers?.length) out.push(h('span', { class: 'ld-fact', title: c.offers.join(' · ') }, `Offer on site: ${c.offers[0]}`));
  if (c.signup && !c.signup.form) out.push(h('span', { class: 'ld-fact warn' }, 'No newsletter signup on the site'));
  return h('div', { class: 'ld-facts' }, out);
}

function paint(X, el, st, on, draw) {
  const h = X.h, c = st.card, o = st.opts, s = st.sel, lead = st.lead;
  const pick = (k, v) => { s[k] = v; draw(); };
  const chip = (k, v, label, extra = null, title = null) => h('button', { type: 'button', class: `ld-chip${s[k] === v ? ' on' : ''}`, 'aria-pressed': String(s[k] === v), title, onclick: () => pick(k, v) }, label, extra ? h('span', { class: 'ld-chip-x' }, extra) : null);
  const row = (label, ...kids) => h('div', { class: 'ld-row' }, h('span', { class: 'ld-lab' }, label), h('div', { class: 'ld-opts' }, ...kids));
  const counted = ['welcome', 'concepts'].includes(s.make);
  const n = s.make === 'one' ? 1 : counted ? s.count : 0;
  const deck = s.make === 'deck';
  const b = o?.build || { ms: 11 * 60000, usd: null };
  const settings = () => ({ name: (st.name || '').trim() || c?.name || lead.host, kind: s.kind, workspace: s.workspace, make: s.make, count: s.count, from: s.from, research: s.research, copy: s.copy });
  const go = async (how) => {
    if (st.busy) return;
    st.busy = how; st.err = null; draw();
    try { localStorage.setItem(KEEP, JSON.stringify({ ...s, make: s.make === 'deck' ? 'one' : s.make })); } catch {}
    try { await (how === 'skip' ? on.skip() : on.start({ ...settings(), go: how })); } catch (e) { st.busy = false; st.err = e.message; draw(); }
  };
  el.replaceChildren(
    h('div', { class: 'ld-top' },
      logoOf(h, c, lead.host),
      h('div', { class: 'ld-who' },
        h('span', { class: 'ld-kicker' }, 'New to your studio'),
        h('input', { class: 'ld-name', value: st.name ?? (c?.name || ''), placeholder: lead.host, 'aria-label': 'Brand name', spellcheck: 'false', oninput: (e) => { st.name = e.target.value; } }),
        h('a', { class: 'ld-host', href: lead.url, target: '_blank', rel: 'noopener' }, lead.host, ' ↗'),
        c?.description ? h('p', { class: 'ld-desc' }, c.description) : null)),
    facts(h, c),
    c?.products?.length ? h('div', { class: 'ld-prods' }, c.products.slice(0, 6).map((p) => h('span', { class: 'ld-prod', title: p.name }, p.image ? h('img', { src: p.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() }) : null, h('b', {}, p.name), p.price ? h('span', {}, p.price) : null))) : null,
    h('div', { class: 'ld-rows' },
      row('Who is it', chip('kind', 'lead', 'A lead', 'not a client yet'), chip('kind', 'client', 'A new client')),
      s.kind === 'lead'
        ? row('File it under', o ? (o.workspaces.length ? o.workspaces.map((w) => chip('workspace', w.slug, w.name, w.prospects ? `${w.prospects} lead${w.prospects === 1 ? '' : 's'}` : null)) : h('span', { class: 'ld-note' }, 'A new “Prospects” workspace is made for your leads.')) : h('span', { class: 'ld-note' }, '…'))
        : row('File it under', h('span', { class: 'ld-note' }, 'Its own place in Brands, named after it. Its look comes from its website until you have approved emails to learn from.')),
      row('Make', MAKES.filter((m) => m[0] !== 'deck' || lead.figma?.length).map(([k, label]) => chip('make', k, label)),
        counted ? h('span', { class: 'ld-count' }, h('button', { type: 'button', 'aria-label': 'Fewer', disabled: s.count <= 2 ? '' : null, onclick: () => pick('count', Math.max(2, s.count - 1)) }, '−'), h('b', {}, String(s.count)), h('button', { type: 'button', 'aria-label': 'More', disabled: s.count >= 12 ? '' : null, onclick: () => pick('count', Math.min(12, s.count + 1)) }, '+')) : null),
      row('Start layouts from', chip('from', 'closest', 'The closest of all my designs', o?.designs ? String(o.designs) : null, 'Before each build the studio picks the closest approved layout across every brand'), (o?.brands || []).slice(0, 6).map((x) => chip('from', x.slug, x.name, String(x.designs), `Only ${x.name}’s ${x.designs} designs`))),
      row('Research', chip('research', true, 'Website + web search', 'reviews, press, similar brands'), chip('research', false, 'Its website only', 'fastest')),
      row('Copy', chip('copy', 'draft', 'The studio drafts it', c?.language?.name ? `in ${c.language.name}` : null), chip('copy', 'mine', 'I’ll give the copy'))),
    st.err ? h('p', { class: 'cl-error' }, st.err) : null,
    h('div', { class: 'ld-foot' },
      h('span', { class: 'ld-est' }, deck ? 'Claude reads the deck first and comes back with a plan. Nothing is built yet.' : [h('b', {}, `${n} build${n === 1 ? '' : 's'}`), ` · about ${mins(n * b.ms)}`, b.usd ? ` · roughly $${Math.max(1, Math.round(n * b.usd))} of your Claude usage` : '', n > 1 ? ', one after the other' : '']),
      h('span', { class: 'ld-acts' },
        h('button', { type: 'button', class: 'linkish ld-skip', disabled: st.busy ? '' : null, onclick: () => go('skip') }, 'Skip, just ask Claude'),
        deck ? null : h('button', { type: 'button', class: 'small', disabled: st.busy ? '' : null, onclick: () => go('plan') }, st.busy === 'plan' ? 'Starting…' : 'Plan first'),
        h('button', { type: 'button', class: 'small ink', disabled: st.busy ? '' : null, onclick: () => go(deck ? 'plan' : 'build') }, st.busy === 'build' || (deck && st.busy === 'plan') ? 'Starting…' : deck ? 'Read the deck and plan →' : 'Build now →'))));
}

// once it was used: what was set up, small
function doneCard(X, lead, card) {
  const h = X.h, s = lead.settings || {};
  const what = lead.make?.kind === 'deck' ? 'a replica of the deck' : lead.make?.kind === 'welcome' ? `welcome series of ${lead.make.count}` : lead.make?.kind === 'concepts' ? `${lead.make.count} campaign concepts` : 'one email';
  return h('div', { class: 'ld-card done' },
    h('div', { class: 'ld-top' },
      logoOf(h, card, lead.host),
      h('div', { class: 'ld-who' },
        h('span', { class: 'ld-kicker ok' }, s.kind === 'client' ? 'Added as a new client' : 'Added as a lead'),
        h('b', { class: 'ld-name-done' }, lead.name || lead.host),
        h('span', { class: 'ld-sum' }, [lead.workspace?.name ? `in ${lead.workspace.name}` : null, what, s.from && s.from !== 'closest' ? 'layouts from one brand' : 'layouts from the closest designs', s.research ? 'web research' : 'website only', s.copy === 'mine' ? 'your copy' : 'studio-drafted copy', lead.go === 'build' ? 'building' : 'plan first'].filter(Boolean).join(' · '))),
      lead.workspace?.slug && lead.prospect?.slug ? h('button', { class: 'small ld-board', title: 'Every picture found for it, with where it came from. Pick what the emails may use.', onclick: () => X.openBoard?.(lead.workspace.slug, lead.prospect.slug) }, 'Pictures & sources') : null));
}
