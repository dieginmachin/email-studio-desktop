# Figma recipes (Plugin API inside the Figma MCP `use_figma` tool)

Read `skill://figma/figma-use/SKILL.md` first: it has the sandbox rules. These snippets follow them: async node
lookups, fonts loaded before text edits, one job per call. Replace the CAPS placeholders.

## 1. The studio page and its three sections (once per brand)
```js
let page = figma.root.children.find((p) => p.name === '🤖 Email Studio · BRAND');
if (!page) { page = figma.createPage(); page.name = '🤖 Email Studio · BRAND'; }
await figma.setCurrentPageAsync(page);
const ids = {};
let x = 0;
for (const [key, name] of [['review', '🟡 In review'], ['approved', '✅ Approved'], ['superseded', '🗄 Superseded']]) {
  let s = page.children.find((n) => n.type === 'SECTION' && n.name === name);
  if (!s) { s = figma.createSection(); s.name = name; page.appendChild(s); s.x = x; s.y = 0; s.resizeWithoutConstraints(4000, 3000); }
  x = s.x + s.width + 400;
  ids[key] = s.id;
}
return { pageId: page.id, sections: ids };
```

## 2. Clone the precedent into In review
```js
const src = await figma.getNodeByIdAsync('PRECEDENT_ID');
const section = await figma.getNodeByIdAsync('REVIEW_SECTION_ID');
const copy = src.clone();
section.appendChild(copy);
const right = section.children.filter((n) => n !== copy).reduce((m, n) => Math.max(m, n.x + n.width), 0);
copy.x = right + 200; copy.y = 200;
copy.name = 'YYMMDD (CODE) Title · v1';
if (copy.y + copy.height + 200 > section.height) section.resizeWithoutConstraints(Math.max(section.width, copy.x + copy.width + 1200), copy.y + copy.height + 400);
for (const n of copy.findAll((n) => n.visible === false && n.parent === copy)) n.remove(); // rows the precedent hid
return { id: copy.id, rows: copy.children.map((r) => ({ id: r.id, name: r.name, h: Math.round(r.height) })) };
```
## 2b. Rebuild from another file
The matcher may pick a design that lives in another Figma file (another brand, or the same client's other file). `clone()`
can't cross files, and an imageHash from another file renders blank. So:
1. In the source file, serialize the frame with `use_figma` (read-only): for every row top to bottom its name, size, fills,
   padding, auto-layout settings, and every child's type, size, position, text style and characters.
2. In this file, rebuild that tree on the studio page with the same structure (Row › Column › live text), sizes and spacing.
3. Then dress it in THIS email's brand: its colours, fonts, logo and photos (upload_assets with this email's own files),
   and the brief's copy. Nothing visual from the source brand stays: no colours, fonts, logos, photos or copy.
4. Note in DECISION.md: "Layout from <source name> (<brand>), rebuilt; look from <this brand / prospect card>".

Add a row: `const row = existingRow.clone(); frame.insertChild(frame.children.indexOf(existingRow) + 1, row);`
Reorder: `frame.insertChild(newIndex, row)`. Flip a horizontal row: reverse its children with `insertChild`.

## 3. Replace text, keeping styles
```js
const t = await figma.getNodeByIdAsync('TEXT_ID');
const fonts = t.characters.length ? t.getRangeAllFontNames(0, t.characters.length) : [t.fontName];
for (const f of fonts) await figma.loadFontAsync(f);
if (fonts.length === 1) t.characters = 'BRIEF COPY';
else { // mixed styles: keep the first style run's look for the new text
  const first = t.getStyledTextSegments(['fontName', 'fontSize', 'fills', 'letterCase'])[0];
  t.deleteCharacters(first.end, t.characters.length);
  t.insertCharacters(first.end, 'BRIEF COPY', 'BEFORE');
  t.deleteCharacters(0, first.end);
}
return t.characters;
```
Hide an empty slot: `node.visible = false`.

## 4. The "Why this design" card (outside the email: allowed)
```js
const email = await figma.getNodeByIdAsync('EMAIL_ID');
await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });
await figma.loadFontAsync({ family: 'Inter', style: 'Bold' });
const card = figma.createFrame();
card.name = 'Why this design · ' + email.name;
card.layoutMode = 'VERTICAL'; card.itemSpacing = 12; card.paddingLeft = card.paddingRight = card.paddingTop = card.paddingBottom = 32;
card.primaryAxisSizingMode = 'AUTO'; card.counterAxisSizingMode = 'FIXED'; card.resize(520, 100);
card.cornerRadius = 16; card.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
const line = (text, bold = false, size = 16) => { const n = figma.createText(); n.fontName = { family: 'Inter', style: bold ? 'Bold' : 'Regular' }; n.fontSize = size; n.characters = text; n.layoutAlign = 'STRETCH'; n.textAutoResize = 'HEIGHT'; card.appendChild(n); };
line('Why this design', true, 24);
for (const l of LINES) line(l); // precedent, decisions, row labels, flags
email.parent.appendChild(card); card.x = email.x + email.width + 80; card.y = email.y;
return card.id;
```

## 5. New version: old frame to Superseded
```js
const old = await figma.getNodeByIdAsync('OLD_ID');
const sup = await figma.getNodeByIdAsync('SUPERSEDED_SECTION_ID');
sup.appendChild(old); old.opacity = 0.5;
old.x = sup.children.filter((n) => n !== old).reduce((m, n) => Math.max(m, n.x + n.width), 0) + 200; old.y = 200;
return old.id;
```
Approve = the same move into `✅ Approved` at full opacity (and its card with it).

## Gotchas
- Image fills can stack: replace the whole `fills` array.
- Sections don't grow by themselves: `resizeWithoutConstraints`.
- Never edit the footer component or its instance overrides.
- A font that isn't installed can't be loaded: clone an approved text layer in the allowed font instead.
