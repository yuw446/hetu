#!/bin/sh
# Builds Pure Data for the Pd card: desk/pd/pd.js.gz and pd.wasm.gz. By hand, when Pd is updated; no build runs on deploy.
# Needs emscripten (emcc) and a clone of https://github.com/libpd/libpd with its submodules:  sh build.sh /path/to/libpd
set -eu
here=$(cd "$(dirname "$0")" && pwd); pd="$1/pure-data"; to="$here/../../desk/pd"; work=$(mktemp -d)
mkdir -p "$to"
src=$(ls "$pd"/src/[dgmsx]_*.c | grep -vE '/(d_fft_fftw|d_fft_mayer|s_audio_(alsa|alsamm|audiounit|esd|jack|mmio|oss|pa|paring|sgi)|s_midi.*|s_entry|s_watchdog|s_file|x_net|m_dispatch_gen|x_libpdreceive|s_libpdmidi)\.c$')
extra=$(ls "$pd"/extra/bob~/bob~.c "$pd"/extra/bonk~/bonk~.c "$pd"/extra/choice/choice.c "$pd"/extra/fiddle~/fiddle~.c "$pd"/extra/loop~/loop~.c "$pd"/extra/lrshift~/lrshift~.c "$pd"/extra/pique/pique.c "$pd"/extra/sigmund~/sigmund~.c "$pd"/extra/stdout/stdout.c)
i=0
for f in $src $extra "$1"/libpd_wrapper/*.c "$1"/libpd_wrapper/util/*.c "$here/hetu_pd.c"; do
  i=$((i + 1)); echo "-c '$f' -o '$work/$i.o'"
done | xargs -P 4 -L 1 emcc -O3 -ffast-math -w -DPD -DPD_INTERNAL -DUSEAPI_DUMMY -DHAVE_UNISTD_H -DHAVE_ALLOCA_H -DHAVE_ENDIAN_H -DLIBPD_EXTRA '-DHETU' -I"$pd/src" -I"$1/libpd_wrapper" -I"$1/libpd_wrapper/util"
# The abstractions that come with Pd: [rev1~], [output~] and so on.
mkdir "$work/extra"; for f in "$pd"/extra/*.pd; do case "$f" in *-help.pd) ;; *) cp "$f" "$work/extra/" ;; esac; done
emcc -O3 "$work"/*.o -o "$work/pd.mjs" -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=worker -sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=33554432 -sMAXIMUM_MEMORY=268435456 -sSTACK_SIZE=1048576 \
  --embed-file "$work/extra@/extra" -sFORCE_FILESYSTEM -sDYNAMIC_EXECUTION=0 -sINCOMING_MODULE_JS_API=instantiateWasm,print,printErr -sERROR_ON_UNDEFINED_SYMBOLS=1 \
  -sEXPORTED_FUNCTIONS=_libpd_float,_libpd_bang,_libpd_bind,_libpd_noteon,_libpd_controlchange,_libpd_pitchbend,_libpd_aftertouch,_libpd_polyaftertouch,_malloc \
  -sEXPORTED_RUNTIME_METHODS=ccall,FS,HEAPF32
gzip -9 -n -c "$work/pd.mjs" > "$to/pd.js.gz"
gzip -9 -n -c "$work/pd.wasm" > "$to/pd.wasm.gz"
gzip -9 -n -c "$here/bells.pd" > "$to/bells.pd.gz"   # the example
cp "$pd/LICENSE.txt" "$to/LICENSE"
rm -r "$work"; ls -l "$to"
