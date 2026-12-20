#!/usr/bin/env bash
# Compare complete framebuffer captures, including bars and system overlays.
set -euo pipefail
left=${1:?Supply the original screenshot}
right=${2:?Supply the candidate screenshot}
output=${3:?Supply an external directory for evidence}
mkdir -p "$output"
read -r w h < <(magick identify -format '%w %h\n' "$left")
test "$(magick identify -format '%w %h' "$right")" = "$w $h" || { echo 'Resolution mismatch' >&2; exit 1; }
magick "$left" "$right" -alpha off -compose difference -composite "$output/diff.png"
# Count any change in any RGB channel at its actual pixel location.
count=$(magick "$output/diff.png" -channel RGB -separate -evaluate-sequence max -threshold 0 -precision 17 -format '%[fx:round(mean*w*h)]' info:)
LC_ALL=C awk -v d="$count" -v n="$((w*h))" 'BEGIN {
  printf "Different pixels: %.0f of %.0f (%.6f%%)\n",d,n,d*100/n
}' | tee "$output/full.txt"
