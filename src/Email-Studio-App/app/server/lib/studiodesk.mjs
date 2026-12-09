// The studio's own emails on the Review Desk: one review for every design, whichever way it was made.
// The desk page reads a batch (review-desk/<batch>/data.json); this writes the batch "studio" from the studio's emails
// (brands/<slug>/emails/<id>/), so a studio email gets the same review as a desk design: the design with its pins,
// Your calls, Findings, Copy vs brief, Why it looks like this, Compare, and Send my decisions to Claude.
// What the desk asks for is done by the studio's own jobs: Fix → a new version (remix), Approve → move it to ✅ Approved.
import { existsSync, mkdirSync, openSync, readSync, closeSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BRANDS_DIR } from './paths.mjs';
import { DESK_DIR, deskCollection, deskRequest, deskAfter, deskSave } from './desk.mjs';

export const STUDIO_BATCH = 'studio';
export const studioDeskId = (slug, id) => `${slug}.${id}`;
export const parseStudioDeskId = (x) => { const i = String(x || '').indexOf('.'); return i > 0 ? { slug: x.slice(0, i), id: x.slice(i + 1) } : null; };
const SEV = { HIGH: 'fix', MEDIUM: 'check', LOW: 'soft', INFO: 'fyi' };

// width and height of a render without decoding it (JPEG SOF / PNG IHDR)
function imageSize(file) {
  if (!existsSync(file)) return null;
  const fd = openSync(file, 'r');
  try {
    const b = Buffer.alloc(65536);
    const n = readSync(fd, b, 0, b.length, 0);
    if (b[0] === 0x89 && b[1] === 0x50) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    let i = 2;
    while (i + 9 < n) {
      if (b[i] !== 0xff) { i++; continue; }
      const mk = b[i + 1];
      if (mk >= 0xc0 && mk <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mk)) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
      i += 2 + b.readUInt16BE(i + 2);
    }
  } finally { closeSync(fd); }
  return null;
}
function imageOf(slug, id, v, thumb) {
  const r = imageSize(join(BRANDS_DIR, slug, 'emails', id, 'renders', `v${v}@2x.jpg`));
  if (r) return { width: r.w, size: { w: Math.round(r.w / 2), h: Math.round(r.h / 2) }, url: `/render/${slug}/${id}/v${v}.jpg` };
  const t = thumb && imageSize(join(BRANDS_DIR, slug, 'thumbs', String(thumb).split('/').pop()));
  const w = 600, h = t ? Math.round((t.h / t.w) * 600) : 2400;
  return { width: 1200, size: { w, h }, url: `/render/${slug}/${id}/v${v}.jpg` };
}
const short = (t, brand) => {
  let s = String(t || '').replace(/^\([A-Z0-9]{1,6}\)\s*\d{6}\s*\|\s*/, '');
  if (brand) s = s.replace(new RegExp(`^${brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–·:]\\s*`, 'i'), '');
  return s || t;
};
// the first sentences, up to about two lines: the full text stays in the maker's note (Why it looks like this)
const brief = (t) => {
  // Figma bookkeeping (frame and node ids, Superseded sections) tells the reviewer nothing: keep the sentences about the design
  const all = String(t || '').split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-Z0-9“"«(])/).filter(Boolean);
  const keep = all.filter((x) => !/\b\d+:\d+\b|superseded|box details/i.test(x));
  const x = (keep.length ? keep : all).join(' ').trim(); if (x.length <= 240) return x; const cut = x.slice(0, 240); const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf(': ')); return end > 80 ? cut.slice(0, end + 1) : `${cut.replace(/\s\S*$/, '')}…`; };
// ---------- pointing: a finding that names no spot gets one from the text it talks about ----------
// The copy reader (review/design.json) has every text on the design with its box (x, y, w, h in % of the frame). A finding
// is matched to a text by a quoted phrase first ('PHOTO NEEDED', “Retours prolongés…”), then by its distinctive words
// (product names, not the brand's own name, which is everywhere), then header / footer when it names one. No confident
// match: it stays a whole-email finding, rather than a pin in the wrong place.
export const fold = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const STOP = new Set(fold(`the and for with from that this into than then them they have has was were will your you our not but are its it's
  per row rows email emails brief design photo image tile swap place give keep allow make move needs need still before after
  should would could about only also each every other same copy text link links button title body official file layer layers
  version client designer maker export plugin check rule confirm missing replace placeholder collection collections http https www com
  les des une pour avec dans sur par aux est pas qui que plus nos vos votre notre`).split(' '));
export function readDesign(slug, id, v) {
  try {
    const d = JSON.parse(readFileSync(join(BRANDS_DIR, slug, 'emails', id, 'review', 'design.json'), 'utf8'));
    const fv = /\bv(\d+)\b/.exec(d.frame?.name || '');
    if (fv && Number(fv[1]) !== v) return null; // read from another version: its boxes may be off
    const rows = (d.rows || []).filter((r) => r.h > 0);
    const texts = rows.flatMap((r) => (r.texts || []).filter((t) => t.chars && t.h > 0).map((t) => ({ ...t, row: r, f: ` ${fold(t.chars)} ` })));
    return texts.length ? { rows, texts } : null;
  } catch { return null; }
}
export function locate(f, design, skip) {
  // jobs on the whole email (links, fonts, subject line, export) have no spot: pointing them at a button would mislead
  if (/^(set (the )?links|replace (the )?fonts|give (a |the )?subject|check the html|export)/i.test(String(f.title || '').trim())) return null;
  const raw = `${f.title || ''} ${f.detail || ''}`;
  const quotes = [...raw.matchAll(/['‘’"“”«]([^'‘’"“”«»]{3,80})['‘’"“”»]/g)].map((m) => fold(m[1])).filter((q) => q.length >= 3 && !q.split(' ').every((w) => skip.has(w)));
  const caps = new Set((raw.match(/\b\p{Lu}[\p{L}'’-]{2,}/gu) || []).map(fold));
  const words = [...new Set(fold(raw).split(' '))].filter((w) => w.length >= 4 && !STOP.has(w) && !skip.has(w) && !/^\d+$/.test(w));
  // a word is worth more the fewer texts it appears in: a product name beats "paris" or "code"
  const N = design.texts.length, df = (w) => design.texts.filter((t) => t.f.includes(` ${w} `)).length;
  const weight = new Map(words.map((w) => { const n = df(w); return [w, n ? Math.log(1 + N / n) * (caps.has(w) ? 1.4 : 1) : 0]; }));
  let best = null;
  for (const t of design.texts) {
    let sc = 0, hits = 0;
    for (const q of quotes) if (t.f.includes(` ${q} `) || (q.length > 8 && t.f.includes(q))) sc += 8;
    for (const w of words) if (t.f.includes(` ${w} `)) { sc += weight.get(w); hits++; }
    sc = sc / Math.max(1, Math.sqrt(t.f.length / 60)); // a long paragraph matches many words by chance
    if (sc > (best?.sc || 0)) best = { sc, t };
  }
  if (process.env.DESK_LOCATE_DEBUG) console.log('locate', f.title.slice(0, 50), best && best.sc.toFixed(2), best && best.t.chars.slice(0, 40));
  if (best && best.sc >= 4) {
    const t = best.t;
    return { x: Math.max(3, Math.min(97, t.x)), y: t.y + t.h / 2, box: { x: t.x, y: t.y, w: t.w, h: t.h }, where: `Matched “${String(t.chars).slice(0, 60)}”` };
  }
  const head = fold(f.title).slice(0, 80);
  const rowBox = (r, why) => ({ x: 4, y: r.y + Math.min(r.h, 6) / 2, box: { x: 0, y: r.y, w: 100, h: Math.min(r.h, 6) }, where: why });
  if (/\b(header|wordmark|logo)\b/.test(head) && !(/\bfooter\b/.test(head) && !/\b(header|wordmark)\b/.test(head))) { const t = design.texts.slice().sort((a, b) => a.y - b.y)[0]; if (t) return { x: Math.max(3, t.x), y: t.y + t.h / 2, box: { x: t.x, y: t.y, w: t.w, h: t.h }, where: 'The header' }; }
  if (/\bfooter\b/.test(head) && !/\b(header|wordmark)\b/.test(head)) { const r = design.rows[design.rows.length - 1]; if (r) return { ...rowBox(r, 'The footer'), box: { x: 0, y: r.y, w: 100, h: r.h } }; }
  return null;
}

const STATE_LABEL = { 'in-review': 'Waiting on you', 'with-designer': 'With the designer', approved: 'Approved', delivered: 'Delivered', building: 'Building', queued: 'Queued' };

// one studio email in the desk's shape
function toDesk(b, c, f, rq) {
  const st = f.status || {};
  const v = st.version;
  // this version's dossier (the list comes newest first); an older one would show to-dos the new version already did
  const dz = (f.dossiers || []).find((d) => d.v === v) || (f.dossiers || [])[0] || {};
  const approved = ['approved', 'delivered'].includes(st.state);
  const stale = st.copyVersion && st.copyVersion !== v;
  const findings = [];
  const design = readDesign(b.slug, c.id, v);
  const skip = new Set([b.name, b.slug, st.prospect?.name, b.agency?.name].filter(Boolean).flatMap((x) => fold(x).split(' ')));
  // the same to-do often comes twice (once for the designer, once for you): one finding, both owners
  const key = (t) => fold(t).split(' ').filter((w) => w.length > 2 && !['the', 'and', 'for', 'les'].includes(w)).slice(0, 4).join(' ');
  const add = (x) => {
    if (findings.length >= 30) return;
    const k = key(x.title), twin = k.split(' ').length >= 3 && findings.find((y) => key(y.title) === k);
    if (twin) { if (x.owner && !String(twin.owner).includes(x.owner)) twin.owner = `${twin.owner} + ${x.owner}`; return; }
    if (x.x == null && design) { const at = locate(x, design, skip); if (at) Object.assign(x, at, { located: true }); }
    findings.push({ n: findings.length + 1, ...x });
  };
  if (!approved) {
    for (const x of stale ? [] : (f.review?.findings || [])) {
      const detail = [x.brief != null ? `Brief: “${x.brief}”` : null, x.design != null ? `Design: “${x.design}”` : null, x.suggest ? `Suggested: ${x.suggest}` : null, x.evidence || null].filter(Boolean).join(' · ');
      add({ sev: SEV[x.sev] || 'check', owner: 'Maker', title: x.rowName && !String(x.title).includes(x.rowName) ? `${x.title} (${x.rowName})` : x.title, detail, x: x.x ?? null, y: x.y ?? null });
    }
    for (const t of st.blockers || []) add({ sev: 'decide', owner: 'You', title: t, detail: 'The maker stopped here: it needs your call before this can ship.' });
    for (const a of (f.assets?.assets || []).filter((a) => !a.file)) add({ sev: 'check', owner: 'You', title: `File not downloaded: ${a.name}`, detail: a.error || '' });
    for (const a of (f.assets?.assets || []).filter((a) => a.ai)) add({ sev: 'decide', owner: 'Client', title: `AI-generated file: ${a.name}`, detail: 'Needs the client’s OK before it can be used.' });
    for (const n of dz.next || []) if (n.who && n.who !== 'Maker') add({ sev: n.who === 'Client' ? 'decide' : 'check', owner: n.who, title: n.what, detail: '' }); // the owner says who it's for: no filler line
  }
  const versions = st.versions || [];
  const prev = versions.filter((x) => x.v < v).sort((a, b2) => b2.v - a.v);
  return {
    id: studioDeskId(b.slug, c.id), kind: 'email', studio: { brand: b.slug, id: c.id },
    client: b.agency?.name || b.name, brand: st.prospect?.name || b.name, name: `${short(c.title, b.name)} (v${v})`, version: v,
    task: c.url || f.task?.url || null, figma: st.figmaUrl || null,
    image: imageOf(b.slug, c.id, v, st.thumb),
    copyVerdict: st.copyState === 'checking' || st.copyState === 'queued' ? 'CHECKING' : stale ? 'NOT CHECKED (newer version)' : st.copyVerdict || 'NOT CHECKED',
    designVerdict: approved ? 'APPROVED' : st.verdict || 'READY FOR YOUR REVIEW',
    designer: { name: `Claude (Email Studio ${dz.by ? dz.by.toLowerCase() : 'maker'})`, role: dz.job === 'adopt' ? 'designed in Figma, adopted by the studio' : dz.job || 'build', timeline: `v${v}${dz.at ? ` built ${new Date(dz.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}${c.send ? ` · send ${c.send}` : ''}`, note: st.summary || dz.summary || '' },
    status: { label: STATE_LABEL[st.state] || st.state || 'In review', when: (st.updatedAt || '').slice(0, 10), note: st.copySummary || '' },
    headline: brief(st.summary || dz.summary || ''),
    passed: (f.preflight?.checks || []).filter((x) => x.result === 'PASS').map((x) => x.label).slice(0, 12),
    findings,
    decisions: approved ? [] : [{ key: 'ship', q: `Approve v${v}, or have Claude fix it first?`, options: ['Approve'], rec: 'Approve', why: '' }],
    // the design this version was built from (the person's pick, else the matcher's): the Review Desk's layout swapper shows it
    layout: f.pick?.name || st.match?.chosen?.name || st.precedent || null,
    compare: prev.map((x) => ({ label: `v${x.v}${x.from ? ` (${x.from})` : ''}`, width: 1200, size: imageOf(b.slug, c.id, x.v, x.thumb).size, url: `/render/${b.slug}/${c.id}/v${x.v}.jpg` })),
    // whatChanged is a list of changes, or (newer dossiers) one note: { from, notes }
    // real change lists only: a one-note whatChanged is often the whole fix request pasted in, which helps nobody
    changes: (Array.isArray(dz.whatChanged) ? dz.whatChanged : dz.whatChanged?.notes && dz.whatChanged.notes.length < 140 ? [dz.whatChanged.notes] : []).map((x) => (typeof x === 'string' ? { what: x, before: '', after: '' } : { what: x.what || x.row || '', before: x.before || '', after: x.after || x.now || '' })),
    why: (f.buildRows || dz.rows || []).map((r) => ({ part: r.name, src: /brief/i.test(r.provenance || '') ? 'brief' : /copied|kept/i.test(r.provenance || '') ? 'copied' : 'template', text: [r.provenance, r.from, r.note].filter(Boolean).join(' · ') })),
    dossier: dz.title || dz.verdict ? { title: 'Why this design', verdict: [dz.verdict, dz.summary].filter(Boolean).join(' · '), figma: dz.figmaUrl || null } : null,
    edits: [], copyMarks: [], copyLines: [],
    // what the last fix round worked on, placed on this version's design (its outcome per fix is in the request's report)
    fixed: rq?.status === 'done' && rq.v === v ? (rq.items || []).map((t) => {
      const m = /^(\d+)\.\s*([\s\S]*)$/.exec(String(t)); if (!m) return null;
      const at = design && locate({ title: m[2], detail: '' }, design, skip);
      return { n: +m[1], title: m[2], ...(at || {}) };
    }).filter(Boolean) : [],
  };
}

let lastSig = '';
// writes review-desk/studio/data.json when an email changed; canvas = the Studio board, emailFiles = pipeline's reader
export async function syncStudioDesk(canvas, emailFiles) {
  const list = [];
  let reqs = {};
  try { reqs = Object.fromEntries(deskCollection(STUDIO_BATCH, 'requests').map((x) => [x.id, x.data])); } catch {}
  for (const b of canvas?.brands || []) for (const c of b.cards || []) {
    const e = c.email || {};
    if (!e.version || !['in-review', 'with-designer', 'approved', 'delivered', 'building', 'queued'].includes(e.state)) continue;
    list.push([b, c]);
  }
  const sig = JSON.stringify(list.map(([b, c]) => [b.slug, c.id, c.email.version, c.email.state, c.email.updatedAt, c.email.copyVerdict, c.email.copyState, reqs[studioDeskId(b.slug, c.id)]?.status]));
  const dir = join(DESK_DIR, STUDIO_BATCH);
  if (sig === lastSig && existsSync(join(dir, 'data.json'))) return;
  const emails = [];
  for (const [b, c] of list) {
    try { emails.push(toDesk(b, c, await emailFiles(b.slug, c.id), reqs[studioDeskId(b.slug, c.id)])); } catch (err) { console.error(`review desk: couldn't build ${b.slug}/${c.id}: ${err.message}`); }
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'data.json'), JSON.stringify({ batch: STUDIO_BATCH, title: 'Studio', studio: true, builtAt: new Date().toISOString(), emails, comments: { items: [] } }, null, 1) + '\n');
  lastSig = sig;
}

// the desk shows a fix or an approve run by its record (requests / after); for studio emails those are the studio's own
// jobs, so their record follows the job: queued → running (with what Claude is doing) → done / failed / stopped
export function syncStudioRuns(jobs, current, statusOf) {
  const dir = join(DESK_DIR, STUDIO_BATCH);
  if (!existsSync(dir)) return;
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const follow = (coll, write) => {
    for (const { id, data } of deskCollection(STUDIO_BATCH, coll)) {
      if (!data?.jobId || !['queued', 'running'].includes(data.status)) continue;
      const j = byId.get(data.jobId);
      if (!j) continue;
      const s = parseStudioDeskId(id);
      if (j.status === 'running') {
        const step = current?.id === j.id ? (current.steps || []).slice(-1)[0] : null;
        if (data.status !== 'running' || step) write(id, { status: 'running', stage: 'fixing', startedAt: data.startedAt || j.startedAt || new Date().toISOString(), step: step?.now || step?.label || 'Claude is working on it', ...(coll === 'after' ? { steps: (data.steps || []).map((x) => ({ ...x, status: 'running' })) } : {}) });
      } else if (j.status === 'done') {
        const v = s && statusOf(s.slug, s.id)?.version;
        write(id, { status: 'done', stage: 'done', endedAt: j.endedAt || new Date().toISOString(), v: v || null, step: coll === 'after' ? 'Approved' : `v${v} is on the desk`, summary: (j.result && j.result.summary) || '', ...(coll === 'after' ? { steps: (data.steps || []).map((x) => ({ ...x, status: 'done' })) } : {}) });
      } else if (['failed', 'cancelled', 'stopped'].includes(j.status)) {
        write(id, { status: j.status === 'failed' ? 'failed' : 'stopped', error: j.error || '', endedAt: j.endedAt || new Date().toISOString() });
      }
    }
  };
  follow('requests', (id, p) => deskRequest(STUDIO_BATCH, id, p));
  follow('after', (id, p) => deskAfter(STUDIO_BATCH, id, p));
  // a fix landed as a new version: its findings are new (and renumbered), so the calls made on the old one start over.
  // They are kept in history, the way the desk's own fix loop keeps them.
  const reqs = new Map(deskCollection(STUDIO_BATCH, 'requests').map((x) => [x.id, x.data]));
  for (const { id, data: d } of deskCollection(STUDIO_BATCH, 'decisions')) {
    const rq = reqs.get(id);
    if (!rq || rq.status !== 'done' || !rq.v || (d.round || 0) >= rq.v) continue;
    if (String(d.updatedAt || d.savedAt || '') > String(rq.endedAt || '')) continue; // calls made on the new version already
    const { history = [], savedAt, ...was } = d;
    deskSave(STUDIO_BATCH, 'decisions', id, { choices: {}, findings: {}, note: '', marks: [], batch: STUDIO_BATCH, round: rq.v, updatedAt: new Date().toISOString(),
      history: [...history, { v: rq.v - 1, findings: was.findings || {}, choices: was.choices || {}, marks: was.marks || [], note: was.note || '', at: rq.endedAt }] });
  }
}
