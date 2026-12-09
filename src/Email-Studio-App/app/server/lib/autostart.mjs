// "Start the Email Studio when I log in" (opt-in, per user, no admin rights):
// macOS LaunchAgent · Windows Startup folder · Linux XDG autostart. The app runs in the background without opening a tab.
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { LOGS_DIR, SERVER_DIR, STUDIO_DIR } from './paths.mjs';

const LABEL = 'com.emaily.email-studio';
const node = process.execPath;
const server = join(SERVER_DIR, 'server.mjs');

function target() {
  const p = platform();
  if (p === 'darwin') return join(homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
  if (p === 'win32') return join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Email Studio.cmd');
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'autostart', 'email-studio.desktop');
}

export function autostartStatus() {
  return { supported: true, enabled: existsSync(target()), file: target() };
}

const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function setAutostart(on) {
  const file = target();
  if (!on) {
    if (platform() === 'darwin') execFile('launchctl', ['unload', file], () => {});
    if (existsSync(file)) unlinkSync(file);
    return autostartStatus();
  }
  const p = platform();
  if (p === 'darwin') {
    mkdirSync(join(homedir(), 'Library', 'LaunchAgents'), { recursive: true });
    writeFileSync(file, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${xml(node)}</string><string>${xml(server)}</string><string>--background</string></array>
  <key>EnvironmentVariables</key><dict>
    <key>EMAIL_STUDIO_DIR</key><string>${xml(STUDIO_DIR)}</string>
    <key>PATH</key><string>${xml(`${join(homedir(), '.local', 'bin')}:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin`)}</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>${xml(join(LOGS_DIR, 'background.log'))}</string>
  <key>StandardErrorPath</key><string>${xml(join(LOGS_DIR, 'background.log'))}</string>
</dict></plist>
`);
  } else if (p === 'win32') {
    writeFileSync(file, `@echo off\r\nset "EMAIL_STUDIO_DIR=${STUDIO_DIR}"\r\nstart "" /min "${node}" "${server}" --background\r\n`);
  } else {
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, `[Desktop Entry]\nType=Application\nName=Email Studio\nExec=env EMAIL_STUDIO_DIR="${STUDIO_DIR}" "${node}" "${server}" --background\nX-GNOME-Autostart-enabled=true\n`);
  }
  return autostartStatus();
}
