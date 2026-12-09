# Email Studio in one line (Windows PowerShell):
#   irm https://raw.githubusercontent.com/dieginmachin/email-studio-desktop/main/get.ps1 | iex
#
# Downloads the latest release from GitHub into %USERPROFILE%\email-studio\<version>, unzips it and runs its installer.
# Nothing is deleted: an older version stays where it is, and your studio is kept and opened by the new version.
$ErrorActionPreference = 'Stop'
$repo = 'dieginmachin/email-studio-desktop'
$dest = if ($env:EMAIL_STUDIO_INSTALL_DIR) { $env:EMAIL_STUDIO_INSTALL_DIR } else { Join-Path $HOME 'email-studio' }
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Write-Host 'Email Studio: finding the latest version on GitHub...'
$rel = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest"
$asset = $rel.assets | Where-Object { $_.name -like '*.zip' } | Select-Object -First 1
if (-not $asset) { throw "Couldn't find the download on GitHub: https://github.com/$repo/releases/latest" }
$name = [IO.Path]::GetFileNameWithoutExtension($asset.name)
New-Item -ItemType Directory -Force -Path $dest | Out-Null
$app = Join-Path $dest "$name\Email-Studio-App"
if (Test-Path $app) { Write-Host "$name is already in $dest." }
else {
  $zip = Join-Path $env:TEMP $asset.name
  Write-Host "Downloading $name..."
  Invoke-WebRequest $asset.browser_download_url -OutFile $zip -UseBasicParsing
  Expand-Archive -Path $zip -DestinationPath $dest -Force
  Remove-Item $zip
  Write-Host "Unzipped into $dest\$name"
}
Get-ChildItem -Path (Join-Path $dest $name) -Recurse | Unblock-File
if ($env:EMAIL_STUDIO_NO_INSTALL -eq '1') { Write-Host "READY $app"; return }
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $app 'install.ps1')
