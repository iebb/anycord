"""Exercise the released APK through Android's accessibility interface."""
import os
import re
import subprocess
import time
import xml.etree.ElementTree as ET


def adb(*args, **kwargs):
    return subprocess.run(["adb", *args], check=True, timeout=60, capture_output=True, **kwargs)


def tap_node(node):
    left, top, right, bottom = map(int, re.findall(r"\d+", node.get("bounds", "")))
    adb("shell", "input", "tap", str((left + right) // 2), str((top + bottom) // 2))


def find_label(text, timeout=90):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            adb("shell", "uiautomator", "dump", "/data/local/tmp/anycord-screen.xml")
            tree = ET.fromstring(adb("shell", "cat", "/data/local/tmp/anycord-screen.xml").stdout)
            # The emulator's home launcher can freeze during cold boot and cover
            # the WebView. Dismiss only the system dialog naming Pixel Launcher.
            launcher_dialog = any("Pixel Launcher isn't responding" in node.get("text", "").replace("’", "'")
                                  for node in tree.iter("node") if node.get("package") == "android")
            if launcher_dialog:
                close = next((node for node in tree.iter("node") if node.get("resource-id") == "android:id/aerr_close"), None)
                if close is not None:
                    tap_node(close)
                    adb("shell", "am", "start", "-n", "chat.anycord.client/.MainActivity")
                    continue
            for node in tree.iter("node"):
                if any(text in node.get(field, "") for field in ("text", "content-desc")):
                    return node
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired, ET.ParseError):
            pass
        time.sleep(1)
    raise RuntimeError(f"Android did not display {text!r}")


def tap(text):
    tap_node(find_label(text))


adb("install", "-r", os.environ.get("ANYCORD_APK", "android/app/build/outputs/apk/debug/app-debug.apk"))
adb("shell", "am", "start", "-n", "chat.anycord.client/.MainActivity")
try:
    find_label("Direct to Telegram")
    find_label("Connection settings")
except RuntimeError:
    # A fresh launch has no account or QR token on screen.
    with open(os.path.join(os.environ["RUNNER_TEMP"], "android-startup.png"), "wb") as screen:
        screen.write(adb("exec-out", "screencap", "-p").stdout)
    raise
print("The installed Android app opened its direct Telegram sign-in screen.", flush=True)
if os.environ.get("CHECK_TELEGRAM_QR") == "true":
    tap("Use QR code")
    tap("Show QR code")
    find_label("Telegram sign-in QR code", timeout=50)
    print("The Android emulator received a Telegram QR login token.")
