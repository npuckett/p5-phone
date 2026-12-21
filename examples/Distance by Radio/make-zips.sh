#!/bin/sh
# Rebuild the Arduino zip next to each example after changing its .ino:
#   sh "examples/Distance by Radio/make-zips.sh"
# Each zip holds one sketch folder, so it opens straight into the Arduino IDE.
cd "$(dirname "$0")" || exit 1
for pair in 0-board-check:ESP32Check 1-signal-strength:SignalStrength 2-time-of-flight:TimeOfFlight \
            3-to-the-laptop:Gateway; do
  dir=${pair%%:*}
  name=${pair#*:}
  (cd "$dir/arduino" && zip -X -q -FS -r "../$name.zip" "$name" -x "*.DS_Store") && echo "$dir/$name.zip"
done
