// The Review Desk page was first made as a claude.ai artifact. Inside the app it gets the same two things from here:
// "db" keeps decisions in studio/review-desk/<batch>/store.json through the app's API, and "comments" sends
// "Send to Claude" messages to the app's Claude panel (the page sits in an iframe; the app opens the panel).
(() => {
  const batch = decodeURIComponent((location.pathname.match(/\/desk\/([^/]+)\//) || [])[1] || '');
  const base = `/api/desk/${encodeURIComponent(batch)}/store/`;
  const call = async (path, opts = {}) => {
    const r = await fetch(base + path, { ...opts, headers: { 'content-type': 'application/json', 'x-studio': '1', ...(opts.headers || {}) } });
    if (!r.ok) throw Object.assign(new Error('store'), { code: `http_${r.status}` });
    return r.json();
  };
  const collection = (name) => ({
    doc: (id) => ({ set: (data) => call(`${name}/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(data) }) }),
    // live enough: read now, then every 4 s while the page is open (1.5 s for the fix progress)
    onSnapshot(cb, onErr) {
      let last = '';
      const tick = async () => {
        try {
          const docs = await call(name);
          const key = JSON.stringify(docs);
          if (key !== last) { last = key; cb({ docs: docs.map((d) => ({ id: d.id, data: () => d.data })) }); }
        } catch (e) { onErr && onErr(e); }
      };
      tick();
      const t = setInterval(tick, ['requests', 'after'].includes(name) ? 1500 : 4000); // requests carry the live fix progress
      return () => clearInterval(t);
    },
  });
  const db = { collection, doc: (path) => collection(path.split('/')[0]).doc(path.split('/')[1]) };
  const comments = {
    customAnchors: async () => { throw Object.assign(new Error('no anchors'), { code: 'unsupported' }); },
    canSendToClaude: async () => (window.parent !== window ? 'available' : 'no_session'),
    anchorFor: async () => ({ path: `desk-${Date.now()}` }),
    sendToClaude: async ({ text }) => { window.parent.postMessage({ type: 'desk-ask', batch, text }, location.origin); return { ok: true }; },
    create: async ({ text }) => { window.parent.postMessage({ type: 'desk-ask', batch, text }, location.origin); return { ok: true }; },
    openComposer: async () => {},
  };
  window.claude = { use: async (name) => ({ db, comments })[name] || null };
  // "Fix first" in the app: a real job (Claude edits a copy of the frame in Figma; the new render comes back to the desk)
  const api = async (path, body) => {
    const r = await fetch(`/api/desk/${encodeURIComponent(batch)}/${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-studio': '1' }, body: JSON.stringify(body) } : { headers: { 'x-studio': '1' } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `http ${r.status}`);
    return j;
  };
  window.DESK_APP = {
    // After approve: what can happen next, then approve and do the picked steps
    afterPlan: (id) => api(`after/${encodeURIComponent(id)}`),
    approve: (id, plan) => api(`after/${encodeURIComponent(id)}`, plan),
    fix: async (id, name, text, items = [], ask = '') => {
      const r = await fetch(`/api/desk/${encodeURIComponent(batch)}/fix`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-studio': '1' }, body: JSON.stringify({ id, name, text, items, ask }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `http ${r.status}`);
      return j;
    },
  };
})();
