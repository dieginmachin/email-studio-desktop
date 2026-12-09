#!/usr/bin/env node
// The desktop app's launcher: starts the studio in the background if it isn't running, then opens it in its own app
// window (Chrome, Edge, Brave or Chromium in app mode: no tabs, no address bar), or the default browser if none.
// "Email Studio" in Applications / the Start menu runs this. Closing the window keeps the studio running.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const HOME = process.env.EMAIL_STUDIO_HOME || join(homedir(), '.email-studio');
const json = (f) => {
  try {
    return JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
};

// the newest app the studio remembers (an update unzipped elsewhere), else this one
const loc = json(join(HOME, 'location.json'));
const appRoot = loc?.app && existsSync(join(loc.app, 'app', 'server', 'server.mjs')) ? loc.app : resolve(HERE, '..', '..');
const server = join(appRoot, 'app', 'server', 'server.mjs');
const studio = process.env.EMAIL_STUDIO_DIR || loc?.studio || null;

async function ping(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(1200) });
    return (await r.json()).app === 'email-studio';
  } catch {
    return false;
  }
}
async function running() {
  const port = studio ? json(join(studio, 'data', 'server.json'))?.port : null;
  for (const p of [...new Set([port, 4545].filter(Boolean))]) if (await ping(p)) return p;
  return null;
}

let port = await running();
if (!port) {
  spawn(process.execPath, [server, '--background', '--no-open'], { detached: true, stdio: 'ignore', cwd: appRoot, windowsHide: true }).unref();
  for (let i = 0; i < 60 && !port; i++) {
    await new Promise((r) => setTimeout(r, 250));
    port = await running();
  }
}
if (!port) {
  console.error('The Email Studio did not start. Open "Start Email Studio" in its folder to see why.');
  process.exit(1);
}
const url = `http://localhost:${port}`;
if (process.argv.includes('--print')) {
  console.log(url);
  process.exit(0);
}

const os = platform();
const quiet = { detached: true, stdio: 'ignore', windowsHide: true };
const appArgs = [`--app=${url}`, '--new-window'];
function tryMac() {
  for (const b of ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium', 'Arc']) {
    try {
      execFileSync('open', ['-Ra', b], { stdio: 'ignore' });
      spawn('open', ['-na', b, '--args', ...appArgs], quiet).unref();
      return true;
    } catch {}
  }
  spawn('open', [url], quiet).unref();
  return true;
}
function tryWin() {
  const pf = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const exes = [['Microsoft', 'Edge', 'Application', 'msedge.exe'], ['Google', 'Chrome', 'Application', 'chrome.exe'], ['BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe']];
  for (const e of exes) for (const base of pf) {
    const f = join(base, ...e);
    if (existsSync(f)) {
      spawn(f, appArgs, quiet).unref();
      return true;
    }
  }
  spawn('cmd', ['/c', 'start', '', url], quiet).unref();
  return true;
}
function tryLinux() {
  for (const b of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser']) {
    try {
      execFileSync('which', [b], { stdio: 'ignore' });
      spawn(b, appArgs, quiet).unref();
      return true;
    } catch {}
  }
  spawn('xdg-open', [url], quiet).unref();
  return true;
}
(os === 'darwin' ? tryMac : os === 'win32' ? tryWin : tryLinux)();
