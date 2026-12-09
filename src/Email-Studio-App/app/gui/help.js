// The Help center: one place to learn the studio.
//   Ask      · a question in your own words. The guide answers at once (plain search, free); Claude then writes a short
//              answer from the guide, with where it comes from, a tour to watch and the page to open.
//   Tours    · guided walks over the real screens: each step lights up the thing it talks about.
//   The path · how an email moves through the studio, stage by stage.
//   Guide    · every chapter, readable in the app, with a contents list and search.
const H = { X: null, root: null, data: null, chapter: null, section: null, q: '', ask: null, stage: 0 };
const TOUR = { id: null, i: 0, layer: null, timer: null, lastView: null };

export function viewHelp(main, helpers) {
  H.X = helpers;
  main.classList.add('main-canvas');
  if (!H.root) H.root = helpers.h('div', { class: 'hc' });
  main.append(H.root);
  // the app redraws its pages on live events: the Help center keeps what is on it (a question being typed, the place in a chapter)
  if (H.data) { if (!H.root.firstChild) draw(); }
  else helpers.api('/api/help').then((d) => { H.data = d; draw(); }).catch((e) => { H.data = { chapters: [], version: '' }; draw(); helpers.toast(e.message, true); });
}

// ---- Markdown → elements (the guide's own subset: headings, lists, tables, code, bold, links) ----------------------------------
function inline(text) {
  const h = H.X.h, out = [];
  const rx = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|\*[^*\s][^*]*\*)/g;
  let last = 0, m;
  while ((m = rx.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('**')) out.push(h('b', {}, inline(t.slice(2, -2))));
    else if (t.startsWith('`')) out.push(h('code', {}, t.slice(1, -1)));
    else if (t.startsWith('[')) { const [, label, url] = t.match(/^\[([^\]]+)\]\(([^)]+)\)$/); out.push(/^https?:/.test(url) ? h('a', { href: url, target: '_blank', rel: 'noopener' }, label) : h('span', {}, label)); }
    else out.push(h('i', {}, t.slice(1, -1)));
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
function md(text) {
  const h = H.X.h, out = [], lines = String(text || '').split('\n');
  let i = 0;
  const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    if (l.startsWith('```')) {
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) buf.push(lines[i++]);
      i++;
      out.push(h('pre', { class: 'hc-code' }, buf.join('\n')));
    } else if (/^#{2,4} /.test(l)) {
      out.push(h(l.startsWith('####') ? 'h5' : l.startsWith('###') ? 'h4' : 'h3', {}, inline(l.replace(/^#+ /, ''))));
      i++;
    } else if (l.trim().startsWith('|') && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) {
      const head = cells(l), rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(cells(lines[i++]));
      out.push(h('div', { class: 'hc-table' }, h('table', {}, h('thead', {}, h('tr', {}, head.map((c) => h('th', {}, inline(c))))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, inline(c)))))))));
    } else if (/^\s*(?:[-*]|\d+\.) /.test(l)) {
      const ordered = /^\s*\d+\. /.test(l), items = [];
      while (i < lines.length && (/^\s*(?:[-*]|\d+\.) /.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        if (/^\s*(?:[-*]|\d+\.) /.test(lines[i])) items.push(lines[i].replace(/^\s*(?:[-*]|\d+\.) /, ''));
        else items[items.length - 1] += ' ' + lines[i].trim();
        i++;
      }
      out.push(h(ordered ? 'ol' : 'ul', {}, items.map((t) => h('li', {}, inline(t)))));
    } else {
      const buf = [];
      while (i < lines.length && lines[i].trim() && !/^(```|#{2,4} |\s*(?:[-*]|\d+\.) )/.test(lines[i]) && !lines[i].trim().startsWith('|')) buf.push(lines[i++].trim());
      if (buf.length) out.push(h('p', {}, inline(buf.join(' '))));
      else i++;
    }
  }
  return out;
}

// ---- search (plain code, as you type) ------------------------------------------------------------------------------------------
const STOP = new Set('a an and are as at be by can do does for from how i in is it my of on or that the this to what when where which who why will with you your me we'.split(' '));
function search(q, max = 5) {
  const ws = [...new Set((String(q).toLowerCase().match(/[a-z0-9áéíóúñü]{2,}/g) || []).filter((w) => !STOP.has(w)))];
  if (!ws.length || !H.data) return [];
  const out = [];
  for (const c of H.data.chapters) for (const s of c.sections) {
    const title = `${c.title} ${s.title}`.toLowerCase(), body = s.md.toLowerCase();
    let score = 0, at = -1;
    for (const w of ws) {
      const stem = w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w;
      if (title.includes(stem)) score += 6;
      const k = body.indexOf(stem);
      if (k >= 0) { score += Math.min(body.split(stem).length - 1, 5) + 1; if (at < 0) at = k; }
    }
    if (score > 0) {
      const from = Math.max(0, at - 60);
      const snip = s.md.slice(from, from + 170).replace(/[*`#|]/g, '').replace(/\s+/g, ' ').trim();
      out.push({ chapter: c.id, chapterTitle: c.title, section: s.id, title: s.title, score, snip: (from ? '…' : '') + snip + '…' });
    }
  }
  return out.sort((a, b) => b.score - a.score).slice(0, max);
}

// ---- what is on the page --------------------------------------------------------------------------------------------------------
const ICON = { '00': '▶', '01': '◎', '02': '⇩', '03': '⚙', '04': '◈', '05': '▦', '06': '§', '07': '↻', '08': '▤', '09': '◔', '10': '✚', '11': '✳', '12': '❖' };
const BLURB = {
  '00': 'Install, sign in, run your first week. The three-step version.',
  '01': 'What the studio does, what it never does, and who does what.',
  '02': 'Mac, Windows and Linux, step by step, and how to fix an install.',
  '03': 'Claude, Figma, your board, Klaviyo and your first brand.',
  '04': 'How the studio studies a brand: the library and the rule book.',
  '05': 'From brief to approved email: plan, build, review, approve.',
  '06': 'The rules every build follows, and where they came from.',
  '07': 'What can run on its own, and what always waits for you.',
  '08': 'Where everything is kept, and working by hand in Claude Code.',
  '09': 'What it costs in usage, what stays on your computer.',
  '10': 'Something went wrong: symptoms and fixes.',
  '11': 'Everything the studio does, on one page.',
  '12': 'Every design you can work from; remix, present, connect Klaviyo.',
};
const STAGES = [
  ['Brief', 'Read from your board, a link or pasted text, with every linked doc.', '05-a-week'],
  ['Assets', 'Every file the client attached, plus product photos from the website.', '05-a-week'],
  ['Design', 'The closest approved design is picked by code. You can pick another.', '04-learning-a-brand'],
  ['Build', 'A new frame in your own Figma file, from the brand’s approved parts.', '05-a-week'],
  ['Bouncer', 'Every word checked against the brief and every client comment.', '06-the-rules'],
  ['Reviewer', 'Your calls, pinned on the email: fix it, leave it, or write your own.', '05-a-week'],
  ['Approved', 'Moved to Approved with the checklist to go through before export.', '05-a-week'],
  ['Library', 'On the client’s OK it becomes a template for future emails.', '04-learning-a-brand'],
];
const SUGGEST = ['How do I connect Klaviyo?', 'What does “Lends its structure” mean?', 'How do I add screenshots as references?', 'How do I run the setup again?', 'Why is a brief blocked?', 'What can run on its own?'];
const QUICK = [
  ['Verdicts', 'NOT READY: a hard rule failed or a row has no label. UNVERIFIED: no failures, but a person hasn’t confirmed the links and the HTML export. READY WITH SUBSTITUTIONS: all good; some photos or copy were swapped (listed). READY: all good.'],
  ['“Claude: sign in needed”', 'Settings → Connections → Sign in. A Terminal window opens; sign in to claude.ai in your browser.'],
  ['Figma says it needs authentication', 'Settings → Connections → Figma for Claude → Connect. Allow access in the browser. Then Test.'],
  ['A job failed', 'Activity shows why in one line. Press Retry. If it says “usage limit”, wait for your plan to reset. Every agent’s full log is in the logs folder.'],
  ['It bills an API key, not my plan', 'ANTHROPIC_API_KEY is set on your computer. Remove it from your shell profile, open a new terminal, sign in again.'],
  ['Where are my files?', 'Everything is in your studio folder (Settings → Open studio folder): brands/<brand>/ has the rule book, the library, the week plans and one folder per email. Back up that folder and you have everything.'],
];

function draw() {
  const X = H.X;
  X.put(H.root, H.chapter ? reader() : home());
  if (!H.chapter) { drawHits(); drawAsk(); }
}

function home() {
  const X = H.X, h = X.h;
  const input = h('input', { class: 'hc-q', type: 'text', placeholder: 'Ask anything: “how do I add a Figma file as a source?”', value: H.q, 'aria-label': 'Ask the Help center', oninput: () => { H.q = input.value; drawHits(); }, onkeydown: (e) => { if (e.key === 'Enter') ask(input.value); } });
  H.hits = h('div', { class: 'hc-hits' });
  H.answer = h('div', { class: 'hc-answer', 'aria-live': 'polite' });
  const tours = Object.entries(TOURS).map(([id, t]) => h('article', { class: 'hc-tourcard' },
    vignette(id),
    h('div', { class: 'hc-tc-body' }, h('h3', {}, t.title), h('p', { class: 'muted small' }, t.line), h('div', { class: 'row spread' }, h('span', { class: 'muted small' }, `${t.steps.length} steps · on the real screen`), h('button', { class: 'small primary', onclick: () => startTour(id) }, 'Show me')))));
  return h('div', { class: 'hc-home' },
    h('header', { class: 'hc-hero' },
      h('h1', {}, 'Help center'),
      h('p', { class: 'muted' }, 'Ask, watch a tour on the real screen, or read the guide. Everything here is about this version', H.data.version ? ` (v${H.data.version}).` : '.'),
      h('div', { class: 'hc-ask' }, input, h('button', { class: 'primary', onclick: () => ask(input.value) }, 'Ask')),
      h('div', { class: 'hc-suggest' }, SUGGEST.map((s) => h('button', { class: 'hc-pill', onclick: () => { H.q = s; input.value = s; ask(s); } }, s))),
      H.hits, H.answer),
    h('section', { class: 'hc-sec' }, h('h2', {}, 'Tours'), h('p', { class: 'muted' }, 'Each tour takes you to the real page and lights up what it talks about. Esc leaves a tour.'), h('div', { class: 'hc-tours' }, tours)),
    h('section', { class: 'hc-sec' }, h('h2', {}, 'How an email moves'), h('p', { class: 'muted' }, 'Eight stages, always in this order. Pick one to see what happens there.'), track()),
    h('section', { class: 'hc-sec' }, h('h2', {}, 'The guide'), h('p', { class: 'muted' }, `${H.data.chapters.length} chapters, the same ones as Email-Studio-Guide.html in your download.`),
      H.data.chapters.length ? h('div', { class: 'hc-chapters' }, H.data.chapters.map((c) => h('button', { class: 'hc-chapter', onclick: () => open(c.id) },
        h('span', { class: 'hc-ch-ico', 'aria-hidden': 'true' }, ICON[c.id.slice(0, 2)] || '•'),
        h('span', { class: 'hc-ch-title' }, c.title),
        h('span', { class: 'hc-ch-line muted small' }, BLURB[c.id.slice(0, 2)] || ''),
        h('span', { class: 'hc-ch-meta muted small' }, `${c.sections.length} part${c.sections.length === 1 ? '' : 's'} · ${Math.max(1, Math.round(c.words / 220))} min`))))
        : h('p', { class: 'muted' }, 'The guide’s files aren’t next to this copy of the app. Download the latest version to get them.')),
    h('section', { class: 'hc-sec' }, h('h2', {}, 'Quick answers'), h('div', { class: 'stack' }, QUICK.map(([q, a]) => h('details', { class: 'card flat' }, h('summary', {}, q), h('p', { class: 'muted', style: { marginTop: '8px' } }, a)))),
      h('p', { class: 'muted small', style: { marginTop: '14px' } }, 'About your own emails, brands or jobs, ask the studio’s Claude (⌘K): it can look at them. The Help center only knows the guide.')),
  );
}

function track() {
  const h = H.X.h;
  const box = h('div', { class: 'hc-track' });
  const paint = () => {
    const [name, line, ch] = STAGES[H.stage];
    H.X.put(box,
      h('ol', { class: 'hc-stages' }, STAGES.map(([n], i) => h('li', {}, h('button', { class: `hc-stage${i === H.stage ? ' on' : ''}${i < H.stage ? ' done' : ''}`, 'aria-pressed': String(i === H.stage), onclick: () => { H.stage = i; paint(); } }, h('span', { class: 'n' }, String(i + 1)), h('span', {}, n))))),
      h('div', { class: 'hc-stagecard' }, h('b', {}, `${H.stage + 1} · ${name}`), h('p', {}, line), h('button', { class: 'linklike', onclick: () => open(ch) }, 'Read about it in the guide →')));
  };
  paint();
  return box;
}

// small moving pictures of what a tour is about (drawn, not screenshots: they follow the theme and never go stale)
function vignette(id) {
  const h = H.X.h;
  const el = (cls, ...kids) => h('span', { class: cls }, ...kids);
  const body = {
    around: () => [el('vg-side', el('vg-nav a'), el('vg-nav b'), el('vg-nav c'), el('vg-nav d'), el('vg-nav e')), el('vg-main', el('vg-bar'), el('vg-line'), el('vg-line s'))],
    references: () => [el('vg-grid', el('vg-ref direct'), el('vg-ref direct'), el('vg-ref structure'), el('vg-ref inspiration'), el('vg-ref structure'), el('vg-ref pending'))],
    remix: () => [el('vg-mix a'), el('vg-plus', '+'), el('vg-mix b'), el('vg-plus eq', '→'), el('vg-mix out', el('vg-row'), el('vg-row s'), el('vg-row'))],
    klaviyo: () => [el('vg-key', '•••• ••••'), el('vg-arrow', '→'), el('vg-tpls', el('vg-tpl'), el('vg-tpl'), el('vg-tpl'))],
    week: () => [el('vg-steps', ...Array.from({ length: 8 }, (_, i) => h('i', { style: { animationDelay: `${i * 0.45}s` } })))],
    setup: () => [el('vg-checks', ...['Claude', 'Figma', 'Board', 'Klaviyo'].map((t, i) => h('span', { class: 'vg-check', style: { animationDelay: `${i * 0.6}s` } }, h('i', { style: { animationDelay: `${i * 0.6}s` } }, '✓'), t)))],
  }[id];
  return h('div', { class: `hc-vg vg-${id}`, 'aria-hidden': 'true' }, ...(body ? body() : []));
}

// ---- the reader -----------------------------------------------------------------------------------------------------------------
function open(chapter, section = null) {
  H.chapter = chapter;
  H.section = section;
  draw();
  requestAnimationFrame(() => {
    const scroller = H.root.querySelector('.hc-read');
    const target = section && H.root.querySelector(`[data-sec="${CSS.escape(section)}"]`);
    if (target) target.scrollIntoView({ block: 'start' });
    else if (scroller) scroller.scrollTop = 0;
  });
}
function reader() {
  const X = H.X, h = X.h;
  const list = H.data.chapters;
  const at = list.findIndex((c) => c.id === H.chapter);
  const c = list[at];
  if (!c) { H.chapter = null; return home(); }
  const find = h('input', { type: 'text', class: 'hc-find', placeholder: 'Search the guide', 'aria-label': 'Search the guide', oninput: () => {
    const hits = search(find.value, 8);
    X.put(found, hits.map((s) => h('button', { class: 'hc-hit', onclick: () => open(s.chapter, s.section) }, h('b', {}, s.title), h('span', { class: 'muted small' }, s.chapterTitle))));
  } });
  const found = h('div', { class: 'hc-found' });
  return h('div', { class: 'hc-reader' },
    h('aside', { class: 'hc-toc' },
      h('button', { class: 'ghost small', onclick: () => { H.chapter = null; draw(); } }, '← Help center'),
      find, found,
      h('nav', { 'aria-label': 'Chapters' }, list.map((x) => h('div', {},
        h('button', { class: `hc-toc-ch${x.id === c.id ? ' on' : ''}`, onclick: () => open(x.id) }, x.title),
        x.id === c.id ? h('div', { class: 'hc-toc-secs' }, x.sections.filter((s) => s.id !== 'intro').map((s) => h('button', { class: 'hc-toc-sec', onclick: () => open(x.id, s.id) }, s.title))) : null)))),
    h('article', { class: 'hc-read' },
      h('div', { class: 'hc-read-in' },
        h('p', { class: 'muted small' }, `The guide · ${at + 1} of ${list.length}`),
        h('h1', {}, c.title),
        h('div', { class: 'row', style: { margin: '10px 0 22px', gap: '8px', flexWrap: 'wrap' } },
          h('button', { class: 'small', onclick: () => { H.chapter = null; H.q = `About “${c.title}”: `; draw(); H.root.querySelector('.hc-q')?.focus(); } }, '✳ Ask about this chapter'),
          TOUR_FOR[c.id] ? h('button', { class: 'small', onclick: () => startTour(TOUR_FOR[c.id]) }, '▶ Show me on the real screen') : null),
        c.sections.map((s) => h('section', { 'data-sec': s.id }, s.id === 'intro' ? null : h('h2', {}, s.title), md(s.md))),
        h('div', { class: 'hc-prevnext' },
          at > 0 ? h('button', { onclick: () => open(list[at - 1].id) }, `← ${list[at - 1].title}`) : h('span'),
          at < list.length - 1 ? h('button', { onclick: () => open(list[at + 1].id) }, `${list[at + 1].title} →`) : h('span')))));
}
const TOUR_FOR = { '12-references': 'references', '03-setup': 'setup', '05-a-week': 'week', '01-big-picture': 'around' };

// ---- ask ------------------------------------------------------------------------------------------------------------------------
function drawHits() {
  if (!H.hits) return;
  const X = H.X, h = X.h;
  const hits = H.q.trim().length > 2 ? search(H.q, 4) : [];
  X.put(H.hits, hits.length ? [h('div', { class: 'muted small hc-hits-h' }, 'In the guide'), ...hits.map((s) => h('button', { class: 'hc-hit', onclick: () => open(s.chapter, s.section) }, h('b', {}, s.title), h('span', { class: 'muted small' }, `${s.chapterTitle} · ${s.snip}`)))] : []);
}
async function ask(q) {
  const X = H.X;
  const text = String(q || '').trim();
  if (text.length < 3) return X.toast('Write your question first.', true);
  H.q = text;
  if (H.ask?.id && !H.ask.done) X.api('/api/help/stop', { method: 'POST', body: { id: H.ask.id } }).catch(() => {});
  H.ask = { id: null, q: text, text: '', done: false, error: null };
  drawHits();
  drawAsk();
  try {
    const r = await X.api('/api/help/ask', { method: 'POST', body: { q: text, page: 'Help center' } });
    H.ask.id = r.id;
  } catch (e) {
    H.ask.done = true;
    H.ask.error = e.message;
    drawAsk();
  }
}
// answers arrive as 'help' events: { id, kind: 'delta' | 'done', text, error }
export function helpEvent(ev) {
  const a = H.ask;
  if (!a || (a.id && a.id !== ev.id) || a.done) return;
  if (!a.id) a.id = ev.id;
  if (ev.kind === 'delta') a.text += ev.text;
  if (ev.kind === 'done') { a.done = true; if (ev.text) a.text = ev.text; a.error = ev.error || null; }
  drawAsk();
}
function drawAsk() {
  const X = H.X, h = X.h, a = H.ask;
  if (!H.answer || !H.answer.isConnected) return;
  if (!a) return X.put(H.answer);
  // markers Claude leaves: where it comes from, a tour to watch, a page to open
  const marks = { ch: [], tour: [], go: [] };
  const body = a.text.replace(/\[\[(ch|tour|go):([^\]]+)\]\]/g, (_, k, v) => { if (!marks[k].includes(v.trim())) marks[k].push(v.trim()); return ''; }).replace(/\[\[[^\]]*$/, '').replace(/\n{3,}/g, '\n\n').trim();
  const src = marks.ch.map((v) => { const [cid, sid] = v.split('#'); const c = H.data.chapters.find((x) => x.id === cid); const s = c?.sections.find((x) => x.id === sid); return c ? { c, s } : null; }).filter(Boolean).slice(0, 3);
  const pages = { design: 'Studio', brands: 'Brands', references: 'References', settings: 'Settings', metrics: 'Usage' };
  X.put(H.answer, h('div', { class: 'hc-ans card flat' },
    h('div', { class: 'hc-ans-q' }, h('span', { class: 'hc-spark', 'aria-hidden': 'true' }, '✳'), h('b', {}, a.q), !a.done ? h('button', { class: 'ghost small', onclick: () => { if (a.id) X.api('/api/help/stop', { method: 'POST', body: { id: a.id } }).catch(() => {}); } }, 'Stop') : null),
    a.error ? h('p', { class: 'warn-text' }, a.error, ' The guide’s own matches are just above.') : body ? h('div', { class: 'hc-ans-body' }, md(body)) : h('p', { class: 'muted hc-wait' }, 'Reading the guide…'),
    a.done && !a.error ? h('div', { class: 'hc-ans-acts' },
      marks.tour.filter((t) => TOURS[t]).map((t) => h('button', { class: 'small primary', onclick: () => startTour(t) }, `▶ Show me: ${TOURS[t].title}`)),
      marks.go.filter((p) => pages[p]).map((p) => h('button', { class: 'small', onclick: () => X.go(p) }, `Open ${pages[p]} →`)),
      src.map(({ c, s }) => h('button', { class: 'small ghost', onclick: () => open(c.id, s?.id || null) }, `📖 ${s && s.id !== 'intro' ? s.title : c.title}`))) : null,
    a.done && !a.error ? h('p', { class: 'muted small' }, 'Written by Claude from the guide only. It can’t see your studio: for your own emails and jobs, ask with ⌘K.') : null));
}

// ---- tours: guided walks over the real screens --------------------------------------------------------------------------------
const navBtn = (name) => [...document.querySelectorAll('nav.side button')].find((b) => b.textContent.trim().replace(/\s+/g, ' ').endsWith(name) || b.getAttribute('aria-label') === name || b.title === name);
const byText = (sel, rx) => [...document.querySelectorAll(sel)].find((e) => rx.test(e.textContent));
const one = (sel) => document.querySelector(sel);
const card = (rx) => [...document.querySelectorAll('.main .card')].find((c) => rx.test(c.querySelector('h2')?.textContent || ''));
const TOURS = {
  around: { title: 'Find your way around', line: 'The menu, where each kind of work lives, and how to ask Claude from any page.', steps: [
    { view: 'design', find: () => navBtn('Studio'), title: 'Studio', text: 'Your day starts here: every email that needs you, what is being built right now, and a chat with Claude that can run the studio for you.' },
    { find: () => navBtn('Review'), title: 'Review', text: 'Emails waiting for your calls. Each one opens big, with the copy check and one decision at a time: fix it, leave it, or write your own.' },
    { find: () => navBtn('Brands'), title: 'Brands', text: 'One card per brand: its rule book, its library of approved emails and parts, its board and Figma file.' },
    { find: () => navBtn('References'), title: 'References', text: 'Every design the studio can work from, across all sources, and what each one lets you make.' },
    { find: () => one('.ac-card'), title: 'Activity, always in view', text: 'What the studio is doing this second: the job running with its wireframe and step, what waits in line, when your boards are checked next, and today’s runs and usage. Click it on any page for the full activity panel.' },
    { find: () => one('.wn-card'), title: 'What’s new', text: 'After every update this card lights up. Open it for what changed, where each thing lives, and a button that takes you there. Older versions are one click away in the same window.' },
    { find: () => navBtn('Settings'), title: 'Settings', text: 'Connections (Claude, Figma, your board, Klaviyo, Slack), automation, models and limits, and “Run setup again”.' },
    { find: () => one('.cl-fab') || one('.cl-box'), title: 'Ask Claude (⌘K)', text: 'From any page. This Claude can see your studio: “what needs me today?”, “build what’s ready”, “why is this brief blocked?”.' },
    { find: () => byText('nav.side .side-links button', /Help/), title: 'Help', text: 'You are here. Tours, the guide, and questions answered from the guide.', back: true },
  ] },
  references: { title: 'References, read at a glance', line: 'What you have, what each mark means, and where the holes are.', steps: [
    { view: 'references', find: () => one('.rf-tiles') || one('.rf-head'), title: 'Four counts', text: 'How many designs you can build from as they are, how many lend their structure, how many are only inspiration, and how many wait on a client. Click a count to see only those.', before: () => showSummary() },
    { find: () => one('.rf-lines'), title: 'What this means for you', text: 'Plain sentences: the kinds of email you own a design for, the ones you can only make from a borrowed layout, and the ones with nothing. Add one design of a missing kind to fix it.' },
    { find: () => one('.rf-cover'), title: 'By kind of email', text: 'One bar per kind. Green is your own, blue is borrowed structure, grey is inspiration. Click a kind to see its references.' },
    { find: () => one('.rf-lane') || one('.rf-board'), title: 'One lane per source', text: 'Your brands are read live. Figma files and Klaviyo are checked again by themselves. Drop or paste pictures anywhere to add them.' },
    { find: () => byText('.rf-head button', /Add a source/), title: 'Add a source', text: 'A Figma file, Klaviyo, screenshots, or a public or private library you browse (a saved link plus the pictures you save from it).' },
    { find: () => one('.rf-side'), title: 'The inspector', text: 'Pick a reference to see its dossier: what it is, what you can and can’t do with it, and which emails were built from it.' },
  ] },
  remix: { title: 'Remix and present', line: 'Turn picked references into a new email, or into a deck for a client.', steps: [
    { view: 'references', find: () => one('.rf-card'), title: 'Pick one or several', text: 'Click picks one. ⌘-click (Ctrl-click on Windows) or Shift-click picks several, from any source.', before: () => pickFirst() },
    { find: () => byText('.rf-acts button', /Remix/) || one('.rf-side'), title: 'Remix', text: 'Choose the brand, tick the patterns you want, say the rest in your words. It becomes a brief and builds like any other email, from that brand’s own approved parts.' },
    { find: () => byText('.rf-acts button', /Present/) || one('.rf-side'), title: 'Present', text: 'A deck in the app: a cover, one slide per design with three points, a summary. “Build it in Figma” draws the same deck in the brand’s file.' },
    { find: () => byText('.rf-side button', /Dossier in Figma/) || one('.rf-usebox') || one('.rf-side'), title: 'Dossier', text: 'The dossier is always here in the app. A reference that is a Figma frame can also get its dossier drawn beside it in Figma.' },
  ] },
  klaviyo: { title: 'Connect Klaviyo', line: 'A read-only key brings your templates, flows and campaigns in.', steps: [
    { view: 'settings', find: () => byText('.main .card .row.spread', /^\s*Klaviyo/) || card(/Connections/), title: 'Paste a read-only key', text: 'In Klaviyo: Settings → API keys → Create Private API Key → Read-only Key. Paste it here and press Save. The studio never writes to Klaviyo.' },
    { view: 'references', find: () => byText('.rf-lname', /Klaviyo/) || byText('.rf-head button', /Add a source/), title: 'Your templates arrive in References', text: 'Every template shows as a live preview and lends its structure. The lane also counts your flows and campaigns, and is checked again by itself.' },
  ] },
  week: { title: 'A week: brief to approved', line: 'Where briefs come in, where they are built, and where you approve.', steps: [
    { view: 'design', find: () => one('.hm-tasks') || one('.hm') || one('.main'), title: 'Your briefs', text: 'Every brief from your boards, links and pasted text, with its stage. Ready ones can be built; blocked ones say exactly what is missing.' },
    { find: () => one('.cl-box') || one('.cl-fab'), title: 'Tell Claude what to do', text: '“Sync the boards”, “plan this week”, “build what’s ready”. It says what it will queue before it uses your plan.' },
    { find: () => navBtn('Review'), title: 'Review and approve', text: 'Every build is checked word for word against the brief, then waits here for you. Nothing is approved, posted or sent without your click.' },
    { find: () => navBtn('References'), title: 'It becomes a reference', text: 'On the client’s OK the email joins the brand’s library, and shows in References as one more design you can build from.' },
  ] },
  setup: { title: 'Do the setup again', line: 'Walk through every connection once more. Nothing is lost.', steps: [
    { view: 'settings', find: () => byText('.main .card', /Walk through the setup again/), title: 'Run setup again', text: 'This opens the same setup as the first run: Claude, Figma, your board, Klaviyo, a brand. Every step can be skipped and your brands, rules and connections stay as they are.' },
    { find: () => card(/Connections/), title: 'Or change one connection', text: 'Each connection can also be replaced here on its own, without the whole setup.' },
  ] },
};
function showSummary() { const b = byText('.rf-head button', /Show the summary/); if (b) b.click(); }
function pickFirst() { if (!document.querySelector('.rf-card.on')) document.querySelector('.rf-card')?.click(); }

export function startTour(id) {
  if (!TOURS[id] || !H.X) return;
  endTour(false);
  TOUR.id = id;
  TOUR.i = 0;
  TOUR.lastView = 'help';
  const h = H.X.h;
  TOUR.layer = h('div', { class: 'hc-tour', role: 'dialog', 'aria-modal': 'true', 'aria-label': TOURS[id].title }, h('div', { class: 'hc-ring' }), h('div', { class: 'hc-pop' }));
  document.body.append(TOUR.layer);
  document.addEventListener('keydown', tourKeys, true);
  showStep();
}
function tourKeys(e) {
  if (!TOUR.id) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endTour(true); }
  else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); stepBy(1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); stepBy(-1); }
}
function stepBy(d) {
  const n = TOURS[TOUR.id].steps.length;
  if (TOUR.i + d >= n) return endTour(true);
  TOUR.i = Math.max(0, TOUR.i + d);
  showStep();
}
function endTour(home) {
  clearInterval(TOUR.timer);
  document.removeEventListener('keydown', tourKeys, true);
  TOUR.layer?.remove();
  const was = TOUR.id;
  TOUR.id = null;
  TOUR.layer = null;
  if (home && was && TOUR.lastView !== 'help') H.X.go('help');
}
async function showStep() {
  const X = H.X, h = X.h, t = TOURS[TOUR.id], s = t.steps[TOUR.i], mine = `${TOUR.id}:${TOUR.i}`;
  clearInterval(TOUR.timer);
  if (s.view && s.view !== TOUR.lastView) { X.go(s.view); TOUR.lastView = s.view; }
  // the page draws itself after its data arrives: wait for the thing this step points at
  // (a step can first open what it needs: the summary, a picked card). Something hidden counts as not there.
  const seen = () => { try { const e = s.find?.(); return e && e.getClientRects().length ? e : null; } catch { return null; } };
  let el = null;
  for (let k = 0; k < 40 && !el; k++) {
    if (`${TOUR.id}:${TOUR.i}` !== mine) return;
    if (k === 2 || k === 12) try { s.before?.(); } catch {}
    el = k < 3 && s.before ? null : seen();
    if (!el) await new Promise((r) => setTimeout(r, 100));
  }
  if (`${TOUR.id}:${TOUR.i}` !== mine || !TOUR.layer) return;
  el?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
  const ring = TOUR.layer.querySelector('.hc-ring'), pop = TOUR.layer.querySelector('.hc-pop');
  X.put(pop,
    h('div', { class: 'hc-pop-top' }, h('span', { class: 'muted small' }, `${t.title} · ${TOUR.i + 1} of ${t.steps.length}`), h('button', { class: 'ghost small icon', 'aria-label': 'Leave the tour (Esc)', onclick: () => endTour(true) }, '✕')),
    h('h3', {}, s.title),
    h('p', {}, s.text),
    el ? null : h('p', { class: 'muted small' }, 'This part isn’t on screen right now, so nothing is lit up.'),
    h('div', { class: 'hc-pop-nav' },
      TOUR.i > 0 ? h('button', { class: 'ghost small', onclick: () => stepBy(-1) }, '← Back') : h('span'),
      h('button', { class: 'small primary', onclick: () => stepBy(1) }, TOUR.i === t.steps.length - 1 ? 'Done' : 'Next →')));
  const place = () => {
    const target = seen();
    const vw = innerWidth, vh = innerHeight, pw = pop.offsetWidth || 320, ph = pop.offsetHeight || 180, gap = 14;
    if (!target) {
      ring.style.cssText = 'left:50%;top:50%;width:0;height:0;';
      pop.style.left = `${(vw - pw) / 2}px`;
      pop.style.top = `${(vh - ph) / 2}px`;
      return;
    }
    const r = target.getBoundingClientRect(), pad = 6;
    const x = Math.max(4, r.left - pad), y = Math.max(4, r.top - pad), w = Math.min(vw - x - 4, r.width + pad * 2), hgt = Math.min(vh - y - 4, r.height + pad * 2);
    ring.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${hgt}px;`;
    // beside it when there is room, else under, else over, else inside its top corner
    let px, py;
    if (x + w + gap + pw < vw) { px = x + w + gap; py = Math.min(Math.max(8, y), vh - ph - 8); }
    else if (x - gap - pw > 0) { px = x - gap - pw; py = Math.min(Math.max(8, y), vh - ph - 8); }
    else if (y + hgt + gap + ph < vh) { px = Math.min(Math.max(8, x), vw - pw - 8); py = y + hgt + gap; }
    else if (y - gap - ph > 0) { px = Math.min(Math.max(8, x), vw - pw - 8); py = y - gap - ph; }
    else { px = vw - pw - 24; py = vh - ph - 24; }
    pop.style.left = `${px}px`;
    pop.style.top = `${py}px`;
  };
  place();
  TOUR.timer = setInterval(place, 250); // the page redraws on live events: keep the light on the right thing
  pop.querySelector('.primary')?.focus();
}
