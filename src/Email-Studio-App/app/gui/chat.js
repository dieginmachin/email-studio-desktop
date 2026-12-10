// Claude, inside the app. A real Claude Code session on your plan (it remembers the conversation), that runs the studio
// through the same connector any Claude chat uses. Lives in its own layer next to the app, so the app redrawing never
// touches what you're typing. ⌘K / Ctrl+K opens it from any page; on the Overview it is the page's main surface.
//
// The chat is wired to the studio itself: what you type is matched, as you type, against every email, layout, brand and
// brief template (the context index, 0 tokens), and the matches rise above the composer as picture cards. Tab or a click
// attaches one as a chip; @ opens the same picker by hand. Chips travel with the message as ids Claude's tools take.
// Claude's answer does the same in reverse: every email it opens or names shows up as a live design card with its one
// action, and lights up wherever else that email is on the page (pulse.js).
import { openEmail } from './flow.js';
import { runCard } from './workflows.js';
import { mark, onPulse, setTurn } from './pulse.js';
import { openReviewer, reviewHooks } from './review.js';
import { makerBadge, copyTag, eta } from './maker.js';
import { leadCard } from './lead.js';

let X = null;
const C = {
  dockHost: null, dockOpts: null, open: false, wide: false, list: [], chat: null, live: '', tools: [], running: false, history: false, draft: '',
  skipLead: new Set(), spotting: false, missing: new Set(), checked: new Set(),
  ctx: [], files: [], histQ: '', histAll: false, index: null, indexAt: 0, indexing: null, tray: { mode: '', items: [], sel: 0, label: '' }, thumbs: {}, fits: {}, refN: 0,
};
const V = { area: null, tray: null, chips: null, acts: null }; // the composer's live parts: updated in place, never rebuilt while you type
let root = null;
// what a card in the chat can do on the page it lives on (the Overview sets these; elsewhere the defaults below run)
export const chatActions = { open: null, review: null };

// the easy way to run the studio from the chat: one tap, or a slash command
const QUICK = [
  { label: 'What needs me today?', slash: '/today', prompt: 'What needs me today? Look at the studio and the new Slack messages, and give me a short list in order, each with what to do.' },
  { label: 'New Slack requests', slash: '/slack', prompt: 'Check Slack now for new requests and feedback, and tell me what came in and what you suggest for each.' },
  { label: 'Build what’s ready', slash: '/build', prompt: 'Which emails are ready to build? List them, then ask me before you queue them.' },
  { label: 'Sync the boards', slash: '/sync', prompt: 'Sync every board now and tell me what changed.' },
  { label: 'Plan next week', slash: '/plan', prompt: 'Plan next week for every brand that has briefs, and summarise the plan.' },
  { label: 'Organize the studio', slash: '/organize', prompt: 'Organize the studio the way I say (studio_organize). If I did not say how yet, show me which brand / workspace holds which emails, grouped by prospect, and ask how I want them. Before you move anything, say what will move and where.' },
  { label: 'What happened?', slash: '/recap', prompt: 'What happened in the studio since yesterday? Short.' },
];

// what each "ask Claude" button says: the pre-work of a design, in the studio's own rules (brief copy only, never post)
export const ASK = {
  brief: (n) => `Read the brief for ${n} with me: what is the email for, what goes in it, and is anything unclear before we design it?`,
  question: (n) => `What is the brief for ${n} still missing? List each gap, then draft one short message to the client asking for all of it. I’ll send it myself.`,
  copy: (n) => `Check the copy in the brief for ${n}: subject line, preview text and every section, against the brand’s rules and voice. Say what is missing, unclear or off-brand. Don’t rewrite anything that is already there.`,
  suggest: (n) => `The brief for ${n} is missing copy. Suggest the missing lines in the brand’s own voice, each marked as a suggestion that needs the client’s OK, and never invent a price, a code or a date.`,
  layout: (n) => `Which other layouts could ${n} start from? Give me three from this brand’s approved emails, one reason each, with a hero different from the last sends.`,
  calls: (n, e) => `Go through the open calls on ${n} v${e.version || 1} with me: which to fix, which to leave as is, what to ask the client, and whether it can be approved after.`,
  handoff: (n, e) => `Draft the hand-off note to the client for ${n} (approved v${e.version || 1}): what it is, where it is in Figma, and anything they still need to OK. I’ll post it myself.`,
};

export function initChat(helpers) {
  X = helpers;
  loadWorkflowCommands();
  root = document.getElementById('claude') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'claude' }));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && C.history) { e.stopPropagation(); e.preventDefault(); closeHistory(); } }, true);
  document.addEventListener('mousedown', (e) => { if (C.history && !e.target.closest('.cl-hist-pop, [data-hist]')) closeHistory(); });
  window.addEventListener('resize', () => { if (C.history) placeHistory(); });
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      toggle(true);
    }
    if (e.key === 'Escape' && C.open && !C.wide) toggle(false);
    // 1, 2, 3 answer the design card that is up, the way a quick question is answered (also from an empty message box)
    if (/^[1-9]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const box = e.target.closest?.('input, textarea, select, [contenteditable]');
      if (box && !(box.matches('.cl-panel textarea') && !box.value)) return;
      if (document.querySelector('.cv-modal, .rw-modal, .fc-wrap:not(.embed), .vx-wrap, .cn-pop')) return;
      const decks = host()?.querySelectorAll?.('.dk:not(.done) .dk-opts') || [];
      const b = decks[decks.length - 1]?.children[Number(e.key) - 1];
      if (b) { e.preventDefault(); b.classList.add('pressed'); setTimeout(() => b.classList.remove('pressed'), 180); b.click(); }
    }
    if (e.key === 'Escape' && C.wide && C.dockHost) { C.wide = false; C.open = false; render(); }
  });
  // a job starting or ending changes what the cards say (stage, version): read the index again, quietly
  onPulse((what) => { if (what === 'job' && C.index) loadIndex(true).then(() => { drawTray(); paintCards(); }); });
  reviewHooks.ask ||= (text, item) => chatSay(text, { item });
  reviewHooks.full ||= () => X.go('review');
  render();
}
export const chatOpen = () => C.open;

// docked: the Overview gives Claude the middle of the page (the same chat as ⌘K, it just lives on the page)
// an open email card or the vault covers the page: Claude then opens beside it instead of in the hidden column
const covered = () => !!document.querySelector('.fc-wrap:not(.embed), .vx-wrap');
const docked = () => !!(C.dockHost?.isConnected && !C.wide && !covered());
const host = () => (docked() ? C.dockHost : root);
export function dockChat(el, opts = null) { C.dockOpts = opts || C.dockOpts; if (C.dockHost === el && el.firstChild) return; C.dockHost = el; render(); }
export function undockChat() { const was = C.dockHost; C.dockHost = null; C.dockOpts = null; if (was) X.put(was); render(); }

// from another screen (a workflow's Claude step): that chat, opened
export async function showChat(id) { await openChat(id); toggle(true); }
export function toggle(open = !C.open) {
  if (docked() && open) { C.open = false; document.body.classList.remove('with-claude'); render(); setTimeout(() => { C.dockHost.querySelector('textarea')?.focus(); C.dockHost.scrollIntoView({ block: 'nearest' }); }, 30); return; }
  C.open = open;
  document.body.classList.toggle('with-claude', C.open && !C.wide);
  render();
  if (C.open) setTimeout(() => root.querySelector('textarea')?.focus(), 30);
}

// from anywhere in the app: open the chat with this message, and send it
export function askClaude(text, { send = true } = {}) {
  C.chat = null;
  C.live = '';
  C.tools = [];
  toggle(true);
  if (send) return post(text);
  C.draft = text;
  render();
}
// from anywhere in the app: put this email, layout or brand in the composer as a chip (and say what to ask, if anything)
export function attachToChat(item, { text = null } = {}) {
  attach(item, { quiet: true });
  if (text !== null && !C.draft.trim()) C.draft = text;
  toggle(true);
  render();
  setTimeout(() => host().querySelector('textarea')?.focus(), 40);
}

// the task in focus on the home page: it rides in the composer as one chip (the next one replaces it), nothing is focused
export function chatAbout(item) {
  C.ctx = C.ctx.filter((c) => !c.about);
  if (item && !has(item)) C.ctx.unshift({ ...item, about: true });
  drawChips(); drawActs();
}
// say this in the chat that is open (the home page's "ask Claude" buttons): same thread, with the email attached
export function chatSay(text, { item = null, send = true } = {}) {
  if (send && C.running) return X.toast('Claude is still answering. Ask again in a moment.');
  if (item) { C.ctx = C.ctx.filter((c) => !c.about && idOf(c) !== idOf(item)); C.ctx.unshift({ ...item, about: true }); }
  if (!docked()) toggle(true);
  if (send) return post(text);
  C.draft = text;
  render();
  setTimeout(() => { const a = host().querySelector('textarea'); a?.focus(); a?.setSelectionRange(a.value.length, a.value.length); }, 40);
}

// live events from the server (the app passes them on)
// workflows that answer a chat command (/lead brand.com …), and the run cards in the open chat, kept live
const WF = { cmds: [], runs: {} };
export function loadWorkflowCommands() { return X?.api('/api/workflows/commands').then((c) => { WF.cmds = Array.isArray(c) ? c : []; }).catch(() => {}); }
export function chatWorkflowEvent(e) {
  if (e?.kind === 'def') return loadWorkflowCommands();
  if (!e?.id || !(e.id in WF.runs)) return;
  X.api(`/api/workflows/runs/${e.id}`).then((r) => { WF.runs[e.id] = r; paintRun(e.id); }).catch(() => {});
}
function paintRun(id) {
  const r = WF.runs[id];
  for (const el of host().querySelectorAll(`[data-run-slot="${id}"]`)) X.put(el, r ? runCard(X, r, { compact: true, after: () => chatWorkflowEvent({ id }) }) : X.h('p', { class: 'meta' }, 'Loading the run…'));
}
function workflowMessage(m) {
  const h = X.h;
  if (!(m.workflow in WF.runs)) { WF.runs[m.workflow] = null; chatWorkflowEvent({ id: m.workflow }); }
  const slot = h('div', { class: 'cl-wf', 'data-run-slot': m.workflow });
  const r = WF.runs[m.workflow];
  X.put(slot, r ? runCard(X, r, { compact: true, after: () => chatWorkflowEvent({ id: m.workflow }) }) : h('p', { class: 'meta' }, 'Loading the run…'));
  return h('div', { class: 'cl-claude cl-wf-msg' }, h('div', { class: 'cl-avatar' }, spark()), h('div', { class: 'cl-body' }, h('div', { class: 'cl-mirror-h' }, h('b', {}, 'Workflow'), h('span', {}, `started here · ${X.ago(m.at)}`)), slot));
}
async function startWorkflow(text) {
  try {
    const r = await X.api('/api/workflows/chat', { method: 'POST', body: { text, chat: C.running ? null : C.chat?.id || null } });
    C.draft = '';
    if (V.area) V.area.value = '';
    WF.runs[r.id] = r;
    if (r.chat) await openChat(r.chat, { keep: true });
    X.toast(r.state === 'failed' ? 'The workflow stopped at its first step: see the card.' : 'Workflow started: its card follows every step here.');
  } catch (e) { X.toast(e.message, true); }
}

export function chatEvent(data) {
  // something done outside the chat was posted into it (the mirror): show it now in the chat that's open, or open it
  if (data.kind === 'mirror') {
    if (!C.running && (!C.chat || C.chat.id === data.id)) { if (!C.open && !docked()) toggle(true); return openChat(data.id, { keep: true }); }
    return loadList();
  }
  // the answer can start streaming before the send call returns the new chat's id
  if (C.chat && !C.chat.id && C.running && data.kind === 'start') C.chat.id = data.id;
  if (!C.chat || data.id !== C.chat.id) {
    if (data.kind === 'done') loadList();
    return;
  }
  if (data.kind === 'delta') {
    C.live += data.text;
    const el = host().querySelector('[data-live]');
    if (el) {
      el.innerHTML = md(liveText(C.live));
      // a design Claude just named: its card appears while the sentence is still being written
      const n = refsOf(C.live).length;
      if (n !== C.refN) { C.refN = n; paintCards(); }
      scrollDown();
      return;
    }
  } else if (data.kind === 'tool') C.tools.push(data.tool);
  else if (data.kind === 'done') {
    C.running = false;
    const last = C.chat.messages[C.chat.messages.length - 1];
    if (last?.role === 'assistant') Object.assign(last, data.message, { pending: false });
    C.live = '';
    C.tools = [];
    C.refN = 0;
    loadList();
    loadIndex(true).then(() => paintCards());
  }
  render();
}

async function loadList() {
  C.list = await X.api('/api/chats').catch(() => []);
}
async function openChat(id, { keep = false } = {}) {
  // the cards under an answer are drawn from the list of designs: have it before the chat is drawn, or they show bare ids
  [C.chat] = await Promise.all([X.api(`/api/chats/${id}`), C.index ? null : loadIndex().catch(() => null)]);
  C.running = !!C.chat.running;
  const last = C.chat.messages[C.chat.messages.length - 1];
  C.live = C.running && last?.role === 'assistant' ? last.text || '' : '';
  C.tools = C.running ? [...(last?.tools || [])] : [];
  if (!keep) closeHistory();
  render();
}

// ---- past chats: a small popover next to the button that opened it, outside the panel (the chat never moves) ----------
let histEl = null;
function closeHistory() {
  C.history = false;
  histEl?.remove();
  histEl = null;
  for (const b of document.querySelectorAll('[data-hist].on')) b.classList.remove('on');
}
async function toggleHistory(btn) {
  if (C.history) return closeHistory();
  C.history = btn?.dataset?.hist || 'head';
  C.histQ = '';
  C.histAll = false;
  C.histLoading = !C.list.length;
  drawHistory();
  await loadList();
  C.histLoading = false;
  drawHistory();
  histEl?.querySelector('input')?.focus();
}
function placeHistory() {
  if (!histEl) return;
  const a = document.querySelector(`.cl-panel [data-hist="${C.history}"]`) || document.querySelector('.cl-panel [data-hist]');
  if (!a) return closeHistory();
  a.classList.add('on');
  const r = a.getBoundingClientRect(), W = Math.min(360, innerWidth - 16);
  Object.assign(histEl.style, { width: `${W}px`, left: `${Math.max(8, Math.min(r.left, innerWidth - W - 8))}px`, top: '', bottom: '' });
  const up = r.top > innerHeight / 2;
  if (up) { histEl.style.bottom = `${innerHeight - r.top + 8}px`; histEl.style.maxHeight = `${Math.max(180, r.top - 24)}px`; }
  else { histEl.style.top = `${r.bottom + 8}px`; histEl.style.maxHeight = `${Math.max(180, innerHeight - r.bottom - 24)}px`; }
  histEl.classList.toggle('up', up);
}
function drawHistory() {
  if (!C.history) return;
  const h = X.h;
  if (!histEl) {
    histEl = h('div', { class: 'cl-hist-pop', role: 'dialog', 'aria-label': 'Past chats' });
    document.body.append(histEl);
  }
  const q = C.histQ.trim().toLowerCase();
  const found = q ? C.list.filter((c) => String(c.title || '').toLowerCase().includes(q)) : C.list;
  const SHOW = 6;
  const list = C.histAll || q ? found : found.slice(0, SHOW);
  const input = h('input', { type: 'search', placeholder: 'Search past chats', 'aria-label': 'Search past chats', value: C.histQ });
  input.addEventListener('input', () => { C.histQ = input.value; const at = input.selectionStart; drawHistory(); const i = histEl.querySelector('input'); i.focus(); i.setSelectionRange(at, at); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && list[0]) openChat(list[0].id); });
  X.put(histEl,
    h('div', { class: 'cl-hist-h' }, h('b', {}, 'Past chats'), h('span', { class: 'cl-hist-n' }, C.list.length ? String(C.list.length) : ''),
      h('button', { type: 'button', class: 'cl-hist-new', onclick: () => { closeHistory(); newChat(); } }, '＋ New chat')),
    C.list.length > SHOW ? input : null,
    h('div', { class: `cl-hist-list${C.histAll ? ' all' : ''}` },
      list.length ? list.map((c) => h('div', { class: `cl-hist-row${C.chat?.id === c.id ? ' cur' : ''}` },
        h('button', { type: 'button', class: 'cl-hist-open', onclick: () => openChat(c.id), title: c.title },
          h('span', { class: 'cl-hist-t' }, c.running ? h('i', { class: 'cl-hist-live', 'aria-label': 'Answering' }) : null, c.title || 'Untitled'),
          h('span', { class: 'cl-hist-m' }, `${X.ago(c.updatedAt)}${c.turns > 1 ? ` · ${c.turns} messages` : ''}`)),
        h('button', { type: 'button', class: 'cl-hist-x', 'aria-label': `Delete “${c.title}”`, title: 'Delete', onclick: async (e) => { e.stopPropagation(); await X.api(`/api/chats/${c.id}`, { method: 'DELETE' }); if (C.chat?.id === c.id) { C.chat = null; render(); } await loadList(); drawHistory(); } }, '×')))
        : h('p', { class: 'cl-hist-empty' }, q ? 'No chat matches that.' : C.histLoading ? 'Loading…' : 'No past chats yet.')),
    !q && found.length > SHOW ? h('button', { type: 'button', class: 'cl-hist-more', onclick: () => { C.histAll = !C.histAll; drawHistory(); } }, C.histAll ? 'Show fewer' : `Show all ${found.length}`) : null);
  placeHistory();
}
function newChat() {
  C.chat = null; C.live = ''; C.running = false;
  closeHistory();
  render();
  setTimeout(() => host().querySelector('textarea')?.focus(), 30);
}

// ---- files: screenshots, photos, PDFs, docs (pick, paste or drop) — uploaded at once, read by Claude when sent ---------
const MAX_FILE = 20 * 1024 * 1024;
const fileKind = (n) => (/\.(png|jpe?g|gif|webp)$/i.test(n) ? 'image' : /\.pdf$/i.test(n) ? 'pdf' : 'file');
let fileInput = null;
function pickFiles() {
  if (!fileInput) {
    fileInput = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: 'image/*,.pdf,.txt,.md,.csv,.json,.html,.doc,.docx', hidden: true });
    fileInput.addEventListener('change', () => { addFiles(fileInput.files); fileInput.value = ''; });
    document.body.append(fileInput);
  }
  fileInput.click();
}
function addFiles(list) {
  const files = [...(list || [])];
  if (!files.length) return;
  for (const f of files) {
    if (C.files.length >= 10) { X.toast('Up to 10 files per message.', true); break; }
    if (f.size > MAX_FILE) { X.toast(`${f.name} is over 20 MB.`, true); continue; }
    // a pasted screenshot comes in as "image.png": give it a name worth reading back
    const name = /^image\.(png|jpe?g|gif|webp)$/i.test(f.name) ? `screenshot-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${f.name.split('.').pop()}` : f.name || 'file';
    const it = { key: Math.random().toString(36).slice(2), name, kind: fileKind(name), preview: f.type.startsWith('image/') ? URL.createObjectURL(f) : null, id: null, url: null, err: null };
    it.up = new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('Couldn’t read the file.')); r.readAsDataURL(f); })
      .then((data) => X.api('/api/chats/upload', { method: 'POST', body: { name, data } }))
      .then((r) => { Object.assign(it, { id: r.id, name: r.name, url: r.url }); })
      .catch((e) => { it.err = e.message || 'Upload failed'; X.toast(`${name}: ${it.err}`, true); })
      .finally(() => drawChips());
    C.files.push(it);
  }
  drawChips(true);
  V.area?.focus();
}
function unfile(i) {
  const [f] = C.files.splice(i, 1);
  if (f?.preview) setTimeout(() => URL.revokeObjectURL(f.preview), 1000);
  drawChips();
  V.area?.focus();
}
const FILE_GLYPH = '<svg viewBox="0 0 16 16"><path d="M4 2.5h5.5L12 5v8.5H4Z"/><path d="M9.5 2.5V5H12"/></svg>';
function fileChip(f, i, sent = false) {
  const h = X.h;
  const src = f.preview || (f.kind === 'image' ? f.url : null);
  const busy = !sent && !f.id && !f.err;
  return h(sent && f.url ? 'a' : 'span', { class: `cx-chip cx-file k-file${f.kind === 'image' ? ' img' : ''}${busy ? ' busy' : ''}${f.err ? ' err' : ''}${sent ? ' sent' : ''}`, title: f.err ? `${f.name}: ${f.err}` : f.name, ...(sent && f.url ? { href: f.url, target: '_blank', rel: 'noopener' } : {}) },
    h('span', { class: `cx-chip-pic${src ? '' : ' none'}` }, src ? h('img', { src, alt: '' }) : h('span', { class: 'cx-glyph', 'aria-hidden': 'true', html: FILE_GLYPH })),
    h('span', { class: 'cx-chip-t' }, f.name),
    busy ? h('i', { class: 'cx-file-spin', 'aria-label': 'Uploading' }) : null,
    sent ? null : h('button', { type: 'button', class: 'cx-chip-x', 'aria-label': `Remove ${f.name}`, 'data-cx': 'unfile', 'data-i': i }, '×'));
}

function page() {
  const p = X.page?.() || '';
  return p;
}
async function post(raw) {
  let text = String(raw || '').trim();
  if (C.running) return;
  if (C.files.some((f) => !f.id && !f.err)) {
    X.toast('Uploading your files…');
    await Promise.all(C.files.map((f) => f.up));
    if (C.running) return;
    text = String(V.area?.value ?? raw ?? '').trim() || text;
  }
  const files = C.files.filter((f) => f.id).map((f) => ({ id: f.id, name: f.name, kind: f.kind, url: f.url }));
  const ctx = C.ctx.map(pub);
  if (!text && files.length) text = files.length === 1 ? (files[0].kind === 'image' ? 'Look at this screenshot.' : 'Look at this file.') : 'Look at these files.';
  if (!text && ctx.length) text = ctx.length === 1 ? 'Look at this one: where does it stand, and what should I do next?' : 'Look at these: where does each stand, and what should I do next?';
  if (!text || C.running) return;
  if (WF.cmds.some((w) => w.command === text.split(/\s/)[0])) { if (!files.length && !ctx.length) return startWorkflow(text); }
  const q = QUICK.find((x) => text.split(/\s/)[0] === x.slash);
  if (q) text = `${q.prompt}${text.slice(q.slash.length).trim() ? `\n\n${text.slice(q.slash.length).trim()}` : ''}`;
  // a website the studio doesn't know: the setup card comes first (plain code, no usage), then Claude with all of it in hand
  if (!q && /[a-z0-9-]\.[a-z]{2,}/i.test(text) && !C.spotting) {
    C.spotting = true;
    const s = await X.api('/api/lead/spot', { method: 'POST', body: { text } }).catch(() => null);
    if (s?.lead && !s.lead.known && !C.skipLead.has(s.lead.host)) {
      try {
        const r = await X.api('/api/lead/open', { method: 'POST', body: { id: C.chat?.id || null, text, page: page(), context: ctx, files: files.map(({ id, name }) => ({ id, name })) } });
        C.draft = ''; C.ctx = []; C.files = [];
        C.tray = { mode: '', items: [], sel: 0, label: '' };
        if (V.area) V.area.value = '';
        await openChat(r.id, { keep: true });
        return;
      } catch (e) { X.toast(e.message); } finally { C.spotting = false; }
    }
    C.spotting = false;
  }
  C.running = true;
  C.live = '';
  C.tools = [];
  C.draft = '';
  C.ctx = [];
  C.files = [];
  C.tray = { mode: '', items: [], sel: 0, label: '' };
  const at = new Date().toISOString();
  C.chat = C.chat || { id: null, title: text.slice(0, 60), messages: [] };
  C.chat.messages.push({ role: 'user', text, at, ...(ctx.length ? { ctx } : {}), ...(files.length ? { files } : {}) }, { role: 'assistant', text: '', tools: [], pending: true, at });
  render();
  try {
    const r = await X.api('/api/chats', { method: 'POST', body: { id: C.chat.id, text, page: page(), context: ctx, files: files.map(({ id, name }) => ({ id, name })) } });
    C.chat.id = r.id;
  } catch (e) {
    C.running = false;
    const last = C.chat.messages[C.chat.messages.length - 1];
    Object.assign(last, { pending: false, error: e.message });
    render();
  }
}

// ---- the context index: everything the chat can point at ------------------------------------------------------------------
const STOP = new Set('the a an and or for of to in on at with from this that these those it its is are be can you we me my our your please let lets what which who how when where why do does did need want make new next all any some email emails design designs one first then than them they have has not but about into out up now just also'.split(' '));
const toks = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ#]/g, '').split(/[^a-z0-9%]+/).filter(Boolean);
const idOf = (it) => `${it.kind}:${it.key}`;
// what travels with a message (and is stored with it): enough to draw the chip again, nothing private
const pub = (it) => ({ kind: it.kind, key: it.key, brand: it.brand || null, brandName: it.brandName || null, id: it.id || null, fileKey: it.fileKey || null, name: it.name, img: it.img || C.thumbs[it.id] || null, stage: it.stage || null, version: it.version || 0 });

function loadIndex(force = false) {
  if (C.indexing) return C.indexing;
  if (!force && C.index && Date.now() - C.indexAt < 20000) return Promise.resolve(C.index);
  C.indexing = X.api('/api/context').then((d) => {
    for (const it of [...d.emails, ...d.layouts, ...d.brands, ...d.briefs]) {
      it._t = [...new Set(toks(it.name))].filter((t) => !STOP.has(t) && (t.length > 2 || /\d/.test(t)));
      it._b = toks(it.kind === 'brand' ? it.name : it.brandName || it.category || '');
    }
    C.index = d; C.indexAt = Date.now();
    setTurn(d.turn);
    return d;
  }).catch(() => C.index).finally(() => { C.indexing = null; });
  return C.indexing;
}
const all = () => (C.index ? [...C.index.emails, ...C.index.layouts, ...C.index.brands, ...C.index.briefs] : []);
const emailOf = (brand, id) => C.index?.emails.find((e) => e.brand === brand && e.id === id) || null;
const has = (it) => C.ctx.some((c) => idOf(c) === idOf(it));

// what the draft is about: the emails, layouts and brands it names (whole words, and the word still being typed)
const WANT_LAYOUT = /\b(layouts?|templates?|precedents?|start(ing)? from|based on|inspo|inspiration|structure|like the|same as|reuse|hero|module)\b/i;
const WANT_EMAIL = /\b(review|approve|build|fix|copy|version|check|late|send|brief|ready|status|bounce|change|edit)\b/i;
function score(words, partial, wantL, wantE) {
  const full = new Set(words);
  const starts = (t) => !!partial && partial.length >= 3 && t !== partial && t.startsWith(partial);
  const out = [];
  for (const it of all()) {
    if (has(it)) continue;
    const brandHit = it._b.some((t) => t.length > 2 && (full.has(t) || starts(t) || t === partial));
    let s = 0, hits = 0;
    if (it.kind === 'brand') s = brandHit ? 2.4 : 0;
    else {
      for (const t of it._t) {
        if (full.has(t) || t === partial) { s += t.length >= 5 ? 2 : 1.2; hits++; } else if (starts(t)) { s += 1; hits++; }
      }
      if (hits) s *= 0.55 + 0.45 * (hits / Math.max(1, it._t.length));
      if (brandHit) s += hits ? 0.9 : it.kind === 'layout' && wantL ? 1.7 : it.kind === 'email' && wantE ? 1.7 : 0;
      if (s && it.kind === 'layout' && wantL) s += 1.2;
      if (s && it.kind === 'email') s += (wantE ? 0.6 : 0) + (it.stage === 'review' ? 0.25 : it.stage === 'approved' ? -0.3 : 0);
      if (s && it.kind === 'brief') s -= 0.4;
    }
    if (s >= 1.6) out.push([s, it]);
  }
  return out.sort((a, b) => b[0] - a[0]).map((x) => x[1]);
}
function autoMatch(text) {
  const raw = toks(text);
  if (!raw.length || !C.index) return [];
  const typing = !/\s$/.test(text);
  const partial = typing ? raw[raw.length - 1] : null;
  const words = (typing ? raw.slice(0, -1) : raw).filter((t) => !STOP.has(t));
  const found = score(words, partial && !STOP.has(partial) ? partial : null, WANT_LAYOUT.test(text), WANT_EMAIL.test(text));
  // a mix reads better than six of one kind: at most four of a kind
  const per = {};
  return found.filter((it) => (per[it.kind] = (per[it.kind] || 0) + 1) <= 4).slice(0, 6);
}
function pickList(q) {
  if (!C.index) return [];
  const words = toks(q);
  if (!words.length) {
    const e = C.index.emails.filter((x) => !has(x));
    return [...e.filter((x) => x.stage === 'review').slice(0, 3), ...e.filter((x) => x.stage === 'ready').slice(0, 2), ...C.index.brands.filter((x) => !has(x)).slice(0, 2), ...C.index.layouts.filter((x) => !has(x)).slice(0, 2)].slice(0, 8);
  }
  const last = words[words.length - 1];
  const found = score(words.slice(0, -1), last, true, true);
  if (found.length) return found.slice(0, 8);
  // nothing by whole word: anything that contains what was typed
  const needle = q.toLowerCase();
  return all().filter((it) => !has(it) && `${it.name} ${it.brandName || ''}`.toLowerCase().includes(needle)).slice(0, 8);
}
// the @ being typed at the cursor, if any
function atToken() {
  const a = V.area;
  if (!a) return null;
  const m = a.value.slice(0, a.selectionStart).match(/(^|\s)@([^\s@]{0,40})$/);
  return m ? { q: m[2], from: a.selectionStart - m[2].length - 1, to: a.selectionStart } : null;
}

// the layouts the matcher would start an unbuilt email from: fetched once per attached email (code only, 0 tokens)
function fitsFor(e) {
  const k = `${e.brand}/${e.id}`;
  if (!(k in C.fits)) {
    C.fits[k] = null;
    X.api(`/api/brands/${e.brand}/layouts/${e.id}`).then((m) => {
      C.fits[k] = (m?.candidates || []).slice(0, 4).map((c) => ({ kind: 'layout', key: `${c.fileKey}:${c.id}`, brand: c.brand || e.brand, brandName: c.brandName || e.brandName, id: c.id, fileKey: c.fileKey, name: c.name, img: c.thumb ? `/thumbs/${c.brand || e.brand}/${String(c.thumb).split('/').pop()}` : null, why: (c.why || []).slice(0, 2).join(' · '), fit: true }));
      computeTray();
    }).catch(() => { C.fits[k] = []; });
  }
  return C.fits[k] || [];
}

function computeTray() {
  const at = atToken();
  let t;
  if (at) t = { mode: 'pick', items: pickList(at.q), label: at.q ? 'Attach' : 'Attach a design, a layout or a brand', at };
  else {
    const items = autoMatch(V.area?.value || '');
    const open = C.ctx.find((c) => c.kind === 'email' && !c.about && !c.version && ['ready', 'brief'].includes(c.stage)); // not for the task in focus: its Layout step shows them
    const fits = !items.length && open && !C.ctx.some((c) => c.kind === 'layout') ? fitsFor(open).filter((x) => !has(x)) : [];
    t = items.length ? { mode: 'auto', items, label: 'In your studio' } : fits.length ? { mode: 'fit', items: fits, label: `Layouts that fit ${short(open.name, open.brandName)}` } : { mode: '', items: [], label: '' };
  }
  const same = t.mode === C.tray.mode && t.items.length === C.tray.items.length && t.items.every((x, i) => idOf(x) === idOf(C.tray.items[i]));
  t.sel = same ? Math.min(C.tray.sel, Math.max(0, t.items.length - 1)) : 0;
  C.tray = t;
  drawTray(!same);
}

function attach(it, { quiet = false } = {}) {
  if (!it || has(it)) return;
  const tok = C.tray.mode === 'pick' ? atToken() : null;
  C.ctx.push(it);
  if (tok && V.area) {
    const v = V.area.value;
    V.area.value = `${v.slice(0, tok.from)}${v.slice(tok.to)}`.replace(/ {2,}/g, ' ');
    V.area.selectionStart = V.area.selectionEnd = tok.from;
    C.draft = V.area.value;
  }
  if (quiet) return;
  drawChips(true);
  computeTray();
  V.area?.focus();
}
function detach(i) {
  C.ctx.splice(i, 1);
  drawChips();
  computeTray();
  V.area?.focus();
}

// ---- pictures -----------------------------------------------------------------------------------------------------------------
const KIND = { email: 'Design', layout: 'Layout', brand: 'Brand', brief: 'Brief' };
const STAGE = { review: ['Your review', 'bad'], ready: ['Ready to build', 'info'], brief: ['Needs a brief', 'warn'], working: ['Designing', 'run'], approved: ['Approved', 'ok'] };
const short = (t, brand) => {
  let s = String(t || '').replace(/^\([A-Z0-9]{1,6}\)\s*\d{6}\s*\|\s*/, '').replace(/^\d{6}\s*(\([A-Z]{1,4}\))?\s*/, '');
  if (brand) s = s.replace(new RegExp(`^${String(brand).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–·:|]\\s*`, 'i'), '');
  return s || t;
};
const sendText = (d) => d == null ? null : d < -1 ? `${-d} days late` : d === -1 ? '1 day late' : d === 0 ? 'Sends today' : d === 1 ? 'Sends tomorrow' : d < 7 ? `Sends in ${d} days` : `Sends in ${Math.round(d / 7)} wk`;
const GLYPH = {
  email: '<rect x="3" y="2.5" width="10" height="11" rx="1.5"/><path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3"/>',
  layout: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M2.5 6.5h11M7 6.5v7"/>',
  brand: '<path d="M8 2.5 13.5 8 8 13.5 2.5 8Z"/>',
  brief: '<path d="M4 2.5h6l2.5 2.5v8.5H4Z"/><path d="M6 8h4M6 10.5h4"/>',
};
const glyph = (k) => X.h('span', { class: 'cx-glyph', 'aria-hidden': 'true', html: `<svg viewBox="0 0 16 16">${GLYPH[k] || GLYPH.email}</svg>` });
function pic(it, cls = 'cx-pic') {
  const h = X.h;
  const src = it.img || C.thumbs[it.id] || null;
  const el = h('span', { class: `${cls}${src ? '' : ' none'} k-${it.kind}`, 'data-thumb': it.kind === 'layout' ? it.id : null });
  if (src) el.append(h('img', { src, alt: '', loading: 'lazy', 'data-fb': it.imgFallback || null }));
  else el.append(it.kind === 'brand' ? h('b', {}, String(it.name || '?').slice(0, 1)) : glyph(it.kind));
  return el;
}
// a picture that failed: try its fallback once, else show the glyph
function imgError(ev) {
  const t = ev.target;
  if (t.tagName !== 'IMG' || !t.closest('.cl-panel')) return;
  if (t.dataset.fb && !t.src.endsWith(t.dataset.fb)) { const fb = t.dataset.fb; delete t.dataset.fb; t.src = fb; return; }
  const box = t.parentNode;
  t.remove();
  if (!box) return;
  box.classList.add('none');
  if (box.matches('.cx-pic, .cx-chip-pic') && !box.firstChild) box.append(glyph('email'));
}
// Figma renders each layout preview on request (cached after): fetch the missing ones, then paint them in place
function thumbsFor(list) {
  const need = list.filter((c) => c.kind === 'layout' && c.fileKey && !c.img && !(c.id in C.thumbs));
  if (!need.length) return;
  const by = {};
  for (const c of need) { C.thumbs[c.id] = null; (by[c.brand] ||= []).push({ id: c.id, fileKey: c.fileKey }); }
  for (const [brand, items] of Object.entries(by)) X.api(`/api/brands/${brand}/thumbs`, { method: 'POST', body: { items } }).then((t) => {
    for (const [id, url] of Object.entries(t.thumbs || {})) {
      if (!url) continue;
      C.thumbs[id] = url;
      for (const el of document.querySelectorAll(`.cl-panel [data-thumb="${CSS.escape(id)}"]`)) { el.classList.remove('none'); el.replaceChildren(X.h('img', { src: url, alt: '' })); }
    }
  }).catch(() => {});
}

// ---- the composer's live parts -------------------------------------------------------------------------------------------------
function drawTray(fresh = false) {
  const el = V.tray;
  if (!el?.isConnected) return;
  const h = X.h, t = C.tray;
  el.className = `cl-tray${t.items.length ? ' on' : ''} m-${t.mode || 'none'}${fresh ? ' fresh' : ''}`;
  if (!t.items.length) { el.replaceChildren(); return; }
  thumbsFor(t.items);
  X.put(el,
    h('div', { class: 'cl-tray-h' }, h('span', {}, t.label), h('span', { class: 'cl-tray-k' }, t.mode === 'pick' ? '↑↓ to move · Enter to attach' : 'Tab to attach')),
    h('div', { class: 'cl-tray-row', role: 'listbox', 'aria-label': t.label }, t.items.map((it, i) => h('button', {
      type: 'button', class: `cx-sugg${i === t.sel ? ' sel' : ''} k-${it.kind}`, role: 'option', 'aria-selected': String(i === t.sel), 'data-cx': 'attach', 'data-i': i, 'data-ref': it.kind === 'email' ? it.key : null, style: { '--i': i },
      title: `${KIND[it.kind]}: ${it.name}${it.brandName ? ` · ${it.brandName}` : ''}`,
    },
      pic(it),
      h('span', { class: 'cx-sugg-b' },
        h('b', {}, short(it.name, it.brandName)),
        h('span', { class: 'cx-sugg-m' }, h('i', { class: `cx-kind k-${it.kind}` }, KIND[it.kind]), it.why || (it.kind === 'email' ? [it.brandName, STAGE[it.stage]?.[0]].filter(Boolean).join(' · ') : it.kind === 'brand' ? `${it.open || 0} open${it.review ? ` · ${it.review} to review` : ''}` : it.brandName || it.category || '')))))));
  mark(el);
}
function drawChips(fresh = false) {
  const el = V.chips;
  if (!el?.isConnected) return;
  const h = X.h;
  el.classList.toggle('on', C.ctx.length + C.files.length > 0);
  X.put(el, C.files.map((f, i) => fileChip(f, i)), C.ctx.map((it, i) => h('span', { class: `cx-chip k-${it.kind}${fresh && i === C.ctx.length - 1 ? ' fresh' : ''}`, 'data-ref': it.kind === 'email' ? it.key : null, title: `${KIND[it.kind]}: ${it.name}` },
    pic(it, 'cx-chip-pic'), h('span', { class: 'cx-chip-t' }, short(it.name, it.brandName)),
    h('button', { type: 'button', class: 'cx-chip-x', 'aria-label': `Remove ${it.name}`, 'data-cx': 'detach', 'data-i': i }, '×'))));
  thumbsFor(C.ctx);
  drawActs();
  mark(el);
}
// what one click can do with what's attached (no tokens: these press the app's own buttons)
function drawActs() {
  const el = V.acts;
  if (!el?.isConnected) return;
  const h = X.h;
  const lay = C.ctx.find((c) => c.kind === 'layout');
  const e = C.ctx.filter((c) => c.kind === 'email' && (lay || !c.about));
  const one = e.length === 1 ? emailOf(e[0].brand, e[0].id) || e[0] : null;
  const acts = [];
  if (one?.stage === 'ready' && lay) acts.push(['buildfrom', `Build from “${short(lay.name, lay.brandName).slice(0, 28)}”`, 'ink']);
  if (one?.stage === 'ready') acts.push(['build', 'Build it', lay ? '' : 'ink']);
  if (one?.stage === 'review') acts.push(['review', 'Open review', 'ink']);
  if (one) acts.push(['open', 'Open the card', '']);
  if (e.length > 1 && e.every((x) => (emailOf(x.brand, x.id) || x).stage === 'ready')) acts.push(['buildall', `Build all ${e.length}`, 'ink']);
  el.classList.toggle('on', acts.length > 0);
  X.put(el, acts.map(([k, l, cls]) => h('button', { type: 'button', class: `cx-act ${cls}`, 'data-cx': k, 'data-brand': one?.brand || null, 'data-id': one?.id || null }, l)));
}

// ---- actions on anything in the chat that stands for an email -------------------------------------------------------------------
async function openCard(brand, id) {
  if (chatActions.open) return chatActions.open(brand, id);
  const cv = await X.api('/api/canvas').catch(() => null);
  const c = cv?.brands?.find((b) => b.slug === brand)?.cards.find((y) => y.id === id);
  if (c) openEmail(X, c, cv);
  else X.toast('This email isn’t on the board yet: sync boards, then open it.', true);
}
async function build(brand, id, btn) {
  const e = emailOf(brand, id);
  if (btn) { btn.disabled = true; btn.textContent = 'Queued'; }
  try {
    await X.api('/api/jobs', { method: 'POST', body: { type: 'build', brand, target: id, title: `Build · ${e?.name || id}` } });
    X.toast('Queued: it shows in your tasks while it builds.');
  } catch (err) { X.toast(err.message, true); if (btn) { btn.disabled = false; btn.textContent = 'Build'; } }
}
async function onClick(ev) {
  const t = ev.target.closest('[data-cx]');
  if (!t) return;
  const { cx, brand, id } = t.dataset;
  if (cx === 'attach') return attach(C.tray.items[Number(t.dataset.i)]);
  if (cx === 'detach') return detach(Number(t.dataset.i));
  if (cx === 'unfile') return unfile(Number(t.dataset.i));
  if (cx === 'files') return pickFiles();
  if (cx === 'pick') { V.area.value = `${V.area.value}${V.area.value && !/\s$/.test(V.area.value) ? ' ' : ''}@`; C.draft = V.area.value; V.area.focus(); return computeTray(); }
  if (cx === 'open') return openCard(brand, id);
  if (cx === 'review') return chatActions.review ? chatActions.review(brand, id) : openReviewer(X, { brand, id });
  if (cx.startsWith('dk-')) return deckClick(cx, t);
  if (cx === 'build') { await build(brand, id, t.classList.contains('cx-act') ? null : t); if (t.classList.contains('cx-act')) { C.ctx = []; drawChips(); computeTray(); } return; }
  if (cx === 'buildfrom') {
    const lay = C.ctx.find((c) => c.kind === 'layout');
    try { await X.api(`/api/emails/${brand}/${id}/pick`, { method: 'POST', body: { id: lay.id, name: lay.name, fileKey: lay.fileKey, why: lay.why || 'Picked in the chat' } }); } catch (err) { return X.toast(err.message, true); }
    await build(brand, id);
    C.ctx = []; drawChips(); return computeTray();
  }
  if (cx === 'buildall') { for (const e of C.ctx.filter((c) => c.kind === 'email')) await build(e.brand, e.id); C.ctx = []; drawChips(); return computeTray(); }
  if (cx === 'ask') { const e = emailOf(brand, id); if (e) attach(e); return; }
}

// ---- a small, safe markdown: escape first, then the few marks Claude uses -------------------------------------------------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const REF = /\[\[([a-z0-9-]{1,60})\/([A-Za-z0-9_.-]{1,80})\]\]/g;
const refsOf = (text) => [...String(text || '').matchAll(REF)].map((m) => ({ kind: 'email', brand: m[1], id: m[2] }));
// while it streams: a reference still being written stays out of sight until it closes
const liveText = (t) => t.replace(/\[\[[^\]\n]{0,150}\]?$/, '');
// [[brand/id]] in an answer: a small live mark in the sentence (the full card sits under the answer)
function refMark(_, brand, id) {
  const e = emailOf(brand, id);
  const st = e ? STAGE[e.stage] : null;
  const img = e?.img || e?.imgFallback || '';
  return `<span class="cx-ref${st ? ` ${st[1]}` : ''}" role="button" tabindex="0" data-cx="open" data-brand="${brand}" data-id="${id}" data-ref="${brand}/${id}" title="${e ? esc(`${e.name} · ${e.brandName}`) : `${brand}/${id}`}">${img ? `<img src="${esc(img)}" alt=""${e.imgFallback && e.img ? ` data-fb="${esc(e.imgFallback)}"` : ''}>` : ''}<i></i>${st ? esc(st[0]) : e ? 'Open' : esc(id)}</span>`;
}
function inline(s) {
  return s
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>')
    .replace(REF, refMark);
}
export function md(text) {
  const lines = esc(text).split('\n');
  let out = '', list = null, code = false;
  const close = () => { if (list) { out += `</${list}>`; list = null; } };
  for (const l of lines) {
    if (/^```/.test(l)) { close(); out += code ? '</pre>' : '<pre>'; code = !code; continue; }
    if (code) { out += `${l}\n`; continue; }
    let m;
    if ((m = l.match(/^\s*[-*•]\s+(.*)/))) { if (list !== 'ul') { close(); out += '<ul>'; list = 'ul'; } out += `<li>${inline(m[1])}</li>`; continue; }
    if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { close(); out += '<ol>'; list = 'ol'; } out += `<li>${inline(m[1])}</li>`; continue; }
    close();
    if ((m = l.match(/^#{1,4}\s+(.*)/))) out += `<h4>${inline(m[1])}</h4>`;
    else if (l.trim()) out += `<p>${inline(l)}</p>`;
  }
  close();
  if (code) out += '</pre>';
  return out;
}

const spark = () => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', 'cl-spark');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = '<g stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 3v18"/><path d="M3 12h18"/><path d="m5.6 5.6 12.8 12.8"/><path d="M18.4 5.6 5.6 18.4"/></g>';
  return s;
};
function scrollDown() {
  const m = host().querySelector('.cl-msgs');
  if (m) m.scrollTop = m.scrollHeight;
}

// ---- the thread ---------------------------------------------------------------------------------------------------------------
// every email an answer touched (the tools it used on it, then the ones it named), each once
function refsFor(tools, text) {
  const seen = new Set(), out = [];
  for (const r of [...(tools || []).map((t) => t.ref).filter((r) => r?.kind === 'email'), ...refsOf(text)]) {
    const k = `${r.brand}/${r.id}`;
    if (C.missing.has(k)) continue; // looked up again and not in the studio any more (moved, merged or removed): no empty card
    if (seen.has(k)) { if (r.job) out.find((x) => `${x.brand}/${x.id}` === k).job = r.job; continue; }
    seen.add(k);
    out.push({ ...r });
  }
  return out.slice(0, 6);
}
// the design itself, in the conversation: picture, where it stands, what the studio is doing to it now, its one action
function designCard(r, i) {
  const h = X.h;
  const key = `${r.brand}/${r.id}`;
  // moved to another brand since the answer was written: the same id, found under its new brand
  const e = emailOf(r.brand, r.id) || C.index?.emails.find((x) => x.id === r.id) || null;
  if (!e && !C.checked.has(key)) {
    C.checked.add(key);
    loadIndex(true).then(() => { if (!emailOf(r.brand, r.id) && !C.index?.emails.some((x) => x.id === r.id)) C.missing.add(key); render(); });
  }
  if (!e) return h('div', { class: 'cx-card ghost', 'data-ref': key, style: { '--i': i } }, h('span', { class: 'cx-pic none' }, glyph('email')), h('div', { class: 'cx-card-b' }, h('b', {}, r.id), h('span', { class: 'cx-card-m' }, r.brand)));
  const st = STAGE[e.stage] || ['', ''];
  const act = e.stage === 'review' ? ['review', 'Review'] : e.stage === 'ready' ? ['build', 'Build'] : ['open', 'Open'];
  return h('div', { class: 'cx-card', 'data-ref': key, 'data-cx': 'open', 'data-brand': e.brand, 'data-id': e.id, role: 'button', tabindex: 0, style: { '--i': i }, title: e.name },
    pic(e),
    h('div', { class: 'cx-card-b' },
      h('b', {}, short(e.name, e.brandName)),
      h('span', { class: 'cx-card-m' }, [e.brandName, e.version ? `v${e.version}` : null, sendText(e.inDays)].filter(Boolean).join(' · ')),
      h('span', { class: 'cx-card-s' }, h('span', { class: `tag ${st[1]}` }, st[0]), h('span', { class: 'cx-now', 'data-ref-now': key })),
      progEl(key)),
    h('div', { class: 'cx-card-a' },
      h('button', { type: 'button', class: `small${act[0] !== 'open' ? ' ink' : ''}`, 'data-cx': act[0], 'data-brand': e.brand, 'data-id': e.id }, act[1])));
}
// ---- the deck: the designs of an answer, one at a time, each a quick question --------------------------------------------------
// An answer that names designs asks about them the way a quick question is asked: one card up, who made it (a person or
// Claude) and where it stands, and two or three numbered answers. Answer and the next card comes up. "See all" lays
// them out as a grid again.
const DK = new Map(); // per answer: the card that is up, what was done with each, grid or deck
const deckOf = (did) => { if (!DK.has(did)) DK.set(did, { i: 0, done: {}, all: false, refs: [] }); return DK.get(did); };
const rk = (r) => `${r.brand}/${r.id}`;
function dkQuestion(e) {
  const m = e.maker, v = `v${e.version}`;
  if (e.stage === 'review') {
    const copy = m?.copy === 'BOUNCE' ? 'The copy check bounced it.' : m?.copy === 'ADMIT' ? 'The copy is on brief.' : m?.copy ? 'The copy is on brief, with patches.' : '';
    if (m?.by === 'designer') return `${m.name ? String(m.name).split(/\s+/)[0] : 'A designer'} handed in ${v}${m.round > 1 ? ` (round ${m.round})` : ''}. ${copy} Your verdict?`;
    if (m?.by === 'figma') return `${v} was designed by hand in Figma and adopted. ${copy} Review it?`;
    return `Claude built ${v}. ${copy} Review it now?`;
  }
  if (e.stage === 'ready') return `The brief reads clean${e.start ? ` and it starts from “${short(e.start)}”` : ''}. Build it now?`;
  if (e.stage === 'brief') return `${e.next || 'The brief is missing something'}. Ask the client for it?`;
  if (e.stage === 'working') return e.next || 'It is being designed.';
  if (e.stage === 'approved') return `${v} is approved. Hand it off?`;
  return e.next || '';
}
function dkOptions(e, many) {
  const T = C.index?.turn || {}, o = [];
  if (e.stage === 'review') { o.push({ cx: 'dk-review', label: `Review ${e.version ? `v${e.version}` : 'it'}`, sub: 'on the design' }); o.push({ cx: 'dk-ask', k: 'calls', label: 'Talk it through', claude: true }); }
  else if (e.stage === 'ready') { o.push({ cx: 'dk-build', label: 'Build it', sub: eta(T.build) }); o.push({ cx: 'dk-ask', k: 'layout', label: 'Other layouts', claude: true }); o.push({ cx: 'dk-ask', k: 'copy', label: 'Check the copy', claude: true }); }
  else if (e.stage === 'brief') { o.push({ cx: 'dk-ask', k: 'question', label: 'Draft the question', claude: true }); if (e.url) o.push({ cx: 'dk-brief', label: 'Open the brief ↗' }); }
  else if (e.stage === 'approved') { o.push({ cx: 'dk-ask', k: 'handoff', label: 'Draft the hand-off note', claude: true }); if (e.figmaUrl) o.push({ cx: 'dk-figma', label: 'Open in Figma ↗' }); }
  else o.push({ cx: e.version ? 'dk-review' : 'dk-open', label: e.version ? 'Look at it' : 'Open the card' });
  if (many) o.push({ cx: 'dk-skip', label: 'Skip', quiet: true });
  return o;
}
function deckEl(list, did, dk) {
  const h = X.h, n = list.length;
  if (n > 1 && list.every((r) => dk.done[rk(r)])) return h('div', { class: 'dk done', 'data-dk': did },
    h('div', { class: 'dk-sum' }, h('b', {}, `All ${n} handled`), h('button', { type: 'button', class: 'linkish', 'data-cx': 'dk-again', 'data-did': did }, 'Go through them again')),
    h('ul', { class: 'dk-sum-l' }, list.map((r) => { const e = emailOf(r.brand, r.id); return h('li', { 'data-ref': rk(r), 'data-cx': 'open', 'data-brand': r.brand, 'data-id': r.id, role: 'button', tabindex: 0 }, pic(e, 'cx-chip-pic'), h('span', {}, short(e.name, e.brandName)), h('em', {}, dk.done[rk(r)])); })));
  let i = Math.min(dk.i, n - 1);
  if (dk.done[rk(list[i])]) { const j = list.findIndex((r, x) => x > i && !dk.done[rk(r)]); i = j >= 0 ? j : Math.max(0, list.findIndex((r) => !dk.done[rk(r)])); }
  dk.i = i;
  const r = list[i], e = emailOf(r.brand, r.id), key = rk(r), st = STAGE[e.stage] || ['', 'plain'];
  const d = { 'data-brand': e.brand, 'data-id': e.id, 'data-did': did };
  return h('div', { class: `dk${n === 1 ? ' one' : ''}`, 'data-dk': did },
    n > 1 ? h('div', { class: 'dk-h' },
      h('span', { class: 'dk-n' }, `${i + 1} of ${n}`),
      h('span', { class: 'dk-dots' }, list.map((x, j) => h('button', { type: 'button', class: `${j === i ? 'on' : ''}${dk.done[rk(x)] ? ' done' : ''}`, 'data-cx': 'dk-go', 'data-i': j, 'data-did': did, 'aria-label': `Design ${j + 1}`, title: `${short(emailOf(x.brand, x.id)?.name || x.id)}${dk.done[rk(x)] ? ` · ${dk.done[rk(x)]}` : ''}` }))),
      h('button', { type: 'button', class: 'linkish dk-all', 'data-cx': 'dk-all', 'data-did': did }, 'See all')) : null,
    h('div', { class: 'dk-card', 'data-ref': key, key },
      h('button', { type: 'button', class: 'dk-pic', 'data-cx': e.version ? 'dk-review' : 'open', ...d, title: e.version ? 'Look at the design' : 'Open the card' }, pic(e, 'cx-pic dk-img')),
      h('div', { class: 'dk-b' },
        h('div', { class: 'dk-tags' }, makerBadge(h, e.maker, { small: true }), h('span', { class: `tag ${st[1]}` }, st[0]), copyTag(h, e.maker?.copy)),
        h('b', { class: 'dk-t' }, short(e.name, e.brandName)),
        h('span', { class: 'cx-card-m' }, [e.brandName, e.version ? `v${e.version}` : null, sendText(e.inDays)].filter(Boolean).join(' · ')),
        h('p', { class: 'dk-q' }, dkQuestion(e), h('span', { class: 'cx-now', 'data-ref-now': key })),
        progEl(key))),
    h('div', { class: 'dk-opts', role: 'group', 'aria-label': 'What to do with it' }, dkOptions(e, n > 1).map((o, j) => h('button', { type: 'button', class: `dk-opt${j === 0 ? ' main' : ''}${o.claude ? ' claude' : ''}${o.quiet ? ' quiet' : ''}`, 'data-cx': o.cx, 'data-k': o.k || null, ...d },
      h('kbd', { class: 'k' }, String(j + 1)), h('span', {}, o.label), o.sub ? h('em', {}, o.sub) : null))));
}
function cardsEl(refs, did = 'x') {
  const h = X.h, dk = deckOf(did);
  dk.refs = refs;
  const known = refs.filter((r) => emailOf(r.brand, r.id));
  const el = !known.length || dk.all
    ? h('div', { class: 'dk-grid' }, h('div', { class: `cx-cards${refs.length === 1 ? ' one' : ''}` }, refs.map(designCard)), known.length ? h('button', { type: 'button', class: 'linkish dk-all', 'data-cx': 'dk-all', 'data-did': did }, 'One at a time') : null)
    : deckEl(known, did, dk);
  mark(el);
  return el;
}
function deckPaint(did) {
  const el = host()?.querySelector?.(`[data-dk="${CSS.escape(did)}"]`) || [...(host()?.querySelectorAll?.('.dk-grid') || [])].find((g) => g.querySelector(`[data-did="${CSS.escape(did)}"]`));
  if (el) el.replaceWith(cardsEl(deckOf(did).refs, did));
}
async function deckClick(cx, t) {
  const { brand, id, did } = t.dataset, dk = deckOf(did), key = `${brand}/${id}`;
  const e = brand ? emailOf(brand, id) : null;
  const settle = (label) => { dk.done[key] = label; dk.i += 1; deckPaint(did); };
  if (cx === 'dk-all') { dk.all = !dk.all; return deckPaint(did); }
  if (cx === 'dk-again') { dk.done = {}; dk.i = 0; return deckPaint(did); }
  if (cx === 'dk-go') { dk.i = Number(t.dataset.i); delete dk.done[rk(dk.refs.filter((r) => emailOf(r.brand, r.id))[dk.i] || {})]; return deckPaint(did); }
  if (!e) return;
  if (cx === 'dk-skip') return settle('Skipped');
  if (cx === 'dk-open') { settle('Opened'); return openCard(brand, id); }
  if (cx === 'dk-brief') { if (e.url) window.open(e.url, '_blank', 'noopener'); return settle('Brief opened'); }
  if (cx === 'dk-figma') { if (e.figmaUrl) window.open(e.figmaUrl, '_blank', 'noopener'); return settle('Opened in Figma'); }
  if (cx === 'dk-build') { t.disabled = true; await build(brand, id); return settle('Queued'); }
  if (cx === 'dk-review') {
    const queue = dk.refs.map((r) => emailOf(r.brand, r.id)).filter((x) => x && x.stage === 'review' && x.version > 0).map((x) => ({ brand: x.brand, id: x.id }));
    settle('Reviewed');
    if (chatActions.review) return chatActions.review(brand, id);
    return e.version ? openReviewer(X, { brand, id, queue }) : reviewHooks.full?.(brand, id);
  }
  if (cx === 'dk-ask') {
    if (C.running) return X.toast('Claude is still answering. Ask again in a moment.');
    dk.done[key] = 'Asked Claude'; dk.i += 1;
    return chatSay(ASK[t.dataset.k](`“${short(e.name, e.brandName)}”`, e), { item: e });
  }
}
// the live bar under a design while the studio works on it (pulse.js fills it: % done and the time left)
const progEl = (key) => X.h('div', { class: 'cx-prog', 'data-ref-prog': key, 'aria-live': 'polite' }, X.h('span', { class: 'cx-prog-bar' }, X.h('i')), X.h('span', { class: 'cx-prog-t' }));
// redraw only the cards of the answer being written (the sentence keeps streaming beside them)
function paintCards() {
  const el = host()?.querySelector?.('[data-cards-live]');
  if (!el) { if (!C.running && C.chat) render(); return; }
  const refs = refsFor(C.tools, C.live);
  el.replaceChildren(...(refs.length ? [cardsEl(refs, `${C.chat?.id || 'new'}:${(C.chat?.messages?.length || 1) - 1}`)] : []));
}
function work(tools, live) {
  const h = X.h;
  if (!tools.length) return live ? h('div', { class: 'cl-work live' }, h('span', { class: 'cl-work-now' }, h('i', { class: 'cl-ring' }), h('span', { class: 'cl-shine' }, 'Thinking'))) : null;
  const steps = h('ol', { class: 'cl-steps' }, tools.map((t, i) => h('li', { class: live && i === tools.length - 1 ? 'now' : 'done', 'data-ref': t.ref?.kind === 'email' ? `${t.ref.brand}/${t.ref.id}` : null }, h('i', { 'aria-hidden': 'true' }), h('span', {}, t.label), t.ref?.kind === 'email' ? h('span', { class: 'cl-step-ref' }, short(emailOf(t.ref.brand, t.ref.id)?.name || t.ref.id).slice(0, 40)) : null)));
  if (live) return h('div', { class: 'cl-work live' }, h('span', { class: 'cl-work-now' }, h('i', { class: 'cl-ring' }), h('span', { class: 'cl-shine', key: tools.length }, tools[tools.length - 1].label), tools.length > 1 ? h('span', { class: 'cl-work-n' }, `step ${tools.length}`) : null), steps);
  return h('details', { class: 'cl-work' }, h('summary', {}, h('span', { class: 'cl-work-ok', 'aria-hidden': 'true' }, '✓'), `Worked through ${tools.length} step${tools.length === 1 ? '' : 's'}`), steps);
}
function ctxRow(ctx) {
  const h = X.h;
  return h('div', { class: 'cl-user-ctx' }, ctx.map((it) => h('span', { class: `cx-chip sent k-${it.kind}`, 'data-ref': it.kind === 'email' ? `${it.brand}/${it.id}` : null, 'data-cx': it.kind === 'email' ? 'open' : null, 'data-brand': it.brand, 'data-id': it.id, role: it.kind === 'email' ? 'button' : null, tabindex: it.kind === 'email' ? 0 : null, title: `${KIND[it.kind]}: ${it.name}` },
    pic(it, 'cx-chip-pic'), h('span', { class: 'cx-chip-t' }, short(it.name, it.brandName)))));
}
// the setup card of a brand the studio doesn't know yet: what was read from its site, and the choices
function leadMessage(m, i) {
  const h = X.h, id = C.chat?.id;
  const on = {
    start: async (settings) => { await X.api(`/api/lead/${id}/start`, { method: 'POST', body: { settings } }); await openChat(id, { keep: true }); },
    skip: async () => { C.skipLead.add(m.lead.host); await X.api(`/api/lead/${id}/skip`, { method: 'POST', body: {} }); await openChat(id, { keep: true }); },
  };
  return h('div', { class: 'cl-claude cl-lead' }, h('div', { class: 'cl-avatar' }, spark()), h('div', { class: 'cl-body' }, leadCard(X, `${id}:${i}`, m.lead, on)));
}
function message(m, i, arr) {
  const h = X.h;
  if (m.lead) return leadMessage(m, i);
  if (m.workflow) return workflowMessage(m);
  if (m.role === 'user') return h('div', { class: 'cl-user-w' }, m.files?.length ? h('div', { class: 'cl-user-ctx cl-user-files' }, m.files.map((f, j) => fileChip(f, j, true))) : null, m.ctx?.length ? ctxRow(m.ctx) : null, h('div', { class: 'cl-user' }, m.text));
  const last = i === arr.length - 1;
  const live = last && C.running;
  const tools = live ? C.tools : m.tools || [];
  const text = live ? C.live : m.text || '';
  const body = h('div', { class: 'cl-text', 'data-live': live ? '' : null });
  body.innerHTML = md(live ? liveText(text) : text);
  const refs = refsFor(tools, text);
  const mirror = m.by === 'claude-code';
  return h('div', { class: `cl-claude${live ? ' live' : ''}${mirror ? ' mirror' : ''}` },
    h('div', { class: 'cl-avatar' }, spark()),
    h('div', { class: 'cl-body' },
      mirror ? h('div', { class: 'cl-mirror-h' }, h('b', {}, 'Claude Code'), h('span', {}, `on your desktop · ${X.ago(m.at)}`)) : null,
      work(tools, live),
      body,
      h('div', { class: 'cx-cards-w', 'data-cards-live': live ? '' : null }, refs.length ? cardsEl(refs, `${C.chat?.id || 'new'}:${i}`) : null),
      mirror && m.refs?.length ? h('div', { class: 'cl-refs-inline' }, (C.chat?.refs || []).filter((r) => m.refs.includes(r.id)).map((r, j) => refThumb(r, j))) : null,
      m.error ? h('p', { class: 'cl-error' }, m.error) : null));
}

// ---- references: the files this chat works from (another brand's Figma emails, screenshots), pinned under the title ----
function refThumb(r, i) {
  const h = X.h;
  return h('button', { type: 'button', class: 'cl-ref', title: `${r.label}${r.group ? ` · ${r.group}` : ''}`, onclick: () => viewRef(r.id) },
    h('span', { class: 'cl-ref-pic' }, r.kind === 'image' ? h('img', { src: r.url, alt: '', loading: 'lazy' }) : h('span', { class: 'cx-glyph', html: FILE_GLYPH })),
    h('span', { class: 'cl-ref-t' }, r.label));
}
function refsStrip() {
  const refs = C.chat?.refs || [];
  if (!refs.length) return null;
  const h = X.h;
  const groups = [...new Set(refs.map((r) => r.group).filter(Boolean))];
  return h('details', { class: 'cl-refs', open: C.refsOpen !== false, ontoggle: (e) => { C.refsOpen = e.target.open; } },
    h('summary', {}, h('span', { class: 'cl-refs-k' }, 'Referencing'), h('b', {}, groups.join(' · ') || `${refs.length} file${refs.length === 1 ? '' : 's'}`), h('span', { class: 'cl-refs-n' }, `${refs.length}`)),
    h('div', { class: 'cl-refs-row' }, refs.map(refThumb)));
}
// one reference, full length (emails are tall): arrows move through them, Esc closes
function viewRef(id) {
  const refs = C.chat?.refs || [];
  let i = Math.max(0, refs.findIndex((r) => r.id === id));
  const h = X.h;
  const box = h('div', { class: 'cl-lb', role: 'dialog', 'aria-label': 'Reference' });
  const draw = () => {
    const r = refs[i];
    X.put(box, h('div', { class: 'cl-lb-bar' },
      h('span', { class: 'cl-lb-t' }, h('b', {}, r.label), r.group ? h('span', {}, r.group) : null),
      h('span', { class: 'cl-lb-n' }, `${i + 1} of ${refs.length}`),
      refs.length > 1 ? h('button', { type: 'button', onclick: () => { i = (i - 1 + refs.length) % refs.length; draw(); }, 'aria-label': 'Previous' }, '‹') : null,
      refs.length > 1 ? h('button', { type: 'button', onclick: () => { i = (i + 1) % refs.length; draw(); }, 'aria-label': 'Next' }, '›') : null,
      r.source ? h('a', { href: r.source, target: '_blank', rel: 'noopener' }, 'Open in Figma ↗') : null,
      h('button', { type: 'button', onclick: close, 'aria-label': 'Close' }, '×')),
    h('div', { class: 'cl-lb-scroll' }, r.kind === 'image' ? h('img', { src: r.url, alt: r.label }) : h('a', { href: r.url, target: '_blank' }, r.name)));
    box.querySelector('.cl-lb-scroll').scrollTop = 0;
  };
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } if (e.key === 'ArrowRight') { i = (i + 1) % refs.length; draw(); } if (e.key === 'ArrowLeft') { i = (i - 1 + refs.length) % refs.length; draw(); } };
  function close() { box.remove(); document.removeEventListener('keydown', key, true); }
  box.addEventListener('mousedown', (e) => { if (e.target === box) close(); });
  document.addEventListener('keydown', key, true);
  document.body.append(box);
  draw();
}

function render() {
  if (!root || !X) return;
  const h = X.h;
  const dock = docked();
  if (C.dockHost && !dock && !covered()) X.put(C.dockHost);
  root.className = `${C.open && !dock ? 'open' : ''}${C.wide ? ' wide' : ''}`;
  if (dock) document.body.classList.remove('with-claude');
  C.dockOpts?.onState?.({ active: !!C.chat?.messages?.length, docked: dock });
  if (!C.open || dock) {
    if (dock) {
      // keep the cursor where it was: a live answer redraws the panel while you may be typing the next message
      const typing = document.activeElement?.closest?.('.cl-panel.docked textarea');
      const at = typing ? [typing.selectionStart, typing.selectionEnd] : null;
      X.put(root); X.put(C.dockHost, panel(true)); scrollDown();
      if (at) { const t = C.dockHost.querySelector('textarea'); t?.focus(); t?.setSelectionRange(...at); }
      return;
    }
    X.put(root, h('button', { class: 'cl-fab', onclick: () => toggle(true), 'aria-label': 'Ask Claude (⌘K)' }, spark(), h('span', {}, 'Ask Claude'), h('kbd', {}, navigator.platform.includes('Mac') ? '⌘K' : 'Ctrl K')));
    return;
  }
  X.put(root, panel(false));
  scrollDown();
}
// the chat itself; docked on the page it has no close button (it's part of the page), only the full window
function panel(dockMode) {
  const h = X.h;
  const stage = dockMode && !!C.dockOpts?.stage;
  const msgs = C.chat?.messages || [];
  const area = h('textarea', { rows: 1, placeholder: C.chat ? 'Reply to Claude…  @ to attach a design' : stage ? 'Ask Claude, or name a design, a brand or a layout…  @ attaches' : 'How can I help with the studio?', 'aria-label': 'Message Claude' });
  area.value = C.draft;
  V.area = area;
  V.tray = h('div', { class: 'cl-tray' });
  V.chips = h('div', { class: 'cl-chips' });
  V.acts = h('div', { class: 'cl-acts' });
  const hint = h('div', { class: 'cl-slash' });
  const grow = () => { area.style.height = 'auto'; area.style.height = `${Math.min(area.scrollHeight, 220)}px`; };
  const showSlash = () => {
    const v = area.value;
    const opts = v.startsWith('/') && !v.includes(' ') ? QUICK.filter((q) => q.slash.startsWith(v)) : [];
    const wfs = v.startsWith('/') && !v.includes(' ') ? WF.cmds.filter((w) => w.command.startsWith(v)) : [];
    X.put(hint, wfs.map((w) => h('button', { class: 'cl-slash-wf', onclick: () => { area.value = `${w.command} `; C.draft = area.value; X.put(hint); area.focus(); } }, h('b', {}, w.command), ` ${w.name}`, h('span', { class: 'meta' }, w.inputs.some((i) => i.key === 'url') ? ' · then the website and an idea' : ' · workflow'))), opts.map((q) => h('button', { onclick: () => { area.value = `${q.slash} `; X.put(hint); area.focus(); } }, h('b', {}, q.slash), ` ${q.label}`)));
  };
  let timer = null;
  const think = () => { clearTimeout(timer); timer = setTimeout(() => { if (C.index) computeTray(); else loadIndex().then(computeTray); }, 70); };
  area.addEventListener('input', () => { C.draft = area.value; grow(); showSlash(); think(); });
  area.addEventListener('focus', () => { loadIndex().then(() => { if (area.value || C.ctx.length) computeTray(); }); });
  area.addEventListener('click', think);
  // ⌘V a screenshot: it becomes an attachment, not text
  area.addEventListener('paste', (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); addFiles(fs); } });
  area.addEventListener('keydown', (e) => {
    const t = C.tray;
    if (t.items.length && !e.isComposing) {
      const move = (d) => { e.preventDefault(); t.sel = (t.sel + d + t.items.length) % t.items.length; drawTray(); V.tray.querySelector('.sel')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
      if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); return attach(t.items[t.sel]); }
      if (t.mode === 'pick') {
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') return move(1);
        if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') return move(-1);
        if (e.key === 'Enter') { e.preventDefault(); return attach(t.items[t.sel]); }
      }
      if (e.key === 'Escape') { e.stopPropagation(); C.tray = { mode: '', items: [], sel: 0, label: '' }; return drawTray(); }
    }
    // an empty line and Backspace: take the last chip off
    if (e.key === 'Backspace' && !area.value && C.ctx.length) { e.preventDefault(); return detach(C.ctx.length - 1); }
    if (e.key === 'Backspace' && !area.value && C.files.length) { e.preventDefault(); return unfile(C.files.length - 1); }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      post(area.value);
    }
  });
  setTimeout(() => { grow(); drawChips(); if (C.index && (area.value || C.ctx.length)) computeTray(); }, 0);
  const pastBtn = h('button', { class: 'cl-icon', 'data-hist': 'head', onclick: (e) => toggleHistory(e.currentTarget), 'aria-label': 'Past chats', 'aria-haspopup': 'dialog', title: 'Past chats' }, '☰');
  const head = h('header', { class: 'cl-head' },
    pastBtn,
    h('span', { class: 'cl-title' }, C.chat?.title || 'Claude'),
    h('button', { class: 'cl-icon', onclick: newChat, 'aria-label': 'New chat', title: 'New chat' }, '＋'),
    h('button', { class: 'cl-icon', onclick: () => { C.wide = !C.wide; if (dockMode) { C.open = true; document.body.classList.remove('with-claude'); render(); } else toggle(true); }, 'aria-label': C.wide ? 'Side panel' : 'Full window', title: C.wide ? 'Side panel' : 'Full window' }, C.wide ? '⇥' : '⤢'),
    dockMode ? null : h('button', { class: 'cl-icon', onclick: () => { C.wide = false; toggle(false); }, 'aria-label': 'Close', title: 'Close (Esc)' }, '×'));
  const empty = stage ? null : h('div', { class: 'cl-empty' },
    h('div', { class: 'cl-hello' }, spark(), h('h2', {}, dockMode ? 'Ask Claude' : `${greeting()}${X.name?.() ? `, ${X.name()}` : ''}`)),
    h('p', {}, 'I can see your studio, your boards and the Slack channels it watches, and press any button the app has. Name a design or type @ to attach it; ask in your own words, or start with one of these.'),
    h('div', { class: 'cl-quick' }, QUICK.map((q) => h('button', { onclick: () => post(q.slash) }, h('span', {}, q.label), h('kbd', {}, q.slash)))));
  const el = h('aside', { class: `cl-panel${dockMode ? ' docked' : ''}${stage ? ' stage' : ''}${msgs.length ? ' talking' : ' fresh'}`, 'aria-label': 'Claude' },
      head,
      refsStrip(),
      h('div', { class: 'cl-msgs' }, msgs.length ? h('div', { class: 'cl-thread' }, msgs.map(message)) : stage ? h('div', { class: 'cl-first' }, C.dockOpts?.empty?.() || null, h('div', { class: 'cl-try' }, QUICK.slice(0, 4).map((q) => h('button', { type: 'button', onclick: () => post(q.slash), title: q.slash }, q.label)))) : empty),
      h('div', { class: 'cl-compose' },
        V.tray,
        hint,
        h('div', { class: 'cl-box' },
          V.chips,
          area,
          h('div', { class: 'cl-row' },
            h('span', { class: 'cl-tools-l' },
              h('button', { type: 'button', class: 'cl-plus', 'data-cx': 'pick', 'aria-label': 'Attach a design, a layout or a brand', title: 'Attach a design, a layout or a brand (@)' }, '+'),
              h('button', { type: 'button', class: 'cl-plus cl-clip', 'data-cx': 'files', 'aria-label': 'Attach files or screenshots', title: 'Attach files or screenshots (or paste / drop them)', html: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 11.5 12.3 19.7a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8"/></svg>' }),
              stage ? h('button', { type: 'button', class: 'cl-pill', 'data-hist': 'pill', 'aria-haspopup': 'dialog', onclick: (e) => toggleHistory(e.currentTarget), title: 'Past chats' }, 'Past chats') : null,
              stage && msgs.length ? h('button', { type: 'button', class: 'cl-pill', onclick: newChat, title: 'Start a new chat' }, 'New chat') : null,
              stage ? null : h('span', { class: 'cl-note' }, 'Claude on your plan · @ attaches · paste or drop files · / for shortcuts')),
            C.running
              ? h('button', { class: 'cl-send stop', 'aria-label': 'Stop', onclick: () => X.api(`/api/chats/${C.chat.id}/stop`, { method: 'POST' }).catch(() => {}) }, '■')
              : h('button', { class: 'cl-send', 'aria-label': 'Send', onclick: () => post(area.value) }, '↑'))),
        V.acts));
  el.addEventListener('click', onClick);
  // drop files anywhere on the chat
  let drag = 0;
  el.addEventListener('dragenter', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { drag++; el.classList.add('dropping'); } });
  el.addEventListener('dragleave', () => { if (--drag <= 0) { drag = 0; el.classList.remove('dropping'); } });
  el.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
  el.addEventListener('drop', (e) => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); drag = 0; el.classList.remove('dropping'); addFiles(e.dataTransfer.files); });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-cx][tabindex]')) onClick(e); });
  el.addEventListener('error', imgError, true);
  mark(el);
  return el;
}
function greeting() {
  const hr = new Date().getHours();
  return hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
}
