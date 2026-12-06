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
  tesseract "$dir/welcome.png" "$dir/buttons" -l eng --psm 11 tsv 2>/dev/null
  point=$(awk -F '\t' -v scale="$scale" '
    tolower($12) == "log" || tolower($12) == "login" {
      print int(($7+$9/2)/scale), int(($8+$10/2)/scale); found=1; exit
    }
    tolower($12) == "qr" {
      # The QR button is immediately below the 50-point Log In button with an 8-point gap.
      x=int(($7+$9/2)/scale); y=int(($8+$10/2)/scale-58)
    }
    END {if (!found && x>0 && y>0) print x, y}' "$dir/buttons.tsv")
  if [[ ! "$point" =~ ^[0-9]+[[:space:]][0-9]+$ ]]; then
    echo "Could not locate the login buttons on the simulator." >&2
    exit 1
  fi
  read -r x y <<< "$point"
  axe tap --udid "$udid" -x "$x" -y "$y"
fi
observe login 'Welcome back'
grep -Fqi 'Phone number' "$dir/login.txt"
