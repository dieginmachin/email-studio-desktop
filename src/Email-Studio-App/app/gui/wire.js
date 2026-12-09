// Wireframes: a small picture of how an email is laid out, drawn from what the studio knows about it, with no image
// to fetch. Exact when the email's own rows are known (it was built or digested row by row); otherwise the closest
// likeness from its hero type, its patterns, its kind and how long it is. One element per row, drawn with CSS, so a
// board of hundreds stays light and every wireframe follows the theme.
//   wire(h, info, cls)        info: { rows, patterns, signature, kind, length, rowCount, height }
//   patternWire(h, name)      the one row a pattern name stands for ("Full-bleed hero" → a wide picture)

// how tall each kind of row is, next to the others
const U = { bar: 1, logo: 1.4, hero: 6.5, heroFramed: 6.5, heroPanel: 5.5, heroSplit: 5, heroText: 4.5, gif: 6.5, text: 3.2, grid2: 6.5, grid3: 3.6, split: 3.8, splitR: 3.8, two: 4.4, spot: 5.2, letter: 6, code: 2.6, quote: 3, reviews: 3.2, steps: 3, table: 4.2, tiles: 3.4, gallery: 3.4, cta: 1.7, footer: 2.2 };
const HEROES = new Set(['hero', 'heroFramed', 'heroPanel', 'heroSplit', 'heroText', 'gif']);
export const WIRE_NAMES = { bar: 'Bar', logo: 'Logo', hero: 'Full-width picture', heroFramed: 'Framed picture', heroPanel: 'Colour panel', heroSplit: 'Picture beside text', heroText: 'Headline first', gif: 'Moving picture', text: 'Title, text, button', grid2: 'Products 2×2', grid3: 'Products 3-up', split: 'Product beside text', splitR: 'Text beside product', two: 'Two pictures', spot: 'One product', letter: 'Letter', code: 'Code', quote: 'Quote', reviews: 'Reviews', steps: 'Steps', table: 'Table', tiles: 'Tiles', gallery: 'Gallery', cta: 'Button', footer: 'Footer' };

// a row's name, as the build or the library wrote it → the kind of row
function rowType(name) {
  const n = String(name || '').toLowerCase();
  if (/footer|legal|unsubscribe|social/.test(n)) return /gallery/.test(n) ? 'gallery' : 'footer';
  if (/logo/.test(n) && !/hero|photo/.test(n)) return 'logo';
  if (/urgency|countdown|announce|shipping|top bar|\bbar\b|banner strip/.test(n)) return 'bar';
  if (/gif|video|animated/.test(n)) return 'gif';
  if (/hero|cover|masthead/.test(n)) return /split/.test(n) ? 'heroSplit' : /text|type|headline/.test(n) ? 'heroText' : /frame|white/.test(n) ? 'heroFramed' : /panel|colou?r/.test(n) ? 'heroPanel' : 'hero';
  if (/founder|letter|note|plain/.test(n)) return 'letter';
  if (/code|coupon|discount|promo/.test(n)) return 'code';
  if (/review|ugc|testimonial|stars?/.test(n)) return 'reviews';
  if (/quote/.test(n)) return 'quote';
  if (/compar|table/.test(n)) return 'table';
  if (/steps?|how.?to/.test(n)) return 'steps';
  if (/tiles?|categor|collection/.test(n)) return 'tiles';
  if (/gallery|lifestyle|collage/.test(n)) return 'gallery';
  if (/split/.test(n)) return 'split';
  if (/two images|captioned|before|after|pair|duo/.test(n)) return 'two';
  if (/3.?up|three|trio/.test(n)) return 'grid3';
  if (/grid|products|2.?[x×].?2|bundle/.test(n)) return 'grid2';
  if (/spotlight|product|feature/.test(n)) return 'spot';
  if (/^(cta|button)|\bcta\b|button$/.test(n) && !/title|paragraph/.test(n)) return 'cta';
  if (/image|photo|picture/.test(n)) return 'hero';
  return 'text';
}
// a pattern or a hero signature ("Full-bleed hero", "photo hero 750px", "framed on white") → rows
function patType(p) {
  const n = String(p || '').toLowerCase();
  if (!n) return [];
  if (/stacked.*hero|then second hero|(\d) .*heroes/.test(n)) return ['hero', 'hero'];
  if (/gif/.test(n)) return ['gif'];
  if (/split hero/.test(n)) return ['heroSplit'];
  if (/text.first|type.?led|headline/.test(n)) return ['heroText'];
  if (/framed|on white/.test(n)) return ['heroFramed'];
  if (/colou?r panel|panel/.test(n)) return ['heroPanel'];
  if (/hero|cover|full.bleed|photo/.test(n)) return ['hero'];
  if (/bundle/.test(n)) return ['grid3', 'cta'];
  return [rowType(n)];
}
// what an email of this kind usually carries under its hero, when nothing more is known
const FILL = [
  [/sale|holiday|launch|black friday|promo/, ['text', 'code', 'grid2', 'cta', 'grid3', 'text']],
  [/welcome/, ['text', 'tiles', 'text', 'cta', 'reviews']],
  [/abandon|browse|cart/, ['spot', 'cta', 'reviews', 'grid3']],
  [/post.?purchase|win.?back|thank/, ['text', 'grid3', 'cta', 'quote']],
  [/letter|newsletter|founder/, ['letter', 'quote', 'text', 'cta']],
];
const PRODUCT = ['text', 'split', 'splitR', 'grid2', 'cta', 'two', 'text'];

export function wireBlocks(info = {}) {
  if (info?.rows?.length) {
    let flip = false;
    const blocks = info.rows.slice(0, 22).map((r) => { const t = rowType(typeof r === 'string' ? r : r?.name); if (t !== 'split') return t; flip = !flip; return flip ? 'split' : 'splitR'; });
    return { blocks, exact: true };
  }
  const pats = [info.signature, ...(info.patterns || [])].flatMap(patType);
  const kind = String(info.kind || '').toLowerCase();
  const len = String(info.length || '').toLowerCase();
  const want = info.rowCount ? Math.min(14, Math.max(3, Number(info.rowCount))) : info.height ? Math.min(14, Math.max(3, Math.round(info.height / 520))) : { short: 4, medium: 6, long: 9 }[len] || 6;
  const heroes = pats.filter((t) => HEROES.has(t)), body = pats.filter((t) => !HEROES.has(t) && t !== 'bar' && t !== 'logo' && t !== 'footer');
  const plain = body.includes('letter') && !heroes.length;
  const blocks = [...(pats.includes('bar') ? ['bar'] : []), 'logo', ...(heroes.length ? heroes.slice(0, 3) : [plain || /letter|newsletter|founder/.test(kind) ? 'heroText' : 'hero']), ...body];
  const fill = (FILL.find(([rx]) => rx.test(kind)) || [null, PRODUCT])[1];
  for (let i = 0; blocks.length < want - 1 && i < 12; i++) blocks.push(fill[i % fill.length]);
  blocks.push('footer');
  return { blocks, exact: false };
}

export function wire(h, info, cls = '') {
  const { blocks, exact } = wireBlocks(info || {});
  const say = `${exact ? 'Wireframe of its rows' : 'Likeness from its type and length'}: ${blocks.map((t) => WIRE_NAMES[t]).join(' · ')}`;
  return h('span', { class: `wf${cls ? ` ${cls}` : ''}${exact ? '' : ' approx'}`, role: 'img', 'aria-label': say, title: say }, blocks.map((t) => h('i', { class: `wf-${t}`, style: { flexGrow: String(U[t] || 3) } })));
}
// the row a pattern stands for, alone in a small frame: a picture next to a name like "Full-bleed hero"
export function patternWire(h, name, cls = '') {
  const t = patType(name);
  return h('span', { class: `wf one${cls ? ` ${cls}` : ''}`, 'aria-hidden': 'true' }, t.map((x) => h('i', { class: `wf-${x}`, style: { flexGrow: String(U[x] || 3) } })));
}
