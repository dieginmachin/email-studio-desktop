#!/usr/bin/env node
// The website wins: product name, price and the right photos for each linked product.
//   node tools/products.mjs <product-url> [<product-url> ...]
// For each link: the product title, the linked variant (from ?variant=, else the default), its price, the variant's
// own image (use it for the flat), and every other image with its alt text (look for an on-model shot in the same colour).
// Shopify stores: read from /products/<handle>.json. Any other store (Magento, WooCommerce, ...): read from the page's
// HTML, in this order: JSON-LD Product → og: and product:price tags → the <h1> and price metadata. Same answer shape.
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { args, getJson, main, print } from './lib.mjs';

const UA = { 'user-agent': 'EmailStudio/1.0 (product check)' };

export async function product(link) {
  const u = new URL(link);
  const handle = u.pathname.match(/\/products\/([^/?#]+)/)?.[1];
  if (!handle) return productFromPage(link);
  const variantId = u.searchParams.get('variant');
  let data;
  try {
    data = await getJson(`${u.origin}/products/${handle}.json`, UA);
  } catch (e) {
    // a /products/ link on a store that isn't Shopify: try the page itself
    const page = await productFromPage(link);
    if (!page.error) return page;
    return { link, error: `Couldn't read ${u.host}/products/${handle}.json (${e.message}). Not a Shopify store? Check the page by hand.` };
  }
  const p = data.product;
  const v = p.variants.find((x) => String(x.id) === variantId) || p.variants[0];
  const img = (id) => p.images.find((i) => i.id === id);
  const sized = (src) => (src ? `${src}${src.includes('?') ? '&' : '?'}width=1200` : null);
  const colourIdx = (p.options || []).findIndex((o) => /colou?r/i.test(o.name));
  const colour = colourIdx >= 0 ? v[`option${colourIdx + 1}`] : null;
  return {
    link,
    title: p.title,
    handle,
    vendor: p.vendor,
    variant: { id: v.id, title: v.title, colour, price: v.price, currency: v.price_currency || null, compareAt: v.compare_at_price || null, available: v.available ?? null, sku: v.sku || null },
    variantFromLink: !!variantId,
    variantImage: v.image_id ? sized(img(v.image_id)?.src) : null,
    images: p.images.map((i) => ({ id: i.id, src: sized(i.src), alt: i.alt || '', forThisVariant: (i.variant_ids || []).includes(v.id), position: i.position })),
    onSale: !!(v.compare_at_price && Number(v.compare_at_price) > Number(v.price)),
  };
}

// ---- a product named without a link: find its page on the brand's own store ----------------------------------------------
// Shopify stores only (their public search and product feed). Returns the product URL, or null when no product's title
// clearly matches: never a guess. Other stores return null and the brief keeps its "products not linked yet" warning.
const words = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]+/g) || [];
export function titleMatch(name, title) {
  const want = words(name).filter((w) => w.length > 1);
  const have = new Set(words(title));
  if (!want.length) return 0;
  return want.filter((w) => have.has(w)).length / want.length;
}
export async function findProduct(website, name) {
  if (!website || !name) return null;
  const origin = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).origin;
  const pick = (list) => {
    const best = list.map((p) => ({ p, score: titleMatch(name, p.title) })).sort((a, b) => b.score - a.score)[0];
    return best && best.score >= 0.75 && best.p.handle ? `${origin}/products/${best.p.handle}` : null;
  };
  try {
    const r = await getJson(`${origin}/search/suggest.json?q=${encodeURIComponent(name)}&resources[type]=product&resources[limit]=5`, UA, { retries: 0, timeoutMs: 10000 });
    const hit = pick(r?.resources?.results?.products || []);
    if (hit) return hit;
  } catch {}
  try {
    const r = await getJson(`${origin}/products.json?limit=250`, UA, { retries: 0, timeoutMs: 15000 });
    return pick(r?.products || []);
  } catch {
    return null;
  }
}

// ---- any other store: read the product page's HTML ---------------------------------------------------------------------

export async function productFromPage(link) {
  let html;
  try {
    html = await getJson(link, { ...UA, accept: 'text/html' });
  } catch (e) {
    return { link, error: `Couldn't open ${link} (${e.message}). Check the page by hand.` };
  }
  if (typeof html !== 'string') return { link, error: `${link} didn't answer with a web page. Check the page by hand.` };
  return productFromHtml(html, link);
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', uuml: 'ü', Uuml: 'Ü' };
const decode = (s) =>
  String(s ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n] ?? m);
const clean = (s) => decode(String(s ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim() || null;
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([a-z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map((m) => [m[1].toLowerCase(), decode(m[2] ?? m[3])]));
const first = (...xs) => xs.find((x) => x !== null && x !== undefined && x !== '') ?? null;

// "1,479.00" / "1.479,00" / "$1479" / 1479 → "1479.00" (the Shopify format)
function money(v) {
  if (v === null || v === undefined || v === '') return null;
  let s = String(v).replace(/[^\d.,]/g, '');
  const dec = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  if (dec >= 0 && s.length - dec - 1 <= 2) s = `${s.slice(0, dec).replace(/[.,]/g, '')}.${s.slice(dec + 1)}`;
  else s = s.replace(/[.,]/g, '');
  const n = Number(s);
  return s && Number.isFinite(n) ? n.toFixed(2) : null;
}

// the first JSON-LD node whose @type is Product (also inside @graph and arrays)
function jsonLdProduct(html) {
  const find = (x) => {
    if (!x || typeof x !== 'object') return null;
    if (Array.isArray(x)) return x.map(find).find(Boolean) || null;
    const t = [].concat(x['@type'] || []);
    if (t.some((y) => /^(?:Product|ProductGroup)$/i.test(y))) return x;
    return find(x['@graph']);
  };
  for (const m of html.matchAll(/<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const p = find(JSON.parse(m[1].trim()));
      if (p) return p;
    } catch {
      // a broken JSON-LD block: skip it, the meta tags may still have it
    }
  }
  return null;
}

export function productFromHtml(page, link) {
  const html = String(page).replace(/<!--[\s\S]*?-->/g, ''); // commented-out markup isn't on the page
  const u = new URL(link);
  const handle = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '').replace(/\.(?:html?|php)$/i, '') || null;
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => attrs(m[0]));
  const meta = (key) => clean(metas.find((a) => [a.property, a.name, a.itemprop].includes(key))?.content);

  // 1. JSON-LD Product
  const ld = jsonLdProduct(html) || {};
  const ldVariant = [].concat(ld.hasVariant || [])[0] || {};
  const offers = [].concat(ld.offers || ldVariant.offers || [])[0] || {};
  const ldImages = [].concat(ld.image || ldVariant.image || []).map((i) => (typeof i === 'string' ? i : i?.url || i?.contentUrl)).filter(Boolean);
  const ldBrand = typeof ld.brand === 'string' ? ld.brand : ld.brand?.name;
  // 3. the <h1> and the price metadata (microdata, Magento's data-price-amount)
  const h1 = clean(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]);
  const dataPrice = html.match(/data-price-amount\s*=\s*["']([\d.,]+)["'][^>]*data-price-type\s*=\s*["']finalPrice["']/i)?.[1] || html.match(/data-price-amount\s*=\s*["']([\d.,]+)["']/i)?.[1];

  const title = first(clean(ld.name), meta('og:title'), h1, meta('name'));
  const price = money(first(offers.price, offers.lowPrice, meta('product:price:amount'), meta('og:price:amount'), meta('price'), dataPrice));
  const currency = first(offers.priceCurrency, meta('product:price:currency'), meta('og:price:currency'), meta('pricecurrency'), meta('priceCurrency'));
  const imgList = [...new Set([...ldImages, meta('og:image'), meta('og:image:secure_url'), meta('image')].filter(Boolean).map((s) => new URL(s, u).href))];
  // colour: JSON-LD, else the last "(…)" in the name — Magento names carry it: "…, 2056 (Cafe)"
  const colour = first(clean(ld.color || ldVariant.color), title?.match(/\(([^()]+)\)\s*$/)?.[1]?.trim());
  const sku = first(ld.sku, ldVariant.sku, offers.sku, meta('sku'));
  const avail = String(offers.availability || meta('product:availability') || meta('availability') || '');

  const missing = [!title && 'name', !price && 'price'].filter(Boolean);
  if (missing.length) return { link, error: `Couldn't find the product's ${missing.join(' or ')} on ${u.host}${u.pathname} (no JSON-LD Product, og: tags or <h1>/price metadata). Check the page by hand.` };
  return {
    link,
    title,
    handle,
    vendor: first(clean(ldBrand), meta('og:site_name')),
    variant: { id: sku, title: colour, colour, price, currency, compareAt: null, available: /instock/i.test(avail) ? true : /outofstock|soldout/i.test(avail) ? false : null, sku },
    variantFromLink: false,
    variantImage: imgList[0] || null,
    images: imgList.map((src, i) => ({ id: null, src, alt: i === 0 ? title : '', forThisVariant: i === 0, position: i + 1 })),
    onSale: false,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(async () => {
    const links = args()._;
    if (!links.length) throw new Error('Usage: node tools/products.mjs <product-url> [...]');
    const out = [];
    for (const l of links) out.push(await product(l).catch((e) => ({ link: l, error: e.message })));
    print(out);
  });
}
