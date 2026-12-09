#!/usr/bin/env node
// Every asset the client gave for one email, pulled from the task by code (no AI) before anything is built:
// the task's attachments, the attachments of its linked tasks and of the same email on the brand's other boards
// (e.g. the client's Asana task), and images placed in the description or in a linked doc. Saved in
// brands/<brand>/emails/<id>/assets/ with assets/index.json: what each file is, where it came from, and anything that
// couldn't be downloaded. The maker uses these first: the client chose them.
//
//   node tools/assets.mjs <brand> <emailId>
import { copyFileSync, existsSync, mkdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { platform } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { brand, brandDir, main, print, readJson, token, writeJson } from './lib.mjs';

const AI = /(?<![a-z])(?:gemini|midjourney|dall[-·_\s]?e|firefly|ai[-_\s]?generated|generated[-_\s]image|stable[-_\s]?diffusion|flux)(?![a-z])/i;
const kindOf = (name, type) => {
  const ext = String(name).split('?')[0].match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() || '';
  if (/^image\//.test(type || '') || ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'avif', 'svg'].includes(ext)) return 'image';
  if (ext === 'pdf' || /pdf/.test(type || '')) return 'pdf';
  if (['doc', 'docx', 'rtf', 'odt', 'txt', 'md', 'pages'].includes(ext) || /word|text\//.test(type || '')) return 'doc';
  if (['mp4', 'mov', 'webm'].includes(ext) || /^video\//.test(type || '')) return 'video';
  if (['zip', 'psd', 'ai', 'fig', 'sketch', 'eps'].includes(ext)) return 'source file';
  return 'other';
};
const safe = (s) => String(s || 'file').replace(/[^\w.\- ()]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 90);
// images written straight into the brief: markdown ![alt](url) and bare image links
export function imagesIn(text) {
  const out = new Set();
  for (const m of String(text || '').matchAll(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g)) out.add(m[1]);
  for (const m of String(text || '').matchAll(/https?:\/\/[^\s)>\]"']+\.(?:jpe?g|png|gif|webp)(?:\?[^\s)>\]"']*)?/gi)) out.add(m[0]);
  return [...out];
}

async function download(url, { headers = {} } = {}) {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; EmailStudio/1.1; task assets)', ...headers }, redirect: 'follow', signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error('empty file');
  return { buf, type: res.headers.get('content-type') || '' };
}
// ClickUp's attachment links are signed for one use and expire: on a failure, ask the board for a fresh link and retry
async function downloadWithRetry(x, freshUrl) {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const url = attempt === 0 ? x.url : (await freshUrl().catch(() => null)) || x.url;
      const headers = x.host === 'clickup' && !/authz_token=/.test(url) && token('clickup') ? { authorization: token('clickup') } : {};
      return await download(url, { headers });
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
  throw last;
}

// a copy under Figma's 10 MB limit, made with the system's own tools (macOS sips; ImageMagick elsewhere when present)
function fitForFigma(dir, file) {
  const outName = file.replace(/\.[^.]+$/, '') + ' (for Figma).jpg';
  const src = join(dir, file);
  const dst = join(dir, outName);
  const tries = platform() === 'darwin' ? [['sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82', '-Z', '3000', src, '--out', dst]]] : [['magick', [src, '-resize', '3000x3000>', '-quality', '82', dst]], ['convert', [src, '-resize', '3000x3000>', '-quality', '82', dst]]];
  for (const [cmd, args] of tries) {
    try {
      execFileSync(cmd, args, { stdio: 'ignore', timeout: 60000 });
      if (statSync(dst).size < 9.5e6) return `assets/${outName}`;
    } catch {}
  }
  return null;
}

export async function collectAssets(slug, id, { task = null } = {}) {
  const b = brand(slug);
  const dir = join(brandDir(slug), 'emails', id, 'assets');
  mkdirSync(dir, { recursive: true });
  const pmc = await import('./pm-client.mjs');
  const t = task || (await pmc.getTask(b, id));
  const sources = [{ from: 'task', task: t }];
  const errors = [];
  // the same email elsewhere: linked tasks, and the brand's other boards (the last sync knows)
  const also = ((readJson(join(brandDir(slug), 'board.json'), { tasks: [] })?.tasks || []).find((x) => x.id === String(id))?.alsoIn) || [];
  for (const [label, ids] of [['linked task', t.linked || []], ['other board', also.map((a) => a.id)]]) {
    for (const lid of ids) {
      try {
        sources.push({ from: label, task: await pmc.getTask(b, lid) });
      } catch (e) {
        errors.push(`${label} ${lid}: ${e.message}`);
      }
    }
  }
  const items = [];
  for (const s of sources) {
    for (const a of s.task.attachments || []) items.push({ name: a.name, url: a.download || a.url, view: a.url, host: a.host, size: a.size, from: s.from, task: s.task.name || s.task.id, taskId: s.task.id, at: a.at, mimetype: a.mimetype });
    for (const u of imagesIn(s.task.notes)) items.push({ name: decodeURIComponent(u.split('?')[0].split('/').pop() || 'image'), url: u, view: u, host: 'link', from: `${s.from} · in the brief`, task: s.task.name || s.task.id });
  }
  // one file once: same name and size, or same link
  const seen = new Set();
  const unique = items.filter((x) => {
    const k = x.size ? `${x.name}|${x.size}` : x.url;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  // files a person added by hand (dropped in the app, or from another tool) stay, listed first
  const prev = readJson(join(dir, 'index.json'), null);
  const index = (prev?.assets || []).filter((x) => x.byHand && x.file && existsSync(join(dirname(dir), x.file)));
  let n = index.length;
  for (const x of unique) {
    n++;
    const entry = { n, name: x.name, from: x.from, task: x.task, at: x.at || null, kind: kindOf(x.name, x.mimetype), ai: AI.test(x.name), view: x.view };
    if (x.host && !['clickup', 'asana', 'monday', 'link'].includes(x.host)) {
      // a Google Drive or Dropbox attachment: a link to a file the studio can't sign in to
      index.push({ ...entry, file: null, error: `stored on ${x.host}: open the link and drop the file into this folder` });
      continue;
    }
    try {
      const fresh = async () => {
        if (!x.taskId) return null;
        const again = await pmc.getTask(b, x.taskId);
        return (again.attachments || []).find((a) => a.name === x.name)?.download || null;
      };
      const { buf, type } = await downloadWithRetry(x, fresh);
      const file = `${String(n).padStart(2, '0')} ${safe(x.name)}`;
      writeFileSync(join(dir, file), buf);
      const kind = kindOf(x.name, type || x.mimetype);
      const e2 = { ...entry, kind, file: `assets/${file}`, bytes: buf.length };
      // Figma takes images up to 10 MB: make a copy that fits (3000 px on the long side), keep the original
      if (kind === 'image' && buf.length > 9.5e6) e2.forFigma = fitForFigma(dir, file) || null;
      if (kind === 'image' && buf.length > 9.5e6 && !e2.forFigma) e2.note = 'over Figma’s 10 MB upload limit: resize it before uploading';
      index.push(e2);
    } catch (e) {
      index.push({ ...entry, file: null, error: e.message });
    }
  }
  // a lead's email: the pictures chosen on the lead's board (its website, products, Pomelli, what Claude found), each with
  // the page it came from, so the build can say where every picture on the email was found
  const card = readJson(join(brandDir(slug), 'emails', id, 'prospect.json'), null);
  const boardDir = card?.slug ? join(brandDir(slug), 'prospects', `${card.slug}.board`) : null;
  const board = boardDir ? readJson(join(boardDir, 'index.json'), null) : null;
  const USABLE = new Set(['site', 'product', 'about', 'logo', 'social', 'found', 'pomelli', 'generated', 'upload']);
  for (const x of (board?.items || []).filter((x) => x.pick && USABLE.has(x.kind) && x.file && existsSync(join(boardDir, x.file)))) {
    const file = `lead-${x.file}`;
    if (index.some((y) => y.file === `assets/${file}`)) continue;
    copyFileSync(join(boardDir, x.file), join(dir, file));
    n++;
    index.push({ n, name: x.title || x.file, from: 'lead board', board: x.kind, page: x.page || null, src: x.src || null, kind: 'image', ai: ['pomelli', 'generated'].includes(x.kind), file: `assets/${file}`, bytes: statSync(join(dir, file)).size });
  }
  const out = { at: new Date().toISOString(), email: id, saved: index.filter((x) => x.file).length, failed: index.filter((x) => !x.file).length, images: index.filter((x) => x.file && x.kind === 'image').length, ai: index.filter((x) => x.ai).map((x) => x.name), errors, assets: index };
  writeJson(join(dir, 'index.json'), out);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(async () => {
    const [slug, id] = process.argv.slice(2);
    if (!slug || !id) throw new Error('Usage: node tools/assets.mjs <brand> <emailId>');
    return print(await collectAssets(slug, id));
  });
}
