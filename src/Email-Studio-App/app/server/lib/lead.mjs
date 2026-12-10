// A brand the studio doesn't know yet (a lead, or a client that was never added), straight from the chat.
//
// The person names a website. Before Claude is asked anything, plain code answers three questions:
//   1. Is it in the studio?   a brand, a prospect with a brand card, or neither            → spot()
//   2. What does it look like? name, logo, colours, fonts, language, what it says about itself, products with prices,
//      offers on the page, where people sign up. Read from the site's own pages, each with where it came from  → readLead()
//   3. What should be made?    the person picks in a card (who it is, where to file it, what to make, whose layouts to
//      start from, research or not, copy) and presses once                                 → startLead()
// Only then does Claude run, with all of that in hand: it writes the briefs and queues the builds. It never has to find
// out by itself that the brand is new, and it never files a lead under the brand the person happens to be looking at.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BRANDS_DIR, DATA_DIR, STUDIO_DIR, brandSlugs } from './paths.mjs';
import { loadJobs, readJson, writeJson } from './store.mjs';

const tool = async (name) => import(pathToFileURL(join(STUDIO_DIR, 'tools', `${name}.mjs`)).href);
const LEADS = join(DATA_DIR, 'leads');
let makeBrand = null;
export function initLead({ createBrand }) { makeBrand = createBrand; }

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
export const slugify = (s) => fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const brandJson = (slug) => readJson(join(BRANDS_DIR, slug, 'brand.json'), null);

// ---- 1 · is it in the studio? ------------------------------------------------------------------------------------------------
// links that are never the brand itself: where briefs, designs and chatter live
const NOT_A_BRAND = /(^|\.)(figma\.com|asana\.com|clickup\.com|monday\.com|google\.com|goo\.gl|notion\.so|notion\.site|slack\.com|klaviyo\.com|loom\.com|youtube\.com|youtu\.be|vimeo\.com|dropbox\.com|canva\.com|github\.com|instagram\.com|facebook\.com|tiktok\.com|x\.com|twitter\.com|linkedin\.com|pinterest\.com|wa\.me|whatsapp\.com|bit\.ly|claude\.ai|anthropic\.com|milled\.com|reallygoodemails\.com|shopify\.com|localhost)$/i;
const BARE_TLD = new Set('com mx co io net org shop store es fr de nl be uk us ca au br ar cl pe it pt se dk no fi ch at eu app ai me studio design fit life club boutique fashion beauty coffee cafe pizza wine beer'.split(' '));
export function linksIn(text) {
  const s = String(text || ''), out = [];
  for (const m of s.matchAll(/(https?:\/\/)?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24})(\/[^\s<>()"'\]]*)?/gi)) {
    if (s[m.index - 1] === '@' || /[\w/]/.test(s[m.index - 1] || '')) continue; // an email address, or the middle of something else
    const raw = m[0].replace(/[).,;:!?]+$/, '');
    if (!m[1] && !BARE_TLD.has(m[2].split('.').pop().toLowerCase())) continue; // "notes.txt", "Node.js"
    try { out.push(new URL(m[1] ? raw : `https://${raw}`)); } catch {}
  }
  return out;
}
// every website the studio already has: a brand's own, or a prospect's brand card
function known() {
  const map = new Map();
  for (const slug of brandSlugs()) {
    const b = brandJson(slug);
    if (!b) continue;
    const h = hostOf(b.website);
    if (h) map.set(h, { kind: 'brand', brand: slug, name: b.name || slug });
    const dir = join(BRANDS_DIR, slug, 'prospects');
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.json') && !x.startsWith('_'))) {
      const c = readJson(join(dir, f), null);
      const ch = hostOf(c?.website);
      if (ch && !map.has(ch)) map.set(ch, { kind: 'prospect', brand: slug, brandName: b.name || slug, name: c.name || ch, slug: c.slug || f.replace(/\.json$/, ''), file: `brands/${slug}/prospects/${f}` });
    }
  }
  return map;
}
export function spot(text) {
  const links = linksIn(text);
  const figma = links.filter((u) => /(^|\.)figma\.com$/i.test(u.hostname)).map((u) => u.href);
  const sites = links.filter((u) => !NOT_A_BRAND.test(u.hostname));
  if (!sites.length) return { lead: null, figma };
  const k = known();
  const seen = new Set();
  const all = sites.map((u) => ({ url: `${u.protocol}//${u.hostname}/`, host: u.hostname.replace(/^www\./, '').toLowerCase() })).filter((x) => !seen.has(x.host) && seen.add(x.host)).map((x) => ({ ...x, known: k.get(x.host) || null }));
  return { lead: all.find((x) => !x.known) || all[0], all, figma };
}
// what Claude is told about every website in a message, so it never has to work this out (or get it wrong)
export function leadLines(text) {
  const all = spot(text).all || [];
  if (!all.length) return '';
  return `\n\nWhat the studio knows about the websites in this message (checked by the app just now):\n${all.map((x) => {
    if (x.known?.kind === 'brand') return `- ${x.host} is the brand "${x.known.name}" (slug ${x.known.brand}), already in the studio.`;
    if (x.known) return `- ${x.host} is already in the studio as the prospect "${x.known.name}" in the workspace "${x.known.brandName}" (slug ${x.known.brand}). Its brand card, read from its website, is ${x.known.file}: read it before you fetch the site again, and keep filing its emails in that workspace.`;
    return `- ${x.host} is NOT in the studio: it is not one of the brands and it has no prospect brand card. Treat it as a lead (not a client) unless the person says otherwise. Never file its emails under the brand the person happens to be looking at; they go in a prospects workspace (studio_organize shows which exist).`;
  }).join('\n')}`;
}

// what the person's own words already say they want, so the card opens on it
const NUM = { one: 1, uno: 1, una: 1, two: 2, dos: 2, three: 3, tres: 3, four: 4, cuatro: 4, five: 5, cinco: 5, six: 6, seis: 6, seven: 7, siete: 7, eight: 8, ocho: 8, nine: 9, nueve: 9, ten: 10, diez: 10 };
export function guessMake(text) {
  const t = fold(text);
  const n = (t.match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s+(?:\w+\s+){0,2}(?:emails?|correos?|mails?|designs?|disenos?|concepts?|conceptos?|campaigns?|campanas?)/) || [])[1];
  const count = n ? Number(n) || NUM[n] || null : null;
  if (/presentation|presentacion|deck|replica|replicate|replicar/.test(t) && /figma\.com/.test(t)) return { make: 'deck', count };
  if (/welcome|bienvenida|onboarding/.test(t)) return { make: 'welcome', count };
  if (/concepts?|conceptos?|campaigns?|campanas?|ideas/.test(t) || (count && count > 1)) return { make: 'concepts', count };
  if (count === 1 || /\b(an?|one|un|una) (email|correo|design|diseno)\b/.test(t)) return { make: 'one', count: 1 };
  return null;
}

// ---- 2 · what does it look like? ---------------------------------------------------------------------------------------------
const UA = { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15 EmailStudio', accept: 'text/html,application/json,*/*', 'accept-language': 'es,en;q=0.8,*;q=0.5' };
async function get(url, ms = 15000) {
  const r = await fetch(url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`the site answered ${r.status}`);
  return { url: r.url, text: await r.text() };
}
const NAMED = { aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', iexcl: '¡', iquest: '¿', agrave: 'à', egrave: 'è', ecirc: 'ê', ccedil: 'ç', ouml: 'ö', auml: 'ä', euro: '€', pound: '£', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', deg: '°' };
const ent = (s) => String(s || '').replace(/&([a-zA-Z]+);/g, (m, n) => NAMED[n] ?? m).replace(/&amp;/g, '&').replace(/&#0?39;|&apos;|&#x27;|&rsquo;|&#8217;/g, '’').replace(/&quot;|&#8220;|&#8221;/g, '"').replace(/&nbsp;|&#160;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&[a-z]+;/gi, ' ');
const visible = (html) => String(html || '').replace(/<(script|style|noscript|svg|template|iframe)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
export const textOf = (html) => ent(visible(html).replace(/<(br|\/p|\/div|\/h\d|\/li|\/section)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t\r]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

const ABOUT = /qui[eé]nes?\s*somos|nosotros|nuestra\s+historia|con[oó]cenos|sobre\s+(nosotros|la\s+marca)|about|our\s+story|who\s+we\s+are|notre\s+histoire|qui\s+sommes|over\s+ons|[uü]ber\s+uns|chi\s+siamo|sobre\s+n[oó]s/i;
const ABOUT_HREF = /(about|nosotros|quienes|quiénes|historia|story|conocenos|sobre|over-ons|uber-uns|chi-siamo)/i;
const LANGS = { es: 'Spanish', en: 'English', fr: 'French', nl: 'Dutch', de: 'German', it: 'Italian', pt: 'Portuguese', da: 'Danish', sv: 'Swedish', nb: 'Norwegian', no: 'Norwegian', fi: 'Finnish' };
const HINT = { es: / (el|la|los|las|de|para|con|y|tu|nuestra|envío|compra) /g, en: / (the|and|for|with|your|our|shop|free) /g, fr: / (le|la|les|des|pour|avec|votre|notre) /g, nl: / (de|het|een|voor|met|jouw|onze) /g, de: / (der|die|das|und|für|mit|unsere) /g, it: / (il|la|per|con|nostra|della) /g, pt: / (o|a|os|para|com|nossa|você) /g };
function languageOf(html, text) {
  const attr = (html.match(/<html[^>]*\blang=["']?([a-zA-Z-]{2,10})/i) || [])[1] || null;
  const guess = Object.entries(HINT).map(([k, re]) => [k, (` ${text.toLowerCase()} `.match(re) || []).length]).sort((a, b) => b[1] - a[1])[0];
  // a theme left on "en" over a Spanish shop: the words on the page win when they are clear about it
  const code = guess && guess[1] > 12 && (!attr || !attr.toLowerCase().startsWith(guess[0])) ? guess[0] : (attr || guess?.[0] || 'en');
  const short = code.slice(0, 2).toLowerCase();
  return { code, name: `${LANGS[short] || code}${/-mx$/i.test(code) ? ' (Mexico)' : ''}`, from: code === attr ? 'the page’s language tag' : 'the words on the page' };
}
// every link on a page, with what it says
function anchors(html, base) {
  const out = [];
  for (const m of visible(html).matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let href; try { href = new URL(ent(m[1]), base).href; } catch { continue; }
    out.push({ href, text: ent(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim(), html: m[2] });
  }
  return out;
}
// the readable part of a page: its paragraphs, without the menu, the cart and the footer. Some brands put their story
// inside pictures: then there are no words to read, and the pictures are what is kept.
const BOILER = /cookie|©|copyright|derechos reservados|all rights reserved|carrito|\bstock\b|monto m[ií]nimo|add to cart|your cart|shopping cart|checkout|newsletter|suscr[ií]bete|inicia(r)? sesi[oó]n|log ?in/i;
function story(html, base) {
  const v = visible(html);
  let part = (v.match(/<main\b[\s\S]*?<\/main>/i) || v.match(/<article\b[\s\S]*?<\/article>/i) || [])[0];
  if (!part) { const i = v.search(/<h1\b/i); part = (i >= 0 ? v.slice(i) : v).replace(/<(header|nav)\b[\s\S]*?<\/\1>/gi, ' ').split(/<footer\b/i)[0]; }
  const paras = textOf(part).split('\n').map((l) => l.trim()).filter((l) => l.length >= 60 && !BOILER.test(l));
  const pictures = [...part.matchAll(/<img\b[^>]*?(?:data-)?src=["']([^"']+)["'][^>]*>/gi)].filter((m) => !/logo|icon|sprite|payment|flag|avatar|placeholder|\.svg/i.test(m[0])).map((m) => { try { return new URL(ent(m[1]), base).href; } catch { return null; } }).filter(Boolean);
  return { text: [...new Set(paras)].join('\n').slice(0, 2200), pictures: [...new Set(pictures)].slice(0, 4) };
}
// keep a few pictures beside the card, so Claude can open them like any file
async function keepPictures(host, name, urls) {
  const dir = join(LEADS, host.replace(/[^a-z0-9.-]/g, ''));
  const out = [];
  for (const [i, url] of urls.entries()) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15000) });
      const type = r.headers.get('content-type') || '';
      const ext = /png/.test(type) ? 'png' : /webp/.test(type) ? 'webp' : /gif/.test(type) ? 'gif' : /jpe?g/.test(type) ? 'jpg' : null;
      const buf = Buffer.from(await r.arrayBuffer());
      if (!r.ok || !ext || buf.length < 2000 || buf.length > 8e6) continue;
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `${name}-${i + 1}.${ext}`);
      writeFileSync(file, buf);
      out.push({ url, file: `data/leads/${host.replace(/[^a-z0-9.-]/g, '')}/${name}-${i + 1}.${ext}` });
    } catch {}
  }
  return out;
}
const money = (n, cur) => (n == null || Number.isNaN(Number(n)) ? null : `${cur === 'EUR' ? '€' : cur === 'GBP' ? '£' : '$'}${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}${cur && !['USD', 'EUR', 'GBP'].includes(cur) ? ` ${cur}` : ''}`);
async function productsOf(origin, homeHtml) {
  // Shopify
  try {
    const j = JSON.parse((await get(`${origin}/products.json?limit=12`, 9000)).text);
    const list = (j.products || []).map((p) => ({ name: p.title, url: `${origin}/products/${p.handle}`, price: money(p.variants?.[0]?.price, null), image: p.images?.[0]?.src || null }));
    if (list.length) return { list, from: 'the shop’s product feed (Shopify)' };
  } catch {}
  // WooCommerce
  try {
    const j = JSON.parse((await get(`${origin}/wp-json/wc/store/v1/products?per_page=12`, 9000)).text);
    const list = (Array.isArray(j) ? j : []).map((p) => ({ name: ent(p.name), url: p.permalink, price: p.prices?.price ? money(Number(p.prices.price) / 10 ** (p.prices.currency_minor_unit ?? 2), p.prices.currency_code) : null, image: p.images?.[0]?.src || null }));
    if (list.length) return { list, from: 'the shop’s product feed (WooCommerce)' };
  } catch {}
  // what the home page declares about its products
  const list = [];
  for (const m of homeHtml.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let j; try { j = JSON.parse(m[1]); } catch { continue; }
    const walk = (x) => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) return x.forEach(walk); if (/Product/i.test(String(x['@type'])) && x.name) { const o = Array.isArray(x.offers) ? x.offers[0] : x.offers; list.push({ name: ent(x.name), url: x.url || null, price: o?.price ? money(o.price, o.priceCurrency) : null, image: [].concat(x.image || [])[0] || null }); } Object.values(x).forEach(walk); };
    walk(j);
  }
  if (list.length) return { list: list.slice(0, 12), from: 'the home page’s product data' };
  // last: links that look like product pages, with the price printed next to them when there is one
  const seen = new Set();
  for (const a of anchors(homeHtml, origin)) {
    if (!/\/(products?|producto|productos|tienda|shop|p)\/[^/?#]+\/?$/i.test(new URL(a.href).pathname) || seen.has(a.href)) continue;
    const img = (a.html.match(/<img[^>]+(?:data-)?src=["']([^"']+)["']/i) || [])[1];
    const name = a.text || ent((a.html.match(/alt=["']([^"']+)["']/i) || [])[1] || '');
    if (!name || name.length > 80) continue;
    seen.add(a.href);
    const at = homeHtml.indexOf(a.html);
    const near = at >= 0 ? textOf(homeHtml.slice(at, at + 1200)) : '';
    list.push({ name: name.replace(/\s*[$€£]\s?[\d.,]+.*$/, '').trim(), url: a.href, price: (`${a.text} ${near}`.match(/[$€£]\s?\d[\d.,]*/) || [])[0] || null, image: img ? new URL(ent(img), origin).href : null });
  }
  return { list: list.slice(0, 12), from: list.length ? 'product links on the home page' : null };
}
function offersOf(text) {
  const out = new Set();
  for (const m of text.matchAll(/(\d{1,2})\s?%\s?(?:off|de\s+descuento|descuento|dto\.?|korting|de\s+r[ée]duction|rabatt)[^.\n]{0,50}/gi)) if (Number(m[1]) > 0) out.add(m[0].trim());
  for (const m of text.matchAll(/(?:env[ií]o|entrega)s?\s+gratis[^.\n]{0,60}|free\s+(?:shipping|delivery)[^.\n]{0,60}|gratis\s+verzending[^.\n]{0,60}|livraison\s+gratuite[^.\n]{0,60}/gi)) out.add(m[0].trim());
  for (const m of text.matchAll(/(?:hasta\s+)?\d{1,2}\s+(?:MSI|meses\s+sin\s+intereses)/gi)) out.add(m[0].trim());
  return [...out].map((s) => s.replace(/\s+/g, ' ').slice(0, 90)).slice(0, 5);
}

const cacheFile = (host) => join(LEADS, `${host.replace(/[^a-z0-9.-]/g, '')}.json`);
export async function readLead(url, { force = false } = {}) {
  const host = hostOf(url);
  if (!host) throw new Error('Give the brand’s website as a link.');
  const cached = readJson(cacheFile(host), null);
  if (cached && !force && Date.now() - Date.parse(cached.readAt || 0) < 6 * 3600e3) return cached;
  // read in your browser because the site blocks automated readers: kept until you capture it again
  if (cached?.captured && !force) return cached;
  const home = `https://${host}/`;
  const pages = [];
  const card = { slug: slugify(host.split('.')[0]), name: null, website: home, host, readAt: new Date().toISOString(), error: null, checked: false };
  let html = '', origin = `https://${host}`;
  try {
    const r = await get(home).catch(() => get(`https://www.${host}/`));
    html = r.text;
    origin = new URL(r.url).origin;
    card.website = `${origin}/`;
    pages.push({ what: 'Home page', url: r.url, ok: true });
  } catch (e) {
    card.error = `The website couldn’t be read (${e.name === 'TimeoutError' ? 'it took too long to answer' : e.message}).`;
    pages.push({ what: 'Home page', url: home, ok: false, error: card.error });
  }
  if (html) {
    const [{ siteFacts }, { imagesFromHtml }] = await Promise.all([tool('site'), tool('prospect')]);
    const s = await siteFacts(card.website).catch((e) => ({ error: e.message }));
    const text = textOf(html);
    Object.assign(card, {
      name: ent(s.name || '') || null, description: ent(s.description || '') || null, platform: s.platform || (/woocommerce|wp-content/i.test(html) ? 'WooCommerce' : /tiendanube|nuvemshop/i.test(html) ? 'Tiendanube' : /wix\.com|wixstatic/i.test(html) ? 'Wix' : /squarespace/i.test(html) ? 'Squarespace' : null),
      themeColor: s.themeColor || null, colours: (s.colours || []).slice(0, 6), fonts: (s.fonts || []).filter((f) => !/[:;{}]/.test(f.value)).slice(0, 4), nav: (s.nav || []).slice(0, 12),
      ...imagesFromHtml(html, card.website), language: languageOf(html, text), offers: offersOf(text),
    });
    card.slug = slugify(card.name || host.split('.')[0]);
    const links = anchors(html, card.website).filter((a) => hostOf(a.href) === hostOf(card.website));
    // the page where the brand tells its own story: the link the site itself gives, never a guessed address
    const about = links.find((a) => ABOUT.test(a.text)) || links.find((a) => ABOUT_HREF.test(new URL(a.href).pathname));
    if (about) {
      try {
        const r = await get(about.href, 12000);
        const st = story(r.text, r.url);
        const pics = st.text.length < 200 && st.pictures.length ? await keepPictures(host, 'about', st.pictures) : [];
        card.about = { url: r.url, text: st.text || null, pictures: pics, error: st.text || pics.length ? null : 'the page has no words the app could read (it may be drawn by a script)' };
        pages.push({ what: `“${about.text || 'About'}” page`, url: r.url, ok: !card.about.error, error: card.about.error, note: !st.text && pics.length ? `its story is inside ${pics.length} picture${pics.length === 1 ? '' : 's'}, kept for Claude to read` : null });
      } catch (e) {
        card.about = { url: about.href, text: null, error: e.name === 'TimeoutError' ? 'it took too long to answer' : e.message };
        pages.push({ what: `“${about.text || 'About'}” page`, url: about.href, ok: false, error: card.about.error });
      }
    } else card.about = null;
    const p = await productsOf(origin, html);
    card.products = p.list;
    if (p.list.length) pages.push({ what: `${p.list.length} product${p.list.length === 1 ? '' : 's'}`, url: null, ok: true, from: p.from });
    const tool_ = (html.match(/klaviyo|mailchimp|omnisend|sendinblue|brevo|activecampaign|mailerlite|privy/i) || [])[0] || null;
    card.signup = { form: /type=["']email["']/i.test(html) || /newsletter|suscr[ií]bete|subscribe|bolet[ií]n/i.test(text), tool: tool_ ? tool_.toLowerCase() : null };
    const all = anchors(html, card.website);
    card.contact = { whatsapp: all.find((a) => /wa\.me|api\.whatsapp\.com|web\.whatsapp\.com/i.test(a.href))?.href || null, instagram: all.find((a) => /instagram\.com\/[^/?]+/i.test(a.href))?.href || null, facebook: all.find((a) => /facebook\.com\/[^/?]+/i.test(a.href))?.href || null, tiktok: all.find((a) => /tiktok\.com\/@/i.test(a.href))?.href || null };
    card.photos = [...new Set([card.shareImage, ...p.list.map((x) => x.image)].filter(Boolean))].slice(0, 10);
    // the opening words of the home page: how the brand talks, before any research
    card.says = text.split('\n').map((l) => l.trim()).filter((l) => l.length > 24 && l.length < 160 && !BOILER.test(l)).slice(0, 8);
    card.sources = { colours: 'site CSS', fonts: 'site CSS + Google Fonts', logo: card.logo ? 'home page header' : card.logoInline ? 'inline SVG in the header (take it from a screenshot)' : 'not found', about: card.about?.text ? card.about.url : null, products: p.from };
    if (s.error && !card.colours.length) card.note = `Colours and fonts couldn’t be read from the stylesheets (${s.error}).`;
  }
  if (card.error && cached?.captured) return { ...cached, note: `Read again just now and the site still blocks automated readers (${card.error}); this is what your browser read.` };
  card.name = card.name || host.split('.')[0].replace(/(^|-)([a-z])/g, (_, a, c) => (a ? ' ' : '') + c.toUpperCase());
  card.pages = pages;
  mkdirSync(LEADS, { recursive: true });
  writeJson(cacheFile(host), card);
  return card;
}

// ---- 3 · what should be made? ------------------------------------------------------------------------------------------------
// what the card offers: where a lead can be filed, whose designs it can start from, and what a build costs here
export async function leadOptions() {
  const brands = brandSlugs().map((slug) => ({ slug, ...(brandJson(slug) || {}) })).filter((b) => b.name);
  let per = {};
  try { for (const e of (await tool('layouts')).layoutIndex()) per[e.brand] = (per[e.brand] || 0) + 1; } catch {}
  const builds = loadJobs().jobs.filter((j) => j.type === 'build' && j.status === 'done' && j.startedAt && j.endedAt).slice(-20);
  const mid = (xs) => { const s = xs.filter((x) => x > 0).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
  return {
    workspaces: brands.filter((b) => b.prospects).map((b) => ({ slug: b.slug, name: b.name, prospects: existsSync(join(BRANDS_DIR, b.slug, 'prospects')) ? readdirSync(join(BRANDS_DIR, b.slug, 'prospects')).filter((f) => f.endsWith('.json') && !f.startsWith('_')).length : 0 })),
    brands: brands.filter((b) => per[b.slug]).map((b) => ({ slug: b.slug, name: b.name, designs: per[b.slug] })).sort((a, b) => b.designs - a.designs),
    designs: Object.values(per).reduce((n, x) => n + x, 0),
    build: { ms: mid(builds.map((j) => Date.parse(j.endedAt) - Date.parse(j.startedAt))) || 11 * 60000, usd: mid(builds.map((j) => j.costUsd || 0)), runs: builds.length },
  };
}

const MAKE = {
  one: (n) => ({ count: 1, say: 'one email', ask: 'Make ONE email: the strongest first email for this brand (say in one line why you chose it).' }),
  welcome: (n) => ({ count: n || 5, say: `a welcome series of ${n || 5}`, ask: `Make a welcome series of ${n || 5} emails, in order (for example: the welcome and what the brand is, the brand’s story, proof from customers, the best sellers, a last nudge). Fit it to what this brand actually sells.` }),
  concepts: (n) => ({ count: n || 5, say: `${n || 5} campaign concepts`, ask: `Make ${n || 5} campaign emails, each a different creative concept (different angle, different layout family), so the set shows range.` }),
  deck: () => ({ count: 0, say: 'a replica of the deck', ask: 'Replicate the reference deck for this brand: read it in Figma first (its structure, flows and emails), then propose the same structure for this brand.' }),
};
const SAFE_SLUG = /^[a-z0-9][a-z0-9-]{0,60}$/;

// the person pressed the button: file the brand, save its card where the builds read it, and write what Claude is told
export async function startLead({ url, settings = {}, text = '', figma = [] }) {
  const s = settings || {};
  const card = await readLead(url);
  // a site that is already a lead stays where it was filed, under the same card
  const prior = known().get(card.host);
  const had = prior?.kind === 'prospect' && !s.workspace ? prior : null;
  const name = String(s.name || had?.name || card.name || '').trim().slice(0, 60) || card.host;
  const pslug = had?.slug || slugify(name);
  const kind = s.kind === 'client' ? 'client' : 'lead';
  const make = (MAKE[s.make] || MAKE.one)(Math.max(1, Math.min(12, Number(s.count) || 0)) || null);
  const all = brandSlugs().map((slug) => ({ slug, ...(brandJson(slug) || {}) }));
  const from = s.from && s.from !== 'closest' && SAFE_SLUG.test(s.from) && all.some((b) => b.slug === s.from) ? s.from : null;
  // where it is filed: a lead in a prospects workspace; a new client in a place of its own
  let ws = kind === 'lead' && SAFE_SLUG.test(String(s.workspace || had?.brand || '')) ? all.find((b) => b.slug === (s.workspace || had.brand) && b.prospects) : null;
  let made = null;
  if (!ws) {
    if (kind === 'lead') ws = all.find((b) => b.prospects) || null;
    if (!ws) {
      const like = all.find((b) => b.slug === from) || all.find((b) => b.prospects && b.figma?.fileKey) || all.find((b) => b.figma?.fileKey) || null;
      const wsName = kind === 'client' ? name : 'Prospects';
      if (all.some((b) => b.slug === slugify(wsName))) ws = all.find((b) => b.slug === slugify(wsName));
      else {
        ws = makeBrand({ ...(like ? { figma: like.figma, frame: like.frame, images: like.images, fonts: like.fonts } : {}), name: wsName, code: '', website: kind === 'client' ? card.website : '', prospects: true });
        made = ws.name;
      }
    }
  }
  const dir = join(BRANDS_DIR, ws.slug, 'prospects');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${pslug}.json`);
  const before = readJson(file, null);
  const saved = { ...(before || {}), ...card, slug: pslug, name, lead: { kind, layoutsFrom: from, copy: s.copy === 'mine' ? 'mine' : 'draft', research: !!s.research, addedAt: before?.lead?.addedAt || new Date().toISOString() }, layoutsFrom: from, research: before?.research || null };
  writeJson(file, saved);
  const rel = `brands/${ws.slug}/prospects/${pslug}.json`;
  const fromName = from ? all.find((b) => b.slug === from)?.name : null;
  const deck = s.make === 'deck' ? (figma[0] || null) : null;
  const go = s.go === 'build' && make.count > 0 && !deck ? 'build' : 'plan';
  const lang = card.language?.name || 'the language of its website';

  const display = `Set up ${name} (${card.host}) as a ${kind === 'client' ? 'new client' : 'lead'} in ${ws.name}: ${make.say}, layouts from ${fromName || 'the closest of my designs'}, ${s.research ? 'with web research' : 'from its website only'}, ${s.copy === 'mine' ? 'my copy' : 'copy drafted by the studio'}. ${go === 'build' ? 'Build now.' : 'Plan first.'}`;
  const hidden = [
    '',
    '',
    'LEAD SETUP. The person chose all of this in the app’s setup card a moment ago; it is settled, so do not ask about any of it again.',
    `- Brand: ${name} · ${card.website} · ${kind === 'client' ? 'a new client that has no approved emails yet' : 'a lead, NOT a client yet (this is a pitch: it has to impress)'}.`,
    `- Filed in: the workspace "${ws.name}" (brand slug ${ws.slug})${made ? ', which the app just created' : ''}. Every brief and email for ${name} goes there, never anywhere else.`,
    `- Its brand card is saved at ${rel}. The app read it from the website seconds ago: logo, colours, fonts, language, what the brand says about itself (about), products with real prices, offers found on the page, where people sign up, photos. Read that file FIRST with Read${existsSync(join(dir, `${pslug}.guidelines.md`)) ? `, then its guidelines at brands/${ws.slug}/prospects/${pslug}.guidelines.md (logo, colours, type, products and prices, story: the lead's main guidelines)` : ''}.${card.captured ? ' The site blocks automated readers, so it was read in the person’s own browser: do not try to fetch it (WebFetch gets a 403); everything it showed is in the card.' : ''} Do not fetch the home page again; open another page of the site only for something the card lacks.${card.error ? ` The site could not be read (${card.error}); work from what the person wrote and say so.` : ''}${card.about?.pictures?.length && !card.about.text ? ` Its about page has no words: the story is typed inside pictures, kept at ${card.about.pictures.map((x) => x.file).join(', ')}. Open them with Read and take the brand story from what they say.` : card.about?.error ? ` Its about page (${card.about.url}) could not be read by the app (${card.about.error}); try it once with WebFetch, and if it still fails, write the brand story from the home page words and mark it [confirm with the client].` : ''}`,
    `- Make: ${make.ask}`,
    `- Layouts: ${from ? `each email starts from an approved design of "${fromName}" only (the card says so; the studio’s matcher follows it).` : 'each email starts from the closest approved design across every brand in the studio (the matcher does this before each build; you do not pick).'} Only the structure is borrowed. Colours, fonts, logo, photos and words are ${name}’s.`,
    s.research
      ? `- Research: before writing, search the web (4 to 6 searches at most) for ${name} itself (reviews, press, social, what customers say) and for how two or three brands like it email their list. Then save what you learned as 6 to 10 plain lines with studio_api POST /api/lead/research { "brand": "${ws.slug}", "slug": "${pslug}", "research": "…" } so every later email for ${name} has it.`
      : '- Research: none this time. Use the brand card only; do not search the web.',
    `- Pictures: the app is gathering ${name}'s pictures onto the lead's board right now (website, products, about page), each with the page it came from; the person picks there which ones the emails may use, and every build gets exactly those. ${s.research ? `When your searches turn up real pictures of ${name} (its products, shop, people, press, Instagram posts), add up to 8 with studio_api POST /api/inspo/${ws.slug}/${pslug} { "items": [{ "url": "<the image file>", "page": "<the page you saw it on>", "kind": "found" or "social", "title": "<what it shows>" }] }. Only ${name}'s own pictures: never stock photos, never another brand's.` : 'Do not search for more.'} Never put a picture in a brief that is not on the board or in the brief's files.`,
    s.copy === 'mine'
      ? '- Copy: the person will give the copy. Write the briefs with the structure and a clear [COPY: …] placeholder per section, and say which sections wait for their words.'
      : `- Copy: write it yourself, in ${lang}, in the voice the site uses (the card’s "says" and "about"). Use real product names and prices from the card. Never invent an offer, a discount, a deadline, a review or a number: where one is needed write [X: confirm with ${name}].`,
    deck ? `- Reference deck: ${deck}. Look at its structure with the Figma tools (metadata first, then screenshots of the parts that matter).` : '',
    '',
    'How to do it:',
    `1. Read ${rel}.${s.research ? ' Do the research and save it.' : ''}`,
    `2. GET /api/brief-template (studio_api) once, for the exact brief format. Write one brief per email in that format. The first lines of every brief must be:\n   **Brand:** ${name} — ${card.website}\n   and its name must be: Prospects - "${name}" <email name>   (the quotes matter: the studio reads the brand from them).\n   Put the look in "Design note" lines (which photo from the card, which product), and link products by their real URLs from the card.`,
    `3. Add each brief with studio_api POST /api/brands/${ws.slug}/briefs { "text": "<the brief>", "name": "<its name>", "fit": false }. It answers with the new email id (h-…).`,
    go === 'build'
      ? `4. The person pressed “Build now”: that is their go for these ${make.count} build${make.count === 1 ? '' : 's'}. Queue each with studio_run { type: "build", brand: "${ws.slug}", target: "<id>", notes: "draft-copy" }, in order. Do not ask again.`
      : `4. Do NOT queue anything yet. Show the plan: for each email its name, subject line, the angle in one line and what it will start from. Then ask for the go in one line, with what it will use (${make.count ? `${make.count} builds` : 'the number of builds'}).`,
    `5. Answer short: what you set up, then the emails as a list, each with its reference [[${ws.slug}/<id>]] once you have ids. Say what needs ${name}’s word (offers, dates) in one line. Do not describe the brand back to the person; the card on screen already shows it.`,
    text ? `\nThe person’s own words when they asked (keep to anything specific in them):\n"""${String(text).slice(0, 4000)}"""` : '',
  ].filter((l) => l !== '').join('\n');
  return { display, hidden: `\n\n${hidden}`, workspace: { slug: ws.slug, name: ws.name, made: !!made }, prospect: { slug: pslug, name, file: rel }, make: { kind: s.make || 'one', count: make.count }, go };
}

// what Claude learned on the web about a prospect, kept on its brand card so every later build reads it
export function saveResearch({ brand, slug, research }) {
  if (!SAFE_SLUG.test(String(brand || '')) || !SAFE_SLUG.test(String(slug || ''))) throw new Error('Say which prospect (brand and slug).');
  const file = join(BRANDS_DIR, brand, 'prospects', `${slug}.json`);
  const card = readJson(file, null);
  if (!card) throw new Error(`No brand card for "${slug}" in ${brand}.`);
  card.research = { text: String(research || '').trim().slice(0, 6000), at: new Date().toISOString() };
  if (!card.research.text) throw new Error('Nothing to save.');
  writeJson(file, card);
  return { ok: true, file: `brands/${brand}/prospects/${slug}.json` };
}
