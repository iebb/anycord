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
if ! axe tap --udid "$udid" --label 'Log In' --wait-timeout 3; then
  # Use the rendered Log In label when WebKit coalesces its accessibility elements.
  point=$(tesseract "$dir/welcome.png" stdout -l eng --psm 11 tsv 2>/dev/null | awk -F '\t' -v scale="$scale" '
    tolower($12) == "log" || tolower($12) == "login" {print int(($7+$9/2)/scale), int(($8+$10/2)/scale); exit}')
  read -r x y <<< "$point"
  test -n "$x" && test -n "$y"
  axe tap --udid "$udid" -x "$x" -y "$y"
fi
observe login 'Welcome back'
grep -Fqi 'Phone number' "$dir/login.txt"
