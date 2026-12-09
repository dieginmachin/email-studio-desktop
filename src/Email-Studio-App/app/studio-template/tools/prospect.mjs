#!/usr/bin/env node
// A prospect's brand card, read from its own website by code (no AI), in about a minute.
//
// Some clients send emails for many brands: an agency pitching prospects, a group with several shops. Each brief then
// names its own brand ("**Brand:** Northwind — https://northwind.example/"). The client (brand.json) keeps the rules; the prospect
// card gives the look: logo, colours, fonts, voice and photos, each with where it was read. The build dresses the
// matched layout in this card.
//
//   brands/<client>/prospects/<slug>.json      one card per prospect, reused by every email for it
//   brands/<client>/emails/<id>/prospect.json  a copy beside the email (the build and the dossier read it)
//
//   node tools/prospect.mjs <client> <emailId>   read the brief, make (or reuse) the card
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { args, brandDir, main, print, readJson, writeJson } from './lib.mjs';
import { siteFacts } from './site.mjs';

const UA = { 'user-agent': 'Mozilla/5.0 (compatible; EmailStudio/1.2; brand card)', accept: 'text/html,*/*' };
const slugify = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

// the prospect a brief is for: its name (from the task title or a "Brand:" line) and its website
export function prospectOf(task = {}) {
  const notes = String(task.notes || '');
  const title = String(task.name || '');
  const line = notes.match(/\*{0,2}(?:brand|marque|marca|merk)\*{0,2}\s*:\*{0,2}\s*([^\n—–|]+?)\s*[—–|-]+\s*\[?(https?:\/\/[^\s)\]]+)/i);
  const quoted = title.match(/["“«]([^"”»]{2,40})["”»]/);
  const name = (line?.[1] || quoted?.[1] || '').replace(/[*_]/g, '').trim();
  const url = line?.[2] || notes.match(/\b(?:site|website|web|url)\s*:\s*\[?(https?:\/\/[^\s)\]]+)/i)?.[1] || null;
  return name || url ? { name: name || null, website: url ? url.replace(/[).,]+$/, '') : null } : null;
}

// logo and share image: what the home page points at (header <img> with "logo", og:image, apple-touch-icon)
export function imagesFromHtml(html, base) {
  const abs = (u) => { try { return new URL(u.replace(/&amp;/g, '&'), base).href; } catch { return null; } };
  const tags = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const logoTag = tags.find((t) => /logo/i.test(t)) || null;
  const src = logoTag?.match(/\s(?:data-)?src=["']([^"']+)["']/i)?.[1] || logoTag?.match(/srcset=["']([^"'\s]+)/i)?.[1] || null;
  const svgLogo = /<svg[^>]*class=["'][^"']*logo/i.test(html);
  const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)?.[1];
  const icon = html.match(/<link[^>]+rel=["']apple-touch-icon["'][^>]+href=["']([^"']+)["']/i)?.[1];
  return { logo: src ? abs(src) : null, logoInline: !src && svgLogo, shareImage: og ? abs(og) : null, icon: icon ? abs(icon) : null };
}

export async function makeCard(client, emailId, { task = null, force = false } = {}) {
  const dir = join(brandDir(client), 'emails', emailId);
  const t = task || readJson(join(dir, 'task.json'), {}) || {};
  const p = prospectOf(t);
  if (!p) return { error: 'The brief doesn’t name a prospect brand or its website.' };
  const slug = slugify(p.name || new URL(p.website).hostname.replace(/^www\./, '').split('.')[0]);
  const cardsDir = join(brandDir(client), 'prospects');
  mkdirSync(cardsDir, { recursive: true });
  const file = join(cardsDir, `${slug}.json`);
  let card = readJson(file, null);
  const fresh = card && Date.now() - Date.parse(card.readAt || 0) < 30 * 864e5;
  if (!card || force || !fresh) {
    if (!p.website) card = { slug, name: p.name, website: null, readAt: new Date().toISOString(), error: 'No website in the brief: add one, or a Figma link with the brand’s emails.' };
    else {
      const s = await siteFacts(p.website);
      let imgs = {};
      if (!s.error) {
        try {
          const r = await fetch(p.website, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(15000) });
          imgs = imagesFromHtml(await r.text(), p.website);
        } catch {}
      }
      // what a setup in the chat added (whose layouts, research, the brand's story and products) stays when the look is read again
      const kept = card ? Object.fromEntries(['lead', 'layoutsFrom', 'research', 'about', 'products', 'offers', 'language', 'says', 'photos', 'signup', 'contact', 'host'].filter((k) => card[k] != null).map((k) => [k, card[k]])) : {};
      card = {
        ...kept,
        slug, name: p.name || s.name, website: p.website, readAt: new Date().toISOString(), error: s.error || null,
        description: s.description || null, platform: s.platform || null, themeColor: s.themeColor || null,
        colours: (s.colours || []).slice(0, 6), fonts: (s.fonts || []).slice(0, 4), nav: (s.nav || []).slice(0, 10), ...imgs,
        sources: { colours: 'site CSS', fonts: 'site CSS + Google Fonts', logo: imgs.logo ? 'home page header' : imgs.logoInline ? 'inline SVG in the header (take it from a screenshot)' : 'not found' },
        checked: false,
      };
    }
    writeJson(file, card);
  }
  writeJson(join(dir, 'prospect.json'), card);
  return card;
}

export const cards = (client) => {
  const d = join(brandDir(client), 'prospects');
  return existsSync(d) ? (readJson(join(d, '_index.json'), null) || null) : null;
};

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(async () => {
    const a = args();
    const [client, id] = a._;
    if (!client || !id) throw new Error('Usage: prospect.mjs <client> <emailId> [--force]');
    print(await makeCard(client, id, { force: !!a.force }));
  });
}
