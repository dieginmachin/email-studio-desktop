// A stand-in Slack Web API for self-tests and the demo studio (fictional people, fictional channel). Never shipped.
//   node build/mock-slack.mjs [port]   → set EMAIL_STUDIO_SLACK_API=http://127.0.0.1:<port>
// The bot token it accepts is "xoxb-test". POST /post {text, user, thread_ts} adds a message (for trying it live).
import { createServer } from 'node:http';

const port = Number(process.argv[2]) || 4702;
const t0 = Math.floor(Date.now() / 1000) - 3600;
const ts = (min) => `${t0 + min * 60}.000100`;
const CH = { id: 'C0CLIENT1', name: 'client-email-design', is_ext_shared: true, is_shared: true, is_private: false };
const USERS = { UCLIENT1: 'Nora (client)', UCLIENT2: 'Bram (client)', UTEAM01: 'Pat (designer)' };
const MSG = [
  { ts: ts(1), user: 'UCLIENT1', text: 'Hi team! Can you design the Winter Welcome email for Friday? Subject: Welcome to the warm side. Brief: <https://docs.google.com/document/d/stand-in-brief|Winter Welcome brief>' },
  { ts: ts(5), user: 'UTEAM01', text: 'Here is v1 of Gift Guide 2 for review', reply_count: 1, latest_reply: ts(9) },
  { ts: ts(7), user: 'UCLIENT2', text: 'ok' },
  { ts: ts(12), user: 'UCLIENT2', text: 'Approved, looks great!' },
  { ts: ts(13), bot_id: 'B1', text: 'A bot posted this' },
];
const REPLIES = { [ts(5)]: [{ ts: ts(9), thread_ts: ts(5), user: 'UCLIENT1', text: 'Can you swap the hero photo for the one with the scarf?' }] };

const send = (res, data) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(data));
};
createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'POST' && u.pathname === '/post') {
    let b = '';
    req.on('data', (d) => (b += d));
    req.on('end', () => {
      const m = JSON.parse(b || '{}');
      const msg = { ts: `${Math.floor(Date.now() / 1000)}.${String(Date.now() % 1000).padStart(6, '0')}`, user: m.user || 'UCLIENT1', text: m.text || '' };
      if (m.thread_ts) (REPLIES[m.thread_ts] ||= []).push({ ...msg, thread_ts: m.thread_ts });
      else MSG.push(msg);
      send(res, { ok: true, ts: msg.ts });
    });
    return;
  }
  if (req.headers.authorization !== 'Bearer xoxb-test') return send(res, { ok: false, error: 'invalid_auth' });
  const q = Object.fromEntries(u.searchParams);
  const m = u.pathname.replace(/^\//, '');
  const after = (list) => list.filter((x) => !q.oldest || Number(x.ts) > Number(q.oldest));
  if (m === 'auth.test') return send(res, { ok: true, user: 'email_studio', team: 'Stand-in Agency', user_id: 'UBOT', team_id: 'T1' });
  if (m === 'users.conversations') return send(res, { ok: true, channels: [CH], response_metadata: { next_cursor: '' } });
  if (m === 'users.info') return send(res, { ok: true, user: { id: q.user, real_name: USERS[q.user] || q.user, profile: { display_name: USERS[q.user] || '' } } });
  if (m === 'conversations.history') return q.channel === CH.id ? send(res, { ok: true, messages: after(MSG).slice().reverse() }) : send(res, { ok: false, error: 'not_in_channel' });
  if (m === 'conversations.replies') {
    const parent = MSG.find((x) => x.ts === q.ts);
    return send(res, { ok: true, messages: [parent, ...after(REPLIES[q.ts] || [])].filter(Boolean) });
  }
  send(res, { ok: false, error: 'unknown_method' });
}).listen(port, '127.0.0.1', () => console.log(`mock Slack on http://127.0.0.1:${port}`));
