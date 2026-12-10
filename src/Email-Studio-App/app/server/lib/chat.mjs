// The Claude chat inside the app: a real, multi-turn Claude Code session (claude -p --resume), streamed live to the
// page. It runs beside the job queue (it answers while a build runs), on the owner's own Claude plan, and it drives the
// studio through the same connector any Claude chat uses (app/server/mcp.mjs → this server's local API).
// It can read the studio (never secrets/), look at Figma, and press the app's buttons; it can't edit files or run shell.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { platform } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, STUDIO_DIR, VERSION } from './paths.mjs';
import { readJson, writeJson } from './store.mjs';
import { findClaude } from './claude.mjs';
import { cleanContext, contextLines } from './context.mjs';
import { leadLines } from './lead.mjs';

const IS_WIN = platform() === 'win32';
const CHATS = join(DATA_DIR, 'chats');
// files the person drops, pastes or picks in the chat (screenshots, PDFs, docs): saved here, read by Claude with Read
export const UPLOADS = join(DATA_DIR, 'uploads');
const UP_ID = /^[a-z0-9]{6,24}$/;
const UP_NAME = /^[\w.\- ()]{1,100}$/;
const fileKind = (n) => (/\.(png|jpe?g|gif|webp)$/i.test(n) ? 'image' : /\.pdf$/i.test(n) ? 'pdf' : 'file');
const MCP_SERVER = join(dirname(fileURLToPath(import.meta.url)), '..', 'mcp.mjs');
let PORT = 0;
let bus = null;
const running = new Map(); // chat id → child process

export function initChat({ port, events }) {
  PORT = port;
  bus = events;
}

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const now = () => new Date().toISOString();
const file = (id) => join(CHATS, `${id}.json`);
const safeId = (id) => /^[a-z0-9]{4,24}$/.test(String(id || ''));
const emit = (data) => bus?.emit('chat', data);

export function listChats() {
  if (!existsSync(CHATS)) return [];
  return readdirSync(CHATS)
    .filter((f) => f.endsWith('.json'))
    .map((f) => readJson(join(CHATS, f), null))
    .filter(Boolean)
    .map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt, turns: c.messages.filter((m) => m.role === 'user').length, running: running.has(c.id) }))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}
export function getChat(id) {
  if (!safeId(id)) throw new Error('No such chat.');
  const c = readJson(file(id), null);
  if (!c) throw new Error('No such chat.');
  // an answer that was being written when the app stopped (an update, a restart, the computer going to sleep): it will
  // never finish, so say so instead of leaving an empty answer on screen
  const last = c.messages[c.messages.length - 1];
  if (last?.pending && !last.lead && !running.has(id)) {
    delete last.pending;
    if (!last.text) last.error = 'The app was restarted while Claude was answering, so this answer was lost. Send it again.';
    writeJson(file(id), c);
  }
  return { ...c, running: running.has(id) };
}
export function deleteChat(id) {
  if (!safeId(id)) throw new Error('No such chat.');
  stopChat(id);
  const c = readJson(file(id), null);
  for (const m of c?.messages || []) for (const f of m.files || []) if (UP_ID.test(f.id)) rmSync(join(UPLOADS, f.id), { recursive: true, force: true });
  for (const r of c?.refs || []) if (UP_ID.test(r.id)) rmSync(join(UPLOADS, r.id), { recursive: true, force: true });
  rmSync(file(id), { force: true });
  return { ok: true };
}

// one file from the composer (base64): kept until its chat is deleted
const MAX_UPLOAD = 20 * 1024 * 1024;
export function saveUpload({ name, data }) {
  const buf = Buffer.from(String(data || '').replace(/^data:[^,]*,/, ''), 'base64');
  if (!buf.length) throw new Error('That file is empty.');
  if (buf.length > MAX_UPLOAD) throw new Error('That file is over 20 MB.');
  let safe = String(name || 'file').normalize('NFKD').replace(/[^\w.\- ()]+/g, '_').replace(/^[.\s]+/, '').slice(-90) || 'file';
  if (!/\.[a-z0-9]{1,6}$/i.test(safe)) safe += '.bin';
  const id = uid();
  mkdirSync(join(UPLOADS, id), { recursive: true });
  writeFileSync(join(UPLOADS, id, safe), buf);
  return { id, name: safe, kind: fileKind(safe), bytes: buf.length, url: `/uploads/${id}/${encodeURIComponent(safe)}` };
}
// the files a message names, checked against what is on disk (never a path from the page)
function cleanFiles(list) {
  return (Array.isArray(list) ? list : []).slice(0, 10).map((f) => {
    if (!UP_ID.test(String(f?.id)) || !UP_NAME.test(String(f?.name)) || String(f.name).startsWith('.')) return null;
    const p = join(UPLOADS, f.id, f.name);
    if (!existsSync(p)) return null;
    return { id: f.id, name: f.name, kind: fileKind(f.name), bytes: statSync(p).size, url: `/uploads/${f.id}/${encodeURIComponent(f.name)}`, path: p };
  }).filter(Boolean);
}
function fileLines(files) {
  if (!files.length) return '';
  return `\n\nFiles the person attached to this message (open every one with the Read tool before you answer; screenshots and PDFs are read as pictures, so describe and use what you see in them):\n${files.map((f) => `- ${f.name} (${f.kind}): ${f.path}`).join('\n')}`;
}
// The mirror: what happens outside this chat (Claude Code on the owner's desktop, building or researching for this
// conversation) is posted here first, as a message from "Claude Code", so the app shows every step as it happens.
// Its files become the chat's references (the strip under the title), and the next answer in the app is told about it.
export function mirrorChat({ id, title, text, refs }) {
  const body = String(text || '').trim();
  if (!body) throw new Error('Nothing to post.');
  mkdirSync(CHATS, { recursive: true });
  let chat = id && safeId(id) ? readJson(file(id), null) : null;
  if (id && !chat) throw new Error('No such chat.');
  if (!chat) chat = { id: uid(), title: String(title || body).replace(/\s+/g, ' ').slice(0, 60), createdAt: now(), sessionId: null, messages: [] };
  const add = cleanRefs(refs);
  chat.refs = [...(chat.refs || []).filter((r) => !add.some((a) => a.id === r.id)), ...add].slice(-24);
  chat.messages.push({ role: 'assistant', by: 'claude-code', text: body.slice(0, 20000), at: now(), ...(add.length ? { refs: add.map((r) => r.id) } : {}) });
  chat.notes = [...(chat.notes || []), body.slice(0, 2000)].slice(-10);
  chat.updatedAt = now();
  writeJson(file(chat.id), chat);
  emit({ id: chat.id, kind: 'mirror' });
  return { id: chat.id };
}
// A workflow's run card in a chat: the run started from here (or for here) shows its steps live where you talk, and its
// Claude steps answer in the same chat. The card is not sent to Claude.
export function cardChat({ id, title, workflow }) {
  if (!/^w[a-z0-9]+$/.test(String(workflow || ''))) throw new Error('Bad run.');
  mkdirSync(CHATS, { recursive: true });
  let chat = id && safeId(id) ? readJson(file(id), null) : null;
  if (id && !chat) throw new Error('No such chat.');
  if (chat && running.has(chat.id)) throw new Error('Claude is answering in that chat.');
  if (!chat) chat = { id: uid(), title: String(title || 'Workflow').replace(/\s+/g, ' ').slice(0, 60), createdAt: now(), sessionId: null, messages: [] };
  chat.messages.push({ role: 'assistant', text: '', workflow, at: now() });
  chat.updatedAt = now();
  writeJson(file(chat.id), chat);
  emit({ id: chat.id, kind: 'mirror' });
  return { id: chat.id };
}
function cleanRefs(list) {
  const files = cleanFiles(list);
  return files.map((f) => {
    const src = (Array.isArray(list) ? list : []).find((r) => r?.id === f.id) || {};
    const url = /^https?:\/\//.test(String(src.source || '')) ? String(src.source).slice(0, 400) : null;
    return { id: f.id, name: f.name, kind: f.kind, url: f.url, label: String(src.label || f.name).slice(0, 120), source: url, group: String(src.group || '').slice(0, 60) || null };
  });
}
function refLines(chat) {
  const refs = (chat.refs || []).map((r) => ({ ...r, path: join(UPLOADS, r.id, r.name) })).filter((r) => existsSync(r.path));
  const notes = chat.notes || [];
  let out = '';
  if (notes.length) out += `\n\nSince your last answer, Claude Code (the owner's desktop assistant, working on this same conversation) posted this in the chat:\n${notes.map((n) => `- ${n.replace(/\n+/g, ' ')}`).join('\n')}`;
  if (refs.length) out += `\n\nReference files pinned to this chat (open the ones that matter with Read before you design or judge anything):\n${refs.map((r) => `- ${r.label}${r.group ? ` [${r.group}]` : ''}${r.source ? ` (from ${r.source})` : ''}: ${r.path}`).join('\n')}`;
  return out;
}
export function uploadPath(id, name) {
  if (!UP_ID.test(id) || !UP_NAME.test(name) || name.startsWith('.')) return null;
  return join(UPLOADS, id, name);
}
export function stopChat(id) {
  const child = running.get(id);
  if (!child) return { ok: false };
  if (IS_WIN) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  else child.kill('SIGTERM');
  return { ok: true };
}

// What Claude is told about where it is. Short: the studio's CLAUDE.md is read from the folder it runs in.
const SYSTEM = (page) =>
  [
    'You are Claude, inside the Email Studio app (an email design studio that builds marketing emails in Figma from briefs on boards and in Slack).',
    'The person is the studio owner. Talk to them as Claude does in claude.ai: plain, warm, short. Answer in their language.',
    'You run the studio with the email-studio tools: studio_status first when you need the state, studio_activity for what happened, studio_emails / studio_email to look, studio_run / studio_send_changes / studio_batch / studio_sync to act, studio_slack for the requests caught in the client Slack channels, studio_organize to see what is where, make a brand or client workspace and move emails or prospects between them, studio_wait after starting a job you want to report on, studio_api for anything else in the app.',
    'Builds, new versions, copy checks, learning and planning use the person\'s Claude plan: before queuing more than one, say what you will queue and ask. Approve moves a design to the client-facing Approved section: only when they asked for it.',
    'You can read the studio folder (brands, rule books, briefs, emails) but never secrets/. You never post to boards, Slack or clients: draft the text and let the person send it.',
    'When you name an email, give its brand and title, and put its reference right after the title, once, as [[brand-slug/email-id]] (the ids your tools return): the app turns it into a live card with the design, so never describe what the card already shows. Use short lists for several items.',
    'The person can also attach their own files (screenshots, photos, PDFs, docs): they arrive as a "Files the person attached" list of paths. Read each one before answering, and treat what is in them (a chat screenshot, a request, a product) as the person\'s brief.',
    'The person can attach emails, layouts, brands and brief templates to a message: they arrive as an "Attached from the studio" list with the ids to use. To start an email from an attached layout, save it as the pick (studio_api POST /api/emails/<brand>/<id>/pick with { id, name, fileKey }) before you queue the build.',
    'A brand that is not in the studio (a lead, or a client never added) is never filed under the brand the person is looking at. When a message carries a "LEAD SETUP" block, the person already chose everything in the app\'s setup card: follow it exactly and do not ask about it again. When there is none and the app says a website is not in the studio, ask at most one short question (lead or new client, and what to make) before doing research, and do not spend many steps studying things the person did not ask for.',
    page ? `The person is looking at: ${page}. That is only where they are; it is not the brand a new website belongs to.` : '',
  ]
    .filter(Boolean)
    .join('\n');

function mcpConfig() {
  // the studio's own servers (Figma, same name + URL as the owner's user-level one so its sign-in is reused) + the studio connector
  const studio = readJson(join(STUDIO_DIR, 'mcp.json'), { mcpServers: {} }) || { mcpServers: {} };
  const cfg = {
    mcpServers: {
      ...(studio.mcpServers || {}),
      'email-studio': { type: 'stdio', command: process.execPath, args: [MCP_SERVER], env: { EMAIL_STUDIO_PORT: String(PORT), EMAIL_STUDIO_DIR: STUDIO_DIR } },
    },
  };
  const out = join(DATA_DIR, 'chat-mcp.json');
  writeJson(out, cfg);
  return out;
}

const TOOLS = ['Read', 'Glob', 'Grep', 'WebFetch', 'WebSearch', 'ListMcpResourcesTool', 'ReadMcpResourceTool'];
const ALLOWED = [...TOOLS, 'mcp__email-studio', 'mcp__figma'];
const DENIED = ['Read(./secrets/**)', 'Read(./.env)', 'Read(./**/.env)', 'Bash', 'Edit', 'Write', 'mcp__figma__use_figma'];

// plain words for what Claude is doing (shown as small chips under its answer)
const LABELS = {
  studio_status: 'Checked the studio', studio_activity: 'Read what happened', studio_wait: 'Waited for the job', studio_emails: 'Looked at the emails', studio_email: 'Opened the email',
  studio_brand: 'Read the brand rules', studio_run: 'Queued a job', studio_send_changes: 'Asked for changes', studio_request: 'Sent a request', studio_batch: 'Batches', studio_job: 'Changed a job',
  studio_sync: 'Synced the boards', studio_organize: 'Organized the studio', studio_slack: 'Read Slack', studio_api: 'Used the app', studio_start: 'Opened the app', Read: 'Read a file', Glob: 'Looked through files', Grep: 'Searched the files',
  WebFetch: 'Read a web page', WebSearch: 'Searched the web',
};
// what a step touched, so the page can show the design itself (and light it up wherever else it is on screen)
function toolRef(name, input = {}) {
  const k = String(name).replace(/^mcp__email-studio__/, '');
  const ok = (v) => (/^[A-Za-z0-9_.-]{1,80}$/.test(String(v || '')) ? String(v) : null);
  if (['studio_email', 'studio_send_changes'].includes(k) && ok(input.brand) && ok(input.id)) return { kind: 'email', brand: input.brand, id: input.id };
  if (k === 'studio_run' && ok(input.brand) && ok(input.target)) return { kind: 'email', brand: input.brand, id: input.target, job: ok(input.type) };
  if (k === 'studio_api') { const m = String(input.path || '').match(/^\/api\/emails\/([a-z0-9-]+)\/([A-Za-z0-9_.-]+)/); if (m) return { kind: 'email', brand: m[1], id: m[2] }; }
  if (['studio_brand', 'studio_sync', 'studio_emails'].includes(k) && ok(input.brand)) return { kind: 'brand', brand: input.brand };
  return null;
}
function toolLabel(name, input = {}) {
  const k = String(name).replace(/^mcp__email-studio__/, '').replace(/^mcp__figma__/, 'figma:');
  if (k === 'studio_run') return `Queued ${input.type || 'a job'}${input.target ? ` · ${input.target}` : ''}`;
  if (k.startsWith('figma:')) return 'Looked in Figma';
  return LABELS[k] || 'Worked';
}

// A message that is not sent to Claude yet: it names a brand the studio doesn't know, so the app first shows a setup
// card (who it is, what to make, whose layouts to start from). The card is an answer of its own in the chat.
export function holdChat({ id, text, page, context, files, lead }) {
  const att = cleanFiles(files);
  const msg = String(text || '').trim();
  if (!msg) throw new Error('Write something first.');
  mkdirSync(CHATS, { recursive: true });
  let chat = id && safeId(id) ? readJson(file(id), null) : null;
  if (chat && running.has(chat.id)) throw new Error('Claude is still answering. Stop it first, or wait.');
  if (!chat) chat = { id: uid(), title: msg.replace(/\s+/g, ' ').slice(0, 60), createdAt: now(), sessionId: null, messages: [] };
  const ctx = cleanContext(context);
  chat.messages.push({ role: 'user', text: msg.slice(0, 20000), at: now(), page: page || null, held: true, ...(ctx.length ? { ctx } : {}), ...(att.length ? { files: att.map(({ path, ...f }) => f) } : {}) });
  chat.messages.push({ role: 'assistant', text: '', at: now(), lead: { state: 'setup', ...lead } });
  chat.updatedAt = now();
  writeJson(file(chat.id), chat);
  return { id: chat.id, at: chat.messages.length - 1 };
}
// the open setup card of a chat (the last one still waiting), and what the person wrote that raised it
export function heldLead(id) {
  if (!safeId(id)) throw new Error('No such chat.');
  const chat = readJson(file(id), null);
  if (!chat) throw new Error('No such chat.');
  const at = chat.messages.findLastIndex((m) => m.lead?.state === 'setup');
  if (at < 0) throw new Error('This setup was already used.');
  const asked = chat.messages[at - 1]?.role === 'user' ? chat.messages[at - 1] : null;
  return { lead: chat.messages[at].lead, text: asked?.text || '', page: asked?.page || null, context: asked?.ctx || [], files: asked?.files || [],
    // not wanted: the card and the held message leave, and the message is sent as it was written
    drop: () => { const c = readJson(file(id), null); c.messages.splice(asked ? at - 1 : at, asked ? 2 : 1); writeJson(file(id), c); },
    done: (patch) => { const c = readJson(file(id), null); Object.assign(c.messages[at].lead, patch); writeJson(file(id), c); } };
}

export function sendChat({ id, text, page, context, files, hidden = '', lead = true, auto = false }) {
  const att = cleanFiles(files);
  const msg = String(text || '').trim() || (att.length ? (att.length === 1 ? 'Look at the file I attached.' : 'Look at the files I attached.') : '');
  if (!msg) throw new Error('Write something first.');
  const bin = process.env.EMAIL_STUDIO_CHAT_CLAUDE || findClaude(); // the demo can pair a real chat with stand-in jobs
  if (!bin) throw new Error('Claude Code is not installed. Run the installer again.');
  mkdirSync(CHATS, { recursive: true });
  let chat = id && safeId(id) ? readJson(file(id), null) : null;
  if (chat && running.has(chat.id)) throw new Error('Claude is still answering. Stop it first, or wait.');
  if (!chat) chat = { id: uid(), title: msg.replace(/\s+/g, ' ').slice(0, 60), createdAt: now(), sessionId: null, messages: [] };
  const ctx = cleanContext(context);
  chat.messages.push({ role: 'user', text: msg.slice(0, 20000), at: now(), page: page || null, ...(auto ? { auto: true } : {}), ...(ctx.length ? { ctx } : {}), ...(att.length ? { files: att.map(({ path, ...f }) => f) } : {}) });
  const reply = { role: 'assistant', text: '', tools: [], at: now(), pending: true };
  chat.messages.push(reply);
  chat.updatedAt = now();
  writeJson(file(chat.id), chat);

  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--permission-mode', 'default', '--tools', TOOLS.join(','), '--allowedTools', ...ALLOWED, '--disallowedTools', ...DENIED, '--disable-slash-commands', '--strict-mcp-config', '--mcp-config', mcpConfig(), '--append-system-prompt', SYSTEM(page)];
  if (chat.sessionId) args.push('--resume', chat.sessionId);
  const child = spawn(bin, args, { cwd: STUDIO_DIR, windowsHide: true, shell: bin.endsWith('.cmd'), env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'email-studio-chat', EMAIL_STUDIO_VERSION: VERSION } });
  running.set(chat.id, child);
  emit({ id: chat.id, kind: 'start' });

  let buf = '', stderr = '', live = '', saved = 0;
  const save = (force = false) => {
    if (!force && Date.now() - saved < 800) return;
    saved = Date.now();
    writeJson(file(chat.id), chat);
  };
  child.stdout.on('data', (d) => {
    buf += d.toString();
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        continue;
      }
      if (ev.session_id && !chat.sessionId) chat.sessionId = ev.session_id;
      if (ev.type === 'stream_event' && ev.event?.type === 'content_block_delta' && ev.event.delta?.type === 'text_delta') {
        live += ev.event.delta.text;
        emit({ id: chat.id, kind: 'delta', text: ev.event.delta.text });
      } else if (ev.type === 'stream_event' && ev.event?.type === 'message_start' && live) {
        // a new assistant turn after tools: keep a paragraph break between turns
        live += '\n\n';
        emit({ id: chat.id, kind: 'delta', text: '\n\n' });
      } else if (ev.type === 'assistant') {
        for (const c of ev.message?.content || []) {
          if (c.type === 'tool_use') {
            const ref = toolRef(c.name, c.input);
            const t = { name: c.name, label: toolLabel(c.name, c.input), ...(ref ? { ref } : {}), at: now() };
            reply.tools.push(t);
            emit({ id: chat.id, kind: 'tool', tool: t });
          }
        }
      } else if (ev.type === 'result') {
        if (ev.session_id) chat.sessionId = ev.session_id;
        reply.costUsd = ev.total_cost_usd || 0;
        if (ev.is_error) reply.error = ev.result || ev.subtype || 'Claude stopped.';
        else if (!live.trim() && ev.result) live = ev.result;
      }
      reply.text = live.trim();
      save();
    }
  });
  child.stderr.on('data', (d) => (stderr += d.toString()));
  child.on('error', (e) => (stderr += String(e)));
  const extra = refLines(chat);
  if (chat.notes?.length) { chat.notes = []; writeJson(file(chat.id), chat); }
  child.stdin.end(msg + String(hidden || '') + contextLines(ctx) + fileLines(att) + (lead ? leadLines(msg) : '') + extra);
  child.on('close', (code) => {
    running.delete(chat.id);
    delete reply.pending;
    reply.text = live.trim();
    if (!reply.text && !reply.error) reply.error = code === null || code === 143 ? 'Stopped.' : /usage limit|limit reached|429/i.test(stderr) ? 'Claude’s usage limit is reached. It resets soon; try again then.' : stderr.trim().split('\n').slice(-2).join(' ') || 'Claude stopped without an answer.';
    chat.updatedAt = now();
    save(true);
    emit({ id: chat.id, kind: 'done', message: reply });
  });
  return { id: chat.id };
}
