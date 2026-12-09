// Brief and product tests for 1.0.1 (no AI, no network): table briefs, Spanish labels, non-Shopify stores, the
// "Imagen hero" false positive, and a saved Magento product page. Run: node build/test-brief.mjs   (package.mjs runs it too)
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const BUILD = dirname(fileURLToPath(import.meta.url));
const TOOLS = resolve(BUILD, '..', 'src', 'Email-Studio-App', 'app', 'studio-template', 'tools');
const { parseBrief, readiness, isProductLink, boardPhase } = await import(pathToFileURL(join(TOOLS, 'brief.mjs')).href);
const { productFromHtml } = await import(pathToFileURL(join(TOOLS, 'products.mjs')).href);

let passed = 0;
const t = async (name, fn) => {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.log(`  ✗ ${name}\n    ${e.message.split('\n').join('\n    ')}`);
    process.exitCode = 1;
  }
};

const SITE = 'https://tienda-ejemplo.mx';
const MAGENTO = [
  `${SITE}/chaleco-largo-texturizado-marca-ejemplo-2056-cafe-ce-2056-cafe-all.html`,
  `${SITE}/chaleco-largo-de-punto-marca-ejemplo-1987-negro-ce-1987-negro-all.html`,
  `${SITE}/chaleco-acolchado-largo-marca-ejemplo-2101-verde-ce-2101-verde-all.html`,
  `${SITE}/chaleco-sastre-largo-marca-ejemplo-2033-gris-ce-2033-gris-all.html`,
  `${SITE}/chaleco-largo-con-cinturon-marca-ejemplo-2078-camel-ce-2078-camel-all.html`,
];
const clickup = { tool: 'clickup', statusField: '(status)', ready: ['ok to design'], edits: ['requires edits'], designed: ['approved'] };
const asana = { tool: 'asana', statusField: 'Status', ready: ['Ok To Design'], edits: ['Requires Edits'], designed: ['Approved'] };

console.log('\nBriefs');
const tableBrief = {
  due: '2026-11-18',
  status: 'ok to design',
  notes: [
    '## Email 18 nov · Chalecos largos',
    '',
    '| Campo | Copy |',
    '|---|---|',
    '| Subject | 3 formas de llevar un chaleco largo |',
    '| Preview text | La prenda que estiliza cualquier look |',
    '| Hero + CTA | Overline: NUEVA TEMPORADA<br>Headline: El chaleco largo<br>CTA: VER CHALECOS |',
    '| Imagen hero | Foto de la modelo con el chaleco café |',
    `| Productos | ${MAGENTO.join('<br>')} |`,
    '',
    `Categoría por si la necesitan: ${SITE}/mujer/chalecos.html · home ${SITE}/ · aviso ${SITE}/aviso-de-privacidad`,
    `Búsqueda: ${SITE}/catalogsearch/result/?q=chaleco · carrito ${SITE}/checkout/cart/`,
  ].join('\n'),
};

await t('table brief (Magento, website in brand.json): subject, preview, CTA, 5 products, ready', () => {
  const r = readiness(tableBrief, clickup, { website: 'https://www.tienda-ejemplo.mx' });
  assert.equal(r.brief.subject, '3 formas de llevar un chaleco largo');
  assert.equal(r.brief.preview, 'La prenda que estiliza cualquier look');
  assert.equal(r.brief.cta, 'VER CHALECOS');
  assert.deepEqual(r.brief.productLinks, MAGENTO);
  assert.equal(r.state, 'ready', `state ${r.state}, flags: ${r.flags.join('; ')}`);
  assert.ok(!r.flags.some((f) => /products not linked/.test(f)));
});

await t('table brief without "website" in brand.json: the site is taken from the brief\'s links', () => {
  const r = readiness(tableBrief, clickup);
  assert.deepEqual(r.brief.productLinks, MAGENTO);
  assert.equal(r.state, 'ready');
});

await t('Spanish labels: Asunto, Texto de preview / Preheader, Botón', () => {
  const b = parseBrief({ notes: '| **Asunto** | Ya llegó el frío |\n| Texto de preview | Abrígate con estilo |\n| Botón | COMPRAR AHORA |' });
  assert.equal(b.subject, 'Ya llegó el frío');
  assert.equal(b.preview, 'Abrígate con estilo');
  assert.equal(b.cta, 'COMPRAR AHORA');
  assert.equal(parseBrief({ notes: 'Preheader: Solo hoy' }).preview, 'Solo hoy');
});

await t('home, category, search, cart and legal pages are not products', () => {
  const site = 'tienda-ejemplo.mx';
  for (const u of [`${SITE}/`, `${SITE}/index.php`, `${SITE}/catalogsearch/result/?q=x`, `${SITE}/checkout/cart/`, `${SITE}/aviso-de-privacidad`, `${SITE}/terminos-y-condiciones.html`, `${SITE}/catalog/category/view/id/12`, `${SITE}/mujer/chalecos.html`, `${SITE}/ofertas`, `${SITE}/customer/account/`, 'https://www.figma.com/design/abc/x', 'https://otra-tienda.com/algo.html'])
    assert.equal(isProductLink(u, site), false, u);
  assert.equal(isProductLink(MAGENTO[0], site), true);
});

await t('Shopify brief in the usual format: same result as 1.0.0', () => {
  const task = {
    due: '2026-11-10',
    section: 'Missing Information',
    fields: { Status: 'Ok To Design' },
    notes: 'Subject: Hello there\nPreview text - Small print\nCTA: Shop now\nhttps://shop.example/products/a?variant=2\nhttps://shop.example/products/b\nhttps://shop.example/collections/new\nhttps://shop.example/pages/about\nhttps://shop.example/discount/WELCOME\nFigma: https://www.figma.com/design/abc/Brand',
  };
  // what 1.0.0 returned for this brief (parseBrief/readiness before the change)
  const r = readiness(task, asana, { website: 'https://shop.example' });
  assert.deepEqual(
    { subject: r.brief.subject, preview: r.brief.preview, cta: r.brief.cta, kind: r.brief.kind, productLinks: r.brief.productLinks, figmaLinks: r.brief.figmaLinks, state: r.state, flags: r.flags },
    { subject: 'Hello there', preview: 'Small print', cta: 'Shop now', kind: 'products', productLinks: ['https://shop.example/products/a?variant=2', 'https://shop.example/products/b'], figmaLinks: ['https://www.figma.com/design/abc/Brand'], state: 'ready', flags: [] },
  );
});

console.log('\nAI image flag');
await t('"Imagen hero" in the brief: no AI alert', () => {
  const r = readiness({ ...tableBrief, notes: `${tableBrief.notes}\nImagen hero: la de la sesión de fotos\nimagen: modelo-cafe.jpg` }, clickup, { website: SITE, attachments: [{ name: 'imagen-hero-chaleco.jpg' }] });
  assert.ok(!r.flags.some((f) => /AI-generated/.test(f)), r.flags.join('; '));
});
await t('Imagen in an attachment name next to google / -generated: AI alert', () => {
  for (const name of ['google-imagen-hero.png', 'hero_imagen-generated.png']) {
    const r = readiness(tableBrief, clickup, { website: SITE, attachments: [{ name }] });
    assert.ok(r.flags.some((f) => /AI-generated/.test(f)), name);
  }
});
await t('the other AI names still raise the alert in the text', () => {
  const r = readiness({ ...tableBrief, notes: `${tableBrief.notes}\nhero: gemini_generated_hero.png` }, clickup, { website: SITE });
  assert.ok(r.flags.some((f) => /AI-generated/.test(f)));
});

console.log('\nProducts (saved Magento page: build/fixtures/magento-product.html)');
await t('Magento page: name, price, currency, image and colour, in the Shopify shape', () => {
  const html = readFileSync(join(BUILD, 'fixtures', 'magento-product.html'), 'utf8');
  const p = productFromHtml(html, MAGENTO[0]);
  assert.ok(!p.error, p.error);
  assert.equal(p.title, 'Chaleco largo texturizado Marca Ejemplo, 2056 (Cafe)');
  assert.equal(p.variant.price, '1479.00');
  assert.equal(p.variant.currency, 'MXN');
  assert.equal(p.variant.colour, 'Cafe');
  assert.equal(p.variant.sku, 'CE-2056-CAFE-ALL');
  assert.match(p.variantImage, /^https:\/\/tienda-ejemplo\.mx\/media\/catalog\/product\/.+\.jpg$/);
  assert.deepEqual(Object.keys(p), ['link', 'title', 'handle', 'vendor', 'variant', 'variantFromLink', 'variantImage', 'images', 'onSale']);
  assert.deepEqual(Object.keys(p.variant), ['id', 'title', 'colour', 'price', 'currency', 'compareAt', 'available', 'sku']);
  console.log(`    → ${p.title} · ${p.variant.price} ${p.variant.currency} · colour ${p.variant.colour} · sku ${p.variant.sku}\n    → ${p.variantImage}`);
});
await t('JSON-LD Product wins over the meta tags', () => {
  const html = `<html><head><meta property="og:title" content="Wrong"><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite"},{"@type":"Product","name":"Vestido midi (Azul)","image":["/img/a.jpg"],"sku":"V-1","offers":{"@type":"Offer","price":"899.5","priceCurrency":"MXN","availability":"https://schema.org/InStock"}}]}</script></head><body><h1>Wrong too</h1></body></html>`;
  const p = productFromHtml(html, 'https://tienda.example/vestido-midi.html');
  assert.equal(p.title, 'Vestido midi (Azul)');
  assert.equal(p.variant.price, '899.50');
  assert.equal(p.variant.colour, 'Azul');
  assert.equal(p.variant.available, true);
  assert.equal(p.variantImage, 'https://tienda.example/img/a.jpg');
});
await t('og: tags and product:price:amount when there is no JSON-LD', () => {
  const p = productFromHtml('<meta content="Blusa &amp; top" property="og:title"><meta property="og:image" content="https://cdn.example/b.jpg"><meta property="product:price:amount" content="1,250.00"><meta property="product:price:currency" content="USD">', 'https://tienda.example/blusa');
  assert.deepEqual([p.title, p.variant.price, p.variant.currency, p.variantImage], ['Blusa & top', '1250.00', 'USD', 'https://cdn.example/b.jpg']);
});
await t('a page with no name or price gives a clear error', () => {
  const p = productFromHtml('<html><h1>Chalecos</h1></html>', 'https://tienda.example/mujer/chalecos.html');
  assert.match(p.error, /Couldn't find the product's price on tienda\.example\/mujer\/chalecos\.html/);
});

await t('1.1.13: labels with a language tag or on the next line, bold markers, Dutch and Danish labels', () => {
  assert.equal(parseBrief({ notes: '## Subject Line / Preview Text\n**SL:** Your VIP access is live\n**PT:** 48 hours only' }).subject, 'Your VIP access is live');
  assert.equal(parseBrief({ notes: 'SL EN: Hello\nSL FR: Bonjour' }).subject, 'Hello');
  assert.equal(parseBrief({ notes: '**Onderwerpregel**\nTerug op voorraad\n\n**Voorbeeldtekst**\nNu met korting' }).preview, 'Nu met korting');
  assert.equal(parseBrief({ notes: 'Emne: Nyheder\nForhåndsvisningstekst: Se mere' }).subject, 'Nyheder');
  assert.equal(parseBrief({ notes: 'Subject A: First\nSubject B: Second' }).subject, 'First');
});
await t('1.1.13: send dates in European formats, Dutch months, the doc name, and no "no send date" when the brief has one', () => {
  assert.equal(parseBrief({ notes: 'Verzenddatum: Maandag 23 november 2026' }).sendDate, '2026-11-23');
  assert.equal(parseBrief({ notes: 'Send date: 05/12/2026' }).sendDate, '2026-12-05');
  assert.equal(parseBrief({ notes: 'Send: 11/12', due: '2026-11-10' }).sendDate, '2026-11-12', 'a US date next to the board date');
  assert.equal(parseBrief({ notes: 'x\n\n--- Linked doc: Brand - 07/12 - Holiday Deals (https://app.clickup.com/1/v/dc/a) ---\nSubject: Hi' }).sendDate, '2026-12-07');
  const r = readiness({ notes: 'Subject: A\nPreview: B\nSend date: 27/11/2026\nhttps://s.example/products/x' }, {});
  assert.ok(!r.flags.includes('no send date'), r.flags.join('; '));
  assert.equal(parseBrief({ notes: 'Price 10.5 and 1.2 rating', due: '2026-11-10' }).mentionedDates.length, 0, 'decimals are not dates');
});
await t('1.1.13: merge tags keep their pipes, a header row is skipped, a second language column is kept apart', () => {
  const b = parseBrief({ notes: '| Element | Copy |\n|---|---|\n| Subject | Hi {{ first_name|title }} |\n| Preview | Read this |' });
  assert.equal(b.subject, 'Hi {{ first_name|title }}');
  const c = parseBrief({ notes: '| Components | Copy (English) | Copy (French) |\n|---|---|---|\n| Subject | Hello | Bonjour |\n| Preview | Read | Lire |' });
  assert.equal(c.subject, 'Hello');
  assert.equal(c.preview, 'Read');
});
await t('1.1.13: CTA links and placeholders, WhatsApp briefs need no subject, design notes are not template names', () => {
  const b = parseBrief({ notes: 'CTA: [Shop now](https://s.example/c)' });
  assert.equal(b.cta, 'Shop now');
  assert.equal(b.ctaUrl, 'https://s.example/c');
  const t2 = parseBrief({ notes: 'CTA: Shop nu \\[link TBD\\]' });
  assert.equal(t2.cta, 'Shop nu');
  assert.equal(t2.ctaUrl, 'TBD');
  assert.equal(parseBrief({ notes: 'CTA: Get it → https://s.example/p/a-1' }).ctaUrl, 'https://s.example/p/a-1');
  const w = readiness({ name: 'Brand - 27/12 - WhatsApp last chance', notes: 'Text: hi there', due: '2026-12-27' }, {});
  assert.ok(!w.flags.includes('no subject line'), w.flags.join('; '));
  assert.equal(parseBrief({ notes: 'Same layout as: Design note (EN): Final-hours founder email' }).template, null);
});
await t('1.1.13: the studio brief and every brief in the vault read as ready, with no flags; INDEX.md is current', async () => {
  const dir = resolve(TOOLS, '..', 'briefs');
  const { loadVault, indexOf } = await import(pathToFileURL(join(TOOLS, 'vault.mjs')).href);
  const vault = loadVault(join(dir, 'vault'));
  assert.ok(vault.length >= 30, `only ${vault.length} templates in the vault`);
  const briefs = [['STUDIO-BRIEF.md', readFileSync(join(dir, 'STUDIO-BRIEF.md'), 'utf8')], ...vault.map((x) => [x.id, x.brief])];
  for (const [f, notes] of briefs) {
    const r = readiness({ notes }, {}, { website: 'https://northwind.example' });
    assert.equal(r.state, 'ready', `${f}: ${r.flags.join('; ')}`);
    assert.deepEqual(r.flags, [], f);
  }
  for (const x of vault) {
    assert.ok(x.when && x.angles && x.blocks && x.category !== 'Other', `${x.id}: needs Category, Use when, Angles and Blocks that work`);
    assert.ok(!/^\s*(?:subject|preview)\s*:/im.test(x.angles), `${x.id}: angles must not use the Subject:/Preview: labels`);
  }
  assert.equal(readFileSync(join(dir, 'vault', 'INDEX.md'), 'utf8'), indexOf(vault), 'run: node tools/vault.mjs index');
});
await t('board status past review moves the card (approved / shipped), briefs never skip ahead', () => {
  const pm = { ready: ['to do', 'requires edits', 'ok to design'], edits: ['requires edits'], review: ['internal review'], designed: ['waiting for approval', 'internal review', 'load to klaviyo', 'complete'], toDesigner: { approved: 'waiting for approval' } };
  assert.equal(boardPhase('waiting for approval', pm), 'approved');
  assert.equal(boardPhase('Load to Klaviyo', pm), 'shipped');
  assert.equal(boardPhase('ready to send', pm), 'shipped');
  assert.equal(boardPhase('complete', pm), 'shipped');
  assert.equal(boardPhase('internal review', pm), null);
  assert.equal(boardPhase('requires edits', pm), null);
  assert.equal(boardPhase('ok to design', pm), null);
  assert.equal(boardPhase('move to figma', pm), null);
  assert.equal(boardPhase('anything', pm, true), 'shipped');
  assert.equal(boardPhase('Client OK', { approved: ['client ok'], shipped: ['gone'] }), 'approved');
  assert.equal(boardPhase('complete', { shipped: ['gone'] }), null);
});

console.log('\nProducts named without links (1.1.14)');
const { titleMatch } = await import(pathToFileURL(join(TOOLS, 'products.mjs')).href);
const namedBrief = {
  name: 'Duurzame Dinsdag dental routine',
  notes: [
    'Onderwerp: Een gezond hondengebit begint met één gewoonte',
    'Preview: Ontdek hoe een kleine dagelijkse routine een groot verschil kan maken.',
    'Send date: 01/12/2026 10:00',
    '',
    '## Products',
    '',
    'Layout: 3 cards',
    '- Beemzy Oral Wipes - gentle daily cleaning',
    'Probiotica voor Honden',
    '2. Beemzy Tandpoeder',
    'CTA: Shop nu',
    '',
    '## Closing',
    'Text: Tot snel',
  ].join('\n'),
};
await t('named products are read as names, not blocked', () => {
  const r = readiness(namedBrief, { tool: 'clickup', statusField: '(status)' });
  assert.deepEqual(r.brief.productNames, ['Beemzy Oral Wipes', 'Probiotica voor Honden', 'Beemzy Tandpoeder']);
  assert.equal(r.state, 'ready', `state ${r.state}, flags: ${r.flags.join('; ')}`);
  assert.ok(r.flags.includes('products not linked yet (3 named)'));
});
await t('a pasted brief without products or preview is a warning, not a block; no subject still blocks', () => {
  const r = readiness({ notes: 'Subject: Hello\nSome body text' }, { tool: 'clickup', statusField: '(status)' });
  assert.equal(r.state, 'ready', r.flags.join('; '));
  assert.ok(['missing', 'waiting'].includes(readiness({ notes: 'Some body text only' }, { tool: 'clickup', statusField: '(status)' }).state));
});
await t('product title match: whole name, not a near miss', () => {
  assert.equal(titleMatch('Beemzy Oral Wipes', 'Beemzy Oral Wipes for Dogs'), 1);
  assert.ok(titleMatch('Probiotica voor Honden', 'Probiotica voor Katten') < 0.75);
});

console.log(`\n  ${passed} brief tests passed${process.exitCode ? ', some FAILED' : ''}.`);
