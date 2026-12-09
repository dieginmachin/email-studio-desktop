#!/usr/bin/env node
// Email Studio connector for Claude (MCP over stdio, no dependencies).
// Lets any Claude chat (Claude Code, Claude Desktop) see what the studio is doing and act in it, through the same local
// API the app's own pages use. Nothing here reads tokens or secrets: it only talks to http://127.0.0.1:<port>.
//
// Registered once by the installer:  claude mcp add --scope user email-studio -- <node> ~/.email-studio/mcp.mjs
// The app copies the newest version of this file to ~/.email-studio/mcp.mjs every time it starts, so an update
// never needs a new registration.
import { existsSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

const HOME = process.env.EMAIL_STUDIO_HOME || join(homedir(), '.email-studio');
const PROTOCOL = '2025-06-18';

// ---- finding the studio ------------------------------------------------------------------------------------------------
function location() {
  try {
    return JSON.parse(readFileSync(join(HOME, 'location.json'), 'utf8'));
  } catch {
    return null;
  }
}
function studioDir() {
  return process.env.EMAIL_STUDIO_DIR || location()?.studio || null;
}
function portFile() {
  const s = studioDir();
  if (!s) return null;
  try {
    return JSON.parse(readFileSync(join(s, 'data', 'server.json'), 'utf8'));
  } catch {
    return null;
  }
}
async function base() {
  const ports = [Number(process.env.EMAIL_STUDIO_PORT) || 0, portFile()?.port || 0, 4545].filter(Boolean);
  for (const port of [...new Set(ports)]) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(1200) });
      const j = await r.json();
      if (j.app === 'email-studio') return { url: `http://127.0.0.1:${port}`, version: j.version };
    } catch {}
  }
  return null;
}
const NOT_RUNNING = 'The Email Studio app is not running. Call studio_start to open it (or ask the person to open "Start Email Studio").';

async function call(method, path, body) {
  const b = await base();
  if (!b) throw new Error(NOT_RUNNING);
  const r = await fetch(b.url + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-studio': '1' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  const text = await r.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  if (!r.ok) throw new Error(typeof data === 'object' && data?.error ? data.error : `HTTP ${r.status}: ${String(text).slice(0, 300)}`);
  return data;
}

// keep answers small enough to read: drop step logs, keep the last line of what a job is doing
const slimJob = (j) =>
  j && {
    id: j.id,
    type: j.type,
    title: j.title,
    brand: j.brand,
    target: j.target,
    status: j.status,
    batch: j.batch || undefined,
    createdAt: j.createdAt,
    startedAt: j.startedAt,
    endedAt: j.endedAt,
    now: (j.steps || []).slice(-1)[0]?.now || undefined,
    error: j.error || undefined,
    costUsd: j.costUsd || undefined,
  };
const enc = (s) => encodeURIComponent(String(s));

// ---- tools -------------------------------------------------------------------------------------------------------------
const S = (props, required = []) => ({ type: 'object', properties: props, required, additionalProperties: false });
const str = (description) => ({ type: 'string', description });

const TOOLS = [
  {
    name: 'studio_status',
    description: 'What the Email Studio is doing right now: whether it runs, the job running, the queue, batches, the scheduler, and the brands. Call this first.',
    inputSchema: S({}),
    run: async () => {
      const b = await base();
      if (!b) return { running: false, studio: studioDir(), hint: NOT_RUNNING };
      const [st, brands, batches] = await Promise.all([call('GET', '/api/state'), call('GET', '/api/brands'), call('GET', '/api/batches').catch(() => [])]);
      return {
        running: true,
        version: b.version,
        app: b.url.replace('127.0.0.1', 'localhost'),
        studio: studioDir(),
        current: slimJob(st.current),
        queue: (st.queue || []).map(slimJob),
        scheduler: st.scheduler,
        batches,
        brands: (brands || []).map((x) => ({ slug: x.slug, name: x.name, emails: x.emails, board: x.board, learnedAt: x.learnedAt, connected: x.connected })),
      };
    },
  },
  {
    name: 'studio_activity',
    description: 'Everything that happened in the app recently, newest last: the live feed (what each job did, in plain words) and finished jobs. Pass `since` (ISO time) to get only what is new.',
    inputSchema: S({ since: str('Only entries after this ISO time (optional).'), limit: { type: 'number', description: 'Max feed lines, default 60.' } }),
    run: async ({ since, limit = 60 }) => {
      const st = await call('GET', '/api/state');
      const after = (t) => !since || String(t || '') > since;
      return {
        now: new Date().toISOString(),
        feed: (st.feed || []).filter((f) => after(f.at || f.t || f.time)).slice(-limit),
        finished: (st.recent || []).filter((j) => after(j.endedAt || j.createdAt)).slice(0, 20).map(slimJob),
      };
    },
  },
  {
    name: 'studio_wait',
    description: 'Wait (up to `seconds`, max 300) until a job finishes or something new happens in the app, then return what happened. Use after starting a job instead of polling.',
    inputSchema: S({ job_id: str('Wait for this job to finish (optional).'), seconds: { type: 'number', description: 'Default 120, max 300.' } }),
    run: async ({ job_id, seconds = 120 }) => {
      const end = Date.now() + Math.min(300, Math.max(5, seconds)) * 1000;
      const start = new Date().toISOString();
      for (;;) {
        const st = await call('GET', '/api/state');
        if (job_id) {
          const j = [st.current, ...(st.queue || []), ...(st.recent || [])].find((x) => x && x.id === job_id);
          if (j && !['queued', 'running'].includes(j.status)) return { done: true, job: slimJob(j), result: j.result || undefined };
        } else {
          const fresh = (st.feed || []).filter((f) => String(f.at || f.t || f.time || '') > start);
          if (fresh.length) return { done: true, feed: fresh };
        }
        if (Date.now() > end) return { done: false, current: slimJob(st.current), queued: (st.queue || []).length };
        await new Promise((r) => setTimeout(r, 3000));
      }
    },
  },
  {
    name: 'studio_emails',
    description: 'The emails of a week (all brands, or one): brief readiness, state (queued, building, in review, approved…), versions and verdicts.',
    inputSchema: S({ brand: str('Brand slug (optional: every brand when left out).'), week: str('Any date in the week, YYYY-MM-DD (optional, default this week).') }),
    run: async ({ brand, week }) => {
      const slugs = brand ? [brand] : (await call('GET', '/api/brands')).map((b) => b.slug);
      const out = {};
      for (const s of slugs) out[s] = await call('GET', `/api/week?${new URLSearchParams({ brand: s, ...(week ? { week } : {}) })}`);
      return out;
    },
  },
  {
    name: 'studio_email',
    description: 'Everything about one email: its brief, status, versions, the copy check and review findings, decisions.',
    inputSchema: S({ brand: str('Brand slug.'), id: str('Email / task id.') }, ['brand', 'id']),
    run: async ({ brand, id }) => {
      const [files, brief] = await Promise.all([call('GET', `/api/emails/${enc(brand)}/${enc(id)}`), call('GET', `/api/brands/${enc(brand)}/briefs/${enc(id)}`).catch(() => null)]);
      return { ...files, brief };
    },
  },
  {
    name: 'studio_brand',
    description: "A brand's settings and its rule book (BRAND.md).",
    inputSchema: S({ brand: str('Brand slug.') }, ['brand']),
    run: ({ brand }) => call('GET', `/api/brands/${enc(brand)}`),
  },
  {
    name: 'studio_run',
    description:
      'Queue a job in the app, exactly like the buttons do. Types: build (one email), remix (new version; put the change in notes), review (copy check), approve (move to Approved in Figma), learn (learn a brand), plan (plan the week), fit (fit a brief to the studio brief), library, suggest, extract, ping. Builds, remixes, reviews, learn and plan use the person\'s Claude plan.',
    inputSchema: S(
      {
        type: { type: 'string', enum: ['build', 'remix', 'review', 'approve', 'learn', 'plan', 'fit', 'library', 'suggest', 'extract', 'ping'] },
        brand: str('Brand slug.'),
        target: str('Email / task id, for email jobs.'),
        week: str('Week, for plan.'),
        notes: str('What to change (remix) or extra instructions.'),
      },
      ['type'],
    ),
    run: async (a) => slimJob(await call('POST', '/api/jobs', { ...a, by: 'Claude' })),
  },
  {
    name: 'studio_send_changes',
    description: 'Request changes on a designed email (as the reviewer would): the studio makes the next version from this note.',
    inputSchema: S({ brand: str('Brand slug.'), id: str('Email id.'), note: str('The changes, in plain words.') }, ['brand', 'id', 'note']),
    run: ({ brand, id, note }) => call('POST', `/api/emails/${enc(brand)}/${enc(id)}/send-changes`, { note }),
  },
  {
    name: 'studio_request',
    description: "Send a free-form request to the studio's own agent (the app's Requests box), optionally for one brand. Returns the job; use studio_wait for its answer.",
    inputSchema: S({ text: str('The request.'), brand: str('Brand slug (optional).') }, ['text']),
    run: async ({ text, brand }) => slimJob(await call('POST', '/api/requests', { text, brand })),
  },
  {
    name: 'studio_batch',
    description: 'Batches of builds. action=list (default), create (emails: [{brand,id}], quality "quality"|"volume", window "overnight" optional), or pause|resume|stop|stop-after with id.',
    inputSchema: S({
      action: { type: 'string', enum: ['list', 'create', 'pause', 'resume', 'stop', 'stop-after'] },
      id: str('Batch id (for pause/resume/stop).'),
      name: str('Batch name (create).'),
      emails: { type: 'array', items: { type: 'object', properties: { brand: { type: 'string' }, id: { type: 'string' } }, required: ['brand', 'id'] } },
      quality: { type: 'string', enum: ['quality', 'volume'] },
      window: str('"overnight" to run only 22:00–07:00 (create).'),
    }),
    run: ({ action = 'list', id, ...rest }) => {
      if (action === 'list') return call('GET', '/api/batches');
      if (action === 'create') return call('POST', '/api/batches', { ...rest, by: 'Claude' });
      if (!id) throw new Error('Give the batch id.');
      return call('POST', `/api/batches/${enc(id)}/${action}`, {});
    },
  },
  {
    name: 'studio_slack',
    description:
      'Messages the studio caught in the watched Slack channels (client requests, feedback, approvals). action=inbox (default: the new ones; all=true for handled too), check (read the channels now), brief (turn a message into a brief: key, brand), feedback (attach it as client feedback on an email: key, brand, email), dismiss (key). The studio never posts to Slack.',
    inputSchema: S({
      action: { type: 'string', enum: ['inbox', 'check', 'brief', 'feedback', 'dismiss'] },
      key: str('The message key from the inbox (channel:ts).'),
      brand: str('Brand slug (brief, feedback).'),
      email: str('Email id (feedback).'),
      all: { type: 'boolean' },
    }),
    run: ({ action = 'inbox', key, brand, email, all }) => {
      if (action === 'inbox') return call('GET', `/api/slack/inbox${all ? '?all=1' : ''}`);
      if (action === 'check') return call('POST', '/api/slack/check', {});
      if (!key) throw new Error('Give the message key.');
      return call('POST', `/api/slack/inbox/${key}/${action}`, { brand, email });
    },
  },
  {
    name: 'studio_job',
    description: 'Cancel or retry a job by id.',
    inputSchema: S({ id: str('Job id.'), action: { type: 'string', enum: ['cancel', 'retry'] } }, ['id', 'action']),
    run: ({ id, action }) => call('POST', `/api/jobs/${enc(id)}/${action}`, {}),
  },
  {
    name: 'studio_sync',
    description: "Read the boards now (Asana / ClickUp / Monday) instead of waiting for the scheduler. Pass a brand to sync only that one.",
    inputSchema: S({ brand: str('Brand slug (optional).') }),
    run: ({ brand }) => (brand ? call('POST', `/api/brands/${enc(brand)}/sync`, {}) : call('POST', '/api/scheduler/run', {})),
  },
  {
    name: 'studio_organize',
    description:
      'Organize the studio the way the person wants: see which brand / client workspace holds which emails (grouped by prospect), make a new brand or client workspace, and move emails between them. Moving takes the email folder, its hand-added brief, its prospect brand card and its job history along; nothing is posted anywhere. Use dry_run first and say what will move before you move it, unless the person already said exactly what to move.',
    inputSchema: S(
      {
        action: { type: 'string', enum: ['show', 'create', 'move'] },
        name: str('create: the new brand or workspace name (e.g. "Agency Prospects").'),
        code: str('create: short code for frame names, e.g. (EM) (optional).'),
        prospects: { type: 'boolean', description: 'create: true for a workspace whose emails are for many prospect brands (each with its own brand card).' },
        agency: str('create: who pitches the prospects (e.g. the agency name) (optional).'),
        like: str('create: copy Figma file, frame and image settings from this brand slug (optional).'),
        rules: str('create: the rule book (BRAND.md) in markdown (optional).'),
        from: str('move: brand slug the emails are in now.'),
        to: str('move: brand slug to move them to.'),
        prospect: str('move: every email for this prospect (name, accents and case ignored).'),
        ids: { type: 'array', items: { type: 'string' }, description: 'move: these email ids.' },
        dry_run: { type: 'boolean', description: 'move: only say what would move.' },
      },
      ['action'],
    ),
    run: ({ action, dry_run, ...a }) => (action === 'show' ? call('GET', '/api/organize') : call('POST', '/api/organize', { action, ...a, dryRun: !!dry_run })),
  },
  {
    name: 'studio_api',
    description:
      'Any other call to the app\'s local API, for what the other tools do not cover. GET is always safe. Paths start with /api/ (e.g. GET /api/library, GET /api/reviews, GET /api/metrics, GET /api/settings, POST /api/brands/<b>/briefs {link|text}).',
    inputSchema: S({ method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE'] }, path: str('Starts with /api/.'), body: { type: 'object', description: 'JSON body (POST/PUT).' } }, ['method', 'path']),
    run: ({ method, path, body }) => {
      if (!String(path).startsWith('/api/') || path.startsWith('/api/events')) throw new Error('Path must start with /api/ (and not /api/events).');
      return call(method, path, method === 'GET' || method === 'DELETE' ? undefined : body || {});
    },
  },
  {
    name: 'studio_start',
    description: 'Open the Email Studio app if it is not running (in the background, no browser window unless open=true).',
    inputSchema: S({ open: { type: 'boolean', description: 'Also open it in the browser.' } }),
    run: async ({ open = false }) => {
      const b = await base();
      if (b) return { running: true, app: b.url.replace('127.0.0.1', 'localhost'), already: true };
      const app = location()?.app;
      const server = app && join(app, 'app', 'server', 'server.mjs');
      if (!server || !existsSync(server)) throw new Error('Could not find the Email Studio app on this computer. Ask the person to open "Start Email Studio".');
      const child = spawn(process.execPath, [server, '--background', ...(open ? [] : ['--no-open'])], { detached: true, stdio: 'ignore', cwd: app });
      child.unref();
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 500));
        const up = await base();
        if (up) return { running: true, app: up.url.replace('127.0.0.1', 'localhost'), version: up.version };
      }
      throw new Error('The app did not answer within 10 seconds. Ask the person to open "Start Email Studio" and look at its window.');
    },
  },
];

// ---- MCP over stdio (newline-delimited JSON-RPC) -----------------------------------------------------------------------
const VERSION = (() => {
  try {
    const app = location()?.app;
    return readFileSync(join(app, 'app', 'VERSION'), 'utf8').trim();
  } catch {
    return '0.0.0';
  }
})();
const INSTRUCTIONS =
  'The Email Studio app designs marketing emails in Figma from briefs on the person\'s boards. Start with studio_status. ' +
  'Use studio_activity to see what happened in the app, studio_run / studio_send_changes / studio_batch to act, and studio_wait after starting a job. ' +
  'Builds, remixes, reviews, learn and plan use the person\'s Claude plan: say what you will queue before queuing several. Approve moves a design to the client-facing Approved section: only when the person asked.';

const out = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
async function handle(msg) {
  const { id, method, params } = msg;
  if (id === undefined) return; // notifications (initialized, cancelled): nothing to answer
  try {
    if (method === 'initialize')
      return out({ jsonrpc: '2.0', id, result: { protocolVersion: params?.protocolVersion || PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'email-studio', version: VERSION }, instructions: INSTRUCTIONS } });
    if (method === 'ping') return out({ jsonrpc: '2.0', id, result: {} });
    if (method === 'tools/list') return out({ jsonrpc: '2.0', id, result: { tools: TOOLS.map(({ run, ...t }) => t) } });
    if (method === 'tools/call') {
      const t = TOOLS.find((x) => x.name === params?.name);
      if (!t) return out({ jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool ${params?.name}` } });
      try {
        const data = await t.run(params.arguments || {});
        return out({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 1) }] } });
      } catch (e) {
        return out({ jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: e.message }] } });
      }
    }
    return out({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  } catch (e) {
    return out({ jsonrpc: '2.0', id, error: { code: -32603, message: e.message } });
  }
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    try {
      handle(JSON.parse(line));
    } catch {
      out({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    }
  }
});
process.stdin.on('end', () => process.exit(0));
