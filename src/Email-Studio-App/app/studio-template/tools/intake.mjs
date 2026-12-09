#!/usr/bin/env node
// Add briefs to a brand without (or next to) a connected board. No AI. One box takes whatever the person has:
//   a board link (ClickUp list, Asana project, Monday board)  → connected as one of the brand's boards
//   a task link (ClickUp, Asana, Monday)                      → that one task, kept in sync
//   a doc link (Google Doc, ClickUp doc, Monday doc)          → the doc is the brief (or a whole plan of emails)
//   pasted text                                               → the text is the brief (or a whole plan of emails)
// Briefs added this way live in brands/<brand>/briefs-by-hand.json and show up on the board like any other.
//
//   node tools/intake.mjs add <brand> <link or text…>     add one link, or text (use quotes)
//   node tools/intake.mjs list <brand>                    briefs added by hand
//   node tools/intake.mjs remove <brand> <id>
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { args, brand, brandDir, main, print, readJson, token, writeJson } from './lib.mjs';
import { boardPm, parsePmLink } from './pmlinks.mjs';
import { docLinks, docText } from './docs.mjs';
import { getTask, toolName } from './pm-client.mjs';
import { parseBrief } from './brief.mjs';
import { dropFitted } from './fitted.mjs';

const FILE = (slug) => join(brandDir(slug), 'briefs-by-hand.json');
const load = (slug) => {
  const all = readJson(FILE(slug), []) || [];
  return Array.isArray(all) ? all : [];
};
const save = (slug, all) => writeJson(FILE(slug), all);
const idOf = (s) => `h-${createHash('sha1').update(String(s)).digest('hex').slice(0, 10)}`;
// how many emails a text holds: more than one subject line, or several "Email 1 / Email 2" headings, is a plan
export function emailsIn(text) {
  const s = String(text || '');
  const subjects = (s.match(/^\s*(?:[-*•]\s+)?(?:\*\*|#+\s*)?(?:subject(?:\s*line)?|SL|asunto|onderwerp(?:regel)?|emne(?:linje)?)\s*(?:\*\*)?\s*[:\-–—]/gim) || []).length;
  const heads = (s.match(/^\s*#{1,3}\s*(?:email|e-mail|mail|correo)\s*\d+\b/gim) || []).length;
  return Math.max(subjects, heads, 1);
}
// a short name for a brief: the doc's name, its "Email:" line, its subject, or its first line
function nameFor(text, fallback) {
  const s = String(text || '');
  const pick = (rx) => (s.match(rx)?.[1] || '').replace(/\*\*/g, '').trim();
  return (pick(/^\s*(?:email|campaign|campaña|campagne)\s*:\s*(.+)$/im) || pick(/^\s*#\s+(.+)$/m) || parseBrief({ notes: s }).subject || fallback || s.split('\n').find((l) => l.trim())?.trim() || 'Brief').slice(0, 90);
}
const entry = (fields) => ({ attachments: [], status: '', fields: {}, addedAt: new Date().toISOString(), ...fields });

// add whatever was pasted. Returns { kind, added: [ids], connected?, message, plan? }
export async function addBrief(slug, { link, text, name } = {}) {
  const b = brand(slug);
  const raw = String(link || '').trim();
  const all = load(slug);
  // pasted text (no link, or more than a link)
  if (!raw && String(text || '').trim()) {
    const body = String(text).trim();
    const id = idOf(`${slug}:${body}`);
    if (all.some((x) => x.id === id)) return { kind: 'text', added: [], message: 'This text is already on the board.' };
    const p = parseBrief({ notes: body });
    const n = emailsIn(body);
    // a plan is named by its first line ("Holiday campaign plan"), not by its first email's subject
    const firstLine = body.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '').trim().slice(0, 90);
    all.push(entry({ id, name: name || (n > 1 && firstLine ? firstLine : nameFor(body, null)), notes: body, due: p.sendDate || null, url: null, tool: 'text', source: { kind: 'text' }, plan: n > 1 ? n : undefined }));
    save(slug, all);
    return { kind: 'text', added: [id], plan: n > 1 ? n : 0, message: n > 1 ? `Added. It looks like a plan of ${n} emails: fit it to split it into one brief per email.` : 'Added to the board.' };
  }
  if (!raw) throw new Error('Paste a link (board, task or doc) or the brief’s text.');
  // a doc
  if (docLinks(raw).length) {
    const url = docLinks(raw)[0];
    const d = await docText(url).catch((e) => {
      throw new Error(`Couldn’t open the doc: ${e.message}`);
    });
    const id = idOf(`${slug}:${url}`);
    const docName = d.name || nameFor(d.text, null);
    const p = parseBrief({ notes: `x\n\n--- Linked doc: ${docName} (${url}) ---\n${d.text}` });
    const n = emailsIn(d.text);
    const rec = entry({ id, name: name || docName, notes: `Brief: ${url}`, due: p.sendDate || null, url, tool: 'doc', source: { kind: 'doc', url }, plan: n > 1 ? n : undefined });
    const i = all.findIndex((x) => x.id === id);
    if (i >= 0) all[i] = { ...all[i], ...rec, addedAt: all[i].addedAt };
    else all.push(rec);
    save(slug, all);
    return { kind: 'doc', added: [id], plan: n > 1 ? n : 0, message: n > 1 ? `Doc added. It holds about ${n} emails: fit it to split it into one brief per email.` : `Doc added${docName ? `: ${docName}` : ''}.` };
  }
  // a board or a task
  const p = parsePmLink(raw);
  if (!p.tool) throw new Error('That’s not a board, task or doc link the studio can read. Paste the brief’s text instead.');
  if (!token(p.tool)) throw new Error(`To read ${toolName(p.tool)} links, add your ${toolName(p.tool)} token in Settings → Connections first. Or open the task and paste its text here.`);
  if (p.kind === 'board') {
    const next = boardPm(p);
    const pm = b.pm || {};
    const same = (x) => x?.tool === next.tool && (x.asana?.projectGid || x.clickup?.listId || x.monday?.boardId) === (next.asana?.projectGid || next.clickup?.listId || next.monday?.boardId);
    if (same(pm) || (pm.sources || []).some(same)) return { kind: 'board', added: [], connected: false, message: 'This board is already connected.' };
    const updated = pm.tool ? { ...b, pm: { ...pm, sources: [...(pm.sources || []), next] } } : { ...b, pm: { ...next, sources: [], nameFilter: pm.nameFilter || '' } };
    writeJson(join(brandDir(slug), 'brand.json'), updated);
    return { kind: 'board', added: [], connected: true, message: `${toolName(p.tool)} board connected. Every brief on it now shows up here. Set which status means “ready” in Brands → Edit.` };
  }
  // one task: read it now (and again on every sync), so its name and date are right
  const view = { ...b, slug, pm: boardPm(p) };
  const t = await getTask({ ...view, slug: '_intake' }, p.id).catch((e) => {
    throw new Error(`Couldn’t read the task: ${e.message}`);
  });
  const id = String(t.id || p.id);
  const rec = entry({ id, name: name || t.name, notes: t.notes || '', due: t.due || null, url: t.url || raw, tool: p.tool, status: t.status || t.section || '', fields: t.fields || {}, attachments: t.attachments || [], source: { kind: 'task', url: raw, tool: p.tool, id: p.id } });
  const i = all.findIndex((x) => x.id === id);
  if (i >= 0) all[i] = { ...all[i], ...rec, addedAt: all[i].addedAt };
  else all.push(rec);
  save(slug, all);
  return { kind: 'task', added: [id], message: `Task added: ${t.name}.` };
}

// briefs whose source is a task or a doc are read again (cheap, no AI): the client may have changed them
export async function refreshByHand(slug) {
  const all = load(slug);
  let dirty = false;
  for (const x of all) {
    if (x.source?.kind !== 'task' || !token(x.source.tool)) continue;
    try {
      const t = await getTask({ ...brand(slug), slug: '_intake', pm: boardPm({ tool: x.source.tool, kind: 'task', id: x.source.id }) }, x.source.id);
      Object.assign(x, { name: t.name || x.name, notes: t.notes || '', due: t.due || x.due, status: t.status || t.section || '', fields: t.fields || {}, attachments: t.attachments || [], error: undefined });
    } catch (e) {
      x.error = e.message;
    }
    dirty = true;
  }
  if (dirty) save(slug, all);
  return all;
}

// a pasted brief is named by its first line until it's fitted: then by the fitted brief's name ("Welcome 1")
export function renameFromFit(slug, id, name) {
  const all = load(slug);
  const x = all.find((y) => String(y.id) === String(id));
  if (!x || !name || x.source?.kind !== 'text' || x.renamed) return false;
  Object.assign(x, { name: String(name).slice(0, 90), renamed: true });
  save(slug, all);
  return true;
}

// a brief that lives only in the studio (pasted, or split from a plan) is edited in the app. What's saved becomes the
// brief; a fitted version is dropped, since the person edited the studio brief itself.
export function getBrief(slug, id) {
  return load(slug).find((x) => String(x.id) === String(id)) || null;
}
export function editBrief(slug, id, notes) {
  const all = load(slug);
  const x = all.find((y) => String(y.id) === String(id));
  if (!x) throw new Error('No brief with that id was added by hand.');
  if (!['text', 'split'].includes(x.source?.kind)) throw new Error('This brief comes from a task or a doc: edit it there, then Read it again.');
  const body = String(notes || '').trim();
  if (!body) throw new Error('The brief is empty.');
  Object.assign(x, { notes: body, due: parseBrief({ notes: body }).sendDate || x.due || null, editedAt: new Date().toISOString(), missing: [], plan: undefined });
  save(slug, all);
  dropFitted(slug, id);
  return { id: x.id, saved: true };
}

export function removeBrief(slug, id) {
  const all = load(slug);
  const next = all.filter((x) => String(x.id) !== String(id));
  if (next.length === all.length) throw new Error('No brief with that id was added by hand.');
  save(slug, next);
  dropFitted(slug, id);
  return { removed: id };
}

// the fit job splits a plan into one brief per email: each becomes its own brief added by hand
export function addSplit(slug, fromId, briefs) {
  const all = load(slug);
  const from = all.find((x) => String(x.id) === String(fromId));
  const ids = [];
  for (const [i, x] of briefs.entries()) {
    const id = idOf(`${slug}:${fromId}:${i}:${x.name}`);
    const p = parseBrief({ notes: x.markdown });
    const rec = entry({ id, name: x.name || nameFor(x.markdown, `Email ${i + 1}`), notes: x.markdown, due: p.sendDate || null, url: from?.url || null, tool: 'text', source: { kind: 'split', from: fromId }, fittedFrom: from?.name || null, missing: x.missing || [], vault: x.vault || null });
    const j = all.findIndex((y) => y.id === id);
    if (j >= 0) all[j] = rec;
    else all.push(rec);
    ids.push(id);
  }
  // the plan itself stays, marked as split (its emails are on the board now)
  if (from) from.splitInto = ids;
  save(slug, all);
  return ids;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(async () => {
    const a = args();
    const [cmd, slug, ...rest] = a._;
    if (!cmd || !slug) throw new Error('Usage: node tools/intake.mjs add|list|remove <brand> [link or text | id]');
    if (cmd === 'list') return print(load(slug).map((x) => ({ id: x.id, name: x.name, kind: x.source?.kind, due: x.due, url: x.url, plan: x.plan || 0, splitInto: x.splitInto?.length || 0 })));
    if (cmd === 'remove') return print(removeBrief(slug, rest[0]));
    if (cmd === 'add') {
      const s = rest.join(' ').trim();
      return print(await addBrief(slug, /^https?:\/\/\S+$/.test(s) ? { link: s } : { text: s }));
    }
    throw new Error(`Unknown command "${cmd}". Use add, list or remove.`);
  });
}
