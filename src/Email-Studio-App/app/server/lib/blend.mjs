// The blend: when a design starts from several references, how much each one counts.
//
// A person gives each reference a share (a slider) and says what to take from it. The shares always add up to 100.
// A share means something a reviewer can count: it is the part of the email's rows that follow that reference, and the
// highest share wins every time two references disagree. Plain code, no AI.
export const TAKES = {
  layout: 'Layout and row order',
  imagery: 'Imagery and art direction',
  colour: 'Colour and mood',
  type: 'Type and copy rhythm',
};
const TAKE_KEYS = Object.keys(TAKES);

// whole numbers that add up to `total`, as close to the asked proportions as whole numbers get (largest remainder)
function share(weights, total) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!weights.length) return [];
  const raw = weights.map((w) => (sum > 0 ? (w / sum) * total : total / weights.length));
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0; k++, left--) out[order[k % order.length][1]]++;
  return out;
}

// parts: [{ id, title?, weight?, take? }] → the same, with whole-number weights adding up to 100, heaviest first.
// No weights at all means equal shares. A weight of 0 keeps the reference in the list as "look only".
export function normalize(parts = []) {
  const list = parts.filter((p) => p && p.id != null).map((p) => ({ ...p, weight: Math.max(0, Number(p.weight)) }));
  const none = list.every((p) => !Number.isFinite(p.weight));
  const w = list.map((p) => (none ? 1 : Number.isFinite(p.weight) ? p.weight : 0));
  const pct = share(w.every((x) => x === 0) ? w.map(() => 1) : w, 100);
  return list
    .map((p, i) => ({ ...p, weight: pct[i], take: (Array.isArray(p.take) ? p.take : []).filter((t) => TAKE_KEYS.includes(t)) }))
    .map((p, i) => ({ p, i })).sort((a, b) => b.p.weight - a.p.weight || a.i - b.i).map((x) => x.p);
}

// how many of the email's rows follow each reference: every reference with a share gets at least one row when
// there are rows enough
export function rowBudget(parts, rows = 8) {
  const n = normalize(parts);
  const live = n.filter((p) => p.weight > 0);
  const total = Math.max(rows, live.length);
  const base = share(live.map((p) => p.weight), total);
  // nobody with a share is left without a row: the row comes from whoever has the most
  for (let i = 0; i < base.length; i++) if (!base[i]) { base[base.indexOf(Math.max(...base))]--; base[i] = 1; }
  return n.map((p) => ({ ...p, rows: p.weight > 0 ? base[live.indexOf(p)] : 0, of: total }));
}

// the words the maker gets: who leads, what each share means in rows, what to take from each, and who wins a tie
export function blendNotes(parts, { rows = 8 } = {}) {
  const b = rowBudget(parts, rows);
  if (b.length < 2) return '';
  const name = (p) => `“${p.title || p.id}”`;
  const takes = (p) => (p.take.length ? p.take.map((t) => TAKES[t].toLowerCase()).join(', ') : null);
  const lines = [`Blend (how much each reference counts): ${b.map((p) => `${name(p)} ${p.weight}%`).join(' · ')}.`];
  b.forEach((p, i) => {
    if (!p.weight) return lines.push(`- ${name(p)} (0%): look only. Nothing in the design follows it.`);
    const what = takes(p);
    lines.push(i === 0
      ? `- ${name(p)} leads (${p.weight}%): it decides the overall structure, the first screen and the density. About ${p.rows} of every ${p.of} rows follow it${what ? `. Take from it above all: ${what}` : ''}.`
      : `- ${name(p)} (${p.weight}%): about ${p.rows} of every ${p.of} rows follow it${what ? `. Take from it only: ${what}` : ''}.`);
  });
  lines.push('Where two references disagree (hero type, spacing, how dense it is), the higher share wins.');
  lines.push('In DECISION.md, list every row with the reference it follows and say the share that came out (for example 5 / 2 / 1 rows).');
  return lines.join('\n');
}
