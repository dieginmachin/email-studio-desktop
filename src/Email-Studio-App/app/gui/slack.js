// Slack: the channels the studio watches, and what it caught there. A bar on every page says when a client posted a
// request, feedback or an approval; each message becomes a brief, feedback on an email, a question for Claude, or nothing.
let X = null;
const SL = { state: null, inbox: [], open: false, channels: null, emails: {} };
export const slackState = SL;

export async function loadSlack(helpers) {
  X = X || helpers;
  try {
    SL.state = await X.api('/api/slack');
    SL.inbox = SL.state.connected ? await X.api('/api/slack/inbox') : [];
  } catch {
    SL.inbox = [];
  }
  return SL;
}

const KIND = { request: ['info', 'New request'], feedback: ['warn', 'Feedback'], approval: ['ok', 'Approval'] };
const when = (iso) => {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
};

async function emailsOf(brand) {
  if (!brand) return [];
  if (!SL.emails[brand]) SL.emails[brand] = await X.api(`/api/brands/${brand}/emails`).catch(() => []);
  return SL.emails[brand];
}

function item(it) {
  const h = X.h;
  const brands = X.brands();
  const brandSel = h('select', { 'aria-label': 'Brand', style: { width: 'auto' } }, h('option', { value: '' }, 'Which brand?'), brands.map((b) => h('option', { value: b.slug, selected: b.slug === it.brand }, b.name)));
  const emailSel = h('select', { 'aria-label': 'Email', style: { width: 'auto', display: it.kind === 'request' ? 'none' : '' } }, h('option', { value: '' }, 'Which email?'));
  const fillEmails = async () => {
    const list = await emailsOf(brandSel.value);
    X.put(emailSel, h('option', { value: '' }, list.length ? 'Which email?' : 'No emails yet'), list.map((e) => h('option', { value: e.id }, e.title || e.id)));
  };
  brandSel.addEventListener('change', fillEmails);
  if (it.brand) fillEmails();
  const done = async (action, extra = {}) => {
    const r = await X.api(`/api/slack/inbox/${encodeURIComponent(it.key)}/${action}`, { method: 'POST', body: { brand: brandSel.value || null, ...extra } });
    SL.inbox = SL.inbox.filter((x) => x.key !== it.key);
    X.toast(action === 'brief' ? (r.message || 'Added as a brief.') : action === 'feedback' ? 'Added as client feedback: the next copy check reads it.' : 'Dismissed.');
    X.refresh();
  };
  const [cls, label] = KIND[it.kind] || KIND.request;
  const more = it.text.length > 420;
  const text = h('p', { class: 'sl-text' }, more ? `${it.text.slice(0, 420)}…` : it.text);
  return h('article', { class: 'sl-item' },
    h('div', { class: 'row spread' },
      h('div', { class: 'row' }, h('span', { class: `pill ${cls}` }, label), h('b', {}, it.userName), h('span', { class: 'muted small' }, `#${it.channelName} · ${when(it.at)}`)),
      h('a', { href: it.link, target: '_blank', rel: 'noopener', class: 'small' }, 'Open in Slack ↗')),
    text,
    more ? h('button', { class: 'link small', onclick: (e) => { text.textContent = it.text; e.target.remove(); } }, 'Show all') : null,
    it.links.length || it.files.length ? h('div', { class: 'sl-links' }, it.links.map((l) => h('a', { href: l, target: '_blank', rel: 'noopener' }, l.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48))), it.files.map((f) => h('span', { class: 'muted small' }, `📎 ${f}`))) : null,
    h('div', { class: 'row wrap' },
      brandSel,
      emailSel,
      it.kind === 'request'
        ? X.act('Turn into a brief', () => done('brief'), 'small primary')
        : X.act(it.kind === 'approval' ? 'Note the approval on an email' : 'Add as feedback on the email', () => (emailSel.value ? done('feedback', { email: emailSel.value }) : (emailSel.style.display = '', X.toast('Pick the email first.', true))), 'small primary'),
      it.kind !== 'request' ? h('button', { class: 'small', onclick: () => { emailSel.style.display = 'none'; done('brief'); } }, 'It’s a new brief') : null,
      h('button', { class: 'small', onclick: () => X.askClaude(`This came in on Slack from ${it.userName} in #${it.channelName}${it.brand ? ` (brand: ${it.brand})` : ''}:\n\n"${it.text}"\n\n${it.links.length ? `Links: ${it.links.join(' ')}\n\n` : ''}What is it, and what should the studio do with it? Its inbox key is ${it.key}.`) }, 'Ask Claude'),
      h('button', { class: 'small ghost', onclick: () => done('dismiss') }, 'Not for the studio')),
  );
}

// the bar on every page (nothing when the inbox is empty)
export function slackBar(helpers) {
  X = X || helpers;
  if (!SL.inbox.length) return null;
  const h = X.h;
  const n = SL.inbox.length;
  const chans = [...new Set(SL.inbox.map((x) => `#${x.channelName}`))].join(', ');
  return h('section', { class: `sl-bar${SL.open ? ' open' : ''}` },
    h('button', { class: 'sl-head', 'aria-expanded': String(SL.open), onclick: () => { SL.open = !SL.open; X.refresh(); } },
      h('span', { class: 'sl-dot' }), h('b', {}, `${n} new from Slack`), h('span', { class: 'muted' }, ` · ${chans}`), h('span', { class: 'sl-caret' }, SL.open ? 'Hide' : 'Show')),
    SL.open ? h('div', { class: 'sl-list' }, SL.inbox.map(item)) : null,
  );
}

// ---- Settings → Slack -----------------------------------------------------------------------------------------------------
export function slackSettings(helpers) {
  X = X || helpers;
  const h = X.h;
  const st = SL.state || { connected: false, channels: [], team: [] };
  const card = h('div', { class: 'card stack' }, h('h2', {}, 'Slack'),
    h('p', { class: 'muted small' }, 'The studio reads the channels you pick (a client’s Slack Connect channel too) and catches new requests, feedback and approvals. It only reads: it never posts. Checking uses no Claude usage.'));
  const token = h('input', { type: 'password', placeholder: st.connected ? 'xoxb-… (saved)' : 'xoxb-…', autocomplete: 'off', style: { width: '240px' } });
  const save = X.act(st.connected ? 'Replace' : 'Save', async () => {
    const r = await X.api('/api/connections/slack', { method: 'PUT', body: { token: token.value } });
    X.toast(`Works: ${r.who.name}`);
    await loadSlack(X);
    X.refresh();
  }, 'small');
  if (!st.connected) {
    const manifest = JSON.stringify(st.manifest || {}, null, 2);
    X.add(card, h('ol', { class: 'sl-steps' },
      h('li', {}, 'Create the Slack app from our manifest: ', X.act('Copy the manifest', async () => { await navigator.clipboard.writeText(manifest); X.toast('Copied. Paste it in Slack.'); }, 'small'), ' then ', h('a', { href: 'https://api.slack.com/apps?new_app=1', target: '_blank', rel: 'noopener' }, 'open Slack apps ↗'), ' → From a manifest → your workspace → paste.'),
      h('li', {}, 'Install it to your workspace, then copy the Bot User OAuth Token (it starts with xoxb-).'),
      h('li', {}, 'Paste it here: ', token, ' ', save),
      h('li', {}, 'In each client channel, type ', h('code', {}, '/invite @Email Studio'), '.')));
    return card;
  }
  X.add(card, h('div', { class: 'row spread' }, h('div', {}, h('b', {}, 'Connected'), h('div', { class: 'muted small' }, st.lastCheck ? `Checked ${X.ago(st.lastCheck)}${st.lastError ? ` · ${st.lastError}` : ''}` : 'Not checked yet')),
    h('div', { class: 'row' }, token, save, X.act('Check now', async () => { const r = await X.api('/api/slack/check', { method: 'POST' }); await loadSlack(X); X.toast(r.skipped ? r.reason : `${r.found} new message${r.found === 1 ? '' : 's'}${r.briefed ? `, ${r.briefed} turned into brief${r.briefed === 1 ? '' : 's'}` : ''}`); X.refresh(); }, 'small'))));

  const list = h('div', { class: 'stack' }, h('p', { class: 'muted small' }, 'Loading the channels the app was invited to…'));
  X.add(card, h('h3', {}, 'Channels to watch'), list);
  (async () => {
    try {
      SL.channels = SL.channels || (await X.api('/api/slack/channels'));
    } catch (e) {
      X.put(list, h('p', { class: 'bad small' }, e.message));
      return;
    }
    const watched = new Map((st.channels || []).map((c) => [c.id, c]));
    const rows = SL.channels.map((c) => {
      const on = h('input', { type: 'checkbox', checked: watched.has(c.id) });
      const brand = h('select', { style: { width: 'auto' } }, h('option', { value: '' }, 'Any brand (ask me)'), X.brands().map((b) => h('option', { value: b.slug, selected: watched.get(c.id)?.brand === b.slug }, b.name)));
      return { c, on, brand, el: h('label', { class: 'row spread sl-chan' }, h('span', { class: 'row' }, on, h('b', {}, `#${c.name}`), c.shared ? h('span', { class: 'pill' }, 'Slack Connect') : null, c.private ? h('span', { class: 'muted small' }, 'private') : null), brand) };
    });
    const team = h('input', { type: 'text', value: (st.team || []).join(', '), placeholder: 'U0123ABC, U0456DEF', style: { width: '100%' } });
    const every = h('input', { type: 'number', min: 1, max: 60, value: st.everyMin || 3, style: { width: '70px' } });
    const auto = h('input', { type: 'checkbox', checked: st.autoBrief !== false });
    X.put(list,
      rows.length ? rows.map((r) => r.el) : h('p', { class: 'muted small' }, 'The app isn’t in any channel yet. In Slack, type /invite @Email Studio in a client channel, then come back.'),
      h('label', { class: 'stack' }, h('span', { class: 'small' }, 'Your team’s Slack member IDs (their messages are never requests)'), team),
      h('label', { class: 'row sl-auto' }, auto, h('span', {}, h('b', {}, 'Turn new requests into briefs by themselves'), h('span', { class: 'muted small' }, ' · only in channels tied to a brand. Feedback and approvals still wait for you, since they need the right email. No Claude usage.'))),
      h('div', { class: 'row' }, h('span', {}, 'Check every'), every, h('span', {}, 'minutes')),
      X.act('Save channels', async () => {
        await X.api('/api/slack', { method: 'PUT', body: { channels: rows.filter((r) => r.on.checked).map((r) => ({ id: r.c.id, name: r.c.name, brand: r.brand.value || null })), team: team.value.split(/[\s,]+/).filter(Boolean), everyMin: Number(every.value), autoBrief: auto.checked } });
        await loadSlack(X);
        X.toast('Saved. The studio checks them now and every few minutes.');
        X.refresh();
      }, 'small primary'));
  })();
  return card;
}
