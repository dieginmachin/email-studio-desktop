#!/usr/bin/env node
// Copy check (the Copy Bouncer): the design's copy against the literal brief, line by line. Free: no AI.
//
//   node tools/copy.mjs fetch <brand> <emailId> <url>
//        a copy doc the reviewer can't open itself: a public Google Doc, a ClickUp doc (ClickUp token), a task attachment
//        (.docx, .txt, .md, .html, .pdf) → review/source.* and, when it has a text layer, review/copy.txt or copy.md
//   node tools/copy.mjs extract <brand> <emailId> <file.txt|file.md> [--label "ClickUp doc · Copy v2"]
//        the copy doc, saved VERBATIM by the reviewer → emails/<id>/review/brief.json (every line, its section and label)
//   node tools/copy.mjs design <brand> <emailId> [--node ID] [--file KEY]
//        every visible text of the built frame, row by row (Figma REST) → review/design.json
//   node tools/copy.mjs bounce <brand> <emailId>
//        brief.json + patches.json + design.json → review/report.json and the verdict
//
// Sources of truth, in order: 1. the literal brief (never edited) · 2. client patches from comments (newest wins) ·
// 3. product names and prices from the linked product pages. Everything else in the design is NOT IN BRIEF.
// Verdict: BOUNCE (anything altered, not in the brief, missing or partial) › ADMIT WITH PATCHES › ADMIT.
// Ported from the Email Studio plugin's copy-bouncer (bounce.py / extract.py); the self-test checks they agree.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { args, brand, brandDir, getJson, main, print, readJson, token, writeJson } from './lib.mjs';

export const reviewDir = (slug, id) => join(brandDir(slug), 'emails', id, 'review');

// ---- difflib.SequenceMatcher (autojunk off), enough for ratio() and get_opcodes() --------------------------------------
export function matcher(a, b) {
  const b2j = new Map();
  b.forEach((x, j) => {
    if (!b2j.has(x)) b2j.set(x, []);
    b2j.get(x).push(j);
  });
  const longest = (alo, ahi, blo, bhi) => {
    let besti = alo, bestj = blo, bestsize = 0;
    let j2len = new Map();
    for (let i = alo; i < ahi; i++) {
      const next = new Map();
      for (const j of b2j.get(a[i]) || []) {
        if (j < blo) continue;
        if (j >= bhi) break;
        const k = (j2len.get(j - 1) || 0) + 1;
        next.set(j, k);
        if (k > bestsize) { besti = i - k + 1; bestj = j - k + 1; bestsize = k; }
      }
      j2len = next;
    }
    return [besti, bestj, bestsize];
  };
  const blocks = [];
  const queue = [[0, a.length, 0, b.length]];
  while (queue.length) {
    const [alo, ahi, blo, bhi] = queue.pop();
    const [i, j, k] = longest(alo, ahi, blo, bhi);
    if (k) {
      blocks.push([i, j, k]);
      if (alo < i && blo < j) queue.push([alo, i, blo, j]);
      if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
    }
  }
  blocks.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const merged = [];
  for (const blk of blocks) {
    const last = merged[merged.length - 1];
    if (last && last[0] + last[2] === blk[0] && last[1] + last[2] === blk[1]) last[2] += blk[2];
    else merged.push([...blk]);
  }
  merged.push([a.length, b.length, 0]);
  return {
    ratio() {
      const m = merged.reduce((s, x) => s + x[2], 0);
      const t = a.length + b.length;
      return t ? (2 * m) / t : 1;
    },
    opcodes() {
      const out = [];
      let i = 0, j = 0;
      for (const [ai, bj, size] of merged) {
        const tag = i < ai && j < bj ? 'replace' : i < ai ? 'delete' : j < bj ? 'insert' : '';
        if (tag) out.push([tag, i, ai, j, bj]);
        i = ai + size;
        j = bj + size;
        if (size) out.push(['equal', ai, i, bj, j]);
      }
      return out;
    },
  };
}

// ---- tokens --------------------------------------------------------------------------------------------------------------
const INBOX_LABELS = new Set(['subject line', 'subject', 'preview text', 'preheader', 'pre-header', 'preview', 'sender', 'from name', 'from']);
const TYPO = { '‘': "'", '’': "'", '‚': "'", '‛': "'", '′': "'", '“': '"', '”': '"', '„': '"', '″': '"', '–': '-', '—': '-', '‒': '-', '−': '-', '…': '...', ' ': ' ', ' ': ' ', ' ': ' ', '​': '' };
const DECOR = /^(?:[\s•·▪▸►*→›»↗➔➜✓✔]|[-–—](?!\d))+|[\s→›»↗➔➜]+$/gu;
// a closing French quote is copy when the text opens one (« … »), not an arrow
const DECOR_QUOTED = /^(?:[\s•·▪▸►*→›↗➔➜✓✔]|[-–—](?!\d))+|[\s→›↗➔➜]+$/gu;
const MERGE = /\{\{\s*(.*?)\s*\}\}|\{%\s*(.*?)\s*%\}/g;

const typo = (s) => [...String(s).normalize('NFC')].map((c) => TYPO[c] ?? c).join('');
const key = (t) => typo(t).toLowerCase();
const loose = (t) => key(t).replace(/[^\p{L}\p{N}_%$€£¥]/gu, '');
const isEmoji = (t) => [...t].every((c) => /[\p{So}\p{Sk}\p{Mn}\p{Cf}\p{Cs}]/u.test(c) || '️‍⃣'.includes(c));
const toks = (s) => String(s).replace(MERGE, (_, a, b) => `{{${(a ?? b ?? '').replace(/\s+/g, '')}}}`).trim().split(/\s+/).filter((t) => t && !isEmoji(t));

function variants(t) {
  const m = t.match(/^(.*?)\{\{(.*?)\}\}(.*)$/s);
  if (!m) return new Set([key(t)]);
  const [, pre, body, post] = m;
  const v = body.includes('|') ? body.split(/[|.]/)[0] : body;
  const out = new Set([key(t), key(`${pre}{{${v}}}${post}`), key(`${pre}{{${body}}}${post}`)]);
  const d = body.match(/default:\s*['"]([^'"]*)['"]/);
  if (d) out.add(key(pre + d[1] + post));
  return out;
}

// ---- 1 · literal extraction (text → sections, labels, units; words never change) ---------------------------------------
const SECTION_PATTERNS = [
  /^\s*-{2,}\s*(?<name>[^-].*?)\s*-{2,}\s*$/,
  /^\s*#{1,4}\s+(?<name>.+?)\s*$/,
  /^\s*\[(?<name>[A-Z][A-Z0-9 &/\-]{2,})\]\s*$/,
  /^\s*(?<name>(?:SECTION|BLOCK|MODULE|ROW)\s*\d+[^:]*)\s*:?\s*$/i,
  /^\s*(?<name>[A-Z][A-Z0-9 &/\-]{2,40})\s*:?\s*$/,
];
const LABELS = ['subject line', 'subject', 'preview text', 'preheader', 'pre-header', 'preview', 'sender', 'from name', 'eyebrow', 'kicker', 'pre-headline', 'headline', 'header', 'title', 'subheadline', 'sub-headline', 'subhead', 'subheader', 'subtitle', 'sub-title', 'products', 'product', 'body copy', 'body', 'text', 'copy', 'paragraph', 'cta', 'button', 'button text', 'cta text', 'link text', 'disclaimer', 'legal', 'fine print', 'ps', 'p.s.', 'signature', 'sign-off', 'quote', 'review', 'name', 'product name', 'price', 'caption', 'bullet', 'bullets', 'banner', 'announcement bar', 'usps', 'usp', 'usp bar', 'usp-balk', 'usps-balk', 'trust bar'];
const NOTE_LABELS = ['image suggestion', 'photo suggestion', 'image direction', 'visual direction', 'design instructions', 'design notes', 'design note', 'design', 'notes', 'note', 'image', 'images', 'imagery', 'photo', 'visual', 'layout', 'template', 'use template', 'design reference', 'reference', 'link', 'url', 'cta link', 'button link', 'utm', 'audience', 'segment', 'send date', 'send time', 'date', 'campaign', 'goal', 'objective', 'internal'];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ALL_LABELS = [...LABELS, ...NOTE_LABELS].sort((x, y) => y.length - x.length);
const LABEL_RE = new RegExp(`^\\s*(?:[-*•]\\s*)?(?:\\*\\*)?(?<label>${ALL_LABELS.map(esc).join('|')})(?:\\s*\\d+)?(?:\\s*\\([^)]{1,16}\\))?(?:\\*\\*)?\\s*[:\\-–—]\\s*(?:\\*\\*)?\\s*(?<rest>.*)$`, 'i');
const URL_ONLY = /^\s*<?https?:\/\/\S+>?\s*$/;
// a product link with a note after it ("https://…?variant=48 white") is an instruction, not copy for the email
const URL_FIRST = /^\s*<?https?:\/\/\S+>?(?:\s+[\w\s/&,.()-]{0,40})?$/;
// a form's question ("Product to Showcase + Pricing + URL/CTA:", "Feature in a grid:") is a label, not copy
const FORM_Q = /^[^.!]{2,80}[?:]\s*:?\s*$/;
const PLACEHOLDER = /\s*\[(?:link|url|actie|action|tbd|todo|placeholder|insert)[^\]]*\]/gi;
// the link a brief puts after a button label ("SHOP NOW - https://… (code applied at checkout)") is where it points, not copy
const LINK_TAIL = /\s+[-–—:]\s+<?https?:\/\/\S+>?(?:\s*\([^)]*\))?\s*$/i;
const INSTRUCTION = /\s*\((?:add|use|insert|incl\.?|include|with|logo|image|icon|link|see|note)\b[^)]*\)/gi;
const NOTE_SECTION = /^(?:internal\b|qa\b|planning\b|qa\s*\/\s*planning|notes?\b|design notes?\b|segment\b|audience\b|doelgroep\b|verzend(?:datum|tijd)?\b|send(?:\s*(?:date|time))?\b|crm\b)/i;
const TABLE_SEP = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

const stripMd = (s) => s.replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, '$1').replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/\\([\\`*_{}[\]()#+\-.!|>])/g, '$1');

function splitCells(row) {
  const cells = [];
  let cur = '', depth = 0, i = 0;
  row = row.trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|') && !row.endsWith('\\|')) row = row.slice(0, -1);
  while (i < row.length) {
    if (row.startsWith('{{', i)) { depth++; cur += '{{'; i += 2; continue; }
    if (row.startsWith('}}', i) && depth) { depth--; cur += '}}'; i += 2; continue; }
    const c = row[i];
    if (c === '|' && !depth && !cur.endsWith('\\')) { cells.push(cur); cur = ''; } else cur += c;
    i++;
  }
  cells.push(cur);
  return cells.map((c) => c.trim());
}

const CELL = '\u0001';
function tablesToLines(text) {
  const out = [];
  const all = text.split('\n');
  for (const [li, line] of all.entries()) {
    if (TABLE_SEP.test(line)) continue;
    if (line.trim().startsWith('|') && (line.match(/\|/g) || []).length >= 2) {
      if (TABLE_SEP.test(all[li + 1] || '')) continue;
      const cells = splitCells(line);
      const name = cells.length ? stripMd(cells[0]).replace(/<br>/g, ' / ').trim() : '';
      out.push(name ? `--- ${name} ---` : '');
      for (const cell of cells.slice(1)) {
        for (const part of cell.split(/<br\s*\/?>/)) out.push(part.trim() ? `${CELL}${part.trim()}` : '');
        out.push('');
      }
      continue;
    }
    out.push(line);
  }
  return out.join('\n');
}

export function structure(text, { md = false } = {}) {
  text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (md) text = tablesToLines(text);
  const lines = text.split('\n');
  // a brief that marks its sections with markdown headings ("## Hero headline"): the lines under a heading are its copy,
  // so an all-caps line ("BORN IN PARIS") is not another heading and "Votre code personnel :" is not a form question
  const headed = lines.filter((l) => /^\s*#{1,4}\s+\S/.test(l)).length >= 3;
  let section = 'TOP';
  const sections = ['TOP'];
  const units = [];
  let pending = null;
  let n = 0;
  lines.forEach((raw, idx) => {
    const i = idx + 1;
    const inCell = raw.startsWith(CELL);
    const line = (inCell ? raw.slice(1) : raw).trimEnd();
    if (!line.trim()) {
      pending = pending && pending.filled ? null : pending;
      return;
    }
    const shown = md ? stripMd(line) : line;
    let sm = null;
    for (const p of inCell ? [] : headed ? SECTION_PATTERNS.slice(0, 4) : SECTION_PATTERNS) {
      const m = shown.match(p);
      if (m && !LABEL_RE.test(shown)) { sm = m; break; }
    }
    if (sm && shown.trim().length <= 60) {
      section = sm.groups.name.trim().replace(/^:+|:+$/g, '').trim();
      sections.push(section);
      pending = null;
      return;
    }
    const lm = shown.match(LABEL_RE);
    if (lm) {
      const label = lm.groups.label.trim();
      const rest = lm.groups.rest.trim();
      const kind = NOTE_LABELS.includes(label.toLowerCase()) ? 'note' : 'copy';
      if (rest) {
        units.push({ id: `B${++n}`, section, label, kind, text: rest, src_line: i, page: null });
        pending = { label, kind, filled: true };
      } else pending = { label, kind, filled: false };
      return;
    }
    const textLine = md ? shown.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trimEnd() : shown.trim();
    const kind = URL_ONLY.test(textLine) || URL_FIRST.test(textLine) || (!inCell && !headed && FORM_Q.test(textLine) && /:\s*$/.test(textLine)) ? 'note' : pending ? pending.kind : 'copy';
    units.push({ id: `B${++n}`, section, label: pending ? pending.label : '', kind, text: textLine.trim(), src_line: i, page: null });
    if (pending) pending.filled = true;
  });
  const seen = [...new Set(sections)];
  for (const u of units) {
    const tail = u.text.match(LINK_TAIL);
    const stripped = [...u.text.matchAll(PLACEHOLDER)].map((m) => m[0].trim()).concat([...u.text.matchAll(INSTRUCTION)].map((m) => m[0].trim()), tail ? [tail[0].trim()] : []);
    const mt = u.text.replace(LINK_TAIL, '').replace(PLACEHOLDER, '').replace(INSTRUCTION, '').trim();
    if (mt !== u.text.trim()) {
      u.match_text = mt;
      u.stripped = stripped;
      if (!mt) u.kind = 'note';
    }
  }
  if (seen.length > 1) for (const u of units) if (u.section === 'TOP' && !u.label && u.kind === 'copy') Object.assign(u, { kind: 'note', label: 'doc header' });
  for (const u of units) if (u.kind === 'copy' && NOTE_SECTION.test(u.section)) u.kind = 'note';
  for (const u of units) if (u.kind === 'copy' && /^footer\b/i.test(u.section)) Object.assign(u, { kind: 'note', label: u.label || 'footer (not checked)' });
  const used = new Set(units.map((u) => u.section));
  return { sections: seen.filter((s) => used.has(s)), units };
}

export function extract(text, { source = '', label = '', md = false, method = 'text' } = {}) {
  const { sections, units } = structure(text, { md });
  return {
    source, source_label: label || basename(source), method,
    sha256: createHash('sha256').update(text, 'utf8').digest('hex'),
    extracted_at: new Date().toISOString().replace(/\.\d+Z$/, '+00:00'),
    sections, units,
    note: 'Literal extraction. text is verbatim from the source (markdown syntax removed only). Never edit this file by hand: client changes go in patches.json.',
  };
}

// ---- 2 · the design's texts, from the Figma REST dump ----------------------------------------------------------------------
const SKIP_ROW = /footer|legal|social|unsubscribe|logo|nav(igation)?\b|spacer|divider|preheader-hidden/i;
// a footer is a footer by what it says, whatever the email plugin named the row ("🎁 Image Gallery Wrapper"…)
const LEGAL = /unsubscribe|manage (?:your )?preferences|privacy policy|view (?:it )?in (?:your )?browser|all rights reserved|©|\(c\)\s*20\d\d|update (?:your )?(?:email )?preferences|no longer (?:wish|want) to receive|darse de baja|cancelar suscripci/i;
export const isFooterRow = (row) => SKIP_ROW.test(row.name || '') || (row.texts || []).some((t) => LEGAL.test(t.chars || ''));
export function designFromNode(root, fileKey) {
  const fb = root.absoluteBoundingBox || { x: 0, y: 0, width: 1, height: 1 };
  const pct = (b) => b && { x: +((100 * (b.x - fb.x)) / fb.width).toFixed(2), y: +((100 * (b.y - fb.y)) / fb.height).toFixed(2), w: +((100 * b.width) / fb.width).toFixed(2), h: +((100 * b.height) / fb.height).toFixed(2) };
  let parent = root;
  while (parent.children?.length === 1 && parent.children[0].children) parent = parent.children[0];
  const STICKER = /^(sticker|badge|stamp|label sticker)\b/i;
  const all = (n, out = [], sticker = null) => {
    if (n.visible === false) return out;
    const st = sticker || (n !== root && STICKER.test(n.name || '') ? n : null);
    if (st && n.type === 'TEXT') n._sticker = st.id;
    out.push(n);
    for (const c of n.children || []) all(c, out, st);
    return out;
  };
  const rows = [];
  let idx = 0;
  for (const row of parent.children || []) {
    if (row.visible === false) continue;
    idx++;
    const nodes = all(row);
    const texts = nodes.filter((n) => n.type === 'TEXT' && (n.characters || '').trim() && !n._sticker);
    const stickerMap = {};
    for (const n of nodes.filter((x) => x.type === 'TEXT' && x._sticker)) (stickerMap[n._sticker] ||= []).push(n);
    const stickers = Object.entries(stickerMap).map(([id, ts]) => {
      const box = nodes.find((x) => x.id === id) || ts[0];
      ts.sort((a, b) => a.absoluteBoundingBox.y - b.absoluteBoundingBox.y);
      return { id, text: ts.map((t) => t.characters.trim()).join(' '), ...pct(box.absoluteBoundingBox) };
    });
    texts.sort((a, b) => a.absoluteBoundingBox.y - b.absoluteBoundingBox.y || a.absoluteBoundingBox.x - b.absoluteBoundingBox.x);
    const images = nodes.filter((n) => (n.fills || []).some((f) => f.type === 'IMAGE' && f.visible !== false)).length;
    rows.push({
      id: row.id, index: idx, name: row.name, skip: false, images, ...pct(row.absoluteBoundingBox),
      texts: texts.map((t) => ({ id: t.id, name: t.name, chars: t.characters, textCase: t.style?.textCase || 'MIXED', fontSize: t.style?.fontSize ?? null, ...pct(t.absoluteBoundingBox) })),
      stickers,
    });
  }
  for (const r of rows) r.skip = isFooterRow(r);
  return { frame: { id: root.id, name: root.name, fileKey, w: Math.round(fb.width), h: Math.round(fb.height) }, rows, read_at: new Date().toISOString() };
}

// ---- 3 · bounce --------------------------------------------------------------------------------------------------------
function buildStream(brief, patches) {
  const units = brief.units.map((u) => ({ ...u }));
  for (const u of units) {
    u.origin_segments = [[u.match_text ?? u.text, u.id]];
    u.removed_by = null;
    u.inbox = u.kind === 'copy' && (INBOX_LABELS.has((u.label || '').toLowerCase()) || INBOX_LABELS.has(u.section.toLowerCase()));
  }
  const plog = [];
  const active = (patches.patches || []).filter((p) => (p.status || 'active') === 'active' && p.kind !== 'note').sort((x, y) => String(x.at || '').localeCompare(String(y.at || '')));
  for (const p of active) {
    let applied = false;
    if (p.kind === 'replace') {
      const frm = p.from || '';
      // the patch's line by its id first; when the brief was read again and the numbering moved, by its text
      const byId = units.filter((x) => x.kind === 'copy' && (!p.target || x.id === p.target));
      const targetOk = !p.target || !frm || byId.some((u) => u.origin_segments.some(([t]) => key(t).includes(key(frm))));
      for (const u of targetOk ? byId : units.filter((x) => x.kind === 'copy')) {
        const segs = [];
        for (const [text, org] of u.origin_segments) {
          if (!applied && frm && key(text).includes(key(frm))) {
            const i = key(text).indexOf(key(frm));
            const pre = text.slice(0, i), post = text.slice(i + frm.length);
            if (pre.trim()) segs.push([pre, org]);
            if ((p.to || '').trim()) segs.push([p.to, p.id]);
            if (post.trim()) segs.push([post, org]);
            applied = true;
          } else segs.push([text, org]);
        }
        u.origin_segments = segs;
        if (applied) { p._unit = u.id; break; }
      }
      if (!applied && p.target && !frm) {
        const u = units.find((x) => x.id === p.target);
        if (u) { u.origin_segments = [[p.to, p.id]]; applied = true; p._unit = u.id; }
      }
    } else if (p.kind === 'add') {
      const sec = p.section || 'ADDED BY CLIENT';
      const nu = { id: p.id, section: sec, label: p.label || 'added', kind: 'copy', text: p.to, origin_segments: [[p.to, p.id]], removed_by: null, inbox: false, src_line: null, page: null, added_by: p.id };
      let pos = units.length;
      if (p.after) units.forEach((u, i) => { if (u.id === p.after) pos = i + 1; });
      else {
        const last = units.map((u, i) => (u.section === sec ? i : -1)).filter((i) => i >= 0);
        if (last.length) pos = last[last.length - 1] + 1;
      }
      units.splice(pos, 0, nu);
      applied = true;
      p._unit = p.id;
    } else if (p.kind === 'remove') {
      for (const u of units) {
        if (u.kind !== 'copy' || u.removed_by) continue;
        if ((p.target && u.id === p.target) || (!p.target && p.from && key(p.from).trim() === key(u.text).trim())) {
          u.removed_by = p.id; applied = true; p._unit = u.id; break;
        }
      }
    }
    plog.push({ id: p.id, applied, unit: p._unit ?? null });
  }
  const stream = [];
  for (const u of units) {
    if (u.kind !== 'copy' || u.removed_by || u.inbox) continue;
    for (const [text, org] of u.origin_segments) {
      for (const t of toks(text)) {
        if (SEP.test(t)) continue;
        const ks = variants(t);
        stream.push({ t, k: key(t), l: loose(t), ks, ls: new Set([...ks].map(loose)), unit: u.id, section: u.section, origin: org, cov: null });
      }
    }
  }
  return { units, stream, plog };
}

function findExact(stream, frag, field) {
  let fk = frag.map((x) => x[field]);
  if (field === 'l') fk = fk.filter(Boolean);
  const n = fk.length;
  if (!n) return null;
  const sets = field === 'k' ? 'ks' : 'ls';
  const idx = stream.map((s, i) => (s[field] || field !== 'l' ? i : -1)).filter((i) => i >= 0);
  const seq = idx.map((i) => stream[i][sets]);
  let best = null;
  for (let j = 0; j <= seq.length - n; j++) {
    let ok = true;
    for (let q = 0; q < n; q++) if (!seq[j + q].has(fk[q])) { ok = false; break; }
    if (!ok) continue;
    const span = [];
    for (let i = idx[j]; i <= idx[j + n - 1]; i++) span.push(i);
    if (span.every((i) => stream[i].cov === null)) return span;
    best = best || span;
  }
  return best;
}

// a separator a designer puts between list items ("Ceramic Seal 2.0 | Ultra Shampoo") is layout, not copy
const SEP = /^[|·•∙\/–—]+$/u;
const fragTokens = (s) => toks(s).filter((t) => !SEP.test(t)).map((t) => ({ t, k: key(t), l: loose(t) }));

function fuzzy(stream, frag) {
  const fk = frag.map((x) => x.k);
  const m = fk.length;
  const sk = stream.map((s) => s.k);
  let best = [0, null];
  for (let L = Math.max(1, m - Math.max(2, Math.floor(m / 2))); L <= m + Math.max(3, Math.floor(m / 2)); L++) {
    for (let i = 0; i < Math.max(1, sk.length - L + 1); i++) {
      const win = sk.slice(i, i + L);
      let r = matcher(fk, win).ratio();
      if (r >= 0.3) {
        const rc = matcher([...fk.join(' ')], [...win.join(' ')]).ratio();
        r = Math.max(r, rc >= 0.8 ? rc - 0.2 : r);
      }
      if (r > best[0]) {
        const span = [];
        for (let x = i; x < Math.min(i + L, sk.length); x++) span.push(x);
        best = [r, span];
      }
    }
  }
  return best;
}

function wordDiff(briefToks, designToks) {
  return matcher(briefToks.map(key), designToks.map(key)).opcodes().map(([op, i1, i2, j1, j2]) => ({ op, brief: briefToks.slice(i1, i2).join(' '), design: designToks.slice(j1, j2).join(' ') }));
}

const unitOrder = (uid) => {
  const m = String(uid).match(/([A-Z]+)(\d+)/);
  return m ? [m[1] !== 'B' ? 1 : 0, Number(m[2])] : [1, 0];
};
const byUnit = (a, b) => { const x = unitOrder(a), y = unitOrder(b); return x[0] - y[0] || x[1] - y[1]; };
const uniq = (xs) => [...new Set(xs)];
const notPatch = (o) => String(o).startsWith('B');

function checkFragment(text, stream, sources) {
  // arrows are decoration, not copy: ignored at the edges and inside the text
  // a list number in front of a line ("1. Product name") is the doc's own numbered list: the brief is read without it
  // (extract drops "1." like a bullet), so the design's number is matched as the same list item, never as added copy
  const listNo = /^\s*\d{1,2}[.)]\s+(?=\S)/;
  const deco = /«/.test(text) ? DECOR_QUOTED : DECOR;
  // a step number on its own ("01.", "2)") is the layout's numbering, not copy
  if (/^\s*\d{1,2}[.)]?\s*$/.test(text)) return null;
  const clean = text.replace(deco, '').replace(/[→↗➔➜]+/gu, '').replace(listNo, '').trim();
  const notes = [];
  if (listNo.test(text.replace(deco, ''))) notes.push('list number, as in the brief’s numbered list');
  else if (clean !== text.trim()) notes.push('decoration ignored (bullet or arrow)');
  if (clean.split(/\s+/).some((t) => t && isEmoji(t))) notes.push('emoji ignored');
  const frag = fragTokens(clean);
  if (!frag.length) return null;
  let span = findExact(stream, frag, 'k');
  let status = null;
  if (span) {
    const bt = span.map((i) => stream[i].t);
    if (bt.some((t) => t.includes('{{'))) notes.push('merge tag accepted as the tag, the variable or its default value');
    else if (bt.map(typo).join('\u0000') !== frag.map((x) => typo(x.t)).join('\u0000')) notes.push('case differs from brief');
    if (bt.join('\u0000') !== frag.map((x) => x.t).join('\u0000') && bt.map(typo).join('\u0000') === frag.map((x) => typo(x.t)).join('\u0000')) notes.push('quotes or dashes differ (typographic only)');
    status = 'MATCH';
  } else {
    span = findExact(stream, frag, 'l');
    if (span) {
      const bt = span.map((i) => stream[i].t);
      const last = span[span.length - 1];
      const labelCut = bt.slice(0, -1).map(key).join('\u0000') === frag.slice(0, -1).map((x) => key(x.t)).join('\u0000')
        && key(bt[bt.length - 1]) === `${key(frag[frag.length - 1].t)}:` && stream[last + 1] && stream[last + 1].unit === stream[last].unit;
      if (labelCut) { status = 'MATCH'; notes.push('label and value in separate texts (colon dropped)'); } else { status = 'ALTERED'; notes.push('punctuation differs from brief'); }
    }
  }
  if (span) {
    const patchIds = uniq(span.map((i) => stream[i].origin)).filter((o) => !notPatch(o)).sort();
    if (status === 'MATCH' && patchIds.length) status = 'PATCHED';
    for (const i of span) if (stream[i].cov === null || stream[i].cov === 'altered') stream[i].cov = ['MATCH', 'PATCHED'].includes(status) ? 'ok' : 'altered';
    const bt = span.map((i) => stream[i].t);
    return { text, status, units: uniq(span.map((i) => stream[i].unit)).sort(byUnit), sections: uniq(span.map((i) => stream[i].section)), patches: patchIds, notes, diff: status === 'ALTERED' ? wordDiff(bt, frag.map((x) => x.t)) : null };
  }
  for (const s of sources) for (const st of s.texts || []) {
    if (key(st).trim() === key(clean).trim() || loose(st) === loose(clean)) return { text, status: 'SOURCED', units: [], sections: [], patches: [], source: s.label, notes, diff: null };
  }
  return { text, status: null, frag, notes };
}

const round2 = (x) => Math.round(x * 100) / 100;
function resolveFuzzy(res, stream) {
  const { frag } = res;
  delete res.frag;
  const [r, span] = fuzzy(stream, frag);
  // a short text that only resembles a sliver of a long brief line ("Team Dré Cosmetics" vs "…klant van Dré Cosmetics…")
  // is not an edited version of that line: it is copy the brief doesn't have
  const unitLen = span ? stream.filter((x) => x.unit === stream[span[0]].unit).length : 0;
  const sliver = span && frag.length <= 4 && span.length / Math.max(unitLen, 1) < 0.5;
  if (span && r >= 0.6 && !sliver) {
    for (const i of span) if (stream[i].cov === null) stream[i].cov = 'altered';
    const bt = span.map((i) => stream[i].t);
    Object.assign(res, { status: 'ALTERED', ratio: round2(r), units: uniq(span.map((i) => stream[i].unit)).sort(byUnit), sections: uniq(span.map((i) => stream[i].section)), patches: uniq(span.map((i) => stream[i].origin).filter((o) => !notPatch(o))).sort(), diff: wordDiff(bt, frag.map((x) => x.t)) });
  } else {
    Object.assign(res, { status: 'NOT_IN_BRIEF', units: [], sections: [], patches: [], diff: null, closest: span && r >= 0.55 ? `${sliver ? '…' : ''}${span.map((i) => stream[i].t).join(' ')}${sliver ? '… (part of a longer brief line)' : ''}` : null, ratio: round2(r) });
  }
  return res;
}

const RANK = { NOT_IN_BRIEF: 5, ALTERED: 4, ACCEPTED: 3, PATCHED: 2, SOURCED: 2, MATCH: 1, IGNORED: 0 };
const worst = (xs) => xs.reduce((a, b) => (RANK[b] > RANK[a] ? b : a));

function checkNode(node, stream, sources) {
  const whole = checkFragment(node.chars, stream, sources);
  if (!whole) return [];
  if (whole.status) return [whole];
  const lines = node.chars.split('\n').filter((l) => l.trim());
  if (lines.length > 1) return lines.map((l) => checkFragment(l, stream, sources)).filter(Boolean).map((r) => (r.status ? r : resolveFuzzy(r, stream)));
  return [resolveFuzzy(whole, stream)];
}

export function bounce(brief, design, patches = { patches: [], sources: [] }, siblings = null) {
  patches = { patches: [], sources: [], ...patches, patches: (patches.patches || []).map((p) => ({ ...p })) };
  const { units, stream, plog } = buildStream(brief, patches);
  const sources = patches.sources || [];
  const rows = [];
  for (const row0 of design.rows) {
    // design.json written by an agent may not mark the footer: decide it here too
    const row = row0.skip || !isFooterRow(row0) ? row0 : { ...row0, skip: true };
    const texts = [];
    for (const t of row.texts) {
      const box = { node: t.id, x: t.x, y: t.y, w: t.w, h: t.h };
      if (row.skip) {
        texts.push({ ...box, frags: [{ text: t.chars, status: 'IGNORED', units: [], sections: [], patches: [], notes: ['row not checked (footer, legal, logo or nav)'], diff: null }], status: 'IGNORED' });
        continue;
      }
      const frags = checkNode(t, stream, sources);
      if (!frags.length) continue;
      if (['UPPER', 'LOWER', 'TITLE'].includes(t.textCase)) for (const f of frags) f.notes.push(`displayed as ${t.textCase.toLowerCase()} case in Figma`);
      texts.push({ ...box, frags, status: worst(frags.map((f) => f.status)) });
    }
    for (const s of row.stickers || []) {
      if (row.skip) continue;
      const asked = units.filter((u) => u.kind === 'note' && /sticker/i.test(u.text)).flatMap((u) => [...u.text.matchAll(/sticker[^'"‘’“”]*['"‘“]([^'"’”]+)['"’”]/gi)].map((m) => ({ unit: u, quote: m[1] })));
      const hit = asked.find((a) => loose(s.text).includes(loose(a.quote)) || loose(a.quote).includes(loose(s.text).replace(/^nu/, '')));
      texts.push({ node: s.id, x: s.x, y: s.y, w: s.w, h: s.h, frags: [hit
        ? { text: s.text, status: 'SOURCED', units: [], sections: [hit.unit.section], patches: [], source: 'Brief design note', notes: [`sticker asked for in the brief: “${hit.quote}”`], diff: null }
        : { text: s.text, status: 'NOT_IN_BRIEF', units: [], sections: [], patches: [], notes: ['sticker not asked for in the brief'], diff: null, closest: asked.map((a) => a.quote).join(' / ') || null }], status: hit ? 'SOURCED' : 'NOT_IN_BRIEF' });
    }
    const secs = uniq(texts.flatMap((tx) => tx.frags.flatMap((f) => f.sections)));
    const st = worst(texts.map((tx) => tx.status).concat(texts.length ? [] : ['IGNORED']));
    const rv = row.skip ? 'IGNORED' : !texts.length ? 'NO_COPY' : texts.every((tx) => tx.status === 'NOT_IN_BRIEF') ? 'NOT_IN_BRIEF' : st;
    rows.push({ id: row.id, index: row.index, name: row.name, images: row.images || 0, skip: !!row.skip, x: row.x, y: row.y, w: row.w, h: row.h, sections: secs, status: rv, texts });
  }

  // deviations a person already accepted for THIS email: they stop blocking but stay visible
  const acceptedList = patches.accepted || [];
  const accepted = Object.fromEntries(acceptedList.filter((a) => a.unit).map((a) => [a.unit, a]));
  const accText = acceptedList.map((a) => key(a.design || '').trim()).filter(Boolean);
  for (const r of rows) {
    for (const tx of r.texts) {
      for (const f of tx.frags) {
        if (['ALTERED', 'NOT_IN_BRIEF'].includes(f.status) && ((f.units.length && f.units.every((u) => accepted[u])) || accText.includes(key(f.text).trim()))) {
          const a = accepted[f.units[0]] || acceptedList.find((x) => key(x.design || '').trim() === key(f.text).trim());
          f.accepted_from = f.status;
          f.status = 'ACCEPTED';
          f.notes.push(`accepted for this email: ${a.by || ''} ${(a.at || '').slice(0, 10)} (${a.finding || ''})${a.why ? ` · ${a.why}` : ''}`);
        }
      }
      tx.status = worst(tx.frags.map((f) => f.status));
    }
    if (!['IGNORED', 'NO_COPY'].includes(r.status)) r.status = worst(r.texts.map((tx) => tx.status).concat(r.texts.length ? [] : ['IGNORED']));
  }

  // brief coverage
  const tokensOf = {};
  for (const s of stream) (tokensOf[s.unit] ||= []).push(s);
  const blines = [];
  for (const u of units.filter((x) => x.kind === 'copy')) {
    const ts = tokensOf[u.id] || [];
    const cov = ts.map((t) => t.cov);
    let stt = u.inbox ? 'INBOX' : u.removed_by ? 'REMOVED' : ts.length && cov.every((c) => c === 'ok') ? 'PRESENT' : cov.includes('altered') ? 'ALTERED' : cov.includes('ok') ? 'PARTIAL' : 'MISSING';
    if (['ALTERED', 'MISSING', 'PARTIAL'].includes(stt) && accepted[u.id]) stt = 'ACCEPTED';
    const missing = ['PARTIAL', 'MISSING', 'ALTERED'].includes(stt) ? ts.filter((t) => t.cov === null).map((t) => t.t).join(' ') : '';
    const eff = u.origin_segments.map((s) => s[0]).join(' ');
    const patchedBy = uniq(u.origin_segments.map((s) => s[1]).filter((o) => !notPatch(o))).sort();
    const line = { id: u.id, section: u.section, label: u.label || '', text: u.text, effective: eff !== (u.match_text ?? u.text) ? eff : null, patched_by: patchedBy.length ? patchedBy : null, added_by: u.added_by ?? null, removed_by: u.removed_by, status: stt, missing, src_line: u.src_line ?? null, page: u.page ?? null };
    if (u.stripped) line.stripped = u.stripped;
    blines.push(line);
  }
  const imageRows = rows.filter((r) => !r.skip && (r.status === 'NO_COPY' || r.images)).map((r) => r.index);
  if (imageRows.length) for (const b of blines) if (['MISSING', 'PARTIAL'].includes(b.status)) b.hint = `not in any text layer; row${imageRows.length > 1 ? 's' : ''} ${imageRows.join(', ')} contain${imageRows.length > 1 ? '' : 's'} images: check by eye whether it is baked in (it still has to match word for word).`;
  const eye = patches.missing_checked || {};
  for (const b of blines) if (eye[b.id]) { b.checked_by_eye = eye[b.id]; b.hint = `Checked the export by eye: ${eye[b.id]}`; }
  const checks = patches.brief_notes || {};
  const notes = units.filter((u) => u.kind === 'note' && !u.added_by).map((u) => ({ id: u.id, section: u.section, label: u.label || '', text: u.text, verified: checks[u.id]?.verified ?? null, why: checks[u.id]?.why ?? null }));
  const designNotes = notes.filter((n) => /^(design|image|visual|layout|photo)/i.test(n.label));

  const order = [...brief.sections, ...units.map((u) => u.section).filter((s) => !brief.sections.includes(s))];
  const seq = rows.filter((r) => r.sections.length && order.includes(r.sections[0])).map((r) => [r.index, order.indexOf(r.sections[0])]);
  const orderWarnings = seq.slice(1).map((a, i) => [a, seq[i]]).filter(([a, b]) => a[1] < b[1]).map(([a, b]) => ({ row: a[0], after_row: b[0] }));

  const soft = (patches.patches || []).filter((p) => p.kind === 'note' && (p.status || 'active') === 'active');
  const frags = rows.flatMap((r) => r.texts.flatMap((tx) => tx.frags));
  if (siblings) for (const f of frags) if (['ALTERED', 'NOT_IN_BRIEF'].includes(f.status)) f.suggest = suggestCall(f.text, siblings);
  const count = (xs, k) => xs.filter((x) => x.status === k).length;
  const stats = Object.fromEntries(['MATCH', 'PATCHED', 'SOURCED', 'ALTERED', 'NOT_IN_BRIEF', 'ACCEPTED', 'IGNORED'].map((k) => [k, count(frags, k)]));
  const bstats = Object.fromEntries(['PRESENT', 'PARTIAL', 'MISSING', 'ALTERED', 'REMOVED', 'ACCEPTED', 'INBOX'].map((k) => [k, count(blines, k)]));
  const blocking = stats.ALTERED + stats.NOT_IN_BRIEF + bstats.PARTIAL + bstats.MISSING + bstats.ALTERED;
  const unapplied = plog.filter((p) => !p.applied);
  const openSoft = [...soft.filter((p) => p.verified !== true), ...designNotes.filter((n) => n.verified !== true)];
  const verdict = blocking ? 'BOUNCE' : stats.PATCHED || stats.SOURCED || stats.ACCEPTED || bstats.REMOVED || openSoft.length || orderWarnings.length || unapplied.length ? 'ADMIT WITH PATCHES' : 'ADMIT';

  return {
    verdict, blocking, stats, brief_stats: bstats,
    brief: { source: brief.source, source_label: brief.source_label, method: brief.method, sha256: brief.sha256, extracted_at: brief.extracted_at, sections: brief.sections },
    design: design.frame, design_read_at: design.read_at ?? null,
    rows, brief_lines: blines, brief_notes: notes, patches: patches.patches, patch_log: plog, sources, order_warnings: orderWarnings, meta: patches.meta || {},
  };
}

// the findings a person reads in the app: one line per thing to fix, worst first
export function findings(report) {
  const out = [];
  const lineOf = Object.fromEntries((report.brief_lines || []).map((b) => [b.id, b.effective || b.text]));
  for (const r of report.rows) for (const tx of r.texts) for (const f of tx.frags) {
    const where = { rowName: String(r.name || '').replace(/\([^)]*\)/g, '').replace(/[^\p{L}\p{N}\s,&+-]/gu, ' ').replace(/\s+/g, ' ').trim(), w: tx.w, h: tx.h };
    if (f.status === 'ALTERED') out.push({ ...where, sev: 'HIGH', row: r.index, title: `Row ${r.index}: copy differs from the brief`, suggest: f.suggest || null, design: f.text, brief: f.units.map((u) => lineOf[u]).filter(Boolean).join(' / ') || (f.diff || []).map((d) => d.brief).filter(Boolean).join(' '), diff: f.diff || null, units: f.units, node: tx.node, x: tx.x, y: tx.y });
    if (f.status === 'NOT_IN_BRIEF') out.push({ ...where, sev: 'HIGH', row: r.index, title: `Row ${r.index}: copy not in the brief`, suggest: f.suggest || null, design: f.text, brief: f.closest || '', units: [], node: tx.node, x: tx.x, y: tx.y });
  }
  for (const b of report.brief_lines) if (['MISSING', 'PARTIAL'].includes(b.status)) out.push({ sev: 'HIGH', row: null, title: `${b.section}${b.label ? ` · ${b.label}` : ''}: ${b.status === 'MISSING' ? 'brief line missing from the design' : 'brief line only partly in the design'}`, design: '', brief: b.text, units: [b.id], hint: b.hint || null });
  for (const n of report.brief_notes) if (/^(design|image|visual|layout|photo)/i.test(n.label) && n.verified === false) out.push({ sev: 'MEDIUM', row: null, title: `Brief instruction not done: ${n.text}`, design: '', brief: n.text, units: [n.id], why: n.why });
  // instructions nobody has confirmed yet: a person checks them by eye, they are never silently "fine"
  // a general direction (format, tone, style) steers the design but asks for nothing you can point at: it is shown once,
  // for reference, never as a call. A concrete instruction (a photo, a sticker, a logo, a badge) is checked by eye.
  const CONCRETE = /\b(photo|image|picture|foto|afbeelding|sticker|badge|logo|banner|icon|gif|video|label|stamp|illustration)\b/i;
  const isDirection = (n) => /format|tone|style|direction|overall|general|toon|stijl/i.test(`${n.section} ${n.label}`) && !CONCRETE.test(n.text);
  for (const n of report.brief_notes) if (/^(design|image|visual|layout|photo)/i.test(n.label) && n.verified == null) out.push(isDirection(n)
    ? { sev: 'INFO', kind: 'direction', row: null, title: `Direction · ${n.section}`, design: '', brief: n.text, units: [n.id] }
    : { sev: 'MEDIUM', row: null, title: `Check by eye · ${n.section}`, design: '', brief: n.text, units: [n.id] });
  for (const p of report.patches) if (p.kind === 'note' && (p.status || 'active') === 'active' && p.verified === false) out.push({ sev: 'MEDIUM', row: null, title: `Client note not done: ${p.text || p.quote}`, design: '', brief: p.quote || p.text, units: [], source: `${p.source} · ${p.author || ''}` });
  for (const w of report.order_warnings) out.push({ sev: 'LOW', row: w.row, title: `Row ${w.row} comes before row ${w.after_row} in the brief`, design: '', brief: '', units: [] });
  for (const p of report.patch_log.filter((x) => !x.applied)) out.push({ sev: 'LOW', row: null, title: `Client change ${p.id} did not match any brief line`, design: '', brief: '', units: [] });
  return out;
}

// ---- 0 · fetching a copy doc (code: the reviewer's sessions have no web access) --------------------------------------------
// .docx is a zip: read word/document.xml without any install, one line per paragraph, table cells as markdown rows
export function docxText(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error('not a .docx (zip) file');
  let p = buf.readUInt32LE(eocd + 16);
  const n = buf.readUInt16LE(eocd + 10);
  let xml = null;
  for (let k = 0; k < n; k++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    if (name === 'word/document.xml') {
      const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
      const data = buf.subarray(start, start + csize);
      xml = (method === 8 ? inflateRawSync(data) : data).toString('utf8');
      break;
    }
    p += 46 + nl + el + cl;
  }
  if (!xml) throw new Error('no word/document.xml in the file');
  const ent = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const para = (px) => ent((px.match(/<w:t[^>]*>[^<]*<\/w:t>|<w:tab\/>|<w:br\/>/g) || []).map((x) => (x === '<w:tab/>' ? '\t' : x === '<w:br/>' ? '\n' : x.replace(/<[^>]+>/g, ''))).join(''));
  const out = [];
  const body = xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, (tbl) => {
    const rows = (tbl.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || []).map((tr) => `| ${(tr.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || []).map((tc) => (tc.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || []).map(para).filter(Boolean).join('<br>').replace(/\|/g, '\\|')).join(' | ')} |`);
    return `<w:p><w:t>\u0000TABLE${Buffer.from(rows.join('\n')).toString('base64')}</w:t></w:p>`;
  });
  for (const px of body.match(/<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g) || []) {
    const t = para(px);
    out.push(t.startsWith('\u0000TABLE') ? Buffer.from(t.slice(6), 'base64').toString('utf8') : t);
  }
  return out.join('\n');
}

const htmlText = (html) => html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\n{3,}/g, '\n\n');

export async function fetchCopy(slug, id, url) {
  const dir = reviewDir(slug, id);
  mkdirSync(dir, { recursive: true });
  const save = (name, text, method) => {
    writeFileSync(join(dir, name), text);
    return { ok: true, method, file: join(dir, name), chars: text.length };
  };
  // a Google Doc or a ClickUp doc: tools/docs.mjs (the same reader the board sync and the build use)
  if (/docs\.google\.com\/document\/d\/|app\.clickup\.com\/\d+\/(?:v\/dc|docs)\//.test(url)) {
    const { docText } = await import('./docs.mjs');
    const r = await docText(url);
    return save(r.method.startsWith('google') ? 'copy.txt' : 'copy.md', r.text, r.method);
  }
  // an attachment or any other link: download it and convert what Node can read
  const headers = /clickup/.test(url) && token('clickup') ? { authorization: token('clickup') } : {};
  const res = await fetch(url, { headers, redirect: 'follow' });
  if (!res.ok) throw new Error(`Could not download it (HTTP ${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  const type = res.headers.get('content-type') || '';
  const ext = (url.split('?')[0].match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
  if (ext === 'docx' || /wordprocessingml/.test(type)) {
    writeFileSync(join(dir, 'source.docx'), buf);
    return save('copy.md', docxText(buf), 'docx text');
  }
  if (ext === 'pdf' || /pdf/.test(type)) {
    writeFileSync(join(dir, 'source.pdf'), buf);
    return { ok: true, method: 'pdf', file: join(dir, 'source.pdf'), next: 'Read the PDF yourself and save its text EXACTLY as review/copy.txt (method: visual read).' };
  }
  if (/html/.test(type) || ['html', 'htm'].includes(ext)) return save('copy.txt', htmlText(buf.toString('utf8')), 'html text');
  if (/^text\//.test(type) || ['txt', 'md', 'markdown', 'csv'].includes(ext)) return save(ext === 'md' || ext === 'markdown' ? 'copy.md' : 'copy.txt', buf.toString('utf8'), 'text');
  writeFileSync(join(dir, `source.${ext || 'bin'}`), buf);
  return { ok: false, method: 'unknown', file: join(dir, `source.${ext || 'bin'}`), next: `Can't read ${type || ext} as text: open it yourself if you can, or list it in notChecked.` };
}

// ---- the brand's other emails in the same file: where an unexplained line also appears ----------------------------------
export const textKey = (t) => key(String(t)).replace(/[^\p{L}\p{N}%€$]+/gu, ' ').trim();
export async function siblingsFromFigma(fileKey, ownNodeId) {
  const { getJson, token } = await import('./lib.mjs');
  const API = process.env.EMAIL_STUDIO_FIGMA_API || 'https://api.figma.com/v1';
  const r = await getJson(`${API}/files/${fileKey}`, { 'x-figma-token': token('figma') }, { timeoutMs: 90000, retries: 0 });
  const texts = {};
  const frames = [];
  const walk = (n, frame) => {
    if (!frame && ['FRAME', 'COMPONENT', 'INSTANCE'].includes(n.type) && Math.abs((n.absoluteBoundingBox?.width || 0) - 600) < 120 && (n.absoluteBoundingBox?.height || 0) > 600) {
      if (n.id === ownNodeId) return;
      frame = { id: n.id, name: n.name };
      frames.push(frame);
    }
    if (frame && n.type === 'TEXT' && n.characters) for (const line of String(n.characters).split('\n')) {
      const k = textKey(line);
      if (k.length < 3) continue;
      const list = (texts[k] ||= []);
      if (!list.some((f) => f.id === frame.id)) list.push({ id: frame.id, name: frame.name });
    }
    for (const c of n.children || []) walk(c, frame);
  };
  walk(r.document, null);
  return { fileKey, read_at: new Date().toISOString(), frames: frames.length, texts };
}
// a suggested call for each line on the email that the brief doesn't explain
export function suggestCall(text, siblings) {
  const seen = siblings?.texts?.[textKey(text)] || [];
  const names = seen.map((f) => f.name);
  if (seen.length >= 3) return { call: 'leave', seenIn: names, why: `Brand standard: the same text is in ${seen.length} other emails (${names.slice(0, 3).join('; ')}${seen.length > 3 ? '; …' : ''}).` };
  if (seen.length) return { call: 'fix', seenIn: names, why: `Left over from “${names[0]}”${names[1] ? ` and “${names[1]}”` : ''}: the same text is there, so this email was most likely built from it and the line was never taken out. Remove it.` };
  return { call: 'fix', seenIn: [], why: 'Not in the brief and not in any other email in the file: someone added it. Remove it, unless the client asked for it (ask Pedro).' };
}

// ---- CLI -------------------------------------------------------------------------------------------------------------------
async function designFromFigma(slug, id, a) {
  const b = brand(slug);
  const build = readJson(join(brandDir(slug), 'emails', id, 'build.json'), {}) || {};
  const fileKey = a.file || build.fileKey || b.figma?.fileKey;
  const nodeId = a.node || build.nodeId;
  if (!fileKey || !nodeId) throw new Error(`No frame for email ${id}: build.json has no nodeId (pass --node).`);
  const { node } = await import('./figma.mjs');
  return designFromNode(await node(fileKey, nodeId), fileKey);
}

// run as a command (realpath: the studio may sit behind a symlink, e.g. macOS /var → /private/var)
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(async () => {
    const a = args();
    const [cmd, slug, id, file] = a._;
    if (!cmd || !slug || !id) throw new Error('Usage: node tools/copy.mjs fetch|extract|design|bounce <brand> <emailId> [url|file]');
    brand(slug);
    const dir = reviewDir(slug, id);
    if (cmd === 'fetch') {
      if (!file) throw new Error('Usage: node tools/copy.mjs fetch <brand> <emailId> <url>');
      return print(await fetchCopy(slug, id, file));
    }
    if (cmd === 'extract') {
      if (!file || !existsSync(file)) throw new Error('Save the copy doc verbatim as a .txt or .md file first, then pass its path.');
      const text = readFileSync(file, 'utf8');
      if (text.trim().length < 20) throw new Error('The copy file is (almost) empty: read the source again.');
      const br = extract(text, { source: a.source || file, label: a.label, md: /\.(md|markdown)$/i.test(file) });
      writeJson(join(dir, 'brief.json'), br);
      const copy = br.units.filter((u) => u.kind === 'copy').length;
      return print({ ok: true, sections: br.sections.length, copyLines: copy, notes: br.units.length - copy, file: join(dir, 'brief.json') });
    }
    if (cmd === 'design') {
      const d = await designFromFigma(slug, id, a);
      writeJson(join(dir, 'design.json'), d);
      try { writeJson(join(dir, 'siblings.json'), await siblingsFromFigma(d.frame.fileKey, d.frame.id)); } catch {}
      return print({ ok: true, rows: d.rows.length, texts: d.rows.reduce((s, r) => s + r.texts.length, 0) });
    }
    if (cmd === 'bounce') {
      const br = readJson(join(dir, 'brief.json'), null);
      const de = readJson(join(dir, 'design.json'), null);
      if (!br) throw new Error('No review/brief.json yet: run extract first.');
      if (!de) throw new Error('No review/design.json yet: run design first (or write it with the Figma MCP).');
      const rep = bounce(br, de, readJson(join(dir, 'patches.json'), { patches: [], sources: [] }), readJson(join(dir, 'siblings.json'), null));
      writeJson(join(dir, 'report.json'), rep);
      return print({ verdict: rep.verdict, blocking: rep.blocking, stats: rep.stats, brief: rep.brief_stats, findings: findings(rep).slice(0, 30) });
    }
    throw new Error(`Unknown command "${cmd}".`);
  });
}
