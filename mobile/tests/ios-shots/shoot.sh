#!/usr/bin/env bash
set -euo pipefail
mode=$1
shift
xcrun simctl ui "$device" appearance "$mode"
marker="$container/Documents/biin-ready"
for screen in "$@"; do
  echo "Opening $mode $screen"
  rm -f "$marker"
  SIMCTL_CHILD_BIIN_SCREEN="$screen" xcrun simctl launch --terminate-running-process \
    "$device" com.biin.workspace --native-sample -AppleLanguages '(zh-Hans)' -AppleLocale zh_CN
  for tick in $(seq 1 105); do
    if [ -f "$marker" ] && [ "$(cat "$marker")" = "$screen" ]; then break; fi
    sleep 1
  done
  if [ ! -e "$marker" ]; then echo "::warning::Waiting for $screen took too long"; fi
  sleep 3
  xcrun simctl io "$device" screenshot --type=png "$RUNNER_TEMP/photos/$mode-$screen.png"
done
