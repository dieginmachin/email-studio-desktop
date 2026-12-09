#!/usr/bin/env node
// Every client comment about one email, in one place, oldest first. Free: no AI. Read-only: the studio never replies.
//
//   node tools/comments.mjs <brand> <emailId>     → brands/<brand>/emails/<id>/comments.json, and prints it
//
// Where it looks:
//   board   the task's comments AND their threaded replies (ClickUp), its updates and their replies (Monday) or the
//           task's comment stories (Asana), plus the
//           comments on tasks linked to it (ClickUp: e.g. the client's submission task), duplicates removed
//   figma   comments pinned on the email's frame or any layer inside it, every version (Figma token needed)
//   pasted  messages a person pasted in the app from Slack, email or a call (brands/<brand>/emails/<id>/pasted.json)
// Each comment: {source, at, by, text, thread?, resolved?, nodeId?, url?}. `checked` lists every channel read and
// `notChecked` every channel that couldn't be, with the reason: a review must show both.
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { brand, brandDir, main, print, readJson, token, writeJson } from './lib.mjs';

export async function collect(slug, id) {
  const b = brand(slug);
  const dir = join(brandDir(slug), 'emails', id);
  const out = { email: id, at: new Date().toISOString(), comments: [], checked: [], notChecked: [] };

  // 1 · the board
  const { boardFor, toolName } = await import('./pm-client.mjs');
  const tool = boardFor(b, id)?.tool;
  const boardName = toolName(tool);
  if (!tool) out.notChecked.push('Board: no board connected for this brand');
  else if (!token(tool)) out.notChecked.push(`${boardName} comments: no ${boardName} token (Settings → Connections)`);
  else {
    try {
      const { getComments, getTask } = await import('./pm-client.mjs');
      const [cs, task] = await Promise.all([getComments(b, id), getTask(b, id).catch(() => null)]);
      const seen = new Set();
      const push = (c, source, url, thread) => {
        const k = `${c.by}\u0000${c.at}\u0000${String(c.text).trim()}`;
        if (seen.has(k)) return;
        seen.add(k);
        out.comments.push({ source, at: c.at, by: c.by, text: c.text, ...(thread ? { thread } : {}), url });
      };
      const addAll = (list, source, url) => {
        for (const c of list) {
          push(c, source, url);
          for (const r of c.replies || []) push(r, source, url, c.text.slice(0, 80));
        }
      };
      addAll(cs, boardName, task?.url || null);
      out.checked.push(`${boardName} ${tool === 'monday' ? 'item updates + replies' : `task comments${tool === 'clickup' ? ' + threaded replies' : ''}`} (${cs.length})`);
      // the same email on another of the brand's boards (e.g. the client's Asana task): its comments count too
      const also = ((readJson(join(brandDir(slug), 'board.json'), { tasks: [] })?.tasks || []).find((x) => x.id === String(id))?.alsoIn) || [];
      for (const a of also) {
        try {
          const ac = await getComments(b, a.id);
          addAll(ac, `${toolName(a.tool)} · other board`, a.url || null);
          out.checked.push(`Same email on ${toolName(a.tool)} “${String(a.name || a.id).slice(0, 60)}” (${ac.length})`);
        } catch (e) {
          out.notChecked.push(`${toolName(a.tool)} task ${a.id}: ${e.message}`);
        }
      }
      for (const lid of task?.linked || []) {
        try {
          const [lc, lt] = await Promise.all([getComments(b, lid), getTask(b, lid).catch(() => null)]);
          addAll(lc, `${boardName} · linked task`, lt?.url || null);
          out.checked.push(`Linked task ${lt?.name ? `“${lt.name.slice(0, 60)}”` : lid} (${lc.length})`);
        } catch (e) {
          out.notChecked.push(`Linked task ${lid}: ${e.message}`);
        }
      }
    } catch (e) {
      out.notChecked.push(`${boardName} comments: ${e.message}`);
    }
  }

  // 2 · Figma, on this email's frames (every version the studio built)
  const build = readJson(join(dir, 'build.json'), {}) || {};
  const status = readJson(join(dir, 'status.json'), {}) || {};
  const fileKey = build.fileKey || b.figma?.fileKey;
  const frames = [...new Set([build.nodeId, status.nodeId, ...[].concat(build.previous || []).map((p) => p?.nodeId || p), ...(status.previousNodeIds || [])].filter(Boolean))];
  if (!fileKey || !frames.length) out.notChecked.push('Figma comments: the email has no frame yet');
  else if (!token('figma')) out.notChecked.push('Figma comments: no Figma token (Settings → Connections). Ask the client to repeat Figma comments on the task, or paste them in the app.');
  else {
    try {
      const fig = await import('./figma.mjs');
      const ids = new Set();
      for (const f of frames) {
        try {
          const d = await fig.dump(fileKey, f);
          for (const l of d.layers) ids.add(l.id);
        } catch {
          ids.add(f); // an older version may be gone: still match comments pinned on its id
        }
      }
      const all = await fig.comments(fileKey);
      const mine = all.filter((c) => c.nodeId && ids.has(c.nodeId));
      for (const c of mine) {
        const url = `https://www.figma.com/design/${fileKey}?node-id=${encodeURIComponent(c.nodeId.replace(':', '-'))}#${c.id}`;
        out.comments.push({ source: 'Figma', at: c.at, by: c.by, text: c.text, resolved: c.resolved, nodeId: c.nodeId, url });
        for (const r of c.replies) out.comments.push({ source: 'Figma', at: r.at, by: r.by, text: r.text, thread: c.text.slice(0, 80), resolved: c.resolved, nodeId: c.nodeId, url });
      }
      out.checked.push(`Figma comments on this email's frame${frames.length > 1 ? 's' : ''} (${mine.length} of ${all.length} in the file)`);
    } catch (e) {
      out.notChecked.push(`Figma comments: ${e.message}`);
    }
  }

  // 3 · pasted in the app (Slack, email, call notes)
  const pasted = readJson(join(dir, 'pasted.json'), []) || [];
  for (const p of pasted) out.comments.push({ source: p.source || 'Pasted', at: p.at, by: p.by || '?', text: p.text });
  out.checked.push(`Messages pasted in the app (${pasted.length})`);

  out.comments.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  writeJson(join(dir, 'comments.json'), out);
  return out;
}

// run as a command (realpath: the studio may sit behind a symlink, e.g. macOS /var → /private/var)
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(async () => {
    const [slug, id] = process.argv.slice(2);
    if (!slug || !id) throw new Error('Usage: node tools/comments.mjs <brand> <emailId>');
    return print(await collect(slug, id));
  });
}
