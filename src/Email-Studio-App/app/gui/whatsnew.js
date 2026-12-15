// What's new: a card at the bottom of the menu, and the window it opens. Each entry says what changed, where to find it
// (the path of clicks), and has one button that takes you there.
// NEWS is plain data, newest version first. Add an entry with every release: the self-test fails when the top one is
// not the version being built.
import { startTour } from './help.js';
import { wire } from './wire.js';

export const NEWS = [
  { version: '1.2.4', headline: 'Find references live, blend them by percent, and a product shot kit for every lead', items: [
    { tag: 'new', art: 'board', short: 'Find references', title: 'Find references: a live wall you search',
      text: 'Type what you are looking for and a wall of designs comes back: your own references first, then Pinterest live in a few seconds, where pins from the email and ad libraries turn up too. Choose Emails, Static ads, Instagram posts or Product shots to aim the search. Under Emails, real email designs come first and are marked; when a product name brings back mostly ads, the wall says so and offers broader words. Instagram and Meta’s Ad Library switch on with an Apify token. Pick up to 12 and keep them: in References, each with the page it came from, or on a lead’s board.',
      where: ['References', 'Find references'], act: 'references', label: 'Open References' },
    { tag: 'new', art: 'remix', short: 'Blend by percent', title: 'Blend: how much each reference counts',
      text: 'With two or more references, each one gets a slider and the shares always add up to 100. A share is a number of rows: at 60 / 25 / 15, five rows of the email follow the first reference, two the second and one the third. The highest share leads and wins when two disagree, and 0% means look only. Say what to take from each: layout, imagery, colour or type. It is set before the build starts, in a remix and on a lead’s board.',
      where: ['References', 'pick two or more', 'Remix'], act: 'references', label: 'Open References' },
    { tag: 'new', art: 'lead', short: 'Product shot kit', title: 'Twelve product shots every brand needs, made in Pomelli',
      text: 'A lead’s board now has a kit of twelve standard shots: front, three-quarter, back, the range, a close detail, in hand, packaging, in use, in its place, a flat lay, one with room for words and a seasonal one. Each has a prompt written from the brand’s card. One press copies it, opens Pomelli and files the download under that shot. The run sheet hands every missing shot to Claude in Chrome in one go.',
      where: ['Lead board', 'Product shots'], act: 'workflows', label: 'Open Workflows' },
    { tag: 'new', art: 'match', short: 'Place like a reference', title: 'Place the product like a reference',
      text: 'Open a reference next to one of your shots and drag a box where the product sits, and a second box where the words go. The app writes the edit for Pomelli in numbers: the product from 60% to 90% across and 25% to 75% down, that space left empty, the surface and the light. Pomelli lands the product in the right part of the frame with the space kept clear, but not to the pixel: check the result before it goes into an email.',
      where: ['Lead board', 'Product shots', 'Place like a reference'], act: 'workflows', label: 'Open Workflows' },
  ] },
  { version: '1.2.3', headline: 'A new lead, start to finish: its brand, references, your picks and one doc', items: [
    { tag: 'new', art: 'lead', short: 'New lead workflow', title: 'New lead: brand, references, one doc',
      text: 'One workflow for a pitch. It reads the lead’s brand from its website (logo, colours, type, products with prices, its story) and writes its guidelines. Claude then gathers references by itself: the lead’s own socials, competitors, lookalike sites, Pinterest pins and emails from Really Good Emails, each with its page. The run waits for your own pictures and links, then plans the email and three ad concepts.',
      where: ['Menu', 'Workflows', 'New lead: brand, references, one doc'], act: 'workflows', label: 'Open Workflows' },
    { tag: 'new', art: 'board', short: 'One doc per lead', title: 'One doc per lead, with everything in it',
      text: 'The brand, what we saw, every reference grouped by where it came from, the ad concepts drawn on the brand’s own pictures, the email designs and the presentation: how each email was made, step by step, with the page behind every picture and price. It is made again by itself when a build for the lead finishes.',
      where: ['Lead board', 'Open the lead doc'], act: 'workflows', label: 'Open Workflows' },
    { tag: 'new', art: 'plug', short: 'Sites that block bots', title: 'Sites that block bots, read in your browser',
      text: 'When a website turns automated readers away, Gather from the website gives you a small capture script instead. Run it on the site in Chrome, or ask Claude in Chrome to run it. It saves one file to Downloads, and the board, the brand card and the guidelines fill in by themselves.',
      where: ['Lead board', 'Gather from the website'], act: 'workflows', label: 'Open Workflows' },
    { tag: 'changed', art: 'board', title: 'Links on the board',
      text: 'Paste a link to any page, not only a picture: the board takes the page’s own picture, or keeps the link. Competitors, lookalikes, Pinterest and email references are marked as inspiration only, never used in the emails.' },
  ] },
  { version: '1.2.2', headline: 'Activity on every page, a wireframe for every design, help inside the app', items: [
    { tag: 'new', art: 'lead', short: 'New brands in the chat', title: 'A new brand or lead, set up in one card',
      text: 'Paste a website the studio doesn’t know into the chat and a setup card comes first: the brand as read from its site (logo, colours, font, language, products with prices, its story), then lead or client, what to make, whose layouts to start from, research and copy. One press, and Claude works from all of it.',
      where: ['Chat', 'paste a website'], act: 'overview', label: 'Open the chat' },
    { tag: 'new', art: 'steps', short: 'Workflows', title: 'Workflows: install a recipe, run it with one form',
      text: 'A library of recipes, each step saying who does it: the app, you or Claude. "New lead" reads the website, gathers its pictures, makes 4 to 8 images in Pomelli, lets you pick, then Claude writes and builds 3 concepts. Turn steps off or change the numbers on your copy.',
      where: ['Menu', 'Workflows'], act: 'workflows', label: 'Open Workflows' },
    { tag: 'new', art: 'lead', short: 'Where it came from', title: 'Every picture and idea, with where it came from',
      text: 'Each built email shows the layout it borrowed, every picture with the page it was found on and the rows that show it, and every price with its page. A lead has a board of its pictures: you pick which ones the emails may use, and its folder is ready for a Pinterest board.',
      where: ['Next up card', 'Sources'], act: 'overview', label: 'Open the Studio' },
    { tag: 'new', art: 'activity', short: 'Activity anywhere', title: 'Activity, from any page',
      text: 'The card in the menu shows what runs this second, what waits in line, when your boards are checked next, and today’s runs and usage. Click it and the full panel opens over the page you are on.',
      where: ['Menu', 'the live card'], act: 'activity', label: 'Open Activity' },
    { tag: 'new', art: 'wire', short: 'Wireframes', title: 'Every design has a wireframe',
      text: 'A small picture of the layout, row by row: under every reference, next to pattern names, and for each email in Activity. No more blank cards or names you have to imagine.',
      where: ['References', 'any card'], act: 'references', label: 'Open References' },
    { tag: 'new', art: 'ask', short: 'Help center', title: 'Help center: ask in your own words',
      text: 'Type a question and get a short answer from the guide, with where it comes from and the page to open. The whole guide is readable in the app.',
      where: ['Menu', 'Help'], act: 'help', label: 'Open Help' },
    { tag: 'new', art: 'tour', title: 'Six guided tours on your real screens',
      text: 'Each step lights up the thing it talks about: the menu, References, remix and presentations, Klaviyo, a week from brief to approved, and the setup.',
      where: ['Help', 'Tours'], act: 'tour:around', label: 'Take the first tour' },
    { tag: 'gone', art: 'line', title: 'Batches is gone; builds wait in one line',
      text: 'Several builds asked for together now queue like any other job. If they go on hold because Claude’s usage limit was reached, Activity says until when and lets you carry on.',
      where: ['Activity', 'Up next'], act: 'activity', label: 'See the line' },
    { tag: 'fixed', art: 'tabs', title: 'Open tabs stay live after an update',
      text: 'A studio tab left open from before an update could keep a newer tab from getting live updates. Tabs on different versions no longer share one connection.' },
  ] },
  { version: '1.2.1', headline: 'Klaviyo in the setup, and the setup any time you want it', items: [
    { tag: 'new', art: 'plug', title: 'A Klaviyo step in the setup',
      text: 'Paste a read-only key and your templates are in References when you finish. Optional, and it never writes, sends or schedules.',
      where: ['Settings', 'Setup', 'Run setup again'], act: 'settings', label: 'Open Settings' },
    { tag: 'new', art: 'steps', title: 'Do the setup again',
      text: 'Walk through it whenever you like. Nothing is lost and every step can be skipped.',
      where: ['Settings', 'Setup', 'Run setup again'], act: 'tour:setup', label: 'Show me where' },
  ] },
  { version: '1.2.0', headline: 'References: every design the studio can work from, on one board', items: [
    { tag: 'new', art: 'board', title: 'The References page',
      text: 'Your brands’ approved emails, other Figma files, Klaviyo templates and saved screenshots together. The top of the page says which kinds of email you own a design for and which you don’t.',
      where: ['Menu', 'References'], act: 'tour:references', label: 'Tour References' },
    { tag: 'new', art: 'remix', title: 'Remix and presentations',
      text: 'Pick one or more references, tick the patterns you want and say the rest in your words: it becomes a brief and builds from that brand’s own parts. Or turn the pick into a deck.',
      where: ['References', 'pick a card', 'Remix it'], act: 'tour:remix', label: 'Show me how' },
    { tag: 'new', art: 'plug', title: 'Klaviyo as a source, read-only',
      text: 'The studio reads templates, flows and campaigns and checks them again by itself.',
      where: ['References', '+ Add a source'], act: 'tour:klaviyo', label: 'Show me how' },
    { tag: 'changed', art: 'match', title: 'Every build starts from your closest design',
      text: 'Before a build, plain code picks the closest approved layout (same kind of email, product count, not used lately). The card’s Design tab shows the top three and why.' },
  ] },
];

const SEEN = 'es.newsSeen';
const TAGS = { new: 'New', changed: 'Changed', gone: 'Removed', fixed: 'Fixed' };
const W = { X: null, el: null, at: 0, from: null, keys: null };
const latest = () => NEWS[0];
const unseen = () => { try { return localStorage.getItem(SEEN) !== latest().version; } catch { return false; } };

export function initWhatsNew(X) { W.X = X; }

// the card in the menu: loud until the newest version was opened once, one quiet line after
export function newsCard() {
  const h = W.X.h, n = latest(), fresh = unseen();
  return h('button', { class: `wn-card${fresh ? ' fresh' : ''}${W.el ? ' on' : ''}`, 'aria-haspopup': 'dialog', title: fresh ? `New in v${n.version}` : 'What’s new', 'aria-label': fresh ? `What’s new in version ${n.version}, not read yet` : `What’s new in version ${n.version}`, onclick: (e) => openWhatsNew(e.currentTarget) },
    h('span', { class: 'wn-spark', 'aria-hidden': 'true' }, '✦'),
    h('span', { class: 'side-label wn-words' }, h('b', {}, 'What’s new'), fresh ? h('span', { class: 'wn-tease' }, n.items.filter((i) => i.short).slice(0, 3).map((i) => i.short).join(' · ') || n.headline) : null),
    h('span', { class: 'side-label mono wn-ver' }, `v${n.version}`));
}
const redrawCard = () => document.querySelector('.wn-card')?.replaceWith(newsCard());

// small drawings, one per kind of entry: they move a little, so the change reads at a glance
function art(kind) {
  const h = W.X.h, box = (...kids) => h('span', { class: `wn-art wn-a-${kind}`, 'aria-hidden': 'true' }, ...kids);
  const bars = (n) => Array.from({ length: n }, () => h('i'));
  if (kind === 'activity') return box(h('span', { class: 'wn-mini' }, h('u'), h('em'), h('span', { class: 'wn-bars' }, bars(6))));
  if (kind === 'wire') return box(wire(h, { patterns: ['Full-bleed hero', 'Product grid 2×2'], kind: 'Sale', length: 'Short' }), wire(h, { patterns: ['Split hero'], kind: 'Welcome', length: 'Short' }));
  if (kind === 'ask') return box(h('span', { class: 'wn-field' }, h('i')), h('span', { class: 'wn-lines' }, bars(3)));
  if (kind === 'tour') return box(h('span', { class: 'wn-rows' }, bars(3)), h('span', { class: 'wn-ring' }));
  if (kind === 'line') return box(h('span', { class: 'wn-queue' }, ['1', '2', '3'].map((n) => h('i', {}, n))));
  if (kind === 'tabs') return box(h('span', { class: 'wn-tab' }), h('span', { class: 'wn-link' }), h('span', { class: 'wn-tab' }));
  if (kind === 'plug') return box(h('span', { class: 'wn-src' }, 'K'), h('span', { class: 'wn-flow' }, bars(3)), h('span', { class: 'wn-src to' }, '❖'));
  if (kind === 'steps') return box(h('span', { class: 'wn-checks' }, bars(3)));
  if (kind === 'board') return box(h('span', { class: 'wn-grid' }, bars(6)));
  if (kind === 'remix') return box(wire(h, { patterns: ['Split hero'], length: 'Short' }), h('span', { class: 'wn-plus' }, '+'), wire(h, { patterns: ['Product grid 3-up'], length: 'Short' }));
  if (kind === 'lead') return box(h('span', { class: 'wn-src' }, '↗'), h('span', { class: 'wn-flow' }, bars(3)), h('span', { class: 'wn-checks' }, bars(3)));
  if (kind === 'match') return box(h('span', { class: 'wn-grid pick' }, bars(3)));
  return box();
}

function run(act) {
  const X = W.X;
  closeWhatsNew();
  if (!act) return;
  // after the window has left, so the page under it is what the eye lands on
  setTimeout(() => {
    if (act === 'activity') return X.openActivity();
    if (act.startsWith('tour:')) { X.go('help'); return setTimeout(() => startTour(act.slice(5)), 380); }
    X.go(act);
  }, 200);
}

function entry(it, i) {
  const h = W.X.h;
  return h('li', { class: 'wn-item', style: { '--i': String(i) } },
    art(it.art),
    h('div', { class: 'wn-body' },
      h('div', { class: 'wn-top' }, h('span', { class: `wn-tag ${it.tag}` }, TAGS[it.tag]), h('h3', {}, it.title)),
      h('p', {}, it.text),
      it.where || it.act ? h('div', { class: 'wn-how' },
        it.where ? h('span', { class: 'wn-path', 'aria-label': `Where: ${it.where.join(', then ')}` }, h('span', { class: 'wn-find' }, 'Find it'), it.where.map((w, k) => [k ? h('span', { class: 'wn-sep', 'aria-hidden': 'true' }, '→') : null, h('kbd', {}, w)])) : null,
        it.act ? h('button', { class: 'small wn-go', onclick: () => run(it.act) }, it.label || 'Show me', h('span', { 'aria-hidden': 'true' }, ' →')) : null) : null));
}

function draw() {
  const h = W.X.h, n = NEWS[W.at], body = W.el.querySelector('.wn-scroll');
  W.el.querySelector('.wn-headline').textContent = n.headline;
  W.el.querySelector('.wn-vers').replaceChildren(...NEWS.map((v, i) => h('button', { class: `wn-v${i === W.at ? ' on' : ''}`, role: 'tab', 'aria-selected': String(i === W.at), onclick: () => { if (W.at !== i) { W.at = i; draw(); } } }, `v${v.version}`, i === 0 ? h('span', { class: 'wn-latest' }, 'latest') : null)));
  body.replaceChildren(h('ol', { class: 'wn-list' }, n.items.map(entry)));
  body.scrollTop = 0;
}

export function openWhatsNew(from) {
  if (W.el || !W.X) return;
  const h = W.X.h;
  W.from = from && from.isConnected ? from : document.querySelector('.wn-card');
  W.at = 0;
  const panel = h('div', { class: 'wn-panel', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'wn-title' },
    h('header', { class: 'wn-head' },
      h('div', {}, h('div', { class: 'wn-kicker', id: 'wn-title' }, h('span', { 'aria-hidden': 'true' }, '✦ '), 'What’s new'), h('h2', { class: 'wn-headline' })),
      h('button', { class: 'small ghost wn-x', 'aria-label': 'Close', onclick: () => closeWhatsNew() }, '✕')),
    h('div', { class: 'wn-vers', role: 'tablist', 'aria-label': 'Version' }),
    h('div', { class: 'wn-scroll' }),
    h('footer', { class: 'wn-foot' }, h('span', { class: 'muted small' }, 'Updates are free for every 1.x studio. Your brands, emails and settings are kept.'), h('button', { class: 'primary small', onclick: () => closeWhatsNew() }, 'Got it')));
  W.el = h('div', { class: 'wn-back', onmousedown: (e) => { if (e.target === W.el) closeWhatsNew(); } }, panel);
  document.body.append(W.el);
  draw();
  // the window grows out of the card that opened it
  const c = W.from?.getBoundingClientRect(), p = panel.getBoundingClientRect();
  if (c && c.width) { panel.style.setProperty('--ox', `${c.left + c.width / 2 - p.left}px`); panel.style.setProperty('--oy', `${c.top + c.height / 2 - p.top}px`); }
  W.keys = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return closeWhatsNew(); }
    if (e.key !== 'Tab') return;
    const f = [...panel.querySelectorAll('button')].filter((b) => !b.disabled && b.offsetParent);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  };
  document.addEventListener('keydown', W.keys, true);
  requestAnimationFrame(() => requestAnimationFrame(() => W.el?.classList.add('open')));
  panel.querySelector('.wn-x').focus({ preventScroll: true });
  try { localStorage.setItem(SEEN, latest().version); } catch {}
  redrawCard();
}

export function closeWhatsNew() {
  const el = W.el;
  if (!el) return;
  W.el = null;
  document.removeEventListener('keydown', W.keys, true);
  el.classList.remove('open');
  el.classList.add('out');
  const gone = () => el.remove();
  el.addEventListener('transitionend', (e) => { if (e.target === el) gone(); }, { once: true });
  setTimeout(gone, 320);
  redrawCard();
  document.querySelector('.wn-card')?.focus({ preventScroll: true });
}
export const whatsNewOpen = () => !!W.el;
