# =============================================================================
#  Email Studio: installer for Windows 10 / 11 (64-bit)
#  Double-click "Install Email Studio.bat" (it runs this script). No administrator rights needed.
#
#  6 steps, each skipped when it's already done:
#    1. checks your computer
#    2. Node.js 22 (only if this computer has no Node 20+), into this folder, checked against nodejs.org's checksums
#    3. Claude Code, with Anthropic's official installer
#    4. you sign in to Claude yourself, in your browser
#    5. connects Figma to Claude Code (you allow it yourself, in your browser)
#    6. creates your studio folder and the "Start Email Studio" launcher, then opens the studio
#  Everything is logged to install.log.
# =============================================================================
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Here
$Log = Join-Path $Here 'install.log'
$NodeVersion = '22.12.0'
$Runtime = Join-Path $Here '.runtime'
"Email Studio installer · $(Get-Date) · $([Environment]::OSVersion.VersionString)" | Out-File $Log -Encoding utf8

function Step($n, $msg) { Write-Host ""; Write-Host "[$n/6] $msg" -ForegroundColor White; "== step ${n}: $msg" | Add-Content $Log }
function Ok($msg) { Write-Host "  √ $msg" -ForegroundColor Green; "ok: $msg" | Add-Content $Log }
function Info($msg) { Write-Host "  $msg" }
function Warn($msg) { Write-Host "  ! $msg" -ForegroundColor Yellow; "warn: $msg" | Add-Content $Log }
function Fail($msg, $hint) {
  Write-Host ""; Write-Host "  x $msg" -ForegroundColor Red
  if ($hint) { Write-Host "    $hint" }
  Write-Host ""; Write-Host "  The last lines of install.log:" -ForegroundColor DarkGray
  Get-Content $Log -Tail 8 | ForEach-Object { Write-Host "    $_" -ForegroundColor DarkGray }
  Write-Host ""; Write-Host "  Fix it and run the installer again: finished steps are skipped."
  "FAIL: $msg" | Add-Content $Log
  exit 1
}
function Get-File($url, $out) { Invoke-WebRequest -Uri $url -OutFile $out -UseBasicParsing }
function Find-Claude {
  $c = Get-Command claude -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  foreach ($p in @("$env:USERPROFILE\.local\bin\claude.exe", "$env:USERPROFILE\.claude\local\claude.exe")) { if (Test-Path $p) { return $p } }
  return $null
}
function Node-Ok($exe) { try { & $exe -e "process.exit(Number(process.versions.node.split('.')[0])>=20?0:1)"; return $LASTEXITCODE -eq 0 } catch { return $false } }

Write-Host ""; Write-Host "  Email Studio installer" -ForegroundColor White
Write-Host "  Your week of emails, built in Figma from the emails your brands already approved." -ForegroundColor DarkGray

# -----------------------------------------------------------------------------
Step 1 'Checking your computer'
if (-not [Environment]::Is64BitOperatingSystem) { Fail 'Email Studio needs 64-bit Windows.' }
Ok "Windows $([Environment]::OSVersion.Version)"
$drive = (Get-Item $Here).PSDrive
$freeMb = [math]::Round($drive.Free / 1MB)
if ($freeMb -lt 800) { Fail "Not enough free disk space ($freeMb MB)." 'Email Studio needs about 800 MB.' }
Ok "$freeMb MB free"
if ($Here -match 'OneDrive') { Warn 'This folder is inside OneDrive. Move it to a short local path (e.g. C:\Users\you\email-studio) for speed.' }
if ($Here -match 'Downloads') { Warn "You're running it inside Downloads. Consider moving the folder somewhere permanent first: the studio lives next to it." }

# -----------------------------------------------------------------------------
Step 2 'Node.js (the engine the studio runs on)'
$Node = $null
$local = Join-Path $Runtime 'node\node.exe'
$sys = Get-Command node -ErrorAction SilentlyContinue
if ((Test-Path $local) -and (Node-Ok $local)) { $Node = $local; Ok "Node.js $(& $Node -v) (in this folder)" }
elseif ($sys -and -not $env:ES_FORCE_NODE_DOWNLOAD -and (Node-Ok $sys.Source)) { $Node = $sys.Source; Ok "Node.js $(& $Node -v) is already on this computer" }
else {
  $name = "node-v$NodeVersion-win-x64"
  $tmp = Join-Path $env:TEMP "email-studio-$([guid]::NewGuid())"
  New-Item -ItemType Directory -Path $tmp | Out-Null
  Info "Downloading Node.js $NodeVersion from nodejs.org…"
  try { Get-File "https://nodejs.org/dist/v$NodeVersion/$name.zip" "$tmp\node.zip"; Get-File "https://nodejs.org/dist/v$NodeVersion/SHASUMS256.txt" "$tmp\SHASUMS256.txt" } catch { Fail "Couldn't download Node.js." 'Check your internet connection.' }
  $want = ((Get-Content "$tmp\SHASUMS256.txt") | Where-Object { $_ -match " $name.zip$" }) -replace '\s+.*$', ''
  $got = (Get-FileHash "$tmp\node.zip" -Algorithm SHA256).Hash.ToLower()
  if (-not $want -or $want -ne $got) { Fail "The Node.js download doesn't match nodejs.org's checksum." 'Run the installer again.' }
  Ok 'Download verified (SHA-256)'
  if (Test-Path (Join-Path $Runtime 'node')) { Remove-Item -Recurse -Force (Join-Path $Runtime 'node') }
  New-Item -ItemType Directory -Force -Path $Runtime | Out-Null
  Info 'Unpacking…'
  Expand-Archive "$tmp\node.zip" -DestinationPath $Runtime -Force
  Rename-Item (Join-Path $Runtime $name) 'node'
  Remove-Item -Recurse -Force $tmp
  $Node = $local
  Ok "Node.js $(& $Node -v) installed into this folder"
}
"node: $Node" | Add-Content $Log

# -----------------------------------------------------------------------------
Step 3 "Claude Code (Anthropic's official installer)"
$Claude = Find-Claude
if ($Claude) { Ok "Claude Code is already installed: $(& $Claude --version)" }
else {
  Info 'Installing Claude Code with the official installer from claude.ai…'
  try { & powershell.exe -NoProfile -ExecutionPolicy Bypass -Command 'irm https://claude.ai/install.ps1 | iex' *>> $Log } catch { }
  $env:Path = "$env:USERPROFILE\.local\bin;$env:Path"
  $Claude = Find-Claude
  if (-not $Claude) { Fail 'Claude Code could not be installed.' 'Install it by hand in PowerShell:  irm https://claude.ai/install.ps1 | iex   then run this installer again.' }
  Ok "Claude Code installed: $(& $Claude --version)"
}
# make "claude" work in new windows too
$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
$claudeDir = Split-Path -Parent $Claude
if ($userPath -notlike "*$claudeDir*") { [Environment]::SetEnvironmentVariable('Path', "$claudeDir;$userPath", 'User') }
if ($env:ANTHROPIC_API_KEY) { Warn 'ANTHROPIC_API_KEY is set: Claude Code may bill that API key instead of your Claude plan.' }

# -----------------------------------------------------------------------------
Step 4 'Signing in to Claude'
function Signed-In { try { (& $Claude auth status --json 2>$null | Out-String) -match '"loggedIn":\s*true' } catch { $false } }
if (Signed-In) { Ok "You're signed in to Claude" }
else {
  Info 'You need a Claude Pro, Max or Team plan (or an Anthropic Console account).'
  Info 'Your browser opens on claude.ai: sign in there yourself. This installer never sees your password.'
  $a = Read-Host '  Press Enter to sign in (or type s and Enter to do it later in the studio)'
  if ($a -ne 's') { & $Claude auth login }
  if (Signed-In) { Ok 'Signed in' } else { Warn "Not signed in yet. The studio's setup has a Sign in button for later." }
}

# -----------------------------------------------------------------------------
Step 5 'Connecting Figma to Claude Code'
$fig = (& $Claude mcp get figma 2>&1 | Out-String)
$fig | Add-Content $Log
if ($fig -notmatch 'URL:') {
  Info "Adding Figma's official connection (mcp.figma.com)…"
  & $Claude mcp add --transport http --scope user figma https://mcp.figma.com/mcp *>> $Log
  $fig = (& $Claude mcp get figma 2>&1 | Out-String)
}
if ($fig -match 'Connected' -and $fig -notmatch 'needs auth') { Ok 'Figma is connected' }
else {
  Info 'Your browser opens on figma.com: sign in and press Allow. Use the Figma account that can edit your brands'' files.'
  $a = Read-Host '  Press Enter to connect Figma (or type s and Enter to do it later in the studio)'
  if ($a -ne 's') { & $Claude mcp login figma }
  if ((& $Claude mcp get figma 2>&1 | Out-String) -match 'Connected') { Ok 'Figma is connected' } else { Warn "Figma isn't connected yet. The studio's setup has a Connect Figma button for later." }
}

# Claude <-> the studio: lets any Claude chat see what the studio is doing and act in it.
# Registered once at a fixed path; the app copies its newest connector there every time it starts.
$esHome = Join-Path $env:USERPROFILE '.email-studio'
New-Item -ItemType Directory -Force -Path $esHome | Out-Null
Copy-Item (Join-Path $Here 'app\server\mcp.mjs') (Join-Path $esHome 'mcp.mjs') -Force
& $Claude mcp get email-studio *> $null
if ($LASTEXITCODE -eq 0) { Ok 'Claude is connected to the studio' }
else {
  & $Claude mcp add --scope user email-studio -- $Node (Join-Path $esHome 'mcp.mjs') *>> $Log
  if ($LASTEXITCODE -eq 0) { Ok 'Claude is connected to the studio (ask Claude: what is the studio doing?)' } else { Warn "Couldn't connect Claude to the studio. The studio still works on its own." }
}

# -----------------------------------------------------------------------------
Step 6 'Creating your studio and the Start Email Studio launcher'
& $Node (Join-Path $Here 'app\server\server.mjs') --init *>> $Log
if ($LASTEXITCODE -ne 0) { Fail "Couldn't create the studio folder." 'See install.log.' }
Ok "Your studio is ready (its folder is shown in the app: Settings -> Open studio folder). Your brands, rules and emails live there: back it up."
& $Node (Join-Path $Here 'app\desktop\make-app.mjs') *>> $Log
if ($LASTEXITCODE -eq 0) { Ok 'Added Email Studio to the Start menu and your desktop' } else { Warn "Couldn't add the Email Studio shortcut. Start Email Studio still works." }
$launch = Join-Path $Here 'Start Email Studio.bat'
$nodeDir = Split-Path -Parent $Node
@'
@echo off
rem Opens the Email Studio (no installation). Keep this window open while you work.
rem Works from wherever this folder is (you can move it): it uses the Node.js in .runtime\ if there is one.
cd /d "%~dp0"
set "PATH=%~dp0.runtime\node;%USERPROFILE%\.local\bin;%PATH%"
where node >nul 2>nul || (echo Node.js is missing: run the installer again ^(Install Email Studio.bat^). & pause & exit /b 1)
node "app\server\server.mjs" %*
pause
'@ | Out-File $launch -Encoding ascii
Ok 'Created "Start Email Studio.bat": next time, open that instead of the installer'

Write-Host ""
Write-Host "  All set. The Email Studio opens in your browser and walks you through the rest (about 5 minutes)." -ForegroundColor Green
Write-Host "  Keep this window open while you work. Close it to stop the studio." -ForegroundColor DarkGray
if ($env:ES_INSTALL_NO_START) { exit 0 }
$env:Path = "$nodeDir;$claudeDir;$env:Path"
& $Node (Join-Path $Here 'app\server\server.mjs')
