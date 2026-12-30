#!/usr/bin/env bash
# Regenerate all launcher sizes from the supplied SVG with librsvg and ImageMagick.
set -euo pipefail
cd "$(dirname "$0")/.."
web=web/public
res=mobile/app/src/main/res
render() { rsvg-convert -w "$1" "$web/icon.svg" -o "$2"; }
cp "$web/icon.svg" "$web/icon-active.svg" # older cached pages
cp "$web/icon.svg" mobile/play/icon.svg
for size in 192 512; do render "$size" "$web/icon-$size.png"; done
render 180 "$web/apple-touch-icon.png"
convert "$web/icon-512.png" -define icon:auto-resize=64,48,32,16 "$web/favicon.ico"
# OS launchers mask the tile themselves. Keep the envelope inside their safe zones.
mark() { sed '/<rect x="2" y="2"/d' "$web/icon.svg" | rsvg-convert -w "$1"; }
mark 460 | convert - -background white -gravity center -extent 512x512 PNG32:"$web/icon-maskable-512.png"
mark 512 | convert - -background white -alpha remove PNG32:mobile/play/icon-512.png
mkdir -p "$res/drawable-xxxhdpi" "$res/drawable-nodpi"
mark 300 | convert - -background none -gravity center -extent 432x432 PNG32:"$res/drawable-xxxhdpi/launcher_envelope.png"
cp "$web/icon-512.png" "$res/drawable-nodpi/seamless_logo.png"
for pair in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  render "${pair#*:}" "$res/mipmap-${pair%:*}/ic_launcher.png"
done
