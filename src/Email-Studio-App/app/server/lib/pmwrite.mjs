// The only place the studio writes to a board: a person's click on "Send to designer" in the Studio.
// Agents never reach this (tools/pm-client.mjs stays read-only, and agent sessions can't call the app).
import { tokenOf } from './store.mjs';

const CLICKUP = process.env.EMAIL_STUDIO_CLICKUP_API || 'https://api.clickup.com/api/v2';
const ASANA = process.env.EMAIL_STUDIO_ASANA_API || 'https://app.asana.com/api/1.0';
const MONDAY = process.env.EMAIL_STUDIO_MONDAY_API || 'https://api.monday.com/v2';
const NAME = { clickup: 'ClickUp', asana: 'Asana', monday: 'Monday' };

async function call(tool, url, method, body) {
  const tok = tokenOf(tool);
  if (!tok) throw new Error(`No ${NAME[tool]} token: add it in Settings → Connections.`);
  const r = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json', authorization: tool === 'asana' ? `Bearer ${tok}` : tok, ...(tool === 'monday' ? { 'api-version': '2026-10' } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    const e = new Error(`${NAME[tool]} said ${r.status}: ${t.slice(0, 200)}`);
    e.status = r.status;
    throw e;
  }
  return r.json().catch(() => ({}));
}
// Monday: one GraphQL endpoint; its errors come back in the body, often with HTTP 200
async function monday(query, variables) {
  const r = await call('monday', MONDAY, 'POST', { query, variables });
  const err = r?.errors?.[0] || (r?.error_message ? { message: r.error_message } : null);
  if (err) {
    const e = new Error(`Monday said: ${err.message || err.error_code || 'error'}`);
    e.status = err.extensions?.status_code || r.status_code;
    throw e;
  }
  return r?.data || {};
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// the item's status column: the one the brand reads (column title), else the first status column
async function mondayStatusColumn(itemId, column) {
  const d = await monday('query ($ids: [ID!]) { items(ids: $ids) { board { id columns(types: [status]) { id title settings } } } }', { ids: [String(itemId)] });
  const board = d.items?.[0]?.board;
  if (!board) {
    const e = new Error(`Monday item ${itemId} not found`);
    e.status = 404;
    throw e;
  }
  const cols = board.columns || [];
  return { boardId: board.id, col: cols.find((c) => column && c.title === column) || cols[0] || null };
}

export async function postComment(tool, taskId, text) {
  if (tool === 'asana') return call('asana', `${ASANA}/tasks/${taskId}/stories`, 'POST', { data: { text } });
  // a Monday update is HTML: keep the line breaks
  if (tool === 'monday') return monday('mutation ($item: ID!, $body: String!) { create_update(item_id: $item, body: $body) { id } }', { item: String(taskId), body: esc(text).replace(/\n/g, '<br>') });
  return call('clickup', `${CLICKUP}/task/${taskId}/comment`, 'POST', { comment_text: text, notify_all: false });
}

// ClickUp: the task status. Monday: the label of the status column (opts.column = its title, else the first one).
// Asana has no task status (it is a section or a custom field), so the comment is all it gets.
export async function setStatus(tool, taskId, status, opts = {}) {
  if (!status) return { skipped: 'no status' };
  if (tool === 'monday') {
    const { boardId, col } = await mondayStatusColumn(taskId, opts.column);
    if (!col) return { skipped: 'this Monday board has no status column' };
    // set it by the label's id, so a missing label is reported instead of created
    let st = col.settings;
    if (typeof st === 'string') try { st = JSON.parse(st); } catch { st = {}; }
    const labels = Array.isArray(st?.labels) ? st.labels : Object.entries(st?.labels || {}).map(([id, label]) => ({ id, label }));
    const hit = labels.find((l) => String(l?.label ?? l?.name ?? '').trim().toLowerCase() === String(status).trim().toLowerCase());
    if (!hit) return { skipped: `the “${col.title}” column has no “${status}” label` };
    return monday('mutation ($board: ID!, $item: ID, $col: String!, $val: String) { change_simple_column_value(board_id: $board, item_id: $item, column_id: $col, value: $val) { id } }', { board: String(boardId), item: String(taskId), col: col.id, val: String(hit.id ?? hit.index) });
  }
  if (tool !== 'clickup') return { skipped: `${NAME[tool] || tool} has no task status to set` };
  return call('clickup', `${CLICKUP}/task/${taskId}`, 'PUT', { status });
}

// a task that was deleted and re-created keeps its name but gets a new id. ClickUp then answers 404 ("Parent entity
// is deleted", "Task not found"). Find the live task with the exact same name, most recently updated first.
export const isGoneError = (e) => e?.status === 404 || /COMM_097|ITEM_013|deleted|not found/i.test(String(e?.message || ''));
// The same name can live on two lists (the brief task and the designer's submission copy): the brand's own list wins.
export async function findTaskByName(tool, teamId, name, { notId = null, listId = null, days = 90, pages = 25 } = {}) {
  if (tool !== 'clickup' || !teamId || !name) return null;
  const tok = tokenOf('clickup');
  if (!tok) return null;
  const want = String(name).trim().toLowerCase();
  const since = Date.now() - days * 864e5;
  const hits = [];
  for (let page = 0; page < pages; page++) {
    const u = `${CLICKUP}/team/${teamId}/task?page=${page}&order_by=updated&include_closed=true&subtasks=true&date_updated_gt=${since}`;
    const r = await fetch(u, { headers: { authorization: tok }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) break;
    const tasks = (await r.json().catch(() => ({})))?.tasks || [];
    hits.push(...tasks.filter((t) => t.id !== notId && String(t.name || '').trim().toLowerCase() === want));
    if (listId && hits.some((t) => t.list?.id === listId)) break;
    if (tasks.length < 100) break;
  }
  const hit = hits.find((t) => listId && t.list?.id === listId) || hits[0];
  return hit ? { id: hit.id, url: hit.url, status: hit.status?.status || null, list: hit.list?.name || null } : null;
}

// read the status back after setting it: the person sees the status the board really has now
export async function getStatus(tool, taskId, opts = {}) {
  if (tool === 'monday') {
    const { col } = await mondayStatusColumn(taskId, opts.column);
    if (!col) return null;
    const d = await monday('query ($ids: [ID!], $cols: [String!]) { items(ids: $ids) { column_values(ids: $cols) { text } } }', { ids: [String(taskId)], cols: [col.id] });
    return d.items?.[0]?.column_values?.[0]?.text || null;
  }
  if (tool !== 'clickup') return null;
  const tok = tokenOf('clickup');
  if (!tok) return null;
  const r = await fetch(`${CLICKUP}/task/${taskId}`, { headers: { authorization: tok }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) return null;
  return (await r.json().catch(() => ({})))?.status?.status || null;
}
