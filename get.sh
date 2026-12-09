#!/bin/bash
# Email Studio in one line (macOS, Linux):
#   bash -c "$(curl -fsSL https://raw.githubusercontent.com/dieginmachin/email-studio-desktop/main/get.sh)"
#
# Downloads the latest release from GitHub into ~/email-studio/<version>, unzips it and runs its installer.
# Nothing is deleted: an older version stays where it is, and your studio (brands, emails, settings) is kept and
# opened by the new version. EMAIL_STUDIO_INSTALL_DIR picks another folder; EMAIL_STUDIO_NO_INSTALL=1 only downloads.
set -eu
REPO="dieginmachin/email-studio-desktop"
DEST="${EMAIL_STUDIO_INSTALL_DIR:-$HOME/email-studio}"

echo "Email Studio: finding the latest version on GitHub…"
API="$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest")" || { echo "Couldn't reach GitHub. Check your internet and try again."; exit 1; }
URL="$(printf '%s' "$API" | grep -o '"browser_download_url": *"[^"]*\.zip"' | head -1 | sed 's/.*"\(https[^"]*\)"$/\1/')"
[ -n "$URL" ] || { echo "Couldn't find the download on GitHub: https://github.com/$REPO/releases/latest"; exit 1; }
NAME="$(basename "$URL" .zip)"

mkdir -p "$DEST"
if [ -d "$DEST/$NAME/Email-Studio-App" ]; then
  echo "$NAME is already in $DEST."
else
  TMP="$(mktemp -d)"
  echo "Downloading $NAME…"
  curl -fSL --progress-bar -o "$TMP/email-studio.zip" "$URL"
  unzip -q "$TMP/email-studio.zip" -d "$DEST"
  rm -rf "$TMP"
  echo "Unzipped into $DEST/$NAME"
fi
# a download from the web is quarantined on a Mac: the installer and launchers would be blocked
[ "$(uname)" = "Darwin" ] && xattr -dr com.apple.quarantine "$DEST/$NAME" 2>/dev/null || true

APP="$DEST/$NAME/Email-Studio-App"
if [ "${EMAIL_STUDIO_NO_INSTALL:-}" = "1" ]; then echo "READY $APP"; exit 0; fi
cd "$APP"
exec bash ./install.sh
