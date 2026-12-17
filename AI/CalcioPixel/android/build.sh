#!/usr/bin/env bash
# Builds a test APK (WebView wrapper around the Blazor build) without the Android SDK:
# android.jar stubs + dx + apksig from Maven Central, binary manifest/arsc written by mkapk.py.
# Usage: android/build.sh [out.apk]   (needs dotnet, a JDK, python3, curl)
# START=index.html?haptics opens another page at launch (a test build), instead of the game.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); ROOT=$(cd "$HERE/.." && pwd)
WORK=${WORK:-$HERE/.build}; OUT=$(realpath -m "${1:-$WORK/uz-soccer.apk}")
mkdir -p "$WORK/lib"; cd "$WORK"
M=https://repo1.maven.org/maven2
[ -f lib/android.jar ] || curl -sfo lib/android.jar $M/com/google/android/android/4.1.1.4/android-4.1.1.4.jar
[ -f lib/dx.jar ]      || curl -sfo lib/dx.jar $M/com/jakewharton/android/repackaged/dalvik-dx/16.0.1/dalvik-dx-16.0.1.jar
[ -f lib/apksig.jar ]  || curl -sfo lib/apksig.jar $M/com/android/tools/build/apksig/2.3.0/apksig-2.3.0.jar
rm -rf pub classes && dotnet publish "$ROOT/CalcioPixel.Web" -c Release -o pub >/dev/null
mkdir -p src && sed "/loadUrl/s|\"index.html\"|\"${START:-index.html}\"|" "$HERE/src/net/uzcod/soccer/MainActivity.java" > src/MainActivity.java
javac --release 8 -nowarn -cp lib/android.jar -d classes src/MainActivity.java
java -cp lib/dx.jar com.android.dx.command.Main --dex --min-sdk-version=24 --output=classes.dex classes
V=$(git -C "$ROOT" rev-list --count HEAD -- . ../../Games/CalcioPixel 2>/dev/null || echo 1)
python3 "$HERE/mkapk.py" net.uzcod.soccer unsigned.apk pub/wwwroot classes.dex pub/wwwroot/icon-192.png "$V" "0.$V"
# Test key, kept out of git (an update installs over the old app only if signed with the same key).
[ -f "$HERE/uz.p12" ] || keytool -genkeypair -alias uz -keyalg RSA -keysize 2048 -validity 10000 -storetype PKCS12 \
    -keystore "$HERE/uz.p12" -storepass uzsoccer -keypass uzsoccer -dname "CN=UZ Soccer"
X="--add-exports java.base/sun.security.x509=ALL-UNNAMED --add-exports java.base/sun.security.pkcs=ALL-UNNAMED --add-exports java.base/sun.security.util=ALL-UNNAMED"
javac -nowarn -cp lib/apksig.jar -d signer "$HERE"/signer/*.java
rm -f "$OUT"; java $X -cp lib/apksig.jar:signer Sign "$HERE/uz.p12" uzsoccer unsigned.apk "$OUT"
java $X -cp lib/apksig.jar:signer Verify "$OUT"
echo "APK: $OUT (version $V)"
