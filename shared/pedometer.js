// @ts-check
// Step counting from the phone's accelerometer, for walking with the phone in hand or pocket. Used by Milestone.
// `StepDetector` is pure (tested with synthetic gait signals); `Pedometer` binds it to devicemotion events.
// Permission: reuse `requestMotion()` from shared/tilt.js inside a tap (iPhone Safari needs that).

/**
 * Peak detector on the acceleration magnitude with gravity removed. A step is a peak above `threshold` m/s²,
 * at least `minGap` s after the previous one. Steps only count once `confirm` of them arrive with gaps under `maxGap` s,
 * so picking the phone up or a single bump never counts; a confirmed run then counts every step, including the first ones.
 */
export class StepDetector {
  constructor({ threshold = 1.1, minGap = 0.24, maxGap = 1.6, confirm = 4 } = {}) {
    Object.assign(this, { threshold, minGap, maxGap, confirm });
    this.steps = 0; this.gravity = null; this.lp = 0; this.prevT = null; this.above = false; this.peak = null;
    /** @type {number[]} peak times not yet confirmed */ this.pending = [];
    /** @type {number[]} recent counted step times */ this.times = [];
    this.lastPeak = -Infinity; this.walking = false;
  }

  /** Steps per second over the last 3 s (0 when stopped). */
  cadence(t) {
    const recent = this.times.filter((s) => t - s <= 3);
    if (recent.length < 2 || t - recent.at(-1) > this.maxGap) return 0;
    return (recent.length - 1) / (recent.at(-1) - recent[0]);
  }

  /** @param {number} t seconds @param {number} ax @param {number} ay @param {number} az m/s², gravity included @returns {number} new steps */
  push(t, ax, ay, az) {
    const m = Math.hypot(ax, ay, az), dt = this.prevT === null ? 0 : Math.min(0.2, t - this.prevT);
    this.prevT = t;
    this.gravity = this.gravity === null ? m : this.gravity + (m - this.gravity) * (1 - Math.exp(-dt / 1.0));
    this.lp += (m - this.gravity - this.lp) * (dt ? 1 - Math.exp(-dt / 0.04) : 1);
    if (this.lp > this.threshold) {
      if (!this.above || this.lp > this.peak.v) this.peak = { t, v: this.lp };
      this.above = true;
      return 0;
    }
    if (!this.above || this.lp > 0) return 0;
    this.above = false; // fell back through zero: the peak is complete
    const at = this.peak.t;
    if (at - this.lastPeak < this.minGap) return 0;
    if (at - this.lastPeak > this.maxGap) { this.pending = []; this.walking = false; }
    this.lastPeak = at;
    if (this.walking) return this.count([at]);
    this.pending.push(at);
    if (this.pending.length < this.confirm) return 0;
    this.walking = true;
    const run = this.pending; this.pending = [];
    return this.count(run);
  }

  count(times) {
    this.steps += times.length;
    this.times = [...this.times, ...times].slice(-12);
    return times.length;
  }
}

/** devicemotion → StepDetector, with event-rate diagnostics and missing-sensor detection. */
export class Pedometer {
  /** @param {{onStep?:(steps:number, t:number)=>void, onNoSensor?:()=>void, noSensorMs?:number}} options */
  constructor({ onStep = () => {}, onNoSensor = () => {}, noSensorMs = 2500 } = {}) {
    Object.assign(this, { onStep, onNoSensor, noSensorMs });
    this.detector = new StepDetector(); this.events = 0; this.stamps = []; this.running = false;
    this.motion = (e) => this.onMotion(e);
  }

  start() {
    this.stop();
    this.detector = new StepDetector(); this.events = 0; this.running = true;
    addEventListener("devicemotion", this.motion);
    this.noSensorTimer = setTimeout(() => { if (this.running && !this.events) this.onNoSensor(); }, this.noSensorMs);
  }

  stop() { this.running = false; removeEventListener("devicemotion", this.motion); clearTimeout(this.noSensorTimer); }

  get steps() { return this.detector.steps; }
  cadence() { return this.detector.cadence(performance.now() / 1000); }
  diagnostics(now = performance.now()) { this.stamps = this.stamps.filter((t) => now - t < 2000); return { hz: this.stamps.length / 2, events: this.events }; }

  onMotion(e) {
    const a = e.accelerationIncludingGravity;
    if (!a || !Number.isFinite(a.x)) return;
    const now = performance.now();
    this.events++; this.stamps.push(now);
    const n = this.detector.push(now / 1000, a.x, a.y ?? 0, a.z ?? 0);
    if (n) this.onStep(this.detector.steps, now / 1000);
  }
}
