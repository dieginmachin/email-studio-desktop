// Organize the studio the way the owner wants it: move emails (and their prospects) between brands / client workspaces.
// Reached from the chat (studio_organize, /organize) and from POST /api/organize. No AI, no board writes: it only moves
// folders and records inside studio/brands/ and keeps the job history pointing at the new place.
import { existsSync, mkdirSync, readdirSync, renameSync, cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { BRANDS_DIR, brandSlugs } from './paths.mjs';
import { loadJobs, readJson, saveJobs, writeJson } from './store.mjs';

const fold = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
const dirOf = (slug) => join(BRANDS_DIR, slug);
const mustBrand = (slug) => {
  if (!slug || !brandSlugs().includes(slug)) throw new Error(`No brand "${slug}". Brands: ${brandSlugs().join(', ')}`);
  return slug;
};
const emailIds = (slug) => {
  const d = join(dirOf(slug), 'emails');
  return existsSync(d) ? readdirSync(d, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name) : [];
};
// briefs added by hand that have no email folder yet (not built): they belong to the brand too
const handOnly = (slug) => {
  const all = readJson(join(dirOf(slug), 'briefs-by-hand.json'), []) || [];
  const have = new Set(emailIds(slug));
  return (Array.isArray(all) ? all : []).filter((x) => x?.id && !have.has(String(x.id)) && !(x.splitInto || []).length);
};
const handOf = (slug, id) => (readJson(join(dirOf(slug), 'briefs-by-hand.json'), []) || []).find?.((x) => String(x.id) === String(id)) || null;
const statusOf = (slug, id) => readJson(join(dirOf(slug), 'emails', id, 'status.json'), {}) || {};
const titleOf = (slug, id) => statusOf(slug, id).title || readJson(join(dirOf(slug), 'emails', id, 'task.json'), {})?.name || handOf(slug, id)?.name || id;
// every email of a brand: built (a folder) and not built yet (a brief)
const allIds = (slug) => [...emailIds(slug), ...handOnly(slug).map((x) => String(x.id))];

// which prospect an email is for: its brand card, else the "Name" in its title (Prospects - "Brand Name" …)
function prospectOf(slug, id) {
  const st = statusOf(slug, id);
  const card = readJson(join(dirOf(slug), 'emails', id, 'prospect.json'), null);
  const hand = card ? null : handOf(slug, id);
  const line = hand ? String(hand.notes || '').match(/\*{0,2}brand\*{0,2}:\*{0,2}\s*([^\n—–|]+?)\s*[—–|-]+\s*https?:/i)?.[1]?.trim() : null;
  if (line && !st.prospect) return { name: line, slug: line.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) };
  const quoted = String(titleOf(slug, id)).match(/["“«]([^"”»]+)["”»]/)?.[1];
  return { name: st.prospect?.name || card?.name || quoted || null, slug: st.prospect?.slug || card?.slug || null };
}

// what is where: every brand with its emails grouped by prospect
export function layout() {
  return brandSlugs().map((slug) => {
    const b = readJson(join(dirOf(slug), 'brand.json'), {}) || {};
    const groups = {};
    const built = new Set(emailIds(slug));
    for (const id of allIds(slug)) {
      const p = prospectOf(slug, id).name || '(no prospect)';
      (groups[p] ||= []).push({ id, title: titleOf(slug, id), ...(built.has(id) ? {} : { notBuilt: true }) });
    }
    return { slug, name: b.name || slug, prospects: !!b.prospects, agency: b.agency?.name || null, emails: allIds(slug).length, byProspect: groups };
  });
}

// pick the emails to move: by id, or every email of a prospect (name or slug, accents and case ignored)
export function selectEmails(from, { ids = [], prospect = null } = {}) {
  mustBrand(from);
  const all = allIds(from);
  const want = new Set([].concat(ids || []).map(String));
  const p = prospect ? fold(prospect) : null;
  const out = all.filter((id) => want.has(id) || (p && [prospectOf(from, id).name, prospectOf(from, id).slug].some((x) => x && fold(x) === p)));
  const missing = [...want].filter((id) => !all.includes(id));
  if (missing.length) throw new Error(`Not in ${from}: ${missing.join(', ')}`);
  return out;
}

function moveRecord(file, fromSlug, toSlug, match, key = null) {
  // a list (briefs-by-hand.json) or { tasks: [] } (board.json) or a map keyed by id (accepted.json)
  const src = join(dirOf(fromSlug), file), dst = join(dirOf(toSlug), file);
  const a = readJson(src, null);
  if (!a) return 0;
  const b = readJson(dst, null);
  if (Array.isArray(a) || key) {
    const list = key ? a[key] || [] : a;
    const moving = list.filter(match);
    if (!moving.length) return 0;
    const kept = list.filter((x) => !match(x));
    const target = b ? (key ? b[key] || [] : b) : [];
    const merged = [...target.filter((x) => !moving.some((m) => m.id === x.id)), ...moving];
    writeJson(src, key ? { ...a, [key]: kept } : kept);
    writeJson(dst, key ? { ...(b || {}), [key]: merged } : merged);
    return moving.length;
  }
  const ids = Object.keys(a).filter((k) => match({ id: k }));
  if (!ids.length) return 0;
  const next = { ...(b || {}) };
  for (const k of ids) { next[k] = a[k]; delete a[k]; }
  writeJson(src, a);
  writeJson(dst, next);
  return ids.length;
}

// move emails (and the prospect cards they use) from one brand to another
export function moveEmails({ from, to, ids = [], prospect = null, dryRun = false }) {
  mustBrand(from);
  mustBrand(to);
  if (from === to) throw new Error('That is the same brand.');
  const picked = selectEmails(from, { ids, prospect });
  if (!picked.length) throw new Error(prospect ? `No emails for "${prospect}" in ${from}.` : 'Say which emails to move (ids or a prospect).');
  const clash = picked.filter((id) => existsSync(join(dirOf(to), 'emails', id)) || handOf(to, id));
  if (clash.length) throw new Error(`${to} already has: ${clash.join(', ')}`);
  const jobs = loadJobs().jobs;
  const busy = jobs.filter((j) => j.brand === from && picked.includes(j.target) && ['queued', 'running'].includes(j.status));
  if (busy.length) throw new Error(`Wait for these jobs first: ${busy.map((j) => j.title || j.id).join(', ')}`);
  const cards = [...new Set(picked.map((id) => prospectOf(from, id).slug).filter(Boolean))];
  const plan = { from, to, emails: picked.map((id) => ({ id, title: titleOf(from, id) })), prospects: cards };
  if (dryRun) return { ...plan, dryRun: true };

  mkdirSync(join(dirOf(to), 'emails'), { recursive: true });
  for (const id of picked) {
    const a = join(dirOf(from), 'emails', id), b = join(dirOf(to), 'emails', id);
    if (!existsSync(a)) continue; // a brief that isn't built yet: only its record moves (below)
    try { renameSync(a, b); } catch { cpSync(a, b, { recursive: true }); rmSync(a, { recursive: true, force: true }); }
  }
  const isPicked = (x) => picked.includes(String(x.id));
  const moved = {
    briefs: moveRecord('briefs-by-hand.json', from, to, isPicked),
    board: moveRecord('board.json', from, to, isPicked, 'tasks'),
    accepted: moveRecord('accepted.json', from, to, isPicked),
  };
  // fitted briefs: brands/<brand>/fitted/<id>.md|json
  for (const id of picked) for (const ext of ['md', 'json']) {
    const a = join(dirOf(from), 'fitted', `${id}.${ext}`);
    if (existsSync(a)) { mkdirSync(join(dirOf(to), 'fitted'), { recursive: true }); renameSync(a, join(dirOf(to), 'fitted', `${id}.${ext}`)); }
  }
  // the prospect's brand card goes along, unless another email still left behind uses it
  const left = allIds(from).map((id) => prospectOf(from, id).slug);
  for (const c of cards) {
    const a = join(dirOf(from), 'prospects', `${c}.json`);
    if (!existsSync(a)) continue;
    mkdirSync(join(dirOf(to), 'prospects'), { recursive: true });
    if (left.includes(c)) cpSync(a, join(dirOf(to), 'prospects', `${c}.json`));
    else renameSync(a, join(dirOf(to), 'prospects', `${c}.json`));
  }
  // the history follows the email
  let history = 0;
  for (const j of jobs) if (j.brand === from && picked.includes(j.target)) { j.brand = to; history++; }
  if (history) saveJobs();
  return { ...plan, moved: { ...moved, history } };
}
