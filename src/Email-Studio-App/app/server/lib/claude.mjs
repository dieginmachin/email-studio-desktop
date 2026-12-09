// Claude Code, driven headless. Every AI step is one `claude -p --output-format stream-json` run inside the studio,
// on the owner's own Claude plan. The prompt goes in on stdin; each streamed event is passed to onEvent for the live view.
import { execFile, spawn } from 'node:child_process';
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { homedir, platform, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

const IS_WIN = platform() === 'win32';
export const FIGMA_MCP_URL = 'https://mcp.figma.com/mcp';

export function findClaude() {
  if (process.env.EMAIL_STUDIO_CLAUDE) return process.env.EMAIL_STUDIO_CLAUDE; // tests use a stand-in
  const names = IS_WIN ? ['claude.exe', 'claude.cmd'] : ['claude'];
  const dirs = [...(process.env.PATH || '').split(delimiter), join(homedir(), '.local', 'bin'), join(homedir(), '.claude', 'local')];
  for (const d of dirs) for (const n of names) if (d && existsSync(join(d, n))) return join(d, n);
  return null;
}

function run(bin, args, { timeout = 30000, cwd } = {}) {
  return new Promise((res) => {
    execFile(bin, args, { timeout, cwd, windowsHide: true, shell: bin.endsWith('.cmd'), env: { ...process.env, NO_COLOR: '1' } }, (err, stdout, stderr) => res({ code: err ? err.code ?? 1 : 0, out: String(stdout || ''), err: String(stderr || '') }));
  });
}

export async function claudeStatus() {
  const bin = findClaude();
  if (!bin) return { installed: false, loggedIn: false };
  const [v, a] = await Promise.all([run(bin, ['--version'], { timeout: 15000 }), run(bin, ['auth', 'status', '--json'], { timeout: 20000 })]);
  let info = {};
  try {
    info = JSON.parse(a.out);
  } catch {}
  return {
    installed: true,
    version: v.out.trim().split(' ')[0] || null,
    loggedIn: !!info.loggedIn,
    authMethod: info.authMethod || null,
    subscriptionType: info.subscriptionType || null,
    apiKeyInEnv: !!process.env.ANTHROPIC_API_KEY,
  };
}

// Is the Figma MCP added to Claude Code, and signed in? (`claude mcp get figma` health-checks it; cached 20 s)
let figmaCache = { at: 0, value: null };
export async function figmaMcpStatus({ fresh = false } = {}) {
  if (!fresh && figmaCache.value && Date.now() - figmaCache.at < 20000) return figmaCache.value;
  const bin = findClaude();
  if (!bin) return { configured: false, connected: false, detail: 'Claude Code is not installed' };
  const r = await run(bin, ['mcp', 'get', 'figma'], { timeout: 45000, cwd: homedir() });
  const text = r.out + r.err;
  const value = /no mcp server found|not found/i.test(text) && !/URL:/i.test(text)
    ? { configured: false, connected: false, detail: 'not added yet' }
    : { configured: true, connected: /✔|connected/i.test(text) && !/needs auth|failed|✗/i.test(text), needsAuth: /needs auth/i.test(text), url: text.match(/URL:\s*(\S+)/)?.[1] || null, detail: (text.match(/Status:\s*(.+)/)?.[1] || '').trim() };
  figmaCache = { at: Date.now(), value };
  return value;
}

export async function addFigmaMcp() {
  const bin = findClaude();
  if (!bin) throw new Error('Claude Code is not installed. Run the installer again.');
  const st = await figmaMcpStatus({ fresh: true });
  if (st.configured) return st;
  const r = await run(bin, ['mcp', 'add', '--transport', 'http', '--scope', 'user', 'figma', FIGMA_MCP_URL], { cwd: homedir() });
  if (r.code !== 0) throw new Error(`Couldn't add the Figma connection: ${(r.err || r.out).trim().split('\n').pop()}`);
  return figmaMcpStatus({ fresh: true });
}

// Sign-ins need a real terminal (and the owner's own hands): open one with the command ready.
export function openTerminal(command, title = 'Email Studio') {
  const bin = findClaude();
  const cmd = command.replace(/^claude\b/, bin ? `"${bin}"` : 'claude');
  if (platform() === 'darwin') {
    const file = join(tmpdir(), `email-studio-${Date.now()}.command`);
    writeFileSync(file, `#!/bin/bash\nclear\necho "${title}"\necho\n${cmd}\necho\necho "Done. You can close this window and go back to the Email Studio."\n`, { mode: 0o755 });
    spawn('open', [file], { detached: true, stdio: 'ignore' }).unref();
    return true;
  }
  if (IS_WIN) {
    spawn('cmd.exe', ['/c', 'start', '"Email Studio"', 'powershell.exe', '-NoExit', '-Command', `& ${cmd}`], { detached: true, stdio: 'ignore', windowsHide: false }).unref();
    return true;
  }
  for (const term of ['x-terminal-emulator', 'gnome-terminal', 'konsole', 'xterm']) {
    try {
      const args = term === 'gnome-terminal' ? ['--', 'bash', '-lc', `${cmd}; exec bash`] : ['-e', `bash -lc '${cmd.replace(/'/g, "'\\''")}; exec bash'`];
      const p = spawn(term, args, { detached: true, stdio: 'ignore' });
      p.on('error', () => {});
      p.unref();
      return true;
    } catch {}
  }
  return false;
}

// ---- one agent step -------------------------------------------------------------------------------
const BASE = ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'TodoWrite', 'Bash'];
const BASH_OK = ['node tools/*', 'ls *', 'mkdir *', 'cat *', 'head *', 'wc *', 'git status', 'git diff *', 'git log *'];
const DENIED = ['Read(./secrets/**)', 'Read(./.env)', 'Read(./**/.env)', 'Edit(./tools/**)', 'Write(./tools/**)', 'Edit(./CLAUDE.md)', 'Bash(curl *)', 'Bash(wget *)', 'Bash(sudo *)', 'Bash(rm -rf *)', 'Bash(git push *)', 'WebFetch', 'WebSearch'];
export const FIGMA_TOOLS = ['mcp__figma'];

export function runClaude({ prompt, cwd, model, effort, schema, budgetUsd, timeoutMin = 30, figma = false, mcpConfig, resume = null, onEvent = () => {}, logFile, signal }) {
  const bin = findClaude();
  if (!bin) return Promise.resolve({ ok: false, error: 'Claude Code is not installed. Run the installer again.' });
  const tools = [...BASE, ...(figma ? ['ListMcpResourcesTool', 'ReadMcpResourceTool'] : [])];
  const allowed = [...BASE.filter((t) => t !== 'Bash'), ...BASH_OK.map((c) => `Bash(${c})`), ...(figma ? [...FIGMA_TOOLS, 'ListMcpResourcesTool', 'ReadMcpResourceTool'] : [])];
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits', '--tools', tools.join(','), '--allowedTools', ...allowed, '--disallowedTools', ...DENIED, '--disable-slash-commands', '--strict-mcp-config'];
  // only jobs that need Figma get the Figma MCP (the sign-in is reused from the owner's user-level `figma` server)
  if (figma && mcpConfig) args.push('--mcp-config', mcpConfig);
  if (model) args.push('--model', model);
  if (effort) args.push('--effort', effort);
  if (schema) args.push('--json-schema', JSON.stringify(schema));
  if (budgetUsd > 0) args.push('--max-budget-usd', String(budgetUsd));
  if (resume) args.push('--resume', resume);

  return new Promise((done) => {
    const started = Date.now();
    const env = { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'email-studio' };
    const child = spawn(bin, args, { cwd, windowsHide: true, shell: bin.endsWith('.cmd'), env });
    let final = null, buf = '', stderr = '';
    const log = (line) => logFile && appendFileSync(logFile, (line.length > 4000 ? `${line.slice(0, 4000)}… [+${line.length - 4000}]` : line) + '\n');
    log(`\n===== ${new Date().toISOString()} model=${model || 'default'} figma=${figma}\n${prompt}\n-----`);
    const kill = () => {
      if (child.exitCode !== null) return;
      if (IS_WIN) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
      else child.kill('SIGTERM');
    };
    const timer = setTimeout(() => {
      stderr += `\nStopped: the step ran longer than ${timeoutMin} minutes.`;
      kill();
    }, timeoutMin * 60000);
    signal?.addEventListener('abort', kill, { once: true });
    child.stdout.on('data', (d) => {
      buf += d.toString();
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        log(line);
        let ev;
        try {
          ev = JSON.parse(line);
        } catch {
          continue;
        }
        if (ev.type === 'result') final = ev;
        try {
          onEvent(ev);
        } catch {}
      }
    });
    child.stderr.on('data', (d) => (stderr += d.toString()));
    child.on('error', (e) => (stderr += String(e)));
    child.stdin.end(prompt);
    child.on('close', (code) => {
      clearTimeout(timer);
      const u = final?.usage || {};
      const out = {
        ok: !!final && !final.is_error && code === 0,
        result: final?.result ?? '',
        structured: final?.structured_output ?? null,
        sessionId: final?.session_id ?? null,
        durationMs: final?.duration_ms ?? Date.now() - started,
        costUsd: final?.total_cost_usd ?? 0,
        turns: final?.num_turns ?? 0,
        model: Object.entries(final?.modelUsage || {}).sort((a, b) => (b[1].costUSD || 0) - (a[1].costUSD || 0))[0]?.[0] || model || 'default',
        tokens: { input: u.input_tokens || 0, output: u.output_tokens || 0, cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0 },
        denials: (final?.permission_denials || []).map((d) => d.tool_name + (d.tool_input?.command ? `: ${d.tool_input.command}` : '')),
        limit: /usage limit|rate limit|limit reached|resets? (at )?\d|429|overloaded/i.test(`${final?.result || ''} ${stderr}`),
        error: null,
      };
      if (signal?.aborted) out.error = 'Stopped by you.';
      else if (!out.ok) out.error = (final?.is_error ? final.result || final.subtype : '') || stderr.trim().split('\n').slice(-4).join('\n') || `claude exited with code ${code}`;
      done(out);
    });
  });
}

// a short human line for what the agent is doing right now: plain words, never a command or a file path
const CMD = [[/upload\.mjs/, 'Uploading photos to Figma'], [/preflight/, 'Running the final checks'], [/copy\.mjs/, 'Checking the copy'], [/assets\.mjs/, 'Pulling the task’s files'], [/products?\.mjs/, 'Reading the products'], [/comments\.mjs/, 'Reading client comments'], [/figma\.mjs/, 'Reading the Figma file'], [/library|scan\.mjs/, 'Looking through the library'], [/sips|convert|magick/, 'Resizing photos'], [/board\.mjs|pm-client/, 'Reading the board']];
const FILES = [[/BRAND\.md$/, 'Reading the brand rules'], [/task\.json$|BRIEF\.md$/, 'Reading the brief'], [/SKILL\.md$|recipes/, 'Reading the build steps'], [/products\.json$/, 'Reading the products'], [/library\.json$|templates\.json$/, 'Looking through the library'], [/assets\/|index\.json$/, 'Looking at the task’s files'], [/pick\.json$|PLAN\.md$/, 'Reading the chosen design'], [/REVISIONS\.md$|decisions\.json$/, 'Reading past changes'], [/comments\.json$|pasted\.json$/, 'Reading client comments']];
const FIGMA = { use_figma: 'Working in Figma', get_screenshot: 'Looking at the email', upload_assets: 'Uploading photos to Figma', get_metadata: 'Reading the design', get_design_context: 'Reading the design', create_session: 'Opening the Figma file', search_design_system: 'Looking for components' };
const plain = (t) => String(t || '').replace(/(?:\/Users|~|\.\.?)\/[^\s"'`)]+/g, '').replace(/`[^`]*`/g, '').replace(/\s+/g, ' ').trim();
export function statusFromEvent(ev) {
  if (ev.type !== 'assistant') return null;
  for (const c of ev.message?.content || []) {
    if (c.type === 'tool_use') {
      const i = c.input || {};
      if (c.name === 'Bash') { const cmd = String(i.command || ''); return { tool: true, text: (CMD.find(([re]) => re.test(cmd)) || [, 'Working on the files'])[1] }; }
      if (['Read', 'Write', 'Edit'].includes(c.name)) {
        const f = String(i.file_path || '');
        if (c.name !== 'Read' && /build\.json$/.test(f)) return { tool: true, text: 'Writing the build notes' };
        if (c.name !== 'Read' && /(REPORT|DECISION|REVIEW)\.md$/.test(f)) return { tool: true, text: 'Writing the dossier' };
        const hit = FILES.find(([re]) => re.test(f));
        return { tool: true, text: hit ? hit[1] : c.name === 'Read' ? 'Reading notes' : 'Writing notes' };
      }
      if (c.name === 'ReadMcpResourceTool') return { tool: true, text: 'Reading the Figma guide' };
      if (c.name.startsWith('mcp__figma__')) {
        const k = c.name.replace(/^mcp__figma__/, '');
        const d = plain(i.description).slice(0, 60);
        return { tool: true, text: k === 'use_figma' && d ? `In Figma: ${d.charAt(0).toLowerCase()}${d.slice(1)}` : FIGMA[k] || 'Working in Figma' };
      }
      if (c.name === 'Glob' || c.name === 'Grep') return { tool: true, text: 'Looking through the files' };
      return { tool: true, text: 'Working' };
    }
    if (c.type === 'text' && c.text?.trim()) { const t = plain(c.text).split(/(?<=[.!?])\s/)[0].slice(0, 90); if (t) return { tool: false, text: t }; }
  }
  return null;
}
