// A website that blocks bots (a Cloudflare challenge, a 403): the app can't read it, so your own browser does.
//
//   startCapture()   a one-time token and a small script. Run the script on the brand's site in your browser (paste it in
//                    the console, or ask Claude in Chrome to run it): it reads the logo, colours, fonts, products with
//                    prices, the story and the pictures as you see them, and saves ONE file to Downloads.
//   the watch        the app watches Downloads for that file (one file, so the browser never asks about many downloads)
//   importCapture()  the file becomes the lead's brand card (as if the app had read the site), its pictures go on the
//                    board with the page each came from, and the lead's guidelines are written.
//
// No AI here. Nothing is sent from the site to the app over the network: the file is the only bridge.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BRANDS_DIR, DATA_DIR } from './paths.mjs';
import { readJson, writeJson } from './store.mjs';

const okSlug = (s) => /^[a-z0-9-]{1,60}$/.test(String(s || ''));
const cardFile = (ws, lead) => {
  if (!okSlug(ws) || !okSlug(lead)) throw new Error('Bad lead.');
  return join(BRANDS_DIR, ws, 'prospects', `${lead}.json`);
};
const LANGS = { es: 'Spanish', en: 'English', fr: 'French', nl: 'Dutch', de: 'German', it: 'Italian', pt: 'Portuguese' };
// a site answered like a wall, not like a missing page
export const isBlocked = (card) => !!card?.error && /\b(403|429|503|challenge|forbidden)\b/i.test(card.error);

// ---- the script that runs in your browser, on the brand's own site ----------------------------------------------------------
// Plain browser JavaScript, no libraries. Same-origin fetches only (your browser already passed the site's bot check).
export function captureScript(token) {
  return `(async () => {
const TOKEN = ${JSON.stringify(token)}, MAXPICS = 24;
const abs = (u) => { try { return u ? new URL(u, location.href).href : null; } catch { return null; } };
const page = async (path) => { const r = await fetch(path, { credentials: 'include' }); if (!r.ok) throw new Error(String(r.status)); return new DOMParser().parseFromString(await r.text(), 'text/html'); };
const txt = (el) => (el?.textContent || '').replace(/\\s+/g, ' ').trim();
const NOISE = 'li.product, ul.products, .products, .product, .wc-block-grid, .woocommerce, header, footer, nav, form, aside, .widget, .elementor-widget-wc-elements, .jet-woo-products, [class*=carousel], [class*=slider]';
const home = location.pathname === '/' ? document : await page('/').catch(() => document);
const meta = (d, p) => d.querySelector('meta[property="' + p + '"],meta[name="' + p + '"]')?.content || null;
const bigSrc = (img) => { if (!img) return null; const ss = (img.getAttribute('data-srcset') || img.getAttribute('srcset') || '').split(',').map((s) => s.trim().split(' ')[0]).filter(Boolean); return abs(ss.pop() || img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.getAttribute('src')); };
const out = { v: 1, token: TOKEN, url: location.origin + '/', host: location.hostname.replace(/^www\\./, ''), at: new Date().toISOString(), pages: [{ what: 'Home page', url: location.origin + '/', ok: true, note: 'read in your browser' }] };
out.name = meta(home, 'og:site_name') || txt(home.querySelector('title')).split(/[|\\-–—]/)[0].trim();
out.description = meta(home, 'og:description') || meta(home, 'description');
out.shareImage = abs(meta(home, 'og:image'));
out.themeColor = meta(home, 'theme-color');
out.lang = (home.documentElement.getAttribute('lang') || document.documentElement.lang || '').slice(0, 5);
out.platform = /woocommerce|wp-content/i.test(home.documentElement.innerHTML) ? 'WooCommerce' : /cdn\\.shopify/i.test(home.documentElement.innerHTML) ? 'Shopify' : null;
const logo = home.querySelector('.custom-logo, .site-logo img, header img[class*=logo i], header img[src*=logo i], a[class*=logo i] img, .logo img, img[alt*=logo i], img[src*=logo i]');
out.logo = bigSrc(logo);
// colours and fonts as the browser draws them (buttons and the header count more)
const tally = {}, hex = (c, w) => { const m = c && c.match(/rgba?\\(([^)]+)\\)/); if (!m) return; const [r, g, b, a = 1] = m[1].split(',').map(Number); if (a < 0.5) return; const h = '#' + [r, g, b].map((x) => x.toString(16).padStart(2, '0')).join(''); tally[h] = (tally[h] || 0) + w; };
for (const el of document.querySelectorAll('header, header *, nav, footer, button, .button, .btn, [class*=btn], .elementor-button, .price, .onsale, h1, h2, h3, section, .badge')) { const s = getComputedStyle(el); const btn = el.matches('button, .button, .btn, [class*=btn], .elementor-button, .onsale, .badge'); hex(s.backgroundColor, btn ? 4 : 1); hex(s.color, btn ? 2 : 1); }
out.colours = Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([value, count]) => ({ value, count }));
const ft = {}; for (const [sel, w] of [['h1, h2, h3', 3], ['body, p', 2], ['button, .button, a', 1], ['.price', 1]]) for (const el of document.querySelectorAll(sel)) { const f = getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g, '').trim(); if (f) ft[f] = (ft[f] || 0) + w; }
out.fonts = Object.entries(ft).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([value, count]) => ({ value, count }));
out.headingFont = getComputedStyle(document.querySelector('h1, h2') || document.body).fontFamily.split(',')[0].replace(/["']/g, '').trim();
// navigation, socials, words
const links = [...home.querySelectorAll('a[href]')].map((a) => ({ href: abs(a.getAttribute('href')), text: txt(a) }));
out.nav = [...new Set([...home.querySelectorAll('header nav a, .menu a, nav a')].map(txt).filter((t) => t && t.length < 40))].slice(0, 30);
const find = (re) => links.find((l) => re.test(l.href || ''))?.href || null;
out.contact = { whatsapp: find(/wa\\.me|whatsapp\\.com/i), instagram: find(/instagram\\.com\\/[^/?]+/i), facebook: find(/facebook\\.com\\/[^/?]+/i), tiktok: find(/tiktok\\.com\\/@/i), youtube: find(/youtube\\.com\\//i) };
const words = txt(home.body).slice(0, 20000);
const quiet = home.body.cloneNode(true); quiet.querySelectorAll(NOISE).forEach((e) => e.remove());
out.says = [...new Set([...quiet.querySelectorAll('h1, h2, h3, p, .elementor-heading-title')].map(txt).filter((l) => l.length > 18 && l.length < 170 && !/cookie|©|carrito|cart|iniciar sesi|newsletter/i.test(l)))].slice(0, 16);
out.offers = [...new Set((words.match(/[^.!\\n]{0,40}(\\d{1,2}\\s?%\\s?(off|de descuento|descuento|dto)|env[ií]o[s]? gratis|delivery[^.]{0,30}|retiro[^.]{0,40})[^.!\\n]{0,40}/gi) || []).map((s) => s.trim()))].slice(0, 8);
out.signup = { form: !!home.querySelector('input[type=email]'), tool: (home.documentElement.innerHTML.match(/klaviyo|mailchimp|omnisend|brevo|sendinblue|activecampaign|mailerlite|privy/i) || [])[0]?.toLowerCase() || null };
// products: the shop's own feed first (WooCommerce, Shopify), else the product cards on the page
const products = [];
try { const r = await fetch('/wp-json/wc/store/v1/products?per_page=24&orderby=popularity', { credentials: 'include' }); if (r.ok) for (const p of await r.json()) { const m = 10 ** (p.prices?.currency_minor_unit ?? 0), cur = p.prices?.currency_code || '', f = (n) => (n ? (p.prices.currency_prefix || '') + Number(Number(n) / m).toLocaleString('es') + (p.prices.currency_suffix || '') : null); products.push({ name: new DOMParser().parseFromString(p.name, 'text/html').body.textContent, url: p.permalink, price: f(p.prices?.sale_price || p.prices?.price), was: p.on_sale ? f(p.prices?.regular_price) : null, currency: cur, image: p.images?.[0]?.src || null, category: p.categories?.[0]?.name || null }); } } catch {}
if (!products.length) try { const r = await fetch('/products.json?limit=24', { credentials: 'include' }); if (r.ok) for (const p of (await r.json()).products || []) products.push({ name: p.title, url: location.origin + '/products/' + p.handle, price: p.variants?.[0]?.price, was: p.variants?.[0]?.compare_at_price || null, image: p.images?.[0]?.src || null }); } catch {}
const cards = (d) => [...d.querySelectorAll('li.product, .product.type-product, .wc-block-grid__product, .product-small, .product-card, .grid-product')].map((p) => { const a = p.querySelector('a[href]'); const pr = p.querySelector('.price'); const sale = txt(pr?.querySelector('ins')); return { name: txt(p.querySelector('.woocommerce-loop-product__title, .product-title, .wc-block-grid__product-title, h2, h3')) || p.querySelector('img')?.alt || '', url: abs(a?.getAttribute('href')), price: sale || txt(pr?.querySelector('.amount')) || txt(pr) || null, was: sale ? txt(pr?.querySelector('del')) : null, image: bigSrc(p.querySelector('img')) }; }).filter((x) => x.name && x.url);
if (!products.length) { products.push(...cards(home)); const shop = links.find((l) => /\\/(tienda|shop|productos|store)\\/?$/i.test(l.href || '')); if (shop && products.length < 8) try { products.push(...cards(await page(shop.href))); } catch {} }
const seen = new Set(); out.products = products.filter((p) => !seen.has(p.url) && seen.add(p.url)).slice(0, 24);
out.pages.push({ what: out.products.length + ' products', url: null, ok: !!out.products.length, note: 'read in your browser' });
// the brand's story: the page the site itself links as about
const about = links.find((l) => /qui[eé]nes|nosotros|historia|about|our story|con[oó]cenos/i.test(l.text + ' ' + l.href) && (l.href || '').startsWith(location.origin));
if (about) try { const d = await page(about.href); const main = (d.querySelector('main, article, .entry-content, #content') || d.body).cloneNode(true); main.querySelectorAll(NOISE).forEach((e) => e.remove()); const story = [...main.querySelectorAll('p, h2, h3')].map(txt).filter((t) => t.length > 50).join('\\n').slice(0, 2500) || null; out.about = { url: about.href, text: story, pictures: story ? [] : [...main.querySelectorAll('img')].map(bigSrc).filter((u) => u && !/logo|icon|facebook|instagram|youtube|tiktok|whatsapp|megamenu|banner-pago|\\.svg/i.test(u)).slice(0, 3) }; out.pages.push({ what: '“' + (about.text || 'About') + '” page', url: about.href, ok: !!out.about.text }); } catch (e) { out.about = { url: about.href, text: null, error: 'the page answered ' + e.message }; }
// the big pictures on the home page (banners, lifestyle), as the browser loaded them
const hero = [...document.images].filter((i) => i.naturalWidth >= 700 && !/logo|icon/i.test(i.src)).map((i) => ({ src: bigSrc(i), alt: i.alt })).filter((x) => x.src);
// pictures, small enough to travel in one file
const b64 = (blob) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(blob); });
const pic = async (u, max = 1400) => { const r = await fetch(u, { credentials: 'include' }); if (!r.ok) throw new Error(r.status); const b = await r.blob(); if (/svg/.test(b.type)) return { data: await b64(b), ext: 'svg' }; const bm = await createImageBitmap(b); const s = Math.min(1, max / Math.max(bm.width, bm.height)); const c = document.createElement('canvas'); c.width = Math.round(bm.width * s); c.height = Math.round(bm.height * s); c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height); const png = /png/.test(b.type); return { data: c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.86).split(',')[1], ext: png ? 'png' : 'jpg' }; };
const want = [];
if (out.logo) want.push({ kind: 'logo', title: (out.name || 'Brand') + ' logo', src: out.logo, page: out.url });
if (out.shareImage) want.push({ kind: 'site', title: 'Picture the site shares (social preview)', src: out.shareImage, page: out.url });
for (const x of hero.slice(0, 6)) want.push({ kind: 'site', title: x.alt || 'Home page banner', src: x.src, page: out.url });
for (const p of out.products.slice(0, 12)) if (p.image) want.push({ kind: 'product', title: [p.name, p.price].filter(Boolean).join(' · '), src: p.image, page: p.url });
for (const u of out.about?.pictures || []) want.push({ kind: 'about', title: 'About page', src: u, page: out.about.url });
out.items = []; const done = new Set(); let failed = 0;
for (const w of want) { if (out.items.length >= MAXPICS || done.has(w.src)) continue; done.add(w.src); try { const p = await pic(w.src, w.kind === 'logo' ? 800 : 1400); out.items.push({ ...w, name: 'x.' + p.ext, data: p.data }); } catch { failed++; } }
const file = 'email-studio-capture-' + TOKEN + '.json';
const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' })); a.download = file; document.body.append(a); a.click(); a.remove();
return 'Email Studio capture saved to Downloads as ' + file + ': ' + out.products.length + ' products, ' + out.colours.length + ' colours, ' + out.items.length + ' pictures' + (failed ? ' (' + failed + ' could not be saved)' : '') + '.';
})()`;
}

// ---- tokens and the Downloads watch ---------------------------------------------------------------------------------------------
const TOKENS = join(DATA_DIR, 'captures.json'); // token -> { ws, lead, at }
const watches = new Map(); // token -> timer
export function startCapture(ws, lead, { dir = join(process.env.HOME || '', 'Downloads'), onImport = () => {}, minutes = 60, addToBoard = null } = {}) {
  const card = readJson(cardFile(ws, lead), null);
  if (!card) throw new Error(`No brand card for "${lead}" in ${ws}.`);
  const all = readJson(TOKENS, {}) || {};
  // one live token per lead: starting again keeps it, so a script already copied still works
  let token = Object.keys(all).find((t) => all[t].ws === ws && all[t].lead === lead && Date.now() - Date.parse(all[t].at) < 24 * 3600e3);
  if (!token) { token = Math.random().toString(36).slice(2, 10); all[token] = { ws, lead, at: new Date().toISOString() }; mkdirSync(DATA_DIR, { recursive: true }); writeJson(TOKENS, all); }
  if (!watches.has(token)) {
    const until = Date.now() + minutes * 60000;
    const tick = async () => {
      if (Date.now() > until) return stopCapture(token);
      let names = [];
      try { names = readdirSync(dir).filter((f) => f.startsWith(`email-studio-capture-${token}`) && f.endsWith('.json')); } catch { return; }
      for (const f of names) {
        const full = join(dir, f);
        try { if (Date.now() - statSync(full).mtimeMs < 1500) continue; } catch { continue; }
        try { const r = await importCapture(ws, lead, JSON.parse(readFileSync(full, 'utf8')), { addToBoard }); stopCapture(token); onImport(r); return; } catch {}
      }
    };
    watches.set(token, setInterval(tick, 2500));
  }
  return { token, site: card.website, script: captureScript(token), file: `email-studio-capture-${token}.json`, watching: true };
}
export function stopCapture(token) { clearInterval(watches.get(token)); watches.delete(token); }
export const captureWatching = (ws, lead) => { const all = readJson(TOKENS, {}) || {}; return [...watches.keys()].some((t) => all[t]?.ws === ws && all[t]?.lead === lead); };

// ---- the file becomes the brand card, the board and the guidelines --------------------------------------------------------------
export async function importCapture(ws, lead, cap, { addToBoard } = {}) {
  if (!cap || cap.v !== 1 || !cap.url) throw new Error('That is not an Email Studio capture file.');
  const file = cardFile(ws, lead);
  const before = readJson(file, null);
  if (!before) throw new Error(`No brand card for "${lead}" in ${ws}.`);
  const host = String(cap.host || '').replace(/^www\./, '');
  if (before.host && host && before.host.replace(/^www\./, '') !== host) throw new Error(`The capture is from ${host}, but this lead is ${before.host}.`);
  const code = String(cap.lang || '').slice(0, 2).toLowerCase() || null;
  const site = {
    name: before.name || cap.name, website: before.website || cap.url, host: before.host || host, readAt: cap.at, error: null, checked: true,
    captured: { at: cap.at, by: 'your browser', note: 'The site blocks automated readers, so it was read in your own browser.' },
    description: cap.description || null, platform: cap.platform || null, themeColor: cap.themeColor || null,
    colours: (cap.colours || []).slice(0, 8), fonts: (cap.fonts || []).slice(0, 4), headingFont: cap.headingFont || null, nav: (cap.nav || []).slice(0, 30),
    logo: cap.logo || null, shareImage: cap.shareImage || null,
    language: code ? { code: cap.lang, name: LANGS[code] || cap.lang, from: 'the page’s language tag' } : null,
    offers: (cap.offers || []).slice(0, 8), about: cap.about || null,
    products: (cap.products || []).slice(0, 24).map((p) => ({ name: p.name, url: p.url, price: p.price || null, was: p.was || null, image: p.image || null, category: p.category || null })),
    signup: cap.signup || null, contact: cap.contact || null, says: (cap.says || []).slice(0, 16),
    photos: [cap.shareImage, ...(cap.products || []).map((p) => p.image)].filter(Boolean).slice(0, 10),
    sources: { colours: 'computed styles, in your browser', fonts: 'computed styles, in your browser', logo: cap.logo ? 'home page header' : 'not found', about: cap.about?.url || null, products: cap.platform === 'WooCommerce' ? 'the shop’s product feed (WooCommerce), in your browser' : 'the shop’s pages, in your browser' },
    pages: cap.pages || [],
  };
  // the card the builds read, and the reader's cache (so the next read keeps this instead of the wall)
  const saved = { ...before, ...site, slug: before.slug, lead: before.lead, layoutsFrom: before.layoutsFrom, research: before.research || null };
  writeJson(file, saved);
  const cache = join(DATA_DIR, 'leads', `${String(saved.host).replace(/[^a-z0-9.-]/g, '')}.json`);
  mkdirSync(join(DATA_DIR, 'leads'), { recursive: true });
  writeJson(cache, { ...readJson(cache, {}), ...site, slug: saved.slug, name: saved.name });
  let board = null;
  if (addToBoard && cap.items?.length) {
    for (let i = 0; i < cap.items.length; i += 10) board = await addToBoard(ws, lead, { by: 'your browser', items: cap.items.slice(i, i + 10).map((x) => ({ ...x, url: null, src: x.src, by: 'your browser', note: 'Saved in your browser (the site blocks automated readers)' })) });
  }
  const guidelines = writeGuidelines(ws, lead);
  return { ok: true, name: saved.name, products: site.products.length, colours: site.colours.length, pictures: board ? board.items.length : 0, guidelines };
}

// ---- the lead's guidelines: what every build for it starts from --------------------------------------------------------------
export function writeGuidelines(ws, lead) {
  const c = readJson(cardFile(ws, lead), null);
  if (!c) throw new Error(`No brand card for "${lead}" in ${ws}.`);
  const L = [];
  L.push(`# ${c.name} · brand guidelines`, '', `Website: ${c.website}${c.platform ? ` (${c.platform})` : ''}`, `Read: ${c.readAt || '?'}${c.captured ? ' · read in your browser (the site blocks automated readers)' : ''}`, '');
  L.push('## Logo', c.logo ? `- ${c.logo} (on the board as "Logo")` : '- Not found on the page: take it from a screenshot.', '');
  L.push('## Colours', ...(c.colours || []).map((x, i) => `- ${x.value}${i === 0 ? ' (most used)' : ''}`), c.themeColor ? `- Theme colour: ${c.themeColor}` : '', '');
  L.push('## Type', ...(c.fonts || []).map((x) => `- ${x.value}`), c.headingFont ? `- Headings: ${c.headingFont}` : '', '');
  L.push('## Voice', c.language ? `- Language: ${c.language.name}` : '', ...(c.says || []).slice(0, 10).map((s) => `- "${s}"`), '');
  if (c.offers?.length) L.push('## Offers on the site', ...c.offers.map((s) => `- ${s}`), '');
  L.push('## Products and prices', ...(c.products || []).map((p) => `- ${p.name}: ${p.price || 'no price shown'}${p.was ? ` (was ${p.was})` : ''} · ${p.url}`), '');
  L.push('## Story', c.about?.text ? c.about.text : c.description || 'No about page with words: ask on the call.', c.about?.url ? `\nFrom: ${c.about.url}` : '', '');
  const soc = Object.entries(c.contact || {}).filter(([, v]) => v);
  if (soc.length) L.push('## Where it talks to people', ...soc.map(([k, v]) => `- ${k}: ${v}`), '');
  if (c.research?.text) L.push('## Research', c.research.text, '');
  const out = join(BRANDS_DIR, ws, 'prospects', `${lead}.guidelines.md`);
  writeFileSync(out, L.filter((x, i, a) => !(x === '' && a[i - 1] === '')).join('\n'));
  return `brands/${ws}/prospects/${lead}.guidelines.md`;
}
export const hasGuidelines = (ws, lead) => existsSync(join(BRANDS_DIR, ws, 'prospects', `${lead}.guidelines.md`));
