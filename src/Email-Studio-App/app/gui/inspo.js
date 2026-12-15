// A lead's board: every picture the studio has for a brand it's pitching, each with where it was found.
//   Gather    the website, its products and about page, the reference designs the emails start from (no AI)
//   Pomelli   the app writes the brief and opens Pomelli; what you download from it lands here by itself
//   Add       drop files or paste links (Claude adds what it finds through its connectors the same way)
//   Pick      only pictures marked "In the emails" go to the next build; reference designs are inspiration only
//   Pinterest the board's folder opens in Finder, ready to drag onto a Pinterest board (no Pinterest connector yet)
import { blendControl } from './blend.js';
const B = { X: null, el: null, ws: null, lead: null, data: null, busy: '', pom: false, count: 6, idea: '', brief: '', cap: null, shots: false, product: '', blend: false, place: null };
const ORDER = ['pomelli', 'generated', 'product', 'site', 'about', 'social', 'found', 'upload', 'logo', 'competitor', 'lookalike', 'pinterest', 'emailref', 'adref', 'link', 'reference'];
const REF = new Set(['reference', 'competitor', 'lookalike', 'pinterest', 'emailref', 'adref', 'link']);

export function initBoard(X) {
  B.X = X;
  X.openBoard = openBoard;
  X.openSources = openSources;
}
export const boardOpen = () => !!B.el;
// live: Pomelli downloads and Claude's finds show up while the window is open
export function boardEvent(d) { if (B.el && d?.ws === B.ws && d?.lead === B.lead) load(); }

async function load() {
  try { B.data = await B.X.api(`/api/inspo/${B.ws}/${B.lead}`); } catch (e) { B.data = { items: [], error: e.message }; }
  draw();
}
const api = (path, method = 'POST', body = {}) => B.X.api(`/api/inspo/${B.ws}/${B.lead}${path}`, { method, body });
// gather: a site that blocks automated readers answers "blocked", and your browser reads it instead
async function gather() {
  const r = await api('/gather');
  if (r.blocked) await capture();
  else if (r.failed?.length && !r.added) B.X.toast(`Nothing new came in: ${r.failed[0].error}`);
}
async function capture() {
  B.cap = await api('/capture');
  try { await navigator.clipboard.writeText(B.cap.script); B.cap.copied = true; } catch {}
}
async function act(name, fn) {
  B.busy = name; draw();
  try { await fn(); } catch (e) { B.X.toast(e.message); }
  B.busy = ''; await load();
}

export async function openBoard(ws, lead) {
  if (B.el) closeBoard();
  Object.assign(B, { ws, lead, data: null, pom: false, brief: '', cap: null, shots: false, blend: false, place: null, product: '' });
  const h = B.X.h;
  B.el = h('div', { class: 'ib-back', onmousedown: (e) => { if (e.target === B.el) closeBoard(); } },
    h('div', { class: 'ib-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Lead board' }));
  document.body.append(B.el);
  B.keys = (e) => { if (e.key === 'Escape' && B.el && !document.querySelector('.fd-back')) { e.preventDefault(); e.stopPropagation(); if (B.place) { B.place = null; draw(); } else closeBoard(); } };
  document.addEventListener('keydown', B.keys, true);
  requestAnimationFrame(() => requestAnimationFrame(() => B.el?.classList.add('open')));
  draw();
  await load();
  // a board that was never gathered gathers itself on first open
  if (B.data && !B.data.items?.length && !B.data.error && !B.data.blocked) act('gather', gather);
}
export function closeBoard() {
  if (!B.el) return;
  document.removeEventListener('keydown', B.keys, true);
  const el = B.el; B.el = null;
  el.classList.remove('open');
  setTimeout(() => el.remove(), 220);
}

function draw() {
  if (!B.el) return;
  const X = B.X, h = X.h, d = B.data;
  const panel = B.el.querySelector('.ib-panel');
  const items = d?.items || [];
  const usable = items.filter((x) => x.usable), picked = usable.filter((x) => x.pick);
  const groups = ORDER.map((k) => [k, items.filter((x) => x.kind === k)]).filter(([, l]) => l.length);
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const watch = d?.pomelli?.watching ? d.pomelli : null;
  const refs = items.filter((x) => REF.has(x.kind));
  const kit = d?.kit;
  if (B.place) return X.put(panel, placeEditor(h, d));
  X.put(panel,
    h('header', { class: 'ib-head' },
      h('div', {},
        h('div', { class: 'ib-kick' }, 'Lead board'),
        h('h2', {}, d?.name || B.lead),
        h('p', { class: 'meta' }, d ? `${items.length} picture${items.length === 1 ? '' : 's'} · ${picked.length} go into the emails${d.website ? ` · ${host(d.website)}` : ''}` : 'Opening…')),
      h('button', { class: 'small ghost', 'aria-label': 'Close', onclick: closeBoard }, '✕')),
    h('div', { class: 'ib-bar' },
      h('button', { class: 'small', disabled: !!B.busy, onclick: () => act('gather', gather) }, B.busy === 'gather' ? 'Reading the website…' : 'Gather from the website'),
      h('button', { class: `small${B.shots || watch ? ' on' : ''}`, onclick: () => { B.shots = !B.shots; if (B.shots) B.blend = false; draw(); } }, watch ? `Pomelli · ${watch.got} of ${watch.want} in` : kit ? `Product shots · ${kit.have} of ${kit.total}` : 'Product shots'),
      h('button', { class: 'small', title: 'Search Pinterest, Instagram and Meta’s Ad Library for references', onclick: () => X.openFind({ q: '', to: { ws: B.ws, lead: B.lead, name: d?.name || B.lead } }) }, 'Find references'),
      refs.length > 1 ? h('button', { class: `small${B.blend ? ' on' : ''}`, 'aria-expanded': String(B.blend), onclick: () => { B.blend = !B.blend; if (B.blend) B.shots = false; draw(); } }, d?.blend?.length ? `Blend · ${d.blend.map((p) => p.weight).join(' / ')}` : 'Blend the references') : null,
      h('label', { class: 'btn small' }, 'Add pictures', h('input', { type: 'file', multiple: true, accept: 'image/*', hidden: true, onchange: (e) => addFiles(e.target.files) })),
      h('button', { class: 'small ghost', onclick: () => addLink() }, 'Paste a link'),
      h('span', { class: 'ib-sp' }),
      d?.doc ? h('a', { class: 'btn small', href: d.doc, target: '_blank', rel: 'noopener' }, 'Open the lead doc') : null,
      h('button', { class: 'small ghost', title: 'Opens the board’s folder: drag the pictures onto a Pinterest board', onclick: () => api('/open').then(() => X.toast('The board’s folder is open: drag the pictures onto your Pinterest board.')) }, 'Open folder for Pinterest')),
    d?.waiting?.kind === 'mine' ? h('div', { class: 'ib-pom ib-wait' },
      h('div', { class: 'ib-pom-l' }, h('b', {}, 'The workflow is waiting for your references'), h('p', { class: 'meta' }, 'Claude has added what it found. Add your own pictures (drop them here) and links (Paste a link takes a picture or any page), then carry on: the plan and the lead doc come next.')),
      h('div', { class: 'ib-pom-r' }, h('button', { class: 'small primary', onclick: () => act('go', () => B.X.api(`/api/workflows/runs/${d.waiting.run}/continue`, { method: 'POST', body: {} })) }, 'Done: carry on'))) : null,
    B.cap || (d?.blocked && !d?.captured) ? capturePanel(h, d) : null,
    B.shots || watch ? shotsPanel(h, d, watch) : null,
    B.pom && !watch ? pomelliPanel(h, watch) : null,
    B.blend && refs.length > 1 ? blendPanel(h, refs, d) : null,
    h('div', { class: 'ib-scroll', ondragover: (e) => e.preventDefault(), ondrop: (e) => { e.preventDefault(); addFiles(e.dataTransfer.files); } },
      d?.error ? h('p', { class: 'meta' }, d.error) : null,
      d && !items.length && !B.busy ? h('div', { class: 'ib-empty' }, h('b', {}, 'Nothing on the board yet'), h('p', {}, 'Gather from the website, make images with Pomelli, or drop pictures here. Claude adds what it finds online while it researches.')) : null,
      groups.map(([k, list]) => h('section', { class: 'ib-g' },
        h('h3', {}, list[0].label, h('span', { class: 'meta' }, REF.has(k) ? ' · inspiration only, never shown in the emails' : ` · ${list.filter((x) => x.pick).length} of ${list.length} in the emails`)),
        h('ul', { class: 'ib-grid' }, list.map((x) => h('li', { class: `ib-it${x.pick ? ' pick' : ''}${x.usable ? '' : ' ref'}` },
          x.url ? h('a', { class: 'ib-img', href: x.url, target: '_blank', rel: 'noopener', title: x.title || '' }, h('img', { src: x.url, alt: x.title || '', loading: 'lazy' }))
            : h('a', { class: 'ib-img ib-link', href: x.page, target: '_blank', rel: 'noopener', title: x.page }, host(x.page) || 'Link'),
          h('div', { class: 'ib-t' },
            h('span', { class: 'ib-title', title: x.title }, x.title || x.label),
            x.shot ? h('span', { class: 'ib-shot' }, `${kit?.shots.find((s) => s.id === x.shot)?.name || x.shot}${x.stage === 'edit' ? ' · placed' : ''}`) : REF.has(x.kind) && Number.isFinite(x.weight) && d.blend?.length ? h('span', { class: 'ib-shot' }, `${d.blend.find((p) => p.id === x.id)?.weight ?? 0}% of the blend`) : null,
            h('span', { class: 'ib-from' }, x.page ? h('a', { href: x.page, target: '_blank', rel: 'noopener', title: x.page }, `${host(x.page) || 'Figma'} ↗`) : x.by && x.by !== 'studio' ? `by ${x.by}` : x.label)),
          h('div', { class: 'ib-acts' },
            x.usable && x.url && kit && x.kind !== 'logo' ? h('select', { class: 'ib-shotsel', 'aria-label': 'Which standard shot this is', title: 'Name this picture as one of the standard product shots', onchange: (e) => api(`/${x.id}`, 'PUT', { shot: e.target.value }).then((r) => { B.data = r; draw(); }) },
              h('option', { value: '' }, 'Shot…'), kit.shots.map((s) => h('option', { value: s.id, selected: x.shot === s.id }, s.name))) : null,
            x.usable ? h('button', { class: `ib-pick${x.pick ? ' on' : ''}`, 'aria-pressed': String(!!x.pick), onclick: () => api(`/${x.id}`, 'PUT', { pick: !x.pick }).then((r) => { B.data = r; draw(); }) }, x.pick ? '✓ In the emails' : 'Use in emails') : null,
            h('button', { class: 'ib-x', 'aria-label': 'Remove from the board', title: 'Remove', onclick: () => api(`/${x.id}`, 'DELETE').then((r) => { B.data = r; draw(); }) }, '×'))))))),
      B.busy && B.busy !== 'gather' ? h('p', { class: 'meta' }, 'Adding…') : null));
}

function capturePanel(h, d) {
  const host = (() => { try { return new URL(d?.website).hostname.replace(/^www\./, ''); } catch { return 'The site'; } })();
  return h('div', { class: 'ib-pom ib-cap' },
    h('div', { class: 'ib-pom-l' },
      h('b', {}, `${host} blocks automated readers: read it in your browser`),
      h('p', { class: 'meta' }, B.cap?.copied ? 'The capture script is copied.' : 'Copy the capture script.', ' Open the site in Chrome, then paste the script in the console (View → Developer → JavaScript Console), or ask Claude in Chrome to run it on the page. It reads the logo, colours, fonts, products with prices, the story and the pictures as you see them, and saves one file to Downloads. The app is watching for it: the board fills in by itself.'),
      B.cap && !B.cap.copied ? h('textarea', { class: 'ib-brief', readonly: true, rows: 4 }, B.cap.script) : null),
    h('div', { class: 'ib-pom-r' },
      h('button', { class: 'small primary', onclick: () => act('cap', async () => { await capture(); if (B.cap?.copied) B.X.toast('Capture script copied.'); }) }, B.cap ? 'Copy it again' : 'Copy the capture script'),
      d?.website ? h('a', { class: 'btn small', href: d.website, target: '_blank', rel: 'noopener' }, 'Open the site') : null,
      d?.capturing || B.cap ? h('span', { class: 'meta' }, 'Watching Downloads…') : null));
}

function pomelliPanel(h, watch) {
  const X = B.X;
  return h('div', { class: 'ib-pom' },
    h('div', { class: 'ib-pom-l' },
      h('b', {}, watch ? `Waiting for Pomelli’s images: ${watch.got} of ${watch.want}` : 'Pomelli makes the images in your browser'),
      h('p', { class: 'meta' }, watch
        ? `Download the ones you like from Pomelli: each picture saved to ${watch.dir.split('/').slice(-1)[0]} in the next half hour lands on this board as a Pomelli image.`
        : 'Pomelli has no connector, so it runs in your browser. The app copies the brief, opens Pomelli and watches your Downloads folder. Paste the brief, generate, download the ones you like.'),
      watch ? null : h('div', { class: 'ib-pom-row' },
        h('span', { class: 'meta' }, 'How many'),
        [4, 6, 8].map((n) => h('button', { class: `ib-n${B.count === n ? ' on' : ''}`, onclick: () => { B.count = n; draw(); } }, String(n))),
        h('input', { class: 'ib-idea', placeholder: 'Idea, e.g. Sunday family lunch (optional)', value: B.idea, oninput: (e) => (B.idea = e.target.value) }))),
    h('div', { class: 'ib-pom-r' },
      watch ? h('button', { class: 'small ghost', onclick: () => act('stop', () => api('/pomelli', 'DELETE')) }, 'Stop watching')
        : h('button', { class: 'small primary', onclick: () => act('pomelli', async () => {
          const r = await api('/pomelli', 'POST', { count: B.count, idea: B.idea });
          try { await navigator.clipboard.writeText(r.brief); X.toast('Brief copied. Pomelli is opening: paste it there.'); } catch { B.brief = r.brief; }
        }) }, 'Copy the brief and open Pomelli'),
      B.brief ? h('textarea', { class: 'ib-brief', readonly: true, rows: 6 }, B.brief) : null));
}

async function addFiles(files) {
  const list = [...(files || [])].filter((f) => /^image\//.test(f.type)).slice(0, 20);
  if (!list.length) return;
  await act('add', async () => {
    const items = [];
    for (const f of list) items.push({ name: f.name, title: f.name.replace(/\.\w+$/, ''), kind: 'upload', data: await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(f); }) });
    const r = await api('', 'POST', { items });
    if (r.failed?.length) B.X.toast(`${r.failed.length} couldn’t be added: ${r.failed[0].error}`);
  });
}
async function addLink() {
  const url = prompt('A link to a picture (and, after a space, the page it is on), or to any page (the app takes its picture or keeps the link):');
  if (!url) return;
  const [a, b] = url.trim().split(/\s+/);
  const isPic = /\.(jpe?g|png|webp|gif)(\?|$)/i.test(a) || !!b;
  await act('add', async () => {
    const r = await api('', 'POST', { items: [isPic ? { url: a, page: b || null, kind: 'upload', title: '', by: 'you' } : { page: a, kind: 'link', title: '', by: 'you' }] });
    if (r.failed?.length) B.X.toast(`Couldn’t add it: ${r.failed[0].error}`);
  });
}

// ---- where an email came from: the same view in the email card, the reviewer and its own window -----------------------------
export function sourcesBody(X, s, brand) {
  const h = X.h;
  const link = (url, text = '↗') => (url && /^https?:/.test(url) ? h('a', { href: url, target: '_blank', rel: 'noopener', class: 'src-link', title: url }, text) : null);
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const t = s.told || {};
  return [
    h('header', { class: 'card-h' }, h('span', {}, 'Where it came from'),
      h('span', { class: 'meta' }, [t.rows ? `${t.withSource} of ${t.rows} rows say where` : null, t.pictures ? `${t.pictures} picture${t.pictures > 1 ? 's' : ''}` : null].filter(Boolean).join(' • '))),
    s.inspiration.length ? h('div', { class: 'src-g' }, h('h4', {}, 'Inspiration'),
      h('ul', { class: 'src-insp' }, s.inspiration.map((x) => h('li', {},
        x.thumb ? h('img', { src: x.thumb, alt: '', loading: 'lazy' }) : h('span', { class: 'src-ph' }, x.what === 'Layout' ? 'L' : 'R'),
        h('div', {},
          h('b', {}, x.what === 'Layout' ? `Layout from ${x.brand || 'another design'}` : `Rows from ${x.brand}`),
          h('span', { class: 'meta' }, x.name),
          x.why ? h('p', {}, x.why) : null,
          x.rows?.length ? h('p', { class: 'meta' }, `${x.rows.length} row${x.rows.length > 1 ? 's' : ''} borrowed: ${x.rows.join(', ')}`) : null),
        link(x.figma, 'Figma ↗'))))) : null,
    s.pictures.length ? h('div', { class: 'src-g' }, h('h4', {}, 'Pictures'),
      h('ul', { class: 'src-pics' }, s.pictures.map((p) => h('li', { class: p.used.length ? 'used' : 'idle' },
        h('a', { href: p.url, target: '_blank', rel: 'noopener', class: 'src-pic', style: { backgroundImage: `url("${p.url}")` }, title: p.name }),
        h('div', {},
          h('span', { class: `tag ${p.ai ? 'warn' : ''}` }, p.ai ? `${p.where} · AI` : p.where),
          p.page ? h('a', { href: p.page, target: '_blank', rel: 'noopener', class: 'src-page', title: p.page }, `${host(p.page)} ↗`) : null,
          h('p', { class: 'meta' }, p.used.length ? `In: ${p.used.join(', ')}` : 'Not used in this version')))))) : null,
    s.claims.length ? h('div', { class: 'src-g' }, h('h4', {}, 'Prices, offers and facts'),
      h('ul', { class: 'src-claims' }, s.claims.slice(0, 12).map((x) => h('li', {}, h('span', {}, x.text), x.page ? h('a', { href: x.page, target: '_blank', rel: 'noopener', class: 'src-page' }, `${host(x.page)} ↗`) : h('span', { class: 'tag warn' }, 'no page'))))) : null,
    s.copy ? h('p', { class: 'meta src-copy' }, `Copy: ${s.copy.text}.`) : null,
    s.lead?.slug ? h('div', { class: 'src-lead' },
      h('span', {}, s.lead.board?.items ? `${s.lead.name}’s board: ${s.lead.board.picked} of ${s.lead.board.items} pictures chosen for the emails` : `${s.lead.name} has no board yet: gather what the studio can find for it`),
      h('button', { class: 'small', onclick: () => openBoard(brand, s.lead.slug) }, s.lead.board?.items ? 'Open the board' : 'Gather pictures')) : null,
  ];
}
export async function openSources(brand, id) {
  const X = B.X, h = X.h;
  let s;
  try { s = await X.api(`/api/emails/${brand}/${id}/sources`); } catch (e) { return X.toast(e.message); }
  if (!s.built) return X.toast('Not built yet: the sources show once the first version is made.');
  const back = h('div', { class: 'ib-back' }, h('div', { class: 'ib-panel src-win', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Where it came from' },
    h('button', { class: 'small ghost src-x', 'aria-label': 'Close', onclick: () => close() }, '✕'),
    h('div', { class: 'ib-scroll src' }, sourcesBody(X, s, brand))));
  const keys = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  const close = () => { document.removeEventListener('keydown', keys, true); back.classList.remove('open'); setTimeout(() => back.remove(), 220); };
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  document.addEventListener('keydown', keys, true);
  document.body.append(back);
  requestAnimationFrame(() => requestAnimationFrame(() => back.classList.add('open')));
}

// ---- product shots: the standard list, made in Pomelli one by one, then placed like a reference ---------------------------------
const copy = async (text, ok) => { try { await navigator.clipboard.writeText(text); B.X.toast(ok); return true; } catch { B.brief = text; return false; } };
function shotsPanel(h, d, watch) {
  const k = d?.kit;
  if (!k) return null;
  const pic = (id) => (d.items || []).find((x) => x.id === id);
  const product = B.product || k.products[0] || '';
  const waiting = watch?.shot ? k.shots.find((s) => s.id === watch.shot) : null;
  return h('div', { class: 'sk' },
    h('div', { class: 'sk-head' },
      h('div', {},
        h('b', {}, `Product shots: ${k.have} of ${k.total} on file`),
        h('p', { class: 'meta' }, 'The basic pictures every brand needs before anyone designs for it. Pomelli makes them in your browser: the app copies the prompt, opens Pomelli and files the picture you download as that shot. A picture already on the board can be named as a shot from its card.')),
      h('div', { class: 'sk-tools' },
        k.products.length ? h('label', { class: 'sk-prod' }, h('span', { class: 'meta' }, 'Product'), h('select', { onchange: (e) => { B.product = e.target.value; } }, k.products.map((p) => h('option', { value: p, selected: p === product }, p)))) : null,
        k.missing.length ? h('button', { class: 'small', title: 'Every missing shot as steps, for Claude in Chrome to run in Pomelli. The app files each download as its shot.', onclick: () => act('sheet', async () => {
          const r = await api('/shots/sheet', 'POST', { product });
          if (!r.count) return B.X.toast('Every shot is on file.');
          await copy(r.text, `Run sheet copied: ${r.count} shots. Paste it to Claude in Chrome. The app files each download as its shot.`);
        }) }, `Copy the run sheet (${k.missing.length})`) : null,
        h('button', { class: `small ghost${B.pom ? ' on' : ''}`, onclick: () => { B.pom = !B.pom; draw(); } }, 'Free brief'))),
    watch ? h('div', { class: 'sk-watch' },
      h('span', {}, h('b', {}, watch.sheet ? `Run sheet: ${watch.got} of ${watch.want} in. ` : waiting ? `Waiting for “${waiting.name}”${watch.stage === 'edit' ? ' (placed)' : ''}. ` : `Waiting for Pomelli: ${watch.got} of ${watch.want}. `), `Download it from Pomelli: the next picture saved to ${watch.dir.split('/').slice(-1)[0]} lands here${waiting ? ' as that shot' : ''}.`),
      h('button', { class: 'small ghost', onclick: () => act('stop', () => api('/pomelli', 'DELETE')) }, 'Stop watching')) : null,
    B.brief ? h('textarea', { class: 'ib-brief sk-brief', readonly: true, rows: 6 }, B.brief) : null,
    h('ul', { class: 'sk-grid' }, k.shots.map((s) => {
      const base = pic(s.have[0]), placed = s.edits.map(pic).filter(Boolean);
      const [a, b] = s.ratio.split(':').map(Number);
      return h('li', { class: `sk-it${s.done ? ' done' : ''}${watch?.shot === s.id ? ' wait' : ''}` },
        h('div', { class: 'sk-pic', style: { aspectRatio: `${a} / ${b}`, ...(base?.url ? { backgroundImage: `url("${base.url}")` } : {}) } }, base ? null : h('span', {}, s.ratio), placed.length ? h('span', { class: 'sk-n', title: 'Placed like a reference' }, `+${placed.length}`) : null),
        h('div', { class: 'sk-t' }, h('b', {}, s.name), h('span', { class: 'meta' }, s.use)),
        h('div', { class: 'sk-acts' },
          s.done ? h('button', { class: 'small primary', onclick: () => openPlace(base.id) }, 'Place like a reference') : null,
          h('button', { class: `small${s.done ? ' ghost' : ' primary'}`, disabled: B.busy ? '' : null, onclick: () => act('shot', async () => {
            const r = await api(`/shots/${s.id}`, 'POST', { product });
            await copy(r.prompt, `Prompt copied for “${s.name}”. Pomelli is opening: paste it, generate, download the one you like.`);
          }) }, s.done ? 'Make again' : 'Make in Pomelli')));
    })));
}

// the blend of a lead's references: how much each one counts when its emails are designed
let blendTimer = null;
function blendPanel(h, refs, d) {
  const parts = refs.map((x) => ({ id: x.id, title: x.title || x.label, thumb: x.url, weight: x.weight, take: x.take || [] }));
  const saveAll = (list) => { clearTimeout(blendTimer); blendTimer = setTimeout(async () => {
    try { let r; for (const p of list) r = await api(`/${p.id}`, 'PUT', { weight: p.weight, take: p.take }); if (r && B.el) { B.data = { ...B.data, items: r.items, blend: r.blend }; } } catch (e) { B.X.toast(e.message); }
  }, 500); };
  return h('div', { class: 'sk sk-blend' },
    h('div', { class: 'sk-head' }, h('div', {}, h('b', {}, 'Blend the references'), h('p', { class: 'meta' }, 'Set how much each reference counts before anything is built. The next build for this lead gets these shares, and says in its decisions which row follows which reference.')),
      h('div', { class: 'sk-tools' }, h('button', { class: 'small primary', onclick: () => { saveAll(parts); B.blend = false; setTimeout(load, 700); } }, 'Done'))),
    blendControl(h, parts, d.takes || {}, saveAll));
}

// the placement editor: draw where the product sits on a reference (and what stays empty for the words); the app writes
// Pomelli's edit prompt from the boxes, in % of the frame
const RATIOS = [['1:1', 1], ['4:5', 0.8], ['3:2', 1.5], ['9:16', 0.5625], ['16:9', 1.7778]];
function openPlace(base) {
  const refs = (B.data?.items || []).filter((x) => REF.has(x.kind) && x.url && x.file);
  B.place = { base, ref: refs[0]?.id || null, mode: 'product', product: null, words: null, background: '', light: '', notes: '', prompt: '', ratio: null };
  draw();
}
let placeTimer = null;
function placePreview() {
  const P = B.place;
  if (!P?.product) return;
  clearTimeout(placeTimer);
  placeTimer = setTimeout(async () => {
    try { const r = await api('/shots/edit', 'POST', { ...placeBody(), preview: true }); if (B.place === P) { P.prompt = r.prompt; const t = B.el?.querySelector('.pl-prompt'); if (t) t.value = r.prompt; const g = B.el?.querySelector('.pl-go'); if (g) g.disabled = false; } } catch (e) { if (B.place === P) { P.prompt = ''; const t = B.el?.querySelector('.pl-prompt'); if (t) t.value = `⚠ ${e.message}`; const g = B.el?.querySelector('.pl-go'); if (g) g.disabled = true; } }
  }, 250);
}
const placeBody = () => { const P = B.place; return { base: P.base, ref: P.ref, place: P.product, space: P.words, background: P.background, light: P.light, notes: P.notes, product: B.product || B.data?.kit?.products?.[0] || '', ratio: P.ratio }; };
function placeEditor(h, d) {
  const P = B.place;
  const items = d?.items || [];
  const base = items.find((x) => x.id === P.base);
  const refs = items.filter((x) => REF.has(x.kind) && x.url && x.file);
  const ref = refs.find((x) => x.id === P.ref) || null;
  const shown = ref || base;
  const boxEl = (k) => h('div', { class: `pl-box ${k}`, hidden: !P[k] ? '' : null, style: P[k] ? { left: `${P[k].x}%`, top: `${P[k].y}%`, width: `${P[k].w}%`, height: `${P[k].h}%` } : {} }, h('span', {}, k === 'product' ? 'Product' : 'Room for words'));
  const boxes = { product: boxEl('product'), words: boxEl('words') };
  const img = h('img', { src: shown?.url, alt: '', draggable: 'false', onload: (e) => { const r = e.target.naturalWidth / e.target.naturalHeight; P.ratio = RATIOS.reduce((m, x) => (Math.abs(x[1] - r) < Math.abs(m[1] - r) ? x : m))[0]; placePreview(); } });
  const at = (e) => { const r = img.getBoundingClientRect(); return { x: Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)), y: Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100)) }; };
  let from = null;
  const set = (a, b) => {
    const box = { x: Math.round(Math.min(a.x, b.x)), y: Math.round(Math.min(a.y, b.y)), w: Math.round(Math.abs(a.x - b.x)), h: Math.round(Math.abs(a.y - b.y)) };
    P[P.mode] = box;
    const el = boxes[P.mode];
    el.hidden = false;
    Object.assign(el.style, { left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%` });
  };
  const stage = h('div', { class: `pl-stage ${P.mode}`,
    onpointerdown: (e) => { e.preventDefault(); from = at(e); stage.setPointerCapture(e.pointerId); },
    onpointermove: (e) => { if (from) set(from, at(e)); },
    onpointerup: (e) => { if (!from) return; const to = at(e); if (Math.abs(to.x - from.x) < 3 || Math.abs(to.y - from.y) < 3) { P[P.mode] = null; boxes[P.mode].hidden = true; } from = null; go.disabled = !P.product; placePreview(); } },
  img, boxes.product, boxes.words);
  const field = (label, key, ph) => h('label', { class: 'pl-f' }, h('span', {}, label), h('input', { type: 'text', value: P[key], placeholder: ph, oninput: (e) => { P[key] = e.target.value; placePreview(); } }));
  const go = h('button', { class: 'primary pl-go', disabled: P.product ? null : '', onclick: () => act('place', async () => {
    const r = await api('/shots/edit', 'POST', placeBody());
    await copy(r.prompt, 'Edit prompt copied. Pomelli is opening and the picture is shown in its folder: drop it into Pomelli’s edit, paste the prompt, download the result.');
    B.place = null; B.shots = true;
  }) }, 'Copy the edit and open Pomelli');
  return [
    h('header', { class: 'ib-head' },
      h('div', {}, h('div', { class: 'ib-kick' }, 'Place like a reference'), h('h2', {}, base?.title || 'Product shot'),
        h('p', { class: 'meta' }, ref ? 'Drag a box over the reference where its product sits. Pomelli moves your product to that spot and size: close, not to the pixel, so check the result.' : 'Drag a box where the product should sit in the frame.')),
      h('button', { class: 'small ghost', 'aria-label': 'Back to the board', onclick: () => { B.place = null; draw(); } }, '← Board')),
    h('div', { class: 'pl' },
      h('div', { class: 'pl-left' },
        h('div', { class: 'seg pl-mode' },
          h('button', { type: 'button', class: P.mode === 'product' ? 'on' : '', onclick: () => { P.mode = 'product'; draw(); } }, '1 · Product box'),
          h('button', { type: 'button', class: P.mode === 'words' ? 'on' : '', onclick: () => { P.mode = 'words'; draw(); } }, '2 · Room for words (optional)')),
        stage,
        h('div', { class: 'pl-refs' }, h('span', { class: 'meta' }, 'Reference'),
          refs.map((x) => h('button', { class: `pl-ref${P.ref === x.id ? ' on' : ''}`, title: x.title || x.label, 'aria-label': x.title || x.label, 'aria-pressed': String(P.ref === x.id), style: { backgroundImage: `url("${x.url}")` }, onclick: () => { Object.assign(P, { ref: x.id, product: null, words: null, prompt: '' }); draw(); } })),
          h('button', { class: `pl-ref none${!P.ref ? ' on' : ''}`, 'aria-pressed': String(!P.ref), onclick: () => { Object.assign(P, { ref: null, product: null, words: null, prompt: '' }); draw(); } }, 'None'),
          refs.length ? null : h('span', { class: 'meta' }, 'No reference pictures on the board yet: Find references adds them.'))),
      h('div', { class: 'pl-right' },
        h('div', { class: 'pl-base' }, h('span', { class: 'pl-basepic', style: base?.url ? { backgroundImage: `url("${base.url}")` } : {} }), h('div', {}, h('b', {}, 'The picture Pomelli edits'), h('span', { class: 'meta' }, base?.title || ''))),
        field('Background and surface', 'background', 'warm beige wall, pale stone shelf'),
        field('Light', 'light', 'soft daylight from the left'),
        field('Anything else', 'notes', 'a sprig of rosemary beside it, slightly out of focus'),
        h('label', { class: 'pl-f' }, h('span', {}, 'The edit prompt (written from your boxes)'), h('textarea', { class: 'pl-prompt', readonly: true, rows: 11, placeholder: 'Drag the product box and the prompt appears here.' }, P.prompt)),
        h('div', { class: 'pl-go' }, go, h('span', { class: 'meta' }, 'The next picture you download from Pomelli lands on the board as this shot, placed.')))),
  ];
}
