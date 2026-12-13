#!/usr/bin/env bash
# Create the Android release signing key and upload it as GitHub Actions secrets.
# Run this ONCE, on the machine you'll keep the key on (needs: keytool, openssl, gh).
#
#   ./scripts/release-key.sh gd03champ/open-pi-manager
#
# BACK UP ~/.openpi-manager/ (e.g. in a password manager). If the key is lost,
# existing users can't install updates without uninstalling first.
set -euo pipefail
REPO="${1:?usage: release-key.sh <owner/repo>}"
DIR="$HOME/.openpi-manager"
mkdir -p "$DIR" && chmod 700 "$DIR"

if [ ! -f "$DIR/release.jks" ]; then
  PW=$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-28)
  keytool -genkeypair -keystore "$DIR/release.jks" -storetype PKCS12 -alias openpi \
    -keyalg RSA -keysize 4096 -validity 10950 -storepass "$PW" -keypass "$PW" \
    -dname "CN=OpenPi Manager, O=gd03.me, C=IN" >/dev/null 2>&1
  printf 'PIM_KEYSTORE_FILE=%s\nPIM_KEYSTORE_PASSWORD=%s\nPIM_KEY_ALIAS=openpi\nPIM_KEY_PASSWORD=%s\n' "$DIR/release.jks" "$PW" "$PW" > "$DIR/release.env"
  chmod 600 "$DIR/release.jks" "$DIR/release.env"
  echo "Created $DIR/release.jks"
else
  echo "Using existing $DIR/release.jks"
fi

# shellcheck disable=SC1091
. "$DIR/release.env"
base64 < "$DIR/release.jks" | tr -d '\n' | gh secret set ANDROID_KEYSTORE_BASE64 -R "$REPO"
printf %s "$PIM_KEYSTORE_PASSWORD" | gh secret set ANDROID_KEYSTORE_PASSWORD -R "$REPO"
printf %s "$PIM_KEY_ALIAS" | gh secret set ANDROID_KEY_ALIAS -R "$REPO"
printf %s "$PIM_KEY_PASSWORD" | gh secret set ANDROID_KEY_PASSWORD -R "$REPO"
gh secret list -R "$REPO"
keytool -list -keystore "$DIR/release.jks" -storepass "$PIM_KEYSTORE_PASSWORD" | grep 'SHA-256'
echo "Done. Back up $DIR somewhere safe."
