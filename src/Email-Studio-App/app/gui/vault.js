// The brief vault, visual: real briefs next to the designs they became, and a way to take one to another brand.
//   Gallery  · every email the studio built, as a picture (client-approved first), filtered by kind and brand
//   Detail   · the brief (subject, preview, every copy slot) | the design it became (row by row) | Make it yours
//   Make it yours · pick a brand, a name and a date; the studio writes that brand's brief with the same slots, then builds
//                   from this exact Figma frame in the other brand's look and voice (POST /api/vault/replicate)
// The written templates (one per kind of email, with angles) stay one tab over.
const V = { X: null, el: null, data: null, tab: 'proven', q: '', kind: '', brand: '', approved: false, cur: null, f: null, done: null };
const short = (t, brand) => {
  let s = String(t || '').replace(/^\([A-Z0-9]{1,6}\)\s*\d{6}\s*\|\s*/, '');
  if (brand) s = s.replace(new RegExp(`^${String(brand).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–·:|]\\s*`, 'i'), '');
  return s || t;
};
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plusDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const nextDow = (dow) => { const d = new Date(); d.setDate(d.getDate() + ((dow + 7 - d.getDay()) % 7 || 7)); return d; };
const PROV = [[/kept|copied/i, 'plain', 'Kept'], [/substitut|swap/i, 'info', 'Swapped'], [/infer|new|made/i, 'warn', 'Made'], [/brief/i, 'ok', 'Brief'], [/remix/i, 'info', 'Remixed']];
const prov = (p) => PROV.find(([re]) => re.test(p || '')) || [null, 'plain', p || 'Row'];

export async function openVault(X, { templates = null } = {}) {
  V.X = X;
  V.templates = templates;
  V.cur = null; V.done = null;
  const h = X.h;
  const close = () => { V.el?.classList.remove('open'); const el = V.el; setTimeout(() => el?.remove(), 220); V.el = null; window.removeEventListener('keydown', esc); };
  const esc = (e) => { if (e.key !== 'Escape' || e.target.closest?.('input, textarea, select')) return; if (V.cur) { V.cur = null; V.done = null; draw(); } else close(); };
  V.close = close;
  V.panel = h('div', { class: 'vx', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Brief vault' });
  V.el = h('div', { class: 'vx-wrap' }, h('div', { class: 'vx-back', onclick: close }), V.panel);
  document.body.append(V.el);
  window.addEventListener('keydown', esc);
  requestAnimationFrame(() => V.el?.classList.add('open'));
  setTimeout(() => V.el?.classList.add('open'), 60); // rAF waits while the window is in the background
  draw();
  if (!V.data) { V.data = await X.api('/api/vault/gallery').catch((e) => ({ emails: [], error: e.message })); draw(); }
}

function draw() {
  if (!V.panel) return;
  const X = V.X, h = X.h;
  const n = V.data?.emails?.length;
  V.X.put(V.panel,
    h('header', { class: 'vx-head' },
      h('div', {},
        h('h2', {}, 'Brief vault'),
        h('p', {}, V.cur ? 'The brief, the design it became, and the same design for any brand.' : 'Real briefs next to the designs they became. Take any of them to another brand: same layout, that brand’s look and voice.')),
      h('div', { class: 'row' },
        h('div', { class: 'vx-tabs', role: 'tablist' },
          h('button', { role: 'tab', 'aria-selected': String(V.tab === 'proven'), class: V.tab === 'proven' ? 'on' : '', onclick: () => { V.tab = 'proven'; draw(); } }, 'From real emails', n ? h('span', {}, n) : null),
          h('button', { role: 'tab', 'aria-selected': String(V.tab === 'tpl'), class: V.tab === 'tpl' ? 'on' : '', onclick: () => { V.close(); V.templates?.(); } }, 'Written templates')),
        h('button', { class: 'icon', 'aria-label': 'Close (Esc)', onclick: V.close }, '✕'))),
    h('div', { class: 'vx-body' }, !V.data ? h('div', { class: 'vx-loading' }, h('span', { class: 'spin' }), ' Reading the studio’s emails…') : V.cur ? detail(h) : grid(h)));
}

// ---- the gallery -------------------------------------------------------------------------------------------------------------
function grid(h) {
  const all = V.data.emails || [];
  const kinds = [...new Set(all.map((e) => e.kind))];
  const brands = [...new Map(all.map((e) => [e.brand, e.brandName])).entries()];
  const q = V.q.toLowerCase();
  const shown = all.filter((e) => (!V.kind || e.kind === V.kind) && (!V.brand || e.brand === V.brand) && (!V.approved || e.approved) && (!q || `${e.title} ${e.brandName} ${e.kind} ${e.subject || ''}`.toLowerCase().includes(q)));
  const find = h('input', { type: 'search', class: 'vx-find', placeholder: 'Find: “welcome”, “black friday”, “gift”…', value: V.q, 'aria-label': 'Search the vault' });
  find.addEventListener('input', () => { V.q = find.value; const g = grid(h); V.panel.querySelector('.vx-gallery')?.replaceWith(g); g.querySelector('.vx-find').focus(); const el = g.querySelector('.vx-find'); el.setSelectionRange(el.value.length, el.value.length); });
  return h('div', { class: 'vx-gallery' },
    h('div', { class: 'vx-filters' },
      find,
      h('div', { class: 'vx-chips' },
        h('button', { class: `chipbtn${!V.kind ? ' on' : ''}`, onclick: () => { V.kind = ''; draw(); } }, 'All kinds'),
        kinds.map((k) => h('button', { class: `chipbtn${V.kind === k ? ' on' : ''}`, onclick: () => { V.kind = V.kind === k ? '' : k; draw(); } }, k, h('b', {}, ` ${all.filter((e) => e.kind === k).length}`)))),
      h('select', { class: 'vx-sel', 'aria-label': 'Brand', onchange: (e) => { V.brand = e.target.value; draw(); } }, h('option', { value: '' }, 'All brands'), brands.map(([s, nm]) => h('option', { value: s, selected: V.brand === s }, nm))),
      h('label', { class: 'vx-check' }, h('input', { type: 'checkbox', checked: V.approved, onchange: (e) => { V.approved = e.target.checked; draw(); } }), 'Client-approved only')),
    shown.length ? h('ol', { class: 'vx-grid' }, shown.map((e, i) => h('li', { style: { '--j': Math.min(i, 10) } },
      h('button', { class: 'vx-card', onclick: () => { V.cur = e; V.done = null; V.f = null; draw(); V.panel.querySelector('.vx-body').scrollTop = 0; } },
        h('span', { class: 'vx-pic' }, e.img ? h('img', { src: e.img, alt: '', loading: 'lazy', onerror: (ev) => ev.target.remove() }) : null,
          e.approved ? h('span', { class: 'tag ok vx-pic-tag' }, 'Client-approved') : null),
        h('span', { class: 'vx-card-b' },
          h('b', {}, short(e.title, e.brandName)),
          h('span', { class: 'meta' }, h('span', {}, e.brandName), h('span', {}, e.kind), h('span', {}, `${e.lines.length || '—'} copy slots`))))))) : h('p', { class: 'vx-empty' }, V.data.error || 'Nothing matches.'));
}

// ---- one email: the brief | the design | make it yours --------------------------------------------------------------------------
function detail(h) {
  const e = V.cur;
  const X = V.X;
  // the brief, grouped by section, the way the copywriter wrote it
  const groups = [];
  for (const l of e.lines) { const g = groups[groups.length - 1]; if (g && g.section === l.section) g.items.push(l); else groups.push({ section: l.section, items: [l] }); }
  const asTemplate = () => ['# Studio brief', '', '## The email', '', 'Email: ', 'Send date: ', e.subject ? 'Subject: ' : null, e.preview ? 'Preview: ' : null, '',
    ...groups.flatMap((g) => [`## ${g.section || 'Body'}`, '', ...g.items.map((l) => `${l.label || 'Line'}: `), '']),
    `## Notes for the designer`, '', `Built like “${short(e.title, e.brandName)}” (${e.brandName}): ${e.rows.map((r) => r.name).join(' → ')}`].filter((x) => x !== null).join('\n');
  const copy = async (t, msg) => { try { await navigator.clipboard.writeText(t); X.toast(msg); } catch { X.toast('Select the text and copy it.', true); } };
  return h('div', { class: 'vx-detail' },
    h('div', { class: 'vx-crumb' }, h('button', { class: 'linkish', onclick: () => { V.cur = null; V.done = null; draw(); } }, '← All briefs'),
      h('span', { class: 'meta' }, [e.brandName, e.kind, `v${e.version}`, e.approved ? 'client-approved' : e.copyVerdict ? `copy ${String(e.copyVerdict).toLowerCase()}` : null].filter(Boolean).join(' • '))),
    h('h3', { class: 'vx-title' }, short(e.title, e.brandName)),
    h('div', { class: 'vx-cols' },
      // 1 · the brief
      h('section', { class: 'ui-card vx-brief' },
        h('header', { class: 'card-h' }, h('span', {}, '1 · The brief'), h('span', { class: 'meta' }, `${e.lines.length} copy slots`)),
        h('div', { class: 'vx-scroll' },
          e.subject || e.preview ? h('div', { class: 'vx-inbox' }, e.subject ? h('div', {}, h('span', {}, 'Subject'), h('b', {}, e.subject)) : null, e.preview ? h('div', {}, h('span', {}, 'Preview'), h('i', {}, e.preview)) : null) : null,
          groups.length ? groups.map((g) => h('div', { class: 'vx-group' }, h('div', { class: 'vx-sec' }, g.section || 'Body'), g.items.map((l) => h('div', { class: 'vx-line' }, l.label ? h('span', {}, l.label) : null, h('p', {}, l.text)))))
            : h('p', { class: 'meta vx-pad' }, 'The copy check hasn’t read this brief line by line yet.')),
        h('footer', { class: 'vx-foot' },
          h('button', { class: 'small', onclick: () => copy(asTemplate(), 'Copied as a blank template: same slots, ready for any brand.') }, 'Copy as a blank template'),
          h('button', { class: 'small ghost', onclick: () => copy([e.subject && `Subject: ${e.subject}`, e.preview && `Preview: ${e.preview}`, ...e.lines.map((l) => `${[l.section, l.label].filter(Boolean).join(' · ')}: ${l.text}`)].filter(Boolean).join('\n'), 'Copied the brief.') }, 'Copy the brief'))),
      // 2 · the design it became
      h('section', { class: 'ui-card vx-design' },
        h('header', { class: 'card-h' }, h('span', {}, '2 · The design it became'), e.figmaUrl ? h('a', { href: e.figmaUrl, target: '_blank', rel: 'noopener', class: 'meta' }, 'Figma ↗') : null),
        h('div', { class: 'vx-scroll vx-shot' }, e.img ? h('img', { src: e.img, alt: short(e.title, e.brandName) }) : h('p', { class: 'meta vx-pad' }, 'No render of this version.')),
        e.rows.length ? h('footer', { class: 'vx-rows' }, e.rows.map((r, i) => { const [, tone, l] = prov(r.provenance); return h('span', { class: 'vx-row', title: r.note || '' }, h('i', {}, String.fromCharCode(65 + (i % 26))), r.name.replace(/\s*\(.*$/, ''), h('span', { class: `tag ${tone}` }, l)); })) : null),
      // 3 · make it yours
      makeItYours(h, e)));
}

function makeItYours(h, e) {
  const X = V.X;
  const brands = X.brands();
  const f = (V.f ||= { brand: brands.find((b) => b.slug !== e.brand)?.slug || brands[0]?.slug || '', name: '', send: '', offer: '', goal: '', mode: 'draft', copy: '' });
  const bName = () => brands.find((b) => b.slug === f.brand)?.name || 'this brand';
  if (V.done) return h('section', { class: 'ui-card vx-make vx-done' },
    h('div', { class: 'vx-done-b' },
      h('span', { class: 'vx-ok', 'aria-hidden': 'true' }, '✓'),
      h('b', {}, `${bName()} is building it`),
      h('p', {}, `“${V.done.name}” is on the board, built from ${e.brandName}’s frame in ${bName()}’s look${f.mode === 'draft' ? ', with the copy drafted in its voice (marked for the client’s OK)' : ''}. Follow it in Live on the Overview.`),
      h('div', { class: 'row' }, h('button', { class: 'ink', onclick: () => { V.close(); X.go('overview'); } }, 'Watch it'), h('button', { onclick: () => { V.done = null; V.f = null; draw(); } }, 'Another brand'))));
  const bind = (k, el) => { el.value = f[k] || ''; el.addEventListener('input', () => { f[k] = el.value; }); return el; };
  const send = bind('send', h('input', { type: 'date' }));
  const steps = [
    `Starts from this exact frame: ${e.rows.length ? `${e.rows.length} rows, same order` : 'same layout'}.`,
    `Restyled to ${bName()}: its logo, colours, type and photos (BRAND.md).`,
    f.mode === 'draft' ? `Copy written in ${bName()}’s voice for the same ${e.lines.length || ''} slots: no invented prices or codes.` : 'Your copy, word for word, slot by slot.',
    'The Bouncer checks it, then it waits on you in Review.',
  ];
  return h('section', { class: 'ui-card vx-make' },
    h('header', { class: 'card-h' }, h('span', {}, '3 · Make it yours'), h('span', { class: 'meta' }, 'one build, about 15 min')),
    h('div', { class: 'vx-form' },
      h('label', { class: 'nd-f' }, h('span', { class: 'nd-l' }, 'For'),
        brands.length > 1 ? h('div', { class: 'vx-brands' }, brands.map((b) => h('button', { type: 'button', class: f.brand === b.slug ? 'on' : '', onclick: () => { f.brand = b.slug; draw(); } }, h('i', {}, b.name.slice(0, 1)), b.name))) : h('b', {}, bName())),
      h('label', { class: 'nd-f' }, h('span', { class: 'nd-l' }, 'Name'), bind('name', h('input', { placeholder: `e.g. ${e.kind === 'Sale' ? '20% off sitewide' : e.kind === 'Welcome' ? 'Welcome email' : 'New collection'}`, autocomplete: 'off' }))),
      h('label', { class: 'nd-f' }, h('span', { class: 'nd-l' }, 'Send'), send,
        h('div', { class: 'nd-quick' }, [['Tomorrow', plusDays(1)], ['Friday', nextDow(5)], ['Next Mon', nextDow(1)]].map(([l, d]) => h('button', { type: 'button', class: 'chipbtn', onclick: () => { f.send = send.value = iso(d); } }, l)))),
      h('label', { class: 'nd-f' }, h('span', { class: 'nd-l' }, 'Offer'), bind('offer', h('input', { placeholder: 'e.g. 20% off · code GIFT20 · ends Sunday (optional)' }))),
      h('div', { class: 'nd-f' }, h('span', { class: 'nd-l' }, 'Copy'),
        h('div', { class: 'nd-seg' }, [['draft', 'Write it for me'], ['mine', 'I have the copy']].map(([k, l]) => h('button', { type: 'button', class: f.mode === k ? 'on' : '', onclick: () => { f.mode = k; draw(); } }, l))),
        f.mode === 'mine' ? bind('copy', h('textarea', { rows: 6, placeholder: 'Paste it in any format. Every word is used as written.' })) : null),
      h('ol', { class: 'vx-steps' }, steps.map((s) => h('li', {}, s)))),
    h('footer', { class: 'vx-foot' },
      X.act(`Build it for ${bName()}`, async () => {
        if (!f.brand) throw new Error('Pick a brand.');
        if (!f.name.trim()) throw new Error('Give it a name.');
        const r = await X.api('/api/vault/replicate', { method: 'POST', body: { from: { brand: e.brand, id: e.id }, brand: f.brand, name: f.name.trim(), send: f.send, offer: f.offer, goal: f.goal, copy: f.mode === 'mine' ? f.copy : '', draftCopy: f.mode === 'draft' } });
        V.done = { name: f.name.trim(), ...r };
        draw();
      }, 'ink')));
}
