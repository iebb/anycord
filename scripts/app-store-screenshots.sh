#!/usr/bin/env bash
set -euo pipefail

work="$RUNNER_TEMP/store"
mkdir -p "$work/listing"
cp app-store/en-US.json "$work/listing/"
xcrun simctl list -j > "$work/devices.json"
capture() (
  set -euo pipefail
  local pattern=$1 slot=$2 scale=$3 udid dir
  dir="$work/listing/$slot"
  udid=$(jq -er --arg pattern "$pattern" '
    .devices as $devices |
    [.runtimes[] | select(.isAvailable and (.identifier | contains(".iOS-")))]
    | sort_by(.version | split(".") | map(tonumber)) | reverse
    | first(.[] | $devices[.identifier][]?
      | select(.isAvailable and (.name | test($pattern))) | .udid)
    // error("Required store simulator is unavailable")' "$work/devices.json")
  mkdir -p "$dir"
  trap 'xcrun simctl shutdown "$udid" > /dev/null 2>&1 || true' EXIT
  xcrun simctl bootstatus "$udid" -b
  xcrun simctl status_bar "$udid" override --time '9:41' --batteryState charged --batteryLevel 100
  xcrun simctl install "$udid" "$work/simulator/App.app"
  xcrun simctl launch "$udid" chat.anycord.client
  bash scripts/ios-signin-check.sh "$udid" "$work/ui-$slot" "$scale"
  sips -s format jpeg -s formatOptions best "$work/ui-$slot/welcome.png" --out "$dir/01-welcome.jpg" > /dev/null
  sips -s format jpeg -s formatOptions best "$work/ui-$slot/login.png" --out "$dir/02-login.jpg" > /dev/null
  asc screenshots validate --path "$dir" --device-type "$slot" | tee "$work/$slot.json"
)

capture '^iPhone [0-9]+ Pro Max$' IPHONE_69 3
capture 'iPad Pro 13-inch' IPAD_PRO_3GEN_129 2
