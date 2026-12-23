The page shows a shorter version of this list, `../licenses.html`.
Everything here is served from this page's own server, unchanged except where noted.

| Files | What | Version | License | From |
| --- | --- | --- | --- | --- |
| three-0.188.0/ | three.js | 0.188.0 | MIT, `three-0.188.0/LICENSE.txt` | npm `three` |
| mediapipe-0.10.35/ | MediaPipe Tasks Vision, © Google | 0.10.35 | Apache 2.0, `mediapipe-0.10.35/LICENSE.txt` | npm `@mediapipe/tasks-vision`; the source map comment was removed |
| ../models/face_landmarker.task | MediaPipe Face Landmarker model, © Google | float16/1 | Apache 2.0, `../models/LICENSE.txt` | storage.googleapis.com/mediapipe-models, sha256 `64184e22…bc9ff` |
| ../models/mask.bin | cut from GNM Head v4.0, © Google | 4.0 | Apache 2.0, `../models/LICENSE.txt` | huggingface.co/google/gnm-v4, by `tools/build_mask.py` |
| ../samples/head.json | the GNM head in eight poses, as the Face Landmarker reads it | | Apache 2.0, as above | `tools/build_head.cjs` |
| ../js/routes.js, `SCORED` | the 146 point numbers behind the scores, © Google | 0.10.35 | Apache 2.0, as above | MediaPipe's `face_blendshapes_graph.cc` |

**Do not upgrade MediaPipe without reading this.** From 1.0.0 the package posts usage
metrics to `odml.pa.googleapis.com`. 0.10.35 is the last release before that, and it
contains no such address. The page's policy would block the call anyway.
