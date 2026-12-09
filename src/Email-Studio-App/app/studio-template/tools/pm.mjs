#!/usr/bin/env node
// Read the brand's board (Asana, ClickUp or Monday). Read-only: there is no command that writes to the board.
//
//   node tools/pm.mjs week <brand> [--week YYYY-MM-DD]   open briefs due that week (default: this week), with readiness
//   node tools/pm.mjs task <brand> <taskId>             one brief: full text, fields, subtasks, attachments, parsed slots
//   node tools/pm.mjs comments <brand> <taskId>         comments on a task, oldest first
//   node tools/pm.mjs boards clickup|asana|monday [--find text]  every list / project / board the token sees (to connect a brand)
//   node tools/pm.mjs statuses <brand>                  the statuses (ClickUp), sections (Asana) or status columns and groups (Monday)
//   node tools/pm.mjs recent <brand> [--days 30]        tasks touched or completed in the last N days, with their comments
//                                                        (for the rules sweep: proofing notes, "requires edits", feedback)
import { addDays, args, brand, main, mondayOf, print } from './lib.mjs';
import { getComments, getTask, handBriefs, listFields, listProjects, listTasks, pmFor, whoami } from './pm-client.mjs';
import { parseBrief, readiness } from './brief.mjs';
import { withDocs } from './docs.mjs';

main(async () => {
  const a = args();
  const [cmd, slug, id] = a._;
  if (cmd === 'boards') {
    const tool = ['asana', 'monday'].includes(slug) ? slug : 'clickup';
    const me = await whoami(tool);
    const find = String(a.find || '').toLowerCase();
    const out = [];
    for (const w of me.workspaces) for (const p of await listProjects(tool, w.id)) if (!find || p.name.toLowerCase().includes(find)) out.push({ workspace: w.name, workspaceId: w.id, id: p.id, name: p.name });
    return print({ tool, as: me.name, boards: out });
  }
  if (!cmd || !slug) throw new Error('Usage: node tools/pm.mjs week|task|comments|recent <brand> [taskId] [--week YYYY-MM-DD] [--days N]');
  const b = brand(slug);
  if (cmd === 'statuses') {
    const pm = b.pm || {};
    const project = pm.tool === 'asana' ? pm.asana?.projectGid : pm.tool === 'monday' ? pm.monday?.boardId : pm.clickup?.listId;
    if (!project) throw new Error(`${slug} has no board connected yet (brand.json → pm).`);
    return print({ tool: pm.tool, project, fields: await listFields(pm.tool, project) });
  }

  if (cmd === 'week') {
    const mon = a.week ? mondayOf(new Date(`${a.week}T12:00:00`)) : mondayOf();
    const sun = addDays(mon, 6);
    const tasks = [];
    // the board's tasks plus the briefs added by link or text (a brand may have no board at all)
    const listed = b.pm?.tool ? await listTasks(b) : [];
    const hand = handBriefs(slug).filter((h) => !h.splitInto?.length && !listed.some((x) => x.id === h.id)).map((h) => ({ attachments: [], fields: {}, ...h, byHand: true }));
    for (const t0 of [...listed, ...hand]) {
      const t = await withDocs(t0, slug, { maxAgeMin: 30 });
      const send = parseBrief(t, { website: b.website }).sendDate;
      const day = send || t.due;
      if (day && day >= mon && day <= sun) tasks.push(t);
    }
    return print({
      brand: slug,
      week: mon,
      briefs: tasks.map((t) => {
        const r = readiness(t, pmFor(b, t), { website: b.website });
        return { id: t.id, name: t.name, due: t.due, url: t.url, state: r.state, status: r.status, flags: r.flags, subject: r.brief.subject, preview: r.brief.preview, template: r.brief.template, kind: r.brief.kind, products: r.brief.productLinks, docs: t.docs };
      }),
    });
  }
  if (cmd === 'task') {
    if (!id) throw new Error('Usage: node tools/pm.mjs task <brand> <taskId>');
    // the linked doc's text is part of the brief (notes end with "--- Linked doc … ---" blocks)
    const t = await withDocs(await getTask(b, id), slug);
    const r = readiness(t, pmFor(b, t), { attachments: t.attachments, website: b.website });
    return print({ ...t, readiness: r.state, flags: r.flags, parsed: parseBrief(t, { website: b.website }) });
  }
  if (cmd === 'comments') {
    if (!id) throw new Error('Usage: node tools/pm.mjs comments <brand> <taskId>');
    return print(await getComments(b, id));
  }
  if (cmd === 'recent') {
    const days = Number(a.days) || 30;
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const tasks = (await listTasks(b, { sinceIso: since })).filter((t) => (t.modifiedAt || '') >= since);
    const out = [];
    for (const t of tasks.slice(0, 60)) {
      const comments = await getComments(b, t.id);
      if (comments.length || t.completed) out.push({ id: t.id, name: t.name, due: t.due, status: t.status || t.section || t.fields?.[b.pm.statusField], completed: t.completed, url: t.url, comments });
    }
    return print({ brand: slug, days, tasks: out });
  }
  throw new Error(`Unknown command "${cmd}". Use week, task, comments or recent.`);
});
