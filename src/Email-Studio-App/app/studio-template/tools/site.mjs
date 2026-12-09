#!/usr/bin/env node
// What a brand's website says about the brand, read by code (no AI): its name, what it sells, its fonts and colours,
// its main navigation. The brand extractor starts from these facts.
//
//   node tools/site.mjs <url>
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { main, print } from './lib.mjs';

const UA = { 'user-agent': 'Mozilla/5.0 (compatible; EmailStudio/1.1; brand check)', accept: 'text/html,text/css,*/*' };
const GENERIC = /^(inherit|initial|unset|serif|sans-serif|monospace|system-ui|ui-sans-serif|ui-serif|ui-monospace|cursive|fantasy|-apple-system|blinkmacsystemfont|segoe ui|roboto|helvetica neue|helvetica|arial|noto sans|apple color emoji|segoe ui emoji|segoe ui symbol|noto color emoji|times new roman|times|georgia|courier new|courier|menlo|monaco|consolas|var\(.*|icon.*|.*icons?|swiper.*|fontawesome.*|font awesome.*)$/i;
const ent = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&#39;|&apos;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const top = (counts, n) => Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, n).map(([value, count]) => ({ value, count }));

function countFonts(css, into) {
  for (const m of css.matchAll(/font-family\s*:\s*([^;}{]+)/gi)) {
    for (const raw of m[1].split(',')) {
      const f = raw.replace(/!important/i, '').replace(/["']/g, '').trim();
      if (f && f.length < 50 && !GENERIC.test(f)) into[f] = (into[f] || 0) + 1;
    }
  }
}
function countColours(css, into) {
  for (const m of css.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
    let hex = m[1].toLowerCase();
    if (hex.length === 3) hex = [...hex].map((c) => c + c).join('');
    if (['ffffff', '000000'].includes(hex)) continue;
    into[`#${hex}`] = (into[`#${hex}`] || 0) + 1;
  }
}

// everything that can be read from the home page's HTML alone (pure: the self-test uses it)
export function siteFromHtml(html, url) {
  const meta = (re) => ent(html.match(re)?.[1]);
  const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  const title = meta(/<title[^>]*>([^<]*)<\/title>/i);
  const siteName = meta(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i) || meta(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i);
  // "Shop Wool Coats | Northwind" → the shortest part is usually the brand
  const fromTitle = title.split(/\s+[|–—·:-]\s+/).map((s) => s.trim()).filter(Boolean).sort((a, b) => a.length - b.length)[0] || '';
  const fonts = {};
  const colours = {};
  const inline = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n');
  countFonts(inline, fonts);
  countColours(inline, colours);
  for (const m of html.matchAll(/fonts\.googleapis\.com\/css2?\?([^"'>\s]+)/gi)) for (const f of m[1].matchAll(/family=([^&:]+)/g)) { const n = decodeURIComponent(f[1]).replace(/\+/g, ' '); fonts[n] = (fonts[n] || 0) + 5; }
  const nav = [...new Set([...(html.match(/<(?:nav|header)[\s\S]*?<\/(?:nav|header)>/gi) || []).join(' ').matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ent(m[1].replace(/<[^>]+>/g, ' '))).filter((t) => t && t.length > 1 && t.length < 32))].slice(0, 16);
  const stylesheets = [...html.matchAll(/<link[^>]+rel=["']?stylesheet["']?[^>]*>/gi)].map((m) => m[0].match(/href=["']([^"']+)["']/i)?.[1]).filter(Boolean).map((h) => { try { return new URL(h, url).href; } catch { return null; } }).filter(Boolean);
  return {
    url, host,
    name: siteName || fromTitle || host.split('.')[0].replace(/(^|-)([a-z])/g, (_, a, c) => (a ? ' ' : '') + c.toUpperCase()),
    title,
    description: meta(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) || meta(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i),
    themeColor: meta(/<meta[^>]+name=["']theme-color["'][^>]+content=["']([^"']+)["']/i) || null,
    platform: /cdn\.shopify\.com|Shopify\.theme/i.test(html) ? 'Shopify' : /woocommerce/i.test(html) ? 'WooCommerce' : /Magento|mage\/cookies/i.test(html) ? 'Magento' : /bigcommerce/i.test(html) ? 'BigCommerce' : null,
    nav, _fonts: fonts, _colours: colours, stylesheets,
  };
}

export async function siteFacts(url) {
  if (!/^https?:\/\//i.test(url || '')) throw new Error('Give the website as a full link (https://…).');
  const get = async (u, ms = 15000) => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(u, { headers: UA, redirect: 'follow', signal: ctl.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.text();
    } finally {
      clearTimeout(t);
    }
  };
  let html;
  try {
    html = await get(url);
  } catch (e) {
    return { url, error: `The website didn't answer the studio (${e.name === 'AbortError' ? 'no answer in 15 s' : e.message}). The brand book will say so; describe the brand yourself in it.` };
  }
  const s = siteFromHtml(html, url);
  // the theme's own stylesheets say more than the page: read up to three
  for (const css of s.stylesheets.filter((u) => !/fonts\.googleapis|font-?awesome|swiper|slick/i.test(u)).slice(0, 3)) {
    try {
      const text = await get(css, 10000);
      countFonts(text, s._fonts);
      countColours(text, s._colours);
    } catch {}
  }
  const out = { ...s, fonts: top(s._fonts, 6), colours: top(s._colours, 10), readAt: new Date().toISOString() };
  delete out._fonts;
  delete out._colours;
  delete out.stylesheets;
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(async () => print(await siteFacts(process.argv[2])));
}
