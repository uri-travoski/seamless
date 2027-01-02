#!/usr/bin/env bash
# The mobile icon is the supplied original. Only the envelope is used inside the web app.
set -euo pipefail
cd "$(dirname "$0")/.."
web=web/public
res=mobile/app/src/main/res
# Phosphor EnvelopeSimple (fill) on navy. Invert the two colours for the selected tab.
sed 's/<rect [^>]*\/>//' mobile/play/icon.svg > "$web/icon.svg"
cp "$web/icon.svg" "$web/icon-active.svg"
cp mobile/play/icon.svg "$web/favicon-inactive.svg"
sed 's/#FFFFFF/PLACEHOLDER/g;s/#1B314E/#FFFFFF/g;s/PLACEHOLDER/#1B314E/g' mobile/play/icon.svg > "$web/favicon.svg"
rsvg-convert -w 512 "$web/favicon.svg" | convert - -define icon:auto-resize=64,48,32,16 "$web/favicon.ico"
for size in 192 512; do rsvg-convert -w "$size" mobile/play/icon.svg -o "$web/icon-$size.png"; done
render() { rsvg-convert -w "$1" mobile/play/icon.svg -o "$2"; }
sed 's/ rx="56"//' mobile/play/icon.svg | rsvg-convert -w 512 -o "$web/icon-maskable-512.png"
render 180 "$web/apple-touch-icon.png"
render 512 mobile/play/icon-512.png
cp mobile/play/icon-512.png "$res/drawable-nodpi/seamless_logo.png"
# Let Android mask the navy layer and keep the white envelope inside its safe zone.
rsvg-convert -w 284 "$web/icon.svg" | convert - -background none -gravity center -extent 432x432 PNG32:"$res/drawable-xxxhdpi/launcher_envelope.png"
for pair in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  render "${pair#*:}" "$res/mipmap-${pair%:*}/ic_launcher.png"
done
