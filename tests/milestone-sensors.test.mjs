// Run: node --test tests/
// Sensor algorithms for Milestone: the camera WalkTracker and the accelerometer StepDetector, on synthetic walkers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { WalkTracker, walkDone, LM } from "../shared/walk.js";
import { StepDetector } from "../shared/pedometer.js";

function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) ^ Math.imul(s ^ (s >>> 13), 3266489917)), (s >>> 0) / 4294967296);
}
const gauss = (random) => Math.sqrt(-2 * Math.log(random() || 1e-9)) * Math.cos(2 * Math.PI * random());

/**
 * Pose landmarks of a walker crossing a 640×480 frame side-on. Heels sit `step/2` either side of the hips at each heel
 * strike and pass each other mid-swing. Adds pose noise, missed frames and left/right label swaps (as MediaPipe does in profile).
 */
function* walker({ heightM = 1.35, step = 0.5, cadence = 1.9, fps = 24, pxPerM = 180, startX = -0.3, seconds = 6, noise = 0.012, swaps = 0.1, drop = 0.03, towards = 0, footY = 0.92, seed = 1 } = {}) {
  const random = rng(seed), w = 640, h = 480, speed = step * cadence;
  for (let i = 0; i < seconds * fps; i++) {
    const t = i / fps, k = pxPerM * (1 + towards * t);
    const hipM = startX * (w / pxPerM) + speed * t;
    // Triangle wave: ±1 at heel strikes (every 1/cadence s), 0 when the feet pass.
    const phase = (t * cadence) % 2, tri = phase < 1 ? 1 - 2 * phase : -1 + 2 * (phase - 1);
    const jitter = () => (gauss(random) * noise * pxPerM) / w;
    const nx = (m) => (m * k) / w, hipX = nx(hipM);
    if (random() < drop) { yield { t, lm: null, w, h }; continue; }
    const lm = Array.from({ length: 33 }, () => ({ x: hipX, y: 0.5, visibility: 0.9 }));
    const bodyN = (0.9 * heightM * k) / h, eyeY = footY - bodyN;
    const inFrame = hipX > -0.05 && hipX < 1.05;
    if (!inFrame) { yield { t, lm: null, w, h }; continue; }
    lm[LM.leftEye] = { x: hipX + jitter(), y: eyeY, visibility: 0.95 }; lm[LM.rightEye] = { x: hipX + jitter(), y: eyeY, visibility: 0.6 };
    lm[LM.leftHip] = { x: hipX + jitter(), y: footY - bodyN * 0.5, visibility: 0.95 }; lm[LM.rightHip] = { x: hipX + jitter(), y: footY - bodyN * 0.5, visibility: 0.9 };
    let a = { x: hipX + nx((step / 2) * tri) + jitter(), y: footY, visibility: 0.9 }, b = { x: hipX - nx((step / 2) * tri) + jitter(), y: footY, visibility: 0.7 };
    if (random() < swaps) [a, b] = [b, a];
    lm[LM.leftHeel] = a; lm[LM.rightHeel] = b; lm[LM.leftAnkle] = { ...a, y: footY - 0.02 }; lm[LM.rightAnkle] = { ...b, y: footY - 0.02 };
    yield { t, lm, w, h };
  }
}
const run = (options, trackerOptions = {}) => {
  const tracker = new WalkTracker({ heightM: options.heightM ?? 1.35, ...trackerOptions });
  let s;
  for (const f of walker(options)) s = tracker.update(f.t, f.lm, f.w, f.h);
  return s;
};
const near = (value, target, tolerance, what) => assert.ok(Math.abs(value - target) <= tolerance * target, `${what}: ${value?.toFixed?.(3)} vs ${target} (±${tolerance * 100}%)`);

test("camera: a normal walk across the frame gives the step length within 10%", () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const s = run({ seed, step: 0.5, cadence: 1.9 });
    assert.ok(s.steps >= 6, `seed ${seed}: saw ${s.steps} steps`);
    near(s.stepM, 0.5, 0.1, `seed ${seed} step`);
  }
});

test("camera: baby steps, giant steps and running at a low frame rate", () => {
  near(run({ step: 0.22, cadence: 2.2, seconds: 10, startX: 0.05 }).stepM, 0.22, 0.15, "baby step");
  near(run({ step: 0.75, cadence: 1.5 }).stepM, 0.75, 0.1, "giant step");
  // Running crosses a ~3.5 m view in about a second: few steps, but the speed is what the race needs.
  const sprint = run({ step: 1.0, cadence: 3, fps: 15, seconds: 3, startX: -0.2 });
  assert.ok(sprint.steps >= 2, `running: ${sprint.steps} steps`);
  near(sprint.run, 3, 0.15, "running speed");
  near(run({ step: 0.5, cadence: 2 }).run, 1, 0.1, "walking speed");
});

test("camera: the walker's real height sets the scale (a wrong height gives a proportionally wrong step)", () => {
  const right = run({ heightM: 1.2, step: 0.45 }).stepM;
  near(right, 0.45, 0.1, "1.2 m child");
  const tracker = new WalkTracker({ heightM: 1.5 });
  let s;
  for (const f of walker({ heightM: 1.2, step: 0.45 })) s = tracker.update(f.t, f.lm, f.w, f.h);
  near(s.stepM / right, 1.5 / 1.2, 0.05, "scale ratio");
});

test("camera: left/right label swaps and dropped frames do not add steps", () => {
  const clean = run({ swaps: 0, drop: 0, seed: 7 }), messy = run({ swaps: 0.35, drop: 0.08, seed: 7 });
  assert.ok(Math.abs(clean.steps - messy.steps) <= 1, `${clean.steps} vs ${messy.steps}`);
  near(messy.stepM, 0.5, 0.12, "messy step");
});

test("camera: standing still or swaying adds no steps and almost no distance", () => {
  const s = run({ step: 0.0001, cadence: 0.001, startX: 0.5, seconds: 8, noise: 0.015 });
  assert.equal(s.steps, 0);
  assert.ok(s.dist < 0.15, `drift ${s.dist.toFixed(3)} m`);
  assert.ok(!s.moving);
});

test("camera: warns when the feet are out of view or the walker comes towards the camera", () => {
  const close = run({ footY: 1.08, seconds: 3, startX: 0.2 });
  assert.equal(close.warn, "close");
  assert.equal(close.steps, 0, "no scale, no steps");
  const towards = run({ towards: 0.12, seconds: 4, startX: 0.3, step: 0.2 });
  assert.equal(towards.warn, "towards");
});

test("camera: a step walk ends after the walker leaves, stops, or takes 12 steps", () => {
  const s = { seen: false, lastSeen: 10, moving: false, lastStep: 9.8, steps: 5 };
  assert.ok(!walkDone(/** @type {any} */ (s), 10.3));
  assert.ok(walkDone(/** @type {any} */ (s), 10.7));
  assert.ok(!walkDone(/** @type {any} */ ({ ...s, steps: 3 }), 20));
  assert.ok(walkDone(/** @type {any} */ ({ ...s, seen: true, moving: true, steps: 12 }), 10));
});

/** Accelerometer magnitude for a walker holding the phone: gravity on a slowly turning axis, plus a sharp bump per step. */
function* gait({ cadence = 1.8, amp = 2.5, seconds = 20, hz = 60, noise = 0.15, seed = 1, bumps = [] } = {}) {
  const random = rng(seed);
  for (let i = 0; i < seconds * hz; i++) {
    const t = i / hz, phase = (t * cadence) % 1;
    let a = cadence ? amp * Math.exp(-(((phase - 0.15) / 0.08) ** 2)) - amp * 0.35 * Math.exp(-(((phase - 0.5) / 0.15) ** 2)) : 0;
    for (const at of bumps) a += 6 * Math.exp(-(((t - at) / 0.05) ** 2));
    const tilt = 0.3 * Math.sin(t * 0.4), g = 9.81 + a + gauss(random) * noise;
    yield [t, g * Math.sin(tilt), g * Math.cos(tilt), gauss(random) * noise];
  }
}
const count = (options, detectorOptions) => { const d = new StepDetector(detectorOptions); for (const [t, x, y, z] of gait(options)) d.push(t, x, y, z); return d; };

test("pedometer: counts walking and running steps within 5%", () => {
  for (const [cadence, amp] of [[1.6, 1.8], [1.9, 3], [2.8, 7]]) {
    const d = count({ cadence, amp, seconds: 20 });
    near(d.steps, cadence * 20, 0.05, `${cadence} steps/s`);
    near(d.cadence(19.9), cadence, 0.08, `cadence ${cadence}`);
  }
});

test("pedometer: a phone held still, or a few bumps, counts nothing", () => {
  assert.equal(count({ cadence: 0, seconds: 20, noise: 0.25 }).steps, 0);
  assert.equal(count({ cadence: 0, seconds: 20, bumps: [2, 5.5, 9, 9.9, 15] }).steps, 0, "isolated bumps and a double tap");
  const d = count({ cadence: 0, seconds: 20 });
  assert.equal(d.cadence(20), 0);
});
