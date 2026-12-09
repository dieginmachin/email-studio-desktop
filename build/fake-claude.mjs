#!/usr/bin/env node
// A stand-in for the `claude` CLI, for pipeline self-tests (no AI, no Figma, no usage). Never shipped.
// Set EMAIL_STUDIO_CLAUDE=<path to this file>. It answers --version, auth status, mcp get, and -p runs
// (reads the prompt, writes the files a real agent would write, streams a few events, returns structured output).
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
// FAKE_CLAUDE_SLOW_MS: hold every job's run open that long (not sign-in checks, the chat or help), so the demo shows a job in motion (the activity command)
if (Number(process.env.FAKE_CLAUDE_SLOW_MS) && process.argv.includes('-p') && !process.argv.includes('--include-partial-messages')) { const end = process.exit.bind(process); process.exit = (c) => setTimeout(() => end(c), Number(process.env.FAKE_CLAUDE_SLOW_MS)); }

const argv = process.argv.slice(2);
if (argv[0] === '--version') { console.log('9.9.9 (Claude Code stand-in)'); process.exit(0); }
if (argv[0] === 'auth') { console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max' })); process.exit(0); }
if (argv[0] === 'mcp' && argv[1] === 'get') { console.log('figma:\n  Scope: User config\n  Status: ✔ Connected\n  Type: http\n  URL: https://mcp.figma.com/mcp'); process.exit(0); }
if (argv[0] === 'mcp') process.exit(0);

let prompt = '';
process.stdin.on('data', (d) => (prompt += d));
process.stdin.on('end', () => {
  // the in-app chat: streams an answer word by word with the studio tools it would use, remembers the session it resumes.
  // It reads the demo studio's own emails, names them as [[brand/id]] (the app shows those as live cards), and a message
  // that asks to build an attached email really queues the stand-in build, so the page has something live to show.
  // the Help center: a short answer from the guide extracts in the prompt, streamed, with the markers the page turns into buttons
  if (process.env.EMAIL_STUDIO_HELP === '1') {
    const ev = (o) => process.stdout.write(JSON.stringify(o) + '\n');
    const q = (prompt.match(/\nQuestion: (.+)$/s)?.[1] || '').trim();
    const first = prompt.match(/### \[\[ch:([^\]]+)\]\] (.+)/);
    const tour = /klaviyo/i.test(q) ? 'klaviyo' : /referenc|screenshot|source/i.test(q) ? 'references' : /setup|onboard/i.test(q) ? 'setup' : null;
    const text = first
      ? `Stand-in answer about “${q}”: it is covered in **${first[2].split(' › ').pop()}**.\n\n1. Open the page.\n2. Follow the steps there.\n\n[[ch:${first[1]}]]${tour ? `\n[[tour:${tour}]]` : ''}${/klaviyo|setup/i.test(q) ? '\n[[go:settings]]' : ''}`
      : 'The guide does not cover that. Ask the studio’s own Claude with ⌘K.';
    (async () => {
      for (const w of text.split(/(?<= )/)) { ev({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: w } } }); await new Promise((r) => setTimeout(r, 12)); }
      ev({ type: 'result', subtype: 'success', is_error: false, result: text, total_cost_usd: 0.001 });
      process.exit(0);
    })();
    return;
  }
  if (argv.includes('--include-partial-messages')) {
    const ev = (o) => process.stdout.write(JSON.stringify(o) + '\n');
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const r = argv.indexOf('--resume');
    const session = r >= 0 ? argv[r + 1] : `fake-session-${Date.now().toString(36)}`;
    const page = (argv[argv.indexOf('--append-system-prompt') + 1] || '').match(/looking at: (.+)\./)?.[1] || 'nothing';
    const tool = (name, input = {}) => ev({ type: 'assistant', session_id: session, message: { content: [{ type: 'tool_use', name: `mcp__email-studio__${name}`, input }] } });
    const stream = async (text) => {
      ev({ type: 'stream_event', session_id: session, event: { type: 'message_start' } });
      for (const w of text.split(/(?<= )/)) { ev({ type: 'stream_event', session_id: session, event: { type: 'content_block_delta', delta: { type: 'text_delta', text: w } } }); await wait(22); }
    };
    // a lead set up in the chat's card: say back what the card settled, so the demo and the self-test can see it arrived
    if (prompt.includes('LEAD SETUP.')) {
      const brand = prompt.match(/- Brand: (.+?) · /)?.[1] || '?';
      const ws = prompt.match(/- Filed in: the workspace "([^"]+)"/)?.[1] || '?';
      const card = prompt.match(/brand card is saved at (\S+)\./)?.[1] || '?';
      const go = /pressed “Build now”/.test(prompt) ? 'build' : 'plan';
      (async () => {
        tool('studio_api', { method: 'GET', path: '/api/brief-template' });
        await stream(`Stand-in answer: ${brand} is set up in **${ws}** (card: ${card}). ${go === 'build' ? 'The builds would be queued now.' : 'Here is where the plan would go, then I would ask for the go.'}`);
        ev({ type: 'result', session_id: session, subtype: 'success', is_error: false, result: '', total_cost_usd: 0.002 });
        process.exit(0);
      })();
      return;
    }
    (async () => {
      const cwd = process.cwd();
      const [said, attached = ''] = prompt.split('\n\nAttached from the studio');
      const refs = [...attached.matchAll(/\[([a-z0-9-]+)\/([A-Za-z0-9_.-]+)\]/g)].map((m) => ({ brand: m[1], id: m[2] }));
      const layout = attached.match(/Layout “([^”]+)”/)?.[1] || null;
      const emails = [];
      try {
        const { readdirSync } = await import('node:fs');
        for (const b of readdirSync(join(cwd, 'brands'))) {
          const dir = join(cwd, 'brands', b, 'emails');
          if (b.startsWith('_') || !existsSync(dir)) continue;
          for (const id of readdirSync(dir)) { try { emails.push({ brand: b, id, ...JSON.parse(readFileSync(join(dir, id, 'status.json'), 'utf8')) }); } catch {} }
        }
      } catch {}
      ev({ type: 'system', subtype: 'init', session_id: session });
      await wait(250);
      tool('studio_status');
      await wait(450);
      let text;
      if (refs.length && /\b(build|design|make|queue)\b/i.test(said)) {
        const e = refs[0];
        let port = null;
        try { port = JSON.parse(readFileSync(argv[argv.indexOf('--mcp-config') + 1], 'utf8')).mcpServers['email-studio'].env.EMAIL_STUDIO_PORT; } catch {}
        tool('studio_email', e);
        await wait(500);
        tool('studio_run', { type: 'build', brand: e.brand, target: e.id });
        if (port) await fetch(`http://127.0.0.1:${port}/api/jobs`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-studio': '1' }, body: JSON.stringify({ type: 'build', brand: e.brand, target: e.id, title: `Build · ${emails.find((x) => x.brand === e.brand && x.id === e.id)?.title || e.id}` }) }).catch(() => {});
        await wait(400);
        text = `Queued the build for [[${e.brand}/${e.id}]]${layout ? `, starting from “${layout}”` : ''}. The Maker has it now; the Bouncer checks the copy when it lands. You can follow it in the studio room on the right.`;
      } else if (refs.length) {
        for (const e of refs.slice(0, 3)) { tool('studio_email', e); await wait(420); }
        text = `Stand-in Claude${r >= 0 ? ' (resumed)' : ''}: I opened ${refs.length === 1 ? 'it' : `all ${refs.length}`}.\n\n${refs.slice(0, 3).map((e) => `- [[${e.brand}/${e.id}]]`).join('\n')}\n\nYou said “${said.trim().slice(0, 80)}” on ${page}.`;
      } else {
        tool('studio_emails');
        await wait(420);
        const rank = (e) => (e.state === 'review' || e.state === 'built' ? 0 : e.state === 'approved' ? 2 : 1);
        const top = emails.sort((a, b) => rank(a) - rank(b)).slice(0, 3);
        text = `Stand-in Claude${r >= 0 ? ` (resumed ${session})` : ''}: you said “${said.trim().slice(0, 80)}” on ${page}.${top.length ? `\n\nThese are first in line:\n\n${top.map((e) => `- ${e.title || e.id} [[${e.brand}/${e.id}]]`).join('\n')}` : ''}`;
      }
      await stream(text);
      ev({ type: 'result', subtype: 'success', is_error: false, session_id: session, result: text, total_cost_usd: 0.01 });
      process.exit(0);
    })();
    return;
  }
  const ev = (o) => process.stdout.write(JSON.stringify(o) + '\n');
  const say = (text) => ev({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
  const use = (name, input) => ev({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });
  let out = {};
  const cwd = process.cwd();
  let m;
  if ((m = prompt.match(/Task: fit a brief[\s\S]*?read the\s+brief as written: (\S+\.source\.md)/))) {
    // the intake sorter: one studio brief per "## Email N" heading, else one; copy kept as it was written
    const src = readFileSync(join(cwd, m[1]), 'utf8');
    use('Read', { file_path: m[1] });
    const parts = src.split(/^##\s*Email\s*\d+.*$/m).slice(1);
    const one = (txt, i) => {
      const subject = (txt.match(/Subject:\s*(.+)/i) || [])[1] || (txt.match(/Hero:\s*(.+)/i) || [])[1] || `Email ${i + 1}`;
      return { name: subject, markdown: `# Studio brief\n\nEmail: ${subject}\nSend date: 0${i + 1}/12/2026\nTemplate: 261020 (NW) Fall Layers\n\nSubject: ${subject}\nPreview: ${(txt.match(/Preview:\s*(.+)/i) || [])[1] || 'Stand-in preview'}\n\n## Hero\nHeadline: ${subject}\n`, missing: [] };
    };
    const briefs = parts.length > 1 ? parts.map(one) : [one(src, 0)];
    out = { summary: `${briefs.length} stand-in brief${briefs.length > 1 ? 's' : ''}.`, briefs, questions: [] };
  } else if (/Health check/.test(prompt)) {
    use('mcp__figma__whoami', {});
    out = { figmaUser: 'Stand-in User', ok: true, note: '' };
  } else if ((m = prompt.match(/Task: extract the brand "([^"]+)" \(folder brands\/([^/]+)\//))) {
    use('Read', { file_path: `brands/${m[2]}/site.json` });
    writeFileSync(join(cwd, 'brands', m[2], 'library.json'), JSON.stringify({ emails: [{ id: '1:2', name: '261020 (NW) Fall Layers', date: '2026-10-20' }] }, null, 2));
    writeFileSync(join(cwd, 'brands', m[2], 'BRAND.md'), `# ${m[1]}\n\n## Identity\n- Stand-in identity.\n`);
    out = { emails: 1, hardRules: 4, softRules: 0, summary: 'Stand-in extraction.', questions: ['Connect the board for the rules sweep.'] };
  } else if ((m = prompt.match(/Task: learn the brand "([^"]+)" \(folder brands\/([^/]+)\//))) {
    use('Bash', { command: `node tools/figma.mjs frames ${m[2]}` });
    writeFileSync(join(cwd, 'brands', m[2], 'library.json'), JSON.stringify([{ id: '1:2', name: '261020 (NW) Fall Layers', rows: 'HERO · TXT · TRIO · FOOTER' }], null, 2));
    out = { emails: 1, hardRules: 4, softRules: 1, summary: 'Stand-in digest of 1 email.', questions: [] };
  } else if ((m = prompt.match(/Task: plan the week of (\S+) for "[^"]+" \(folder brands\/([^/]+)\//))) {
    const [, week, slug] = m;
    use('Bash', { command: `node tools/pm.mjs week ${slug} --week ${week}` });
    const plan = { brand: slug, week, madeAt: new Date().toISOString(), emails: [{ id: '101', title: 'Winter Layers', send: week, state: 'ready', mode: 'free', precedent: { name: '261020 (NW) Fall Layers', nodeId: '1:2' }, why: ['hero unused for 9 sends'], flags: [], questions: [] }, { id: '103', title: 'Holiday Hours', send: week, state: 'missing', mode: 'free', precedent: null, why: [], flags: ['no subject'], questions: ['What are the store hours?'] }], questions: [{ to: 'client', text: 'Holiday Hours: what are the store hours, and the subject line?' }] };
    mkdirSync(join(cwd, 'brands', slug, 'weeks'), { recursive: true });
    writeFileSync(join(cwd, 'brands', slug, 'weeks', `${week}.json`), JSON.stringify(plan, null, 2));
    out = { week, summary: 'Stand-in plan.', emails: plan.emails.map((e) => ({ id: e.id, title: e.title, send: e.send, state: e.state, mode: e.mode, precedent: e.precedent?.name || '', why: e.why.join('; ') })), questions: ['Holiday Hours: store hours?'] };
  } else if ((m = prompt.match(/(?:Task: build the email for brief (\S+) of "[^"]+"|Task: make version (\d+) of email (\S+) of "[^"]+")/))) {
    const id = m[1] || m[3];
    const version = m[2] ? Number(m[2]) : 1;
    const slug = prompt.match(/brands\/([a-z0-9-]+)\/emails\//)[1];
    const dir = join(cwd, 'brands', slug, 'emails', id);
    mkdirSync(dir, { recursive: true });
    use('ReadMcpResourceTool', { uri: 'skill://figma/figma-use/SKILL.md' });
    use('mcp__figma__use_figma', { description: 'Clone the precedent into In review' });
    say('Cloned the precedent and swapped the copy.');
    const nodeId = `9:${version}`;
    writeFileSync(join(dir, 'build.json'), JSON.stringify({ fileKey: 'AbCdEf123', nodeId, version, precedent: { nodeId: '1:2' }, uploadedImages: ['abc'], briefCopy: ['Layers for the cold snap'], products: [], rows: [{ name: 'Hero', provenance: 'Observed' }], blockers: [], figmaUrl: `https://www.figma.com/design/AbCdEf123/?node-id=9-${version}` }, null, 2));
    writeFileSync(join(dir, 'DECISION.md'), `# Why this design (v${version})\n- stand-in\n`);
    writeFileSync(join(dir, 'REPORT.md'), `Built v${version} (stand-in).\n`);
    writeFileSync(join(dir, 'preflight.json'), JSON.stringify({ verdict: 'UNVERIFIED', checks: [{ id: 'rows', label: 'Reshuffle only', result: 'PASS', detail: '' }], blockers: [], evidence: {}, substitutions: [] }));
    out = { nodeId, figmaUrl: `https://www.figma.com/design/AbCdEf123/?node-id=9-${version}`, verdict: 'UNVERIFIED', summary: `Stand-in v${version}.`, blockers: [] };
  } else if ((m = prompt.match(/Task: check the copy of email (\S+) of "[^"]+" \(version (\d+)\)/))) {
    // the reviewer: saves the copy verbatim, runs the real extract + bounce (tools/copy.mjs), writes REVIEW.md
    const id = m[1];
    const slug = prompt.match(/brands\/([a-z0-9-]+)\/emails\//)[1];
    const rdir = join(cwd, 'brands', slug, 'emails', id, 'review');
    mkdirSync(rdir, { recursive: true });
    const fx = new URL('./fixtures/copy-check/', import.meta.url);
    const comments = JSON.parse(readFileSync(join(rdir, '..', 'comments.json'), 'utf8'));
    use('Read', { file_path: `brands/${slug}/emails/${id}/comments.json` });
    writeFileSync(join(rdir, 'copy.txt'), readFileSync(new URL('brief.raw.txt', fx)));
    if (!existsSync(join(rdir, 'design.json'))) writeFileSync(join(rdir, 'design.json'), readFileSync(new URL('design.json', fx)));
    const patches = JSON.parse(readFileSync(new URL('patches.json', fx), 'utf8'));
    patches.accepted = JSON.parse(readFileSync(join(rdir, 'accepted.json'), 'utf8'));
    writeFileSync(join(rdir, 'patches.json'), JSON.stringify(patches, null, 1));
    use('Bash', { command: `node tools/copy.mjs extract ${slug} ${id} brands/${slug}/emails/${id}/review/copy.txt` });
    import(new URL(`file://${join(cwd, 'tools', 'copy.mjs')}`).href).then((c) => {
      const brief = c.extract(readFileSync(join(rdir, 'copy.txt'), 'utf8'), { source: 'copy.txt', label: 'Copy v2 (stand-in)' });
      writeFileSync(join(rdir, 'brief.json'), JSON.stringify(brief, null, 1));
      const rep = c.bounce(brief, JSON.parse(readFileSync(join(rdir, 'design.json'), 'utf8')), patches);
      writeFileSync(join(rdir, 'report.json'), JSON.stringify(rep, null, 1));
      writeFileSync(join(rdir, 'REVIEW.md'), `# Copy check\n${rep.verdict} · ${rep.blocking} blocking · ${comments.comments.length} comments read\n`);
      finish({ copyVerdict: rep.verdict, summary: `Stand-in copy check: ${rep.verdict}.`, copySource: 'copy.txt', patches: patches.patches.length, notChecked: [] });
    });
    return;
  } else if (/Task: read the new references/.test(prompt)) {
    const ids = [...prompt.matchAll(/^- id (\S+) · (\S+)/gm)];
    for (const x of ids) use('Read', { file_path: x[2] });
    const KIND = ['Welcome', 'Sale', 'Launch', 'Product'];
    const PAT = [['Split hero', 'Product grid 2×2'], ['Full-bleed hero', 'Discount code block'], ['Text-first hero', 'Reviews / UGC'], ['Single product spotlight']];
    out = { items: ids.map((x, i) => ({ id: x[1], title: `Stand-in reference ${i + 1}`, kind: KIND[i % 4], patterns: PAT[i % 4], note: 'Stand-in note: one clear hero, then the products.' })) };
  } else if (/Task: write the presentation/.test(prompt)) {
    const refs = [...prompt.matchAll(/^\d+\. ref (\S+) · ([^·\n]+)/gm)];
    const fig = /Then build it in Figma, file (\S+):/.exec(prompt);
    if (fig) use('mcp__figma__use_figma', { description: 'Build the presentation slides' });
    out = { summary: 'Stand-in summary: three layouts, one decision each.', figmaUrl: fig ? `https://www.figma.com/design/${fig[1].replace(/:$/, '')}/?node-id=9-1` : '', slides: refs.map((x) => ({ ref: x[1], headline: `Why ${x[2].trim().slice(0, 40)} works`, points: ['The hero says the offer in one line.', 'Products sit in a grid the brand already uses.', 'Decide: keep the reviews row or cut it.'] })) };
  } else if (/Task: draw the dossier of the reference/.test(prompt)) {
    const f = /file (\S+), frame (\S+)\)/.exec(prompt);
    use('mcp__figma__use_figma', { description: 'Draw the dossier frame' });
    out = { ok: true, figmaUrl: `https://www.figma.com/design/${f?.[1] || 'FILE'}/?node-id=9-9`, summary: 'Dossier drawn (stand-in).' };
  } else if (/approved email/.test(prompt)) {
    use('mcp__figma__use_figma', { description: 'Move to Approved' });
    out = { ok: true, summary: 'Moved (stand-in).' };
  } else out = {};
  finish(out);
});

function finish(out) {
  const ev = (o) => process.stdout.write(JSON.stringify(o) + '\n');
  const cost = 0.0123;
  setTimeout(() => {
    ev({ type: 'result', subtype: 'success', is_error: false, result: 'ok', structured_output: out, session_id: 'fake-session', duration_ms: 300, total_cost_usd: cost, num_turns: 3, usage: { input_tokens: 100, output_tokens: 50 }, modelUsage: { 'claude-stand-in': { costUSD: cost } }, permission_denials: [] });
    process.exit(0);
  }, 300);
}
