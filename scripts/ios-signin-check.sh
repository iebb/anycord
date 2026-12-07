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
plutil -create xml1 "$harness/TapPoint.plist"
plutil -insert x -integer "$x" "$harness/TapPoint.plist"
plutil -insert y -integer "$y" "$harness/TapPoint.plist"
command -v xcodegen >/dev/null || brew install xcodegen
xcodegen generate --spec "$harness/project.yml" --project "$harness"
xcodebuild test -project "$harness/AnycordScreenCheck.xcodeproj" -scheme AnycordScreenCheck \
  -destination "platform=iOS Simulator,id=$udid" -parallel-testing-enabled NO \
  -derivedDataPath "$dir/Derived" -resultBundlePath "$dir/ScreenCheck.xcresult" CODE_SIGN_IDENTITY=-
xcrun xcresulttool export attachments --path "$dir/ScreenCheck.xcresult" --output-path "$dir/attachments"
filename=$(jq -er 'first(.. | objects | select((.suggestedHumanReadableName // "") | startswith("Anycord-login")) | .exportedFileName)' "$dir/attachments/manifest.json")
cp "$dir/attachments/$filename" "$dir/login.png"
tesseract "$dir/login.png" "$dir/login" -l eng --psm 11 2>/dev/null
grep -Fqi 'Welcome back' "$dir/login.txt"
grep -Fqi 'Phone number' "$dir/login.txt"

if [[ -f scripts/iphone-reference-server.mjs && -f "$harness/capture.js" ]]; then
  node scripts/iphone-reference-server.mjs dist-mobile/nodejs/www "$dir/port" > "$dir/fixture.log" 2>&1 &
  fixture_pid=$!
  trap 'kill "$fixture_pid" 2>/dev/null || true' EXIT
  for attempt in {1..15}; do [[ -s "$dir/port" ]] && break; sleep 1; done
  origin="http://127.0.0.1:$(cat "$dir/port")"
  xcrun simctl install "$udid" "$dir/Derived/Build/Products/Debug-iphonesimulator/ScreenHost.app"
  xcrun simctl status_bar "$udid" override --time '9:46' --dataNetwork wifi --wifiBars 3 --cellularBars 4 --batteryState discharging --batteryLevel 24
  for screen in channels messages chat; do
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
  grep -Fqi 'Community' "$dir/channels.txt"
  grep -Fqi 'Add Friends' "$dir/messages.txt"
  grep -Eiq 'bring the prints|studio!' "$dir/chat.txt"
fi
