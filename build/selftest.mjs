// Self-tests (no AI, no Figma, no usage; more brief and product tests in build/test-brief.mjs): brief parsing, then the whole pipeline against a stand-in Asana and a
// stand-in `claude`, through the real server's API. Run: node build/selftest.mjs   (package.mjs runs it too)
import { execFile, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const BUILD = dirname(fileURLToPath(import.meta.url));
const APP = resolve(BUILD, '..', 'src', 'Email-Studio-App', 'app');
let passed = 0;
const t = async (name, fn) => {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.log(`  ✗ ${name}\n    ${e.message}`);
    process.exitCode = 1;
    throw e;
  }
};

// ---- unit: brief parsing and readiness ---------------------------------------------------------------------------------
const { parseBrief, readiness } = await import(pathToFileURL(join(APP, 'studio-template', 'tools', 'brief.mjs')).href);
const pm = { tool: 'asana', statusField: 'Status', ready: ['Ok To Design'], edits: ['Requires Edits'], designed: ['Approved'] };
await t('reads subject, preview and product links', () => {
  const b = parseBrief({ notes: 'Subject: Hello there\nPreview text - Small print\nhttps://shop.example/products/a?variant=2\nhttps://shop.example/products/b' });
  assert.equal(b.subject, 'Hello there');
  assert.equal(b.preview, 'Small print');
  assert.equal(b.productLinks.length, 2);
});
await t('sorts by the status field, not the column', () => {
  const r = readiness({ notes: 'Subject: A\nPreview: B\nhttps://s.example/products/x', due: '2026-11-10', section: 'Missing Information', fields: { Status: 'Ok To Design' } }, pm);
  assert.equal(r.state, 'ready');
});
await t('a named template is a template job', () => {
  const r = readiness({ notes: 'Subject: A\nPreview: B\nUse template: 261030 Gift Guide', due: '2026-11-10', fields: { Status: 'Ok To Design' } }, pm);
  assert.equal(r.state, 'edits');
});
await t('flags a date conflict and missing fields', () => {
  const r = readiness({ notes: 'Send on Nov 20.', due: '2026-11-13', fields: { Status: 'Missing Info' } }, pm);
  assert.equal(r.state, 'waiting');
  assert.ok(r.flags.some((f) => /date in brief/.test(f)));
  assert.ok(r.flags.includes('no subject line'));
});
await t('a list shared by several brands keeps only this brand’s briefs', async () => {
  const { forBrand } = await import(pathToFileURL(join(APP, 'studio-template', 'tools', 'pm-client.mjs')).href);
  const tasks = [{ name: '(AG) 261105 | Northwind - Snug Season' }, { name: '(AG) 261110 | Fernhill - Cyber Monday' }, { name: 'NORTHWIND gift guide' }];
  assert.deepEqual(forBrand({ pm: { nameFilter: 'Northwind' } }, tasks).map((x) => x.name), ['(AG) 261105 | Northwind - Snug Season', 'NORTHWIND gift guide']);
  assert.equal(forBrand({ pm: { nameFilter: '' } }, tasks).length, 3);
  assert.equal(forBrand({ pm: { nameFilter: 'northwind, fernhill' } }, tasks).length, 3);
});
await t('a brief in a form doc: its send date, a clean template name, no false date conflict', () => {
  const notes = 'Copy interno: x\n\n--- Linked doc: Snug Season ---\nWhat\'s the internal approval date?:\nNov 3, 2026\n\nWhen would you like to send this campaign?:\nNov 18, 2026\n\nProduct to Showcase:\nuse template 260821 (NW) Fall Pants, except, for lower image, use up close of fabric\n\nSubject:\nSnug Season\n\nPreview Text:\nEasy gifting';
  const r = readiness({ notes, due: '2026-11-05', fields: { Status: 'Ok To Design' } }, pm);
  assert.equal(r.brief.sendDate, '2026-11-18');
  assert.equal(r.brief.template, '260821 (NW) Fall Pants');
  assert.ok(!r.flags.some((f) => /date in brief/.test(f)), r.flags.join('; '));
  assert.equal(parseBrief({ notes: 'Please use the same models if need be.' }).template, null);
});
await t('flags a possible AI image', () => {
  const r = readiness({ notes: 'Subject: A\nPreview: B\nhero: gemini_generated_hero.png', due: '2026-11-10', fields: { Status: 'Ok To Design' } }, pm);
  assert.ok(r.flags.some((f) => /AI-generated/.test(f)));
});

// ---- unit: the copy check (ported from the plugin's Copy Bouncer; the fixture's report.json is the Python result) ---------
const copy = await import(pathToFileURL(join(APP, 'studio-template', 'tools', 'copy.mjs')).href);
const FX = join(BUILD, 'fixtures', 'copy-check');
const fx = (f) => JSON.parse(readFileSync(join(FX, f), 'utf8'));
await t('diff ratios match Python difflib', () => {
  assert.equal(copy.matcher([...'abcd'], [...'bcde']).ratio(), 0.75);
  assert.equal(copy.matcher(['shop', 'the', 'sale'], ['shop', 'the', 'winter', 'sale']).ratio().toFixed(4), '0.8571');
  assert.deepEqual(copy.matcher(['a', 'b', 'c'], ['a', 'x', 'c']).opcodes().map((o) => o[0]), ['equal', 'replace', 'equal']);
});
await t('the copy check gives the same verdict, line by line, as the Python bouncer', () => {
  const py = fx('report.json');
  const js = copy.bounce(fx('brief.json'), fx('design.json'), fx('patches.json'));
  assert.equal(js.verdict, py.verdict);
  assert.deepEqual(js.stats, py.stats);
  assert.deepEqual(js.brief_stats, py.brief_stats);
  assert.deepEqual(js.rows.flatMap((r) => r.texts.flatMap((x) => x.frags.map((f) => f.status))), py.rows.flatMap((r) => r.texts.flatMap((x) => x.frags.map((f) => f.status))));
  assert.deepEqual(js.brief_lines.map((b) => b.status), py.brief_lines.map((b) => b.status));
});
await t('the literal extraction keeps every line verbatim', () => {
  const py = fx('brief.json');
  const js = copy.extract(readFileSync(join(FX, 'brief.raw.txt'), 'utf8'));
  assert.deepEqual(js.units.map((u) => [u.id, u.section, u.label, u.kind, u.text]), py.units.map((u) => [u.id, u.section, u.label, u.kind, u.text]));
});
await t('a Word copy doc reads the same as the Mac converter', () => {
  const docx = copy.extract(copy.docxText(readFileSync(join(FX, 'brief.docx'))), { md: true }).units.filter((u) => u.kind === 'copy').map((u) => u.text);
  assert.deepEqual(docx, fx('brief.json').units.filter((u) => u.kind === 'copy').map((u) => u.text));
});
await t('1.2: minus signs, « » quotes, · separators, step numbers, button links and table cells are read as written', () => {
  const md = [
    '| Components | Copy (French) |', '| --- | --- |',
    '| Hero headline | \\-10 % sur votre première commande |',
    '| Welcome code | Votre code personnel :<br><br>BRAND-K8M2R |',
    '| Benefits | DOS MICROPERFORÉ · IMMATÉRIEL |',
    '| Hero CTA | JE PROFITE DE MES -10 % - https://example.com/collections/x (code appliqué automatiquement au checkout) |',
    '| Trust 01 | MADE IN FRANCE<br>Formulés en France |',
    '| Review | « J’adore ce modèle. » |',
  ].join('\n');
  const brief = copy.extract(md, { md: true });
  const design = { frame: {}, rows: [{ id: 'r1', index: 1, name: 'Hero', texts: [
    { id: 't1', chars: '-10 %\nsur votre première commande' }, { id: 't2', chars: 'Votre code personnel :' }, { id: 't3', chars: 'BRAND-K8M2R' },
    { id: 't4', chars: 'DOS MICROPERFORÉ · IMMATÉRIEL' }, { id: 't5', chars: 'JE PROFITE DE MES -10 %' }, { id: 't6', chars: '01.' },
    { id: 't7', chars: 'MADE IN FRANCE' }, { id: 't8', chars: 'Formulés en France' }, { id: 't9', chars: '« J’adore ce modèle. »' },
  ] }] };
  const r = copy.bounce(brief, design);
  assert.equal(r.blocking, 0, JSON.stringify(r.rows[0].texts.flatMap((x) => x.frags).filter((f) => f.status !== 'MATCH').map((f) => `${f.status}: ${f.text}`)));
  assert.equal(r.verdict, 'ADMIT');
  // the same brief written with markdown headings: lines under a heading are copy, not headings or form questions
  const headed = copy.extract('## Welcome code\nVotre code personnel :\nBRAND-K8M2R\n\n## Trust 01\nBORN IN PARIS\nDepuis 2016\n\n## Hero CTA\nDÉCOUVRIR', { md: true });
  assert.deepEqual(headed.units.filter((u) => u.kind === 'copy').map((u) => u.text), ['Votre code personnel :', 'BRAND-K8M2R', 'BORN IN PARIS', 'Depuis 2016', 'DÉCOUVRIR']);
});
await t('a client change finds its line by its text when the brief was numbered differently', () => {
  const brief = copy.extract('--- HERO ---\nHeadline: Profitez de [X %]\n--- CLOSING ---\nHeadline: Profitez de [X %]');
  const design = { frame: {}, rows: [{ id: 'r1', index: 1, name: 'Hero', texts: [{ id: 't1', chars: 'Profitez de -10 %' }, { id: 't2', chars: 'Profitez de -10 %' }] }] };
  const patches = { patches: ['B1', 'B99'].map((target, i) => ({ id: `P${i + 1}`, kind: 'replace', target, from: 'Profitez de [X %]', to: 'Profitez de -10 %', at: '2026-11-30T21:00:00Z' })) };
  assert.equal(copy.bounce(brief, design, patches).blocking, 0);
});
await t('a client change in a comment beats the brief, and a deviation left as is stops blocking', () => {
  const brief = copy.extract('--- HERO ---\nHeadline: Layer up for less\nCTA: Shop the sale');
  const design = { frame: {}, rows: [{ id: 'r1', index: 1, name: 'Hero', texts: [{ id: 't1', chars: 'Layer up for less' }, { id: 't2', chars: 'Shop the Winter Sale' }] }] };
  assert.equal(copy.bounce(brief, design).verdict, 'BOUNCE');
  const patched = copy.bounce(brief, design, { patches: [{ id: 'P1', kind: 'replace', target: 'B2', from: 'Shop the sale', to: 'Shop the Winter Sale', at: '2026-11-11T10:00:00Z' }] });
  assert.equal(patched.verdict, 'ADMIT WITH PATCHES');
  const accepted = copy.bounce(brief, design, { accepted: [{ unit: 'B2', design: 'Shop the Winter Sale', by: 'Owner' }] });
  assert.equal(accepted.blocking, 0);
  assert.ok(copy.findings(copy.bounce(brief, design)).some((f) => f.sev === 'HIGH'));
});
await t('a form doc: questions and product links with a note are not copy', () => {
  const b = copy.extract('Product to Showcase + Pricing + URL/CTA:\nThe Gift of Warmth\nShop Now\n\nFeature in a grid:\nhttps://shop.example/products/a?variant=4 white\nhttps://shop.example/products/b', { md: true });
  assert.deepEqual(b.units.filter((u) => u.kind === 'copy').map((u) => u.text), ['The Gift of Warmth', 'Shop Now']);
});
await t('a footer is skipped by what it says, whatever the row is called', () => {
  const brief = copy.extract('--- HERO ---\nHeadline: Layer up for less');
  const design = { frame: {}, rows: [
    { id: 'r1', index: 1, name: 'Hero', texts: [{ id: 't1', chars: 'Layer up for less' }] },
    { id: 'r2', index: 2, name: '🎁 Image Gallery Wrapper', texts: [{ id: 't2', chars: 'new arrivals' }, { id: 't3', chars: 'Unsubscribe | Privacy Policy' }] }] };
  const r = copy.bounce(brief, design);
  assert.equal(r.verdict, 'ADMIT');
  assert.equal(r.rows[1].status, 'IGNORED');
});

await t('finds a brand’s emails in Figma with no AI: a whole file (work pages skipped), one page, one email', async () => {
  const { createServer } = await import('node:http');
  const fr = (id, name, w, h) => ({ id, name, type: 'FRAME', absoluteBoundingBox: { width: w, height: h }, children: [{}, {}, {}] });
  const pg1 = { id: '1:1', name: 'Northwind 2026', type: 'CANVAS', children: [fr('2:1', '261117 (NW) Chocolates', 600, 2400), { id: '3:0', name: 'Nov', type: 'SECTION', children: [fr('2:2', '261101 (NW) Gift Guide', 600, 3000)] }, fr('2:9', 'Banner', 1200, 400), fr('2:8', 'gif1', 600, 900)] };
  const pg2 = { id: '1:2', name: '🧪 Tests', type: 'CANVAS', children: [fr('4:1', '261001 (NW) Draft', 600, 2000)] };
  const srv = createServer((req, res) => {
    const u = req.url;
    const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.startsWith('/fg/files/F2?depth=1')) return json({ name: 'NW Emails', document: { children: [{ id: '1:1', name: pg1.name }, { id: '1:2', name: pg2.name }] } });
    if (u.startsWith('/fg/files/F2?depth=4')) return json({ name: 'NW Emails', document: { children: [pg1, pg2] } });
    if (u.startsWith('/fg/files/F2/nodes')) {
      const id = decodeURIComponent(new URL(u, 'http://x').searchParams.get('ids'));
      const all = { '1:1': pg1, '1:2': pg2, '2:1': pg1.children[0], '2:9': pg1.children[2] };
      return json({ nodes: { [id]: { document: all[id] } } });
    }
    res.writeHead(404); res.end('{}');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const prev = process.env.EMAIL_STUDIO_FIGMA_API;
  process.env.EMAIL_STUDIO_FIGMA_API = `http://127.0.0.1:${srv.address().port}/fg`;
  try {
    const scan = await import(pathToFileURL(join(APP, 'studio-template', 'tools', 'scan.mjs')).href + `?t=${Date.now()}`);
    const file = await scan.emailsAt('F2', null, { tok: 'stand-in' });
    assert.deepEqual(file.emails.map((e) => e.name).sort(), ['261101 (NW) Gift Guide', '261117 (NW) Chocolates'], 'emails only (not the banner, not a loose undated gif row), inside sections too, test pages skipped');
    assert.equal(file.emails.find((e) => e.id === '2:1').date, '2026-11-17');
    const page = await scan.emailsAt('F2', '1:1', { tok: 'stand-in' });
    assert.equal(page.kind, 'page');
    assert.equal(page.emails.length, 2);
    const one = await scan.emailsAt('F2', '2:1', { tok: 'stand-in' });
    assert.equal(one.kind, 'email');
    assert.equal(one.emails[0].pageId, '1:1', 'one email knows its page');
    const banner = await scan.emailsAt('F2', '2:9', { tok: 'stand-in' });
    assert.equal(banner.emails.length, 0);
    assert.match(banner.note, /isn’t an email/);
  } finally {
    if (prev === undefined) delete process.env.EMAIL_STUDIO_FIGMA_API; else process.env.EMAIL_STUDIO_FIGMA_API = prev;
    srv.close();
  }
});

await t('reads briefs in linked ClickUp docs, and every client comment: replies, linked tasks, Figma comments on this email only, pasted messages', async () => {
  const { createServer } = await import('node:http');
  const srv = createServer((req, res) => {
    const u = req.url;
    const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.startsWith('/cu/task/T1/comment')) return json({ comments: [{ id: 'c2', date: '1731400000000', user: { username: 'Ana (client)' }, comment_text: 'Change the CTA to Shop the Winter Sale', reply_count: 1 }, { id: 'c1', date: '1731300000000', user: { username: 'PM' }, comment_text: 'Brief attached', reply_count: 0 }] });
    if (u.startsWith('/cu/comment/c2/reply')) return json({ comments: [{ id: 'r1', date: '1731500000000', user: { username: 'Ana (client)' }, comment_text: 'Actually keep Shop the sale' }] });
    if (u.startsWith('/cu/task/T1?')) return json({ id: 'T1', name: 'Winter Sale', url: 'https://app.clickup.com/t/T1', linked_tasks: [{ task_id: 'T1', link_id: 'T2' }], attachments: [], custom_fields: [] });
    if (u.startsWith('/cu/task/T2?')) return json({ id: 'T2', name: 'Winter Sale (client submission)', url: 'https://app.clickup.com/t/T2', linked_tasks: [{ task_id: 'T2', link_id: 'T1' }], attachments: [], custom_fields: [] });
    if (u.startsWith('/cu/task/T2/comment')) return json({ comments: [{ id: 'd1', date: '1731300000000', user: { username: 'PM' }, comment_text: 'Brief attached', reply_count: 0 }, { id: 'd2', date: '1731600000000', user: { username: 'Ana (client)' }, comment_text: 'Please add: Free shipping over $75', reply_count: 0 }] });
    if (u.startsWith('/v3/workspaces/901/docs/dc1/pages/pg1')) return json({ id: 'pg1', name: 'Northwind - Snug Season', content: 'Subject:\nSnug Season\n\nPreview Text:\nEasy gifting with cashmere\n\nuse template: 260828 (NW) New Loungewear\nhttps://shop.example/products/32680-garment-dyed-hoodie?variant=4' });
    if (u.startsWith('/cu/list/L9/task')) return json({ tasks: [{ id: 'cu1', name: '(AG) 261117 | Northwind - Chocolates & Teas', url: 'https://app.clickup.com/t/cu1', status: { status: 'to do', type: 'open' }, custom_fields: [] }, { id: 'cu2', name: '(AG) 261118 | Fernhill - Gift Guide', status: { status: 'to do', type: 'open' }, custom_fields: [] }], last_page: true });
    if (u.startsWith('/as/projects/P9/tasks')) return json({ data: [
      { gid: '1200000000000713', name: 'Chocolates & Teas', permalink_url: 'https://app.asana.com/0/P9/1200000000000713', custom_fields: [{ name: 'Account (PD)', display_value: 'Northwind' }, { name: 'Status (PD)', display_value: 'Ok To Design' }], memberships: [] },
      { gid: '1200000000000799', name: 'New Arrivals', permalink_url: 'https://app.asana.com/0/P9/1200000000000799', custom_fields: [{ name: 'Account (PD)', display_value: 'Northwind' }, { name: 'Status (PD)', display_value: 'Ok To Design' }], memberships: [] },
      { gid: '1220431957625800', name: 'Holiday Hours', custom_fields: [{ name: 'Account (PD)', display_value: 'Fernhill' }], memberships: [] }], next_page: null });
    if (u.startsWith('/fg/files/F1/nodes')) return json({ nodes: { '9:5': { document: { id: '9:5', name: 'Email v2', type: 'FRAME', children: [{ id: '9:6', name: 'Hero', type: 'FRAME', children: [] }] } } } });
    if (u.startsWith('/fg/files/F1/comments')) return json({ comments: [
      { id: 'k1', message: 'Headline bigger please', created_at: '2026-11-10T10:00:00Z', user: { handle: 'Ana' }, client_meta: { node_id: '9:5' } },
      { id: 'k2', parent_id: 'k1', message: 'And bold', created_at: '2026-11-10T11:00:00Z', user: { handle: 'Ana' } },
      { id: 'k3', message: 'Another email', created_at: '2026-11-10T12:00:00Z', user: { handle: 'Ana' }, client_meta: { node_id: '7:7' } },
      { id: 'k4', message: 'Hero photo darker', created_at: '2026-11-10T13:00:00Z', user: { handle: 'Ana' }, client_meta: { node_id: '9:6' } }] });
    res.writeHead(404); res.end('{}');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${srv.address().port}`;
  const env = { EMAIL_STUDIO_ASANA_API: process.env.EMAIL_STUDIO_ASANA_API, EMAIL_STUDIO_CLICKUP_API: process.env.EMAIL_STUDIO_CLICKUP_API, EMAIL_STUDIO_FIGMA_API: process.env.EMAIL_STUDIO_FIGMA_API, EMAIL_STUDIO_CLICKUP_V3: process.env.EMAIL_STUDIO_CLICKUP_V3 };
  process.env.EMAIL_STUDIO_CLICKUP_API = `${at}/cu`;
  process.env.EMAIL_STUDIO_FIGMA_API = `${at}/fg`;
  try {
    const q = `?t=${Date.now()}`;
    process.env.EMAIL_STUDIO_ASANA_API = `${at}/as`;
    const pmc = await import(pathToFileURL(join(APP, 'studio-template', 'tools', 'pm-client.mjs')).href + q);
    // two boards: the internal ClickUp list (name filter) + the client's Asana project (field filter); one card per email
    const two = await pmc.listTasks({ slug: 'none', pm: { tool: 'clickup', clickup: { listId: 'L9' }, nameFilter: 'Northwind', sources: [{ tool: 'asana', asana: { projectGid: 'P9' }, fieldFilter: { field: 'Account (PD)', value: 'Northwind' } }] } }, { tok: { clickup: 'stand-in', asana: 'stand-in' } });
    assert.deepEqual(two.errors, []);
    assert.deepEqual(two.map((x) => `${x.src}:${x.name}`), ['0:(AG) 261117 | Northwind - Chocolates & Teas', '1:New Arrivals']);
    assert.equal(two[0].alsoIn[0].id, '1200000000000713', 'the same email on Asana is linked to the ClickUp card');
    assert.equal(pmc.pmFor({ pm: { tool: 'clickup', sources: [{ tool: 'asana', statusField: 'Status (PD)' }] } }, two[1]).statusField, 'Status (PD)');
    const cs = await pmc.getComments({ pm: { tool: 'clickup' } }, 'T1', 'stand-in-token');
    assert.deepEqual(cs.map((c) => c.text), ['Brief attached', 'Change the CTA to Shop the Winter Sale'], 'oldest first');
    assert.equal(cs[1].replies[0].text, 'Actually keep Shop the sale', 'the threaded reply is read');
    const fig = await import(pathToFileURL(join(APP, 'studio-template', 'tools', 'figma.mjs')).href + q);
    const fc = await fig.comments('F1', 'stand-in-token');
    assert.equal(fc.length, 3);
    assert.equal(fc.find((c) => c.id === 'k1').replies[0].text, 'And bold');
    assert.equal(fc.find((c) => c.id === 'k1').nodeId, '9:5');
    // a brief that only links to a ClickUp doc: the doc is read as the brief
    process.env.EMAIL_STUDIO_CLICKUP_V3 = `${at}/v3`;
    const docs = await import(pathToFileURL(join(APP, 'studio-template', 'tools', 'docs.mjs')).href + q);
    assert.deepEqual(docs.docLinks('Copy interno: [https://app.clickup.com/901/v/dc/dc1/pg1](https://app.clickup.com/901/v/dc/dc1/pg1)'), ['https://app.clickup.com/901/v/dc/dc1/pg1']);
    const dt = await docs.docText('https://app.clickup.com/901/v/dc/dc1/pg1', { tok: 'stand-in' });
    const withDoc = { notes: `Copy interno: https://app.clickup.com/901/v/dc/dc1/pg1\n\n--- Linked doc: ${dt.name} ---\n${dt.text}`, due: '2026-11-18', fields: {} };
    const rd = readiness(withDoc, { tool: 'clickup', statusField: '(status)' }, { website: 'https://shop.example' });
    assert.equal(rd.brief.subject, 'Snug Season');
    assert.equal(rd.brief.preview, 'Easy gifting with cashmere');
    assert.equal(rd.brief.template, '260828 (NW) New Loungewear');
    assert.equal(rd.brief.productLinks.length, 1);
    assert.ok(!rd.flags.includes('no subject line'));
    // the whole reader, as the review job runs it: a studio with a ClickUp brand and both tokens
    const st = mkdtempSync(join(tmpdir(), 'es-comments-'));
    try {
      cpSync(join(APP, 'studio-template'), st, { recursive: true });
      const fs0 = await import('node:fs'); const { mkdirSync, writeFileSync } = fs0;
      mkdirSync(join(st, 'brands', 'acme', 'emails', 'T1'), { recursive: true });
      mkdirSync(join(st, 'secrets'), { recursive: true });
      writeFileSync(join(st, 'brands', 'acme', 'brand.json'), JSON.stringify({ name: 'Acme', slug: 'acme', pm: { tool: 'clickup', clickup: { listId: 'L1' } }, figma: { fileKey: 'F1' } }));
      writeFileSync(join(st, 'brands', 'acme', 'emails', 'T1', 'build.json'), JSON.stringify({ fileKey: 'F1', nodeId: '9:5' }));
      writeFileSync(join(st, 'brands', 'acme', 'emails', 'T1', 'pasted.json'), JSON.stringify([{ at: '2026-11-11T09:00:00Z', by: 'Ana', source: 'Pasted · Slack', text: 'Love it' }]));
      writeFileSync(join(st, 'secrets', 'connections.json'), JSON.stringify({ clickup: { token: 'stand-in' }, figma: { token: 'stand-in' } }));
      // async: the stand-in API runs in this process, so a blocking call would starve it
      const { execFile } = await import('node:child_process');
      const r = JSON.parse(await new Promise((ok, no) => execFile(process.execPath, [join(st, 'tools', 'comments.mjs'), 'acme', 'T1'], { env: { ...process.env, EMAIL_STUDIO_DIR: st }, encoding: 'utf8' }, (e, out) => (e ? no(e) : ok(out)))));
      const texts = r.comments.map((c) => `${c.source}: ${c.text.trim()}`);
      assert.ok(texts.includes('ClickUp · linked task: Please add: Free shipping over $75'), `reads the linked task: ${JSON.stringify(r)}`);
      assert.equal(texts.filter((x) => /Brief attached/.test(x)).length, 1, 'the same comment on both tasks is listed once');
      assert.ok(texts.includes('ClickUp: Actually keep Shop the sale'), 'reads threaded replies');
      assert.ok(texts.includes('Figma: Hero photo darker') && texts.includes('Figma: Headline bigger please') && texts.includes('Figma: And bold'), 'Figma comments on the frame and inside it, with replies');
      assert.ok(!texts.some((x) => /Another email/.test(x)), 'not comments on other emails');
      assert.ok(texts.includes('Pasted · Slack: Love it'));
      assert.deepEqual(r.notChecked, []);
    } finally {
      rmSync(st, { recursive: true, force: true });
    }
  } finally {
    Object.assign(process.env, Object.fromEntries(Object.entries(env).map(([k, v]) => [k, v ?? ''])));
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k];
    srv.close();
  }
});

await t('Monday: boards, columns, items (two pages) in the task shape, updates with replies, links, and the write path', async () => {
  const { createServer } = await import('node:http');
  const mock = await import(pathToFileURL(join(BUILD, 'mock-monday.mjs')).href);
  const srv = createServer(mock.mondayApi);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const api = `http://127.0.0.1:${srv.address().port}`;
  const prev = process.env.EMAIL_STUDIO_MONDAY_API;
  process.env.EMAIL_STUDIO_MONDAY_API = api;
  try {
    const q = `?m=${Date.now()}`;
    const pmc = await import(pathToFileURL(join(APP, 'studio-template', 'tools', 'pm-client.mjs')).href + q);
    const tok = { monday: 'test-token' };
    // setup pickers
    const me = await pmc.whoami('monday', tok);
    assert.equal(me.name, 'Test Designer');
    assert.deepEqual(me.workspaces, [{ id: '77', name: 'Example Agency' }]);
    const boards = await pmc.listProjects('monday', '77', tok);
    assert.deepEqual(boards.map((x) => x.name), ['Example Agency / Northwind · Email Design', 'Main workspace / Other client'], 'subitem boards are left out');
    const fields = await pmc.listFields('monday', mock.BOARD, tok);
    assert.deepEqual(fields.find((f) => f.name === 'Status').options, ['Ok To Design', 'Missing Info', 'Requires Edits', 'Done']);
    assert.deepEqual(fields.find((f) => f.name === 'Kind').options, ['Campaign', 'Flow']);
    assert.deepEqual(fields.find((f) => f.name === '(section)').options, ['To Design', 'Missing Information', 'Done']);
    await assert.rejects(pmc.whoami('monday', 'wrong-token'), (e) => e.status === 401);
    // the board's items, every page, open ones only, in the same shape as Asana and ClickUp tasks
    const b = { slug: 'none', name: 'Northwind', pm: { tool: 'monday', monday: { boardId: mock.BOARD }, statusField: 'Status', ready: ['Ok To Design'], edits: ['Requires Edits'], designed: ['Done'] } };
    const tasks = await pmc.listTasks(b, { tok });
    assert.deepEqual(tasks.map((x) => x.name), ['Winter Layers', 'Holiday Hours'], 'the done item is left out');
    const w = tasks[0];
    for (const k of ['id', 'name', 'url', 'due', 'section', 'status', 'fields', 'notes', 'completed', 'completedAt', 'modifiedAt']) assert.ok(k in w, `task has ${k}`);
    assert.equal(w.id, '9876543210');
    assert.equal(w.status, 'Ok To Design');
    assert.equal(w.section, 'To Design');
    assert.equal(w.fields.Kind, 'Campaign');
    assert.equal(w.url, `https://example.monday.com/boards/${mock.BOARD}/pulses/9876543210`);
    assert.deepEqual(w.assignees, ['Pat Designer']);
    assert.equal(w.due, w.fields['Send date'], 'the due date is the send-date column, not the first date column');
    assert.equal(w.modifiedAt, '2026-11-16T10:00:00.000Z');
    const rd = readiness(w, pmc.pmFor(b, w), { website: 'https://northwind.example' });
    assert.equal(rd.state, 'ready');
    assert.equal(rd.brief.subject, 'Layers for the cold snap');
    assert.equal(rd.brief.productLinks.length, 2);
    const recent = await pmc.listTasks(b, { tok, sinceIso: '2026-01-01T00:00:00Z' });
    assert.equal(recent.length, 3, 'the rules sweep also reads done items (second page)');
    assert.ok(recent[2].completed);
    // one item: subitems and files; its updates and replies as comments, oldest first
    const one = await pmc.getTask(b, '9876543210', tok);
    assert.deepEqual(one.subtasks, [{ id: '9876543299', name: 'Hero photo', notes: '', completed: true }]);
    assert.equal(one.attachments[0].download, 'https://files.example/hero.jpg?signed=1');
    assert.equal(one.attachments[0].host, 'monday');
    const cs = await pmc.getComments(b, '9876543210', tok);
    assert.deepEqual(cs.map((c) => c.text), ['Brief attached', 'Change the CTA to Shop the layers']);
    assert.equal(cs[1].replies[0].text, 'Actually keep Shop now');
    assert.equal(cs[1].by, 'Ana (client)');
    // a brief in a linked Monday doc
    const docs = await import(pathToFileURL(join(APP, 'studio-template', 'tools', 'docs.mjs')).href + q);
    assert.deepEqual(docs.docLinks('Copy: https://northwind.monday.com/docs/555 and more'), ['https://northwind.monday.com/docs/555']);
    const md = await docs.docText('https://northwind.monday.com/docs/555', { tok: 'test-token' });
    assert.deepEqual([md.name, md.text], ['Winter Layers copy', 'Subject:\nLayers for the cold snap']);
    await assert.rejects(pmc.mondayQuery('mutation { create_update(item_id: 1, body: "x") { id } }', {}, 'test-token'), /read-only/);
    // which board an id belongs to: Monday item ids are ~10 digits, Asana ids 16, ClickUp ids have letters
    const mixed = { slug: 'none', pm: { tool: 'clickup', sources: [{ tool: 'monday' }, { tool: 'asana' }] } };
    assert.deepEqual(['9876543210', '1200000000000713', '86abc12de'].map((id) => pmc.boardFor(mixed, id).tool), ['monday', 'asana', 'clickup']);
    assert.equal(pmc.boardFor({ slug: 'none', pm: { tool: 'clickup', sources: [{ tool: 'asana' }] } }, '1200000000000713').tool, 'asana');
    // links
    const { parsePmLink, boardPm } = await import(pathToFileURL(join(APP, 'studio-template', 'tools', 'pmlinks.mjs')).href + q);
    const bl = parsePmLink(`https://northwind.monday.com/boards/${mock.BOARD}`);
    assert.deepEqual([bl.tool, bl.kind, bl.id], ['monday', 'board', mock.BOARD]);
    const il = parsePmLink(`https://northwind.monday.com/boards/${mock.BOARD}/pulses/9876543210`);
    assert.deepEqual([il.tool, il.kind, il.id, il.board], ['monday', 'task', '9876543210', mock.BOARD]);
    const vl = parsePmLink(`https://northwind.monday.com/boards/${mock.BOARD}/views/55501/pulses/9876543211?x=1`);
    assert.deepEqual([vl.kind, vl.id], ['task', '9876543211']);
    assert.equal(boardPm(il).monday.boardId, mock.BOARD);
    assert.equal(boardPm({ ...bl, name: 'Northwind · Email Design' }).monday.boardName, 'Northwind · Email Design');
    // the one write path (the app's "Send to designer"): an update on the item, then the status column by its label id
    const st = mkdtempSync(join(tmpdir(), 'es-monday-'));
    try {
      const fs0 = await import('node:fs'); const { mkdirSync, writeFileSync } = fs0;
      mkdirSync(join(st, 'secrets'), { recursive: true });
      writeFileSync(join(st, 'CLAUDE.md'), '');
      writeFileSync(join(st, 'secrets', 'connections.json'), JSON.stringify({ monday: { token: 'test-token' } }));
      const code = `const w = await import(${JSON.stringify(pathToFileURL(join(APP, 'server', 'lib', 'pmwrite.mjs')).href)});
await w.postComment('monday', '9876543210', 'Changes needed:\\n1. <b>bigger</b> headline');
const set = await w.setStatus('monday', '9876543210', 'requires edits', { column: 'Status' });
const missing = await w.setStatus('monday', '9876543210', 'senior revising', { column: 'Status' });
const now = await w.getStatus('monday', '9876543210', { column: 'Status' });
console.log(JSON.stringify({ set, missing, now }));`;
      const { execFile } = await import('node:child_process');
      const out = JSON.parse(await new Promise((ok, no) => execFile(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, EMAIL_STUDIO_DIR: st, EMAIL_STUDIO_MONDAY_API: api }, encoding: 'utf8' }, (e, o, er) => (e ? no(new Error(er || e.message)) : ok(o)))));
      assert.equal(out.now, 'Requires Edits', 'the status was set and read back');
      assert.match(out.missing.skipped, /no “senior revising” label/, 'a missing label is reported, never created');
      const up = mock.writes.find((x) => /create_update/.test(x.query));
      assert.equal(up.variables.body, 'Changes needed:<br>1. &lt;b&gt;bigger&lt;/b&gt; headline');
      const ch = mock.writes.find((x) => /change_simple_column_value/.test(x.query));
      assert.deepEqual([ch.variables.board, ch.variables.col, ch.variables.val], [mock.BOARD, 'status', '2']);
    } finally {
      rmSync(st, { recursive: true, force: true });
    }
  } finally {
    if (prev === undefined) delete process.env.EMAIL_STUDIO_MONDAY_API; else process.env.EMAIL_STUDIO_MONDAY_API = prev;
    srv.close();
  }
});

await t('a new version of the app opens the same studio: each person’s brands and settings are remembered', async () => {
  const { execFileSync } = await import('node:child_process');
  const { mkdirSync, writeFileSync, renameSync } = await import('node:fs');
  const home = mkdtempSync(join(tmpdir(), 'es-home-'));
  try {
    const env = { ...process.env, HOME: home, USERPROFILE: home };
    delete env.EMAIL_STUDIO_DIR;
    delete env.EMAIL_STUDIO_HOME;
    const init = () => execFileSync(process.execPath, [join(APP, 'server', 'server.mjs'), '--init'], { env, encoding: 'utf8' });
    assert.match(init(), /\(new\)/);
    const first = JSON.parse(readFileSync(join(home, '.email-studio', 'location.json'), 'utf8')).studio;
    assert.ok(existsSync(join(first, 'CLAUDE.md')));
    // the person's own things
    mkdirSync(join(first, 'brands', 'acme'), { recursive: true });
    writeFileSync(join(first, 'brands', 'acme', 'brand.json'), '{"name":"Acme","slug":"acme"}');
    writeFileSync(join(first, 'data', 'settings.json'), '{"reviewer":"Sam","setupDone":true}');
    // the studio lives wherever the person keeps it: the app follows what it remembers
    const moved = join(home, 'elsewhere', 'studio');
    mkdirSync(join(home, 'elsewhere'));
    renameSync(first, moved);
    writeFileSync(join(home, '.email-studio', 'location.json'), JSON.stringify({ studio: moved }));
    assert.match(init(), /already there, kept as it is/);
    assert.equal(JSON.parse(readFileSync(join(moved, 'data', 'settings.json'), 'utf8')).reviewer, 'Sam');
    assert.ok(existsSync(join(moved, 'brands', 'acme', 'brand.json')));
    assert.ok(!existsSync(first), 'no second, empty studio was created');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

await t('the brand extractor reads a website and finds the brand’s own emails in a shared Figma file', async () => {
  const { siteFromHtml } = await import(pathToFileURL(join(APP, 'studio-template', 'tools', 'site.mjs')).href);
  const s = siteFromHtml('<html><head><title>Shop Wool Coats | Northwind</title><meta name="description" content="Wool coats for cold mornings."><style>h1{font-family:"Canela",serif;color:#1f3a2e} body{font-family:Inter,sans-serif}</style><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400"></head><body><nav><a href="/c">Coats</a><a href="/k">Knitwear</a></nav><script>Shopify.theme={}</script></body></html>', 'https://northwind.example/');
  assert.equal(s.name, 'Northwind');
  assert.equal(s.platform, 'Shopify');
  assert.deepEqual(s.nav, ['Coats', 'Knitwear']);
  assert.ok(s._fonts.Canela && s._fonts.Inter && s._colours['#1f3a2e']);
  const { codeOf, isEmailFrame } = await import(pathToFileURL(join(APP, 'studio-template', 'tools', 'scan.mjs')).href);
  const { parsePmLink } = await import(pathToFileURL(join(APP, 'studio-template', 'tools', 'pmlinks.mjs')).href);
  assert.deepEqual([parsePmLink('https://app.clickup.com/9010000001/v/li/901700000001').kind, parsePmLink('https://app.clickup.com/t/86abc12de').kind, parsePmLink('https://app.asana.com/1/1200000000000001/project/1200000000000002/task/1200000000000713').kind, parsePmLink('https://app.asana.com/0/1200000000000002/list').kind], ['board', 'task', 'task', 'board']);
  assert.equal(parsePmLink('https://app.clickup.com/9010000001/v/li/901700000001').id, '901700000001');
  assert.equal(parsePmLink('https://app.asana.com/1/1200000000000001/project/1200000000000002/task/1200000000000713').id, '1200000000000713');
  assert.ok(parsePmLink('https://trello.com/b/abc/board').error);
  assert.equal(codeOf(['261020 (NW) Fall Layers', '261101 (NW) Gift Guide', '260101 (FH) Other brand']), '(NW)');
  assert.ok(isEmailFrame({ width: 600, height: 3200 }) && !isEmailFrame({ width: 1440, height: 900 }));
});

await t('photos are sent to Figma’s upload link by the studio’s own uploader (curl is blocked for agents)', async () => {
  const { createServer } = await import('node:http');
  const { writeFileSync } = await import('node:fs');
  let got = '';
  const srv = createServer((req, res) => { let b = ''; req.setEncoding('latin1'); req.on('data', (d) => (b += d)); req.on('end', () => { got = `${req.method} ${req.url} ${req.headers['content-type']}\n${b}`; res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"imageHash":"abc123"}'); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}/mcp/upload/`;
  process.env.EMAIL_STUDIO_FIGMA_UPLOAD = base;
  try {
    const up = await import(pathToFileURL(join(APP, 'studio-template', 'tools', 'upload.mjs')).href + `?t=${Date.now()}`);
    const f = join(tmpdir(), `es-up-${Date.now()}.jpg`);
    writeFileSync(f, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    const r = await up.uploadOne(f, `${base}x1/submit?scaleMode=FILL`);
    assert.equal(r.imageHash, 'abc123');
    assert.match(got, /^POST \/mcp\/upload\/x1\/submit\?scaleMode=FILL multipart\/form-data/);
    assert.match(got, /name="file"; filename="es-up-/);
    await assert.rejects(up.uploadOne(f, 'https://evil.example/upload'), /Not a Figma upload link/);
    rmSync(f, { force: true });
  } finally {
    delete process.env.EMAIL_STUDIO_FIGMA_UPLOAD;
    srv.close();
  }
});

await t('the library sorts templates the Auto-Sorter way and puts rows on the right shelves', async () => {
  const L = await import(pathToFileURL(join(APP, 'studio-template', 'tools', 'library.mjs')).href);
  const a = L.sortOf({ name: '261127 (NW) Black Friday #3', date: '2026-11-27', height: 3600 });
  assert.deepEqual([a.group, a.category, a.length, a.language, a.year], ['Black Friday / Cyber 2026', 'Sale', 'Medium', 'EN', '2026']);
  assert.equal(L.sortOf({ name: '260110 (NW) Welcome flow #2', date: '2026-01-10' }).group, 'Flow · Welcome');
  assert.equal(L.sortOf({ name: '260707 (NW) Polos II (STORE)', date: '2026-07-07', store: true }).category, 'Store');
  assert.equal(L.sortOf({ name: '260312 (NW) New Arrivals', date: '2026-03-12', height: 1500 }).group, 'March 2026');
  assert.deepEqual(['🚣 Logo Center (Row For Content Columns)', '🚣 Hero', '🚣 Title, Paragraph, Button (Row For Content Columns)', '🚣 Captioned Two Images (Row For Content Columns)', '🎁 Image Gallery Wrapper'].map((n, i) => L.shelfOf(n, i, 5)), ['Headers', 'Heroes', 'Text + CTA', 'Product grids', 'Footers']);
});

// ---- integration: the server + pipeline with stand-ins ---------------------------------------------------------------
const tmp = mkdtempSync(join(tmpdir(), 'es-selftest-'));
const studio = join(tmp, 'studio');
const procs = [];
const start = (args, env) => {
  const p = spawn(process.execPath, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  procs.push(p);
  return p;
};
// 4800–4899 only (port 5000 is taken by AirPlay on macOS)
const port = 4800 + Math.floor(Math.random() * 50);
const mockPort = port + 50;
const cleanup = () => {
  for (const p of procs) p.kill();
  rmSync(tmp, { recursive: true, force: true });
};
process.on('exit', cleanup);
try {
  start([join(BUILD, 'mock-asana.mjs'), String(mockPort)], {});
  start([join(BUILD, 'mock-slack.mjs'), String(mockPort + 1)], {});
  start([join(BUILD, 'mock-klaviyo.mjs'), String(mockPort + 2)], {});
  // a stand-in for Pinterest's public search and its picture host (Find references)
  const pinSeen = [];
  {
    const { createServer } = await import('node:http');
    const pin = (id, title, w, h, extra = {}) => ({ id, type: 'pin', grid_title: title, link: `https://shop.example/${id}`, domain: 'shop.example', dominant_color: '#e8dccb', images: { '236x': { url: `http://127.0.0.1:${mockPort + 3}/img/${id}-s.jpg`, width: 236, height: Math.round((236 * h) / w) }, '474x': { url: `http://127.0.0.1:${mockPort + 3}/img/${id}-m.jpg`, width: 474, height: Math.round((474 * h) / w) }, '736x': { url: `http://127.0.0.1:${mockPort + 3}/img/${id}.jpg`, width: 736, height: Math.round((736 * h) / w) } }, ...extra });
    createServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      if (u.pathname.startsWith('/img/')) { res.writeHead(200, { 'content-type': 'image/jpeg' }); return res.end(Buffer.alloc(4000, u.pathname.length)); }
      if (u.pathname === '/resource/BaseSearchResource/get/') {
        const o = JSON.parse(u.searchParams.get('data')).options;
        pinSeen.push(o);
        if (/broken/.test(o.query)) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"resource_response":{}}'); }
        const page2 = !!o.bookmarks;
        const results = page2 ? [pin('1000000000004', 'Second page email', 600, 1800)] : [pin('1000000000001', 'A wide banner', 1200, 600), pin('1000000000002', 'Skincare welcome email', 600, 2400), pin('1000000000003', 'An advert', 600, 2000, { is_promoted: true })];
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ resource_response: { data: { results }, bookmark: page2 ? '-end-' : 'BOOK2' } }));
      }
      res.writeHead(404); res.end('{}');
    }).listen(mockPort + 3, '127.0.0.1').unref();
  }
  start([join(APP, 'server', 'server.mjs'), '--no-open', '--port', String(port)], { EMAIL_STUDIO_DIR: studio, EMAIL_STUDIO_PINTEREST_API: `http://127.0.0.1:${mockPort + 3}`, EMAIL_STUDIO_CLAUDE: join(BUILD, 'fake-claude.mjs'), EMAIL_STUDIO_KLAVIYO_API: `http://127.0.0.1:${mockPort + 2}/api`, EMAIL_STUDIO_ASANA_API: `http://127.0.0.1:${mockPort}`, EMAIL_STUDIO_SLACK_API: `http://127.0.0.1:${mockPort + 1}` });
  const base = `http://localhost:${port}`;
  const call = async (path, method = 'GET', body) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-studio': '1' }, body: body && JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status });
    return j;
  };
  const idle = async () => {
    for (let i = 0; i < 120; i++) {
      const s = await call('/api/state');
      if (!s.current && !s.queue.length) return s;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('the queue never went idle');
  };
  for (let i = 0; i < 40; i++) {
    try {
      await call('/api/ping');
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  await t('a new studio is created from the template', () => assert.ok(existsSync(join(studio, 'CLAUDE.md')) && existsSync(join(studio, 'tools', 'pm.mjs'))));
  await t('setup reports Claude and Figma', async () => {
    const s = await call('/api/setup');
    assert.equal(s.claude.loggedIn, true);
    assert.equal(s.figmaMcp.connected, true);
  });
  await t('a wrong token is refused with a clear message', async () => {
    await assert.rejects(call('/api/connections/asana', 'PUT', { token: 'nope' }), /didn't accept that token/);
  });
  await t('a token is saved but never returned', async () => {
    const r = await call('/api/connections/asana', 'PUT', { token: 'test-token' });
    assert.equal(r.connections.asana.set, true);
    assert.ok(!JSON.stringify(r).includes('test-token'));
  });
  await t('requests from other sites are refused', async () => {
    const r = await fetch(`${base}/api/settings`, { method: 'PUT', body: '{}' });
    assert.equal(r.status, 403);
  });
  await t('a brand is created', async () => {
    const b = await call('/api/brands', 'POST', { name: 'Northwind Apparel', code: 'NW', website: 'https://northwind.example', pm: { tool: 'asana', statusField: 'Status', ready: ['Ok To Design'], edits: ['Requires Edits'], designed: ['Approved'], asana: { workspaceGid: 'w1', projectGid: 'p1' } }, figma: { fileUrl: 'https://www.figma.com/design/AbCdEf123/x' } });
    assert.equal(b.slug, 'northwind-apparel');
    assert.equal(b.figma.fileKey, 'AbCdEf123');
  });
  await t('the board syncs with readiness', async () => {
    const r = await call('/api/brands/northwind-apparel/sync', 'POST');
    assert.equal(r.count, 4);
    assert.deepEqual(r.becameReady.sort(), ['101', '102', '104']);
  });
  const wk = (await call('/api/week?brand=northwind-apparel')).week;
  await t('plan → build → changes → approve', async () => {
    await call('/api/jobs', 'POST', { type: 'plan', brand: 'northwind-apparel', week: wk });
    await idle();
    await call('/api/jobs', 'POST', { type: 'build', brand: 'northwind-apparel', target: '101', week: wk });
    await idle();
    let e = await call('/api/emails/northwind-apparel/101');
    assert.equal(e.status.state, 'in-review');
    assert.equal(e.assets.saved, 1, 'the file attached to the task was pulled before the build');
    assert.ok(existsSync(join(studio, 'brands', 'northwind-apparel', 'emails', '101', 'assets', '01 hero (client).jpg')));
    const served = await fetch(`${base}/assets/northwind-apparel/101/${encodeURIComponent('01 hero (client).jpg')}`);
    assert.equal(served.status, 200);
    assert.equal(e.status.version, 1);
    await assert.rejects(call('/api/emails/northwind-apparel/101/review', 'POST', { decision: 'changes', note: '' }), /Write what should change/);
    await call('/api/emails/northwind-apparel/101/review', 'POST', { decision: 'changes', note: 'Swap rows 2 and 3' });
    await idle();
    e = await call('/api/emails/northwind-apparel/101');
    assert.equal(e.status.version, 2);
    await call('/api/emails/northwind-apparel/101/review', 'POST', { decision: 'approve' });
    const s = await idle();
    e = await call('/api/emails/northwind-apparel/101');
    assert.equal(e.status.state, 'approved');
    assert.ok(s.recent.every((j) => j.status === 'done'), s.recent.map((j) => `${j.type}:${j.status}:${j.error}`).join(' '));
  });
  await t('Claude sees and drives the studio through the connector (mcp.mjs)', async () => {
    const p = spawn(process.execPath, [join(APP, 'server', 'mcp.mjs')], { env: { ...process.env, EMAIL_STUDIO_PORT: String(port), EMAIL_STUDIO_DIR: studio, EMAIL_STUDIO_HOME: join(tmp, 'home') }, stdio: ['pipe', 'pipe', 'pipe'] });
    procs.push(p);
    let buf = '';
    const waiting = new Map();
    p.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const msg = JSON.parse(buf.slice(0, i));
        buf = buf.slice(i + 1);
        waiting.get(msg.id)?.(msg);
      }
    });
    let n = 0;
    const rpc = (method, params) => new Promise((ok) => { const id = ++n; waiting.set(id, ok); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
    const tool = async (name, args = {}) => {
      const r = (await rpc('tools/call', { name, arguments: args })).result;
      if (r.isError) throw new Error(r.content[0].text);
      return JSON.parse(r.content[0].text);
    };
    const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'selftest', version: '0' } });
    assert.equal(init.result.serverInfo.name, 'email-studio');
    p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    const names = (await rpc('tools/list')).result.tools.map((x) => x.name);
    for (const x of ['studio_slack', 'studio_status', 'studio_activity', 'studio_wait', 'studio_emails', 'studio_email', 'studio_run', 'studio_send_changes', 'studio_request', 'studio_batch', 'studio_api', 'studio_start']) assert.ok(names.includes(x), `tool ${x}`);
    const st = await tool('studio_status');
    assert.equal(st.running, true);
    assert.ok(st.brands.some((b) => b.slug === 'northwind-apparel'), 'sees the brand');
    const wkAll = await tool('studio_emails', { brand: 'northwind-apparel' });
    assert.ok(JSON.stringify(wkAll).includes('101'), 'sees the week\'s emails');
    const e = await tool('studio_email', { brand: 'northwind-apparel', id: '101' });
    assert.equal(e.status.state, 'approved', 'sees what the app did to an email');
    const job = await tool('studio_run', { type: 'ping' });
    assert.equal(job.type, 'ping');
    const done = await tool('studio_wait', { job_id: job.id, seconds: 30 });
    assert.equal(done.done, true, 'waits for a job to finish');
    const act = await tool('studio_activity', { limit: 200 });
    assert.ok(act.feed.length > 0, 'reads the activity feed');
    await assert.rejects(tool('studio_api', { method: 'GET', path: '/etc/passwd' }), /must start with \/api\//);
    assert.ok(!existsSync(join(tmp, 'home', 'location.json')), 'a test run never touches the person\'s ~/.email-studio');
    p.kill();
  });
  await t('Slack: catches requests, thread feedback and approvals in a watched channel, never the team or bots', async () => {
    await assert.rejects(call('/api/connections/slack', 'PUT', { token: 'xoxb-wrong' }), /didn't accept that token/);
    const r = await call('/api/connections/slack', 'PUT', { token: 'xoxb-test' });
    assert.equal(r.connections.slack.set, true);
    assert.ok(!JSON.stringify(r).includes('xoxb-test'), 'the token is never sent back');
    const chans = await call('/api/slack/channels');
    assert.deepEqual(chans.map((c) => [c.name, c.shared]), [['client-email-design', true]]);
    await call('/api/slack', 'PUT', { channels: [{ id: 'C0CLIENT1', name: 'client-email-design', brand: 'northwind-apparel' }], team: ['UTEAM01'] });
    const first = await call('/api/slack/check', 'POST');
    assert.equal(first.found, 3, JSON.stringify(first));
    assert.equal(first.briefed, 1, 'the request in a channel tied to a brand became a brief by itself');
    const box = await call('/api/slack/inbox');
    assert.deepEqual(box.map((x) => x.kind).sort(), ['approval', 'feedback'], 'only feedback and the approval wait for a person');
    const req = (await call('/api/slack/inbox?all=1')).find((x) => x.kind === 'request');
    assert.ok(!(await call('/api/slack/inbox?all=1')).some((x) => /^ok$|v1 of Gift Guide|bot posted/.test(x.text)), 'not "ok", not the team, not bots');
    assert.equal(req.userName, 'Nora (client)');
    assert.ok(req.links.some((l) => l.includes('docs.google.com')));
    assert.ok(req.text.includes('Winter Welcome brief (https://docs.google.com'), 'Slack link markup is made readable');
    assert.equal(req.state, 'done');
    assert.equal(req.auto, true);
    assert.equal(req.briefs?.length, 1, JSON.stringify(req));
    assert.equal((await call('/api/slack/check', 'POST')).found, 0, 'a message is caught once');
    // with the switch off, a new request waits in the bar
    await call('/api/slack', 'PUT', { autoBrief: false });
    await fetch(`http://127.0.0.1:${mockPort + 1}/post`, { method: 'POST', body: JSON.stringify({ text: 'Could you design the Spring Teaser email for next week? Subject: Spring is coming' }) });
    const second = await call('/api/slack/check', 'POST');
    assert.equal(second.found, 1, JSON.stringify(second));
    assert.equal(second.briefed, 0);
    const spring = (await call('/api/slack/inbox')).find((x) => /Spring Teaser/.test(x.text));
    assert.ok(spring && spring.kind === 'request');
    await call(`/api/slack/inbox/${spring.key}/dismiss`, 'POST', {});
    await call('/api/slack', 'PUT', { autoBrief: true });
    const fb = box.find((x) => x.kind === 'feedback');
    await assert.rejects(call(`/api/slack/inbox/${fb.key}/feedback`, 'POST', {}), /Pick the email/);
    await call(`/api/slack/inbox/${fb.key}/feedback`, 'POST', { email: '101' });
    const pasted = JSON.parse(readFileSync(join(studio, 'brands', 'northwind-apparel', 'emails', '101', 'pasted.json'), 'utf8'));
    assert.ok(pasted.some((p) => /scarf/.test(p.text) && /Slack/.test(p.source) && p.by === 'Nora (client)'));
    await call(`/api/slack/inbox/${box.find((x) => x.kind === 'approval').key}/dismiss`, 'POST', {});
    assert.equal((await call('/api/slack/inbox')).length, 0);
    assert.equal((await call('/api/slack/inbox?all=1')).length, 4, 'handled messages are kept');
  });
  await t('Home lists every caught request with what ran, newest first, and who it waits on', async () => {
    const home = await call('/api/home');
    assert.ok(home.items.length > 0 && home.totals.all === home.items.length || home.items.length === 80);
    for (const k of ['caught', 'built', 'you', 'client', 'approved']) assert.equal(typeof home.totals[k], 'number', k);
    const at = home.items.map((x) => x.lastAt || '');
    assert.deepEqual(at, [...at].sort().reverse(), 'newest first');
    assert.ok(home.items.every((x) => x.source && x.next?.who && Array.isArray(x.steps)));
    assert.ok(home.items.some((x) => x.source === 'Slack' && x.sourceNote === 'Nora (client) in #client-email-design' && x.steps[0]?.label === 'Brief made automatically'), 'the Slack request shows where it came from and that it was briefed by itself');
    assert.ok(home.items.some((x) => x.kind === 'slack' && /scarf/.test(x.title)), 'Slack feedback shows as handled');
    assert.ok(home.items.some((x) => x.steps.some((s) => /^Built v/.test(s.label))), 'built emails list their versions');
  });
  await t('the Claude chat streams, remembers the conversation, and knows the page', async () => {
    const wait = async (id) => {
      for (let i = 0; i < 80; i++) {
        const c = await call(`/api/chats/${id}`);
        if (!c.running && !c.messages.some((m) => m.pending)) return c;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error('the chat never finished');
    };
    await assert.rejects(call('/api/chats', 'POST', { text: '  ' }), /Write something/);
    const { id } = await call('/api/chats', 'POST', { text: 'What needs me today?', page: 'Studio page' });
    let c = await wait(id);
    assert.equal(c.messages.length, 2);
    assert.match(c.messages[1].text, /Stand-in Claude: you said “What needs me today\?” on Studio page/);
    assert.deepEqual(c.messages[1].tools.map((x) => x.label), ['Checked the studio', 'Looked at the emails']);
    assert.ok(c.sessionId);
    await call('/api/chats', 'POST', { id, text: 'And tomorrow?' });
    c = await wait(id);
    assert.match(c.messages[3].text, new RegExp(`resumed ${c.sessionId}`), 'the second message resumes the same Claude session');
    const cfg = JSON.parse(readFileSync(join(studio, 'data', 'chat-mcp.json'), 'utf8'));
    assert.ok(cfg.mcpServers['email-studio'] && cfg.mcpServers.figma, 'the chat gets the studio connector and Figma');
    assert.equal(cfg.mcpServers['email-studio'].env.EMAIL_STUDIO_PORT, String(port));
    assert.equal((await call('/api/chats')).length, 1);
    await call(`/api/chats/${id}`, 'DELETE');
    assert.equal((await call('/api/chats')).length, 0);
    // the chat is wired to the studio: the index lists what a message can point at, a chip travels with the message as
    // ids, and the email a step touched comes back as a reference the page can draw (and light up)
    // the home page: every email carries its six steps, and one email's whole process comes back in one answer
    const ovw = await call('/api/overview');
    assert.ok(ovw.todo.length && ovw.todo.every((x) => x.track.states.length === 6 && ['brief', 'copy', 'layout', 'design', 'review', 'deliver'].includes(x.track.step)), 'every email has its track');
    const tk = await call(`/api/overview/task?brand=${ovw.todo[0].brand}&id=${encodeURIComponent(ovw.todo[0].id)}`);
    assert.ok(tk.brief && tk.copy && tk.layout && Array.isArray(tk.layout.candidates), 'the task has its brief, copy and layouts');
    await assert.rejects(call('/api/overview/task?brand=..&id=..'), 'a path is not an email');
    // looking at a task never changes the layout it starts from: open every unbuilt one three times, the choice stays
    const unbuilt = ovw.todo.filter((x) => !x.version && x.start);
    const firstLook = [];
    for (const x of unbuilt) firstLook.push((await call(`/api/overview/task?brand=${x.brand}&id=${encodeURIComponent(x.id)}`)).layout.chosen?.id || null);
    for (let n = 0; n < 2; n++) for (const [i, x] of unbuilt.entries()) assert.equal((await call(`/api/overview/task?brand=${x.brand}&id=${encodeURIComponent(x.id)}`)).layout.chosen?.id || null, firstLook[i], 'the starting layout stays put when a task is opened again');
    // the reviewer, the fastest route and the connections panel: who made each design, its calls, how long things take
    assert.ok(Object.values(ovw.turn).every((ms) => ms > 0) && ovw.turn.build && ovw.turn.remix, 'the overview says how long each action takes');
    const builtOne = [...ovw.todo, ...ovw.approved].find((x) => x.version > 0);
    assert.ok(builtOne && ['studio', 'designer', 'figma'].includes(builtOne.maker.by), 'a built email says who made it');
    assert.ok(ovw.todo.filter((x) => !x.version && !['hand-in', 'designed'].includes(x.state)).every((x) => x.maker === null), 'nothing made yet, nobody made it');
    const rvw = await call(`/api/overview/review?brand=${builtOne.brand}&id=${encodeURIComponent(builtOne.id)}`);
    assert.ok(rvw.title && rvw.versions.some((x) => x.v === builtOne.version) && Array.isArray(rvw.review.open) && rvw.review.counts && rvw.maker.by === builtOne.maker.by, 'the reviewer gets the design, its versions and its calls in one answer');
    await assert.rejects(call('/api/overview/review?brand=..&id=..'), 'a path is not an email');
    const turns = await call('/api/turnarounds');
    assert.ok(turns.list.length === 6 && turns.list.every((x) => x.label && x.ms > 0 && x.runs >= 0) && turns.queued >= 0, 'turnarounds list every action with a time');
    const ctx = await call('/api/context');
    assert.ok(ctx.emails.length && ctx.brands.length, 'the context index lists emails and brands');
    assert.ok(ctx.emails.every((e) => e.kind === 'email' && e.key === `${e.brand}/${e.id}` && e.stage));
    const e = ctx.emails[0];
    const chip = { kind: 'email', key: e.key, brand: e.brand, brandName: e.brandName, id: e.id, name: e.name, stage: e.stage, img: 'https://elsewhere.example/x.jpg' };
    const r2 = await call('/api/chats', 'POST', { text: 'Where does this stand?', context: [chip, { kind: 'nonsense', name: 'x' }] });
    c = await wait(r2.id);
    assert.equal(c.messages[0].ctx.length, 1, 'only known kinds are kept');
    assert.equal(c.messages[0].ctx[0].id, e.id);
    assert.equal(c.messages[0].ctx[0].img, null, 'a chip never carries a picture from outside the studio');
    assert.deepEqual(c.messages[1].tools.find((x) => x.ref)?.ref, { kind: 'email', brand: e.brand, id: e.id });
    assert.ok(c.messages[1].text.includes(`[[${e.brand}/${e.id}]]`), 'the answer names the email as a reference');
    await call(`/api/chats/${r2.id}`, 'DELETE');
  });
  await t('the desktop app: an Email Studio app bundle that opens the running studio', async () => {
    const { makeApp } = await import(pathToFileURL(join(APP, 'desktop', 'make-app.mjs')).href);
    if (process.platform === 'darwin') {
      const r = makeApp({ dir: join(tmp, 'Applications') });
      assert.equal(r.ok, true);
      const app = join(tmp, 'Applications', 'Email Studio.app', 'Contents');
      assert.match(readFileSync(join(app, 'Info.plist'), 'utf8'), /<string>Email Studio<\/string>/);
      assert.ok(existsSync(join(app, 'Resources', 'EmailStudio.icns')));
      // the launcher is a native window (compiled Swift) or, without Xcode, a shell script: either way start.sh runs open.mjs
      assert.ok(existsSync(join(app, 'MacOS', 'email-studio')));
      assert.match(readFileSync(join(app, 'Resources', 'start.sh'), 'utf8'), /open\.mjs/);
    }
    const url = await new Promise((ok, no) => execFile(process.execPath, [join(APP, 'desktop', 'open.mjs'), '--print'], { env: { ...process.env, EMAIL_STUDIO_DIR: studio, EMAIL_STUDIO_HOME: join(tmp, 'home') } }, (e, out) => (e ? no(e) : ok(out.trim()))));
    assert.equal(url, `http://localhost:${port}`, 'finds the studio that is already running instead of starting a second one');
    const mf = await (await fetch(`${base}/manifest.webmanifest`)).json();
    assert.equal(mf.display, 'standalone');
    assert.equal((await fetch(`${base}/icon-512.png`)).status, 200);
  });
  await t('the reviewer checks the copy and reads the client comments after each version', async () => {
    const e = await call('/api/emails/northwind-apparel/101');
    assert.equal(e.status.copyVersion, 2);
    assert.equal(e.status.copyVerdict, 'BOUNCE');
    assert.ok(e.review.findings.length > 0);
    assert.ok(e.comments.comments.some((c) => c.source === 'Asana' && /brand font/.test(c.text)), 'the Asana comment was read');
    assert.ok(e.status.notChecked.some((x) => /Figma comments/.test(x)), 'says Figma comments were not read without a token');
    const s = await call('/api/state');
    assert.equal(s.recent.filter((j) => j.type === 'review' && j.status === 'done').length, 2, 'one review per version');
  });
  await t('a pasted Slack message counts as a comment on the next check', async () => {
    await call('/api/emails/northwind-apparel/101/pasted', 'POST', { text: 'Can we say “Shop the Winter Sale”?', by: 'Client', source: 'Slack' });
    await call('/api/emails/northwind-apparel/101/copy-check', 'POST');
    await idle();
    const e = await call('/api/emails/northwind-apparel/101');
    assert.ok(e.comments.comments.some((c) => c.source === 'Pasted · Slack'));
  });
  await t('“Leave as is” re-scores the copy without AI', async () => {
    const before = await call('/api/emails/northwind-apparel/101');
    const x = before.review.findings.find((f) => f.sev === 'HIGH' && f.design);
    await call('/api/emails/northwind-apparel/101/accept', 'POST', { units: x.units, design: x.design });
    const after = await call('/api/emails/northwind-apparel/101');
    assert.equal(after.accepted.length >= 1, true);
    assert.ok(after.review.findings.length < before.review.findings.length);
  });
  await t('approving an email sorts it into the library as submitted', async () => {
    const lib = await call('/api/library');
    const nw = lib.brands.find((b) => b.slug === 'northwind-apparel');
    const t101 = nw.templates.find((t) => t.email === '101');
    assert.ok(t101, 'the approved email is in the library');
    assert.equal(t101.status, 'submitted');
    assert.ok(lib.events.some((e) => /delivered · sorted/.test(e.text)));
  });
  await t('your export checks complete the verdict', async () => {
    const r = await call('/api/emails/northwind-apparel/101/evidence', 'PUT', { links: true, html: true });
    assert.equal(r.verdict, 'READY');
  });
  await t('learn writes the library', async () => {
    await call('/api/jobs', 'POST', { type: 'learn', brand: 'northwind-apparel' });
    await idle();
    assert.ok(existsSync(join(studio, 'brands', 'northwind-apparel', 'library.json')));
  });
  await t('the matcher chooses a design from the library before every build (code, no AI)', async () => {
    const L = await import(pathToFileURL(join(studio, 'tools', 'layouts.mjs')).href);
    const r = L.score({ welcome: false, flow: false, category: 'Product', products: 3, language: 'EN' }, [
      { brand: 'a', brandName: 'A', id: '1:1', fileKey: 'k', name: '261020 (NW) Fall Layers', category: 'Product', capacity: 3, status: 'approved', flow: false, welcome: false },
      { brand: 'b', brandName: 'B', id: '2:2', fileKey: 'k2', name: 'Welcome · Bienvenue', category: 'Welcome', capacity: null, status: 'designed', flow: true, welcome: true },
    ], { slug: 'a' });
    assert.equal(r[0].id, '1:1', 'a product email starts from a product layout');
    const w = L.score({ welcome: true, flow: true, category: 'Welcome', products: 4, language: 'FR' }, [
      { brand: 'a', brandName: 'A', id: '1:1', fileKey: 'k', name: '261020 (NW) Fall Layers', category: 'Product', capacity: 4, status: 'approved', flow: false, welcome: false },
      { brand: 'b', brandName: 'B', id: '2:2', fileKey: 'k2', name: 'Welcome · Bienvenue', category: 'Welcome', capacity: null, status: 'designed', flow: true, welcome: true },
    ], { slug: 'a' });
    assert.equal(w[0].id, '2:2', 'a welcome email starts from another brand’s welcome before its own sale email');
  });
  await t('the canvas shows every brief with its stage, and a picked design is built from', async () => {
    const cv = await call('/api/canvas');
    const b = cv.brands.find((x) => x.slug === 'northwind-apparel');
    assert.ok(b.cards.length >= 4);
    assert.equal(b.cards.find((c) => c.id === '101').stage, 'approved');
    const lib = await call('/api/brands/northwind-apparel/library?q=fall');
    assert.equal(lib.results[0].name, '261020 (NW) Fall Layers');
    await call('/api/emails/northwind-apparel/104/pick', 'POST', { id: lib.results[0].id, name: lib.results[0].name, fileKey: lib.results[0].fileKey });
    const after = (await call('/api/canvas')).brands[0].cards.find((c) => c.id === '104');
    assert.equal(after.stage, 'build');
    assert.equal(after.precedent, '261020 (NW) Fall Layers');
    await call('/api/canvas/layout', 'PUT', { cards: { 'northwind-apparel/104': { x: 500, y: 300 } }, view: { x: 10, y: 20, z: 0.8 } });
    assert.deepEqual((await call('/api/canvas')).layout.cards['northwind-apparel/104'], { x: 500, y: 300 });
  });
  await t('Extract a brand: from a Figma link and a website to a rule book and a library', async () => {
    const r = await call('/api/brands/extract', 'POST', { name: 'Fernhill Outfitters', website: 'http://127.0.0.1:9/', figma: ['https://www.figma.com/design/FhFile123/x?node-id=4-3'] });
    assert.equal(r.brand, 'fernhill-outfitters');
    await idle();
    const b = (await call('/api/brands')).find((x) => x.slug === 'fernhill-outfitters');
    assert.equal(b.library, 1);
    assert.equal(b.figma.fileKey, 'FhFile123');
    assert.match(readFileSync(join(studio, 'brands', 'fernhill-outfitters', 'BRAND.md'), 'utf8'), /## Identity/);
    assert.ok(JSON.parse(readFileSync(join(studio, 'brands', 'fernhill-outfitters', 'site.json'), 'utf8')).error, 'a website that does not answer is noted, not fatal');
    await assert.rejects(call('/api/brands/extract', 'POST', { name: 'X', figma: ['not a link'] }), /Figma file link/);
  });
  await t('Add briefs with no board: pasted text is fitted to the studio brief, a plan is split into one brief per email', async () => {
    const slug = 'fernhill-outfitters';
    assert.ok(!(await call(`/api/brands/${slug}`)).pm?.tool, 'the extracted brand has no board');
    // one brief the studio can't read as it is → added, then fitted (the copy above the client's original)
    const r = await call(`/api/brands/${slug}/briefs`, 'POST', { text: 'Hero: Warm up for winter\nOur coats are back.' });
    assert.equal(r.added.length, 1);
    assert.equal(r.fitting.length, 1, 'a brief with no subject is fitted right away');
    await idle();
    let board = JSON.parse(readFileSync(join(studio, 'brands', slug, 'board.json'), 'utf8'));
    const one = board.tasks.find((x) => x.id === r.added[0]);
    assert.equal(one.subject, 'Warm up for winter');
    assert.ok(one.fitted && !one.fitted.stale);
    assert.equal(one.send, '2026-12-01');
    const fitted = await call(`/api/brands/${slug}/briefs/${one.id}/fitted`);
    assert.match(fitted.text, /^# Studio brief/);
    // a plan of two emails → split into two briefs; the plan itself leaves the board
    const p = await call(`/api/brands/${slug}/briefs`, 'POST', { text: '## Email 1\nSubject: Cold days\nPreview: a\n\n## Email 2\nSubject: Last chance\nPreview: b' });
    assert.equal(p.plan, 2);
    await idle();
    board = JSON.parse(readFileSync(join(studio, 'brands', slug, 'board.json'), 'utf8'));
    assert.deepEqual(board.tasks.map((x) => x.subject).filter((s) => s !== 'Warm up for winter').sort(), ['Cold days', 'Last chance']);
    assert.ok(!board.tasks.some((x) => x.id === p.added[0]), 'the split plan is not a card');
    // remove a brief added by hand; the template is served
    await call(`/api/brands/${slug}/briefs/${one.id}`, 'DELETE');
    assert.ok(!JSON.parse(readFileSync(join(studio, 'brands', slug, 'board.json'), 'utf8')).tasks.some((x) => x.id === one.id));
    const tpl = await call('/api/brief-template');
    assert.match(tpl.main, /^# Studio brief/);
    assert.ok(tpl.vault.length >= 30 && tpl.vault.every((x) => x.brief && x.angles), "the vault is served with briefs and angles");
    await assert.rejects(call(`/api/brands/${slug}/briefs`, 'POST', { link: 'https://example.com/whatever' }), /not a board, task or doc link/);
  });
  await t('References: Klaviyo connects read-only and becomes a source; pictures are read and tagged; the summary says what can be built', async () => {
    await assert.rejects(call('/api/connections/klaviyo', 'PUT', { token: 'pk_wrong' }), /didn't accept that token/);
    const k = await call('/api/connections/klaviyo', 'PUT', { token: 'pk_test' });
    assert.match(k.who.name, /Northwind/);
    assert.ok(k.connections.klaviyo.set && !JSON.stringify(k).includes('pk_test'), 'the key is saved, never returned');
    let d = await call('/api/refs');
    const kl = d.sources.find((x) => x.kind === 'klaviyo');
    assert.equal(kl.count, 5, 'five templates over two pages');
    assert.match(kl.note, /3 flows \(2 live\)/);
    const tpl = d.items.find((i) => i.title === 'Abandoned Cart 1');
    assert.equal(tpl.kind, 'Abandoned cart');
    assert.equal(tpl.use, 'structure');
    const page = await fetch(`http://127.0.0.1:${port}${tpl.html}`);
    assert.match(page.headers.get('content-security-policy'), /sandbox/, 'saved HTML is served sandboxed');
    // pictures: added as inspiration, then read by the tagging job
    const px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const lib = await call('/api/refs/sources', 'POST', { kind: 'private', name: 'A private library', url: 'https://library.example' });
    const shots = await call('/api/refs/shots', 'POST', { source: lib.id, files: [{ name: 'Screenshot 1.png', data: px }, { name: 'winter-sale.png', data: px }] });
    assert.equal(shots.added.length, 2);
    await assert.rejects(call('/api/refs/shots', 'POST', { files: [{ name: 'notes.txt', data: px }] }), /PNG, JPG/);
    assert.equal((await call('/api/refs')).summary.untagged, 2);
    await call('/api/refs/read', 'POST');
    await idle();
    d = await call('/api/refs');
    const pic = d.items.find((i) => i.id === shots.added[0]);
    assert.equal(pic.tagged, 'claude');
    assert.ok(pic.patterns.length && pic.use === 'inspiration' && pic.sourceName === 'A private library');
    assert.equal(d.summary.untagged, 0);
    assert.equal(d.summary.total, d.summary.direct + d.summary.structure + d.summary.inspiration);
    assert.ok(d.summary.lines.length >= 2 && d.summary.gaps.includes('Win-back'));
    // a person's tags win over Claude's on the next read
    await call(`/api/refs/items/${pic.id}`, 'PUT', { kind: 'Welcome', patterns: ['Split hero'] });
    const dz = await call(`/api/refs/dossier?id=${pic.id}`);
    assert.equal(dz.item.kind, 'Welcome');
    assert.ok(dz.can.length && dz.cannot.length && dz.facts.some(([f, v]) => f === 'Tagged by' && v === 'you'));
    await assert.rejects(call('/api/refs/dossier/figma', 'POST', { id: pic.id }), /no Figma frame/);
    await assert.rejects(call('/api/refs/items/lib:northwind-apparel:x', 'PUT', { kind: 'Sale' }), /./);
  });
  await t('References: a remix becomes a brief that builds; a presentation gets its words; checking sources again keeps tags', async () => {
    const d = await call('/api/refs');
    const pic = d.items.find((i) => i.tagged === 'you');
    const tpl = d.items.find((i) => i.title === 'Welcome 1 · Hello');
    const own = d.items.find((i) => i.sourceKind === 'library' && i.figma?.nodeId);
    await assert.rejects(call('/api/refs/remix', 'POST', { ids: [pic.id] }), /Pick the brand/);
    const r = await call('/api/refs/remix', 'POST', { ids: [pic.id, tpl.id, own?.id].filter(Boolean), brand: 'northwind-apparel', name: 'Welcome remix', patterns: ['Split hero', 'Reviews / UGC'], ask: 'Shorter than the first one.' });
    assert.ok(r.id && r.jobId);
    await idle();
    const dir = join(studio, 'brands', 'northwind-apparel', 'emails', r.id);
    const brief = JSON.parse(readFileSync(join(dir, 'task.json'), 'utf8')).notes;
    assert.match(brief, /Patterns asked for: Split hero, Reviews \/ UGC/);
    assert.match(brief, /references\/files\/kl-T1\.html/);
    assert.match(brief, /Never copy its images, logo or words/);
    if (own) assert.equal(JSON.parse(readFileSync(join(dir, 'pick.json'), 'utf8')).id, own.figma.nodeId, 'the remix starts from the Figma frame among the picked');
    const p = await call('/api/refs/presentations', 'POST', { ids: [tpl.id, pic.id], title: 'Welcome round 1', brand: 'northwind-apparel' });
    assert.equal(p.presentation.slides.length, 2);
    await idle();
    const deck = await call(`/api/refs/presentations/${p.presentation.id}`);
    assert.ok(deck.slides.every((x) => x.points.length === 3 && x.headline) && deck.summary && !deck.figma);
    await call(`/api/refs/presentations/${deck.id}/figma`, 'POST');
    await idle();
    assert.match((await call(`/api/refs/presentations/${deck.id}`)).figma, /figma\.com\/design\/AbCdEf123/);
    const again = await call('/api/refs/check', 'POST');
    assert.equal(again.checked, 1);
    assert.equal(again.added + again.gone, 0, 'nothing new the second time');
    assert.equal((await call('/api/refs')).items.find((i) => i.id === pic.id).kind, 'Welcome');
    await call('/api/connections/klaviyo', 'DELETE');
    assert.ok(!(await call('/api/setup')).connections.klaviyo.set);
  });
  await t('Organize: briefs that are not built yet are listed and move with their prospect', async () => {
    const ws = await call('/api/organize', 'POST', { action: 'create', name: 'Test Leads', prospects: true });
    const ws2 = await call('/api/organize', 'POST', { action: 'create', name: 'Test Leads Two', prospects: true });
    const a = ws.created, b = ws2.created;
    const r = await call(`/api/brands/${a}/briefs`, 'POST', { text: '**Brand:** Oven Demo — https://oven-demo.example/\n\nEmail: Welcome one', name: 'Prospects - "Oven Demo" Welcome one', fit: false });
    const id = r.added[0];
    const shown = (await call('/api/organize')).find((x) => x.slug === a);
    assert.ok(shown.byProspect['Oven Demo']?.some((e) => e.id === id && e.notBuilt), 'the unbuilt brief is listed under its prospect');
    const dry = await call('/api/organize', 'POST', { action: 'move', from: a, to: b, prospect: 'Oven Demo', dryRun: true });
    assert.deepEqual(dry.emails.map((e) => e.id), [id]);
    const moved = await call('/api/organize', 'POST', { action: 'move', from: a, to: b, prospect: 'Oven Demo' });
    assert.equal(moved.moved.briefs, 1);
    assert.ok((await call('/api/organize')).find((x) => x.slug === b).byProspect['Oven Demo']);
  });
  await t('A new brand in the chat: a website the studio doesn’t know raises a setup card first, and known ones are named for Claude', async () => {
    const L = await import(pathToFileURL(join(APP, 'server', 'lib', 'lead.mjs')).href);
    // links: a brand's site, never Figma, boards, social, an email address or a file name
    assert.deepEqual(L.linksIn('see notes.txt, mail ana@shop.mx, Node.js and https://www.figma.com/design/x').map((u) => u.hostname), ['www.figma.com']);
    assert.deepEqual(L.linksIn('a welcome series for fresh-pasta-demo.mx please').map((u) => u.hostname), ['fresh-pasta-demo.mx']);
    // what the words already ask for
    assert.deepEqual(L.guessMake('I need a full welcome series for x.com'), { make: 'welcome', count: null });
    assert.deepEqual(L.guessMake('5 creative concepts of campaigns'), { make: 'concepts', count: 5 });
    assert.equal(L.guessMake('replicate this presentation https://www.figma.com/design/a/b').make, 'deck');
    assert.deepEqual(L.textOf('<p>Hola &aacute;</p>'), 'Hola á');
    // the server: a new site gets a card and options; the studio's own brand is named as known
    const s = await call('/api/lead/spot', 'POST', { text: 'Make 3 emails for https://fresh-pasta-demo.mx/ like https://northwind.example' });
    assert.equal(s.lead.host, 'fresh-pasta-demo.mx');
    assert.equal(s.lead.known, null);
    assert.equal(s.all.find((x) => x.host === 'northwind.example')?.known?.kind, 'brand');
    assert.ok(Array.isArray(s.options.workspaces) && typeof s.options.build.ms === 'number');
    assert.match(L.leadLines('for https://fresh-pasta-demo.mx/'), /NOT in the studio/);
    const held = await call('/api/lead/open', 'POST', { text: 'Make 3 emails for https://fresh-pasta-demo.mx/' });
    const c = await call(`/api/chats/${held.id}`);
    assert.equal(c.messages.at(-1).lead.state, 'setup');
    assert.deepEqual(c.messages.at(-1).lead.guess, { make: 'concepts', count: 3 });
    // skip: the card leaves and the message goes to Claude as written
    const sk = await call(`/api/lead/${held.id}/skip`, 'POST', {});
    assert.equal(sk.display, 'Make 3 emails for https://fresh-pasta-demo.mx/');
    await assert.rejects(call(`/api/lead/${held.id}/start`, 'POST', {}), /already used/);
  });
  await t('Lead board and sources: pictures with where they came from, picks, and an email’s sources', async () => {
    const ws = (await call('/api/organize', 'POST', { action: 'create', name: 'Board Leads', prospects: true })).created;
    mkdirSync(join(studio, 'brands', ws, 'prospects'), { recursive: true });
    writeFileSync(join(studio, 'brands', ws, 'prospects', 'oven-board.json'), JSON.stringify({ slug: 'oven-board', name: 'Oven Board', website: 'https://oven-board.example/', colours: [{ value: '#aa3322' }], products: [{ name: 'Sourdough loaf', price: '$9' }] }));
    const png = Buffer.alloc(3000, 7).toString('base64');
    const b = await call(`/api/inspo/${ws}/oven-board`, 'POST', { items: [{ name: 'shop.png', title: 'The shop', kind: 'upload', data: png }, { name: 'ref.png', kind: 'reference', data: png }] });
    assert.equal(b.items.length, 2);
    const up = b.items.find((x) => x.kind === 'upload'), ref = b.items.find((x) => x.kind === 'reference');
    assert.ok(up.pick && up.usable && up.url.startsWith(`/inspo/${ws}/oven-board/`), 'a picture you add goes into the emails');
    assert.ok(!ref.pick && !ref.usable, 'a reference design is inspiration only');
    assert.equal((await fetch(base + up.url)).status, 200);
    assert.equal((await fetch(base + `/inspo/${ws}/oven-board/index.json`)).status, 404, 'the index is not served');
    const off = await call(`/api/inspo/${ws}/oven-board/${up.id}`, 'PUT', { pick: false });
    assert.equal(off.items.find((x) => x.id === up.id).pick, false);
    assert.equal((await call(`/api/inspo/${ws}/oven-board/${ref.id}`, 'PUT', { pick: true })).items.find((x) => x.id === ref.id).pick, false, 'a reference can never be picked');
    const brief = await call(`/api/inspo/${ws}/oven-board/pomelli?count=5`);
    assert.match(brief.brief, /Make 5 images for Oven Board/);
    assert.match(brief.brief, /#aa3322/);
    assert.match(brief.brief, /Sourdough loaf/);
    assert.equal((await call(`/api/inspo/${ws}/oven-board/${ref.id}`, 'DELETE')).items.length, 1);
    // an email that was never built has no sources; a built one lists its rows
    const none = await call(`/api/emails/${ws}/nope-1/sources`);
    assert.equal(none.built, false);
  });

  await t('Blend: shares add up to 100, every share is a number of rows, the highest leads', async () => {
    const { normalize, rowBudget, blendNotes } = await import(pathToFileURL(join(APP, 'server', 'lib', 'blend.mjs')).href);
    const n = normalize([{ id: 'a', weight: 1 }, { id: 'b', weight: 1 }, { id: 'c', weight: 1 }]);
    assert.deepEqual(n.map((p) => p.weight), [34, 33, 33]);
    assert.deepEqual(normalize([{ id: 'a' }, { id: 'b' }]).map((p) => p.weight), [50, 50], 'no shares given means equal shares');
    assert.deepEqual(normalize([{ id: 'a', weight: 20 }, { id: 'b', weight: 60, take: ['layout', 'nonsense'] }]).map((p) => [p.id, p.weight, p.take.join()]), [['b', 75, 'layout'], ['a', 25, '']]);
    const rows = (w) => rowBudget(w.map((weight, i) => ({ id: `r${i}`, weight }))).map((p) => p.rows);
    assert.deepEqual(rows([60, 25, 15]), [5, 2, 1]);
    assert.deepEqual(rows([90, 5, 5]), [6, 1, 1], 'a small share still gets a row');
    assert.deepEqual(rows([100, 0]), [8, 0], 'a share of 0 is look only');
    const words = blendNotes([{ id: 'a', title: 'Glow welcome', weight: 70, take: ['layout'] }, { id: 'b', title: 'Aesop ad', weight: 30, take: ['colour'] }, { id: 'c', title: 'Mood', weight: 0 }]);
    assert.match(words, /“Glow welcome” 70% · “Aesop ad” 30% · “Mood” 0%/);
    assert.match(words, /look only/);
    assert.match(words, /layout and row order/);
    assert.equal(blendNotes([{ id: 'a', weight: 100 }]), '', 'one reference needs no blend');
  });
  await t('Product shots: twelve standard shots, a prompt for each, and an edit that places the product by the numbers', async () => {
    const { STANDARD_SHOTS, genPrompt, editPrompt, kit, runSheet } = await import(pathToFileURL(join(APP, 'server', 'lib', 'shots.mjs')).href);
    assert.equal(STANDARD_SHOTS.length, 12);
    assert.equal(new Set(STANDARD_SHOTS.map((s) => s.id)).size, 12);
    for (const s of STANDARD_SHOTS) assert.ok(s.name && s.group && s.ratio && s.use && s.scene, `${s.id}: complete`);
    const card = { name: 'Luma Skin', website: 'https://luma.example/', colours: [{ value: '#c8a27a' }], products: [{ name: 'Barrier cream' }] };
    const g = genPrompt(card, 'front', '');
    assert.match(g, /Barrier cream/);
    assert.match(g, /Luma Skin/);
    assert.throws(() => editPrompt({ shot: 'front' }), /Draw the box/);
    assert.throws(() => editPrompt({ shot: 'front', place: { x: 50, y: 20, w: 40, h: 60 }, space: { x: 10, y: 10, w: 50, h: 30 } }), /overlaps the product box/);
    assert.ok(editPrompt({ shot: 'front', place: { x: 50, y: 20, w: 40, h: 60 }, space: { x: 10, y: 10, w: 41, h: 30 } }), 'boxes that only touch are fine');
    const e = editPrompt({ shot: 'front', product: 'Barrier cream', place: { x: 55, y: 20, w: 35, h: 60 }, space: { x: 5, y: 10, w: 40, h: 30 }, background: 'warm sand', ref: 'Aesop ad' });
    assert.match(e, /from 55% to 90% across/);
    assert.match(e, /from 20% to 80% down/);
    assert.match(e, /from 5% to 45% across/);
    assert.match(e, /warm sand/);
    const k = kit(card, [{ id: 'i1', file: 'a.png', shot: 'front' }, { id: 'i2', file: 'b.png', shot: 'front', stage: 'edit' }]);
    assert.equal(k.have, 1);
    assert.equal(k.missing.length, 11);
    assert.deepEqual(k.shots[0].edits, ['i2']);
    const sheet = runSheet(card, [{ id: 'i1', file: 'a.png', shot: 'front' }]);
    assert.equal(sheet.count, 11);
    assert.match(sheet.text, /in the browser \(not with your own image tools\)/);
    assert.match(sheet.text, /stop and ask me to sign in/);
  });
  await t('Find references: a live wall from Pinterest, kept in References with its page, then remixed with a blend', async () => {
    const setup = await call('/api/find/setup');
    assert.ok(setup.takes.layout, 'what to take from a reference comes with the setup');
    await assert.rejects(call('/api/find?q=a&source=pinterest'), /Type what you are looking for/);
    await assert.rejects(call('/api/find?q=skincare&source=tiktok'), /not one the studio knows/);
    await assert.rejects(call('/api/find?q=skincare&source=instagram'), /Apify token/);
    await assert.rejects(call('/api/find?q=broken&source=pinterest&lens=any'), /shape the studio doesn’t know/);
    const r = await call('/api/find?q=skincare+welcome&source=pinterest&lens=email');
    assert.match(pinSeen.at(-1).query, /^skincare welcome .*email/i, 'the Emails lens adds its own words to the search');
    assert.deepEqual(r.results.map((x) => x.title), ['Skincare welcome email', 'A wide banner'], 'adverts are left out and tall designs come first');
    assert.equal(r.results[0].email, true, 'a pin whose own words say email is marked as an email');
    assert.equal(r.results[1].email, false);
    assert.equal(r.emails, 1, 'the wall is told how many are really emails');
    assert.equal(r.results[0].page, 'https://www.pinterest.com/pin/1000000000002/');
    assert.equal(r.next, 'BOOK2');
    const seen = pinSeen.length;
    assert.equal((await call('/api/find?q=skincare+welcome&source=pinterest&lens=email')).cached, true);
    assert.equal(pinSeen.length, seen, 'the same search within the hour does not ask Pinterest again');
    const more = await call('/api/find?q=skincare+welcome&source=pinterest&lens=email&more=BOOK2');
    assert.equal(more.results[0].title, 'Second page email');
    assert.equal(more.next, null);
    assert.equal((await fetch(`${base}/find/img?u=${encodeURIComponent(r.results[0].img)}`)).status, 200);
    assert.notEqual((await fetch(`${base}/find/img?u=${encodeURIComponent('https://example.com/a.jpg')}`)).status, 200, 'only pictures from the hosts the finder shows');
    await assert.rejects(call('/api/find/keep', 'POST', { items: [] }), /Pick the pictures/);
    const pick = r.results.map((x) => ({ ...x, lens: 'email', q: 'skincare welcome' }));
    const kept = await call('/api/find/keep', 'POST', { items: pick });
    assert.equal(kept.added.length, 2);
    assert.equal((await call('/api/find/keep', 'POST', { items: pick })).added.length, 0, 'keeping the same picture twice adds nothing');
    const d = await call('/api/refs');
    const src = d.sources.find((x) => x.name === 'Found online');
    const mine = d.items.filter((i) => i.source === src.id);
    assert.equal(mine.length, 2);
    assert.ok(mine.every((i) => i.use === 'inspiration' && /pinterest\.com\/pin\//.test(i.link)), 'each one is inspiration and links to its page');
    const own = d.items.find((i) => i.sourceKind === 'library' && i.figma?.nodeId);
    const [a, b] = kept.added;
    const rm = await call('/api/refs/remix', 'POST', { ids: [a, b, own.id], brand: 'northwind-apparel', name: 'Blend remix', weights: { [a]: 60, [b]: 30, [own.id]: 10 }, takes: { [a]: ['layout'], [b]: ['colour'] } });
    await idle();
    const brief = JSON.parse(readFileSync(join(studio, 'brands', 'northwind-apparel', 'emails', rm.id, 'task.json'), 'utf8')).notes;
    assert.match(brief, /Blend \(how much each reference counts\): “Skincare welcome email” 60% · “A wide banner” 30%/);
    assert.match(brief, /is not a Figma frame, so the build starts from/);
  });
  await t('A lead board: found references with a share each, the shot kit, the placing edit and the run sheet', async () => {
    const ws = (await call('/api/organize', 'POST', { action: 'create', name: 'Shot Leads', prospects: true })).created;
    mkdirSync(join(studio, 'brands', ws, 'prospects'), { recursive: true });
    writeFileSync(join(studio, 'brands', ws, 'prospects', 'luma-skin.json'), JSON.stringify({ slug: 'luma-skin', name: 'Luma Skin', website: 'https://luma-skin.example/', colours: [{ value: '#c8a27a' }], products: [{ name: 'Barrier cream', price: '$38' }] }));
    const found = (await call('/api/find?q=skincare+welcome&source=pinterest&lens=email')).results.map((x) => ({ ...x, lens: 'email', q: 'skincare welcome' }));
    const kept = await call('/api/find/keep', 'POST', { items: found, to: { ws, lead: 'luma-skin' } });
    assert.equal(kept.board, true);
    assert.equal(kept.items.length, 2);
    let b = await call(`/api/inspo/${ws}/luma-skin`);
    const refs = b.items.filter((x) => x.kind === 'emailref');
    assert.equal(refs.length, 2, 'what the Emails lens found lands as email references');
    assert.ok(refs.every((x) => !x.usable), 'found references are inspiration only');
    assert.equal(b.blend.length, 0, 'no blend until shares are set');
    await call(`/api/inspo/${ws}/luma-skin/${refs[0].id}`, 'PUT', { weight: 30 });
    b = await call(`/api/inspo/${ws}/luma-skin/${refs[1].id}`, 'PUT', { weight: 90, take: ['layout'] });
    assert.deepEqual(b.blend.map((p) => [p.id, p.weight]), [[refs[1].id, 75], [refs[0].id, 25]]);
    // the shot kit: nothing yet, a picture named as a shot counts, its prompt carries the brand
    assert.equal(b.kit.have, 0);
    assert.equal(b.kit.total, 12);
    const png = Buffer.alloc(3000, 9).toString('base64');
    b = await call(`/api/inspo/${ws}/luma-skin`, 'POST', { items: [{ name: 'cream.png', title: 'Cream, front', kind: 'upload', data: png }] });
    const up = b.items.find((x) => x.kind === 'upload');
    b = await call(`/api/inspo/${ws}/luma-skin/${up.id}`, 'PUT', { shot: 'front' });
    assert.equal(b.kit.have, 1);
    assert.equal((await call(`/api/inspo/${ws}/luma-skin/${refs[0].id}`, 'PUT', { shot: 'front' })).kit.have, 1, 'a reference can never be a product shot');
    assert.equal((await call('/api/shots/standard')).shots.length, 12);
    const one = await call(`/api/inspo/${ws}/luma-skin/shots/angle`);
    assert.match(one.prompt, /Barrier cream/);
    assert.match(one.prompt, /Luma Skin/);
    await assert.rejects(call(`/api/inspo/${ws}/luma-skin/shots/nope`, 'POST', { open: false }), /not on the standard list/);
    // the placing edit, as a preview: nothing opens, nothing is watched
    await assert.rejects(call(`/api/inspo/${ws}/luma-skin/shots/edit`, 'POST', { preview: true, base: 'i999', place: { x: 10, y: 10, w: 30, h: 30 } }), /Pick the picture to edit/);
    await assert.rejects(call(`/api/inspo/${ws}/luma-skin/shots/edit`, 'POST', { preview: true, base: up.id }), /Draw the box/);
    const ed = await call(`/api/inspo/${ws}/luma-skin/shots/edit`, 'POST', { preview: true, base: up.id, ref: refs[1].id, place: { x: 60, y: 25, w: 30, h: 50 }, space: { x: 6, y: 8, w: 44, h: 28 } });
    assert.match(ed.prompt, /from 60% to 90% across/);
    assert.match(ed.prompt, /from 25% to 75% down/);
    assert.match(ed.prompt, /Barrier cream/);
    assert.equal(ed.watch, undefined);
    const sheet = await call(`/api/inspo/${ws}/luma-skin/shots/sheet`);
    assert.equal(sheet.count, 11, 'the run sheet lists only the shots still missing');
    assert.match(sheet.text, /Make 11 product shots for Luma Skin in Pomelli/);
  });

  await t('A site that blocks bots: the capture file becomes the card, the board and the guidelines; one doc per lead', async () => {
    const ws = (await call('/api/organize', 'POST', { action: 'create', name: 'Walled Leads', prospects: true })).created;
    mkdirSync(join(studio, 'brands', ws, 'prospects'), { recursive: true });
    writeFileSync(join(studio, 'brands', ws, 'prospects', 'iron-shop.json'), JSON.stringify({ slug: 'iron-shop', name: 'Iron Shop', website: 'https://iron-shop.example/', host: 'iron-shop.example', error: 'The website couldn’t be read (the site answered 403).', language: { code: 'es' } }));
    const before = await call(`/api/inspo/${ws}/iron-shop`);
    assert.match(before.blocked, /403/, 'the board says the site blocks automated readers');
    const g = await call(`/api/inspo/${ws}/iron-shop/gather`, 'POST', {});
    assert.equal(g.blocked, true, 'gathering a walled site asks for the browser instead of failing');
    const cap = await call(`/api/inspo/${ws}/iron-shop/capture`, 'POST', {});
    assert.match(cap.script, /email-studio-capture-/);
    assert.match(cap.file, new RegExp(cap.token));
    new Function(`return async () => ${cap.script}`); // the script parses
    const png = Buffer.alloc(3000, 9).toString('base64');
    await assert.rejects(call(`/api/inspo/${ws}/iron-shop/capture/import`, 'POST', { v: 1, url: 'https://other.example/', host: 'other.example' }), /other\.example/);
    const imp = await call(`/api/inspo/${ws}/iron-shop/capture/import`, 'POST', { v: 1, token: cap.token, url: 'https://iron-shop.example/', host: 'iron-shop.example', at: new Date().toISOString(), lang: 'es', colours: [{ value: '#111111', count: 9 }, { value: '#ffd400', count: 5 }], fonts: [{ value: 'Oswald', count: 3 }], products: [{ name: 'Whey 2 kg', price: '₲ 450.000', was: '₲ 600.000', url: 'https://iron-shop.example/p/whey', image: 'https://iron-shop.example/w.jpg' }], about: { url: 'https://iron-shop.example/nosotros', text: 'Desde 2010 en Asunción.' }, items: [{ kind: 'logo', title: 'Logo', src: 'https://iron-shop.example/logo.png', page: 'https://iron-shop.example/', name: 'x.png', data: png }, { kind: 'product', title: 'Whey 2 kg', src: 'https://iron-shop.example/w.jpg', page: 'https://iron-shop.example/p/whey', name: 'x.jpg', data: png }] });
    assert.equal(imp.products, 1);
    const card = JSON.parse(readFileSync(join(studio, 'brands', ws, 'prospects', 'iron-shop.json'), 'utf8'));
    assert.ok(card.captured && !card.error && card.colours[1].value === '#ffd400', 'the card is what the browser read');
    assert.match(readFileSync(join(studio, 'brands', ws, 'prospects', 'iron-shop.guidelines.md'), 'utf8'), /Whey 2 kg: ₲ 450\.000/);
    const after = await call(`/api/inspo/${ws}/iron-shop`);
    assert.equal(after.blocked, null);
    assert.equal(after.items.length, 2);
    assert.ok(after.items.every((x) => x.by === 'your browser' && x.page), 'every picture keeps the page it came from');
    // a link without a picture stays on the board as a link, and is inspiration only
    const lk = await call(`/api/inspo/${ws}/iron-shop`, 'POST', { items: [{ kind: 'competitor', page: 'http://127.0.0.1:9/', title: 'A rival' }] });
    const rival = lk.items.find((x) => x.kind === 'competitor');
    assert.ok(rival && !rival.url && !rival.usable && rival.page, 'a link without a picture is kept as a link');
    await assert.rejects(call(`/api/inspo/${ws}/iron-shop`, 'POST', { items: [{ kind: 'pinterest' }] }).then((r) => { if (r.failed?.length) throw new Error(r.failed[0].error); }), /Give a picture/);
    // the doc: Claude's words plus everything the lead has, in one folder that works on its own
    await call(`/api/lead-doc/${ws}/iron-shop`, 'POST', { diagnosis: { headline: 'Descuentos fuertes, ningún correo.', findings: [{ t: 'Precios', s: 'Whey 2 kg a ₲ 450.000.' }] }, ads: [{ angle: 'Reposición', hook: 'Se te acaba', headline: 'Tu whey, a tiempo', body: 'Te avisamos.', cta: 'Pedir', picture: after.items.find((x) => x.kind === 'product').id }] });
    const doc = await call(`/api/lead-doc/${ws}/iron-shop/build`, 'POST', {});
    assert.equal(doc.ads, 1);
    const html = await (await fetch(base + doc.url)).text();
    for (const s of ['Iron Shop', 'Lo que vimos', 'Conceptos de anuncios', 'Tu whey, a tiempo', 'Whey 2 kg', 'Competitor', '#ffd400']) assert.ok(html.includes(s), `the doc shows ${s}`);
    const img = html.match(/src="(img\/b-[^"]+)"/)[1];
    assert.equal((await fetch(base + doc.url + img)).status, 200, 'its pictures are served beside it');
    assert.equal((await fetch(base + doc.url + 'doc.json')).status, 404);
    assert.equal((await call(`/api/inspo/${ws}/iron-shop`)).doc, doc.url, 'the board links the doc');
  });

  await t('Workflows: the library installs, its steps can be changed, and a run stops cleanly when a step fails', async () => {
    const lib = await call('/api/workflows');
    assert.ok(['lead-pitch', 'lead-board', 'client-welcome', 'lead-doc'].every((id) => lib.library.some((w) => w.id === id)));
    const ld = lib.library.find((w) => w.id === 'lead-doc');
    assert.deepEqual(ld.steps.map((x) => x.kind), ['lead', 'brand', 'refs', 'mine', 'make', 'doc'], 'brand first, references by themselves, then yours, then the doc');
    for (const w of lib.library) for (const st of w.steps) assert.ok(['lead', 'board', 'pomelli', 'pick', 'claude', 'pinterest', 'brand', 'refs', 'mine', 'make', 'doc'].includes(st.kind), `${w.id}: ${st.kind} is a step the runner knows`);
    await assert.rejects(call('/api/workflows/lead-board/run', 'POST', { inputs: { url: 'x.example' } }), /Install/);
    const inst = await call('/api/workflows/lead-board/install', 'POST', {});
    assert.ok(inst.installed.some((w) => w.id === 'lead-board'));
    const tuned = await call('/api/workflows/lead-board', 'PUT', { off: ['pomelli', 'lead'], settings: { pomelli: { count: 8 } } });
    const w = tuned.installed.find((x) => x.id === 'lead-board');
    assert.equal(w.steps.find((x) => x.id === 'pomelli').off, true);
    assert.ok(!w.steps.find((x) => x.id === 'lead').off, 'the first step cannot be turned off');
    await assert.rejects(call('/api/workflows/lead-board/run', 'POST', { inputs: {} }), /needed/);
    const run = await call('/api/workflows/lead-board/run', 'POST', { inputs: { url: 'http://127.0.0.1:9/' } });
    assert.ok(!run.steps.some((x) => x.kind === 'pomelli'), 'a step turned off is left out of the run');
    let r = run;
    for (let i = 0; i < 60 && !['failed', 'done'].includes(r.state); i++) { await new Promise((ok) => setTimeout(ok, 500)); r = await call(`/api/workflows/runs/${run.id}`); }
    assert.equal(r.state, 'failed');
    assert.ok(r.steps[0].error, 'the failed step says why');
    assert.equal((await call(`/api/workflows/runs/${run.id}/stop`, 'POST', {})).state, 'stopped');
    assert.ok(!(await call('/api/workflows/lead-board', 'DELETE')).installed.some((x) => x.id === 'lead-board'));
  });

  await t('Workflows: everything is editable, runs start from the chat with a card there, wait for your OK, and take saved changes live', async () => {
    const made = await call('/api/workflows', 'POST', { name: 'Test flow' });
    const id = made.created;
    assert.ok(made.installed.some((w) => w.id === id), 'a new workflow of your own');
    const def = { name: 'Test flow', details: { goal: 'A goal', due: '2026-12-31', notes: 'Be brief' }, trigger: { chat: { on: true, command: '/testflow' }, webhook: { on: true }, schedule: { on: false } },
      inputs: [{ key: 'url', label: 'Website', kind: 'url' }, { key: 'idea', label: 'Idea', kind: 'text' }],
      steps: [{ id: 'look', kind: 'check', label: 'Look', instructions: 'Is {url} right?' }, { id: 'tell', kind: 'notify', label: 'Ping', approve: true, instructions: 'About {url}' }] };
    const saved = await call(`/api/workflows/${id}`, 'PUT', { workflow: def });
    const w = saved.installed.find((x) => x.id === id);
    assert.equal(w.version, 2, 'every save is a version');
    assert.equal(w.details.goal, 'A goal');
    assert.ok(/^[a-f0-9]{16,}$/.test(w.trigger.webhook.token), 'a link gets its token');
    await assert.rejects(call(`/api/workflows/${id}`, 'PUT', { workflow: { ...def, trigger: { chat: { on: true, command: 'bad' } } } }), /command/);
    assert.ok((await call('/api/workflows/commands')).some((c) => c.command === '/testflow'), 'the chat knows the command');
    const run = await call('/api/workflows/chat', 'POST', { text: '/testflow acme.example summer sale' });
    assert.equal(run.inputs.url, 'https://acme.example');
    assert.equal(run.inputs.idea, 'summer sale', 'the rest of the message fills the free field');
    assert.ok(run.chat, 'a run from the chat has its card in a chat');
    assert.equal(run.details.due, '2026-12-31', 'the details travel with the run');
    assert.equal(run.state, 'waiting');
    assert.equal(run.steps[0].note, 'Is https://acme.example right?', 'your words, with the fields filled in');
    // a change saved now reaches the run: a new step lands after the one at work
    await call(`/api/workflows/${id}`, 'PUT', { workflow: { ...def, steps: [...def.steps, { id: 'look-2', kind: 'check', label: 'Added live' }] } });
    let r = await call(`/api/workflows/runs/${run.id}`);
    assert.deepEqual(r.steps.map((x) => x.id), ['look', 'tell', 'look-2']);
    assert.ok(r.edits >= 1);
    r = await call(`/api/workflows/runs/${run.id}/continue`, 'POST', {});
    assert.ok(r.steps[1].gate && r.state === 'waiting', 'the step you asked to OK waits for it');
    r = await call(`/api/workflows/runs/${run.id}/continue`, 'POST', {});
    assert.equal(r.steps[1].state, 'done');
    assert.equal(r.steps[2].state, 'waiting');
    r = await call(`/api/workflows/runs/${run.id}/skip`, 'POST', {});
    assert.equal(r.state, 'done');
    const later = await call(`/api/workflows/${id}/run`, 'POST', { inputs: {}, at: new Date(Date.now() + 3600_000).toISOString() });
    assert.equal(later.state, 'scheduled', 'a run set for later waits');
    assert.equal((await call(`/api/workflows/runs/${later.id}/stop`, 'POST', {})).state, 'stopped');
    await call(`/api/workflows/${id}`, 'DELETE');
  });

  await t('What’s new: the newest entry is this version, and every entry says what changed and leads somewhere real', async () => {
    const { NEWS } = await import(pathToFileURL(join(APP, 'gui', 'whatsnew.js')).href);
    const product = JSON.parse(readFileSync(join(BUILD, 'product.json'), 'utf8'));
    assert.equal(NEWS[0].version, product.version, 'add an entry to NEWS in gui/whatsnew.js for this release');
    const help = readFileSync(join(APP, 'gui', 'help.js'), 'utf8');
    const pages = ['activity', 'references', 'help', 'settings', 'brands', 'metrics', 'overview', 'review', 'workflows'];
    for (const n of NEWS) {
      assert.ok(n.headline && n.items.length, `v${n.version} has a headline and entries`);
      for (const it of n.items) {
        assert.ok(['new', 'changed', 'gone', 'fixed'].includes(it.tag) && it.title && it.text && it.art, `${it.title}: complete`);
        if (it.act?.startsWith('tour:')) assert.ok(new RegExp(`\\n  ${it.act.slice(5)}: \\{ title:`).test(help), `${it.title}: the tour "${it.act.slice(5)}" exists`);
        else if (it.act) assert.ok(pages.includes(it.act), `${it.title}: opens a page that exists`);
      }
    }
  });
  await t('Activity: one live picture of the studio (running, queue, watching, today, what waits on you) with a layout per email', async () => {
    const a = await call('/api/activity');
    for (const k of ['running', 'queue', 'held', 'chats', 'recent', 'needs', 'hours', 'days']) assert.ok(Array.isArray(a[k]), `${k} is a list`);
    assert.equal(a.hours.length, 24);
    assert.equal(a.days.length, 7);
    assert.ok(a.watch.scheduler && 'enabled' in a.watch.scheduler && Array.isArray(a.watch.boards));
    assert.ok(a.today.runs >= 1 && a.today.runs === a.today.done + a.today.failed + a.today.stopped, 'today adds up');
    assert.equal(a.hours.reduce((n, x) => n + x.done + x.failed, 0), a.today.runs, 'the hours add up to today');
    const j = a.recent[0];
    assert.ok(j.id && j.type && j.title && typeof j.typicalMs === 'number' && Array.isArray(j.steps));
    const withEmail = a.recent.find((x) => x.brand && x.target && x.wire);
    assert.ok(withEmail, 'a job on an email carries what is known about its layout');
    assert.ok(Array.isArray(withEmail.wire.rows) || 'kind' in withEmail.wire);
    // the wireframe drawer: exact from rows, a likeness from type and length
    const { wireBlocks } = await import(pathToFileURL(join(APP, 'gui', 'wire.js')).href);
    const exact = wireBlocks({ rows: ['Logo Center', 'Hero', 'Title, Paragraph, Button', 'Product Split · 01', 'Product Split · 02', 'Footer (Image Gallery Wrapper)'] });
    assert.deepEqual(exact, { blocks: ['logo', 'hero', 'text', 'split', 'splitR', 'gallery'], exact: true });
    const like = wireBlocks({ patterns: ['Split hero', 'Product grid 2×2'], kind: 'Sale', length: 'Long' });
    assert.equal(like.exact, false);
    assert.deepEqual(like.blocks.slice(0, 3), ['logo', 'heroSplit', 'grid2']);
    assert.equal(like.blocks.at(-1), 'footer');
    assert.equal(like.blocks.length, 9);
  });
  await t('Help center: the guide is served by chapter and section, and a question is answered from it as a stream', async () => {
    const g = await call('/api/help');
    assert.ok(g.chapters.length >= 13 && g.chapters[0].id === '00-start-here');
    const refs = g.chapters.find((c) => c.id === '12-references');
    assert.ok(refs.sections.some((s) => s.id === 'connecting-klaviyo' && /Read-only Key/.test(s.md)));
    assert.ok(!JSON.stringify(g).includes('{{VERSION}}'), 'placeholders are filled');
    await assert.rejects(call('/api/help/ask', 'POST', { q: 'a' }), /Ask a question/);
    // listen first, then ask: the answer arrives as 'help' events
    const ctl = new AbortController();
    const stream = await fetch(`http://127.0.0.1:${port}/api/events`, { signal: ctl.signal });
    const reader = stream.body.getReader();
    const asked = await call('/api/help/ask', 'POST', { q: 'How do I connect Klaviyo?', page: 'Help center' });
    assert.ok(asked.id && asked.sections.some((s) => s.chapter === '12-references'));
    let buf = '', done = null, deltas = 0;
    const until = Date.now() + 15000;
    while (!done && Date.now() < until) {
      const { value, done: end } = await reader.read();
      if (end) break;
      buf += Buffer.from(value).toString();
      for (const block of buf.split('\n\n').slice(0, -1)) {
        if (!block.startsWith('event: help')) continue;
        const ev = JSON.parse(block.split('\ndata: ')[1]);
        if (ev.id !== asked.id) continue;
        if (ev.kind === 'delta') deltas++;
        if (ev.kind === 'done') done = ev;
      }
      buf = buf.slice(buf.lastIndexOf('\n\n') + 2);
    }
    ctl.abort();
    assert.ok(done && !done.error && deltas > 3, 'the answer streamed');
    assert.match(done.text, /\[\[ch:12-references#/);
    assert.match(done.text, /\[\[tour:klaviyo\]\]/);
  });
  await t('the scheduler plans newly ready briefs', async () => {
    rmSync(join(studio, 'brands', 'northwind-apparel', 'board.json'));
    const r = await call('/api/scheduler/run', 'POST');
    assert.equal(r.last.queued.length, 1);
    await idle();
  });
  await t('metrics add up', async () => {
    const m = await call('/api/metrics');
    assert.ok(m.total > 0 && m.byType.length >= 4);
  });
  await t('the agents can never see a token', () => {
    const settings = JSON.parse(readFileSync(join(studio, '.claude', 'settings.json'), 'utf8'));
    assert.ok(settings.permissions.deny.includes('Read(./secrets/**)'));
  });
} finally {
  cleanup();
}
console.log(`\n  ${passed} self-tests passed${process.exitCode ? ', some FAILED' : ''}.`);
