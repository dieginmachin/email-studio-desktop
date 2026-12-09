#!/usr/bin/env node
// Sync a brand's board into brands/<brand>/board.json (no AI).
//   node tools/board.mjs <brand>
// Also imported by the Studio app's scheduler.
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { args, brand, brandDir, main, print, readJson, writeJson } from './lib.mjs';
import { handBriefs, listTasks, pmFor } from './pm-client.mjs';
import { readiness } from './brief.mjs';
import { withDocs } from './docs.mjs';
import { refreshByHand } from './intake.mjs';

// a designer's hand-in: the task sits in a "review" status (default: internal review). The frame link is looked for in
// the Figma fields, then the description (comments are read by the app when nothing is found here).
export const REVIEW_STATUSES = ['internal review'];
const FIGMA_LINK = /https:\/\/(?:www\.)?figma\.com\/(?:design|file|proto)\/[A-Za-z0-9]+[^\s)\]>"']*node-id=[0-9A-Za-z%:-]+[^\s)\]>"']*/g;
export function figmaLinkIn(text) {
  const all = String(text || '').match(FIGMA_LINK) || [];
  return all.length ? all[all.length - 1] : null;
}
function handInOf(t, pm) {
  const review = (pm?.review?.length ? pm.review : REVIEW_STATUSES).map((x) => String(x).toLowerCase());
  const st = String(t.status || t.section || '').toLowerCase();
  if (!review.includes(st)) return null;
  const f = t.fields || {};
  const fromField = ['Internal Figma', 'Client Figma', 'Figma', 'Figma Link'].map((k) => figmaLinkIn(f[k])).find(Boolean) || Object.values(f).map(figmaLinkIn).find(Boolean);
  const designer = f['Edits Made By'] || f['Designer Name'] || f['Original Designer'] || (t.assignees || [])[0] || null;
  return { status: t.status || t.section, link: fromField || figmaLinkIn(t.notes) || null, designer: designer && !/^\d+$/.test(String(designer)) ? String(designer) : (t.assignees || [])[0] || null };
}

export async function syncBoard(slug, { tok } = {}) {
  const b = brand(slug);
  const file = join(brandDir(slug), 'board.json');
  const before = readJson(file, { tasks: [] });
  const prev = Object.fromEntries((before.tasks || []).map((t) => [t.id, t]));
  // a brief that lives in a linked doc is read from the doc (cached 30 min, so a sync stays cheap)
  const tasks = [];
  // a brand with no board yet works from briefs added by link or text (Add briefs)
  // a board that can't be read (token expired, offline) doesn't stop the sync: its last known tasks are kept as they were,
  // and briefs added by hand (Add briefs, New design) still land on the board
  let boardDown = null;
  const listed = b.pm?.tool ? await listTasks(b, { tok }).catch((e) => { boardDown = e.message || String(e); return Object.assign([], { errors: [`board not read: ${boardDown}`] }); }) : Object.assign([], { errors: [] });
  for (const t of listed) tasks.push(await withDocs(t, slug, { maxAgeMin: 30, tok: t.src ? undefined : tok }));
  tasks.errors = listed.errors;
  // briefs added by hand (a link to one task or a doc, pasted text, a plan split into emails): listed like the others,
  // unless the board has them now. A plan that was split shows as its emails, not itself.
  await refreshByHand(slug).catch(() => {});
  for (const t of handBriefs(slug)) {
    if (t.splitInto?.length || tasks.some((x) => x.id === t.id || x.name === t.name)) continue;
    tasks.push(await withDocs({ attachments: [], fields: {}, ...t, byHand: true, tool: t.tool || 'asana' }, slug, { maxAgeMin: 30 }));
  }
  const out = tasks.map((t) => {
    const r = readiness(t, pmFor(b, t), { website: b.website });
    return {
      id: t.id,
      name: t.name,
      url: t.url,
      due: t.due,
      send: r.brief.sendDate || null,
      status: r.status,
      state: r.state,
      phase: r.phase,
      flags: r.flags,
      subject: r.brief.subject,
      preview: r.brief.preview,
      template: r.brief.template,
      kind: r.brief.kind,
      store: r.brief.store,
      products: r.brief.productLinks.length,
      docs: (t.docs || []).map((d) => (d.error ? { url: d.url, error: d.error } : { url: d.url, name: d.name })),
      modifiedAt: t.modifiedAt,
      src: t.src || 0,
      tool: t.tool || b.pm?.tool || null,
      byHand: t.byHand || undefined,
      source: t.source?.kind || undefined,
      plan: t.plan || undefined,
      fitted: t.fitted || undefined,
      handIn: handInOf(t, pmFor(b, t)),
      ...(t.alsoIn ? { alsoIn: t.alsoIn } : {}),
      firstSeen: prev[t.id]?.firstSeen || new Date().toISOString(),
    };
  });
  if (boardDown) for (const t of before.tasks || []) if (!t.byHand && !out.some((x) => x.id === t.id)) out.push(t);
  out.sort((a, b2) => String(a.due || '9999').localeCompare(String(b2.due || '9999')));
  // what changed since the last sync: the scheduler uses this to decide whether anything needs an AI run
  const becameReady = out.filter((t) => ['ready', 'edits'].includes(t.state) && !['ready', 'edits'].includes(prev[t.id]?.state));
  const changed = out.filter((t) => prev[t.id] && prev[t.id].modifiedAt !== t.modifiedAt);
  writeJson(file, { syncedAt: new Date().toISOString(), tool: b.pm?.tool || null, errors: tasks.errors || [], tasks: out });
  return { brand: slug, count: out.length, becameReady: becameReady.map((t) => t.id), changed: changed.map((t) => t.id), tasks: out };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(async () => {
    const a = args();
    const r = await syncBoard(a._[0]);
    print(a.json ? r : `${r.count} open briefs synced for ${r.brand}. Newly ready: ${r.becameReady.length}.\n` + r.tasks.map((t) => `- [${t.state}] ${t.due || 'no date'} · ${t.name}${t.flags.length ? ` (${t.flags.join('; ')})` : ''}`).join('\n'));
  });
}
