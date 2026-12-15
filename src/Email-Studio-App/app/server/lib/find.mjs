// Find references: one search box over every place the studio can look, answered as pictures.
//
//   studio      your own references (brand libraries, Figma files, Klaviyo, saved pictures): instant, nothing leaves
//   pinterest   Pinterest's public search, live, no account: emails, static ads, social posts and product shots
//               that people pinned, each with the page it came from
//   instagram   public Instagram posts for the words, through your Apify account (needs an Apify token)
//   metaads     Meta's Ad Library (the ads running now on Facebook and Instagram), through your Apify account
//
// A lens says what you are looking for and shapes the question each source gets ("skincare" + Emails becomes
// "skincare email design" on Pinterest, and tall pictures come first). Each source answers on its own, so the page
// shows the quick ones at once. Answers are kept for an hour. Plain code, no AI.
//
// What you find is inspiration: saved to References (or a lead's board) as a picture with its page, read for its
// pattern, never copied.
import { tokenOf } from './store.mjs';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const EMAIL_WORDS = /\be-?mails?\b|newsletter|klaviyo|mailchimp|\bedm\b|email ?design|welcome (series|flow)|abandon(ed)? cart/i;
const PIN_API = () => process.env.EMAIL_STUDIO_PINTEREST_API || 'https://www.pinterest.com';
const APIFY_API = () => process.env.EMAIL_STUDIO_APIFY_API || 'https://api.apify.com/v2';

export const LENSES = {
  email: { name: 'Emails', add: 'email newsletter design', tall: true, line: 'Email designs: newsletters, flows, campaigns' },
  ad: { name: 'Static ads', add: 'static ad creative', line: 'Still image ads for Meta and Instagram' },
  social: { name: 'Instagram posts', add: 'instagram post design', line: 'Feed posts and carousels' },
  shot: { name: 'Product shots', add: 'product photography', line: 'How products like this are photographed' },
  any: { name: 'Anything', add: '', line: 'Your words as they are' },
};
export const SOURCES = {
  studio: { name: 'Your studio', line: 'Your own references. Instant.', live: false },
  pinterest: { name: 'Pinterest', line: 'Public pins, live. No account needed.', live: true },
  instagram: { name: 'Instagram', line: 'Public posts, through your Apify account.', live: true, apify: 'apify~instagram-hashtag-scraper' },
  metaads: { name: 'Meta Ad Library', line: 'Ads running now, through your Apify account.', live: true, apify: 'apify~facebook-ads-scraper' },
};
// pictures the page may show through the app (some hosts refuse a browser that comes from another site)
const IMG_HOSTS = /(^|\.)(pinimg\.com|cdninstagram\.com|fbcdn\.net|apifyusercontent\.com)$/i;
// (a stand-in for Pinterest or Apify, set by the self-test, serves its own pictures)
const standIns = () => [process.env.EMAIL_STUDIO_PINTEREST_API, process.env.EMAIL_STUDIO_APIFY_API].filter(Boolean).map((u) => { try { return new URL(u).origin; } catch { return null; } });
export const imgAllowed = (u) => { try { const x = new URL(u); return (x.protocol === 'https:' && IMG_HOSTS.test(x.hostname)) || standIns().includes(x.origin); } catch { return false; } };
const viaApp = (u) => (u && /cdninstagram\.com|fbcdn\.net/i.test(u) ? `/find/img?u=${encodeURIComponent(u)}` : u);

const cache = new Map(); // key -> { at, data }
const KEEP = 60 * 60000;
const clean = (s, n = 140) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

export function findSetup() {
  const apify = !!tokenOf('apify');
  return {
    lenses: Object.entries(LENSES).map(([id, l]) => ({ id, name: l.name, line: l.line })),
    sources: Object.entries(SOURCES).map(([id, s]) => ({ id, name: s.name, line: s.line, live: s.live, on: !s.apify || apify, needs: s.apify && !apify ? 'An Apify token: Settings → Connections → Apify.' : null })),
  };
}

// one source, one question: { source, q, lens, results: [...], next, ms, cached } or { error }
export async function findRefs({ q = '', lens = 'email', source = 'pinterest', more = null, limit = 30, studio = null } = {}) {
  const words = clean(q, 120);
  if (words.length < 2) throw new Error('Type what you are looking for.');
  if (!LENSES[lens]) lens = 'any';
  if (!SOURCES[source]) throw new Error('That source is not one the studio knows.');
  const key = [source, lens, words.toLowerCase(), more || ''].join('|');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < KEEP && source !== 'studio') return { ...hit.data, cached: true };
  const t0 = Date.now();
  let out;
  if (source === 'studio') out = fromStudio(words, lens, studio);
  else if (source === 'pinterest') out = await fromPinterest(words, lens, more, limit);
  else out = await fromApify(source, words, lens, limit);
  const data = { source, q: words, lens, results: out.results, emails: out.emails ?? null, next: out.next || null, ms: Date.now() - t0 };
  if (source !== 'studio') { cache.set(key, { at: Date.now(), data }); if (cache.size > 200) cache.delete(cache.keys().next().value); }
  return data;
}

// ---- your own references ------------------------------------------------------------------------------------------------
function fromStudio(words, lens, data) {
  const terms = words.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  const score = (i) => {
    const hay = `${i.title} ${i.name || ''} ${i.kind} ${(i.patterns || []).join(' ')} ${i.sourceName || ''} ${i.brandName || ''} ${i.note || ''}`.toLowerCase();
    return terms.reduce((n, t) => n + (hay.includes(t) ? 1 : 0), 0);
  };
  const results = (data?.items || []).filter((i) => i.use !== 'pending' && (i.thumb || i.html)).map((i) => ({ i, s: score(i) })).filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s).slice(0, 40)
    .map(({ i }) => ({ id: `studio:${i.id}`, source: 'studio', ref: i.id, title: i.title, img: i.thumb, thumb: i.thumb, html: i.html || null, w: 600, h: i.height || 1400, page: i.link || null, by: i.sourceName, note: [i.kind, ...(i.patterns || []).slice(0, 2)].join(' · '), saved: true }));
  return { results };
}

// ---- Pinterest: the public search the site itself calls ----------------------------------------------------------------------
async function fromPinterest(words, lens, more, limit) {
  const query = [words, LENSES[lens].add].filter(Boolean).join(' ');
  const options = { query, scope: 'pins', page_size: Math.min(50, limit), ...(more ? { bookmarks: [more] } : {}) };
  const u = `${PIN_API()}/resource/BaseSearchResource/get/?source_url=${encodeURIComponent(`/search/pins/?q=${query}`)}&data=${encodeURIComponent(JSON.stringify({ options, context: {} }))}`;
  const r = await fetch(u, { headers: { 'user-agent': UA, accept: 'application/json', 'x-pinterest-pws-handler': 'www/search/[scope].js' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`Pinterest answered ${r.status}. Try again in a minute.`);
  const d = await r.json().catch(() => null);
  const list = d?.resource_response?.data?.results;
  if (!Array.isArray(list)) throw new Error('Pinterest answered in a shape the studio doesn’t know. Its search may have changed.');
  let results = list.filter((x) => x?.images && !x.is_promoted && x.type !== 'story').map((x) => {
    const big = x.images['736x'] || x.images['474x'] || x.images.orig, small = x.images['474x'] || x.images['236x'] || big;
    if (!big?.url) return null;
    const pin = /^[\w-]{6,90}$/.test(String(x.id)) ? `https://www.pinterest.com/pin/${x.id}/` : null;
    return { id: `pinterest:${x.id}`, source: 'pinterest', title: clean(x.grid_title || x.title || x.description, 120) || 'Pin', img: big.url, thumb: small.url, w: small.width || big.width || 474, h: small.height || big.height || 700,
      page: pin || x.link || null, from: x.link && pin ? x.link : null, by: clean(x.domain && x.domain !== 'Uploaded by user' ? x.domain : x.pinner?.full_name || x.pinner?.username, 60) || 'Pinterest', colour: x.dominant_color || null };
  }).filter(Boolean);
  // the Emails lens wants email designs. Pinterest drops the word "email" when the other words are specific (a product
  // name brings back its ads), so each pin is checked: its own words say email, or it is as tall as an email. Those
  // come first and carry a mark; the count tells the wall when to suggest broader words.
  let emails = null;
  if (LENSES[lens].tall) {
    const isEmail = (x, raw) => EMAIL_WORDS.test(`${raw.grid_title || ''} ${raw.title || ''} ${raw.description || ''} ${raw.board?.name || ''}`) || x.h / x.w >= 2.2;
    const byId = new Map(list.map((raw) => [`pinterest:${raw.id}`, raw]));
    results.forEach((x) => { x.email = isEmail(x, byId.get(x.id) || {}); });
    results = [...results.filter((x) => x.email), ...results.filter((x) => !x.email && x.h / x.w >= 1.5), ...results.filter((x) => !x.email && x.h / x.w < 1.5)];
    emails = results.filter((x) => x.email).length;
  }
  return { results, emails, next: d.resource_response.bookmark && !/^-end-/.test(d.resource_response.bookmark) ? d.resource_response.bookmark : null };
}

// ---- Apify: Instagram posts and Meta's Ad Library, with the person's own token ------------------------------------------------
// every picture link inside an answer, whatever shape the actor gives it
function pictures(o, out = [], depth = 0) {
  if (!o || depth > 5) return out;
  if (typeof o === 'string') { if (/^https:\/\/[^ ]+/.test(o) && /\.(jpe?g|png|webp)(\?|$)|cdninstagram|fbcdn|scontent/i.test(o) && !/\.mp4/i.test(o)) out.push(o); return out; }
  if (Array.isArray(o)) { for (const x of o.slice(0, 12)) pictures(x, out, depth + 1); return out; }
  if (typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (/video|profile_?pic|avatar|page_profile/i.test(k)) continue; pictures(v, out, depth + 1); }
  return out;
}
async function fromApify(source, words, lens, limit) {
  const tok = tokenOf('apify');
  if (!tok) throw new Error('Needs an Apify token: Settings → Connections → Apify.');
  const n = Math.max(5, Math.min(30, limit));
  const input = source === 'instagram'
    ? { hashtags: [words.replace(/[^\p{L}\p{N}]+/gu, '')], resultsType: 'posts', resultsLimit: n }
    : { startUrls: [{ url: `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&q=${encodeURIComponent(words)}&search_type=keyword_unordered&media_type=image` }], resultsLimit: n };
  const r = await fetch(`${APIFY_API()}/acts/${SOURCES[source].apify}/run-sync-get-dataset-items?timeout=90&clean=true&limit=${n}`, { method: 'POST', headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: JSON.stringify(input), signal: AbortSignal.timeout(100000) });
  const body = await r.json().catch(() => null);
  if (!r.ok) {
    const why = body?.error?.message || `Apify answered ${r.status}`;
    throw new Error(/usage hard limit|limit exceeded/i.test(why) ? 'Your Apify account is over its monthly limit. Raise it in Apify (Billing → Limits) and search again.' : /token|auth/i.test(why) || r.status === 401 ? 'Apify refused the token. Paste a new one in Settings → Connections.' : why);
  }
  const results = (Array.isArray(body) ? body : []).map((x, i) => {
    const pic = source === 'instagram' ? x.displayUrl || pictures(x.images)[0] || pictures(x)[0] : pictures(x.snapshot?.images)[0] || pictures(x.snapshot?.cards)[0] || pictures(x.snapshot || x)[0];
    if (!pic) return null;
    const ad = x.adArchiveID || x.adArchiveId || x.ad_archive_id;
    return source === 'instagram'
      ? { id: `instagram:${x.id || x.shortCode || i}`, source, title: clean(x.caption, 120) || 'Instagram post', img: viaApp(pic), thumb: viaApp(pic), raw: pic, w: x.dimensionsWidth || 1080, h: x.dimensionsHeight || 1350, page: x.url || (x.shortCode ? `https://www.instagram.com/p/${x.shortCode}/` : null), by: x.ownerUsername ? `@${x.ownerUsername}` : 'Instagram' }
      : { id: `metaads:${ad || i}`, source, title: clean(x.snapshot?.body?.text || x.snapshot?.title || x.snapshot?.caption, 120) || 'Ad', img: viaApp(pic), thumb: viaApp(pic), raw: pic, w: 1080, h: 1080, page: ad ? `https://www.facebook.com/ads/library/?id=${ad}` : null, by: clean(x.pageName || x.snapshot?.pageName || x.snapshot?.page_name, 60) || 'Meta Ad Library', note: x.startDateFormatted ? `Running since ${String(x.startDateFormatted).slice(0, 10)}` : null };
  }).filter(Boolean);
  return { results };
}

// a picture from one of the known picture hosts, for the page to show or the studio to keep
export async function fetchPicture(u) {
  if (!imgAllowed(u)) throw new Error('Not a picture the finder showed.');
  const r = await fetch(u, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) });
  const type = r.headers.get('content-type') || '';
  if (!r.ok || !/^image\/(jpeg|png|webp|gif)/.test(type)) throw new Error(`The picture is gone (${r.status}).`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length < 1500 || buf.length > 15e6) throw new Error('The picture is too small or too big.');
  return { buf, type, ext: /png/.test(type) ? 'png' : /webp/.test(type) ? 'webp' : /gif/.test(type) ? 'gif' : 'jpg' };
}

// what a found picture is called once it is kept, and where it came from
export function keepable(x = {}) {
  const img = x.raw || x.img;
  if (!imgAllowed(img)) return null;
  const from = host(x.from || x.page) || SOURCES[x.source]?.name || 'online';
  return { fid: clean(x.id, 200), img, title: clean(x.title, 120) || `Found on ${from}`, page: /^https?:\/\//i.test(x.page || '') ? x.page : null, source: SOURCES[x.source] ? x.source : 'pinterest', by: clean(x.by, 60) || from, lens: LENSES[x.lens] ? x.lens : 'any', q: clean(x.q, 80) };
}
