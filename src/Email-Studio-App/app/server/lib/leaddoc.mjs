// One doc per lead: everything made for a pitch on one page, to open on a call or send.
//
//   1 The brand        logo, colours, type, products with prices, story (its guidelines, read from the website)
//   2 Diagnosis        what we saw and the idea (Claude writes it, from the site and the research)
//   3 References       every picture and link on the lead's board, grouped by where it came from
//   4 Ad concepts      angles with hook, headline and copy, drawn on the brand's own pictures
//   5 Email designs    each email built for the lead (its render, subject, Figma link)
//   6 Presentation     how it was made: the run step by step, then each email's layout source, rows, pictures and claims
//                      with the page each came from; the plan and what is left for the call
//
// Plain code: it reads the card, the board, the emails and the run, and writes brands/<ws>/prospects/<lead>.doc/
// (index.html + img/), a folder that works on its own. Claude's words come in through saveDocParts().
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BRANDS_DIR } from './paths.mjs';
import { readJson, writeJson } from './store.mjs';
import { KINDS, REFERENCE_KINDS, getBoard, sourcesOf } from './inspo.mjs';

const okSlug = (s) => /^[a-z0-9-]{1,60}$/.test(String(s || ''));
const cardFile = (ws, lead) => { if (!okSlug(ws) || !okSlug(lead)) throw new Error('Bad lead.'); return join(BRANDS_DIR, ws, 'prospects', `${lead}.json`); };
export const docDir = (ws, lead) => { if (!okSlug(ws) || !okSlug(lead)) throw new Error('Bad lead.'); return join(BRANDS_DIR, ws, 'prospects', `${lead}.doc`); };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const link = (u, t) => (u && /^https?:\/\//.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t || host(u) || u)} ↗</a>` : '');

// ---- Claude's parts: diagnosis, ad concepts, the pitch, the plan -----------------------------------------------------------------
const PARTS = ['diagnosis', 'ads', 'pitch', 'plan', 'next', 'contact', 'cta', 'lang'];
export function saveDocParts(ws, lead, body = {}) {
  const f = cardFile(ws, lead);
  const c = readJson(f, null);
  if (!c) throw new Error(`No brand card for "${lead}" in ${ws}.`);
  const doc = { ...(c.doc || {}) };
  for (const k of PARTS) if (body[k] != null) doc[k] = body[k];
  if (doc.ads && !Array.isArray(doc.ads)) throw new Error('"ads" is a list of concepts.');
  doc.at = new Date().toISOString();
  c.doc = doc;
  writeJson(f, c);
  return { ok: true, saved: PARTS.filter((k) => body[k] != null) };
}

// ---- the lead's emails: the briefs filed under its name and what was built from them ------------------------------------------
export function leadEmails(ws, c) {
  const briefs = readJson(join(BRANDS_DIR, ws, 'briefs-by-hand.json'), []) || [];
  const dir = join(BRANDS_DIR, ws, 'emails');
  const ids = new Set(briefs.filter((b) => String(b.name || '').includes(`"${c.name}"`)).map((b) => b.id));
  if (existsSync(dir)) for (const id of readdirSync(dir)) if (readJson(join(dir, id, 'status.json'), null)?.prospect?.slug === c.slug) ids.add(id);
  return [...ids].map((id) => {
    const b = briefs.find((x) => x.id === id) || {};
    const st = readJson(join(dir, id, 'status.json'), null) || {};
    const build = readJson(join(dir, id, 'build.json'), null) || {};
    const rd = join(dir, id, 'renders');
    const renders = existsSync(rd) ? readdirSync(rd).filter((f) => /^v\d+@2x\.(jpe?g|png)$/.test(f)).sort((a, z) => Number(a.match(/\d+/)[0]) - Number(z.match(/\d+/)[0])) : [];
    const notes = String(b.notes || '');
    return {
      id, name: b.name || st.title || id, state: st.state || (renders.length ? 'built' : 'brief'),
      subject: (notes.match(/^Subject:\s*(.+)$/m) || [])[1] || null, preview: (notes.match(/^Preview(?: text)?:\s*(.+)$/mi) || [])[1] || null,
      goal: (notes.match(/^Goal:\s*(.+)$/m) || [])[1] || null,
      render: renders.length ? join(rd, renders[renders.length - 1]) : null, version: renders.length || null,
      figma: build.figmaUrl || null, built: !!build.rows,
    };
  });
}

// ---- words ----------------------------------------------------------------------------------------------------------------------
const T = {
  es: { kick: 'Propuesta de email', by: 'preparada por', brand: 'La marca', diag: 'Lo que vimos', refs: 'Referencias', ads: 'Conceptos de anuncios', emails: 'Diseños de email', pres: 'Presentación', how: 'Cómo se hizo', plan: 'El plan', next: 'Para la llamada', colours: 'Colores', type: 'Tipografía', products: 'Productos y precios', story: 'La historia', voice: 'Cómo habla', offers: 'Ofertas en el sitio', from: 'Fuente', layout: 'Estructura tomada de', rows: 'Filas', pictures: 'Fotos', claims: 'Precios y datos', none: 'Todavía no hay', building: 'En construcción', subject: 'Asunto', preview: 'Vista previa', angle: 'Ángulo', why: 'Por qué', open: 'Abrir en Figma', refsNote: 'Solo inspiración: nunca aparecen en los correos.', ownNote: 'Fotos de la marca: las que pueden usar los correos.', step: 'Paso', who: { app: 'La app', you: 'Tú', claude: 'Claude' }, was: 'antes', captured: 'Leído en el navegador (el sitio bloquea lectores automáticos).', toc: 'Contenido', made: 'Hecho el' },
  en: { kick: 'Email proposal', by: 'prepared by', brand: 'The brand', diag: 'What we saw', refs: 'References', ads: 'Ad concepts', emails: 'Email designs', pres: 'Presentation', how: 'How it was made', plan: 'The plan', next: 'For the call', colours: 'Colours', type: 'Type', products: 'Products and prices', story: 'The story', voice: 'How it talks', offers: 'Offers on the site', from: 'Source', layout: 'Layout borrowed from', rows: 'Rows', pictures: 'Pictures', claims: 'Prices and facts', none: 'Nothing yet', building: 'Being built', subject: 'Subject', preview: 'Preview', angle: 'Angle', why: 'Why', open: 'Open in Figma', refsNote: 'Inspiration only: never shown in the emails.', ownNote: 'The brand’s own pictures: the ones the emails may use.', step: 'Step', who: { app: 'The app', you: 'You', claude: 'Claude' }, was: 'was', captured: 'Read in the browser (the site blocks automated readers).', toc: 'Contents', made: 'Made' },
};

// ---- the page ---------------------------------------------------------------------------------------------------------------------
export function buildLeadDoc(ws, lead, { run = null, studio = 'Emaily' } = {}) {
  const c = readJson(cardFile(ws, lead), null);
  if (!c) throw new Error(`No brand card for "${lead}" in ${ws}.`);
  const d = c.doc || {};
  const lang = String(d.lang || c.language?.code || 'en').slice(0, 2) === 'es' ? 'es' : 'en';
  const t = T[lang];
  const out = docDir(ws, lead);
  rmSync(join(out, 'img'), { recursive: true, force: true });
  mkdirSync(join(out, 'img'), { recursive: true });
  const keep = (src, name) => { if (!src || !existsSync(src)) return null; const n = name.replace(/[^\w.-]+/g, '_'); copyFileSync(src, join(out, 'img', n)); return `img/${n}`; };

  const board = getBoard(ws, lead);
  const bfile = (x) => (x.file ? keep(join(board.folder, x.file), `b-${x.file}`) : null);
  const items = board.items.map((x) => ({ ...x, img: bfile(x) }));
  const byId = Object.fromEntries(items.map((x) => [x.id, x]));
  const logo = items.find((x) => x.kind === 'logo' && x.img);
  const cols = (c.colours || []).map((x) => x.value).filter((v) => /^#[0-9a-f]{6}$/i.test(v));
  const lum = (h) => { const n = parseInt(h.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
  const ink = cols.find((v) => lum(v) < 0.2) || '#111111';
  const accent = cols.find((v) => { const n = parseInt(v.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255; return Math.max(r, g, b) - Math.min(r, g, b) > 90; }) || '#f5c400';
  const font = String(c.headingFont || c.fonts?.[0]?.value || '').replace(/[^\w \-]/g, '').trim();
  const emails = leadEmails(ws, c).map((e) => ({ ...e, img: e.render ? keep(e.render, `email-${e.id}-v${e.version}.jpg`) : null, src: e.built ? sourcesOf(ws, e.id) : null }));

  // 1 the brand
  const prods = (c.products || []).slice(0, 12).map((p) => {
    const pic = items.find((x) => x.kind === 'product' && x.page === p.url && x.img);
    return `<li class="prod">${pic ? `<img src="${pic.img}" alt="">` : '<span class="ph"></span>'}<b>${esc(p.name)}</b><span class="price">${esc(p.price || '')}${p.was ? ` <s>${esc(p.was)}</s>` : ''}</span>${link(p.url, host(p.url))}</li>`;
  }).join('');
  const brandSec = `
<section id="brand"><h2><span>1</span>${t.brand}</h2>
  ${c.captured ? `<p class="note">${t.captured}</p>` : ''}
  <div class="g2">
    <div class="card"><h3>${t.colours}</h3><ul class="sw">${cols.slice(0, 8).map((v) => `<li><i style="background:${v}"></i><code>${v}</code></li>`).join('')}</ul>
      <h3>${t.type}</h3><ul class="ty">${(c.fonts || []).slice(0, 4).map((f) => `<li style="font-family:'${esc(f.value)}',system-ui">${esc(f.value)} · Aa Bb 123</li>`).join('')}</ul></div>
    <div class="card"><h3>${t.story}</h3><p>${esc((c.about?.text || c.description || '').slice(0, 900)).replace(/\n/g, '<br>')}</p>${c.about?.url ? `<p class="src">${t.from}: ${link(c.about.url)}</p>` : ''}
      ${c.says?.length ? `<h3>${t.voice}</h3><ul class="says">${c.says.slice(0, 5).map((s) => `<li>“${esc(s)}”</li>`).join('')}</ul>` : ''}
      ${c.offers?.length ? `<h3>${t.offers}</h3><ul class="says">${c.offers.slice(0, 5).map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}</div>
  </div>
  <h3>${t.products}</h3><ul class="prods">${prods || `<li class="empty">${t.none}</li>`}</ul>
  <p class="src">${t.from}: ${link(c.website)} · ${esc(c.sources?.products || '')}</p>
</section>`;

  // 2 diagnosis
  const dg = d.diagnosis || {};
  const diagSec = dg.headline || dg.findings ? `
<section id="diag"><h2><span>2</span>${t.diag}</h2>
  ${dg.eyebrow ? `<p class="eye">${esc(dg.eyebrow)}</p>` : ''}<p class="big">${esc(dg.headline || '')}</p>
  <ul class="finds">${(dg.findings || []).map((f) => `<li><b>${esc(f.t)}</b><p>${esc(f.s)}</p>${f.source ? `<p class="src">${link(f.source)}</p>` : ''}</li>`).join('')}</ul>
  ${dg.idea ? `<div class="idea"><b>${esc(dg.idea.title)}</b><p>${esc(dg.idea.body)}</p></div>` : ''}
</section>` : '';

  // 3 references, by where they came from
  const groups = Object.keys(KINDS).map((k) => [k, items.filter((x) => x.kind === k)]).filter(([, l]) => l.length);
  const tile = (x) => `<li class="ref${x.img ? '' : ' lk'}">${x.img ? `<a href="${x.page && /^https?:/.test(x.page) ? esc(x.page) : x.img}" target="_blank" rel="noopener"><img src="${x.img}" alt="" loading="lazy"></a>` : `<a class="lkc" href="${esc(x.page || '#')}" target="_blank" rel="noopener">${esc(host(x.page) || 'link')}</a>`}<b>${esc(x.title || x.label)}</b><span class="src">${x.page ? link(x.page) : esc(x.by && x.by !== 'studio' ? x.by : x.label)}</span>${x.note && !/^Saved in your browser|^Link only/.test(x.note) ? `<p class="why">${esc(x.note)}</p>` : ''}</li>`;
  const own = groups.filter(([k]) => !REFERENCE_KINDS.has(k)), refs = groups.filter(([k]) => REFERENCE_KINDS.has(k));
  const refSec = `
<section id="refs"><h2><span>3</span>${t.refs}</h2>
  ${own.length ? `<p class="note">${t.ownNote}</p>${own.map(([k, l]) => `<h3>${esc(KINDS[k])} <small>${l.length}</small></h3><ul class="refs">${l.map(tile).join('')}</ul>`).join('')}` : ''}
  ${refs.length ? `<p class="note">${t.refsNote}</p>${refs.map(([k, l]) => `<h3>${esc(KINDS[k])} <small>${l.length}</small></h3><ul class="refs">${l.map(tile).join('')}</ul>`).join('')}` : ''}
  ${groups.length ? '' : `<p class="empty">${t.none}</p>`}
</section>`;

  // 4 ad concepts, drawn on the brand's pictures
  const ads = Array.isArray(d.ads) ? d.ads : [];
  const adSec = `
<section id="ads"><h2><span>4</span>${t.ads}</h2>
  ${ads.length ? `<ul class="ads">${ads.map((a) => {
    const pic = byId[a.picture]?.img || items.find((x) => x.img && ['product', 'site', 'social', 'upload'].includes(x.kind))?.img;
    return `<li class="ad"><div class="frame f${a.format === '1:1' ? 'sq' : 'tall'}"${pic ? ` style="background-image:url('${pic}')"` : ''}>${logo ? `<img class="lg" src="${logo.img}" alt="">` : ''}<div class="ov"><p class="hk">${esc(a.hook || '')}</p><p class="hl">${esc(a.headline || '')}</p><span class="pill">${esc(a.cta || '')}</span></div></div>
      <div class="adt"><span class="eye">${t.angle}: ${esc(a.angle || '')}</span><p>${esc(a.body || '')}</p>${a.why ? `<p class="why"><b>${t.why}:</b> ${esc(a.why)}</p>` : ''}<p class="src">${esc(a.format || '9:16')}${byId[a.picture]?.page ? ` · ${link(byId[a.picture].page)}` : ''}</p></div></li>`;
  }).join('')}</ul>` : `<p class="empty">${t.none}</p>`}
</section>`;

  // 5 email designs
  const emSec = `
<section id="emails"><h2><span>5</span>${t.emails}</h2>
  ${emails.length ? `<ul class="ems">${emails.map((e) => `<li class="em">${e.img ? `<img src="${e.img}" alt="">` : `<div class="ph tall">${t.building}</div>`}<div><b>${esc(e.name.replace(/^Prospects - "[^"]+"\s*/, ''))}</b>${e.subject ? `<p><span class="eye">${t.subject}</span> ${esc(e.subject)}</p>` : ''}${e.preview ? `<p><span class="eye">${t.preview}</span> ${esc(e.preview)}</p>` : ''}${e.goal ? `<p class="why">${esc(e.goal)}</p>` : ''}${e.figma ? `<p>${link(e.figma, t.open)}</p>` : ''}</div></li>`).join('')}</ul>` : `<p class="empty">${t.none}</p>`}
</section>`;

  // 6 presentation: the story of the run, how each email was made, the plan
  const steps = run?.steps || [];
  const howEmail = emails.filter((e) => e.src?.built).map((e) => {
    const s = e.src;
    const ins = s.inspiration.map((x) => { const th = x.thumb ? keep(join(BRANDS_DIR, x.thumb.replace(/^\/thumbs\//, '').split('/')[0], 'thumbs', x.thumb.split('/').pop()), `lay-${x.thumb.split('/').pop()}`) : null; return `<li>${th ? `<img src="${th}" alt="">` : '<span class="ph sm"></span>'}<div><b>${x.what === 'Layout' ? t.layout : t.rows}: ${esc(x.brand || '')}</b><p>${esc(x.name || '')}</p>${x.why ? `<p class="why">${esc(x.why)}</p>` : ''}${x.rows?.length ? `<p class="src">${esc(x.rows.join(', '))}</p>` : ''}</div></li>`; }).join('');
    const pics = s.pictures.map((p) => `<li><b>${esc(p.where)}</b> ${p.page ? link(p.page) : ''}<p class="src">${esc(p.used.join(', ') || '—')}</p></li>`).join('');
    const claims = s.claims.slice(0, 10).map((x) => `<li>${esc(x.text)} ${x.page ? link(x.page) : ''}</li>`).join('');
    return `<div class="card how"><h3>${esc(e.name.replace(/^Prospects - "[^"]+"\s*/, ''))}</h3><ul class="ins">${ins}</ul>
      ${s.rows.length ? `<h4>${t.rows}</h4><ol class="rows">${s.rows.map((r) => `<li><b>${esc(r.name)}</b>${r.from ? ` · ${esc(r.from)}` : ''}${r.how ? ` <span class="src">${esc(r.how)}</span>` : ''}</li>`).join('')}</ol>` : ''}
      ${pics ? `<h4>${t.pictures}</h4><ul class="pl">${pics}</ul>` : ''}${claims ? `<h4>${t.claims}</h4><ul class="pl">${claims}</ul>` : ''}${s.copy ? `<p class="src">${esc(s.copy.text)}</p>` : ''}</div>`;
  }).join('');
  const pitch = d.pitch || {};
  const plan = d.plan || {};
  const presSec = `
<section id="pres"><h2><span>6</span>${t.pres}</h2>
  ${pitch.title ? `<p class="big">${esc(pitch.title)}</p>` : ''}${pitch.intro ? `<p>${esc(pitch.intro)}</p>` : ''}
  ${pitch.points?.length ? `<ul class="finds">${pitch.points.map((p) => `<li><b>${esc(p.t || p)}</b>${p.s ? `<p>${esc(p.s)}</p>` : ''}</li>`).join('')}</ul>` : ''}
  <h3>${t.how}</h3>
  ${steps.length ? `<ol class="tl">${steps.map((s, i) => `<li class="s-${esc(s.state)}"><span class="who w-${esc(s.who)}">${esc(t.who[s.who] || s.who)}</span><b>${esc(s.label)}</b>${s.note ? `<p class="src">${esc(s.note)}</p>` : ''}</li>`).join('')}</ol>` : ''}
  ${howEmail}
  ${plan.months?.length ? `<h3>${esc(plan.title || t.plan)}</h3><ul class="months">${plan.months.map((m) => `<li><b>${esc(m.name)}</b><ul>${(m.items || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></li>`).join('')}</ul>` : ''}
  ${d.next?.length ? `<h3>${t.next}</h3><ul class="next">${d.next.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
  ${d.cta?.url ? `<p class="ctaw"><a class="cta" href="${esc(d.cta.url)}" target="_blank" rel="noopener">${esc(d.cta.label || 'Book a call')}</a></p>` : ''}
</section>`;

  const title = `${c.name} · ${t.kick}`;
  const html = `<!DOCTYPE html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
${font ? `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(font)}:wght@400;700;900&display=swap">` : ''}
<style>
:root{--ink:${ink};--acc:${accent};--bone:#f6f4ef;--line:#e4e0d8;--mut:#6d6a64;--hf:${font ? `'${font}',` : ''}system-ui,sans-serif}
*{box-sizing:border-box}body{margin:0;font:16px/1.55 system-ui,-apple-system,'Segoe UI',sans-serif;color:#1b1b1b;background:var(--bone)}
a{color:inherit}img{display:block;max-width:100%}
.cover{background:var(--ink);color:#fff;padding:72px 6vw 56px;position:relative;overflow:hidden}
.cover:after{content:"";position:absolute;right:-8vw;top:-8vw;width:38vw;height:38vw;border-radius:50%;background:var(--acc);opacity:.95}
.cover .lg{height:56px;width:auto;margin-bottom:40px;position:relative;z-index:1}
.cover h1{font:900 clamp(40px,7vw,92px)/.95 var(--hf);margin:0 0 18px;text-transform:uppercase;letter-spacing:-.01em;position:relative;z-index:1;max-width:14ch}
.cover p{margin:0;opacity:.8;position:relative;z-index:1}.cover .k{color:var(--acc);font-weight:700;letter-spacing:.12em;text-transform:uppercase;font-size:13px;margin-bottom:10px;opacity:1}
nav.toc{position:sticky;top:0;z-index:5;background:#fff;border-bottom:1px solid var(--line);display:flex;gap:4px;padding:8px 6vw;overflow-x:auto}
nav.toc a{text-decoration:none;font-size:14px;padding:6px 12px;border-radius:999px;white-space:nowrap}nav.toc a:hover{background:var(--bone)}
main{max-width:1180px;margin:0 auto;padding:0 6vw 80px}
section{padding:64px 0 8px;border-bottom:1px solid var(--line)}
h2{font:900 clamp(30px,4vw,46px)/1 var(--hf);text-transform:uppercase;margin:0 0 24px;display:flex;align-items:center;gap:14px}
h2 span{background:var(--acc);color:var(--ink);font-size:.55em;width:1.7em;height:1.7em;display:grid;place-items:center;border-radius:50%}
h3{font:800 18px/1.2 var(--hf);margin:28px 0 12px;text-transform:uppercase;letter-spacing:.02em}h3 small{color:var(--mut);font-weight:500}
h4{margin:16px 0 6px;font-size:14px;text-transform:uppercase;letter-spacing:.06em;color:var(--mut)}
.g2{display:grid;grid-template-columns:1fr 1fr;gap:20px}@media(max-width:800px){.g2{grid-template-columns:1fr}}
.card{background:#fff;border:1px solid var(--line);border-radius:16px;padding:22px}.card h3:first-child{margin-top:0}
.sw{list-style:none;padding:0;margin:0;display:flex;flex-wrap:wrap;gap:10px}.sw li{display:flex;flex-direction:column;gap:4px;font-size:12px}.sw i{width:64px;height:64px;border-radius:12px;border:1px solid var(--line)}
.ty{list-style:none;padding:0;margin:0}.ty li{font-size:22px;padding:4px 0}
.says{padding-left:18px;margin:0}.says li{margin:4px 0}
.prods{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:14px}
.prod{background:#fff;border:1px solid var(--line);border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:4px;font-size:14px}
.prod img,.prod .ph{aspect-ratio:1;object-fit:contain;width:100%;background:#fafafa;border-radius:10px}.price{font-weight:800;font-size:16px}.price s{color:var(--mut);font-weight:400;font-size:13px}
.src,.note{color:var(--mut);font-size:13px}.note{margin:-6px 0 12px}.why{font-size:14px;color:#444}
.eye{display:inline-block;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--mut);font-weight:700}
.big{font:800 clamp(22px,2.6vw,32px)/1.2 var(--hf);margin:6px 0 20px;max-width:30ch}
.finds{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px}.finds li{background:#fff;border:1px solid var(--line);border-radius:14px;padding:18px}.finds p{margin:6px 0 0}
.idea{background:var(--ink);color:#fff;border-radius:16px;padding:24px;margin:16px 0}.idea b{color:var(--acc);font:800 20px var(--hf);text-transform:uppercase}
.refs{list-style:none;padding:0;columns:4 220px;column-gap:14px}.ref{break-inside:avoid;background:#fff;border:1px solid var(--line);border-radius:14px;padding:10px;margin:0 0 14px;font-size:13px;display:flex;flex-direction:column;gap:4px}
.ref img{border-radius:8px;width:100%}.lkc{display:grid;place-items:center;height:90px;border-radius:8px;background:var(--bone);text-decoration:none;font-weight:700}
.ads{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:22px}
.frame{position:relative;border-radius:18px;overflow:hidden;background:var(--ink) center/cover no-repeat}.ftall{aspect-ratio:9/16}.fsq{aspect-ratio:1}
.frame .lg{position:absolute;top:16px;left:16px;height:28px;width:auto}
.ov{position:absolute;inset:auto 0 0 0;padding:70px 18px 20px;background:linear-gradient(transparent,rgba(0,0,0,.85));color:#fff}
.hk{margin:0;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:var(--acc);font-weight:800}.hl{margin:6px 0 14px;font:900 28px/1 var(--hf);text-transform:uppercase}
.pill{display:inline-block;background:var(--acc);color:var(--ink);font-weight:800;padding:9px 16px;border-radius:999px;font-size:14px}
.adt p{margin:6px 0}
.ems{list-style:none;padding:0;display:grid;gap:28px}.em{display:grid;grid-template-columns:minmax(260px,420px) 1fr;gap:28px;align-items:start}@media(max-width:800px){.em{grid-template-columns:1fr}}
.em img{border-radius:12px;box-shadow:0 10px 40px rgba(0,0,0,.12)}.ph{display:grid;place-items:center;background:#eee;border-radius:12px;color:var(--mut)}.ph.tall{aspect-ratio:3/5}.ph.sm{width:72px;height:96px}
.tl{list-style:none;padding:0;counter-reset:s}.tl li{position:relative;padding:10px 0 10px 120px;border-left:2px solid var(--line);margin-left:8px}
.tl .who{position:absolute;left:16px;top:12px;font-size:11px;font-weight:800;text-transform:uppercase;padding:3px 8px;border-radius:999px;background:var(--bone)}.tl .w-claude{background:#efe6ff}.tl .w-you{background:var(--acc)}
.tl .s-skipped{opacity:.5}.how{margin:16px 0}.ins{list-style:none;padding:0;display:grid;gap:12px}.ins li{display:flex;gap:14px}.ins img{width:96px;border-radius:8px;border:1px solid var(--line)}
.rows{margin:0;padding-left:20px;font-size:14px}.pl{padding-left:18px;font-size:14px}
.months{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px}.months>li{background:#fff;border:1px solid var(--line);border-radius:14px;padding:18px}
.next{columns:2 260px}.ctaw{margin:36px 0}.cta{background:var(--ink);color:#fff;text-decoration:none;padding:16px 28px;border-radius:999px;font-weight:800;display:inline-block}
.empty{color:var(--mut)}footer{color:var(--mut);font-size:13px;text-align:center;padding:30px}
</style></head><body>
<header class="cover">${logo ? `<img class="lg" src="${logo.img}" alt="${esc(c.name)}">` : ''}<p class="k">${t.kick}</p><h1>${esc(c.name)}</h1><p>${esc(host(c.website))} · ${t.by} ${esc(studio)}${d.contact?.name ? ` · ${esc(d.contact.name)}` : ''}</p></header>
<nav class="toc" aria-label="${t.toc}"><a href="#brand">1 ${t.brand}</a>${diagSec ? `<a href="#diag">2 ${t.diag}</a>` : ''}<a href="#refs">3 ${t.refs}</a><a href="#ads">4 ${t.ads}</a><a href="#emails">5 ${t.emails}</a><a href="#pres">6 ${t.pres}</a></nav>
<main>${brandSec}${diagSec}${refSec}${adSec}${emSec}${presSec}</main>
<footer>${t.made} ${new Date().toISOString().slice(0, 10)} · ${esc(studio)}</footer>
</body></html>`;
  writeFileSync(join(out, 'index.html'), html);
  writeJson(join(out, 'doc.json'), { at: new Date().toISOString(), lang, emails: emails.map((e) => ({ id: e.id, name: e.name, built: e.built, render: !!e.img })), pictures: items.length, ads: ads.length, run: run?.id || null });
  return { ok: true, folder: out, url: `/lead-doc/${ws}/${lead}/`, emails: emails.length, built: emails.filter((e) => e.img).length, pictures: items.length, ads: ads.length };
}
export const docState = (ws, lead) => { try { return readJson(join(docDir(ws, lead), 'doc.json'), null); } catch { return null; } };
