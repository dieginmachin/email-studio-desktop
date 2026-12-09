#!/usr/bin/env node
// The brief vault: one studio brief per kind of email (briefs/vault/<category>/<name>.md), each with when to use it,
// the angles that work for it and the blocks it's usually built from. Clients copy a brief as their template; the fit job
// matches a client's brief to the closest one. No AI.
//
//   node tools/vault.mjs list            every template: id, category, name, when to use it
//   node tools/vault.mjs show <id>       one template, whole
//   node tools/vault.mjs index           rewrite briefs/vault/INDEX.md (the list the fit job reads)
//
// A vault file:
//   # Last chance
//   Category: Sale
//   Use when: the final hours of a sale or an offer
//   ## Angles            (bullets: an angle and an example line, for the copywriter or the client's AI)
//   ## Blocks that work  (bullets)
//   ## The brief         (a ```brief fenced block: the studio brief, ready to copy)
import { existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEFAULT = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'briefs', 'vault');
const section = (s, title) => {
  const m = s.match(new RegExp(`^##\\s+${title}\\s*\\n([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))`, 'im'));
  return m ? m[1].trim() : '';
};

export function parseVaultFile(text, file = '') {
  const s = String(text || '');
  const brief = (s.match(/```brief\s*\n([\s\S]*?)\n```/) || [])[1] || '';
  return {
    name: (s.match(/^#\s+(.+)$/m) || [])[1]?.trim() || file,
    category: (s.match(/^Category:\s*(.+)$/im) || [])[1]?.trim() || 'Other',
    when: (s.match(/^Use when:\s*(.+)$/im) || [])[1]?.trim() || '',
    angles: section(s, 'Angles'),
    blocks: section(s, 'Blocks that work'),
    brief: brief.trim() + '\n',
  };
}

export function loadVault(dir = DEFAULT) {
  if (!existsSync(dir)) return [];
  const out = [];
  const walk = (d) => {
    for (const f of readdirSync(d).sort()) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f.endsWith('.md') && f !== 'INDEX.md') out.push({ id: relative(dir, p).replace(/\.md$/, '').replaceAll('\\', '/'), file: relative(dir, p), ...parseVaultFile(readFileSync(p, 'utf8'), f) });
    }
  };
  walk(dir);
  return out;
}

// INDEX.md: what the fit job reads first to pick the closest template
export function indexOf(v) {
  const cats = [...new Set(v.map((x) => x.category))];
  return `# The brief vault\n\nOne studio brief per kind of email. Pick the closest by "Use when", then read its file (briefs/vault/<id>.md).\n\n${cats
    .map((c) => `## ${c}\n\n| id | Template | Use when |\n| --- | --- | --- |\n${v.filter((x) => x.category === c).map((x) => `| ${x.id} | ${x.name} | ${x.when} |`).join('\n')}`)
    .join('\n\n')}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [cmd, id] = process.argv.slice(2);
  const v = loadVault();
  if (cmd === 'index') {
    writeFileSync(join(DEFAULT, 'INDEX.md'), indexOf(v));
    console.log(`INDEX.md: ${v.length} templates`);
  } else if (cmd === 'show') {
    const x = v.find((y) => y.id === id || y.id.endsWith(`/${id}`));
    if (!x) throw new Error(`No template "${id}". Run: node tools/vault.mjs list`);
    console.log(readFileSync(join(DEFAULT, x.file), 'utf8'));
  } else console.log(v.map((x) => `${x.id.padEnd(34)} ${x.category.padEnd(12)} ${x.name} · ${x.when}`).join('\n'));
}
