// Reads a brief (a task's text) into slots and decides its readiness, with no AI.
// The agents refine this in the week plan; the app uses it to know when a brief is worth an AI run.

// "Label: value" on one line, or the label alone on its line (form answers, "**Subject**") with the value on the next.
// A language or A/B tag after the label is allowed: "SL EN:", "Subject A:", "PT (FR):".
const TAG = '(?:\\s*(?:\\(?\\s*(?:EN|FR|NL|DE|ES|DA|IT|PT|SV|NO|A|B|1|2)\\s*\\)?))?';
const LINE = (label) => new RegExp(`^\\s*(?:[-*•]\\s+)?(?:\\*\\*|#+\\s*)?${label}${TAG}\\s*(?:\\*\\*)?\\s*[:\\-–—]\\s*(?:\\*\\*\\s*)?(\\S.*)$`, 'im');
const NEXT = (label) => new RegExp(`^\\s*(?:\\*\\*|#+\\s*)?${label}${TAG}\\s*(?:\\*\\*)?\\s*[:?]*\\s*(?:\\*\\*)?\\s*\\n+\\s*(?![-|#]{2})(\\S.*)$`, 'im');
const SUBJECT = '(?:subject(?:\\s*line)?|SL|(?:l[ií]nea\\s+de\\s+)?asunto|onderwerp(?:regel)?|emne(?:linje)?|betreff(?:zeile)?|objet)';
const PREVIEW = '(?:preview(?:\\s*text)?|preheader|pre-header|PT|texto\\s+de\\s+(?:preview|vista\\s+previa)|voorbeeldtekst|preview-tekst|forh[aå]ndsvisning(?:stekst)?|vorschautext|texte\\s+d[’\']aper[çc]u)';
const SEND = '(?:send\\s*date|send\\s*on|send\\s*timing|send|sending\\s*date|when\\s+would\\s+you\\s+like\\s+to\\s+send\\s+this\\s+campaign\\??|fecha\\s+de\\s+env[ií]o|verzend(?:datum|moment)|verzenden\\s+op|udsendelse(?:sdato)?|sendedato|versanddatum|date\\s+d[’\']envoi)';
const RX = {
  subject: LINE(SUBJECT),
  subjectNext: NEXT(SUBJECT),
  preview: LINE(PREVIEW),
  previewNext: NEXT(PREVIEW),
  cta: LINE('(?:cta|button|bot[oó]n|knop)(?:\\s*(?:label|text|texto|tekst))?'),
  sender: LINE('(?:sender(?:\\s*name)?|from\\s*name|afzender(?:\\s*naam)?|remitente|afsender)'),
  audience: LINE('(?:audience|segment(?:s)?|send\\s*to|lists?(?:\\s+and\\s+segments)?|included\\s+lists?(?:\\s+and\\s+segments)?|doelgroep|p[uú]blico)'),
  goal: LINE('(?:goal|objective|email\\s+objective|campaign\\s+goal|doel|objetivo)'),
  offer: LINE('(?:offer|discount(?:\\s*code)?|code|promo(?:\\s*code)?|kortingscode|c[oó]digo(?:\\s+de\\s+descuento)?|rabatkode)'),
  language: LINE('(?:language|taal|idioma|sprog|langue)'),
  templateLine: LINE('(?:template|precedent|layout)'),
  template: /\b(?:use|reuse|duplicate|same(?:\s+layout)?\s+as|layout\s+like|based\s+on)\s+(?:the\s+)?(?:template|email|layout)?\s*[:\-–]?\s*["“]?([^\n"”]{3,80})/i,
  lastYear: /\b(?:last\s+year'?s|same\s+as\s+(?:20\d\d|last\s+year))/i,
  sale: /\b(?:black\s*friday|cyber\s*monday|bfcm|sale|% ?off|\d+\s?%|early\s+access|clearance|final\s+hours?)\b/i,
  letter: /\b(?:founder|letter|note\s+from|a\s+message\s+from|signed?)\b/i,
  grid: /\b(?:grid|tiles?)\b/i,
  store: /\+\s*store\b|\bstore\s+version\b/i,
  url: /https?:\/\/[^\s)>\]"']+/g,
  // the send date the brief states (a form field "When would you like to send this campaign?", "Send date:", "Fecha de envío:",
  // "Verzenddatum:"), on the label's line or the next one
  send: LINE(SEND),
  sendNext: NEXT(SEND),
  channel: /\b(?:whats\s?app|sms|text\s+message)\b/i,
};
// a template name ends where the instructions start: "261030 (NW) Pullovers, except the hero…" → "261030 (NW) Pullovers"
function templateName(raw) {
  if (!raw) return null;
  const name = raw.split(/,\s|;\s|\.\s|\.$|\s+(?:except|but|and\s+use|with\s+the|using)\b/i)[0].trim();
  // a design note or a sentence ("logo placement from the 2025 email") is not a template's name; "(EN)" is a language
  if (/design\s*note|image|photo|foto|\[|\]\(/i.test(name) || (/^[a-z]/.test(name) && !/^\d{6}/.test(name))) return null;
  if (/\((?:EN|FR|NL|DE|ES|DA|IT|PT|SV|NO|UK|US|USA)\)/.test(name) && !/\d{6}/.test(name)) return null;
  // only something that looks like a named email: a date code, a brand code in brackets, or Title Case words
  return name.length >= 3 && (/\d{4,}|\([A-Z0-9]{1,6}\)/.test(name) || /^(?:[A-Z0-9][\w'’&-]*\s*){1,8}$/.test(name)) ? name : null;
}

// letters-only boundaries: file names like "gemini_generated_hero.png" use _ and - between words
const AI_IMAGE = /(?<![a-z])(?:gemini|midjourney|dall[-·_\s]?e|firefly|ai[-_\s]?generated|generated[-_\s]image|stable[-_\s]?diffusion|flux)(?![a-z])/i;
// "imagen" is Google's model, but also Spanish for "image" ("Imagen hero"): only in a file name, next to google or generated
const IMAGEN_FILE = (name) => /(?<![a-z])imagen(?![a-z])/i.test(name) && /(?<![a-z])(?:google|generated)(?![a-z])/i.test(name);
// month names in the languages briefs come in (English, Dutch, Spanish, French, Danish, German), by their first letters
const MONTH_WORDS = [
  ['jan', 'ene', 'janv', 'jän'],
  ['feb', 'févr', 'fev'],
  ['mar', 'mrt', 'maart', 'mär'],
  ['apr', 'abr', 'avr'],
  ['may', 'mei', 'mai', 'maj'],
  ['jun', 'juin'],
  ['jul', 'juil'],
  ['aug', 'ago', 'août', 'aout'],
  ['sep', 'sept'],
  ['oct', 'okt'],
  ['nov'],
  ['dec', 'dic', 'déc', 'dez'],
];
const MONTH_RX = '(jan(?:uary|uari|vier|uar)?|ene(?:ro)?|f[eé]v(?:rier)?|feb(?:ruary|ruari|rero|ruar)?|m(?:ar(?:ch|zo|s)?|rt|aart|ärz)|a(?:pr(?:il)?|br(?:il)?|vr(?:il)?)|m(?:ay(?:o)?|ei|ai|aj)|ju(?:n(?:e|i|io)?|in)|ju(?:l(?:y|i|io)?|il(?:let)?)|a(?:ug(?:ust(?:us)?)?|go(?:sto)?|o[uû]t)|sep(?:t(?:ember|iembre|embre)?)?|o[ck]t(?:ober|ubre|obre)?|nov(?:ember|iembre|embre)?|d(?:ec(?:ember)?|ic(?:iembre)?|[eé]c(?:embre)?|ez(?:ember)?))\\.?';
const monthOf = (w) => {
  const s = String(w || '').toLowerCase().replace(/\.$/, '');
  if (/^m(?:ay|ei|ai|aj)/.test(s)) return 5;
  if (/^ma(?:r|a)|^mrt|^mär/.test(s)) return 3;
  if (/^jui?l/.test(s)) return 7;
  if (/^ju(?:n|in)/.test(s)) return 6;
  return MONTH_WORDS.findIndex((alts) => alts.some((a) => s.startsWith(a))) + 1;
};
const iso = (y, mo, d) => (mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null);

// Every date in a text, as YYYY-MM-DD. "23/11" is day/month (most briefs are European); "11/23" can only be month/day.
// When both readings are valid ("05/11"), both are returned so the caller can pick the one that fits the board.
export function datesIn(text, year) {
  const out = [];
  const s = String(text || '');
  const re = new RegExp(`\\b(20\\d\\d)-(\\d{1,2})-(\\d{1,2})\\b|\\b${MONTH_RX}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(20\\d\\d))?|\\b(\\d{1,2})(?:st|nd|rd|th|e|er)?\\.?\\s+(?:de\\s+)?${MONTH_RX}(?:\\s+(?:de\\s+)?(20\\d\\d))?|\\b(\\d{1,2})[/.](\\d{1,2})(?:[/.](\\d{2,4}))?\\b`, 'gi');
  let m;
  while ((m = re.exec(s))) {
    if (m[1]) out.push(iso(Number(m[1]), Number(m[2]), Number(m[3])));
    else if (m[4]) out.push(iso(Number(m[6]) || year, monthOf(m[4]), Number(m[5])));
    else if (m[7]) out.push(iso(Number(m[9]) || year, monthOf(m[8]), Number(m[7])));
    else if (m[10]) {
      const a = Number(m[10]);
      const b = Number(m[11]);
      const y = m[12] ? Number(m[12].length === 2 ? `20${m[12]}` : m[12]) : year;
      if (a > 12) out.push(iso(y, b, a));
      else if (b > 12) out.push(iso(y, a, b));
      else if (m[0].includes('/') || (m[10].length === 2 && m[11].length === 2)) out.push(iso(y, b, a), iso(y, a, b)); // "1.5" is a number, not a date
    }
  }
  return [...new Set(out.filter(Boolean))];
}
// the first date (day/month first when ambiguous), unless it's far from the board's date and another reading sits within
// a week of it (a US brief: "11/12" for Nov 12 next to a due date of Nov 10)
function nearest(dates, ref) {
  if (!dates.length) return null;
  if (!ref) return dates[0];
  const r = Date.parse(ref);
  const off = (x) => Math.abs(Date.parse(x) - r) / 86400000;
  if (off(dates[0]) <= 7) return dates[0];
  const close = dates.find((x) => off(x) <= 7);
  return close || dates[0];
}
// a send date in a doc or task name: "Brand - 23/11 - Black Friday", "261123 (NW) Title"
function dateInName(name, year, ref) {
  const s = String(name || '');
  const code = s.match(/(?:^|\s|\))(\d{2})(\d{2})(\d{2})(?=\s|$|\s*\()/);
  if (code) {
    const d = iso(2000 + Number(code[1]), Number(code[2]), Number(code[3]));
    if (d) return d;
  }
  return nearest(datesIn(s, year), ref);
}

// Briefs written as a table ("| Subject | ... |"): each row becomes "Subject: ...", and a <br> inside a cell its own line
// A table with more columns ("Components | Copy (English) | Copy (French)") keeps the first copy column under the plain
// label and each other column as "Label [Copy (French)]: …". Merge tags ({{ first_name|title }}) keep their pipes.
export function untable(text) {
  const PIPE = '\u0000';
  let header = null;
  return String(text || '')
    .replace(/\{\{[^}]*\}\}|\{%[^%]*%\}/g, (tag) => tag.replaceAll('|', PIPE))
    .split('\n')
    .map((line) => {
      if (!/^\s*\|.*\|\s*$/.test(line)) {
        header = null;
        return line.replace(/<br\s*\/?>/gi, '\n');
      }
      const cells = line.trim().slice(1, -1).split('|').map((c) => c.trim());
      if (cells.every((c) => !c || /^:?-{2,}:?$/.test(c))) return ''; // the |---|---| row
      if (!header) {
        header = cells;
        // a header row ("Element | Copy", "Veld | Inhoud", "Onderdeel | Copy") is not part of the brief
        if (cells.length >= 2 && /^(?:element|component(?:s|en)?|onderdeel|veld|field|section|sectie|block|blok|part|campo|secci[oó]n)$/i.test(cells[0])) return '';
      }
      const [label, ...rest] = cells;
      if (rest.filter(Boolean).length > 1 && header && header.length === cells.length) {
        const [first, ...others] = rest;
        const split = (v) => v.split(/<br\s*\/?>/i).map((x) => x.trim()).filter(Boolean);
        const lines = [];
        const p = split(first);
        lines.push(`${label}: ${p[0] || ''}`, ...p.slice(1));
        others.forEach((v, i) => {
          if (!v) return;
          const q = split(v);
          lines.push(`${label} [${header[i + 2] || `column ${i + 3}`}]: ${q[0] || ''}`, ...q.slice(1));
        });
        return lines.join('\n');
      }
      const parts = rest.filter(Boolean).join(' · ').split(/<br\s*\/?>/i).map((x) => x.trim()).filter(Boolean);
      if (!label) return parts.join('\n');
      return [`${label}: ${parts[0] || ''}`, ...parts.slice(1)].join('\n');
    })
    .join('\n')
    .replaceAll(PIPE, '|');
}

// Which links are products. Shopify: /products/<handle>. Any store: a page on the brand's website that isn't the
// home page, a category, search, the cart or account, or a legal/info page.
const SHOPIFY_PRODUCT = /\/products\/[^/?#]+/;
const NOT_PRODUCT_SEGMENT = /^(?:collections?|categor(?:y|ies|ia|ias)|c|departamentos?|search|buscar|busqueda|búsqueda|catalogsearch|cart|carrito|checkout|discount|account|customer|cuenta|mi-cuenta|login|wishlist|pages|policies|legal|blogs?|faqs?|contact(?:o|anos|enos)?|about(?:-us)?|nosotros|(?:privacy|privacidad|terms|terminos|términos|condiciones|aviso|politicas?|políticas?|returns|devoluciones|shipping|envios|envíos|preguntas)(?:[-_].*)?)$/i;
const NOT_A_SITE = /(?:^|\.)(?:figma|clickup|asana|google|googleusercontent|dropbox|wetransfer|notion|loom|canva|instagram|facebook|tiktok|youtube|youtu|pinterest|klaviyo|twitter|x|linkedin|bit|drive)\.[a-z.]+$/i;
const hostOf = (u) => {
  try {
    return new URL(u).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
};

const safeDecode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

// the brand's website host: brand.json "website", else the site most of the brief's links point to
function siteHost(website, links) {
  if (website) return hostOf(/^https?:\/\//i.test(website) ? website : `https://${website}`);
  const count = {};
  for (const h of links.map(hostOf).filter((h) => h && !NOT_A_SITE.test(h))) count[h] = (count[h] || 0) + 1;
  return Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

export function isProductLink(u, site) {
  if (SHOPIFY_PRODUCT.test(u)) return true;
  if (!site || hostOf(u) !== site) return false;
  const url = new URL(u);
  const segs = url.pathname.split('/').filter(Boolean).map((s) => safeDecode(s).replace(/\.(?:html?|php)$/i, ''));
  if (!segs.length || (segs.length === 1 && /^(?:index|home|inicio)$/i.test(segs[0]))) return false; // home
  if (url.searchParams.has('q') || url.searchParams.has('cat')) return false; // search, filtered category
  if (/\/catalog\/category\//i.test(url.pathname)) return false; // Magento category without a friendly URL
  // a one-word page (/mujer/chalecos.html, /ofertas) is a category; product pages have a longer slug or a number
  if (!/[-_\d]/.test(segs[segs.length - 1])) return false;
  return !segs.some((s) => NOT_PRODUCT_SEGMENT.test(s));
}

export function parseBrief(task, { website } = {}) {
  // a fitted studio brief (see fitted.mjs) comes first, so its clean labels win; the original text stays below it
  const text = untable(`${task.notes || ''}\n${Object.entries(task.fields || {}).map(([k, v]) => (v ? `${k}: ${v}` : '')).join('\n')}`);
  const clean = (v) => String(v || '').replace(/^\*\*\s*|\s*\*\*$/g, '').replace(/\*\*/g, '').trim();
  const isBlank = (v) => !v || /^(?:-+|—|tbd|tbc|n\/?a|none|geen|ninguno|\[.*\])$/i.test(v);
  const pick = (...rxs) => {
    for (const rx of rxs) {
      const v = clean(text.match(rx)?.[1]);
      if (!isBlank(v)) return v;
    }
    return null;
  };
  const links = [...new Set(text.match(RX.url) || [])].map((u) => u.replace(/[.,;]+$/, ''));
  // a Shopify brief (any /products/ link) keeps the Shopify rule only, exactly as before
  const site = links.some((u) => SHOPIFY_PRODUCT.test(u)) ? '' : siteHost(website, links);
  const productLinks = links.filter((u) => isProductLink(u, site));
  const figmaLinks = links.filter((u) => /figma\.com\//.test(u));
  const year = Number((task.due || '').slice(0, 4)) || new Date().getFullYear();
  const ref = task.due || null;
  const sendRaw = pick(RX.send, RX.sendNext);
  // the brief's own send line first, then a date in the linked doc's name or the task's name ("Brand - 23/11 - Topic")
  const docNames = [...String(task.notes || '').matchAll(/\n--- Linked doc: (.+?) \(http/g)].map((m) => m[1]);
  const sendDate = (sendRaw ? nearest(datesIn(sendRaw, year), ref) : null) || docNames.map((n) => dateInName(n, year, ref)).find(Boolean) || null;
  const sendFrom = sendRaw && sendDate ? 'brief' : sendDate ? 'doc name' : null;
  // dates mentioned in the task's own text (a linked doc's form dates, like "internal approval date", don't count)
  const mentioned = datesIn(String(task.notes || '').split(/\n--- (?:Linked doc|Original brief)/)[0].replace(/^--- Studio brief[\s\S]*?\n--- end studio brief ---/m, ''), year);
  // "Shop now [link TBD]": the button's words are there, its link isn't yet
  const ctaFull = pick(RX.cta);
  const ctaTbd = /\\?\[[^\]]*(?:tbd|tbc|link|url)[^\]]*\\?\]/i.test(ctaFull || '') && !/\]\(/.test(ctaFull || '');
  const ctaRaw = ctaFull ? ctaFull.replace(/\s*\\?\[[^\]]*(?:tbd|tbc)[^\]]*\\?\]\s*/gi, ' ').replace(/\\([[\]])/g, '$1').trim() : null;
  // "[Shop now](https://…)" (markdown) or "Shop now → https://…" (the studio brief)
  const ctaLink = ctaRaw?.match(/^\[([^\]]+)\]\((\S+?)\)/) || ctaRaw?.match(/^(.+?)\s+(?:→|->|—>)\s+(https?:\/\/\S+)/);
  const tpl = pick(RX.templateLine);
  // products named without a link, one per line under "## Products" ("Beemzy Oral Wipes - daily wipes" → "Beemzy Oral Wipes")
  const productNames = [];
  const prodSec = String(text).match(/^\s*#{1,4}\s*(?:products?|producten|productos?|produkte?|produits?)\b[^\n]*\n([\s\S]*?)(?=^\s*#{1,4}\s|$(?![\s\S]))/im);
  for (const raw of prodSec ? prodSec[1].split('\n') : []) {
    const line = clean(raw.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ''));
    if (!line || /https?:\/\//i.test(line) || /^(?:layout|cta|button|knop|design\s*note|note|text|title)\s*:/i.test(line)) continue;
    const name = line.split(/\s+[-–—:]\s+/)[0].trim();
    if (name.length >= 3 && name.length <= 80) productNames.push(name);
  }
  return {
    subject: pick(RX.subject, RX.subjectNext),
    preview: pick(RX.preview, RX.previewNext),
    cta: ctaLink ? ctaLink[1] : ctaRaw,
    ctaUrl: ctaLink ? ctaLink[2] : ctaTbd ? 'TBD' : null,
    template: templateName(tpl && !/^(?:none|no|any|free|studio'?s?\s+choice|let the studio pick)/i.test(tpl) ? tpl : null) || templateName(pick(RX.template)),
    sender: pick(RX.sender),
    audience: pick(RX.audience),
    goal: pick(RX.goal),
    offer: pick(RX.offer),
    language: pick(RX.language),
    flow: /^\s*(?:flow|trigger|automation|flujo|trigger)\s*:/im.test(text) || /\b(?:welcome|abandon(?:ed)?\s+cart|browse\s+abandon|post[-\s]?purchase|win[-\s]?back)\s+(?:flow|series|email\s+\d)/i.test(`${task.name || ''}\n${text.slice(0, 300)}`),
    channel: RX.channel.test(`${task.name || ''}\n${String(text).slice(0, 400)}`) ? 'message' : 'email',
    fitted: /^--- Studio brief/m.test(String(task.notes || '')),
    sendDate,
    sendFrom,
    lastYear: RX.lastYear.test(text),
    kind: RX.letter.test(text) && !RX.sale.test(text) ? 'letter' : RX.sale.test(text) ? 'sale' : productLinks.length > 3 || RX.grid.test(text) ? 'grid' : productLinks.length ? 'products' : 'message',
    store: RX.store.test(text),
    links,
    productLinks,
    productNames,
    figmaLinks,
    mentionedDates: mentioned,
  };
}

const norm = (s) => String(s || '').trim().toLowerCase();
const inList = (v, list) => (list || []).some((x) => norm(x) === norm(v));

// where a task is on the board once it's past the studio's review: 'approved' (approved, waiting on the client) or
// 'shipped' (loading, scheduled, sent, complete). pm.approved / pm.shipped name the statuses; without a list, a few
// common words decide. Ready, edits and review statuses never count, so a brief can't skip ahead.
const SHIPPED_WORDS = /klaviyo|ready to send|schedul|\bsent\b|complete|\bdone\b|\blive\b|published/i;
const APPROVED_WORDS = /approv|client review|with (the )?client|sent to (the )?client/i;
export function boardPhase(st, pm, completed = false) {
  if (completed || inList(st, pm?.shipped)) return 'shipped';
  if (!st) return null;
  if (inList(st, pm?.approved) || inList(st, [pm?.toDesigner?.approved].filter(Boolean))) return 'approved';
  if (inList(st, pm?.review) || inList(st, pm?.edits) || inList(st, pm?.ready)) return null;
  if (!pm?.shipped?.length && SHIPPED_WORDS.test(st)) return 'shipped';
  if (!pm?.approved?.length && APPROVED_WORDS.test(st)) return 'approved';
  return null;
}

// the value that drives readiness: a custom field, the built-in status (ClickUp), the section (Asana), or a status column
// (Monday: "(status)" is its first status column, "(section)" the group)
export function statusOf(task, pm) {
  const f = pm?.statusField || (pm?.tool === 'clickup' || pm?.tool === 'monday' ? '(status)' : '(section)');
  if (f === '(status)') return task.status;
  if (f === '(section)') return task.section;
  return task.fields?.[f] ?? null;
}

// readiness: designed · ready · edits · missing  (+ flags: conflicts and warnings)
export function readiness(task, pm, { attachments = [], website } = {}) {
  const b = parseBrief(task, { website });
  const st = statusOf(task, pm);
  const flags = [];
  // a WhatsApp or SMS brief has no subject or preview by nature
  if (!b.subject && b.channel === 'email') flags.push('no subject line');
  if (!b.preview && b.channel === 'email') flags.push('no preview text');
  // a warning, never a block: products named without links are looked up by the fit, or the owner builds anyway
  if (!b.productLinks.length && !b.template && !b.lastYear && b.kind !== 'letter') flags.push(b.productNames.length ? `products not linked yet (${b.productNames.length} named)` : 'products not linked yet');
  if (!task.due && !b.sendDate && !b.flow) flags.push('no send date');
  // a stated send date is the send date (the task's due date is often the design deadline): no conflict to flag
  if (!b.sendDate && task.due && b.mentionedDates.length && !b.mentionedDates.includes(task.due)) flags.push(`date in brief (${b.mentionedDates.join(', ')}) ≠ due date ${task.due}`);
  if (/^--- Studio brief \(fitted, stale\)/m.test(String(task.notes || ''))) flags.push('the brief changed after it was fitted: fit it again');
  const files = attachments.map((a) => a.name || '');
  const aiImage = [...files, task.notes].some((s) => AI_IMAGE.test(s || '')) || files.some(IMAGEN_FILE);
  if (aiImage) flags.push('possible AI-generated image: needs client OK');

  let state;
  if (inList(st, pm?.designed) || inList(st, [pm?.toDesigner?.senior || 'senior revising']) || task.completed) state = 'designed';
  else if (inList(st, pm?.edits)) state = 'edits';
  // without a board "ready" status, only a missing subject line holds a brief back; the rest are warnings
  else if (inList(st, pm?.ready) || (!pm?.ready?.length && !flags.some((f) => /^no subject/.test(f)))) state = flags.some((f) => /^no subject/.test(f)) ? 'missing' : 'ready';
  else state = 'waiting';
  // a "ready" status with a template named is a template job (duplicate + edits, no rotation)
  if (state === 'ready' && b.template) state = 'edits';
  return { state, status: st, phase: boardPhase(st, pm, !!task.completed), flags, brief: b };
}
