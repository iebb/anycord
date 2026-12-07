#!/usr/bin/env bash
set -euo pipefail

work="$RUNNER_TEMP/store"
bundle=chat.anycord.client
version=${TAG#v}
archive="$work/Anycord.xcarchive"
platform=${STORE_PLATFORM:-IOS}
case "$platform" in
  IOS) info="$archive/Products/Applications/App.app/Info.plist"; flight_path=ios ;;
  MAC_OS) info="$archive/Products/Applications/Anycord.app/Contents/Info.plist"; flight_path=macos; [[ "$OPERATION" == upload ]] ;;
  *) exit 2 ;;
esac
test "$(plutil -extract CFBundleIdentifier raw "$info")" = "$bundle"
test "$(plutil -extract CFBundleShortVersionString raw "$info")" = "$version"
build=$(plutil -extract CFBundleVersion raw "$info")

if [[ "$1" == check ]]; then
  missing=()
  for key in ASC_KEY_ID ASC_ISSUER_ID ASC_PRIVATE_KEY; do
    if [[ -z "${!key:-}" ]]; then missing+=("$key"); fi
  done
  if (( ${#missing[@]} )); then
    if [[ -z "${APPLE_TEAM_ID:-}" ]]; then missing+=(APPLE_TEAM_ID); fi
    printf 'Anycord %s (%s) is awaiting Kitta configuration: %s\n' "$version" "$build" "${missing[*]}" | tee -a "$GITHUB_STEP_SUMMARY"
    [[ "$OPERATION" == check ]]
    exit
  fi
  asc apps list --bundle-id "$bundle" > "$work/apps.json"
  app=$(jq -er --arg bundle "$bundle" '[.data[] | select(.attributes.bundleId == $bundle)] | if length == 1 then first.id elif length == 0 then "" else error("Ambiguous app record") end' "$work/apps.json")
  if [[ -z "$app" ]]; then
    if [[ "$OPERATION" == submit ]]; then
      ids=$(asc bundle-ids list --identifier "$bundle")
      if jq -e '.data | length == 0' <<< "$ids" > /dev/null; then
        asc bundle-ids create --identifier "$bundle" --name Anycord --platform IOS
      fi
    fi
    printf "Kitta's API key cannot see an app record for %s. In App Store Connect, open Apps → New App or grant this key access to the existing record.\n" "$bundle" | tee -a "$GITHUB_STEP_SUMMARY"
    [[ "$OPERATION" == check ]]
    exit
  fi
  [[ "$app" =~ ^[0-9]+$ ]]
  echo "STORE_APP_ID=$app" >> "$GITHUB_ENV"
  echo "Kitta's key can access [Anycord in App Store Connect](https://appstoreconnect.apple.com/apps/$app/distribution). Release $version ($build)." | tee -a "$GITHUB_STEP_SUMMARY"
  if [[ -z "${APPLE_TEAM_ID:-}" ]]; then
    echo 'Signing a new build requires APPLE_TEAM_ID.' | tee -a "$GITHUB_STEP_SUMMARY"
  fi
  exit 0
fi

[[ "$1" == "$OPERATION" && ( "$1" == upload || "$1" == submit ) ]]
: "${STORE_APP_ID:?Kitta app record missing}"
target=(--app "$STORE_APP_ID" --version "$version" --platform "$platform")
asc builds list "${target[@]}" --build-number "$build" --processing-state all > "$work/builds.json"
if jq -e '.data | length == 0' "$work/builds.json" > /dev/null; then
  if ! [[ "${APPLE_TEAM_ID:-}" =~ ^[A-Z0-9]{10}$ ]]; then
    echo 'Set the 10-character APPLE_TEAM_ID to sign this new build.' >&2
    exit 1
  fi
  umask 077
  keyfile=$(mktemp "$RUNNER_TEMP/anycord-key.XXXXXXXX")
  trap 'rm -f "$keyfile"' EXIT
  printf '%s\n' "$ASC_PRIVATE_KEY" > "$keyfile"
  options="$work/ExportOptions.plist"
  plutil -create xml1 "$options"
  plutil -insert method -string app-store-connect "$options"
  destination=export
  if [[ "$platform" == MAC_OS ]]; then
    # Xcode signs the MAS app and installer with the team's distribution identities.
    destination=upload
    # The installed app and the files Xcode adds while signing must be readable by every user.
    umask 022
    chmod -R a+rX "$archive/Products/Applications/Anycord.app"
    codesign --verify --deep --strict "$archive/Products/Applications/Anycord.app"
    test "$(plutil -extract ITSAppUsesNonExemptEncryption raw -expect bool "$info")" = false
    asc versions list --app "$STORE_APP_ID" --platform MAC_OS --limit 1 > "$work/mac-versions.json"
    if jq -e '.data | length == 0' "$work/mac-versions.json" > /dev/null; then
      asc versions create "${target[@]}" --release-type MANUAL --if-exists skip > /dev/null ||
        echo 'Could not add the macOS platform to the app record. Checking whether Apple accepts the TestFlight upload.' >&2
    fi
  fi
  plutil -insert destination -string "$destination" "$options"
  plutil -insert signingStyle -string automatic "$options"
  plutil -insert teamID -string "$APPLE_TEAM_ID" "$options"
  plutil -insert manageAppVersionAndBuildNumber -bool NO "$options"
  xcodebuild -exportArchive -archivePath "$archive" -exportPath "$work/export" \
    -exportOptionsPlist "$options" -allowProvisioningUpdates \
    -authenticationKeyPath "$keyfile" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID"
  rm -f "$keyfile"
fi

if [[ "$platform" == IOS ]] && jq -e '.data | length == 0' "$work/builds.json" > /dev/null; then
  shopt -s nullglob
  ipas=("$work"/export/*.ipa)
  [[ ${#ipas[@]} == 1 ]]
  ipa=${ipas[0]}
  ditto -x -k "$ipa" "$work/signed"
  apps=("$work"/signed/Payload/*.app)
  [[ ${#apps[@]} == 1 ]]
  signed=${apps[0]}
  codesign --verify --deep --strict "$signed"
  codesign -dv --verbose=4 "$signed" 2> "$work/signature.txt"
  grep -Fxq "TeamIdentifier=$APPLE_TEAM_ID" "$work/signature.txt"
  test "$(plutil -extract CFBundleIdentifier raw "$signed/Info.plist")" = "$bundle"
  test "$(plutil -extract CFBundleVersion raw "$signed/Info.plist")" = "$build"
  test "$(plutil -extract CFBundleShortVersionString raw "$signed/Info.plist")" = "$version"
  if (( build >= 7 )); then
    test "$(plutil -extract ITSAppUsesNonExemptEncryption raw -expect bool "$signed/Info.plist")" = false
  fi
  executable=$(plutil -extract CFBundleExecutable raw "$signed/Info.plist")
  sdk=$(xcrun vtool -arch arm64 -show-build "$signed/$executable" | awk '$1 == "sdk" {print $2}')
  if ! [[ "$sdk" =~ ^[0-9]+([.][0-9]+)*$ ]] || (( ${sdk%%.*} < 27 )); then
    echo "::error::The signed iOS executable reports SDK '$sdk'. Rebuild with iOS SDK 27 or later before uploading."
    exit 1
  fi
  asc builds upload --app "$STORE_APP_ID" --ipa "$ipa" --if-exists skip --wait
  echo "Uploaded Anycord $version ($build), built with iOS SDK $sdk." >> "$GITHUB_STEP_SUMMARY"
fi

asc builds wait "${target[@]}" --build-number "$build" --timeout 35m --fail-on-invalid
if [[ "$OPERATION" == upload ]]; then
  if (( build >= 7 )); then
    asc builds list "${target[@]}" --build-number "$build" --processing-state all --fields version,processingState,usesNonExemptEncryption > "$work/processed.json"
    build_id=$(jq -er --arg build "$build" '.data[] | select(.attributes.version == $build and .attributes.processingState == "VALID" and .attributes.usesNonExemptEncryption == false) | .id' "$work/processed.json")
    asc testflight beta-groups list --app "$STORE_APP_ID" --internal --paginate > "$work/internal-groups.json"
    # Apple distributes to automatic groups. A manual internal group can be selected by ID.
    group_id=$(jq -er --arg chosen "${TESTFLIGHT_INTERNAL_GROUP_ID:-}" '
      [.data[] | select(.attributes.isInternalGroup)] |
      if $chosen != "" then first(.[] | select(.id == $chosen)) // error("Unknown internal TestFlight group")
      elif length == 1 then first else {} end |
      if .attributes.hasAccessToAllBuilds then "" else .id // "" end' "$work/internal-groups.json")
    if [[ -n "$group_id" ]]; then
      asc testflight beta-groups list --build-id "$build_id" > "$work/build-groups.json"
      if ! jq -e --arg id "$group_id" 'any(.data[]; .id == $id)' "$work/build-groups.json" > /dev/null; then
        asc builds add-groups --build-id "$build_id" --group "$group_id" > /dev/null
      fi
    fi
  fi
  echo "Apple processed Anycord $version ($build) for $platform. [View TestFlight](https://appstoreconnect.apple.com/apps/$STORE_APP_ID/testflight/$flight_path)." | tee -a "$GITHUB_STEP_SUMMARY"
  exit 0
fi
asc versions list "${target[@]}" --include build > "$work/versions.json"
state=$(jq -r '.data[0].attributes | .appVersionState // .appStoreState // empty' "$work/versions.json")
case "$state" in
  WAITING_FOR_REVIEW|IN_REVIEW|PENDING_DEVELOPER_RELEASE|PENDING_APPLE_RELEASE|PROCESSING_FOR_DISTRIBUTION|READY_FOR_DISTRIBUTION|READY_FOR_SALE)
    jq -e --arg build "$build" '.data[0].relationships.build.data.id as $id | any(.included[]?; .id == $id and .attributes.version == $build)' "$work/versions.json" > /dev/null
    echo "Anycord $version ($build) is already recorded by Apple as $state." | tee -a "$GITHUB_STEP_SUMMARY"
    exit 0 ;;
esac
asc versions create "${target[@]}" --release-type MANUAL --if-exists skip > /dev/null
asc versions attach-build "${target[@]}" --build-number "$build"
version_id=$(asc versions list "${target[@]}" | jq -er '.data | select(length == 1) | first.id')
asc localizations create --version "$version_id" --locale en-US --if-exists skip > /dev/null
asc localizations list --version "$version_id" --locale en-US --include appScreenshotSets > "$work/locale.json"
locale=$(jq -er '.data | select(length == 1) | first.id' "$work/locale.json")
fields=()
for field in description keywords; do
  if jq -e --arg field "$field" '(.data[0].attributes[$field] // "") == ""' "$work/locale.json" > /dev/null; then
    fields+=("--$field" "$(jq -er --arg field "$field" '.[$field]' app-store/en-US.json)")
  fi
done
if (( ${#fields[@]} )); then asc localizations update --id "$locale" "${fields[@]}" > /dev/null; fi
for slot in IPHONE_69 IPAD_PRO_3GEN_129; do
  api_slot=$(jq -er '.apiDisplayType // .displayType' "$work/$slot.json")
  set_id=$(jq -r --arg slot "$api_slot" '.included[]? | select(.type == "appScreenshotSets" and .attributes.screenshotDisplayType == $slot) | .id' "$work/locale.json")
  if [[ -n "$set_id" ]]; then
    asc screenshots list --set-id "$set_id" --fields fileName,assetDeliveryState --paginate > "$work/slot.json"
    if jq -e 'any(.data[]?; .attributes.assetDeliveryState.state == "COMPLETE")' "$work/slot.json" > /dev/null; then continue; fi
  fi
  asc screenshots upload --version-localization "$locale" --device-type "$slot" --path "$work/listing/$slot" --skip-existing
done
asc validate --app "$STORE_APP_ID" --version-id "$version_id" --output table
review=("${target[@]}" --build-number "$build")
asc review submit "${review[@]}" --dry-run > "$work/review-plan.json"
jq -e --arg version "$version_id" 'all(.reviewItems[]?; .type == "appStoreVersions" and .id == $version)' "$work/review-plan.json" > /dev/null
asc review submit "${review[@]}" --confirm > "$work/receipt.json"
submission=$(jq -er '.submissionId' "$work/receipt.json")
echo "Apple accepted Anycord $version ($build) for review. Submission ID: $submission." | tee -a "$GITHUB_STEP_SUMMARY"
