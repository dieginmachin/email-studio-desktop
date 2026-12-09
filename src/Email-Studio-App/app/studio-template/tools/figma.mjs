#!/usr/bin/env node
// Read-only Figma (REST API, the owner's personal access token). Free: no AI, no MCP.
// Writing to Figma (cloning rows, swapping copy and photos) is done by the agents with the Figma MCP.
//
//   node tools/figma.mjs pages <brand> [--file KEY]             the file's pages
//   node tools/figma.mjs frames <brand> [--page ID] [--file KEY] email frames on a page (inside sections too)
//   node tools/figma.mjs dump <brand> <nodeId> [--file KEY]     every layer of one email: type, name, text, font, image
//   node tools/figma.mjs thumbs <brand> <nodeId,...> [--file KEY] [--scale 0.5]   saves PNGs to brands/<brand>/thumbs/
import { realpathSync } from 'node:fs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { args, brand, brandDir, getJson, main, print, token } from './lib.mjs';

// the override exists for the app's self-test (a stand-in server); buyers never set it
const API = process.env.EMAIL_STUDIO_FIGMA_API || 'https://api.figma.com/v1';

export function parseFigmaUrl(url) {
  const m = String(url || '').match(/figma\.com\/(?:design|file|proto)\/([A-Za-z0-9]+)(?:\/branch\/([A-Za-z0-9]+))?/);
  if (!m) return null;
  const node = new URL(url).searchParams.get('node-id');
  return { fileKey: m[2] || m[1], nodeId: node ? node.replace('-', ':') : null };
}

function need(tok) {
  const t = tok ?? token('figma');
  if (!t) throw new Error('No Figma token: thumbnails and the free checks are off. Add one in Settings → Connections, or use the Figma MCP tools.');
  return t;
}
const fig = (path, tok) => getJson(`${API}${path}`, { 'x-figma-token': need(tok) }, { timeoutMs: 60000 });

export async function me(tok) {
  const r = await fig('/me', tok);
  return { name: r.handle, email: r.email };
}

export async function pages(fileKey, tok) {
  const r = await fig(`/files/${fileKey}?depth=1`, tok);
  return { name: r.name, pages: r.document.children.map((p) => ({ id: p.id, name: p.name })) };
}

// top-level frames of a page, looking inside sections (one or two levels)
export async function frames(fileKey, pageId, tok) {
  const r = await fig(`/files/${fileKey}/nodes?ids=${encodeURIComponent(pageId)}&depth=3`, tok);
  const page = r.nodes[pageId]?.document;
  if (!page) throw new Error(`Page ${pageId} not found in file ${fileKey}.`);
  const out = [];
  const walk = (n, section) => {
    for (const c of n.children || []) {
      if (c.type === 'SECTION') walk(c, section ? `${section} / ${c.name}` : c.name);
      else if (c.type === 'FRAME' || c.type === 'COMPONENT' || c.type === 'INSTANCE') {
        const bb = c.absoluteBoundingBox || {};
        out.push({ id: c.id, name: c.name, width: Math.round(bb.width || 0), height: Math.round(bb.height || 0), section: section || null, rows: (c.children || []).length });
      }
    }
  };
  walk(page, null);
  return out;
}

// what one node is (type, name, size, its page), without its subtree
export async function nodeInfo(fileKey, nodeId, tok) {
  const r = await fig(`/files/${fileKey}/nodes?ids=${encodeURIComponent(nodeId)}&depth=1`, tok);
  const d = r.nodes?.[nodeId]?.document;
  if (!d) throw new Error(`Nothing at ${nodeId} in that file (moved or deleted?).`);
  const bb = d.absoluteBoundingBox || {};
  // its page: the file's pages list the top-level children; one call at depth 2 finds which holds it
  let pageId = null, pageName = null;
  try {
    const f = await fig(`/files/${fileKey}?depth=4`, tok);
    const has = (n) => (n.children || []).some((c) => c.id === nodeId || has(c));
    for (const p of f.document.children) if (has(p)) { pageId = p.id; pageName = p.name; }
  } catch {}
  return { id: d.id, type: d.type, name: d.name, width: Math.round(bb.width || 0), height: Math.round(bb.height || 0), rows: (d.children || []).length, pageId, pageName };
}

// every layer of one node, flattened, with what preflight needs
export async function dump(fileKey, nodeId, tok) {
  const r = await fig(`/files/${fileKey}/nodes?ids=${encodeURIComponent(nodeId)}`, tok);
  const root = r.nodes[nodeId]?.document;
  if (!root) throw new Error(`Node ${nodeId} not found in file ${fileKey}.`);
  const layers = [];
  const walk = (n, depth, path, hidden) => {
    const isHidden = hidden || n.visible === false;
    const images = (n.fills || []).filter((f) => f.type === 'IMAGE' && f.visible !== false).map((f) => f.imageRef);
    layers.push({
      id: n.id,
      depth,
      type: n.type,
      name: n.name,
      path,
      hidden: isHidden,
      text: n.type === 'TEXT' ? n.characters : undefined,
      font: n.type === 'TEXT' ? [n.style?.fontFamily, n.style?.fontWeight, n.style?.fontSize].filter(Boolean).join(' ') : undefined,
      fontFamily: n.type === 'TEXT' ? n.style?.fontFamily : undefined,
      fontsUsed: n.type === 'TEXT' ? [...new Set([n.style?.fontFamily, ...Object.values(n.styleOverrideTable || {}).map((s) => s.fontFamily)].filter(Boolean))] : undefined,
      images: images.length ? images : undefined,
      height: Math.round(n.absoluteBoundingBox?.height || 0) || undefined,
    });
    for (const c of n.children || []) walk(c, depth + 1, `${path} / ${c.name}`, isHidden);
  };
  walk(root, 0, root.name, false);
  return { id: root.id, name: root.name, layers };
}

// one node with its whole subtree (the copy check reads every text of the email from it)
export async function node(fileKey, nodeId, tok) {
  const r = await fig(`/files/${fileKey}/nodes?ids=${encodeURIComponent(nodeId)}`, tok);
  const root = r.nodes[nodeId]?.document;
  if (!root) throw new Error(`Node ${nodeId} not found in file ${fileKey}.`);
  return root;
}

// comments on the file, threaded: [{id, at, by, text, nodeId, resolved, replies:[...]}]. Read-only: the studio never comments.
export async function comments(fileKey, tok) {
  const r = await fig(`/files/${fileKey}/comments`, tok);
  const all = (r.comments || []).map((c) => ({ id: c.id, parent: c.parent_id || null, at: c.created_at, by: c.user?.handle || '?', text: c.message || '', nodeId: c.client_meta?.node_id || null, resolved: !!c.resolved_at }));
  const top = all.filter((c) => !c.parent).map((c) => ({ ...c, replies: [] }));
  const byId = Object.fromEntries(top.map((c) => [c.id, c]));
  for (const c of all.filter((x) => x.parent)) byId[c.parent]?.replies.push(c);
  for (const c of top) c.replies.sort((a, b) => a.at.localeCompare(b.at));
  return top.sort((a, b) => a.at.localeCompare(b.at));
}

export async function thumbs(slug, fileKey, ids, { scale = 0.5, tok } = {}) {
  const r = await fig(`/images/${fileKey}?ids=${encodeURIComponent(ids.join(','))}&format=png&scale=${scale}`, tok);
  const dir = join(brandDir(slug), 'thumbs');
  mkdirSync(dir, { recursive: true });
  const saved = {};
  for (const [id, url] of Object.entries(r.images || {})) {
    if (!url) continue;
    const res = await fetch(url);
    if (!res.ok) continue;
    const file = join(dir, `${id.replace(/[^0-9A-Za-z-]/g, '-')}.png`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    saved[id] = file;
  }
  return saved;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(async () => {
    const a = args();
    const [cmd, slug, node] = a._;
    if (!cmd || !slug) throw new Error('Usage: node tools/figma.mjs pages|frames|dump|thumbs <brand> [nodeId] [--file KEY] [--page ID]');
    const b = brand(slug);
    const key = a.file || b.figma?.fileKey;
    if (!key) throw new Error(`Brand ${slug} has no Figma file yet (Brands → ${b.name} → Figma).`);
    if (cmd === 'pages') return print(await pages(key));
    if (cmd === 'frames') return print(await frames(key, a.page || b.figma?.brandPageId));
    if (cmd === 'dump') return print(await dump(key, node));
    if (cmd === 'thumbs') return print(await thumbs(slug, key, String(node).split(','), { scale: Number(a.scale) || 0.5 }));
    throw new Error(`Unknown command "${cmd}".`);
  });
}
