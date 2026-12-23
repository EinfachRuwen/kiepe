#!/bin/bash
# Baut die Android-App. Braucht: Java 17, Android SDK (ANDROID_HOME). Ergebnis: out/Kiepe.apk
#   KIEPE_KEYSTORE, KIEPE_KEYSTORE_PASSWORD  eigener Schlüssel (sonst keys/kiepe.jks, falls vorhanden)
#   KIEPE_BUILD=12  fortlaufende Nummer (sonst Zeitstempel)
set -euo pipefail
cd "$(dirname "$0")/.."
export KIEPE_BUILD="${KIEPE_BUILD:-$(date +%y%m%d%H)}" EXPO_NO_TELEMETRY=1
if [ -z "${KIEPE_KEYSTORE:-}" ] && [ -f keys/kiepe.jks ]; then
  export KIEPE_KEYSTORE="$PWD/keys/kiepe.jks" KIEPE_KEYSTORE_PASSWORD="$(cat keys/passwort.txt)"
fi
[ -d android ] && [ -z "${CLEAN:-}" ] || npx expo prebuild -p android --no-install --clean
(cd android && ./gradlew --no-daemon -PreactNativeArchitectures="${ABI:-arm64-v8a,armeabi-v7a}" assembleRelease)
mkdir -p out && cp android/app/build/outputs/apk/release/app-release.apk out/Kiepe.apk
ls -lh out/Kiepe.apk
