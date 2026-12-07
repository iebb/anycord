#!/usr/bin/env bash
# A fresh installation has no account or login token on these two screens.
set -euo pipefail
udid=$1
dir=$2
scale=$3
mkdir -p "$dir"

observe() {
  local name=$1 expected=$2
  for attempt in {1..24}; do
    xcrun simctl io "$udid" screenshot "$dir/$name.png" 2>/dev/null
    if tesseract "$dir/$name.png" "$dir/$name" -l eng --psm 11 2>/dev/null &&
        grep -Eiq "$expected" "$dir/$name.txt"; then return 0; fi
    sleep 2
  done
  echo "The iOS simulator did not show $name." >&2
  return 1
}

observe welcome 'Use QR code'
grep -Fqi 'Direct to Telegram' "$dir/welcome.txt"
# Read the button position from the installed app. XCUITest also tries its accessibility name.
tesseract "$dir/welcome.png" "$dir/buttons" -l eng --psm 11 tsv 2>/dev/null
point=$(awk -F '\t' -v scale="$scale" '
  tolower($12) == "log" || tolower($12) == "login" {
    print int(($7+$9/2)/scale), int(($8+$10/2)/scale); found=1; exit
  }
  tolower($12) == "qr" {
    # The QR button sits below the 50-point login button and an 8-point gap.
    x=int(($7+$9/2)/scale); y=int(($8+$10/2)/scale-58)
  }
  END {if (!found && x>0 && y>0) print x, y}' "$dir/buttons.tsv")
if [[ ! "$point" =~ ^[0-9]+[[:space:]][0-9]+$ ]]; then
  echo "Could not locate the login buttons on the simulator." >&2
  exit 1
fi
read -r x y <<< "$point"
harness="$dir/harness"
mkdir -p "$harness"
cp "$(dirname "$0")"/ios-ui/* "$harness/"
cp ios/App/App/ComposerWebView.swift "$harness/"
node scripts/iphone-reference-server.mjs dist-mobile/nodejs/www "$dir/port" "$udid" > "$dir/fixture.log" 2>&1 &
fixture_pid=$!
trap 'kill "$fixture_pid" 2>/dev/null || true' EXIT
for attempt in {1..15}; do [[ -s "$dir/port" ]] && break; sleep 1; done
origin="http://127.0.0.1:$(cat "$dir/port")"
printf '%s' "$origin" > "$harness/Origin.txt"
plutil -create xml1 "$harness/TapPoint.plist"
plutil -insert x -integer "$x" "$harness/TapPoint.plist"
plutil -insert y -integer "$y" "$harness/TapPoint.plist"
command -v xcodegen >/dev/null || brew install xcodegen
xcodegen generate --spec "$harness/project.yml" --project "$harness"
test_status=0
xcodebuild test -project "$harness/AnycordScreenCheck.xcodeproj" -scheme AnycordScreenCheck \
  -destination "platform=iOS Simulator,id=$udid" -parallel-testing-enabled NO \
  -derivedDataPath "$dir/Derived" -resultBundlePath "$dir/ScreenCheck.xcresult" CODE_SIGN_IDENTITY=- || test_status=$?
xcrun xcresulttool export attachments --path "$dir/ScreenCheck.xcresult" --output-path "$dir/attachments"
if (( test_status != 0 )); then
  jq -r '.. | objects | select(.exportedFileName and ((.suggestedHumanReadableName // "") | startswith("Anycord-"))) | [.exportedFileName, .suggestedHumanReadableName] | @tsv' "$dir/attachments/manifest.json" |
    while IFS=$'\t' read -r file label; do cp "$dir/attachments/$file" "$dir/${label%%_*}.png"; done
  exit "$test_status"
fi
for screen in login keyboard-login keyboard-dark keyboard-light keyboard-onyx keyboard-system-dark keyboard-system-light; do
  filename=$(jq -er --arg name "Anycord-$screen" 'first(.. | objects | select((.suggestedHumanReadableName // "") | startswith($name)) | .exportedFileName)' "$dir/attachments/manifest.json")
  cp "$dir/attachments/$filename" "$dir/$screen.png"
done
tesseract "$dir/login.png" "$dir/login" -l eng --psm 11 2>/dev/null
grep -Fqi 'Welcome back' "$dir/login.txt"
grep -Fqi 'Phone number' "$dir/login.txt"

if [[ -f scripts/iphone-reference-server.mjs && -f "$harness/capture.js" ]]; then
  xcrun simctl install "$udid" "$dir/Derived/Build/Products/Debug-iphonesimulator/ScreenHost.app"
  xcrun simctl status_bar "$udid" override --time '9:46' --dataNetwork wifi --wifiBars 3 --cellularBars 4 --batteryState discharging --batteryLevel 24
  xcrun simctl privacy "$udid" grant photos chat.anycord.qa.host
  # Import images into this disposable simulator so PhotoKit renders actual device assets.
  sips -s format jpeg public/welcome.webp --out "$dir/fixture-photo.jpg" >/dev/null
  xcrun simctl addmedia "$udid" "$dir/fixture-photo.jpg" public/icon-512.png "$dir/welcome.png" "$dir/login.png"
  for screen in channels messages chat expressions attachments photo-selection; do
    xcrun simctl terminate "$udid" chat.anycord.qa.host 2>/dev/null || true
    SIMCTL_CHILD_ANYCORD_CAPTURE_URL="$origin/?screen=$screen" xcrun simctl launch "$udid" chat.anycord.qa.host
    for attempt in {1..75}; do
      curl -fs "$origin/ready/$screen" >/dev/null && break
      sleep 1
    done
    xcrun simctl io "$udid" screenshot "$dir/$screen.png"
    if ! curl -fs "$origin/ready/$screen" >/dev/null; then
      cat "$dir/fixture.log" >&2
      echo "The signed-in $screen screen did not finish rendering." >&2
      exit 1
    fi
    tesseract "$dir/$screen.png" "$dir/$screen" -l eng --psm 11 2>/dev/null
  done
  grep -Eiq 'Emoji|Stickers' "$dir/expressions.txt"
  grep -Eiq 'Photos|Files' "$dir/attachments.txt"
  grep -Fqi 'Community' "$dir/channels.txt"
  grep -Fqi 'Add Friends' "$dir/messages.txt"
  grep -Eiq 'bring the prints|studio!' "$dir/chat.txt"
fi
