#!/usr/bin/env bash
set -euo pipefail
adb install -r android/app/build/outputs/apk/debug/app-debug.apk >/dev/null
adb shell am start -n chat.anycord.client/.MainActivity >/dev/null
for attempt in {1..30}; do
  if adb shell uiautomator dump /data/local/tmp/anycord-screen.xml >/dev/null 2>&1; then
    labels=$(adb shell cat /data/local/tmp/anycord-screen.xml)
    if [[ "$labels" == *'Direct to Telegram'* && "$labels" == *'Connection settings'* ]]; then
      echo 'The installed Android app opened its direct Telegram sign-in screen.'
      exit 0
    fi
  fi
  sleep 2
done
echo 'The direct Telegram sign-in screen did not appear on Android.' >&2
exit 1
