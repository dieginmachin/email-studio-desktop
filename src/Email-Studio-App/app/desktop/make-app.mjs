#!/usr/bin/env node
// Puts "Email Studio" where people look for apps: ~/Applications/Email Studio.app on a Mac (Dock, Launchpad, Spotlight),
// a Start menu + desktop shortcut on Windows, an app menu entry on Linux. Each one runs desktop/open.mjs with this
// computer's Node. Run by the installer, and by Settings → "Add to Applications". Safe to run again (it replaces its own).
import { accessSync, constants, chmodSync, copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir, platform } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OPEN = join(HERE, 'open.mjs');
const NODE = process.execPath;
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const sh = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

export function makeApp({ dir } = {}) {
  const os = platform();
  if (os === 'darwin') {
    // /Applications (Launchpad, Finder sidebar) when this account can write there, else ~/Applications
    let apps = dir;
    if (!apps) { try { accessSync('/Applications', constants.W_OK); apps = '/Applications'; } catch { apps = join(homedir(), 'Applications'); } }
    const app = join(apps, 'Email Studio.app');
    rmSync(app, { recursive: true, force: true });
    mkdirSync(join(app, 'Contents', 'MacOS'), { recursive: true });
    mkdirSync(join(app, 'Contents', 'Resources'), { recursive: true });
    writeFileSync(join(app, 'Contents', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Email Studio</string>
  <key>CFBundleDisplayName</key><string>Email Studio</string>
  <key>CFBundleIdentifier</key><string>com.emaily.email-studio.app</string>
  <key>CFBundleExecutable</key><string>email-studio</string>
  <key>CFBundleIconFile</key><string>EmailStudio</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>2</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
LSUI</dict></plist>
`);
    // the newest Node and launcher win: an update moves the app, location.json follows it, open.mjs reads it
    const script = `#!/bin/bash
# Email Studio: starts the studio if needed and opens it in its own window.
NODE=${sh(NODE)}
OPEN=${sh(OPEN)}
LOC="$HOME/.email-studio/location.json"
if [ -f "$LOC" ]; then
  APP=$(/usr/bin/sed -n 's/.*"app": *"\\(.*\\)".*/\\1/p' "$LOC" | head -1)
  [ -n "$APP" ] && [ -f "$APP/app/desktop/open.mjs" ] && OPEN="$APP/app/desktop/open.mjs"
  [ -n "$APP" ] && [ -x "$APP/.runtime/node/bin/node" ] && NODE="$APP/.runtime/node/bin/node"
fi
[ -x "$NODE" ] || NODE="$(command -v node || echo /opt/homebrew/bin/node)"
exec "$NODE" "$OPEN"
`;
    // start.sh starts the studio and opens it; with --print it only prints the URL (what the native window uses)
    const start = join(app, 'Contents', 'Resources', 'start.sh');
    writeFileSync(start, script.replace('exec "$NODE" "$OPEN"', 'exec "$NODE" "$OPEN" "$@"'));
    chmodSync(start, 0o755);
    const exe = join(app, 'Contents', 'MacOS', 'email-studio');
    // a real Mac app (own window, Dock icon, menus) when the Command Line Tools can compile it; else a Chrome app window
    let native = false;
    try {
      execFileSync('xcrun', ['swiftc', '-O', '-o', exe, join(HERE, 'EmailStudio.swift'), '-framework', 'AppKit', '-framework', 'WebKit'], { stdio: 'ignore', timeout: 180000 });
      native = true;
    } catch {}
    if (native) {
      try { execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'ignore' }); } catch {}
    } else {
      writeFileSync(exe, `#!/bin/bash\nexec /bin/bash "$(dirname "$0")/../Resources/start.sh"\n`);
      chmodSync(exe, 0o755);
    }
    const plist = join(app, 'Contents', 'Info.plist');
    writeFileSync(plist, readFileSync(plist, 'utf8').replace('LSUI', native ? '' : '  <key>LSUIElement</key><true/>\n'));
    copyFileSync(join(HERE, 'EmailStudio.icns'), join(app, 'Contents', 'Resources', 'EmailStudio.icns'));
    try {
      execFileSync('touch', [app]); // Finder picks up the icon
    } catch {}
    return { ok: true, where: app, native };
  }
  if (os === 'win32') {
    const ps = (lnk) => `$s=(New-Object -ComObject WScript.Shell).CreateShortcut('${lnk.replace(/'/g, "''")}');$s.TargetPath='${NODE.replace(/'/g, "''")}';$s.Arguments='"${OPEN.replace(/'/g, "''")}"';$s.WorkingDirectory='${HERE.replace(/'/g, "''")}';$s.IconLocation='${join(HERE, 'EmailStudio.ico').replace(/'/g, "''")}';$s.WindowStyle=7;$s.Description='Email Studio';$s.Save()`;
    const start = join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Email Studio.lnk');
    const desk = join(homedir(), 'Desktop', 'Email Studio.lnk');
    const made = [];
    for (const lnk of [start, desk]) {
      try {
        execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps(lnk)], { windowsHide: true, stdio: 'ignore' });
        made.push(lnk);
      } catch {}
    }
    return { ok: made.length > 0, where: made.join(' + ') };
  }
  const apps = join(homedir(), '.local', 'share', 'applications');
  mkdirSync(apps, { recursive: true });
  const file = join(apps, 'email-studio.desktop');
  writeFileSync(file, `[Desktop Entry]\nType=Application\nName=Email Studio\nComment=Your week of emails, built before Monday\nExec="${NODE}" "${OPEN}"\nIcon=${join(HERE, '..', 'gui', 'icon-512.png')}\nTerminal=false\nCategories=Office;Graphics;\n`);
  chmodSync(file, 0o755);
  return { ok: true, where: file };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = makeApp({ dir: process.argv[2] || undefined });
  console.log(r.ok ? `Email Studio app: ${r.where}` : 'Could not add the Email Studio app.');
  process.exit(r.ok ? 0 : 1);
}
