#!/usr/bin/env bash
set -euo pipefail
mkdir -p "$1"
cd "$1"
curl -fsSL --retry 3 'https://github.com/cameroncooke/AXe/releases/download/v2.2.0/AXe-macOS-homebrew-v2.2.0.tar.gz' -o axe.tar.gz
printf '%s\n' '66a8696752fe14266a111a231510ac233ce113ba39585aecf945b1e93ee899c1  axe.tar.gz' | shasum -a 256 -c -
tar -xzf axe.tar.gz
# AXe's Homebrew formula signs both bundled frameworks before signing the CLI.
codesign --force --sign - --timestamp=none Frameworks/FBControlCore.framework Frameworks/FBSimulatorControl.framework axe
./axe --version
