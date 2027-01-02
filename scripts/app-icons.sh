#!/usr/bin/env bash
# The mobile icon is the supplied original. Only the envelope is used inside the web app.
set -euo pipefail
cd "$(dirname "$0")/.."
web=web/public
res=mobile/app/src/main/res
sed '/fill="#1B314E"/d;s/Email favicon/Email/' mobile/play/icon.svg > "$web/icon.svg"
cp "$web/icon.svg" "$web/icon-active.svg"
# Widen only the favicon envelope from 24 to 26 units, centred on x=16.
sed '/fill="#1B314E"/d;s|<rect x="4".*mask="url(#mail-cut)" />|<g transform="translate(16 0) scale(1.08333333 1) translate(-16 0)">\n    &\n  </g>|' mobile/play/icon.svg > "$web/favicon-inactive.svg"
sed '/mask="url(#mail-cut)"/s/#FFFFFF/#1B314E/' "$web/favicon-inactive.svg" > "$web/favicon.svg"
for size in 192 512; do rsvg-convert -w "$size" "$web/icon.svg" -o "$web/icon-$size.png"; done
render() { rsvg-convert -w "$1" mobile/play/icon.svg -o "$2"; }
sed 's/ rx="7"//' mobile/play/icon.svg | rsvg-convert -w 512 -o "$web/icon-maskable-512.png"
render 180 "$web/apple-touch-icon.png"
render 512 mobile/play/icon-512.png
rsvg-convert -w 512 "$web/favicon.svg" | convert - -define icon:auto-resize=64,48,32,16 "$web/favicon.ico"
cp mobile/play/icon-512.png "$res/drawable-nodpi/seamless_logo.png"
# Let Android mask the navy layer and keep the white envelope inside its safe zone.
rsvg-convert -w 284 "$web/icon.svg" | convert - -background none -gravity center -extent 432x432 PNG32:"$res/drawable-xxxhdpi/launcher_envelope.png"
for pair in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  render "${pair#*:}" "$res/mipmap-${pair%:*}/ic_launcher.png"
done
