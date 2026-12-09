#!/usr/bin/env node
// Briefs that live in a linked doc. Many tasks hold only "Copy: <link to a ClickUp doc, Monday doc or Google Doc>": the doc IS the
// brief (copy, products, template, edits). Code opens it (no AI, the agents have no web access) and the doc's text is
// read as part of the brief everywhere: board sync, the week plan, the build, the copy check.
//
//   node tools/docs.mjs <brand> <taskId>      the task with its linked docs' text, and which docs could not be opened
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { realpathSync } from 'node:fs';
import { brand, brandDir, getJson, main, print, readJson, token, writeJson } from './lib.mjs';
import { withFitted } from './fitted.mjs';

const CLICKUP_DOC = /https?:\/\/app\.clickup\.com\/(\d+)\/(?:v\/dc|docs)\/([A-Za-z0-9-]+)(?:\/([A-Za-z0-9-]+))?/g;
const GOOGLE_DOC = /https?:\/\/docs\.google\.com\/document\/d\/([A-Za-z0-9_-]+)[^\s)\]>]*/g;
const MONDAY_DOC = /https?:\/\/[\w-]+\.monday\.com\/docs\/(\d+)/g;

export function docLinks(text) {
  const s = String(text || '');
  return [...new Set([...(s.match(CLICKUP_DOC) || []), ...(s.match(GOOGLE_DOC) || []), ...(s.match(MONDAY_DOC) || [])])];
}

// the text of one ClickUp doc page or Google Doc
export async function docText(url, { tok } = {}) {
  const g = url.match(/docs\.google\.com\/document\/d\/([A-Za-z0-9_-]+)/);
  if (g) {
    const res = await fetch(`https://docs.google.com/document/d/${g[1]}/export?format=txt`, { redirect: 'follow' });
    const text = await res.text();
    if (!res.ok || /<html/i.test(text.slice(0, 200))) throw new Error('this Google Doc is private: share it as "anyone with the link can view", or paste its text into the task');
    return { text: text.replace(/^﻿/, ''), method: 'google-doc export' };
  }
  const c = url.match(/app\.clickup\.com\/(\d+)\/(?:v\/dc|docs)\/([A-Za-z0-9-]+)(?:\/([A-Za-z0-9-]+))?/);
  if (c) {
    const t = tok ?? token('clickup');
    if (!t) throw new Error('no ClickUp token (Settings → Connections)');
    // the override exists for the app's self-test (a stand-in server); buyers never set it
    const base = `${process.env.EMAIL_STUDIO_CLICKUP_V3 || 'https://api.clickup.com/api/v3'}/workspaces/${c[1]}/docs/${c[2]}`;
    let pageId = c[3];
    if (!pageId) {
      const pages = await getJson(`${base}/pages?max_page_depth=-1`, { authorization: t });
      pageId = (Array.isArray(pages) ? pages : pages.pages || [])[0]?.id;
      if (!pageId) throw new Error('the doc has no pages');
    }
    const pg = await getJson(`${base}/pages/${pageId}?content_format=text/md`, { authorization: t });
    return { text: String(pg.content || ''), method: 'clickup-doc markdown', name: pg.name || null };
  }
  const md = url.match(/[\w-]+\.monday\.com\/docs\/(\d+)/);
  if (md) {
    if (!(tok ?? token('monday'))) throw new Error('no Monday token (Settings → Connections)');
    // the id in the link is the doc's object id; each block's content is JSON with the text in deltaFormat
    const { mondayQuery } = await import('./pm-client.mjs');
    const d = await mondayQuery('query ($ids: [ID!]) { docs(object_ids: $ids) { id name blocks(limit: 100) { type content } } }', { ids: [md[1]] }, tok);
    const doc = d.docs?.[0];
    if (!doc) throw new Error('this Monday doc was not found (or the token can’t see it)');
    const lines = (doc.blocks || []).map((bl) => {
      let c = bl.content;
      if (typeof c === 'string') try { c = JSON.parse(c); } catch { return c; }
      return (c?.deltaFormat || []).map((x) => (typeof x.insert === 'string' ? x.insert : '')).join('');
    });
    return { text: lines.join('\n'), method: 'monday-doc blocks', name: doc.name || null };
  }
  throw new Error('not a ClickUp doc, Monday doc or Google Doc link');
}

// the task with every linked doc's text appended to its notes. Cached per doc for `maxAgeMin` (board syncs); 0 = always fresh.
// A brief fitted to the studio brief (fitted.mjs) goes on top, unless `fitted: false` (the fit job reads the original).
export async function withDocs(task, slug, opts = {}) {
  const t = await withDocsOnly(task, slug, opts);
  return opts.fitted === false ? t : withFitted(t, slug);
}
async function withDocsOnly(task, slug, { maxAgeMin = 0, tok } = {}) {
  const links = docLinks(task.notes);
  if (!links.length) return { ...task, docs: [] };
  const cacheFile = join(brandDir(slug), 'docs-cache.json');
  const cache = readJson(cacheFile, {}) || {};
  const docs = [];
  let notes = task.notes || '';
  let dirty = false;
  for (const url of links) {
    const k = createHash('sha1').update(url).digest('hex').slice(0, 16);
    const hit = cache[k];
    let d;
    if (hit && maxAgeMin && Date.now() - Date.parse(hit.at) < maxAgeMin * 60000) d = hit;
    else {
      try {
        const r = await docText(url, { tok });
        d = { url, at: new Date().toISOString(), method: r.method, name: r.name || null, text: r.text };
      } catch (e) {
        d = { url, at: new Date().toISOString(), error: e.message };
      }
      cache[k] = d;
      dirty = true;
    }
    if (d.error) docs.push({ url, error: d.error });
    else {
      docs.push({ url, method: d.method, name: d.name, chars: d.text.length });
      notes += `\n\n--- Linked doc${d.name ? `: ${d.name}` : ''} (${url}) ---\n${d.text}`;
    }
  }
  if (dirty) writeJson(cacheFile, cache);
  return { ...task, notes, docs };
}

// run as a command (realpath: the studio may sit behind a symlink)
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(async () => {
    const [slug, id] = process.argv.slice(2);
    if (!slug || !id) throw new Error('Usage: node tools/docs.mjs <brand> <taskId>');
    const { getTask } = await import('./pm-client.mjs');
    const t = await withDocs(await getTask(brand(slug), id), slug);
    return print({ id: t.id, name: t.name, docs: t.docs, notes: t.notes });
  });
}
