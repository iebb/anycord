#!/usr/bin/env bash
set -euo pipefail

work="$RUNNER_TEMP/store"
mkdir -p "$work/listing"
cp app-store/en-US.json "$work/listing/"
xcrun simctl list devices available -j > "$work/devices.json"

capture() (
  set -euo pipefail
  local pattern=$1 slot=$2 udid dir
  dir="$work/listing/$slot"
  udid=$(jq -er --arg pattern "$pattern" '
    [.devices | to_entries[] | select(.key | contains(".iOS-"))
     | . as $runtime | .value[] | select(.name | test($pattern))
     | {udid, runtime: ($runtime.key | split("iOS-")[1] | split("-") | map(tonumber))}]
    | sort_by(.runtime) | last.udid // error("Required store simulator is unavailable")' "$work/devices.json")
  mkdir -p "$dir"
  trap 'xcrun simctl shutdown "$udid" > /dev/null 2>&1 || true' EXIT
  xcrun simctl bootstatus "$udid" -b
  xcrun simctl status_bar "$udid" override --time '9:41' --batteryState charged --batteryLevel 100
  xcrun simctl install "$udid" "$work/simulator/App.app"
  xcrun simctl launch "$udid" chat.anycord.client
  axe tap --udid "$udid" --label 'Close dialog' --wait-timeout 90
  # Wait for the regular, account-free demo channel to finish displaying its local assets.
  for attempt in {1..20}; do
    axe describe-ui --udid "$udid" > "$work/screen.json"
    if grep -q 'Message #general' "$work/screen.json" && ! grep -q 'Close dialog' "$work/screen.json"; then break; fi
    if [[ "$attempt" == 20 ]]; then echo 'Demo channel did not appear.' >&2; exit 1; fi
    sleep 1
  done
  xcrun simctl io "$udid" screenshot "$work/screen.png"
  sips -s format jpeg -s formatOptions best "$work/screen.png" --out "$dir/01-channel.jpg" > /dev/null
  if [[ "$slot" == IPHONE_69 ]]; then
    axe tap --udid "$udid" --label 'Open channels' --wait-timeout 15
    for attempt in {1..15}; do
      axe describe-ui --udid "$udid" > "$work/screen.json"
      if grep -qi 'introductions' "$work/screen.json"; then break; fi
      if [[ "$attempt" == 15 ]]; then echo 'Channel list did not appear.' >&2; exit 1; fi
      sleep 1
    done
    xcrun simctl io "$udid" screenshot "$work/screen.png"
    sips -s format jpeg -s formatOptions best "$work/screen.png" --out "$dir/02-channels.jpg" > /dev/null
  fi
  asc screenshots validate --path "$dir" --device-type "$slot"
)

capture 'iPhone (17|16) Pro Max' IPHONE_69
capture 'iPad Pro 13-inch' IPAD_PRO_3GEN_129
