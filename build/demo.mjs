#!/usr/bin/env node
// A demo studio for designing and testing the app's screens: stand-in Claude, stand-in Asana, a fictional brand,
// and emails in every state (ready, building, in review with findings, approved). No AI, no usage, no client data.
// Never shipped.
//
//   node build/demo.mjs            → http://localhost:4860 (keeps running; Ctrl+C stops it and deletes the demo studio)
//   node build/demo.mjs --keep     → keeps the demo studio in build/.demo-studio between runs
//   PORT=4750 node build/demo.mjs
//   node build/demo.mjs --real-chat   → the Claude chat uses your real Claude Code (your plan); builds stay stand-ins
//   curl -X POST localhost:<port+101>/post -d '{"text":"Can you do a new email?"}'   → a client posts in the stand-in Slack
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const BUILD = dirname(fileURLToPath(import.meta.url));
const APP = join(BUILD, '..', 'src', 'Email-Studio-App', 'app');
const keep = process.argv.includes('--keep');
const port0 = Number(process.env.PORT) || 4860;
const mockPort = port0 + 100;
const root = keep ? join(BUILD, '.demo-studio') : mkdtempSync(join(tmpdir(), 'es-demo-'));
const studio = join(root, 'studio');
const fresh = !existsSync(join(studio, 'CLAUDE.md'));

const procs = [];
const start = (args, env) => {
  const p = spawn(process.execPath, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'inherit', 'inherit'] });
  procs.push(p);
  return p;
};
const stop = () => {
  for (const p of procs) p.kill();
  if (!keep) rmSync(root, { recursive: true, force: true });
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

start([join(BUILD, 'mock-asana.mjs'), String(mockPort)], {});
start([join(BUILD, 'mock-slack.mjs'), String(mockPort + 1)], {});
start([join(BUILD, 'mock-klaviyo.mjs'), String(mockPort + 2)], {});
const realClaude = process.argv.includes('--real-chat') ? execFileSync('which', ['claude'], { encoding: 'utf8' }).trim() : null;
start([join(APP, 'server', 'server.mjs'), '--no-open', '--port', String(port0)], {
  EMAIL_STUDIO_DIR: studio,
  EMAIL_STUDIO_HOME: join(root, 'home'),
  EMAIL_STUDIO_CLAUDE: join(BUILD, 'fake-claude.mjs'),
  EMAIL_STUDIO_ASANA_API: `http://127.0.0.1:${mockPort}`,
  EMAIL_STUDIO_SLACK_API: `http://127.0.0.1:${mockPort + 1}`,
  EMAIL_STUDIO_KLAVIYO_API: `http://127.0.0.1:${mockPort + 2}/api`,
  ...(realClaude ? { EMAIL_STUDIO_CHAT_CLAUDE: realClaude } : {}),
});

// the server takes the next free port when port0 is busy: read the one it took
let port = port0;
let base = `http://localhost:${port}`;
const call = async (path, method = 'GET', body) => {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-studio': '1' }, body: body && JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${path}: ${j.error}`);
  return j;
};
const idle = async () => {
  for (let i = 0; i < 240; i++) {
    const s = await call('/api/state');
    if (!s.current && !s.queue.length) return s;
    await new Promise((r) => setTimeout(r, 250));
  }
};
for (let i = 0; i < 60; i++) {
  try {
    port = JSON.parse(readFileSync(join(studio, 'data', 'server.json'), 'utf8')).port;
    base = `http://localhost:${port}`;
    const ping = await call('/api/ping');
    if (ping.app !== 'email-studio') throw new Error('not the studio');
    break;
  } catch {
    await new Promise((r) => setTimeout(r, 200));
  }
}

// a small flat PNG, as a stand-in screenshot
const swatch = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const w = 120, h = 180, row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3).map((_, i) => [r, g, b][i % 3])]);
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const body = Buffer.concat([Buffer.from(t), d]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body) >>> 0); return Buffer.concat([len, body, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return 'data:image/png;base64,' + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]).toString('base64');
};
const main = async () => {
if (fresh) {
  console.log('  seeding the demo studio…');
  await call('/api/settings', 'PUT', { reviewer: 'Demo Owner', setupDone: true, autoReview: true });
  await call('/api/connections/asana', 'PUT', { token: 'test-token' });
  await call('/api/brands', 'POST', {
    name: 'Northwind Apparel',
    code: 'NW',
    website: 'https://northwind.example',
    pm: { tool: 'asana', statusField: 'Status', ready: ['Ok To Design'], edits: ['Requires Edits'], designed: ['Approved'], asana: { workspaceGid: 'w1', projectGid: 'p1' } },
    figma: { fileUrl: 'https://www.figma.com/design/AbCdEf123/Northwind' },
  });
  await call('/api/brands/northwind-apparel/sync', 'POST');
  const wk = (await call('/api/week?brand=northwind-apparel')).week;
  await call('/api/jobs', 'POST', { type: 'plan', brand: 'northwind-apparel', week: wk });
  await idle();
  // 101: v1 → changes → v2 → approved
  await call('/api/jobs', 'POST', { type: 'build', brand: 'northwind-apparel', target: '101', week: wk });
  await idle();
  await call('/api/emails/northwind-apparel/101/review', 'POST', { decision: 'changes', note: 'Swap rows 2 and 3' });
  await idle();
  await call('/api/emails/northwind-apparel/101/review', 'POST', { decision: 'approve' });
  await idle();
  // 102: built, waiting for review
  await call('/api/jobs', 'POST', { type: 'build', brand: 'northwind-apparel', target: '102', week: wk });
  await idle();
  // the client's Slack channel: a request, feedback in a thread, an approval
  await call('/api/connections/slack', 'PUT', { token: 'xoxb-test' });
  await call('/api/slack', 'PUT', { channels: [{ id: 'C0CLIENT1', name: 'client-email-design', brand: 'northwind-apparel' }], team: ['UTEAM01'] });
  await call('/api/slack/check', 'POST');
  // References: Klaviyo (stand-in), a private library and three saved pictures, read by the stand-in Claude
  await call('/api/connections/klaviyo', 'PUT', { token: 'pk_test' });
  await call('/api/refs/sources', 'POST', { kind: 'private', name: 'A private library', url: 'https://library.example' });
  await call('/api/refs/shots', 'POST', { files: [['welcome-series.png', '#d97757'], ['black-friday-sale.png', '#1a1a1a'], ['new-arrivals.png', '#2f7d74']].map(([name, c]) => ({ name, data: swatch(c) })) });
  await call('/api/refs/read', 'POST');
  await idle();
  // 104 stays ready to build, 103 stays blocked (missing info)
  await call('/api/requests', 'POST', { text: 'Which emails this week still need product photos?', brand: 'northwind-apparel' });
  await idle();
}

};
await main().catch((e) => {
  console.error(e.message);
  stop();
});
console.log(`\n  ✉  Demo studio: ${base}   (studio folder: ${studio})`);
console.log(`     Claude connector against it:  EMAIL_STUDIO_PORT=${port} node ${join(APP, 'server', 'mcp.mjs')}`);
console.log('     Ctrl+C to stop' + (keep ? ' (the demo studio is kept in build/.demo-studio)' : ' (the demo studio is deleted)') + '\n');
