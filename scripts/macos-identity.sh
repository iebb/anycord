#!/usr/bin/env bash
set -euo pipefail
# The App Store workflow also uses the team ID, even without a Developer ID certificate.
if [[ -z "${MACOS_CERTIFICATE_P12:-}${MACOS_CERTIFICATE_PASSWORD:-}${APPLE_ID:-}${APPLE_APP_SPECIFIC_PASSWORD:-}" ]]; then
  echo 'Building with a local ad-hoc signature.'
  exit 0
fi
: "${MACOS_CERTIFICATE_P12:?Missing Developer ID Application certificate}" "${MACOS_CERTIFICATE_PASSWORD:?Missing certificate password}"
: "${APPLE_ID:?Missing notarization Apple ID}" "${APPLE_APP_SPECIFIC_PASSWORD:?Missing notarization password}" "${APPLE_TEAM_ID:?Missing Apple team ID}"
umask 077
keychain="$RUNNER_TEMP/anycord-signing.keychain-db"
cert="$RUNNER_TEMP/anycord-signing.p12"
trap 'rm -f "$cert"' EXIT
password=$(openssl rand -hex 32)
security create-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 3600 "$keychain"
security unlock-keychain -p "$password" "$keychain"
printf '%s' "$MACOS_CERTIFICATE_P12" | /usr/bin/base64 -D > "$cert"
security import "$cert" -k "$keychain" -P "$MACOS_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
security list-keychains -d user -s "$keychain" "$HOME/Library/Keychains/login.keychain-db"
identity=$(security find-identity -v -p codesigning "$keychain" | awk '/"Developer ID Application:/{print $2; exit}')
test -n "$identity"
echo "MACOS_SIGN_IDENTITY=$identity" >> "$GITHUB_ENV"
