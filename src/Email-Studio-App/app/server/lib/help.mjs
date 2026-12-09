// The Help center: the guide served to the app, a search that costs nothing, and questions answered by Claude from the
// guide (no tools, no studio access: it only reads the text it is given). Answers stream over the 'help' event.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { platform, tmpdir } from 'node:os';
import { findClaude } from './claude.mjs';
import { APP_DIR, VERSION } from './paths.mjs';
import { loadSettings } from './store.mjs';

const uid = () => `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const IS_WIN = platform() === 'win32';
// in a download the guide is inside the app (app/guide); in the source it sits next to it
const GUIDE_DIRS = [join(APP_DIR, 'guide'), join(APP_DIR, '..', '..', 'guide'), join(APP_DIR, '..', '..', 'Guide-Markdown')];
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

let cache = null;
export function guide() {
  const dir = GUIDE_DIRS.find((d) => existsSync(d));
  if (!dir) return { chapters: [], version: VERSION };
  const files = readdirSync(dir).filter((f) => /^\d\d-.*\.md$/.test(f)).sort();
  const stamp = files.join('|') + dir;
  if (cache?.stamp === stamp && process.env.EMAIL_STUDIO_HELP_NOCACHE !== '1') return cache.data;
  const chapters = files.map((f) => {
    const md = readFileSync(join(dir, f), 'utf8').replaceAll('{{VERSION}}', VERSION).replaceAll('{{SUPPORT}}', 'the support address in START-HERE').replaceAll('{{DATE}}', '');
    const id = f.replace(/\.md$/, '');
    const title = (md.match(/^# (.+)$/m)?.[1] || id).replace(/\s*\(v[\d.]+\)\s*$/, '');
    // sections: every "## " heading, with the text under it (the part before the first one is the introduction)
    const sections = [];
    let cur = { id: 'intro', title: 'Introduction', lines: [] };
    for (const line of md.split('\n')) {
      if (/^# /.test(line)) continue;
      const m = line.match(/^## (.+)$/);
      if (m) { if (cur.lines.join('').trim()) sections.push(cur); cur = { id: slug(m[1]), title: m[1], lines: [] }; } else cur.lines.push(line);
    }
    if (cur.lines.join('').trim()) sections.push(cur);
    return { id, n: Number(id.slice(0, 2)), title, words: md.split(/\s+/).length, sections: sections.map((s) => ({ id: s.id, title: s.title, md: s.lines.join('\n').trim() })) };
  });
  cache = { stamp, data: { chapters, version: VERSION } };
  return cache.data;
}

// ---- which parts of the guide a question is about (plain code) --------------------------------------------------------------
const STOP = new Set('a an and are as at be by can do does for from how i in is it my of on or that the this to what when where which who why will with you your me we'.split(' '));
const words = (s) => String(s).toLowerCase().match(/[a-z0-9áéíóúñü]{2,}/g)?.filter((w) => !STOP.has(w)) || [];
export function findSections(q, max = 6) {
  const ws = [...new Set(words(q))];
  if (!ws.length) return [];
  const out = [];
  for (const c of guide().chapters) for (const s of c.sections) {
    const title = `${c.title} ${s.title}`.toLowerCase();
    const body = s.md.toLowerCase();
    let score = 0;
    for (const w of ws) {
      const stem = w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w;
      if (title.includes(stem)) score += 6;
      const hits = body.split(stem).length - 1;
      if (hits) score += Math.min(hits, 5) + 1;
    }
    if (score > 0) out.push({ chapter: c.id, chapterTitle: c.title, section: s.id, title: s.title, score, md: s.md });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, max);
}

// ---- ask Claude ---------------------------------------------------------------------------------------------------------------
let bus = null;
export function initHelp({ events }) { bus = events; }
const running = new Map();
const TOURS = ['around', 'references', 'remix', 'klaviyo', 'week', 'setup'];
const SCREENS = ['design', 'brands', 'references', 'settings', 'metrics', 'help'];

function askPrompt(q, page) {
  const g = guide();
  const picked = findSections(q, 7);
  let room = 26000;
  const parts = [];
  for (const s of picked) {
    const text = `### [[ch:${s.chapter}#${s.section}]] ${s.chapterTitle} › ${s.title}\n${s.md}`;
    if (text.length > room) continue;
    room -= text.length;
    parts.push(text);
  }
  return `You are the help desk inside the Email Studio app (v${g.version}). A person using the app asks a question. Answer ONLY from the guide extracts below.

How to answer:
- Their language. The answer first, in one or two sentences. Then numbered steps if there is something to do, with the exact names of buttons and pages in **bold**.
- At most 140 words. No preamble, no "according to the guide".
- After the answer, on its own line, list where it comes from as [[ch:<chapter-id>#<section-id>]] markers (the ids are in the extract headings), at most three.
- If one of these guided tours shows it on the real screen, add [[tour:<id>]] on its own line: around (the menu and where things are), references (the References page), remix (remix and presentations), klaviyo (connecting Klaviyo), week (brief to approved email), setup (doing the setup again).
- If a page of the app is where they should go, add [[go:<page>]]: ${SCREENS.join(', ')} (design is the Studio page).
- If the extracts do not answer it, say so in one sentence, name the closest chapter, and suggest asking the studio's own Claude chat (⌘K) when the question is about their own emails, brands or jobs. Never invent a button, a setting or a step.

The chapters of the guide: ${g.chapters.map((c) => `${c.id} "${c.title}"`).join(' · ')}
${page ? `The person is on the page: ${page}.\n` : ''}
Guide extracts:
${parts.join('\n\n') || '(nothing in the guide matches the words of the question)'}

Question: ${q}`;
}

export function askHelp({ q, page }) {
  const text = String(q || '').trim().slice(0, 600);
  if (text.length < 3) throw new Error('Ask a question first.');
  const bin = findClaude();
  if (!bin) throw new Error('Claude Code is not installed. Run the installer again.');
  const id = uid();
  const model = loadSettings().models?.help || 'haiku';
  const prompt = askPrompt(text, String(page || '').slice(0, 60));
  const emit = (data) => bus?.emit('help', { id, ...data });
  // No tools at all: the answer can only come from the text in the prompt. And a lean start: none of the person's own
  // connectors, plugins or hooks are loaded (they can add a few hundred thousand tokens and half a minute to a
  // two-second answer), and it runs outside the studio folder so the studio's own instructions stay out of it.
  const shell = bin.endsWith('.cmd');
  const base = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--tools', shell ? '""' : '', '--disable-slash-commands', '--model', model];
  const lean = ['--strict-mcp-config', '--setting-sources', 'project'];
  const run = (args, retry) => {
    const child = spawn(bin, args, { cwd: tmpdir(), windowsHide: true, shell, env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'email-studio-help', EMAIL_STUDIO_HELP: '1' } });
    running.set(id, child);
    let buf = '', live = '', stderr = '', error = null;
    const timer = setTimeout(() => { error = 'That took too long. Try again.'; stopHelp(id); }, 120000);
    child.stdout.on('data', (d) => {
      buf += d.toString();
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        let ev;
        try { ev = JSON.parse(line); } catch { continue; }
        if (ev.type === 'stream_event' && ev.event?.type === 'content_block_delta' && ev.event.delta?.type === 'text_delta') {
          live += ev.event.delta.text;
          emit({ kind: 'delta', text: ev.event.delta.text });
        } else if (ev.type === 'result') {
          if (ev.is_error) error = ev.result || 'Claude stopped.';
          else if (!live.trim() && typeof ev.result === 'string') live = ev.result;
        }
      }
    });
    child.stderr.on('data', (d) => (stderr += d.toString()));
    child.on('error', (e) => (stderr += String(e)));
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);
    child.on('close', (code) => {
      clearTimeout(timer);
      running.delete(id);
      // an older Claude Code that doesn't know the lean options: ask again the plain way
      if (retry && !live.trim() && !error && /unknown option|unknown argument/i.test(stderr)) return run(base, false);
      if (!live.trim() && !error) error = code === null || code === 143 ? 'Stopped.' : /usage limit|limit reached|429/i.test(stderr) ? 'Claude’s usage limit is reached. It resets soon; the guide below still answers.' : /not logged in|login|auth/i.test(stderr) ? 'Claude is not signed in: Settings → Connections → Sign in.' : stderr.trim().split('\n').slice(-1)[0] || 'Claude did not answer.';
      emit({ kind: 'done', text: live.trim(), error: live.trim() ? null : error });
    });
  };
  run([...base, ...lean], true);
  return { id, sections: findSections(text, 4).map(({ md, score, ...s }) => s), tours: TOURS };
}

export function stopHelp(id) {
  const child = running.get(id);
  if (!child) return { ok: false };
  if (IS_WIN) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  else child.kill('SIGTERM');
  return { ok: true };
}
