// A project-tool link, whatever was pasted: which tool, a board (list / project) or one task, and its id. No AI.
//   ClickUp  app.clickup.com/<team>/v/li/<list> · /v/l/6-<list>-1 · /v/b/6-<list>-2 · app.clickup.com/t/<task> · /t/<team>/<task>
//   Asana    app.asana.com/0/<project>/list|board|… · /0/<project>/<task> · /1/<ws>/project/<project>/… · …/task/<task>
//   Monday   <account>.monday.com/boards/<board> · /boards/<board>/pulses/<item> · /boards/<board>/views/<view>/pulses/<item>
import { getTask, listTasks, mondayBoard, toolName } from './pm-client.mjs';
import { docLinks } from './docs.mjs';
import { getJson, token } from './lib.mjs';

export function parsePmLink(raw) {
  const url = String(raw || '').trim();
  let m;
  if ((m = url.match(/monday\.com\/boards\/(\d{5,})(?:\/views\/\d+)?\/pulses\/(\d{5,})/))) return { tool: 'monday', kind: 'task', board: m[1], id: m[2], url };
  if ((m = url.match(/monday\.com\/boards\/(\d{5,})/))) return { tool: 'monday', kind: 'board', id: m[1], url };
  if ((m = url.match(/app\.clickup\.com\/(?:(\d+)\/)?v\/(?:li|l|b|lv)\/(?:6-)?(\d{6,})/))) return { tool: 'clickup', kind: 'board', team: m[1] || null, id: m[2], url };
  if ((m = url.match(/app\.clickup\.com\/t\/(?:(\d+)\/)?([A-Za-z0-9-]+)/))) return { tool: 'clickup', kind: 'task', team: m[1] || null, id: m[2], url };
  if ((m = url.match(/app\.asana\.com\/\d+\/\d+\/project\/(\d+)\/task\/(\d+)/))) return { tool: 'asana', kind: 'task', project: m[1], id: m[2], url };
  if ((m = url.match(/app\.asana\.com\/\d+\/\d+\/(?:inbox\/\d+\/)?item\/(\d+)/))) return { tool: 'asana', kind: 'task', id: m[1], url };
  if ((m = url.match(/app\.asana\.com\/\d+\/\d+\/project\/(\d+)/))) return { tool: 'asana', kind: 'board', id: m[1], url };
  if ((m = url.match(/app\.asana\.com\/0\/(\d+)\/(\d{6,})/))) return { tool: 'asana', kind: 'task', project: m[1], id: m[2], url };
  if ((m = url.match(/app\.asana\.com\/0\/(\d+)(?:\/(?:list|board|timeline|calendar|overview)|\/?$|\/f)/))) return { tool: 'asana', kind: 'board', id: m[1], url };
  return { tool: null, kind: null, id: null, url, error: 'Not a ClickUp, Asana or Monday link yet. Other tools: paste one brief’s text into the task instead.' };
}

// a board as a brand's pm settings (status from the column in Asana, from the task status in ClickUp, from the first
// status column in Monday)
export function boardPm(p) {
  if (p.tool === 'monday') return { tool: 'monday', monday: { boardId: p.kind === 'task' ? p.board || '' : p.id, boardName: p.name || '', workspaceName: p.workspace || '' }, statusField: '(status)', ready: [], edits: [], designed: [] };
  return p.tool === 'asana'
    ? { tool: 'asana', asana: { workspaceGid: '', projectGid: p.id, projectName: p.name || '' }, statusField: '(section)', ready: [], edits: [], designed: [] }
    : { tool: 'clickup', clickup: { teamId: p.team || '', listId: p.id, listName: p.name || '' }, statusField: '(status)', ready: [], edits: [], designed: [] };
}

// what a link holds, before extracting: its name, how many briefs, how many with a copy doc
export async function previewLink(raw, brandName = '') {
  const p = parsePmLink(raw);
  if (!p.tool) return p;
  if (!token(p.tool)) return { ...p, error: `No ${toolName(p.tool)} token yet: add it in Settings → Connections.` };
  const view = { slug: '_preview', name: brandName, pm: boardPm(p) };
  try {
    if (p.kind === 'task') {
      const t = await getTask(view, p.id);
      return { ...p, name: t.name, docs: docLinks(t.notes).length, attachments: (t.attachments || []).length };
    }
    if (p.tool === 'monday') {
      const bd = await mondayBoard(p.id);
      Object.assign(p, { name: bd.name, workspace: bd.workspace?.name || '' });
    } else p.name = p.tool === 'asana' ? (await getJson(`https://app.asana.com/api/1.0/projects/${p.id}?opt_fields=name`, { authorization: `Bearer ${token('asana')}` })).data?.name : (await getJson(`https://api.clickup.com/api/v2/list/${p.id}`, { authorization: token('clickup') })).name;
    const tasks = await listTasks({ ...view, pm: boardPm(p) });
    const mine = brandName ? tasks.filter((t) => String(t.name || '').toLowerCase().includes(brandName.toLowerCase())).length : tasks.length;
    return { ...p, tasks: tasks.length, mine, shared: !!brandName && mine > 0 && mine < tasks.length, docs: tasks.filter((t) => docLinks(t.notes).length).length };
  } catch (e) {
    return { ...p, error: e.message };
  }
}
