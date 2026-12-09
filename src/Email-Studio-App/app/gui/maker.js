// Who made a design, said the same way wherever a design shows up (the task in focus, a card in the chat, the reviewer):
// a person's work and a generated one are read differently, so you know which it is before you open it.
// Also the small words every surface shares: how long something takes, and what the copy check said.
const SVG = {
  ai: '<svg viewBox="0 0 24 24"><g stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><path d="M12 3.5v17"/><path d="M3.5 12h17"/><path d="m6 6 12 12"/><path d="M18 6 6 18"/></g></svg>',
  human: '<svg viewBox="0 0 16 16"><circle cx="8" cy="5.3" r="2.7"/><path d="M2.8 13.6c.6-2.7 2.7-4.1 5.2-4.1s4.6 1.4 5.2 4.1"/></svg>',
};
export const dur = (ms) => { if (ms == null) return ''; const m = Math.round(ms / 60000); return m < 1 ? `${Math.max(1, Math.round(ms / 1000))} s` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
export const eta = (ms) => (ms ? `~${dur(ms)}` : '');
const first = (n) => String(n || '').trim().split(/\s+/)[0];

export function makerInfo(m) {
  if (!m) return null;
  if (m.by === 'designer') return { tone: 'human', label: m.name ? `Designed by ${first(m.name)}` : 'Designed by a person', short: 'A person', extra: m.round > 1 ? `round ${m.round}` : null, detail: `A designer handed this in on the board${m.round > 1 ? ` (round ${m.round})` : ''}. The studio only checked it: nothing in it was generated.` };
  if (m.by === 'figma') return { tone: 'human', label: 'Designed by hand', short: 'A person', extra: null, detail: 'This frame was already designed in Figma by a person. The studio adopted it and checked it.' };
  return { tone: 'ai', label: 'Made by Claude', short: 'Claude', extra: m.onHandIn ? 'on a hand-in' : null, detail: m.onHandIn ? 'A new version Claude made on top of a designer’s hand-in.' : m.job === 'remix' ? 'A new version Claude made from the changes you asked for.' : 'Built by the studio: an approved layout cloned row by row, with the brief’s copy and the site’s photos.' };
}
// the badge: a clay spark for Claude, a person for a person
export function makerBadge(h, m, { small = false } = {}) {
  const i = makerInfo(m);
  if (!i) return null;
  return h('span', { class: `mk mk-${i.tone}${small ? ' small' : ''}`, title: i.detail },
    h('i', { class: 'mk-i', 'aria-hidden': 'true', html: SVG[i.tone] }), h('span', {}, i.label), i.extra ? h('em', {}, i.extra) : null);
}
// what the Bouncer said about the copy of the version on the table
export const COPY = { ADMIT: ['ok', 'Copy on brief'], BOUNCE: ['bad', 'Copy bounced'] };
export function copyTag(h, verdict) {
  if (!verdict) return null;
  const v = COPY[verdict] || ['warn', 'Copy on brief, with patches'];
  return h('span', { class: `tag ${v[0]}` }, v[1]);
}
export const kbd = (h, k) => h('kbd', { class: 'k' }, k);
