#!/bin/sh
# 必要な物: clang と wasm-ld (18以上)、typescript (tsc)、esbuild
set -e
D=$(cd "$(dirname "$0")" && pwd); cd "$D"
rm -rf "$D/dist"; mkdir -p "$D/dist"
clang --target=wasm32 -O2 -msimd128 -mbulk-memory -mnontrapping-fptoint -ffreestanding -nostdlib -Wall -Wno-constant-conversion \
  -Wl,--no-entry -Wl,--export=__heap_base -Wl,--strip-all -Wl,--export-memory -Wl,-z,stack-size=65536 -o dist/core.wasm src/core.c src/find.c
printf 'export const wasmBase64 = "%s";\n' "$(base64 -w0 dist/core.wasm)" > src/wasm.ts
part() { # 名前 最適化
  clang --target=wasm32 $2 -msimd128 -mbulk-memory -mnontrapping-fptoint -ffreestanding -nostdlib -Wall -Wno-constant-conversion \
    -Wl,--no-entry -Wl,--export=__heap_base -Wl,--strip-all -Wl,--export-memory -Wl,-z,stack-size=65536 -o dist/$1.wasm src/$1.c
  printf 'export const %sBase64 = "%s";\n' $1 "$(base64 -w0 dist/$1.wasm)" > src/$1-wasm.ts
}
part camera -O2; part stereo -O3; part features "-O3 -ffast-math"; part motion "-O3 -ffast-math"
tsc
NOTE="/*! LensCV, MIT License, Copyright (c) 2026 hamaup. Contains parts derived from OpenCV 4.12.0, changed. (C) 2000-2022 Intel, 2009-2011 Willow Garage, 2015-2023 OpenCV Foundation, 2008-2016 Itseez and others. Apache License 2.0. See NOTICE and THIRD_PARTY_LICENSES. */"
mkdir -p dist/out
esbuild dist/index.js dist/camera.js dist/features.js dist/motion.js dist/stereo.js dist/ai.js --banner:js="$NOTE" --bundle --splitting --minify --format=esm --outdir=dist/out --chunk-names=shared-[hash] --log-level=error
esbuild dist/index.js --banner:js="$NOTE" --bundle --minify --legal-comments=none --format=iife --global-name=LensCV --outfile="$D/demo/lenscv.js" --log-level=error # 見本ページ用
[ -d "$D/demo2" ] && cp "$D/demo/lenscv.js" "$D/demo2/lenscv.js"
rm -f dist/*.js dist/*.wasm dist/wasm.d.ts dist/*-wasm.d.ts dist/fit.d.ts dist/outline.d.ts dist/tracker.d.ts dist/space.d.ts dist/pale.d.ts; mv dist/out/* dist/; rmdir dist/out
for f in index camera features motion stereo ai; do echo "$f: gzip $(cat dist/$f.js $(grep -o 'shared-[A-Z0-9]*\.js' dist/$f.js | sort -u | sed 's,^,dist/,') | gzip -9c | wc -c) bytes"; done
[ -d "$D/demo2" ] && esbuild demo2/extra.src.js --banner:js="$NOTE" --bundle --minify --legal-comments=none --format=iife --global-name=LensMore --outfile="$D/demo2/lenscv-extra.js" --log-level=error # 見本ページ用
true
