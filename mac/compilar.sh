#!/bin/sh
# Compila Javi.app (la envoltura nativa del avatar para Mac) en mac/build/. Necesita Xcode o sus herramientas de línea.
#   ./compilar.sh              → apunta a https://yo.minijavi.com
#   JAVI_URL=http://127.0.0.1:3000 ./compilar.sh   → para probar contra un servidor local
#   ./compilar.sh instalar     → además la copia a ~/Applications
set -e
cd "$(dirname "$0")"
URL="${JAVI_URL:-https://yo.minijavi.com}"
APP=build/Javi.app
rm -rf "$APP"; mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
swiftc -swift-version 5 -O -target "$(uname -m)-apple-macos13.0" -framework AppKit -framework WebKit -framework ScreenCaptureKit -framework Speech Javi/*.swift -o "$APP/Contents/MacOS/Javi"
sed "s|__JAVI_URL__|$URL|" Info.plist > "$APP/Contents/Info.plist"
cp Javi/*.js "$APP/Contents/Resources/"
# Icono: el mismo de la app instalada, en los tamaños que pide macOS.
SET=build/Javi.iconset; rm -rf "$SET"; mkdir -p "$SET"
for n in 16 32 128 256 512; do
  sips -z $n $n ../public/img/app/icono-1024.png --out "$SET/icon_${n}x${n}.png" >/dev/null
  sips -z $((n * 2)) $((n * 2)) ../public/img/app/icono-1024.png --out "$SET/icon_${n}x${n}@2x.png" >/dev/null
done
iconutil -c icns "$SET" -o "$APP/Contents/Resources/Javi.icns"; rm -rf "$SET"
# Firma local (sin cuenta de desarrollador): sirve en este Mac. Con el permiso de entrada de audio y cámara declarado:
# sin él, macOS le entrega SILENCIO a la página aunque el permiso figure concedido (visto el 2026-12-22).
codesign --force --options runtime --entitlements Javi.entitlements --sign - "$APP"
echo "Lista: $(pwd)/$APP  →  $URL"
if [ "$1" = "instalar" ]; then mkdir -p "$HOME/Applications"; rm -rf "$HOME/Applications/Javi.app"; cp -R "$APP" "$HOME/Applications/"; rm -rf "$APP"; echo "Instalada en ~/Applications/Javi.app (sin dejar otra copia en build/)"; fi # una sola «Javi» en el Mac: dos copias iguales y el sistema abre cualquiera
