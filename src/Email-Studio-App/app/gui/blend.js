// The blend control: one slider per reference, shares that always add up to 100, and what to take from each.
// Used wherever references are given before a design is made: Find references, the remix window, a lead's board.
// Moving one slider gives or takes room from the others in proportion, so the total never needs fixing by hand.

// whole numbers adding up to `total`, as close to the asked proportions as whole numbers get
function share(w, total) {
  const sum = w.reduce((a, b) => a + b, 0);
  const raw = w.map((x) => (sum > 0 ? (x / sum) * total : total / w.length));
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0 && order.length; k++, left--) out[order[k % order.length][1]]++;
  return out;
}
export const evenShares = (n) => share(Array(n).fill(1), 100);
// slider i moves to v: the others keep their proportions inside what is left
export function rebalance(weights, i, v) {
  const val = Math.max(0, Math.min(100, Math.round(v)));
  if (weights.length < 2) return [100];
  const others = weights.map((w, k) => (k === i ? 0 : w));
  const rest = share(others.every((x) => !x) ? others.map((_, k) => (k === i ? 0 : 1)) : others, 100 - val);
  return weights.map((_, k) => (k === i ? val : rest[k]));
}

// parts: [{ id, title, thumb, weight, take }] (changed in place) · takes: { key: label } · onChange(parts) after every move
export function blendControl(h, parts, takes, onChange = () => {}) {
  if (!parts.some((p) => Number.isFinite(p.weight))) evenShares(parts.length).forEach((w, i) => (parts[i].weight = w));
  else { const w = share(parts.map((p) => Math.max(0, Number(p.weight) || 0)), 100); parts.forEach((p, i) => (p.weight = w[i])); }
  for (const p of parts) p.take = Array.isArray(p.take) ? p.take : [];
  const sliders = [], labels = [], rows = [];
  const lead = () => parts.reduce((m, p, i) => (p.weight > parts[m].weight ? i : m), 0);
  const paint = () => {
    const top = lead();
    parts.forEach((p, i) => {
      sliders[i].value = String(p.weight);
      sliders[i].style.setProperty('--v', `${p.weight}%`);
      labels[i].textContent = `${p.weight}%`;
      rows[i].classList.toggle('is-lead', i === top && p.weight > 0);
      rows[i].classList.toggle('is-off', !p.weight);
    });
    bar.replaceChildren(...parts.filter((p) => p.weight > 0).map((p, i) => h('i', { style: { flex: String(p.weight) }, class: `mx-seg s${i % 5}`, title: `${p.title} · ${p.weight}%` })));
  };
  const bar = h('div', { class: 'mx-bar', role: 'img', 'aria-label': 'How the references share the design' });
  const list = h('div', { class: 'mx-rows' }, parts.map((p, i) => {
    sliders[i] = h('input', { type: 'range', min: '0', max: '100', step: '5', value: String(p.weight), 'aria-label': `Share of ${p.title}`,
      oninput: (e) => { rebalance(parts.map((x) => x.weight), i, Number(e.target.value)).forEach((w, k) => (parts[k].weight = w)); paint(); onChange(parts); } });
    labels[i] = h('b', { class: 'mx-pct mono' }, `${p.weight}%`);
    const chips = h('div', { class: 'mx-takes' }, Object.entries(takes || {}).map(([k, l]) => {
      const b = h('button', { type: 'button', class: `mx-take${p.take.includes(k) ? ' on' : ''}`, 'aria-pressed': String(p.take.includes(k)), title: `Take from it: ${l}`,
        onclick: () => { p.take = p.take.includes(k) ? p.take.filter((x) => x !== k) : [...p.take, k]; b.classList.toggle('on', p.take.includes(k)); b.setAttribute('aria-pressed', String(p.take.includes(k))); onChange(parts); } }, l.split(' ')[0]);
      return b;
    }));
    rows[i] = h('div', { class: 'mx-row' },
      h('span', { class: 'mx-thumb', style: p.thumb ? { backgroundImage: `url("${p.thumb}")` } : {} }),
      h('div', { class: 'mx-mid' }, h('div', { class: 'mx-name' }, h('span', { class: 'mx-title', title: p.title }, p.title), h('span', { class: 'mx-leadtag' }, 'leads')), sliders[i], chips),
      labels[i]);
    return rows[i];
  }));
  const el = h('div', { class: 'mx' }, bar, list,
    h('p', { class: 'mx-hint' }, 'The share is how much of the design follows each reference: about that part of its rows. The highest one leads and wins when two disagree. 0% is look only.'),
    h('div', { class: 'mx-quick' }, h('button', { type: 'button', class: 'small ghost', onclick: () => { evenShares(parts.length).forEach((w, i) => (parts[i].weight = w)); paint(); onChange(parts); } }, 'Equal shares')));
  paint();
  return el;
}
export const blendBody = (parts) => ({ weights: Object.fromEntries(parts.map((p) => [p.id, p.weight])), takes: Object.fromEntries(parts.map((p) => [p.id, p.take || []])) });
