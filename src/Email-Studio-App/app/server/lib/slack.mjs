// Slack: the studio watches the channels you pick (a client's shared Slack Connect channel, for example) and
// catches new requests, feedback and approvals as they're posted. Reading is plain Slack Web API with the owner's bot
// token (0 AI, 0 usage). A new request in a channel tied to a brand becomes a brief by itself (autoBrief, on by default);
// everything else waits for the person: feedback or an approval on an email, a brief for another brand, or nothing.
// The studio never posts to Slack.
import { join } from 'node:path';
import { DATA_DIR, brandSlugs } from './paths.mjs';
import { readJson, tokenOf, writeJson } from './store.mjs';

const API = () => process.env.EMAIL_STUDIO_SLACK_API || 'https://slack.com/api';
const DIR = () => join(DATA_DIR, 'slack');
const CONFIG = () => join(DIR(), 'config.json');
const INBOX = () => join(DIR(), 'inbox.json');
const now = () => new Date().toISOString();

let bus = null;
let hooks = {};
let timer = null;
let busy = false;

export const MANIFEST = {
  display_information: { name: 'Email Studio', description: 'Reads the channels you invite it to and catches new email requests for your studio.', background_color: '#1b1f2e' },
  features: { bot_user: { display_name: 'Email Studio', always_online: false } },
  oauth_config: { scopes: { bot: ['channels:history', 'groups:history', 'channels:read', 'groups:read', 'users:read', 'files:read'] } },
  settings: { org_deploy_enabled: false, socket_mode_enabled: false, token_rotation_enabled: false },
};

const DEFAULT = { enabled: true, autoBrief: true, everyMin: 3, channels: [], team: [], lastCheck: null, lastError: null };
export function slackConfig() {
  return { ...DEFAULT, ...(readJson(CONFIG(), {}) || {}) };
}
function saveConfig(patch) {
  const next = { ...slackConfig(), ...patch };
  next.everyMin = Math.max(1, Math.min(60, Number(next.everyMin) || 3));
  writeJson(CONFIG(), next);
  return next;
}

export async function slackApi(method, params = {}, token = tokenOf('slack')) {
  if (!token) throw Object.assign(new Error('Slack is not connected.'), { status: 401 });
  const r = await fetch(`${API()}/${method}?${new URLSearchParams(params)}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
  if (r.status === 429) throw Object.assign(new Error('Slack asked us to slow down; the next check will catch up.'), { status: 429 });
  const j = await r.json();
  if (!j.ok) {
    const bad = ['invalid_auth', 'not_authed', 'account_inactive', 'token_revoked'].includes(j.error);
    throw Object.assign(new Error(j.error === 'not_in_channel' ? 'The Email Studio app is not in that channel yet: type /invite @Email Studio in it.' : j.error === 'missing_scope' ? `The Slack app is missing a permission (${j.needed}). Recreate it from the manifest in Settings.` : `Slack: ${j.error}`), { status: bad ? 401 : 400, code: j.error });
  }
  return j;
}

// ---- what counts as a request ------------------------------------------------------------------------------------------
const DOCS = /https?:\/\/(?:docs\.google\.com|drive\.google\.com|app\.clickup\.com|doc\.clickup\.com|sharing\.clickup\.com|www\.notion\.so|[\w-]+\.notion\.site|app\.asana\.com|[\w-]+\.monday\.com|www\.figma\.com|figma\.com|we\.tl|wetransfer\.com|dropbox\.com|www\.dropbox\.com)\S*/gi;
// request words in the languages clients write in (English, French, Spanish, Dutch, German, Italian, Portuguese)
const ASK = /\b(can you|could you|would you|please|pls|need(ed)?|new (email|campaign|design|brief|request)|brief|request|design|campaign|newsletter|email for|by (mon|tue|wed|thu|fri|sat|sun|tomorrow|today|eod)|deadline|asap|urgent|peux[- ]tu|pouvez[- ]vous|pourriez[- ]vous|merci de|besoin|nouvel(le)? (email|campagne|newsletter)|campagne|maquette|puedes|podrías|podrian|necesito|necesitamos|nueva campaña|kun je|kunnen jullie|graag|nieuwe (mail|campagne)|kannst du|könnt ihr|bitte|brauchen|puoi|potete|serve|abbiamo bisogno|podes|precisamos)\b/i;
const FEEDBACK = /\b(change|changes|feedback|update|fix|swap|replace|move|bigger|smaller|instead|typo|v\d+|version|revision|edit|modif(ier|ication)?s?|corriger|changer|remplacer|cambiar|cambio|corregir|aanpassen|wijzig|ändern|correggere|cambiare|alterar)\b/i;
const APPROVED = /\b(approved?|looks (good|great)|lgtm|all good|go ahead|ship it|validé|valide|ok pour|c'?est bon|parfait|aprobad[oa]|perfecto|goedgekeurd|akkoord|freigegeben|approvato|aprovado)\b/i;

export function classify(m) {
  const text = String(m.text || '');
  const links = [...new Set(text.match(DOCS) || [])].map((l) => l.replace(/[>|].*$/, ''));
  const files = (m.files || []).map((f) => f.name || f.title).filter(Boolean);
  const inThread = !!(m.thread_ts && m.thread_ts !== m.ts);
  if (APPROVED.test(text) && text.length < 280) return { kind: 'approval', links, files };
  if (inThread && FEEDBACK.test(text)) return { kind: 'feedback', links, files };
  if (links.length || files.length || ASK.test(text) || /\?\s*$/.test(text.trim())) return { kind: inThread ? 'feedback' : 'request', links, files };
  if (FEEDBACK.test(text)) return { kind: 'feedback', links, files };
  return null;
}
const plainText = (t) =>
  String(t || '')
    .replace(/<(https?:[^|>]+)\|([^>]+)>/g, '$2 ($1)')
    .replace(/<(https?:[^>]+)>/g, '$1')
    .replace(/<#[A-Z0-9]+\|([^>]+)>/g, '#$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

// ---- the inbox -----------------------------------------------------------------------------------------------------------
export function inbox({ all = false } = {}) {
  const items = readJson(INBOX(), []) || [];
  return (all ? items : items.filter((x) => x.state === 'new')).sort((a, b) => String(b.ts).localeCompare(String(a.ts)));
}
function saveInbox(items) {
  writeJson(INBOX(), items.slice(-500));
}

const names = new Map();
async function userName(id) {
  if (!id) return 'Someone';
  if (names.has(id)) return names.get(id);
  try {
    const u = (await slackApi('users.info', { user: id })).user;
    const n = u?.profile?.display_name || u?.real_name || u?.name || id;
    names.set(id, n);
    return n;
  } catch {
    return id;
  }
}

async function readChannel(ch, since, cfg, out) {
  const seen = [];
  const hist = await slackApi('conversations.history', { channel: ch.id, oldest: since, limit: '100', inclusive: 'false' });
  for (const m of hist.messages || []) seen.push(m);
  // client feedback usually arrives as a reply under a design posted days ago: follow every top-level message of the
  // last 14 days (yours included), newest 40
  const cutoff = Date.now() / 1000 - 14 * 86400;
  ch.threads = [...new Set([...(hist.messages || []).filter((m) => !m.thread_ts || m.thread_ts === m.ts).map((m) => m.ts), ...(ch.threads || [])])]
    .filter((ts) => Number(ts) > cutoff)
    .sort((a, b) => Number(b) - Number(a))
    .slice(0, 40);
  for (const ts of ch.threads) {
    const r = await slackApi('conversations.replies', { channel: ch.id, ts, oldest: since, limit: '100' });
    for (const x of r.messages || []) if (x.ts !== ts && Number(x.ts) > Number(since) && !seen.some((y) => y.ts === x.ts)) seen.push(x);
  }
  for (const m of seen) {
    if (m.bot_id || m.subtype && !['file_share', 'thread_broadcast'].includes(m.subtype)) continue;
    if (cfg.team.includes(m.user)) continue; // your own team's messages aren't requests
    const c = classify(m);
    if (!c) continue;
    out.push({
      key: `${ch.id}:${m.ts}`,
      channel: ch.id,
      channelName: ch.name,
      brand: ch.brand || null,
      ts: m.ts,
      threadTs: m.thread_ts && m.thread_ts !== m.ts ? m.thread_ts : null,
      user: m.user,
      userName: await userName(m.user),
      text: plainText(m.text).slice(0, 8000),
      links: c.links,
      files: c.files,
      kind: c.kind,
      link: `https://slack.com/archives/${ch.id}/p${String(m.ts).replace('.', '')}${m.thread_ts && m.thread_ts !== m.ts ? `?thread_ts=${m.thread_ts}&cid=${ch.id}` : ''}`,
      state: 'new',
      at: new Date(Number(m.ts) * 1000).toISOString(),
    });
  }
  return seen.reduce((max, m) => (Number(m.ts) > Number(max) ? m.ts : max), since);
}

// one check of every watched channel: plain reads, no AI
export async function checkSlack({ manual = false } = {}) {
  if (busy) return { busy: true };
  const cfg = slackConfig();
  if (!tokenOf('slack') || !cfg.channels.length) return { skipped: true, reason: !tokenOf('slack') ? 'Slack is not connected.' : 'No channel is watched yet.' };
  busy = true;
  const found = [];
  const errors = [];
  try {
    const channels = cfg.channels.map((ch) => ({ ...ch }));
    for (const ch of channels) {
      // first look: only the last 3 days, so a long channel's history doesn't flood the inbox
      const since = ch.since || String(Math.floor(Date.now() / 1000) - 3 * 86400);
      try {
        const last = await readChannel(ch, since, cfg, found);
        // nothing new: move the mark to (about) now, so a quiet channel isn't re-read from 3 days ago every time
        ch.since = last !== since ? last : ch.since || String(Math.floor(Date.now() / 1000) - 60);
      } catch (e) {
        errors.push(`#${ch.name}: ${e.message}`);
        if (e.status === 401) break;
      }
    }
    const items = readJson(INBOX(), []) || [];
    const have = new Set(items.map((x) => x.key));
    const fresh = found.filter((x) => !have.has(x.key));
    saveInbox([...items, ...fresh]);
    saveConfig({ channels, lastCheck: now(), lastError: errors.join(' · ') || null });
    // requests in a channel tied to a brand become briefs right away (no AI: it's the same as clicking "Turn into a brief")
    let briefed = 0;
    if (cfg.autoBrief) {
      for (const x of fresh.filter((y) => y.kind === 'request' && y.brand && brandSlugs().includes(y.brand))) {
        try {
          const r = await actOnItem(x.key, 'brief', { auto: true });
          x.state = 'done';
          x.briefs = r.item.briefs;
          briefed++;
        } catch (e) {
          x.autoError = e.message;
        }
      }
    }
    for (const x of fresh) {
      bus?.emit('slack', x);
      if (x.state === 'done') {
        bus?.emit('notify', { ok: true, title: `New request in #${x.channelName}: brief added`, body: `${x.userName}: ${x.text.replace(/\s+/g, ' ').slice(0, 100)}` });
        continue;
      }
      bus?.emit('notify', { ok: true, title: x.kind === 'approval' ? `Approval in #${x.channelName}` : x.kind === 'feedback' ? `Feedback in #${x.channelName}` : `New request in #${x.channelName}`, body: `${x.userName}: ${x.text.replace(/\s+/g, ' ').slice(0, 100)}` });
    }
    if (manual || fresh.length) bus?.emit('slack', { checked: now(), fresh: fresh.length });
    return { found: fresh.length, briefed, errors };
  } finally {
    busy = false;
  }
}

// what the person decides for one message
export async function actOnItem(key, action, body = {}) {
  const items = readJson(INBOX(), []) || [];
  const it = items.find((x) => x.key === key);
  if (!it) throw new Error('That message is no longer in the inbox.');
  const brand = body.brand || it.brand;
  let out = {};
  if (action === 'brief') {
    if (!brand || !brandSlugs().includes(brand)) throw new Error('Pick the brand this request is for.');
    const doc = it.links.find((l) => !/figma\.com/.test(l));
    out = await hooks.addBriefs(brand, doc && it.text.replace(/\(?https?:\S+\)?/g, '').trim().length < 40 ? { link: doc } : { text: `${it.text}\n\nFrom Slack: ${it.userName} in #${it.channelName} · ${it.link}`, name: body.name || undefined });
  } else if (action === 'feedback') {
    if (!brand || !body.email) throw new Error('Pick the email this feedback is about.');
    hooks.addPasted(brand, body.email, { text: it.text, by: it.userName, source: `Slack #${it.channelName}` });
    out = { email: body.email };
  } else if (action !== 'dismiss' && action !== 'restore') throw new Error(`Unknown action ${action}`);
  it.state = action === 'restore' ? 'new' : action === 'dismiss' ? 'dismissed' : 'done';
  it.doneAs = action === 'restore' ? undefined : action;
  it.brand = brand || it.brand;
  it.doneAt = now();
  if (action === 'brief') it.briefs = out.added || [];
  it.auto = action === 'brief' && !!body.auto;
  saveInbox(items);
  bus?.emit('slack', { key, state: it.state });
  return { ok: true, item: it, ...out };
}

export async function slackChannels() {
  // the channels the app was invited to (public, private and Slack Connect)
  const out = [];
  let cursor = '';
  for (let i = 0; i < 10; i++) {
    const r = await slackApi('users.conversations', { types: 'public_channel,private_channel', exclude_archived: 'true', limit: '200', ...(cursor ? { cursor } : {}) });
    for (const c of r.channels || []) out.push({ id: c.id, name: c.name, shared: !!(c.is_ext_shared || c.is_shared), private: !!c.is_private });
    cursor = r.response_metadata?.next_cursor || '';
    if (!cursor) break;
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function setWatch({ channels, team, enabled, everyMin, autoBrief }) {
  const cur = slackConfig();
  const prev = new Map(cur.channels.map((c) => [c.id, c]));
  const next = saveConfig({
    ...(channels ? { channels: channels.filter((c) => c && /^[A-Z0-9]+$/.test(c.id)).map((c) => ({ id: c.id, name: String(c.name || c.id).slice(0, 80), brand: c.brand || null, since: prev.get(c.id)?.since || null, threads: prev.get(c.id)?.threads || [] })) } : {}),
    ...(team ? { team: team.filter((u) => /^[A-Z0-9]+$/.test(u)) } : {}),
    ...(enabled !== undefined ? { enabled: !!enabled } : {}),
    ...(autoBrief !== undefined ? { autoBrief: !!autoBrief } : {}),
    ...(everyMin !== undefined ? { everyMin } : {}),
  });
  startSlack();
  return next;
}

export function slackState() {
  const cfg = slackConfig();
  return { connected: !!tokenOf('slack'), ...cfg, channels: cfg.channels.map(({ since, threads, ...c }) => c), waiting: inbox().length };
}

export function startSlack(opts) {
  if (opts) {
    bus = opts.events;
    hooks = opts.hooks || {};
  }
  clearInterval(timer);
  const cfg = slackConfig();
  if (!cfg.enabled || !tokenOf('slack') || !cfg.channels.length) return;
  timer = setInterval(() => checkSlack().catch(() => {}), cfg.everyMin * 60000);
  timer.unref?.();
  setTimeout(() => checkSlack().catch(() => {}), 3000).unref?.();
}
