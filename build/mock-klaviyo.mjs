// A stand-in Klaviyo API for self-tests and the demo studio (fictional account, templates and flows). Never shipped.
//   node build/mock-klaviyo.mjs [port]   → set EMAIL_STUDIO_KLAVIYO_API=http://127.0.0.1:<port>/api
// The key it accepts is "pk_test". Templates come in two pages, to exercise links.next.
import { createServer } from 'node:http';

const port = Number(process.argv[2]) || 4703;
const html = (title, colour) => `<!doctype html><html><body style="margin:0;font-family:Arial,sans-serif;background:#f4f1ec"><table width="600" align="center" cellpadding="0" cellspacing="0" style="background:#fff"><tr><td style="background:${colour};color:#fff;padding:48px 32px;font-size:34px;font-weight:bold">${title}</td></tr><tr><td style="padding:24px 32px;font-size:16px;line-height:1.5">A stand-in email body, two lines long, so the preview has something to show.</td></tr><tr><td style="padding:0 32px 32px"><a href="https://example.com" style="background:#1a1a1a;color:#fff;padding:12px 20px;text-decoration:none">Shop now</a></td></tr></table></body></html>`;
const TEMPLATES = [['T1', 'Welcome 1 · Hello', '#d97757'], ['T2', 'Abandoned Cart 1', '#2f7d74'], ['T3', 'Post-Purchase · Thank you', '#4b5d8a'], ['T4', 'Winter Sale · 20% off', '#1a1a1a'], ['T5', 'New Arrivals · January', '#8a6d4b']]
  .map(([id, name, c], i) => ({ type: 'template', id, attributes: { name, editor_type: 'CODE', html: html(name, c), updated: `2026-11-${10 + i}T10:00:00+00:00`, created: '2026-10-01T10:00:00+00:00' } }));
const FLOWS = [['F1', 'Welcome Series', 'live', 'Added to List'], ['F2', 'Abandoned Cart', 'live', 'Metric'], ['F3', 'Winback', 'draft', 'Metric']].map(([id, name, status, trigger_type]) => ({ type: 'flow', id, attributes: { name, status, trigger_type, updated: '2026-11-20T10:00:00+00:00' } }));
const CAMPAIGNS = [['C1', 'Winter Sale', 'Sent'], ['C2', 'New Arrivals', 'Draft']].map(([id, name, status]) => ({ type: 'campaign', id, attributes: { name, status, send_time: '2026-11-28T15:00:00+00:00', updated_at: '2026-11-28T15:00:00+00:00' } }));

createServer((req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${port}`);
  const send = (code, data) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
  if (req.headers.authorization !== 'Klaviyo-API-Key pk_test') return send(401, { errors: [{ detail: 'Invalid API key', message: 'Invalid API key' }] });
  if (!req.headers.revision) return send(400, { errors: [{ message: 'Missing revision header' }] });
  if (u.pathname === '/api/accounts/') return send(200, { data: [{ type: 'account', id: 'ACC1', attributes: { contact_information: { organization_name: 'Northwind Apparel (stand-in)', default_sender_email: 'hello@northwind.example' } } }] });
  if (u.pathname === '/api/templates/') {
    const page2 = u.searchParams.get('page[cursor]') === 'p2';
    return send(200, { data: page2 ? TEMPLATES.slice(3) : TEMPLATES.slice(0, 3), links: { next: page2 ? null : `http://127.0.0.1:${port}/api/templates/?page[cursor]=p2` } });
  }
  if (u.pathname === '/api/flows/') return send(200, { data: FLOWS, links: { next: null } });
  if (u.pathname === '/api/campaigns/') return send(200, { data: CAMPAIGNS, links: { next: null } });
  send(404, { errors: [{ message: 'Not found' }] });
}).listen(port, '127.0.0.1');
