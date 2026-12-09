// Asana, ClickUp and Monday, read-only. Used by tools/pm.mjs (agents) and by the Studio app (board sync, setup pickers).
// There are deliberately NO write calls here: the studio never comments, moves or edits a task.
import { join } from 'node:path';
import { brandDir, getJson, readJson, token } from './lib.mjs';

// the overrides exist for the app's self-test (a stand-in server); buyers never set them
const ASANA = process.env.EMAIL_STUDIO_ASANA_API || 'https://app.asana.com/api/1.0';
const CLICKUP = process.env.EMAIL_STUDIO_CLICKUP_API || 'https://api.clickup.com/api/v2';
const MONDAY = () => process.env.EMAIL_STUDIO_MONDAY_API || 'https://api.monday.com/v2';
const MONDAY_VERSION = '2026-10';

const NAMES = { asana: 'Asana', clickup: 'ClickUp', monday: 'Monday' };
export const toolName = (t) => NAMES[t] || t || 'board';

// tok: one token for the brand's main board, or {asana, clickup, monday} (setup checks and the self-test)
function need(tool, tok) {
  const t = (tok && typeof tok === 'object' ? tok[tool] : tok) ?? token(tool);
  if (!t) throw new Error(`No ${toolName(tool)} token yet. Add it in the Studio app: Settings → Connections.`);
  return t;
}
const asana = (path, tok) => getJson(`${ASANA}${path}`, { authorization: `Bearer ${need('asana', tok)}` });
const clickup = (path, tok) => getJson(`${CLICKUP}${path}`, { authorization: need('clickup', tok) });
// Monday is one GraphQL endpoint. Queries only: a mutation is refused here (the one write path is the app's pmwrite.mjs).
// Its errors come back in the body, often with HTTP 200.
export async function mondayQuery(query, variables = {}, tok) {
  if (/^\s*mutation\b/i.test(query)) throw new Error('pm-client is read-only.');
  const r = await getJson(MONDAY(), { authorization: need('monday', tok), 'api-version': MONDAY_VERSION }, { body: { query, variables } });
  const err = r?.errors?.[0] || (r?.error_message ? { message: r.error_message } : null);
  if (err) {
    const e = new Error(`api.monday.com: ${err.message || err.error_code || 'error'}`);
    e.status = err.extensions?.status_code || r.status_code || (/not authenticated|unauthorized/i.test(err.message || '') ? 401 : undefined);
    throw e;
  }
  return r?.data || {};
}
const monday = (query, variables, tok) => mondayQuery(query, variables, tok);

const ymdOf = (ms) => {
  if (!ms) return null;
  const d = new Date(Number(ms));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// ---- who am I (setup: "Test connection") ----------------------------------------------------
export async function whoami(tool, tok) {
  if (tool === 'monday') {
    // Monday boards are listed for the whole account (its workspaces are only a label on each board)
    const d = await monday('query { me { name email account { id name } } }', {}, tok);
    return { name: d.me?.name, email: d.me?.email, workspaces: [{ id: String(d.me?.account?.id || 'all'), name: d.me?.account?.name || 'Monday' }] };
  }
  if (tool === 'asana') {
    const r = await asana('/users/me?opt_fields=name,email,workspaces.name', tok);
    return { name: r.data.name, email: r.data.email, workspaces: (r.data.workspaces || []).map((w) => ({ id: w.gid, name: w.name })) };
  }
  const [u, t] = await Promise.all([clickup('/user', tok), clickup('/team', tok)]);
  return { name: u.user.username, email: u.user.email, workspaces: (t.teams || []).map((w) => ({ id: String(w.id), name: w.name })) };
}

// ---- pickers for the setup wizard -------------------------------------------------------------
export async function listProjects(tool, workspaceId, tok) {
  if (tool === 'monday') {
    // every board the token sees, named "Workspace / Board" (subitem boards and docs left out)
    const out = [];
    for (let page = 1; page <= 20; page++) {
      const d = await monday('query ($page: Int!) { boards(limit: 100, page: $page, state: active, order_by: used_at) { id name type workspace { name } } }', { page }, tok);
      const bs = d.boards || [];
      for (const x of bs) if (!x.type || x.type === 'board') out.push({ id: String(x.id), name: `${x.workspace?.name || 'Main workspace'} / ${x.name}`, board: x.name, workspace: x.workspace?.name || 'Main workspace' });
      if (bs.length < 100) break;
    }
    return out;
  }
  if (tool === 'asana') {
    const out = [];
    let offset = '';
    do {
      const r = await asana(`/workspaces/${workspaceId}/projects?archived=false&opt_fields=name&limit=100${offset ? `&offset=${offset}` : ''}`, tok);
      out.push(...r.data.map((p) => ({ id: p.gid, name: p.name })));
      offset = r.next_page?.offset || '';
    } while (offset && out.length < 1000);
    return out;
  }
  // ClickUp: every list in every space (folders and folderless), named "Space / Folder / List"
  const spaces = (await clickup(`/team/${workspaceId}/space?archived=false`, tok)).spaces || [];
  const out = [];
  for (const s of spaces) {
    const [folders, loose] = await Promise.all([clickup(`/space/${s.id}/folder?archived=false`, tok), clickup(`/space/${s.id}/list?archived=false`, tok)]);
    for (const l of loose.lists || []) out.push({ id: String(l.id), name: `${s.name} / ${l.name}` });
    for (const f of folders.folders || []) for (const l of f.lists || []) out.push({ id: String(l.id), name: `${s.name} / ${f.name} / ${l.name}` });
  }
  return out;
}

// the fields a brief's readiness can come from: custom fields with their options, plus the built-ins
export async function listFields(tool, projectId, tok) {
  if (tool === 'monday') {
    // status and dropdown columns with their labels; the group an item sits in plays Asana's section
    const bd = await mondayBoard(projectId, tok, 'columns { id title type settings } groups { id title }');
    const cols = (bd.columns || []).filter((c) => ['status', 'dropdown'].includes(c.type)).map((c) => ({ name: c.title, options: mondayLabels(c.settings) }));
    return [...cols, { name: '(section)', options: (bd.groups || []).map((g) => g.title) }];
  }
  if (tool === 'asana') {
    const [cf, sec] = await Promise.all([
      asana(`/projects/${projectId}/custom_field_settings?opt_fields=custom_field.name,custom_field.type,custom_field.enum_options.name&limit=100`, tok),
      asana(`/projects/${projectId}/sections?opt_fields=name`, tok),
    ]);
    const fields = cf.data.map((s) => ({ name: s.custom_field.name, options: (s.custom_field.enum_options || []).map((o) => o.name) }));
    return [...fields, { name: '(section)', options: sec.data.map((s) => s.name) }];
  }
  const [cf, list] = await Promise.all([clickup(`/list/${projectId}/field`, tok), clickup(`/list/${projectId}`, tok)]);
  const fields = (cf.fields || []).map((f) => ({ name: f.name, options: (f.type_config?.options || []).map((o) => o.name || o.label).filter(Boolean) }));
  return [{ name: '(status)', options: (list.statuses || []).map((s) => s.status) }, ...fields];
}

// ---- tasks ----------------------------------------------------------------------------------------
const ASANA_FIELDS = 'name,notes,due_on,due_at,completed,completed_at,modified_at,permalink_url,custom_fields.name,custom_fields.display_value,memberships.section.name,memberships.project.gid';

function normAsana(t, projectId) {
  const fields = {};
  for (const f of t.custom_fields || []) if (f.name) fields[f.name] = f.display_value ?? null;
  const m = (t.memberships || []).find((x) => x.project?.gid === projectId) || t.memberships?.[0];
  return {
    id: t.gid,
    name: t.name,
    url: t.permalink_url,
    due: t.due_on || (t.due_at ? t.due_at.slice(0, 10) : null),
    section: m?.section?.name || null,
    status: null,
    fields,
    notes: t.notes || '',
    completed: !!t.completed,
    completedAt: t.completed_at || null,
    modifiedAt: t.modified_at,
  };
}

function clickupFieldValue(f) {
  if (f.value === undefined || f.value === null || f.value === '') return null;
  const opts = f.type_config?.options || [];
  if (f.type === 'drop_down') {
    const o = opts.find((x) => x.id === f.value || x.orderindex === Number(f.value));
    return o ? o.name : String(f.value);
  }
  if (f.type === 'labels' && Array.isArray(f.value)) return f.value.map((id) => opts.find((o) => o.id === id)?.label || id).join(', ');
  if (f.type === 'date') return ymdOf(f.value);
  if (typeof f.value === 'object') return JSON.stringify(f.value);
  return String(f.value);
}

function normClickup(t) {
  const fields = {};
  for (const f of t.custom_fields || []) fields[f.name] = clickupFieldValue(f);
  return {
    id: t.id,
    name: t.name,
    url: t.url,
    due: ymdOf(t.due_date),
    section: null,
    status: t.status?.status || null,
    fields,
    assignees: (t.assignees || []).map((a) => a.username || a.email).filter(Boolean),
    notes: t.markdown_description || t.text_content || t.description || '',
    completed: t.status?.type === 'closed' || t.status?.type === 'done',
    completedAt: t.date_closed ? new Date(Number(t.date_closed)).toISOString() : null,
    modifiedAt: t.date_updated ? new Date(Number(t.date_updated)).toISOString() : null,
  };
}

// ---- Monday: an item is a task, its columns are the fields, its group is the section, its updates are the comments ----
// one board: its name and workspace (link previews), or whatever `more` asks for
export async function mondayBoard(id, tok, more = '') {
  const d = await monday(`query ($ids: [ID!]) { boards(ids: $ids) { id name workspace { name } ${more} } }`, { ids: [String(id)] }, tok);
  const bd = d.boards?.[0];
  if (!bd) throw new Error(`Monday board ${id} not found (or this token can't see it).`);
  return bd;
}
// a status or dropdown column's labels: {labels: [{label|name}]} now, {labels: {"0": "Done"}} in older answers
function mondayLabels(settings) {
  let s = settings;
  if (typeof s === 'string') try { s = JSON.parse(s); } catch { s = {}; }
  const l = s?.labels || [];
  return (Array.isArray(l) ? l : Object.values(l)).map((x) => (x && typeof x === 'object' ? x.label ?? x.name : x)).filter((x) => x !== null && x !== undefined && x !== '').map(String);
}
const MONDAY_COLS = 'id text type value column { title } ... on StatusValue { label is_done } ... on MirrorValue { display_value } ... on BoardRelationValue { display_value }';
const MONDAY_ITEM = `id name url state updated_at group { title } column_values { ${MONDAY_COLS} }`;
const mondayText = (c) => {
  const v = c.display_value ?? c.label ?? c.text;
  return v === undefined || v === null || v === '' ? null : String(v);
};
const isoOf = (x) => {
  const d = x ? new Date(x) : null;
  return d && !isNaN(d) ? d.toISOString() : null;
};
// notes: the long-text, text and link columns, each under its title ("Subject: …"), so the brief reads like a form
function normMonday(it, pm) {
  const cols = it.column_values || [];
  const title = (c) => c.column?.title || c.id;
  const fields = {};
  const notes = [];
  for (const c of cols) {
    const v = mondayText(c);
    fields[title(c)] = v;
    if (!v) continue;
    if (c.type === 'long_text') notes.push(`${title(c)}:\n${v}`);
    else if (c.type === 'text' || c.type === 'link') notes.push(`${title(c)}: ${v}`);
  }
  // the status: the column the brand reads (when it is a status column), else the first status column
  const want = pm?.statusField && !String(pm.statusField).startsWith('(') ? pm.statusField : null;
  const sc = cols.find((c) => c.type === 'status' && want && title(c) === want) || cols.find((c) => c.type === 'status');
  // the due date: a date column named like due / send / deadline, else the first date column
  const dates = cols.filter((c) => c.type === 'date' && /^\d{4}-\d{2}-\d{2}/.test(c.text || ''));
  const dc = dates.find((c) => /due|send|deadline|launch/i.test(title(c))) || dates[0];
  const people = cols.filter((c) => c.type === 'people').flatMap((c) => String(c.text || '').split(',')).map((x) => x.trim()).filter(Boolean);
  return {
    id: String(it.id),
    name: it.name,
    url: it.url || null,
    due: dc ? dc.text.slice(0, 10) : null,
    section: it.group?.title || null,
    status: sc ? mondayText(sc) : null,
    fields,
    assignees: people,
    notes: notes.join('\n\n'),
    completed: !!sc?.is_done || ['archived', 'deleted'].includes(it.state),
    completedAt: null,
    modifiedAt: isoOf(it.updated_at),
  };
}

// ---- more than one board per brand ---------------------------------------------------------------------------
// brand.pm is the main board; brand.pm.sources are more boards (a client's Asana project next to the internal ClickUp
// list…), each with its own filters and statuses. Every task carries `src` (0 = main board, 1… = sources).
export function boardsOf(b) {
  const main = b.pm || {};
  return [main, ...(main.sources || [])].map((pm, i) => ({ ...pm, sources: undefined, src: i })).filter((pm, i) => i === 0 || pm.tool);
}
const viewOf = (b, pm) => ({ ...b, pm });
// the board settings (status field, ready values…) that apply to one task
export function pmFor(b, task) {
  const all = boardsOf(b);
  return all[task?.src ?? 0] || all[0] || {};
}
// which board a task id belongs to: the last sync knows; else ClickUp ids have letters, Asana ids are 16+ digits and
// Monday item ids are shorter numbers (about 10 digits)
export function boardFor(b, id) {
  const all = boardsOf(b);
  if (all.length === 1) return all[0];
  const known = (readJson(join(brandDir(b.slug), 'board.json'), { tasks: [] })?.tasks || []).find((t) => t.id === String(id) || (t.alsoIn || []).some((x) => x.id === String(id)));
  if (known) return all[known.id === String(id) ? known.src ?? 0 : known.alsoIn.find((x) => x.id === String(id)).src] || all[0];
  const s = String(id);
  const has = (t) => all.some((pm) => pm.tool === t);
  let tool = 'clickup';
  if (/^\d{9,}$/.test(s)) tool = s.length >= 16 ? 'asana' : has('monday') ? 'monday' : s.length >= 12 ? 'asana' : 'clickup';
  return all.find((pm) => pm.tool === tool) || all[0];
}

// a board shared by several brands ("(PD) Tasks", a client's project with an "Account" field): keep this brand's tasks.
// nameFilter: the task name contains one of these (comma-separated). fieldFilter: {field, value}: that field contains the value.
const terms = (s) => String(s || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
export function matchesBoard(pm, t) {
  const names = terms(pm?.nameFilter);
  if (names.length && !names.some((x) => String(t.name || '').toLowerCase().includes(x))) return false;
  const ff = pm?.fieldFilter;
  if (ff?.field && ff?.value) {
    const v = String((ff.field === '(section)' ? t.section : ff.field === '(status)' ? t.status : t.fields?.[ff.field]) ?? '').toLowerCase();
    if (!terms(ff.value).some((x) => v.includes(x))) return false;
  }
  return true;
}
export function forBrand(b, tasks) {
  return tasks.filter((t) => matchesBoard(b.pm, t));
}
// the same email on two boards ("(PD) 261111 | Northwind - Gift Guide" and "Gift Guide"): one card, linked to both
const emailKey = (name) => String(name || '').replace(/^\([A-Z0-9]{1,6}\)\s*\d{6}\s*\|\s*/, '').split(/\s+[-–|]\s+/).pop().trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// open tasks, plus tasks completed since `sinceIso` (for the rules sweep), from every board of the brand
export async function listTasks(b, opts = {}) {
  const out = [];
  const errors = [];
  const byKey = new Map();
  for (const pm of boardsOf(b)) {
    let tasks;
    try {
      tasks = await listAllTasks(viewOf(b, pm), pm.src === 0 || typeof opts.tok === 'object' ? opts : { ...opts, tok: undefined });
    } catch (e) {
      if (pm.src === 0) throw e;
      errors.push(`${pm.tool === 'asana' ? pm.asana?.projectName || 'Asana project' : pm.tool === 'monday' ? pm.monday?.boardName || 'Monday board' : pm.clickup?.listName || 'ClickUp list'}: ${e.message}`);
      continue;
    }
    for (const t of tasks.filter((x) => matchesBoard(pm, x))) {
      t.src = pm.src;
      t.tool = pm.tool;
      const k = emailKey(t.name);
      const first = k && byKey.get(k);
      if (first && first.src !== pm.src) {
        (first.alsoIn ||= []).push({ src: pm.src, tool: pm.tool, id: t.id, url: t.url, name: t.name, status: t.status || t.section || null, due: t.due });
        continue;
      }
      if (k && !first) byKey.set(k, t);
      out.push(t);
    }
  }
  out.errors = errors;
  return out;
}
// one board shared by many brands (an agency's list) is read once per minute, not once per brand
const LIST_CACHE = new Map();
async function listAllTasks(b, opts = {}) {
  const pm = b.pm || {};
  const key = `${pm.tool}:${pm.asana?.projectGid || pm.clickup?.listId || pm.monday?.boardId || ''}:${pm.statusField || ''}:${opts.sinceIso || ''}`;
  const hit = LIST_CACHE.get(key);
  if (hit && Date.now() - hit.at < 60000) return (await hit.p).map((t) => ({ ...t }));
  const p = listAllTasksNow(b, opts);
  LIST_CACHE.set(key, { at: Date.now(), p });
  try { return (await p).map((t) => ({ ...t })); } catch (e) { LIST_CACHE.delete(key); throw e; }
}
async function listAllTasksNow(b, { sinceIso = null, tok } = {}) {
  const pm = b.pm || {};
  if (pm.tool === 'asana') {
    const pid = pm.asana?.projectGid;
    if (!pid) throw new Error(`Brand ${b.slug} has no Asana project yet (Brands → ${b.name} → Board).`);
    const out = [];
    let offset = '';
    do {
      const q = `completed_since=${encodeURIComponent(sinceIso || 'now')}&opt_fields=${ASANA_FIELDS}&limit=100${offset ? `&offset=${offset}` : ''}`;
      const r = await asana(`/projects/${pid}/tasks?${q}`, tok);
      out.push(...r.data.map((t) => normAsana(t, pid)));
      offset = r.next_page?.offset || '';
    } while (offset && out.length < 2000);
    return out;
  }
  if (pm.tool === 'clickup') {
    const lid = pm.clickup?.listId;
    if (!lid) throw new Error(`Brand ${b.slug} has no ClickUp list yet (Brands → ${b.name} → Board).`);
    const out = [];
    const closed = sinceIso ? `&include_closed=true&date_updated_gt=${Date.parse(sinceIso)}` : '';
    for (let page = 0; page < 20; page++) {
      const r = await clickup(`/list/${lid}/task?page=${page}&subtasks=true&include_markdown_description=true${closed}`, tok);
      out.push(...(r.tasks || []).map(normClickup));
      if (r.last_page || (r.tasks || []).length < 100) break;
    }
    return sinceIso ? out : out.filter((t) => !t.completed);
  }
  if (pm.tool === 'monday') {
    const bid = pm.monday?.boardId;
    if (!bid) throw new Error(`Brand ${b.slug} has no Monday board yet (Brands → ${b.name} → Board).`);
    const out = [];
    let page = (await mondayBoard(bid, tok, `items_page(limit: 100) { cursor items { ${MONDAY_ITEM} subitems { id name } assets { id name } } }`)).items_page;
    for (let n = 0; page && n < 20; n++) {
      out.push(...(page.items || []).map((it) => normMonday(it, pm)));
      if (!page.cursor) break;
      page = (await monday(`query ($c: String!) { next_items_page(limit: 100, cursor: $c) { cursor items { ${MONDAY_ITEM} subitems { id name } assets { id name } } } }`, { c: page.cursor }, tok)).next_items_page;
    }
    // the rules sweep reads what changed lately, done or not; everything else reads open items
    return sinceIso ? out : out.filter((t) => !t.completed);
  }
  throw new Error(`Brand ${b.slug} has no board connected (pm.tool is "${pm.tool || ''}").`);
}

// briefs brought in by hand (from a board the studio has no token for, e.g. read through a connector):
// brands/<brand>/briefs-by-hand.json = [{ id, name, notes, due, url, tool, status, attachments }]
export function handBriefs(slug) {
  const all = readJson(join(brandDir(slug), 'briefs-by-hand.json'), []) || [];
  return Array.isArray(all) ? all : [];
}
export async function getTask(b0, id, tok) {
  const hand = b0?.slug ? handBriefs(b0.slug).find((t) => String(t.id) === String(id)) : null;
  if (hand) return { attachments: [], fields: {}, subtasks: [], ...hand, byHand: true, src: 0, tool: hand.tool || 'asana' };
  const pm = boardFor(b0, id);
  const b = viewOf(b0, pm);
  const t = await getOneTask(b, id, pm.src === 0 ? tok : undefined);
  return { ...t, src: pm.src, tool: pm.tool };
}
async function getOneTask(b, id, tok) {
  if (b.pm?.tool === 'asana') {
    const [t, subs, atts] = await Promise.all([
      asana(`/tasks/${id}?opt_fields=${ASANA_FIELDS}`, tok),
      asana(`/tasks/${id}/subtasks?opt_fields=name,notes,completed`, tok),
      asana(`/attachments?parent=${id}&opt_fields=name,view_url,download_url,host,size,created_at`, tok),
    ]);
    return {
      ...normAsana(t.data, b.pm.asana?.projectGid),
      subtasks: subs.data.map((s) => ({ id: s.gid, name: s.name, notes: s.notes, completed: s.completed })),
      attachments: atts.data.map((a) => ({ name: a.name, url: a.view_url, download: a.download_url || null, host: a.host, size: a.size || null, at: a.created_at || null })),
    };
  }
  if (b.pm?.tool === 'monday') {
    const d = await monday(`query ($ids: [ID!]) { items(ids: $ids) { ${MONDAY_ITEM} subitems { id name state updated_at column_values { ${MONDAY_COLS} } } assets { id name url public_url file_size created_at } } }`, { ids: [String(id)] }, tok);
    const it = d.items?.[0];
    if (!it) {
      const e = new Error(`Monday item ${id} not found (deleted, or this token can't see it).`);
      e.status = 404;
      throw e;
    }
    return {
      ...normMonday(it, b.pm),
      subtasks: (it.subitems || []).map((s) => normMonday(s)).map((s) => ({ id: s.id, name: s.name, notes: s.notes, completed: s.completed })),
      // files on the item (file columns and updates); public_url is a signed link that works for about an hour
      attachments: (it.assets || []).map((a) => ({ name: a.name, url: a.public_url || a.url, download: a.public_url || null, host: 'monday', size: Number(a.file_size) || null, at: isoOf(a.created_at), mimetype: null })),
      linked: [],
    };
  }
  const t = await clickup(`/task/${id}?include_subtasks=true&include_markdown_description=true`, tok);
  return {
    ...normClickup(t),
    subtasks: (t.subtasks || []).map((s) => ({ id: s.id, name: s.name, notes: s.text_content || '', completed: s.status?.type === 'closed' })),
    attachments: (t.attachments || []).map((a) => ({ name: a.title, url: a.url, download: a.url, host: 'clickup', size: a.size || null, at: a.date ? new Date(Number(a.date)).toISOString() : null, mimetype: a.mimetype || null })),
    // linked tasks (e.g. the client's submission task that ClickUp mirrors): their comments are about this email too
    linked: [...new Set((t.linked_tasks || []).map((l) => (String(l.task_id) === String(id) ? l.link_id : l.task_id)).filter((x) => x && String(x) !== String(id)).map(String))],
  };
}

export async function getComments(b0, id, tok) {
  const pm = boardFor(b0, id);
  const b = viewOf(b0, pm);
  if (pm.src !== 0) tok = undefined;
  if (b.pm?.tool === 'asana') {
    const r = await asana(`/tasks/${id}/stories?opt_fields=type,resource_subtype,text,created_at,created_by.name&limit=100`, tok);
    return r.data.filter((s) => s.type === 'comment').map((s) => ({ at: s.created_at, by: s.created_by?.name || '?', text: s.text }));
  }
  if (b.pm?.tool === 'monday') {
    // updates (newest first from Monday) and their replies, oldest first like the others
    const d = await monday('query ($ids: [ID!]) { items(ids: $ids) { updates(limit: 100) { id text_body created_at creator { name } replies { id text_body created_at creator { name } } } } }', { ids: [String(id)] }, tok);
    const one = (u) => ({ at: isoOf(u.created_at) || '', by: u.creator?.name || '?', text: u.text_body || '' });
    return (d.items?.[0]?.updates || [])
      .map((u) => ({ id: String(u.id), ...one(u), replyCount: (u.replies || []).length, replies: (u.replies || []).map(one).sort((a, b2) => a.at.localeCompare(b2.at)) }))
      .sort((a, b2) => a.at.localeCompare(b2.at));
  }
  const r = await clickup(`/task/${id}/comment`, tok);
  const top = (r.comments || []).map((c) => ({ id: String(c.id), at: new Date(Number(c.date)).toISOString(), by: c.user?.username || '?', text: c.comment_text, replyCount: Number(c.reply_count) || 0 })).reverse();
  // threaded replies: where clients often answer ("yes, change it to…")
  for (const c of top) {
    if (!c.replyCount) continue;
    const rr = await clickup(`/comment/${c.id}/reply`, tok).catch(() => ({ comments: [] }));
    c.replies = (rr.comments || []).map((x) => ({ at: new Date(Number(x.date)).toISOString(), by: x.user?.username || '?', text: x.comment_text })).sort((a, b) => a.at.localeCompare(b.at));
  }
  return top;
}
