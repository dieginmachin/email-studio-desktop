#!/usr/bin/env node
// The gate: hard checks on a built email, measured on the real Figma frame (no AI).
//   node tools/preflight.mjs <brand> <emailId>
// Reads brands/<brand>/emails/<emailId>/build.json (written by the builder), reads the frame through the Figma REST API,
// writes preflight.json next to it and prints PASS/FAIL lines. Exit code: 0 checked, 2 skipped (no Figma token), 1 error.
//
// Hard (any FAIL → NOT READY): fonts, foreign images, copy not in the brief, product names, prices, footer, row labels.
// Evidence (missing → UNVERIFIED): links set in the ESP plugin, HTML export compared (ticked by a person in the app).
import { realpathSync } from 'node:fs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { args, brand, brandDir, main, print, readJson, token, writeJson } from './lib.mjs';
import { dump, nodeInfo } from './figma.mjs';

const EXEMPT = /footer|header|logo|social|icon|legal|unsubscribe|nav\b|navigation|spacer|divider/i;
const norm = (s) => String(s || '').toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
const PRICE = /(?:[$€£]\s?\d[\d.,]*|\d[\d.,]*\s?(?:usd|eur|mxn|gbp))/gi;
const money = (s) => Number(String(s).replace(/[^\d.,]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.'));

export async function preflight(slug, emailId, { tok } = {}) {
  const b = brand(slug);
  const dir = join(brandDir(slug), 'emails', emailId);
  const build = readJson(join(dir, 'build.json'));
  if (!build) throw new Error(`No build.json in brands/${slug}/emails/${emailId}/ (the builder writes it).`);
  const evidence = readJson(join(dir, 'evidence.json'), {});
  const fileKey = build.fileKey || b.figma?.fileKey;
  const t = tok ?? token('figma');
  if (!t) return { skipped: true, reason: 'No Figma token: the builder ran the checks itself with the Figma MCP (see DECISION.md).' };

  const email = await dump(fileKey, build.nodeId, t);
  const vis = email.layers.filter((l) => !l.hidden);
  const exempt = (l) => EXEMPT.test(l.path);
  const checks = [];
  const add = (id, label, ok, detail = '', hard = true) => checks.push({ id, label, result: ok ? 'PASS' : hard ? 'FAIL' : 'WARN', detail });

  // where it was built: never in a client file (one the client edits or sees). An entry is a file key (the whole file
  // is the client's) or {fileKey, internalPages: [pageId]} (a shared file: those pages are the studio's, the rest the client's)
  const client = (b.figma?.clientFiles || []).map((f) => (typeof f === 'string' ? { fileKey: f } : f || {})).find((f) => String(f.fileKey || '').trim() === fileKey);
  if (client) {
    const internal = (client.internalPages || []).map(String);
    let pageId = build.pageId || null;
    if (!pageId && internal.length) pageId = (await nodeInfo(fileKey, build.nodeId, t).catch(() => ({}))).pageId || null;
    const ok = internal.length > 0 && !!pageId && internal.includes(String(pageId));
    const where = internal.length ? (pageId ? `page ${pageId}, not a studio page (${internal.join(', ')})` : `its page couldn't be read; studio pages: ${internal.join(', ')}`) : 'a client file';
    add('file', 'Built on a studio page, not in a client file or on a client page', ok, ok ? '' : `frame is in ${fileKey}, ${where}: move it to the build file or page`);
  }

  // fallback fonts: every layer set in a brand's fallback is tagged, so Replace fonts finds it before export
  const fallbacks = Object.values(b.fonts?.fallbacks || {}).map(norm).filter(Boolean);
  if (fallbacks.length) {
    const untagged = vis.filter((l) => l.type === 'TEXT' && (l.fontsUsed || []).some((f) => fallbacks.includes(norm(f))) && !/font:.*\(fallback /i.test(l.name || ''));
    add('fallback-tags', 'Fallback-font layers tagged "font: <brand font> (fallback <x>)"', !untagged.length, untagged.slice(0, 6).map((l) => l.name).join('; '));
  }

  // fonts
  // a named fallback counts as allowed (the tag check above makes sure it's marked for Replace fonts)
  const allowed = [...(b.fonts?.allowed || []), ...Object.values(b.fonts?.fallbacks || {})].map(norm);
  if (allowed.length) {
    const bad = vis.filter((l) => l.type === 'TEXT' && !exempt(l) && (l.fontsUsed || []).some((f) => !allowed.includes(norm(f))));
    add('fonts', `Fonts: only ${b.fonts.allowed.join(', ')}`, !bad.length, bad.slice(0, 6).map((l) => `${l.name}: ${l.fontsUsed.join('/')}`).join('; '));
  } else add('fonts', 'Fonts: no font rule in brand.json', true, 'add fonts.allowed to enforce', false);

  // images: everything visible outside header/footer/logo must be an image the builder uploaded
  const uploaded = new Set(build.uploadedImages || []);
  const foreign = vis.filter((l) => l.images && !exempt(l)).flatMap((l) => l.images.filter((h) => !uploaded.has(h)).map((h) => `${l.name} (${h.slice(0, 8)})`));
  if (uploaded.size) add('images', 'Images: only photos uploaded for this brief', !foreign.length, foreign.slice(0, 6).join('; '));
  else add('images', 'Images: build.json lists no uploaded images', false, 'the builder must record uploadedImages', false);
  // AI images (build skill 3b): each one tagged on its layer and held for the client's OK
  const ai = build.aiImages || [];
  if (ai.length) {
    const untagged = ai.filter((x) => !vis.some((l) => /AI image/i.test(l.name) && (!x.hash || (l.images || []).includes(x.hash))));
    const held = ai.every((x) => x.clientOk) || (build.blockers || []).some((b) => /AI image/i.test(b));
    add('ai-images', 'AI images: tagged and held for the client’s OK', !untagged.length && held, [untagged.length ? `untagged: ${untagged.map((x) => x.nodeId).join(', ')}` : '', held ? '' : 'no "AI image waiting for client OK" blocker'].filter(Boolean).join('; '));
  }

  // copy: every visible text outside header/footer comes from the brief, a product name/price, or an allowed label
  const products = build.products || [];
  const sources = [...(build.briefCopy || []), ...products.map((p) => p.title), ...(b.copy?.allowedLabels || [])].map(norm).filter(Boolean);
  const inBrief = (s) => {
    const n = norm(s);
    if (!n) return true;
    // a text that is only a price (and maybe a compare-at price) is checked by the price check instead
    if (!n.replace(new RegExp(PRICE.source, 'gi'), '').replace(/[\s·|/–-]+/g, '')) return true;
    return sources.some((src) => src.includes(n) || n.includes(src));
  };
  const texts = vis.filter((l) => l.type === 'TEXT' && !exempt(l));
  const offBrief = texts.filter((l) => !inBrief(l.text));
  add('copy', 'Copy: brief only (plus product names and approved labels)', !offBrief.length, offBrief.slice(0, 6).map((l) => `"${String(l.text).slice(0, 50)}"`).join('; '));

  // product names from the website
  const allText = norm(texts.map((l) => l.text).join(' | '));
  const missing = products.filter((p) => p.title && !allText.includes(norm(p.title)));
  if (products.length) add('names', 'Product names match the website', !missing.length, missing.map((p) => p.title).join('; '));

  // prices on the email must be a price on the site
  const prices = [...allText.matchAll(PRICE)].map((m) => money(m[0]));
  const known = products.flatMap((p) => [money(p.price), money(p.compareAt)]).filter((x) => x > 0);
  const wrong = prices.filter((x) => known.length && !known.some((k) => Math.abs(k - x) < 0.01));
  if (prices.length) add('prices', 'Prices match the website', !wrong.length, wrong.join(', '));

  // footer: same text and images as the precedent's footer
  if (build.precedent?.nodeId) {
    try {
      const pre = await dump(build.precedent.fileKey || fileKey, build.precedent.nodeId, t);
      const sig = (layers) => layers.filter((l) => !l.hidden && /footer/i.test(l.path)).map((l) => `${l.type}:${norm(l.text)}:${(l.images || []).join(',')}`).join('|');
      // the precedent belongs to another brand (a client's prospect, or a layout borrowed from another brand): the footer
      // keeps the precedent's structure but carries THIS email's brand. Its name must never be left in the footer.
      const m = readJson(join(dir, 'match.json'), null);
      const card = readJson(join(dir, 'prospect.json'), null);
      const foreign = !!(b.prospects || card?.name || (m?.chosen?.brand && m.chosen.brand !== slug));
      if (foreign) {
        const shape = (layers) => layers.filter((l) => !l.hidden && /footer/i.test(l.path)).map((l) => l.type).join('|');
        const theirs = String(build.precedent.name || m?.chosen?.name || '').split(/\s+(?:welcome|bienvenue|·|-|—)\s*/i)[0].trim();
        const footText = email.layers.filter((l) => !l.hidden && /footer/i.test(l.path)).map((l) => norm(l.text)).join(' ');
        const leak = theirs && card?.name && norm(theirs) !== norm(card.name) && footText.includes(norm(theirs));
        add('footer', 'Footer carries this brand, not the precedent’s', !leak, leak ? `the footer still says “${theirs}”` : '');
        add('footer', 'Footer keeps the precedent’s structure', shape(pre.layers) === shape(email.layers), 'rows or layers differ from the precedent’s footer', false);
      } else {
        const a = sig(pre.layers), c = sig(email.layers);
        add('footer', 'Footer untouched (same as the precedent)', !a || a === c, a && a !== c ? 'footer text or images differ from the precedent' : '');
      }
    } catch (e) {
      add('footer', 'Footer untouched', false, `could not read the precedent: ${e.message}`, false);
    }
  }

  // every row has a provenance label (Observed / Inferred / Substituted); unlabeled = a new element
  const rows = build.rows || [];
  const unlabeled = rows.filter((r) => !['observed', 'inferred', 'substituted'].includes(norm(r.provenance)));
  add('rows', 'Reshuffle only: every row is labeled Observed, Inferred or Substituted', rows.length > 0 && !unlabeled.length, rows.length ? unlabeled.map((r) => r.name).join('; ') : 'build.json lists no rows');

  const hardFail = checks.some((c) => c.result === 'FAIL');
  const blockers = build.blockers || [];
  const subs = rows.filter((r) => norm(r.provenance) === 'substituted');
  const verified = !!(evidence.links && evidence.html);
  const verdict = hardFail || blockers.length ? 'NOT READY' : !verified ? 'UNVERIFIED' : subs.length ? 'READY WITH SUBSTITUTIONS' : 'READY';
  const out = { at: new Date().toISOString(), emailId, nodeId: build.nodeId, verdict, checks, blockers, evidence: { links: !!evidence.links, html: !!evidence.html }, substitutions: subs.map((r) => r.name) };
  writeJson(join(dir, 'preflight.json'), out);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(async () => {
    const a = args();
    const [slug, id] = a._;
    if (!slug || !id) throw new Error('Usage: node tools/preflight.mjs <brand> <emailId>');
    if (!existsSync(join(brandDir(slug), 'emails', id))) throw new Error(`No email folder brands/${slug}/emails/${id}/`);
    const r = await preflight(slug, id);
    if (r.skipped) {
      print(`SKIPPED: ${r.reason}`);
      process.exit(2);
    }
    print(a.json ? r : [`Verdict: ${r.verdict}`, ...r.checks.map((c) => `${c.result.padEnd(4)} ${c.label}${c.detail ? ` — ${c.detail}` : ''}`), ...r.blockers.map((x) => `BLOCK ${x}`), `EVIDENCE links set: ${r.evidence.links ? 'yes' : 'no'} · HTML export compared: ${r.evidence.html ? 'yes' : 'no'}`].join('\n'));
  });
}
