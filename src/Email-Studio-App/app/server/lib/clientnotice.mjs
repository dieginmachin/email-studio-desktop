// Client notice: before anyone tells the client "it's ready", check whether they were already told, where, and what they
// answered. Then the hand-off after approval: the final image and Figma links on the task, and a note for the PM.
//
// Where a client hears about a design, in the order we look:
//   1. Slack: a message from our team in a watched channel (often a Slack Connect channel with the client) that shows the
//      email (a Figma link to its frame or its section, or its date + product, e.g. "10/12 HoomBand"). The client's
//      replies in that thread say what happened: approved, changes asked (on which email), or nothing yet.
//   2. The PM tool: a comment on the task with the Figma link that tags someone outside the team.
// Reading only. The studio never posts to Slack; the PM note is a draft the person sends.
import { slackApi, slackConfig } from './slack.mjs';
import { tokenOf } from './store.mjs';
import { parseFigma } from './desk.mjs';

const CLICKUP = process.env.EMAIL_STUDIO_CLICKUP_API || 'https://api.clickup.com/api/v2';
const FIGMA = process.env.EMAIL_STUDIO_FIGMA_API || 'https://api.figma.com/v1';
const APPROVED = /\b(approved?|validé|valide|validated|looks (good|great)|lgtm|all good|go ahead|ship it|ok pour|c'?est bon|parfait|aprobad[oa]s?|perfecto|goedgekeurd|akkoord|freigegeben|approvato|aprovado)\b/i;
const CHANGES = /\b(change|changes|feedback|fix|swap|replace|move|instead|new hero|more (layout )?variety|less alike|redo|modif\w*|corriger|changer|remplacer|refaire|cambiar|corregir|aanpassen|ändern)\b/i;
const plain = (t) => String(t || '').replace(/<(https?:[^|>]+)\|[^>]+>/g, '$1').replace(/<(https?:[^>]+)>/g, '$1').replace(/<@[A-Z0-9]+\|([^>]+)>/g, '@$1').replace(/&amp;/g, '&');
const figmaLinks = (t) => (plain(t).match(/https?:\/\/(?:www\.)?figma\.com\/\S+/g) || []).map((u) => parseFigma(u.replace(/[)>.,]+$/, ''))).filter(Boolean);
const tsIso = (ts) => new Date(Number(ts) * 1000).toISOString();

// "10/12 - HoomBand - Offrez-lui…" → { date: '10/12', words: ['hoomband'] }; "261210 (LI) Livlab - 10.12 - …" works too
export function emailKey(name) {
  const s = String(name || '');
  const m = s.match(/\b(\d{2})[/.](\d{2})\b/);
  const date = m ? `${m[1]}/${m[2]}` : null;
  const rest = (m ? s.slice(m.index + m[0].length) : s).split(/\s+[-·|]\s+|\s+\(/).map((x) => x.trim()).filter(Boolean);
  const words = (rest[0] || '').toLowerCase().split(/\s+/).filter((w) => w.length > 2 && !/^(christmas|noël|noel|v\d+)$/.test(w));
  return { date, words };
}
const dateRe = (d) => new RegExp(`\\b${d.replace('/', '[/.]')}\\b`);
// does this text name the email? Its date with its product word on the same line
export function textNamesEmail(text, key) {
  if (!key.date) return false;
  const lines = plain(text).toLowerCase().split(/\n|•|;/);
  return lines.some((l) => dateRe(key.date).test(l) && (!key.words.length || key.words.every((w) => l.includes(w))));
}

// the Figma frames of one email: the desk frame, its earlier versions, and what the caller adds (client copy, section)
const frameSet = (e, extra = []) => {
  const all = [e.figma, ...(e.compare || []).map((c) => c.figma), ...(e.frames || []), ...extra].map(parseFigma).filter(Boolean);
  return all.map((f) => `${f.fileKey}:${f.nodeId || ''}`);
};

// names of the Figma frames a message links to, so "for this one: <link>" can be matched to an email by its name
const nodeNames = new Map();
async function figmaNames(links) {
  const tok = tokenOf('figma');
  const out = {};
  const byFile = {};
  for (const l of links) if (l.nodeId) (byFile[l.fileKey] ||= new Set()).add(l.nodeId);
  for (const [file, ids] of Object.entries(byFile)) {
    const need = [...ids].filter((id) => !nodeNames.has(`${file}:${id}`));
    if (need.length && tok) {
      try {
        const r = await fetch(`${FIGMA}/files/${file}/nodes?ids=${encodeURIComponent(need.join(','))}&depth=1`, { headers: { 'x-figma-token': tok }, signal: AbortSignal.timeout(20000) });
        const j = r.ok ? await r.json() : {};
        for (const id of need) nodeNames.set(`${file}:${id}`, j.nodes?.[id]?.document?.name || null);
      } catch { /* names are a nicety: without them a linked frame matches by node id only */ }
    }
    for (const id of ids) out[`${file}:${id}`] = nodeNames.get(`${file}:${id}`) || null;
  }
  return out;
}

// What one client reply means for one email of the thread
export function readReply(text, { linksThisEmail, linksOtherEmail, linksSomething }) {
  const t = plain(text);
  const approves = APPROVED.test(t);
  const changes = CHANGES.test(t);
  if (linksThisEmail) return changes || !approves ? 'changes' : 'approved'; // "for this one, make a new hero: <link>"
  if (approves) return 'approved'; // "3 of them are approved" (the one linked for changes is another email)
  if (changes && !linksOtherEmail && !linksSomething) return 'changes';
  return null;
}

// ---- 1. Slack ---------------------------------------------------------------------------------------------------------
async function slackNotice(e, { brand, days = 21, extraFrames = [] } = {}) {
  if (!tokenOf('slack')) return { checked: 'Slack', skipped: 'Slack is not connected in Settings' };
  const cfg = slackConfig();
  const chans = cfg.channels.filter((c) => !brand || !c.brand || c.brand === brand);
  if (!chans.length) return { checked: 'Slack', skipped: 'no watched channel for this brand' };
  const me = await slackApi('auth.test').catch(() => ({}));
  const ours = (m) => cfg.team.includes(m.user) || (!!me.team_id && (m.user_team || m.team) === me.team_id);
  const key = emailKey(e.name);
  const mine = new Set(frameSet(e, extraFrames));
  const oldest = String(Math.floor(Date.now() / 1000 - days * 86400));
  const hits = [];
  for (const ch of chans) {
    const hist = await slackApi('conversations.history', { channel: ch.id, oldest, limit: '200' }).catch(() => ({ messages: [] }));
    for (const m of hist.messages || []) {
      if (m.subtype && m.subtype !== 'thread_broadcast') continue;
      if (!ours(m)) continue;
      const links = figmaLinks(m.text);
      const byFrame = links.some((l) => mine.has(`${l.fileKey}:${l.nodeId || ''}`));
      if (!byFrame && !textNamesEmail(m.text, key)) continue;
      hits.push({ ch, m });
    }
  }
  if (!hits.length) return { checked: 'Slack', found: false, channels: chans.map((c) => `#${c.name}`) };
  // newest post that showed this email wins
  hits.sort((a, b) => Number(b.m.ts) - Number(a.m.ts));
  const { ch, m } = hits[0];
  const link = await slackApi('chat.getPermalink', { channel: ch.id, message_ts: m.ts }).then((r) => r.permalink).catch(() => null);
  const thread = m.reply_count ? (await slackApi('conversations.replies', { channel: ch.id, ts: m.ts, limit: '200' }).catch(() => ({ messages: [] }))).messages || [] : [];
  const replies = thread.filter((x) => x.ts !== m.ts && !ours(x) && !x.bot_id);
  const names = await figmaNames(replies.flatMap((x) => figmaLinks(x.text)));
  let verdict = null;
  let reply = null;
  for (const x of replies) {
    const links = figmaLinks(x.text);
    const isMine = (l) => mine.has(`${l.fileKey}:${l.nodeId || ''}`) || textNamesEmail(names[`${l.fileKey}:${l.nodeId}`] || '', key);
    const v = readReply(x.text, { linksThisEmail: links.some(isMine), linksOtherEmail: links.some((l) => !isMine(l) && names[`${l.fileKey}:${l.nodeId}`]), linksSomething: links.length > 0 });
    if (v) { verdict = v; reply = { by: x.user_profile?.real_name || x.user_profile?.display_name || x.user, text: plain(x.text).slice(0, 600), at: tsIso(x.ts), ts: x.ts }; }
  }
  // changes asked, and we answered in the thread after that? Then the new version was shown; if not, it waits on us
  let status = verdict || 'waiting';
  if (verdict === 'changes') {
    const answered = thread.some((x) => ours(x) && Number(x.ts) > Number(reply.ts));
    status = answered ? 'waiting' : 'changes';
  }
  return {
    checked: 'Slack', found: true, via: 'slack', channel: `#${ch.name}`, channelId: ch.id, threadTs: m.ts, link, at: tsIso(m.ts),
    by: m.user_profile?.real_name || m.user, post: plain(m.text).slice(0, 600),
    status, reply,
    next: status === 'changes' ? 'New version not posted to the client yet: reply in this thread' : status === 'waiting' ? 'Client told, no answer yet' : 'Approved: nothing to send',
  };
}

// ---- 2. The PM tool (ClickUp) ------------------------------------------------------------------------------------------
async function clickupNotice(e, { taskId } = {}) {
  const tok = tokenOf('clickup');
  if (!tok || !taskId) return { checked: 'ClickUp', skipped: !tok ? 'no ClickUp token' : 'no task' };
  const r = await fetch(`${CLICKUP}/task/${taskId}/comment`, { headers: { authorization: tok }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) return { checked: 'ClickUp', skipped: `ClickUp said ${r.status}` };
  const mine = new Set(frameSet(e));
  const comments = (await r.json()).comments || [];
  const shown = comments.filter((c) => /client|brian|approv|for your review|ready for/i.test(c.comment_text || '') && figmaLinks(c.comment_text).some((l) => mine.has(`${l.fileKey}:${l.nodeId || ''}`)));
  if (!shown.length) return { checked: 'ClickUp', found: false, comments: comments.length };
  const c = shown[0];
  return { checked: 'ClickUp', found: true, via: 'clickup', at: new Date(Number(c.date)).toISOString(), by: c.user?.username, post: String(c.comment_text).slice(0, 600), status: APPROVED.test(c.comment_text) ? 'approved' : 'waiting' };
}

// One answer per email: was the client told, how, and where it stands.
// status: approved · changes (they asked for edits on this one) · waiting (told, no answer) · not-notified
export async function clientNotice(e, { brand = null, taskId = null, extraFrames = [] } = {}) {
  const checked = [];
  for (const look of [() => slackNotice(e, { brand, extraFrames }), () => clickupNotice(e, { taskId })]) {
    let r;
    try { r = await look(); } catch (err) { r = { checked: '?', skipped: err.message }; }
    checked.push({ where: r.checked, found: !!r.found, note: r.skipped || (r.found ? r.channel || 'task comment' : 'nothing about this email') });
    if (r.found) return { notified: true, ...r, checked };
  }
  return { notified: false, status: 'not-notified', checked };
}

// ---- the hand-off after approval ----------------------------------------------------------------------------------------
// the approved PNG on the task, named so anyone can tell it from the designer's earlier screenshots
export async function clickupAttach(taskId, png, fileName) {
  const tok = tokenOf('clickup');
  if (!tok) throw new Error('No ClickUp token: add it in Settings → Connections.');
  const form = new FormData();
  form.append('attachment', new Blob([png], { type: 'image/png' }), fileName);
  const r = await fetch(`${CLICKUP}/task/${taskId}/attachment`, { method: 'POST', headers: { authorization: tok }, body: form, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`ClickUp said ${r.status} to the attachment: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
// URL custom fields by name ("Client Figma", "Internal Figma"), so it works on any list that has them
export async function clickupSetLinks(taskId, links) {
  const tok = tokenOf('clickup');
  if (!tok) throw new Error('No ClickUp token: add it in Settings → Connections.');
  const t = await (await fetch(`${CLICKUP}/task/${taskId}`, { headers: { authorization: tok }, signal: AbortSignal.timeout(20000) })).json();
  const set = [];
  const missing = [];
  for (const [name, url] of Object.entries(links)) {
    if (!url) continue;
    const f = (t.custom_fields || []).find((x) => x.type === 'url' && x.name.trim().toLowerCase() === name.toLowerCase());
    if (!f) { missing.push(name); continue; }
    const r = await fetch(`${CLICKUP}/task/${taskId}/field/${f.id}`, { method: 'POST', headers: { authorization: tok, 'content-type': 'application/json' }, body: JSON.stringify({ value: url }), signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`ClickUp said ${r.status} to the ${name} field`);
    set.push(name);
  }
  return { set, missing };
}

// The note for the PM: what is done, per email, and for anything the client hasn't seen yet, the message to post
// (in the same thread the client was told in). A draft: the person sends it or asks the PM to.
export function pmNote({ pm = 'Pedro', brand = '', items = [] }) {
  const done = items.filter((i) => i.notice?.status === 'approved');
  const toSend = items.filter((i) => i.notice?.status !== 'approved');
  const lines = [`Hi ${pm}, ${brand ? `${brand} ` : ''}update:`];
  for (const i of done) lines.push(`• ${i.label}: approved by the client${i.notice.reply?.by ? ` (${i.notice.reply.by})` : ''}. Final image and Figma link are on the ClickUp task, status ${i.status || 'updated'}. Nothing to send.`);
  for (const i of toSend) lines.push(`• ${i.label}: ${i.what || 'new version'} is in the client file${i.figma ? ` (${i.figma})` : ''}. The client hasn't seen it yet${i.notice?.channel ? `; best place is the same thread in ${i.notice.channel}${i.notice.link ? ` (${i.notice.link})` : ''}` : ''}.`);
  if (toSend.length) lines.push('', 'Message for the client, ready to paste:', ...toSend.map((i) => i.clientMessage).filter(Boolean));
  return lines.join('\n');
}
