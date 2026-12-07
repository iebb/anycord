#!/usr/bin/env bash
set -euo pipefail

work=${1:?Provide an archive directory}
version=$(node -p "require('./package.json').version")
build=$(awk '/CURRENT_PROJECT_VERSION =/ {gsub(/;/, "", $3); print $3}' ios/App/App.xcodeproj/project.pbxproj | sort -u)
[[ "$build" =~ ^[1-9][0-9]*$ ]]
npm run desktop:package -- --platform=mas --arch=universal --build-number="$build"

archive="$work/Anycord.xcarchive"
mkdir -p "$archive/Products/Applications"
app="$archive/Products/Applications/Anycord.app"
ditto release/Anycord-mas-universal/Anycord.app "$app"
codesign --verify --deep --strict "$app"
lipo "$app/Contents/MacOS/Anycord" -verify_arch arm64 x86_64
lipo "$app/Contents/Frameworks/Electron Framework.framework/Electron Framework" -verify_arch arm64 x86_64
codesign -d --entitlements - --xml "$app" > "$work/access.plist" 2>/dev/null
helper="$app/Contents/Frameworks/Anycord Helper (Renderer).app"
codesign -d --entitlements - --xml "$helper" > "$work/helper.plist" 2>/dev/null

python3 - "$archive" "$version" "$build" "$APPLE_TEAM_ID" <<'PY'
import datetime, pathlib, plistlib, sys

archive, version, build, team = sys.argv[1:]
archive = pathlib.Path(archive)
with (archive / 'Products/Applications/Anycord.app/Contents/Info.plist').open('rb') as f:
    info = plistlib.load(f)
bundle = 'chat.anycord.client'
assert info['CFBundleIdentifier'] == bundle and info['CFBundleVersion'] == build and info['CFBundleShortVersionString'] == version
assert info['ElectronTeamID'] == team and info['ITSAppUsesNonExemptEncryption'] is False
assert info['CFBundleSupportedPlatforms'] == ['MacOSX'] and info['LSApplicationCategoryType'] == 'public.app-category.social-networking'
with (archive.parent / 'access.plist').open('rb') as f:
    access = plistlib.load(f)
for key in ['app-sandbox', 'network.client', 'network.server', 'files.user-selected.read-write', 'device.audio-input', 'device.camera']:
    assert access['com.apple.security.' + key] is True, key
assert team + '.' + bundle in access['com.apple.security.application-groups']
with (archive.parent / 'helper.plist').open('rb') as f:
    helper = plistlib.load(f)
assert helper['com.apple.security.app-sandbox'] and helper['com.apple.security.inherit']
properties = {key: info[key] for key in ('CFBundleIdentifier', 'CFBundleShortVersionString', 'CFBundleVersion')}
properties.update(ApplicationPath='Applications/Anycord.app', Architectures=['arm64', 'x86_64'], Team=team, SigningIdentity='-')
with (archive / 'Info.plist').open('wb') as f:
    plistlib.dump(dict(ArchiveVersion=2, ApplicationProperties=properties, CreationDate=datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None),
                      Name='Anycord', SchemeName='Anycord'), f)
PY
ditto -c -k --keepParent "$archive" "$work/Anycord-macOS-store.xcarchive.zip"
