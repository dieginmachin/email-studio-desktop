#!/usr/bin/env node
// Read-only Klaviyo (REST API, the owner's private API key). Free: no AI. The studio never writes to Klaviyo.
//
//   node tools/klaviyo.mjs me            the account the key belongs to
//   node tools/klaviyo.mjs templates     email templates (name, when it changed)
//   node tools/klaviyo.mjs flows         flows (name, status, trigger)
//   node tools/klaviyo.mjs campaigns     email campaigns (name, status, send time)
//
// A read-only key is enough: Klaviyo → Settings → API keys → Create private API key → Read-only access for
// Accounts, Templates, Flows and Campaigns.
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { args, getJson, main, print, token } from './lib.mjs';

// the override exists for the app's self-test (a stand-in server); buyers never set it
const API = process.env.EMAIL_STUDIO_KLAVIYO_API || 'https://a.klaviyo.com/api';
const REVISION = '2024-10-15';

function need(tok) {
  const t = tok ?? token('klaviyo');
  if (!t) throw new Error('No Klaviyo key yet. Add a read-only private API key in Settings → Connections.');
  return t;
}
const kl = (path, tok) => getJson(path.startsWith('http') ? path : `${API}${path}`, { authorization: `Klaviyo-API-Key ${need(tok)}`, revision: REVISION }, { timeoutMs: 45000 });

// every page of a list (Klaviyo pages with links.next), up to a sane cap
async function all(path, tok, { max = 400 } = {}) {
  const out = [];
  let next = path;
  for (let i = 0; next && i < 12 && out.length < max; i++) {
    const r = await kl(next, tok);
    out.push(...(r.data || []));
    next = r.links?.next || null;
  }
  return out.slice(0, max);
}

export async function me(tok) {
  const r = await kl('/accounts/', tok);
  const a = r.data?.[0]?.attributes || {};
  return { name: a.contact_information?.organization_name || a.contact_information?.default_sender_name || 'Klaviyo account', email: a.contact_information?.default_sender_email || null, id: r.data?.[0]?.id || null };
}

export async function templates(tok, { html = true } = {}) {
  const fields = ['name', 'editor_type', 'updated', 'created', ...(html ? ['html'] : [])].join(',');
  const list = await all(`/templates/?fields[template]=${fields}&sort=-updated`, tok);
  return list.map((t) => ({ id: t.id, name: t.attributes?.name || t.id, editor: t.attributes?.editor_type || null, updated: t.attributes?.updated || null, created: t.attributes?.created || null, html: html ? t.attributes?.html || '' : undefined }));
}

export async function flows(tok) {
  const list = await all('/flows/?fields[flow]=name,status,trigger_type,updated', tok);
  return list.map((f) => ({ id: f.id, name: f.attributes?.name || f.id, status: f.attributes?.status || null, trigger: f.attributes?.trigger_type || null, updated: f.attributes?.updated || null }));
}

export async function campaigns(tok) {
  const list = await all(`/campaigns/?filter=${encodeURIComponent("equals(messages.channel,'email')")}&fields[campaign]=name,status,send_time,updated_at&sort=-updated_at`, tok, { max: 200 });
  return list.map((c) => ({ id: c.id, name: c.attributes?.name || c.id, status: c.attributes?.status || null, sent: c.attributes?.send_time || null, updated: c.attributes?.updated_at || null }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(async () => {
    const [cmd] = args()._;
    if (cmd === 'me') return print(await me());
    if (cmd === 'templates') return print(await templates(undefined, { html: false }));
    if (cmd === 'flows') return print(await flows());
    if (cmd === 'campaigns') return print(await campaigns());
    throw new Error('Usage: node tools/klaviyo.mjs me|templates|flows|campaigns');
  });
}
