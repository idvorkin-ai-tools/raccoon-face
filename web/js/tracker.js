// The camera and the face tracker. Frames go from the camera into a model that
// runs in this page; what comes out is numbers. Nothing here can send anything.
import { FaceLandmarker } from '../vendor/mediapipe-0.10.35/vision_bundle.mjs';
import { Matrix4, Quaternion, Vector3 } from './three.js';
import { NAMES } from './motion.js';

const here = (path) => new URL(path, import.meta.url).href;
export const FILES = {
  wasmLoaderPath: here('../vendor/mediapipe-0.10.35/vision_wasm_internal.js'),
  wasmBinaryPath: here('../vendor/mediapipe-0.10.35/vision_wasm_internal.wasm'),
};
export const MODEL = here('../models/face_landmarker.task');

/** Why the camera did not start, in words that say what to do. */
export function cameraTrouble(err) {
  switch (err?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'The camera is blocked. In Safari, tap the menu by the address, then Website Settings, and set Camera to Allow. From the home screen, close the page and open it again.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found on this device.';
    case 'NotReadableError':
    case 'AbortError':
      return 'Another app is using the camera. Close it, then try again.';
    case 'NoCameraApi':
      return 'This page can only use the camera over https. Open it with its https address.';
    default:
      return `The camera did not start (${err?.message || err}). Try again.`;
  }
}

export async function openCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no camera here'), { name: 'NoCameraApi' });
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
  });
  video.srcObject = stream;
  await video.play();
  return stream;
}

export class Tracker {
  /** `delegate` is GPU or CPU; a GPU that will not start falls back. */
  static async load(delegate = 'GPU') {
    const make = (d) => FaceLandmarker.createFromOptions(FILES, {
      baseOptions: { modelAssetPath: MODEL, delegate: d },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
    const t = new Tracker();
    t.delegate = delegate;
    try {
      t.model = await make(delegate);
    } catch (err) {
      if (delegate === 'CPU') throw err;
      console.warn('GPU tracking did not start, using the CPU', err);
      t.delegate = 'CPU';
      t.model = await make('CPU');
    }
    t.lastTime = -1;
    t.lastStamp = 0;
    t.cost = 0; // smoothed ms per frame
    t.points = null; // the last face's 478 points, 0..1 across and down the picture; only how.js draws them
    return t;
  }

  /** A new face frame, null for "no face", undefined when the camera has nothing new. */
  read(video, now) {
    if (video.readyState < 2 || video.currentTime === this.lastTime) return undefined;
    this.lastTime = video.currentTime;
    return this.see(video, now);
  }

  /** The face in one picture: null when there is none. */
  see(picture, now) {
    this.lastStamp = Math.max(now, this.lastStamp + 1); // the model insists on a rising clock
    const t0 = performance.now();
    const r = this.model.detectForVideo(picture, this.lastStamp);
    const took = performance.now() - t0;
    this.cost = this.cost ? this.cost * 0.9 + took * 0.1 : took;
    this.points = r.faceLandmarks?.[0] ?? null;
    const shapes = r.faceBlendshapes?.[0]?.categories;
    const matrix = r.facialTransformationMatrixes?.[0]?.data;
    if (!shapes || !matrix) return null;
    const b = new Array(NAMES.length).fill(0);
    for (const s of shapes) b[s.index] = s.score;
    const p = new Vector3();
    const q = new Quaternion();
    new Matrix4().fromArray(matrix).decompose(p, q, new Vector3());
    return { t: now, b, q: q.toArray(), p: p.toArray() };
  }
}
