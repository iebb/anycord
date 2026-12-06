#!/usr/bin/env bash
set -euo pipefail

work="$RUNNER_TEMP/store"
mkdir -p "$work/listing"
cp app-store/en-US.json "$work/listing/"
xcrun simctl list -j > "$work/devices.json"
swiftc scripts/app-store-screen.swift -o "$work/read-screen"

observe() {
  local state=$1
  for attempt in {1..25}; do
    xcrun simctl io "$udid" screenshot "$work/screen.png" 2> /dev/null
    if "$work/read-screen" "$work/screen.png" "$state" "$scale"; then return 0; fi
    sleep 1
  done
  echo "The simulator did not show the expected $state screen." >&2
  return 1
}

capture() (
  set -euo pipefail
  local pattern=$1 slot=$2 scale=$3 udid dir point x y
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
  point=$(observe sign-in)
  read -r x y <<< "$point"
  axe tap --udid "$udid" -x "$x" -y "$y"
  point=$(observe channel)
  sips -s format jpeg -s formatOptions best "$work/screen.png" --out "$dir/01-channel.jpg" > /dev/null
  if [[ "$slot" == IPHONE_69 ]]; then
    read -r x y <<< "$point"
    axe tap --udid "$udid" -x "$x" -y "$y"
    observe channels
    sips -s format jpeg -s formatOptions best "$work/screen.png" --out "$dir/02-channels.jpg" > /dev/null
  fi
  asc screenshots validate --path "$dir" --device-type "$slot" | tee "$work/$slot.json"
)

capture '^iPhone [0-9]+ Pro Max$' IPHONE_69 3
capture 'iPad Pro 13-inch' IPAD_PRO_3GEN_129 2
