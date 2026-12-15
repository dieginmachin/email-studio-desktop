// Product shots: the basic pictures every ecommerce brand should have on file before anyone designs for it, and the
// two prompts that get each one out of Pomelli (Google Labs, in the browser; it has no API).
//
//   STANDARD_SHOTS  the list, in the order a studio asks a new client for them
//   genPrompt()     makes the base picture: the product as it really is, in that standard shot
//   editPrompt()    Pomelli's edit, on that base picture: where the product sits (in % of the canvas, taken from the
//                   box a person drew over a reference), what stays empty for the email's words, the surface, the light
//   kit()           one lead's board read as that list: which shots it has, which are missing
//   runSheet()      every missing shot as steps, for Claude in Chrome (or a person) to run in Pomelli one by one
//
// Plain code, no AI. A reference is read for where things sit, never for its pictures, logo or words.
export const STANDARD_SHOTS = [
  { id: 'front', group: 'Pack', name: 'Front packshot', ratio: '1:1', use: 'Product grids, single product spotlight, cart and browse flows',
    scene: 'the product alone, straight on, centred, on a plain seamless background in one of the brand colours or white, soft even studio light, a short soft shadow under it' },
  { id: 'angle', group: 'Pack', name: 'Three-quarter packshot', ratio: '4:5', use: 'Heroes, launch emails, the second picture of a product row',
    scene: 'the product alone, turned about 30 degrees so the front and one side show, plain seamless background, soft key light from the upper left' },
  { id: 'back', group: 'Pack', name: 'Back or label', ratio: '1:1', use: 'Ingredients, materials, how-to and trust rows',
    scene: 'the back or the label side of the product, straight on, sharp enough to read the label as it is, plain background' },
  { id: 'range', group: 'Pack', name: 'The range together', ratio: '3:2', use: 'Category tiles, bundle rows, welcome emails',
    scene: 'every variant of the product in one row or a loose group, same height line, plain background, even light, none hidden behind another' },
  { id: 'detail', group: 'Detail', name: 'Close detail', ratio: '1:1', use: 'Texture and quality rows, before / after, editorial breaks',
    scene: 'a close macro of the texture, material or contents (the cream, the weave, the grain), shallow depth of field, natural light' },
  { id: 'hand', group: 'Detail', name: 'In the hand', ratio: '4:5', use: 'Scale, how-to steps, reviews rows',
    scene: 'one hand holding the product so its real size is clear, neutral background out of focus, natural daylight, no face' },
  { id: 'packaging', group: 'Detail', name: 'Packaging and unboxing', ratio: '4:5', use: 'Post-purchase, gifting, shipping and free-shipping rows',
    scene: 'the product beside or half out of its own box or mailer, on a clean surface, seen from slightly above' },
  { id: 'use', group: 'Life', name: 'In use', ratio: '4:5', use: 'Lifestyle heroes, founder notes, content emails',
    scene: 'a person using the product the way it is meant to be used, candid, natural light, the product clearly visible and not covered' },
  { id: 'place', group: 'Life', name: 'In its place', ratio: '4:5', use: 'Lifestyle gallery, seasonal emails',
    scene: 'the product where it lives at home (shelf, counter, bedside, bag), a real room softly out of focus, natural light, nobody in frame' },
  { id: 'flatlay', group: 'Life', name: 'Flat lay', ratio: '1:1', use: 'Bundles, gift guides, what is inside',
    scene: 'the product seen from straight above on a flat surface with three or four simple props that belong to it (ingredients, tools, fabric), even light' },
  { id: 'space', group: 'Hero', name: 'Hero with room for words', ratio: '3:2', use: 'Full-bleed heroes, sale and announcement banners',
    scene: 'the product in the right third of a wide frame on a plain surface, the left two thirds left empty and even in tone so a headline fits there' },
  { id: 'season', group: 'Hero', name: 'Seasonal set', ratio: '4:5', use: 'Holiday, sale and launch heroes',
    scene: 'the product on a simple styled set for the season or the offer (two or three props, the brand colours), the top third left calm for a headline' },
];
const SHOT = Object.fromEntries(STANDARD_SHOTS.map((s) => [s.id, s]));
export const shotOf = (id) => SHOT[id] || null;
const FORMAT = { '1:1': 'Square 1:1', '4:5': 'Vertical 4:5', '3:2': 'Wide 3:2', '9:16': 'Vertical 9:16', '16:9': 'Wide 16:9' };
const RULES = 'No text, no prices, no badges and no logo other than what is printed on the product itself (the email adds the words). One product only unless the shot says otherwise.';

const colours = (c) => (c?.colours || []).slice(0, 4).map((x) => x.value || x.hex || x).filter((x) => typeof x === 'string');
export const productsOf = (c) => (c?.products || []).map((p) => p.name || p.title).filter(Boolean).slice(0, 12);

// the base picture: the product as it is, in one standard shot
export function genPrompt(card, shotId, product = '') {
  const s = shotOf(shotId);
  if (!s) throw new Error('That shot is not on the standard list.');
  const name = String(product || productsOf(card)[0] || 'the main product').trim();
  const cols = colours(card);
  return [
    card?.website ? `Website: ${card.website}` : null,
    `Make one image for ${card?.name || 'the brand'}: ${s.name.toLowerCase()} of ${name}.`,
    `Scene: ${s.scene}.`,
    `The product must be exactly the real one: use its photos from the website for the shape, the label, the colours and the proportions. Do not invent packaging, variants or claims.`,
    cols.length ? `Brand colours for the background and props: ${cols.join(', ')}.` : null,
    `Format: ${FORMAT[s.ratio] || s.ratio}. ${RULES}`,
  ].filter(Boolean).join('\n');
}

// a box drawn over a reference, in % of the picture: { x, y, w, h }
const clamp = (n) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
export function boxOf(b) {
  if (!b || !(Number(b.w) > 0) || !(Number(b.h) > 0)) return null;
  const x = clamp(b.x), y = clamp(b.y);
  return { x, y, w: Math.min(100 - x, clamp(b.w)), h: Math.min(100 - y, clamp(b.h)) };
}
const third = (n, [a, b, c]) => (n < 38 ? a : n > 62 ? c : b);
export function whereWords(b) {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const hz = third(cx, ['left', 'centre', 'right']), vt = third(cy, ['top', 'middle', 'bottom']);
  return hz === 'centre' && vt === 'middle' ? 'the centre' : vt === 'middle' ? `the ${hz} side` : hz === 'centre' ? `the ${vt}` : `the ${vt} ${hz}`;
}
const span = (b) => `from ${b.x}% to ${b.x + b.w}% across (left to right) and from ${b.y}% to ${b.y + b.h}% down (top to bottom)`;

// Pomelli's edit on a base picture: exact placement, what stays empty, surface and light
export function editPrompt({ shot = null, product = '', ratio = null, place = null, space = null, background = '', light = '', notes = '', ref = '' } = {}) {
  const p = boxOf(place);
  if (!p) throw new Error('Draw the box where the product goes first.');
  const sp = boxOf(space);
  // the room for words must be clear of the product, or the prompt asks for two things at once (a touch is fine)
  if (sp) {
    const ox = Math.min(p.x + p.w, sp.x + sp.w) - Math.max(p.x, sp.x), oy = Math.min(p.y + p.h, sp.y + sp.h) - Math.max(p.y, sp.y);
    if (ox > 2 && oy > 2) throw new Error('The room for words overlaps the product box. Move one of them so they don’t cross.');
  }
  const s = shotOf(shot);
  const fmt = FORMAT[ratio] || ratio || (s ? FORMAT[s.ratio] : null);
  const what = String(product || 'the product').trim();
  return [
    `Edit this image. Keep ${what} exactly as it is: the same shape, label, colours and proportions. Do not redraw, restyle or relabel it.`,
    fmt ? `Canvas: ${fmt}.` : null,
    `Placement: move and scale ${what} so it fills the box ${span(p)}. That is ${whereWords(p)} of the frame: about ${p.w}% of the width and ${p.h}% of the height, its centre at ${Math.round(p.x + p.w / 2)}% across and ${Math.round(p.y + p.h / 2)}% down. Nothing of it is cut by the edge unless the box touches the edge.`,
    sp ? `Keep empty: the area ${span(sp)} (${whereWords(sp)}) stays clean and even in tone, with no objects, no texture changes and no shadows crossing it. The email puts its headline there.` : 'Keep the rest of the frame calm: no new objects competing with the product.',
    String(background).trim() ? `Background and surface: ${String(background).trim()}.` : null,
    String(light).trim() ? `Light: ${String(light).trim()}.` : null,
    String(notes).trim() ? `Also: ${String(notes).trim()}.` : null,
    ref ? `The composition follows a reference (${String(ref).slice(0, 80)}): match where things sit and how much room they take, nothing else from it.` : null,
    RULES,
  ].filter(Boolean).join('\n');
}

// one board read as the standard list: items tagged with a shot count as that shot
export function kit(card, items = []) {
  const shots = STANDARD_SHOTS.map((s) => {
    const mine = items.filter((x) => x.shot === s.id && x.file);
    const base = mine.filter((x) => x.stage !== 'edit'), edits = mine.filter((x) => x.stage === 'edit');
    return { ...s, format: FORMAT[s.ratio] || s.ratio, have: base.map((x) => x.id), edits: edits.map((x) => x.id), done: base.length > 0 };
  });
  const have = shots.filter((s) => s.done).length;
  return { shots, have, total: shots.length, missing: shots.filter((s) => !s.done).map((s) => s.id), products: productsOf(card) };
}

// every missing shot as steps to run in Pomelli, one at a time (for Claude in Chrome, or a person)
export function runSheet(card, items = [], { product = '', url = 'https://labs.google.com/pomelli' } = {}) {
  const k = kit(card, items);
  const todo = k.shots.filter((s) => !s.done);
  if (!todo.length) return { text: '', count: 0 };
  const name = String(product || k.products[0] || 'the main product');
  const text = [
    `Make ${todo.length} product shot${todo.length === 1 ? '' : 's'} for ${card?.name || 'the brand'} in Pomelli, in the browser (not with your own image tools).`,
    `Open ${url} in Chrome. If it asks for a sign-in, stop and ask me to sign in.${card?.website ? ` If Pomelli has no brand for ${card.website} yet, add it from that website first.` : ''}`,
    'For each shot below, one at a time: start a new image, paste the prompt exactly as written, generate, pick the result where the product looks most like the real one, and download it. Do not change the prompt. Do not download more than one per shot.',
    'The Email Studio app is watching the Downloads folder: each download lands on the lead’s board by itself. Tell me which shot each download was, in order.',
    '',
    ...todo.flatMap((s, i) => [`--- Shot ${i + 1} of ${todo.length}: ${s.name} (${s.format}) ---`, genPrompt(card, s.id, name), '']),
    'When all are downloaded, stop and list what you made and anything Pomelli got wrong about the product.',
  ].join('\n');
  return { text, count: todo.length, shots: todo.map((s) => s.id) };
}
