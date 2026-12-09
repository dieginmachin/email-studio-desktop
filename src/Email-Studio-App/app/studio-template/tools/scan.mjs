#!/usr/bin/env node
// Find a brand's approved emails in the Figma files it was given (Figma token, no AI): every page, every frame that
// looks like an email (about 600 wide, taller than wide), the brand code in the frame names ("YYMMDD (CODE) Title"),
// the dates they cover, and the fonts a few recent emails use. The brand extractor starts from this.
//
//   node tools/scan.mjs <figma link> [<figma link> …]
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { main, print } from './lib.mjs';
import { dump, frames, nodeInfo, pages, parseFigmaUrl } from './figma.mjs';

export const ymd = (name) => {
  const m = String(name).match(/(?:^|\D)(\d{2})(\d{2})(\d{2})(?:\D|$)/);
  if (!m) return null;
  const [y, mo, d] = [2000 + Number(m[1]), Number(m[2]), Number(m[3])];
  return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
};
export const isEmailFrame = (f) => f.width >= 480 && f.width <= 720 && f.height >= f.width * 1.2;

// the most common "(XX)" in email names is the brand's code
export function codeOf(names) {
  const c = {};
  for (const n of names) for (const m of String(n).matchAll(/\(([A-Z0-9]{1,6})\)/g)) c[m[1]] = (c[m[1]] || 0) + 1;
  const best = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
  return best ? `(${best[0]})` : '';
}

// the emails at one place in Figma, no AI: a whole file (every page that isn't a work page), one page, one section,
// or one email frame. Used to index a brand's designs and when someone pastes a link "where the designs are".
export async function emailsAt(fileKey, nodeId, { tok } = {}) {
  const WORK = /^(?:🤖|🗄|📘|📋|🧪)|\b(?:studio|revisions?|plan|variations?|tests?|archive|read ?me|drafts?|wip|scratch)\b/i;
  const f = await pages(fileKey, tok);
  // a page of emails also holds loose rows, GIFs and wrappers of the right width: when most frames carry a date
  // ("261117 (MM) …"), only the dated ones are emails
  const named = (list) => { const d = list.filter((e) => e.date); return d.length >= list.length * 0.5 ? d : list; };
  const mk = (x, pg) => ({ id: x.id, name: x.name, date: ymd(x.name), height: x.height, width: x.width, rowCount: x.rows, section: x.section || null, fileKey, fileName: f.name, pageId: pg?.id || null, pageName: pg?.name || null });
  if (nodeId) {
    const pg = f.pages.find((p) => p.id === nodeId);
    if (pg) return { file: f.name, kind: 'page', place: pg.name, emails: named((await frames(fileKey, pg.id, tok)).filter(isEmailFrame).map((x) => mk(x, pg))) };
    const n = await nodeInfo(fileKey, nodeId, tok);
    if (n.type === 'SECTION') {
      const pg2 = { id: n.pageId, name: n.pageName };
      return { file: f.name, kind: 'section', place: n.name, emails: named((await frames(fileKey, n.pageId, tok)).filter(isEmailFrame).filter((x) => x.section && x.section.split(' / ').includes(n.name)).map((x) => mk(x, pg2))) };
    }
    if (isEmailFrame(n)) return { file: f.name, kind: 'email', place: n.name, emails: [mk({ ...n, rows: n.rows }, { id: n.pageId, name: n.pageName })] };
    return { file: f.name, kind: 'other', place: n.name, emails: [], note: `“${n.name}” isn’t an email frame (about 600 wide). Paste the link of the email, its page, or the file.` };
  }
  const emails = [];
  const failed = [];
  for (const pg of f.pages.filter((p) => !WORK.test(p.name))) {
    try { emails.push(...named((await frames(fileKey, pg.id, tok)).filter(isEmailFrame).map((x) => mk(x, pg)))); } catch (e) { failed.push(`${pg.name}: ${e.message}`); }
  }
  // a page that couldn't be read is said, never shown as "0 emails"
  if (failed.length && !emails.length) throw new Error(failed[0].replace(/^[^:]+:\s*/, ''));
  return { file: f.name, kind: 'file', place: f.name, emails, note: failed.length ? `Not read: ${failed.join(' · ')}` : null };
}

export async function scan(links, { tok } = {}) {
  const files = [];
  for (const link of links) {
    const p = parseFigmaUrl(link);
    if (!p) { files.push({ link, error: 'not a Figma file link' }); continue; }
    try {
      const f = await pages(p.fileKey, tok);
      const out = { link, fileKey: p.fileKey, name: f.name, pages: [] };
      for (const pg of f.pages) {
        let fr = [];
        try { fr = await frames(p.fileKey, pg.id, tok); } catch {}
        const emails = fr.filter(isEmailFrame).map((x) => ({ ...x, date: ymd(x.name) }));
        out.pages.push({ id: pg.id, name: pg.name, emails: emails.length, code: codeOf(emails.map((x) => x.name)), linked: pg.id === p.nodeId, sample: emails.slice(0, 3).map((x) => x.name), dates: emails.map((x) => x.date).filter(Boolean).sort(), _emails: emails });
      }
      files.push(out);
    } catch (e) {
      files.push({ link, fileKey: p.fileKey, error: e.message });
    }
  }
  // work pages (the studio's own pages, archives, tests, variations) hold emails the studio or a designer made, not emails
  // the brand approved: never the main page, never a source, even when the link points at one
  const WORK = /^(?:🤖|🗄|📘|📋|🧪)|\b(?:studio|revisions?|library|plan|variations?|tests?|archive|read ?me|drafts?|wip|scratch)\b/i;
  // the main page: the one the first link points at if it has emails, else the page with the most emails
  const all = files.flatMap((f) => (f.pages || []).map((pg) => ({ f, pg })));
  const cand = all.filter((x) => x.pg.emails && !WORK.test(x.pg.name));
  const most = (list) => [...list].sort((a, b) => b.pg.emails - a.pg.emails)[0];
  const main = cand.find((x) => x.pg.linked) || most(cand.filter((x) => x.f === files[0])) || most(cand);
  // a file shared by several clients: keep the pages whose emails carry this brand's code. A code counts only when it
  // names a good share of the emails ("261118 (NW) …" on most frames): a stray "(DE)" or "(NL)" on a few frames is a
  // language or market tag, and a file without codes is one brand's file
  const dominant = (names) => { const c = codeOf(names); return c && names.filter((n) => String(n).includes(c)).length >= Math.max(3, names.length * 0.3) ? c : ''; };
  const code = main ? dominant(main.pg._emails.map((e) => e.name)) || (main.pg.code ? '' : dominant(cand.flatMap((x) => x.pg._emails.map((e) => e.name)))) : '';
  const mine = (x) => !!main && (x === main || (x.pg.emails && !WORK.test(x.pg.name) && (!code || x.pg.code === code)));
  for (const x of all) x.pg.used = mine(x) ? (x === main ? 'main' : 'more') : x.pg.emails ? (WORK.test(x.pg.name) ? 'skipped: work page' : `skipped: another brand ${x.pg.code || ''}`.trim()) : null;
  const emails = all.filter(mine).flatMap((x) => x.pg._emails.filter((e) => !code || x === main || String(e.name).includes(code)).map((e) => ({ ...e, fileKey: x.f.fileKey, pageId: x.pg.id })));
  // fonts of the five most recent emails, from their text layers
  const recent = emails.filter((e) => e.date).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const fonts = {};
  for (const e of recent) {
    try {
      const d = await dump(e.fileKey, e.id, tok);
      for (const l of d.layers) for (const f of l.fontsUsed || []) fonts[f] = (fonts[f] || 0) + 1;
    } catch {}
  }
  for (const f of files) for (const pg of f.pages || []) delete pg._emails;
  const widths = emails.map((e) => e.width).sort((a, b) => a - b);
  return {
    files,
    note: main ? null : 'No approved emails found outside the studio’s own pages (🤖, archive, tests). Link the page or file that holds the brand’s approved emails.',
    main: main?.pg.emails ? { fileKey: main.f.fileKey, fileName: main.f.name, pageId: main.pg.id, pageName: main.pg.name } : null,
    sources: all.filter((x) => x !== main && mine(x)).map((x) => ({ fileKey: x.f.fileKey, fileName: x.f.name, pageId: x.pg.id, pageName: x.pg.name, emails: x.pg.emails })),
    emails: emails.length,
    code,
    width: widths.length ? widths[Math.floor(widths.length / 2)] : 600,
    dates: emails.map((e) => e.date).filter(Boolean).sort().filter((_, i, a) => i === 0 || i === a.length - 1),
    fonts: Object.entries(fonts).sort((a, b) => b[1] - a[1]).map(([value, count]) => ({ value, count })),
    recent: recent.map((e) => ({ id: e.id, name: e.name, fileKey: e.fileKey })),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(async () => print(await scan(process.argv.slice(2))));
}
