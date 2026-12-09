// Shared helpers for the studio tools. Plain Node (22+), no dependencies.
// The tools read connection tokens from secrets/connections.json themselves and never print them,
// so agents can use the connections without ever seeing a token.
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, renameSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const STUDIO = process.env.EMAIL_STUDIO_DIR ? resolve(process.env.EMAIL_STUDIO_DIR) : resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const BRANDS = join(STUDIO, 'brands');
export const SECRETS = join(STUDIO, 'secrets', 'connections.json');

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

// atomic write: a crash never leaves half a JSON file behind
export function writeJson(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  renameSync(tmp, file);
}

export function secrets() {
  return readJson(SECRETS, {}) || {};
}

export function token(name) {
  const t = secrets()?.[name]?.token;
  return typeof t === 'string' && t.trim() ? t.trim() : null;
}

export function listBrands() {
  if (!existsSync(BRANDS)) return [];
  return readdirSync(BRANDS, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_') && existsSync(join(BRANDS, d.name, 'brand.json')))
    .map((d) => d.name);
}

export function brand(slug) {
  if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error(`Not a brand name: "${slug}". Brands: ${listBrands().join(', ') || 'none yet'}`);
  const b = readJson(join(BRANDS, slug, 'brand.json'));
  if (!b) throw new Error(`No brand "${slug}" (expected brands/${slug}/brand.json). Brands: ${listBrands().join(', ') || 'none yet'}`);
  return b;
}

export const brandDir = (slug) => join(BRANDS, slug);

// Monday of the week that contains `d` (local time), as YYYY-MM-DD
export function mondayOf(d = new Date()) {
  const x = new Date(d);
  x.setHours(12, 0, 0, 0);
  const day = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - day);
  return ymd(x);
}
export function ymd(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}
export function addDays(dateStr, n) {
  const x = new Date(`${dateStr}T12:00:00`);
  x.setDate(x.getDate() + n);
  return ymd(x);
}

// --flag value / --flag=value / positional
export function args(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      if (v !== undefined) out[k] = v;
      else if (argv[i + 1] && !argv[i + 1].startsWith('--')) out[k] = argv[++i];
      else out[k] = true;
    } else out._.push(a);
  }
  return out;
}

// fetch with a timeout and one retry on 429/5xx; never puts the token in an error message.
// body: POST it as JSON (Monday's GraphQL API, which is read-only here like every other call)
export async function getJson(url, headers = {}, { timeoutMs = 20000, retries = 2, body } = {}) {
  for (let attempt = 0; ; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(url, body === undefined ? { headers: { accept: 'application/json', ...headers }, signal: ctl.signal } : { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctl.signal });
      // a long Retry-After is a plan limit (Figma's Starter plan locks heavy reads for days): say so instead of waiting
      if (res.status === 429 && Number(res.headers.get('retry-after')) > 120) {
        const days = Math.round(Number(res.headers.get('retry-after')) / 8640) / 10;
        const tier = res.headers.get('x-figma-plan-tier');
        throw new Error(`Rate limit: ${tier ? `this file is on Figma’s ${tier} plan, which` : 'the service'} blocks these reads for about ${days} days. Move the file into a paid team (or duplicate it there) and paste that link.`);
      }
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        const wait = Number(res.headers.get('retry-after')) * 1000 || 1500 * (attempt + 1);
        await new Promise((r) => setTimeout(r, Math.min(wait, 15000)));
        continue;
      }
      const text = await res.text();
      let out;
      try {
        out = JSON.parse(text);
      } catch {
        out = text;
      }
      if (!res.ok) {
        const msg = (out && (out.errors?.[0]?.message || out.error_message || out.err || out.message || out.error)) || `HTTP ${res.status}`;
        const e = new Error(`${new URL(url).host}: ${msg}`);
        e.status = res.status;
        throw e;
      }
      return out;
    } catch (e) {
      if (e.name === 'AbortError') throw new Error(`${new URL(url).host}: no answer after ${timeoutMs / 1000}s`);
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
}

export function print(data) {
  process.stdout.write((typeof data === 'string' ? data : JSON.stringify(data, null, 2)) + '\n');
}

export async function main(fn) {
  try {
    await fn();
  } catch (e) {
    process.stderr.write(`✗ ${e.message}\n`);
    process.exit(1);
  }
}
