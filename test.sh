#!/bin/sh
# 使い方: sh test.sh 作業フォルダ [正解づくりのpython(opencv-python-headless==4.12.0.88, scikit-image)]
set -e
T=$(realpath "${1:?作業フォルダを指定してください}"); cd "$(dirname "$0")"; D=$(pwd); PY=${2:-python3}
tsc --noEmit --target ES2022 --module NodeNext --lib ES2024,DOM --strict test/types.ts
echo "型検査 合格"; cd /
[ -f "$T/cases.json" ] || "$PY" "$D"/test/truth.py "$T" 500
[ -f "$T/cases2.json" ] || "$PY" "$D"/test/truth2.py "$T"
node "$D"/test/check.mjs "$T"
node "$D"/test/check2.mjs "$T"
node --expose-gc "$D"/test/run-node.mjs
node "$D"/test/run-browser.mjs
node "$D"/test/entries-browser.mjs
node "$D"/test/readme.mjs
node "$D"/test/light.mjs 200
[ -f "$T/hard/steady_0.json" ] || "$PY" "$D"/test/hard.py "$T/hard"
node "$D"/test/hard.mjs "$T/hard"
[ -f "$T/hard2/printed_7.json" ] || "$PY" "$D"/test/hard2.py "$T/hard2"
node "$D"/test/hard.mjs "$T/hard2"
[ -f "$T/card/haze2_3.json" ] || "$PY" "$D"/test/card.py "$T/card"
node "$D"/test/card.mjs "$T/card"
[ -f "$T/ruler2/a3_3.json" ] || "$PY" "$D"/test/ruler.py "$T/ruler2" 12
node "$D"/test/ruler.mjs "$T/ruler2"
[ -f "$T/pale/wrinkle_1003.json" ] || "$PY" "$D"/test/pale.py "$T/pale" 12 1000
node "$D"/test/pale.mjs "$T/pale"
[ -f "$T/camera.json" ] || "$PY" "$D"/test/camera.py "$T" "${LEFT:-}"
node "$D"/test/camera.mjs "$T"
node "$D"/test/camera-behave.mjs
for k in 0 1 2; do node "$D"/test/bent.mjs 12 $k; done
for s in 11 12; do [ -f "$T/features$s.json" ] || "$PY" "$D"/test/features.py "$T" $s; done
for s in 11 12; do node "$D"/test/features.mjs "$T" $s; done
node "$D"/test/features-behave.mjs
[ -f "$T/changes/changes.json" ] || "$PY" "$D"/test/changes.py "$T/changes" 25 1
node "$D"/test/changes.mjs "$T/changes"
[ -f "$T/motion.json" ] || "$PY" "$D"/test/motion.py "$T" ${VTEST:-}
node "$D"/test/motion.mjs "$T" "" 1; node "$D"/test/motion.mjs "$T" "" 3; node "$D"/test/motion.mjs "$T" "" 4; node "$D"/test/motion.mjs "$T" "" 5
SEED=9000 node "$D"/test/motion.mjs "$T" "" 2 || true
node "$D"/test/motion-behave.mjs
[ -f "$T/geo.json" ] || "$PY" "$D"/test/stereo-geo.py "$T"
node "$D"/test/stereo-geo.mjs "$T"
# STEREO: OpenCV の samples/data (aloe と left/right の写真) を置いたフォルダ
[ -f "$T/depth.json" ] || "$PY" "$D"/test/stereo-depth.py "$T" ${STEREO:-}
node "$D"/test/stereo-depth.mjs "$T"
if [ -n "${STEREO:-}" ]; then "$PY" "$D"/test/stereo-real.py "$STEREO" "$T"; node "$D"/test/stereo-real.mjs "$T"; fi
node "$D"/test/stereo-scene.mjs
node "$D"/test/stereo-behave.mjs
# AI: モデル(yolox y10 y11 pose yolos yolo11n-seg の .onnx)と写真(bus.jpg zidane.jpg)を置いたフォルダ。python には onnxruntime も要る
if [ -n "${AI:-}" ]; then [ -f "$T/ai.json" ] || "$PY" "$D"/test/ai.py "$AI" "$T"; node "$D"/test/ai.mjs "$T"; node "$D"/test/ai-behave.mjs "$T"; else node "$D"/test/ai-behave.mjs; fi
# TRACKPY: supervision==0.26.1 と scipy の入った python
if [ -n "${TRACKPY:-}" ]; then "$TRACKPY" "$D"/test/ai-track.py make "$T" 201; node "$D"/test/ai-track.mjs "$T"; "$TRACKPY" "$D"/test/ai-track.py score "$T"; fi
