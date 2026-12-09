// A stand-in Monday GraphQL API for self-tests (fictional brand, fictional briefs). Never shipped.
//   node build/mock-monday.mjs [port]   → set EMAIL_STUDIO_MONDAY_API=http://127.0.0.1:<port>
// Also imported by build/selftest.mjs: mondayApi(req, res) answers by what the query asks for (not a real GraphQL
// parser), and `writes` keeps every mutation it got, so a test can check what would have been posted.
import { createServer } from 'node:http';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const BOARD = '1234567890';
export const writes = [];
const day = (n) => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + n);
  return d.toISOString().slice(0, 10);
};
const STATUS = ['Ok To Design', 'Missing Info', 'Requires Edits', 'Done'];
const COLUMNS = [
  { id: 'status', title: 'Status', type: 'status', settings: { type: 'status', labels: STATUS.map((label, i) => ({ id: i === 3 ? 1 : i === 1 ? 3 : i, label, index: i, is_done: label === 'Done' })) } },
  { id: 'dropdown_kind', title: 'Kind', type: 'dropdown', settings: { labels: [{ id: 1, name: 'Campaign' }, { id: 2, name: 'Flow' }] } },
  { id: 'long_text', title: 'Brief', type: 'long_text', settings: {} },
  { id: 'text_subject', title: 'Subject', type: 'text', settings: {} },
  { id: 'date_send', title: 'Send date', type: 'date', settings: {} },
  { id: 'date_internal', title: 'Internal review', type: 'date', settings: {} },
  { id: 'person', title: 'Designer', type: 'people', settings: {} },
];
const cv = (id, text, extra = {}) => {
  const c = COLUMNS.find((x) => x.id === id);
  return { id, text, type: c.type, value: null, column: { title: c.title }, ...extra };
};
const status = (label) => cv('status', label, { label, is_done: label === 'Done' });
const ITEMS = [
  { id: '9876543210', name: 'Winter Layers', group: { title: 'To Design' }, column_values: [status('Ok To Design'), cv('dropdown_kind', 'Campaign'), cv('long_text', 'Preview: Three pieces, one warm outfit\nhttps://northwind.example/products/wool-overshirt?variant=1\nhttps://northwind.example/products/merino-crew'), cv('text_subject', 'Layers for the cold snap'), cv('date_internal', day(0)), cv('date_send', day(2)), cv('person', 'Pat Designer')] },
  { id: '9876543211', name: 'Holiday Hours', group: { title: 'Missing Information' }, column_values: [status('Missing Info'), cv('long_text', 'Need the store hours from the client.'), cv('text_subject', ''), cv('date_send', day(4))] },
  { id: '9876543212', name: 'Fall Sale (sent)', group: { title: 'Done' }, column_values: [status('Done'), cv('date_send', day(-7))] },
].map((it) => ({ ...it, url: `https://example.monday.com/boards/${BOARD}/pulses/${it.id}`, state: 'active', updated_at: '2026-11-16T10:00:00Z', board: { id: BOARD }, subitems: [], assets: [] }));
ITEMS[0].subitems = [{ id: '9876543299', name: 'Hero photo', state: 'active', updated_at: '2026-11-16T10:00:00Z', column_values: [{ id: 'status', text: 'Done', type: 'status', column: { title: 'Status' }, label: 'Done', is_done: true }] }];
ITEMS[0].assets = [{ id: '501', name: 'hero (client).jpg', url: 'https://example.monday.com/protected_static/hero.jpg', public_url: 'https://files.example/hero.jpg?signed=1', file_size: 10, created_at: '2026-11-15T09:00:00Z' }];
const UPDATES = {
  9876543210: [
    { id: 'u2', text_body: 'Change the CTA to Shop the layers', created_at: '2026-11-12T10:00:00Z', creator: { name: 'Ana (client)' }, replies: [{ id: 'r1', text_body: 'Actually keep Shop now', created_at: '2026-11-13T10:00:00Z', creator: { name: 'Ana (client)' } }] },
    { id: 'u1', text_body: 'Brief attached', created_at: '2026-11-11T10:00:00Z', creator: { name: 'PM' }, replies: [] },
  ],
};
let current = { 9876543210: 'Ok To Design' };

const json = (res, code, data) => {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(data));
};
export function mondayApi(req, res) {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    if (req.headers.authorization !== 'test-token') return json(res, 401, { error_message: 'Not Authenticated', status_code: 401 });
    if (!req.headers['api-version']) return json(res, 400, { errors: [{ message: 'mock: no API-Version header' }] });
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return json(res, 400, { errors: [{ message: 'mock: body is not JSON' }] });
    }
    const q = String(body.query || '');
    const v = body.variables || {};
    const ids = (v.ids || []).map(String);
    const data = (d) => json(res, 200, { data: d });
    if (/^\s*mutation/.test(q)) {
      writes.push({ query: q, variables: v });
      if (/create_update/.test(q)) return data({ create_update: { id: 'u9' } });
      if (/change_simple_column_value/.test(q)) {
        const label = COLUMNS[0].settings.labels.find((l) => String(l.id) === String(v.val))?.label;
        if (!label) return json(res, 200, { errors: [{ message: 'This status label doesn’t exist', extensions: { code: 'ColumnValueException' } }] });
        current[v.item] = label;
        return data({ change_simple_column_value: { id: v.item } });
      }
      return json(res, 200, { errors: [{ message: 'mock: unknown mutation' }] });
    }
    if (/\bme\s*\{/.test(q)) return data({ me: { name: 'Test Designer', email: 'designer@example.com', account: { id: 77, name: 'Example Agency' } } });
    const open = (it) => ({ ...it, column_values: it.column_values.map((c) => (c.id === 'status' && current[it.id] ? { ...c, text: current[it.id], label: current[it.id], is_done: current[it.id] === 'Done' } : c)) });
    // two pages of items: the cursor is followed
    if (/next_items_page/.test(q)) return data({ next_items_page: v.c === 'c2' ? { cursor: null, items: ITEMS.slice(2).map(open) } : { cursor: null, items: [] } });
    if (/items_page/.test(q)) return data({ boards: ids.includes(BOARD) ? [{ id: BOARD, name: 'Northwind · Email Design', workspace: { name: 'Example Agency' }, items_page: { cursor: 'c2', items: ITEMS.slice(0, 2).map(open) } }] : [] });
    if (/boards\s*\(\s*limit/.test(q)) return data({ boards: v.page === 1 ? [{ id: BOARD, name: 'Northwind · Email Design', type: 'board', workspace: { name: 'Example Agency' } }, { id: '1234567891', name: 'Subitems of Northwind · Email Design', type: 'sub_items_board', workspace: { name: 'Example Agency' } }, { id: '1234567892', name: 'Other client', type: 'board', workspace: null }] : [] });
    if (/boards\s*\(\s*ids/.test(q)) return data({ boards: ids.includes(BOARD) ? [{ id: BOARD, name: 'Northwind · Email Design', workspace: { name: 'Example Agency' }, columns: COLUMNS, groups: [{ id: 'g1', title: 'To Design' }, { id: 'g2', title: 'Missing Information' }, { id: 'g3', title: 'Done' }] }] : [] });
    if (/docs\s*\(\s*object_ids/.test(q)) return data({ docs: ids.includes('555') ? [{ id: '9', name: 'Winter Layers copy', blocks: [{ type: 'large title', content: JSON.stringify({ deltaFormat: [{ insert: 'Subject:' }] }) }, { type: 'normal text', content: JSON.stringify({ deltaFormat: [{ insert: 'Layers ' }, { insert: 'for the cold snap', attributes: { bold: true } }] }) }] }] : [] });
    if (/items\s*\(\s*ids/.test(q)) {
      const found = ITEMS.filter((it) => ids.includes(it.id)).map(open);
      if (/updates/.test(q)) return data({ items: found.map((it) => ({ updates: UPDATES[it.id] || [] })) });
      if (/board\s*\{\s*id\s+columns/.test(q)) return data({ items: found.map(() => ({ board: { id: BOARD, columns: COLUMNS.filter((c) => c.type === 'status').map((c) => ({ ...c, settings: JSON.stringify(c.settings) })) } })) });
      if (/column_values\s*\(\s*ids/.test(q)) return data({ items: found.map((it) => ({ column_values: it.column_values.filter((c) => (v.cols || []).includes(c.id)).map((c) => ({ text: c.text })) })) });
      return data({ items: found });
    }
    json(res, 200, { errors: [{ message: `mock: no answer for ${q.slice(0, 60)}` }] });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const port = Number(process.argv[2]) || 4702;
  createServer(mondayApi).listen(port, '127.0.0.1', () => console.log(`mock Monday on http://127.0.0.1:${port}`));
}
