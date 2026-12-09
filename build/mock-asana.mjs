// A stand-in Asana API for self-tests (fictional brand, fictional briefs). Never shipped.
//   node build/mock-asana.mjs [port]   → set EMAIL_STUDIO_ASANA_API=http://127.0.0.1:<port>
import { createServer } from 'node:http';

const port = Number(process.argv[2]) || 4701;
const mon = (() => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
})();
const day = (n) => {
  const d = new Date(mon);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};
const field = (v) => [{ name: 'Status', display_value: v }];
const TASKS = [
  { gid: '101', name: 'Winter Layers', due_on: day(1), notes: `Subject: Layers for the cold snap\nPreview: Three pieces, one warm outfit\nProduct to Showcase: Built for the first frost.\nShop the layers\nhttps://northwind.example/products/wool-overshirt?variant=1\nhttps://northwind.example/products/merino-crew\nhttps://northwind.example/products/cord-trouser`, custom_fields: field('Ok To Design'), memberships: [{ project: { gid: 'p1' }, section: { name: 'Missing Information / Assets' } }] },
  { gid: '102', name: 'Gift Guide 2', due_on: day(3), notes: `Subject: Gifts they will actually wear\nPreview: Under $80\nUse template: 261030 Gift Guide 1\nSwap rows 2 and 3, keep the hero.`, custom_fields: field('Ok To Design'), memberships: [{ project: { gid: 'p1' }, section: { name: 'To Design' } }] },
  { gid: '103', name: 'Holiday Hours', due_on: day(4), notes: 'Need the store hours from the client. Send on Nov 20.', custom_fields: field('Missing Info'), memberships: [{ project: { gid: 'p1' }, section: { name: 'Missing Information / Assets' } }] },
  { gid: '104', name: 'Black Friday Early Access', due_on: day(4), notes: `Subject: Early access starts now\nPreview: 30% off everything\nSame as last year's early access email.`, custom_fields: field('Ok To Design'), memberships: [{ project: { gid: 'p1' }, section: { name: 'To Design' } }] },
];
const send = (res, code, data) => {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(data));
};
createServer((req, res) => {
  // a file attached to a task (signed download links need no token)
  if (req.url.startsWith('/files/hero.jpg')) { res.writeHead(200, { 'content-type': 'image/jpeg' }); return res.end(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9])); }
  if (req.headers.authorization !== 'Bearer test-token') return send(res, 401, { errors: [{ message: 'Not Authorized' }] });
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  let m;
  if (p === '/users/me') return send(res, 200, { data: { name: 'Test Designer', email: 'designer@example.com', workspaces: [{ gid: 'w1', name: 'Example Agency' }] } });
  if ((m = p.match(/^\/workspaces\/(\w+)\/projects$/))) return send(res, 200, { data: [{ gid: 'p1', name: 'Northwind · Email Design' }, { gid: 'p2', name: 'Other client' }], next_page: null });
  if ((m = p.match(/^\/projects\/(\w+)\/custom_field_settings$/))) return send(res, 200, { data: [{ custom_field: { name: 'Status', type: 'enum', enum_options: ['Ok To Design', 'Missing Info', 'Requires Edits', 'Feedback', 'Approved'].map((name) => ({ name })) } }, { custom_field: { name: 'Effort', type: 'number' } }] });
  if ((m = p.match(/^\/projects\/(\w+)\/sections$/))) return send(res, 200, { data: ['To Design', 'Missing Information / Assets', 'Feedback', 'Done'].map((name) => ({ name })) });
  if ((m = p.match(/^\/projects\/(\w+)\/tasks$/))) return send(res, 200, { data: TASKS.map((t) => ({ ...t, completed: false, modified_at: new Date().toISOString(), permalink_url: `https://app.asana.com/0/p1/${t.gid}` })), next_page: null });
  if ((m = p.match(/^\/tasks\/(\w+)$/))) {
    const t = TASKS.find((x) => x.gid === m[1]);
    return t ? send(res, 200, { data: { ...t, completed: false, modified_at: new Date().toISOString(), permalink_url: `https://app.asana.com/0/p1/${t.gid}` } }) : send(res, 404, { errors: [{ message: 'Unknown task' }] });
  }
  if ((m = p.match(/^\/tasks\/(\w+)\/subtasks$/))) return send(res, 200, { data: [] });
  if ((m = p.match(/^\/tasks\/(\w+)\/stories$/))) return send(res, 200, { data: [{ type: 'comment', text: 'Please use the brand font only in headlines.', created_at: new Date().toISOString(), created_by: { name: 'Client' } }] });
  if (p === '/attachments') return send(res, 200, { data: u.searchParams.get('parent') === '101' ? [{ name: 'hero (client).jpg', view_url: `http://127.0.0.1:${port}/files/hero.jpg`, download_url: `http://127.0.0.1:${port}/files/hero.jpg`, host: 'asana', size: 10 }] : [] });
  send(res, 404, { errors: [{ message: `mock: no route ${p}` }] });
}).listen(port, '127.0.0.1', () => console.log(`mock Asana on http://127.0.0.1:${port}`));
