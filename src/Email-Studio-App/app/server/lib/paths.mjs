// Where everything lives. The studio is a plain folder the owner can open in Claude Code.
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

export const SERVER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const APP_DIR = resolve(SERVER_DIR, '..'); // app/
export const ROOT_DIR = resolve(APP_DIR, '..'); // the unzipped Email-Studio-App folder
export const GUI_DIR = join(APP_DIR, 'gui');
export const TEMPLATE_DIR = join(APP_DIR, 'studio-template');
// Each person's studio (brands, rule books, emails, settings, tokens) belongs to them, not to one copy of the app.
// The app remembers where it is in ~/.email-studio/location.json, so a new version unzipped or cloned anywhere opens
// the same studio with everything in it. Order: EMAIL_STUDIO_DIR → the remembered studio (if it still exists) →
// a studio next to this app (older installs) → a new one in ~/Email Studio/studio.
const POINTER = join(process.env.EMAIL_STUDIO_HOME || join(homedir(), '.email-studio'), 'location.json');
function findStudio() {
  if (process.env.EMAIL_STUDIO_DIR) return { dir: resolve(process.env.EMAIL_STUDIO_DIR), from: 'env' };
  try {
    const p = JSON.parse(readFileSync(POINTER, 'utf8'));
    if (p?.studio && existsSync(join(p.studio, 'CLAUDE.md'))) return { dir: resolve(p.studio), from: 'remembered' };
  } catch {}
  const beside = join(ROOT_DIR, 'studio');
  if (existsSync(join(beside, 'CLAUDE.md'))) return { dir: beside, from: 'beside' };
  return { dir: join(homedir(), 'Email Studio', 'studio'), from: 'new' };
}
const FOUND = findStudio();
export const STUDIO_DIR = FOUND.dir;
export const STUDIO_FROM = FOUND.from;
function rememberStudio() {
  if (FOUND.from === 'env') return; // a test or a one-off run: don't change what the person's app remembers
  try {
    mkdirSync(dirname(POINTER), { recursive: true });
    writeFileSync(POINTER, JSON.stringify({ studio: STUDIO_DIR, app: ROOT_DIR, version: VERSION_NOW(), at: new Date().toISOString() }, null, 2) + '\n');
  } catch {}
}
const VERSION_NOW = () => {
  try {
    return readFileSync(join(APP_DIR, 'VERSION'), 'utf8').trim();
  } catch {
    return '0.0.0';
  }
};
export const DATA_DIR = join(STUDIO_DIR, 'data');
export const LOGS_DIR = join(STUDIO_DIR, 'logs');
export const SECRETS_DIR = join(STUDIO_DIR, 'secrets');
export const BRANDS_DIR = join(STUDIO_DIR, 'brands');
export const VERSION = (() => {
  try {
    return readFileSync(join(APP_DIR, 'VERSION'), 'utf8').trim();
  } catch {
    return '0.0.0';
  }
})();

// the machinery the app refreshes on update; everything else in studio/ belongs to the owner
// CLAUDE.md (the constitution) is product, not owner data: it's refreshed too, and the old copy is archived
const MACHINERY = ['CLAUDE.md', 'tools', 'briefs', join('.claude', 'skills'), join('.claude', 'commands'), 'mcp.json', join('brands', '_TEMPLATE')];

export function ensureStudio() {
  const fresh = !existsSync(join(STUDIO_DIR, 'CLAUDE.md'));
  if (fresh) {
    mkdirSync(STUDIO_DIR, { recursive: true });
    cpSync(TEMPLATE_DIR, STUDIO_DIR, { recursive: true });
  }
  for (const d of [DATA_DIR, LOGS_DIR, SECRETS_DIR, BRANDS_DIR]) mkdirSync(d, { recursive: true });
  try {
    chmodSync(SECRETS_DIR, 0o700);
  } catch {}
  const vfile = join(DATA_DIR, 'studio-version');
  const had = existsSync(vfile) ? readFileSync(vfile, 'utf8').trim() : null;
  if (!fresh && had !== VERSION) upgradeStudio(had || 'unknown');
  writeFileSync(vfile, VERSION + '\n');
  rememberStudio();
  return { fresh, upgradedFrom: !fresh && had !== VERSION ? had : null };
}

// refresh tools + skills from the new version; keep the old copies in archive/
function upgradeStudio(from) {
  const archive = join(STUDIO_DIR, 'archive', `upgrade-from-${from}`);
  for (const rel of MACHINERY) {
    const src = join(TEMPLATE_DIR, rel);
    const dst = join(STUDIO_DIR, rel);
    if (!existsSync(src)) continue;
    if (existsSync(dst)) cpSync(dst, join(archive, rel), { recursive: true });
    cpSync(src, dst, { recursive: true, force: true });
  }
}

export function brandSlugs() {
  if (!existsSync(BRANDS_DIR)) return [];
  return readdirSync(BRANDS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_') && existsSync(join(BRANDS_DIR, d.name, 'brand.json')))
    .map((d) => d.name)
    .sort();
}
