What the Look-for card uses to recognise objects, in the browser (`../spot-worker.js`). Not our code, and unchanged except
for gzip, which is how it's kept here and sent.

| File | From |
|---|---|
| `vision.mjs.gz` | `vision_bundle.mjs` in npm's `@mediapipe/tasks-vision` 1.5.0 (Apache 2.0) |
| `wasm.js.gz`, `wasm.wasm.gz` | `wasm/vision_wasm_module_internal.js` and `.wasm`, same package |
| `model.tflite.gz` | EfficientDet-Lite0, int8, version 1: `https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite` (Google, Apache 2.0) |

To update one: download it, `gzip -9 -n`, and change `SEEING` in `../../src/system/desk-files.js` so browsers fetch it again.
