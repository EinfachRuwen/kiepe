#!/bin/bash
# Baut die iPhone-App als unsignierte IPA für SideStore/AltStore (die signieren beim Installieren selbst).
# Braucht: Mac mit Xcode und CocoaPods. Ergebnis: out/Kiepe.ipa
#   KIEPE_BUILD=12  fortlaufende Nummer (sonst Zeitstempel)
set -euo pipefail
cd "$(dirname "$0")/.."
case "$PWD" in *" "*) echo "Der Pfad enthält Leerzeichen, damit kommt der iOS-Bau nicht zurecht. Bitte das Projekt woanders ablegen."; exit 1;; esac
export KIEPE_BUILD="${KIEPE_BUILD:-$(date +%y%m%d%H)}" LANG=en_US.UTF-8 EXPO_NO_TELEMETRY=1
[ -d ios ] && [ -z "${CLEAN:-}" ] || npx expo prebuild -p ios --no-install --clean
# Sonst liegen die fertigen Bild-Bibliotheken beim zweiten Bau in der langsamen Entwicklungsfassung in der App
export EXPO_PRECOMPILED_FLAVOR=release
(cd ios && pod install)
DATA="${DERIVED_DATA:-$PWD/ios/build}"
xcodebuild -workspace ios/Kiepe.xcworkspace -scheme Kiepe -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' \
  -derivedDataPath "$DATA" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= COMPILER_INDEX_STORE_ENABLE=NO -quiet
APP="$DATA/Build/Products/Release-iphoneos/Kiepe.app"
rm -rf out/ios && mkdir -p out/ios/Payload
cp -R "$APP" out/ios/Payload/
# Ohne Signatur gehen die Rechte (gemeinsamer Speicher für Widgets und Teilen-Menü) verloren. Ad-hoc signiert
# stehen sie in der App, und SideStore übernimmt sie beim eigenen Signieren.
sign() { codesign --force --sign - --entitlements "$1" "$2"; }
for f in out/ios/Payload/Kiepe.app/Frameworks/*; do [ -e "$f" ] && codesign --force --sign - "$f"; done
for x in out/ios/Payload/Kiepe.app/PlugIns/*.appex; do
  n=$(basename "$x" .appex); e=$(ls ios/"$n"/*.entitlements 2>/dev/null | head -1)
  sign "$e" "$x"
done
sign ios/Kiepe/Kiepe.entitlements out/ios/Payload/Kiepe.app
# Lieber hier abbrechen als beim Installieren scheitern: keine Entwicklungsreste, alles signiert.
if find out/ios/Payload -name '*.debug.dylib' -o -name '__preview.dylib' | grep .; then echo "Die App enthält Entwicklungsreste."; exit 1; fi
codesign --verify --deep --strict out/ios/Payload/Kiepe.app
(cd out/ios && rm -f ../Kiepe.ipa && zip -qry ../Kiepe.ipa Payload) && rm -rf out/ios
ls -lh out/Kiepe.ipa
