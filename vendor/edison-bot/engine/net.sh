#!/usr/bin/env bash
# Baut src/bot/kernel.js aus net.c (braucht emsdk, wie build.sh). Speicher kommt von aussen, statische Daten liegen in den ersten 64 KB.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; t="$(mktemp)"
"$EMSDK/upstream/bin/clang" --target=wasm32 -O3 -msimd128 -nostdlib -Wl,--no-entry,--import-memory,-z,stack-size=1024,--strip-all "$here/net.c" -o "$t"
echo "// Erzeugt von engine/net.sh aus engine/net.c
export default '$(base64 -w0 "$t")';" > "$here/../src/bot/kernel.js"; ls -l "$t"
