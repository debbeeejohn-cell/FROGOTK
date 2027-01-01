#!/usr/bin/env bash
# Baut engine/ocgcore.mjs + engine/ocgcore.wasm. Nur noetig, wenn du die Engine selbst aenderst.
# Braucht emsdk (source emsdk_env.sh). Core-Stand: edo9300/ygopro-core e7f3e9b4
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
core="${1:-$here/.build/ygopro-core}"
b="$here/.build"; s="$b/src"; mkdir -p "$b/obj" "$s"
[ -d "$core" ] || { git clone https://github.com/edo9300/ygopro-core "$core"; git -C "$core" checkout -q e7f3e9b461c09c1aca63a291883bb33ac21d6f58; git -C "$core" submodule update --init; }
cp -r "$core"/*.cpp "$core"/*.h "$core/RNG" "$core/lua" "$s/"
sed -i 's/^private:$/public:/' "$s/duel.h"                 # Zufall und Puffer fuer bot_reseed
sed -i 's/groups.size() > 2048/groups.size() > 200000/' "$s/duel.h"      # sonst laeuft bei jeder Gruppe ein Aufraeumschritt (95 % der Rechenzeit)
grep -q '> 200000' "$s/duel.h"
# Edison-Prioritaet: Zuendeffekte (Feld, Hand, Friedhof) nur direkt nach einer eigenen Beschwoerung, nicht nach jeder Kette
sed -i 's/(is_flag(DUEL_TCG_FAST_EFFECT_IGNITION) || check_events_ocg())/check_events_ocg()/; s/if(check_event(EVENT_CHAIN_END))$/if(!is_flag(DUEL_TCG_FAST_EFFECT_IGNITION) \&\& check_event(EVENT_CHAIN_END))/' "$s/processor.cpp"
grep -q '&& check_events_ocg()) {' "$s/processor.cpp" && grep -q '&& check_event(EVENT_CHAIN_END))' "$s/processor.cpp"
# Synchro-Vorpruefung: passt keine Stufensumme, wird das teure Lua-Skript gar nicht erst gefragt (2/3 der Rechenzeit)
sed -i '/^int32_t card::is_special_summonable/{s/^/bool bot_no_synchro(card* c, uint8_t p);\n/;s/$/\n\tif(bot_no_synchro(this, playerid)) return FALSE;/}' "$s/card.cpp"
grep -q 'if(bot_no_synchro' "$s/card.cpp"
cp "$here/bot_api.cpp" "$s/"
for f in "$s"/lua/src/*.c; do n=$(basename "$f" .c); case $n in lua|luac|linit|ldblib|loadlib|loslib|lcorolib|lutf8lib|ltests|onelua) continue;; esac
  cat "$s/lua/luaconf-customize.h" "$f" > "$s/lua/src/$n.cpp"; done
flags="-O3 -flto -fwasm-exceptions -sSUPPORT_LONGJMP=wasm -std=c++17 -fno-rtti -DNDEBUG -I$s -I$s/lua/src -w"
ls "$s"/*.cpp "$s"/lua/src/*.cpp | xargs -P 4 -I{} sh -c 'em++ '"$flags"' -c "$1" -o "'"$b"'/obj/$(basename "$1" .cpp).o"' _ {}
em++ $flags "$b"/obj/*.o -o "$here/ocgcore.mjs" \
  -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=64MB -sMAXIMUM_MEMORY=1GB \
  -sSTACK_SIZE=1MB -sFILESYSTEM=0 -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAP32,HEAPU32,UTF8ToString,stringToUTF8,lengthBytesUTF8 \
  -sEXPORTED_FUNCTIONS=_sbrk,_emscripten_stack_get_base,_emscripten_stack_get_end,_malloc,_free
ls -la "$here"/ocgcore.*
