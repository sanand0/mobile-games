// @ts-check
// Walking seen by a camera: pose landmarks → steps, distance and speed. Used by Milestone.
// `WalkTracker` is pure (tested in Node with synthetic walkers). `startCamera` lazily loads MediaPipe's pose model
// (~10 MB: 156 KB JS, ~4 MB gzipped WASM, 5.8 MB model), so pages that never open the camera never download it.
//
// How it measures, for a person walking ACROSS the camera's view (not towards it):
// - Scale: the walker's eye-to-heel height in pixels ≈ 90% of their real height, so metres per pixel = 0.9 × height / pixels.
//   Scaling by the body (not the frame) keeps working if they are nearer or farther, as long as they stay parallel.
// - Distance: hip-centre movement, smoothed, accumulated in ≥4 cm chunks so jitter while standing adds nothing.
// - Steps: the horizontal gap between the two heels opens to about a step length at every heel strike and closes to ~0 as
//   one foot swings past the other. One open-close cycle is one step. Using the gap's size (not left minus right) means
//   the model swapping left and right legs in profile, which it often does, cannot create fake steps.
// - Step length: hip distance between the first and last heel strike ÷ (strikes − 1), so partial steps at the edges of
//   the frame don't count.

export const LM = { leftEye: 2, rightEye: 5, leftHip: 23, rightHip: 24, leftAnkle: 27, rightAnkle: 28, leftHeel: 29, rightHeel: 30 };
const EYE_TO_HEEL = 0.9;
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : null; };
const seen = (p, min = 0.3) => !!p && (p.visibility ?? 1) >= min;
const inside = (p) => p.x > 0.01 && p.x < 0.99 && p.y > 0.01 && p.y < 0.99;

/**
 * @typedef {{x:number, y:number, visibility?:number}} Landmark normalised image coordinates (0–1)
 * @typedef {{seen:boolean, full:boolean, steps:number, stepM:number|null, dist:number, speed:number, moving:boolean,
 *   warn:null|"close"|"towards", bodyPx:number|null, fps:number, lastSeen:number, lastStep:number, firstStep:number,
 *   run:number|null}} WalkState  run: average speed (m/s) over the latest stretch of continuous movement
 */
export class WalkTracker {
  /** @param {{heightM?:number}} options standing height of the walker in metres */
  constructor({ heightM = 1.35 } = {}) { this.heightM = heightM; this.reset(); }

  reset() {
    /** @type {WalkState} */
    this.state = { seen: false, full: false, steps: 0, stepM: null, dist: 0, speed: 0, moving: false, warn: null, bodyPx: null, fps: 0, lastSeen: -1, lastStep: -1, firstStep: -1, run: null };
    this.bodies = []; this.hipX = null; this.prevT = null; this.pos = 0; this.anchor = 0; this.track = [];
    // Strikes are armed only after the heels are seen together, so a half-open first stride never counts.
    this.closed = false; this.strikes = []; this.span = [Infinity, 0]; this.partial = 0; this.frames = []; this.seg = null; this.gapMax = 0; this.prevMax = 0;
  }

  /** Metres per pixel from the walker's median body height, or null before their whole body has been seen. */
  get scale() { return this.state.bodyPx ? (EYE_TO_HEEL * this.heightM) / this.state.bodyPx : null; }

  /**
   * Feeds one video frame. `lm` is the first pose's 33 landmarks, or null when nobody is in view.
   * @param {number} t seconds @param {Landmark[]|null} lm @param {number} w @param {number} h frame size in pixels
   */
  update(t, lm, w, h) {
    const s = this.state;
    this.frames = [...this.frames.filter((f) => t - f < 1), t];
    s.fps = this.frames.length;
    const hips = lm && [lm[LM.leftHip], lm[LM.rightHip]];
    if (!lm || !hips.every((p) => seen(p, 0.5))) {
      s.seen = false; s.full = false; s.moving = false; s.speed *= 0.8;
      if (this.prevT !== null && t - this.prevT > 0.4) this.hipX = null; // gone: the next sighting starts a new segment
      return s;
    }
    s.seen = true; s.lastSeen = t;
    const eyes = [lm[LM.leftEye], lm[LM.rightEye]];
    const heels = [lm[LM.leftHeel], lm[LM.rightHeel]].map((p, i) => (seen(p) ? p : [lm[LM.leftAnkle], lm[LM.rightAnkle]][i]));
    s.full = eyes.some((p) => seen(p, 0.5) && inside(p)) && heels.every((p) => seen(p) && inside(p));
    if (s.full) {
      const eyeY = Math.min(...eyes.filter((p) => seen(p, 0.5)).map((p) => p.y)), body = (Math.max(...heels.map((p) => p.y)) - eyeY) * h;
      if (body > 20) {
        this.bodies.push(body);
        if (this.bodies.length > 31) this.bodies.shift();
        s.bodyPx = median(this.bodies);
        this.span = [Math.min(this.span[0], s.bodyPx), Math.max(this.span[1], s.bodyPx)];
      }
    }
    this.partial = s.full ? 0 : this.partial + (this.prevT === null ? 0 : t - this.prevT);
    s.warn = this.partial > 1 ? "close" : this.span[1] > this.span[0] * 1.25 && this.span[0] < Infinity ? "towards" : null;
    const scale = this.scale;
    const x = ((hips[0].x + hips[1].x) / 2) * w;
    const dt = this.prevT === null ? 0 : t - this.prevT;
    this.prevT = t;
    if (!scale) return s;
    if (this.hipX === null) { this.hipX = x; this.track = []; this.anchor = this.pos; }
    // Low-pass the hip (time constant ~0.1 s) so pose jitter doesn't read as motion.
    const k = dt ? 1 - Math.exp(-dt / 0.1) : 1, smooth = this.hipX + (x - this.hipX) * k;
    this.pos += (smooth - this.hipX) * scale;
    this.hipX = smooth;
    if (Math.abs(this.pos - this.anchor) >= 0.04) { s.dist += Math.abs(this.pos - this.anchor); this.anchor = this.pos; }
    this.track = [...this.track.filter((p) => t - p.t <= 0.6), { t, pos: this.pos }];
    const old = this.track[0], v = this.track.length > 2 && t - old.t > 0.2 ? Math.abs(this.pos - old.pos) / (t - old.t) : 0;
    s.speed = s.speed * 0.6 + v * 0.4;
    s.moving = s.speed > 0.15;
    // A run is one stretch of movement; a new one starts after a stop or after leaving the view.
    if (s.moving) {
      if (!this.seg || t - this.seg.t1 > 0.5) this.seg = { t0: t, d0: s.dist, t1: t, d1: s.dist };
      Object.assign(this.seg, { t1: t, d1: s.dist });
      if (this.seg.t1 - this.seg.t0 > 0.4) s.run = (this.seg.d1 - this.seg.d0) / (this.seg.t1 - this.seg.t0);
    }

    // Heel gap: opens to ~a step at heel strike, closes as the swinging foot passes. Hysteresis thresholds follow the last
    // stride's widest gap, so low frame rates (which miss the moment the feet pass) still see a runner's gap "close".
    const gap = Math.abs(heels[0].x - heels[1].x) * w * scale;
    this.gapMax = Math.max(this.gapMax, gap);
    const ref = this.strikes.length ? this.prevMax : this.gapMax; // before the first strike: the widest gap so far
    const lo = Math.max(0.05 * this.heightM, 0.35 * ref), hi = Math.max(0.11 * this.heightM, 0.6 * ref);
    if (gap < lo) this.closed = true;
    const sinceStrike = this.strikes.length ? t - this.strikes.at(-1).t : Infinity;
    const travelled = this.strikes.length ? s.dist - this.strikes.at(-1).dist : Infinity;
    if (gap > hi && this.closed && sinceStrike > 0.18 && travelled > 0.06) {
      this.closed = false; this.prevMax = this.gapMax; this.gapMax = gap;
      this.strikes.push({ t, dist: s.dist });
      s.steps = this.strikes.length; s.lastStep = t;
      if (s.firstStep < 0) s.firstStep = t;
      if (s.steps >= 2) s.stepM = (s.dist - this.strikes[0].dist) / (s.steps - 1);
    }
    return s;
  }
}

/**
 * Is a "measure my step" walk over? After at least `min` steps: the walker left the view, stood still, or took `max` steps.
 * @param {WalkState} s @param {number} t seconds
 */
export const walkDone = (s, t, { min = 4, max = 12 } = {}) =>
  s.steps >= max || (s.steps >= min && ((!s.seen && t - s.lastSeen > 0.6) || (!s.moving && t - s.lastStep > 1.2)));

// ---------- Camera + MediaPipe (browser only) ----------
const VISION = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3";
const MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
let posePromise = null;

/** Loads the pose model once per page. GPU first; some phones only manage CPU. */
export function loadPose() {
  posePromise ??= (async () => {
    const { FilesetResolver, PoseLandmarker } = await import(`${VISION}/vision_bundle.mjs`);
    const files = await FilesetResolver.forVisionTasks(`${VISION}/wasm`);
    const make = (delegate) => PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: "VIDEO", numPoses: 1 });
    return make("GPU").catch(() => make("CPU"));
  })();
  posePromise.catch(() => { posePromise = null; }); // let a later tap retry after a network failure
  return posePromise;
}

/**
 * Opens the camera into `video` and calls `onFrame(t, landmarks|null, w, h)` for every analysed frame.
 * @param {HTMLVideoElement} video
 * @param {{facing?:"user"|"environment", onFrame:(t:number, lm:any, w:number, h:number)=>void, onStage?:(stage:string)=>void}} options
 * @returns {Promise<{stop:()=>void, stream:MediaStream}>}
 */
export async function startCamera(video, { facing = "user", onFrame, onStage = () => {} }) {
  onStage("camera");
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
  video.srcObject = stream; video.muted = true; video.playsInline = true;
  await video.play();
  onStage("model");
  let pose;
  try { pose = await loadPose(); } catch (error) { stream.getTracks().forEach((tr) => tr.stop()); throw error; }
  onStage("live");
  let running = true, lastTime = -1;
  const loop = () => {
    if (!running) return;
    // requestVideoFrameCallback fires once per new camera frame; rAF is the fallback for browsers without it.
    if (video.readyState >= 2 && video.currentTime !== lastTime) {
      lastTime = video.currentTime;
      const now = performance.now(), result = pose.detectForVideo(video, now);
      onFrame(now / 1000, result.landmarks?.[0] ?? null, video.videoWidth, video.videoHeight);
    }
    if ("requestVideoFrameCallback" in video) video.requestVideoFrameCallback(loop); else requestAnimationFrame(loop);
  };
  loop();
  return { stream, stop: () => { running = false; stream.getTracks().forEach((tr) => tr.stop()); video.srcObject = null; } };
}
