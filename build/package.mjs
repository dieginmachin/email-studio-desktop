// Build the buyer's ZIP:  node build/package.mjs [--skip-tests]
// 1. leak check (private terms + anything that looks like a token) on src/   2. syntax + self-tests
// 3. dist/Email-Studio-v<version>/ with the app, the HTML guide, START-HERE, LICENSE, CHANGELOG   4. leak check on dist/   5. zip
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BUILD = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(BUILD, '..');
const SRC = join(ROOT, 'src');
const P = JSON.parse(readFileSync(join(BUILD, 'product.json'), 'utf8'));
const NAME = `Email-Studio-v${P.version}`;
const DIST = join(ROOT, 'dist');
const OUT = join(DIST, NAME);
const say = (s) => console.log(s);

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (['node_modules', '.runtime', 'studio', '.git'].includes(e.name)) continue;
      walk(p, out);
    } else out.push(p);
  }
  return out;
}
const TEXT = new Set(['.md', '.mjs', '.js', '.json', '.html', '.css', '.sh', '.ps1', '.bat', '.command', '.txt', '.svg', '']);

// ---- 1. leak check ----------------------------------------------------------------------------------------------------
const TOKEN_PATTERNS = [
  [/\b[12]\/\d{10,}:[0-9a-f]{20,}\b/, 'Asana token'],
  [/\bpk_\d+_[A-Z0-9]{20,}\b/, 'ClickUp token'],
  [/\bfigd_[A-Za-z0-9_-]{20,}\b/, 'Figma token'],
  [/\bsk-ant-[A-Za-z0-9_-]{20,}\b/, 'Anthropic key'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/, 'Monday token (JWT)'],
  [/\b(?:pk|sk)_[a-f0-9]{30,}\b/, 'Klaviyo-style key'],
];
function leakCheck(dir, label, files = null) {
  const termsFile = join(BUILD, 'private-terms.txt');
  const terms = existsSync(termsFile) ? readFileSync(termsFile, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')) : [];
  if (!terms.length) say('  ! build/private-terms.txt is missing or empty: only the token patterns are checked');
  const hits = [];
  for (const f of files || walk(dir)) {
    if (!TEXT.has(extname(f).toLowerCase())) continue;
    const text = readFileSync(f, 'utf8');
    const low = text.toLowerCase();
    for (const t of terms) if (low.includes(t.toLowerCase())) hits.push(`${relative(ROOT, f)}: private term "${t}"`);
    for (const [rx, what] of TOKEN_PATTERNS) if (rx.test(text)) hits.push(`${relative(ROOT, f)}: looks like a ${what}`);
  }
  if (hits.length) {
    say(`\n✗ Leak check failed on ${label}:\n${hits.map((h) => `  - ${h}`).join('\n')}\n`);
    process.exit(1);
  }
  say(`  ✓ leak check (${label}): no client terms, no tokens`);
}

say(`\nEmail Studio · packaging ${NAME}\n`);
leakCheck(SRC, 'src');
// The repository is public: everything git tracks is checked, not only what ships. Pictures can't be read for client
// names, so the only ones allowed are the app's own icons.
{
  let tracked = [];
  try { tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean); } catch {}
  if (tracked.length) {
    leakCheck(ROOT, 'every tracked file', tracked.map((f) => join(ROOT, f)).filter((f) => existsSync(f)));
    const pics = tracked.filter((f) => /\.(png|jpe?g|gif|webp|mp4|mov|pdf|zip|fig)$/i.test(f) && !f.startsWith('src/Email-Studio-App/app/gui/'));
    if (pics.length) {
      say(`\n✗ Pictures and binaries outside the app's own icons are tracked. They can show client work and can't be checked by text:\n${pics.map((f) => `  - ${f}`).join('\n')}\n`);
      process.exit(1);
    }
    say('  ✓ no pictures or binaries outside the app’s icons');
  } else say('  ! not a git checkout: only src/ and dist/ are checked');
}

// ---- 2. syntax + self-tests ------------------------------------------------------------------------------------------------
for (const f of walk(SRC).filter((f) => ['.mjs', '.js'].includes(extname(f)))) execFileSync(process.execPath, ['--check', f]);
execFileSync('bash', ['-n', join(SRC, 'Email-Studio-App', 'install.sh')]);
say('  ✓ syntax');
if (!process.argv.includes('--skip-tests')) {
  execFileSync(process.execPath, [join(BUILD, 'selftest.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, [join(BUILD, 'test-brief.mjs')], { stdio: 'inherit' });
}

// ---- 3. dist ----------------------------------------------------------------------------------------------------------------
rmSync(DIST, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const fill = (s) => s.replaceAll('{{SUPPORT}}', P.support).replaceAll('{{DATE}}', P.date).replaceAll('{{VERSION}}', P.version);

cpSync(join(SRC, 'Email-Studio-App'), join(OUT, 'Email-Studio-App'), {
  recursive: true,
  filter: (s) => !/(^|\/)(studio|\.runtime|node_modules)(\/|$)|install\.log$|\.DS_Store$|start-email-studio\.sh$|Start Email Studio\.(command|bat)$/.test(relative(SRC, s)),
});
writeFileSync(join(OUT, 'Email-Studio-App', 'app', 'VERSION'), `${P.version}\n`);
// PowerShell 5.1 reads scripts without a BOM as ANSI: give install.ps1 a UTF-8 BOM so its text shows right
const ps1 = join(OUT, 'Email-Studio-App', 'install.ps1');
writeFileSync(ps1, '﻿' + readFileSync(ps1, 'utf8').replace(/^﻿/, '').replace(/\r?\n/g, '\r\n'));
for (const f of ['install.sh', 'Install Email Studio.command']) chmodSync(join(OUT, 'Email-Studio-App', f), 0o755);
for (const f of ['LICENSE.txt', 'CHANGELOG.txt']) writeFileSync(join(OUT, f), fill(readFileSync(join(SRC, f), 'utf8')));
cpSync(join(SRC, 'guide'), join(OUT, 'Guide-Markdown'), { recursive: true });
// the same chapters inside the app, for the Help center (it reads app/guide wherever the app folder ends up)
mkdirSync(join(OUT, 'Email-Studio-App', 'app', 'guide'), { recursive: true });
for (const f of readdirSync(join(SRC, 'guide')).filter((f) => f.endsWith('.md'))) writeFileSync(join(OUT, 'Email-Studio-App', 'app', 'guide', f), fill(readFileSync(join(SRC, 'guide', f), 'utf8')));
// the studio brief, at the top of the folder: the format to give clients as their brief template
cpSync(join(SRC, 'Email-Studio-App', 'app', 'studio-template', 'briefs', 'STUDIO-BRIEF.md'), join(OUT, 'Studio-Brief-Template.md'));
// the brief vault: a studio brief per kind of email, with angles and blocks (the same files the app shows)
cpSync(join(SRC, 'Email-Studio-App', 'app', 'studio-template', 'briefs', 'vault'), join(OUT, 'Brief-Vault'), { recursive: true });

// ---- the HTML guide and START-HERE (a small Markdown renderer: headings, lists, tables, code, links) ---------------------------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s) => esc(s)
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
  .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2">$1</a>');
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
function md(src) {
  const lines = src.split('\n');
  const out = [];
  const toc = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith('```')) {
      const code = [];
      while (++i < lines.length && !lines[i].startsWith('```')) code.push(lines[i]);
      out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
    } else if (/^#{1,3} /.test(l)) {
      const n = l.match(/^#+/)[0].length;
      const text = l.slice(n + 1).trim();
      const id = slug(text);
      if (n === 1) toc.push({ id, text });
      out.push(`<h${n} id="${id}">${inline(text)}</h${n}>`);
    } else if (l.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
      i--;
      const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const [head, , ...body] = rows;
      out.push(`<table><thead><tr>${cells(head).map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
    } else if (/^\s*(?:[-*]|\d+\.) /.test(l)) {
      const ordered = /^\s*\d+\./.test(l);
      const items = [];
      while (i < lines.length && /^\s*(?:[-*]|\d+\.) /.test(lines[i])) {
        let item = lines[i].replace(/^\s*(?:[-*]|\d+\.) /, '');
        while (i + 1 < lines.length && /^\s{2,}\S/.test(lines[i + 1]) && !/^\s*(?:[-*]|\d+\.) /.test(lines[i + 1])) item += ' ' + lines[++i].trim();
        items.push(`<li>${inline(item)}</li>`);
        i++;
      }
      i--;
      out.push(ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`);
    } else if (l.trim()) {
      const para = [l];
      while (i + 1 < lines.length && lines[i + 1].trim() && !/^(#|\||```|\s*(?:[-*]|\d+\.) )/.test(lines[i + 1])) para.push(lines[++i]);
      out.push(`<p>${inline(para.join(' '))}</p>`);
    }
  }
  return { html: out.join('\n'), toc };
}
const page = (title, body, nav = '') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Figtree:wght@400;600;700&family=Instrument+Serif&family=JetBrains+Mono&display=swap" rel="stylesheet">
<style>
:root{--bg:#f5f7f6;--surface:#fff;--ink:#0e1511;--muted:#5b6660;--line:#dde4df;--accent:#1f6b45;--hi:#c8f169;color-scheme:light}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#0e1511;--surface:#151e19;--ink:#e9efe9;--muted:#95a39a;--line:#26322b;--accent:#c8f169;color-scheme:dark}}
:root[data-theme="dark"]{--bg:#0e1511;--surface:#151e19;--ink:#e9efe9;--muted:#95a39a;--line:#26322b;--accent:#c8f169;color-scheme:dark}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.65 Figtree,-apple-system,'Segoe UI',sans-serif}
.wrap{display:grid;grid-template-columns:250px minmax(0,760px);gap:56px;max-width:1120px;margin:0 auto;padding:48px 24px 100px}
nav{position:sticky;top:32px;align-self:start;font-size:14px}nav a{display:block;color:var(--muted);text-decoration:none;padding:5px 0}nav a:hover{color:var(--ink)}
nav .brand{font:400 26px 'Instrument Serif',serif;color:var(--ink);margin-bottom:18px}
h1{font:400 44px/1.1 'Instrument Serif',serif;margin:72px 0 16px;letter-spacing:-.01em}h1:first-child{margin-top:0}
h2{font:400 28px/1.2 'Instrument Serif',serif;margin:36px 0 10px}h3{font-size:16px;margin:24px 0 6px}
a{color:var(--accent)}code{font:13.5px 'JetBrains Mono',monospace;background:var(--surface);border:1px solid var(--line);border-radius:5px;padding:1px 5px}
pre{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:16px;overflow:auto}pre code{border:0;padding:0;background:none}
table{width:100%;border-collapse:collapse;font-size:14.5px;margin:12px 0 18px;display:block;overflow-x:auto}th,td{text-align:left;padding:9px 10px;border-bottom:1px solid var(--line);vertical-align:top}th{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
.hero{background:var(--ink);color:#e9efe9;border-radius:18px;padding:36px;margin-bottom:28px}.hero h1{color:#fff;margin:0 0 8px}.hero p{color:#b9c6bd;margin:0}.hero b{color:var(--hi)}
.steps{display:grid;gap:14px;margin:24px 0}.step{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:20px 22px}.step b.n{display:inline-grid;place-items:center;width:28px;height:28px;border-radius:50%;background:var(--hi);color:#0e1511;font:600 13px 'JetBrains Mono';margin-right:10px}
.wrap.solo{grid-template-columns:minmax(0,760px);justify-content:center}
.foot{color:var(--muted);font-size:13px;margin-top:40px;border-top:1px solid var(--line);padding-top:16px}
@media (max-width:860px){.wrap{grid-template-columns:1fr;gap:20px;padding:24px 16px 80px}nav{position:static}}
</style></head><body><div class="wrap${nav ? '' : ' solo'}">${nav}<main>${body}</main></div></body></html>
`;

const chapters = readdirSync(join(SRC, 'guide')).filter((f) => f.endsWith('.md')).sort();
const parts = chapters.map((f) => md(fill(readFileSync(join(SRC, 'guide', f), 'utf8'))));
const nav = `<nav><div class="brand">✉ Email Studio</div>${parts.flatMap((p) => p.toc).map((t) => `<a href="#${t.id}">${esc(t.text)}</a>`).join('')}<a href="START-HERE.html">← START-HERE</a></nav>`;
writeFileSync(join(OUT, 'Email-Studio-Guide.html'), page(`Email Studio · Guide v${P.version}`, parts.map((p) => p.html).join('\n') + `<p class="foot">Email Studio v${P.version} · © ${P.date.slice(0, 4)} ${P.publisher} · Support: ${P.support}</p>`, nav));

writeFileSync(join(OUT, 'START-HERE.html'), page('Email Studio · Start here', `
<div class="hero"><h1>Welcome to Email Studio</h1><p>Your week of emails, <b>built in Figma from the emails your brands already approved.</b> Three steps, about 15 minutes.</p></div>
<div class="steps">
<div class="step"><h3><b class="n">1</b>Install</h3><p>Move this folder somewhere permanent (for example your home folder, as <code>email-studio</code>). Open <code>Email-Studio-App</code> and double-click <strong>Install Email Studio.command</strong> (Mac) or <strong>Install Email Studio.bat</strong> (Windows). On Linux: <code>./install.sh</code>. No administrator password needed.</p><p><b>Mac says it can't verify the file?</b> Click <strong>Done</strong> (never Move to Trash), then <strong>System Settings → Privacy &amp; Security → Open Anyway</strong>. Once only.</p></div>
<div class="step"><h3><b class="n">2</b>Sign in to Claude, allow Figma</h3><p>The installer opens your browser twice: sign in to <strong>Claude</strong> (a Pro, Max or Team plan), then press <strong>Allow</strong> for <strong>Figma</strong> with the account that can edit your brands' files. You do both yourself; nothing ever sees your password.</p></div>
<div class="step"><h3><b class="n">3</b>Set up, then run your first week</h3><p>The Email Studio opens in your browser. A 5-minute setup connects your board (Asana, ClickUp or Monday, or skip it and add briefs by link or text) and your first brand, then learns the brand from its approved emails. Then: <strong>This week → Plan this week → Build → Review → Approve</strong>.</p></div>
</div>
<h2>What's in this folder</h2>
<table><thead><tr><th>File</th><th>What</th></tr></thead><tbody>
<tr><td><code>Email-Studio-App/</code></td><td>The app: installers, the local app, your studio (created on install)</td></tr>
<tr><td><code>Email-Studio-Guide.html</code></td><td>The full guide: how the studio thinks, the rules, automation, working by hand, troubleshooting</td></tr>
<tr><td><code>Guide-Markdown/</code></td><td>The same guide as Markdown files</td></tr>
<tr><td><code>Studio-Brief-Template.md</code></td><td>The brief format the studio reads perfectly: give it to clients as their brief template</td></tr>
<tr><td><code>Brief-Vault/</code></td><td>A studio brief for every kind of email (sales, launches, content, seasonal, flows, B2B…), each with copy angles and the blocks that work</td></tr>
<tr><td><code>CHANGELOG.txt</code> · <code>LICENSE.txt</code></td><td>What's new; your licence (one seat)</td></tr>
</tbody></table>
<h2>You'll need</h2>
<ul><li>macOS 13+, Windows 10/11 (64-bit) or Linux x86-64, about 800 MB free</li><li>A Claude Pro, Max or Team plan</li><li>Figma, with edit access to the brand's file of approved emails</li><li>Asana, ClickUp or Monday with the briefs (optional: briefs can also come from a Google Doc or pasted text)</li><li>Your email plugin in Figma (Emailify or similar) for links and export</li></ul>
<p class="foot">Email Studio v${P.version} · ${P.date} · © ${P.date.slice(0, 4)} ${P.publisher} · Support: <a href="mailto:${P.support}">${P.support}</a> · <a href="Email-Studio-Guide.html">Open the guide →</a></p>`));
say('  ✓ guide and START-HERE');

// ---- 4. leak check on what ships, 5. zip ----------------------------------------------------------------------------------
leakCheck(OUT, 'dist');
const zip = join(DIST, `${NAME}.zip`);
execFileSync('zip', ['-r', '-X', '-q', zip, NAME], { cwd: DIST });
const mb = (statSync(zip).size / 1048576).toFixed(2);
say(`  ✓ ${relative(ROOT, zip)} (${mb} MB, ${walk(OUT).length} files)\n`);
