#!/usr/bin/env node
// Send photos to Figma. The Figma MCP tool upload_assets answers with one upload link per image
// (https://mcp.figma.com/mcp/upload/<id>/submit?…) and expects each file POSTed to it as a form field "file". Agents may
// not run curl, so this does that POST, and only to Figma's upload links.
//
//   node tools/upload.mjs "<file>" "<upload link>" ["<file>" "<upload link>" …]
import { readFileSync, realpathSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { main, print } from './lib.mjs';

const TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp' };
// the override exists for the app's self-test (a stand-in server); buyers never set it
const ALLOWED = process.env.EMAIL_STUDIO_FIGMA_UPLOAD || 'https://mcp.figma.com/mcp/upload/';

export async function uploadOne(file, url) {
  if (!String(url).startsWith(ALLOWED)) throw new Error(`Not a Figma upload link: ${String(url).slice(0, 60)}`);
  const buf = readFileSync(file);
  if (buf.length > 10 * 1024 * 1024) throw new Error(`${basename(file)} is over Figma's 10 MB limit: use its "(for Figma)" copy`);
  const form = new FormData();
  form.append('file', new Blob([buf], { type: TYPES[extname(file).toLowerCase()] || 'application/octet-stream' }), basename(file));
  const res = await fetch(url, { method: 'POST', body: form, signal: AbortSignal.timeout(120000) });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text.slice(0, 500); }
  if (!res.ok) throw new Error(`Figma said HTTP ${res.status}: ${typeof body === 'string' ? body : JSON.stringify(body).slice(0, 300)}`);
  return body;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(async () => {
    const a = process.argv.slice(2);
    if (!a.length || a.length % 2) throw new Error('Usage: node tools/upload.mjs "<file>" "<upload link>" [more pairs]');
    const out = [];
    for (let i = 0; i < a.length; i += 2) {
      try {
        out.push({ file: a[i], ok: true, figma: await uploadOne(a[i], a[i + 1]) });
      } catch (e) {
        out.push({ file: a[i], ok: false, error: e.message });
      }
    }
    print(out);
    if (out.some((x) => !x.ok)) process.exitCode = 1;
  });
}
