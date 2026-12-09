// 3 · Save: what got approved, by brand, and the library those designs go back into (so the next design can build from them).
//   Approved · every approved design not yet in its brand's library, newest first, with Figma and the review
//   Library  · per brand, the latest templates (approved by the client, or submitted from the studio)
import { designTab } from './stage.js';

const V = { root: null, stage: null, lib: null, brand: '', X: null };

export async function viewSave(main, X) {
  V.X = X;
  main.classList.add('main-save');
  if (!V.root) V.root = X.h('div', { class: 'sv' });
  main.append(V.root);
  draw();
  try { [V.stage, V.lib] = await Promise.all([X.api('/api/stage'), X.api('/api/library')]); } catch (e) { return X.toast(e.message, true); }
  if (V.root.isConnected) draw();
}

function draw() {
  const X = V.X, h = X.h;
  const approved = (V.stage?.items || []).filter((x) => x.state === 'approved');
  const brands = (V.lib?.brands || []).filter((b) => b.templates?.length);
  const names = Object.fromEntries(brands.map((b) => [b.slug, b.name]));
  const pick = (b) => !V.brand || b === V.brand;
  const byBrand = new Map();
  for (const x of approved.filter((x) => pick(x.brand))) { const k = x.brand || 'other'; if (!byBrand.has(k)) byBrand.set(k, []); byBrand.get(k).push(x); }
  const thumb = (src, fb, alt) => h('img', { src: src || fb || '', alt, loading: 'lazy', onerror: (e) => { if (fb && e.target.src !== location.origin + fb) e.target.src = fb; else e.target.style.visibility = 'hidden'; } });

  X.put(V.root,
    h('div', { class: 'bf-head' },
      h('div', {}, h('h2', {}, 'Save'), h('p', { class: 'muted small' }, 'Approved designs, and the library they go back into for the next brief.')),
      h('div', { class: 'row' }, h('select', { 'aria-label': 'Brand', onchange: (e) => { V.brand = e.target.value; draw(); } },
        h('option', { value: '' }, 'Every brand'), brands.map((b) => h('option', { value: b.slug, selected: V.brand === b.slug }, b.name))))),
    h('section', { class: 'sv-sec' },
      h('h3', {}, h('span', { class: 'dot ok' }), `Approved · ${[...byBrand.values()].flat().length}`),
      !V.stage ? h('p', { class: 'muted' }, 'Loading…')
        : !byBrand.size ? h('p', { class: 'muted small' }, 'Nothing approved yet. Approve a design in Review and it lands here.')
          : [...byBrand].map(([b, list]) => h('div', { class: 'sv-brand' },
            h('h4', {}, names[b] || b, h('span', { class: 'muted small' }, ` · ${list.length}${names[b] ? '' : ` · ${list[0].group}`}`)),
            h('div', { class: 'sv-grid' }, list.map((x) => h('div', { class: 'sv-card' },
              h('button', { class: 'sv-pic', title: 'Open the review', onclick: () => { designTab('review', { open: x.key }); X.refresh(); } }, thumb(x.thumb, x.thumbFallback, x.title)),
              h('div', { class: 'sv-meta' }, h('b', {}, x.title), h('span', { class: 'muted small' }, `v${x.v}${x.at ? ` · ${X.ago(x.at)}` : ''}`)),
              h('div', { class: 'row' },
                x.figma ? h('a', { class: 'btn small ghost', href: x.figma, target: '_blank', rel: 'noopener' }, 'Figma ↗') : null,
                x.task ? h('a', { class: 'btn small ghost', href: x.task, target: '_blank', rel: 'noopener' }, 'Task ↗') : null))))))),
    h('section', { class: 'sv-sec' },
      h('h3', {}, h('span', { class: 'dot' }), 'Library'),
      !V.lib ? h('p', { class: 'muted' }, 'Loading…') : brands.filter((b) => pick(b.slug)).map((b) => {
        const t = [...b.templates].sort((a, c) => String(c.submittedAt || c.date || '').localeCompare(String(a.submittedAt || a.date || '')));
        const fresh = t.filter((x) => x.source === 'studio').length;
        return h('div', { class: 'sv-brand' },
          h('h4', {}, b.name, h('span', { class: 'muted small' }, ` · ${t.length} templates${fresh ? ` · ${fresh} from the studio` : ''}`),
            h('button', { class: 'small ghost', onclick: () => X.go('brands') }, 'Whole library →')),
          h('div', { class: 'sv-strip' }, t.slice(0, 10).map((x) => h('a', { class: `sv-lib${x.status === 'submitted' ? ' sub' : ''}`, href: `https://www.figma.com/design/${x.fileKey}/?node-id=${String(x.nodeId).replace(':', '-')}`, target: '_blank', rel: 'noopener', title: `${x.name}${x.status === 'submitted' ? ' · submitted, waiting on the client' : ''}` },
            thumb(x.thumb, null, x.title || x.name), h('span', { class: 'small' }, x.title || x.name)))));
      })));
}
