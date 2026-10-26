// @ts-check
// Relative tilt: the motion-sensor layer shared by tilt games (Human Pixels' pen, Pass the Panda's ball).
// Calibrates to a recentred pose, maps device axes to screen axes in any orientation, and reports sensor health.

const shortest = (a, b) => ((a - b + 540) % 360) - 180;

/**
 * Requests iOS motion permission. Call synchronously inside a tap: Safari needs BOTH requests to start
 * in the same user gesture, before any await.
 * @returns {Promise<"granted"|"denied"|"unsupported"|"insecure">}
 */
export function requestMotion() {
  if (!globalThis.isSecureContext) return Promise.resolve("insecure");
  if (!globalThis.DeviceOrientationEvent) return Promise.resolve("unsupported");
  const asks = [globalThis.DeviceOrientationEvent, globalThis.DeviceMotionEvent]
    .map((api) => (typeof api?.requestPermission === "function" ? api.requestPermission() : Promise.resolve("granted")));
  return Promise.allSettled(asks).then((results) => (results.every((r) => r.status === "fulfilled" && r.value === "granted") ? "granted" : "denied"));
}

/**
 * Screen-space tilt in degrees relative to the recentred pose. x > 0: right edge lowered (things roll right).
 * y > 0: top edge raised towards the user (things roll down the screen).
 * @typedef {{x:number, y:number}} Tilt
 */
export class TiltSensor {
  /** @param {{onReading?:(tilt:Tilt)=>void, onNoSensor?:()=>void, noSensorMs?:number}} options */
  constructor({ onReading = () => {}, onNoSensor = () => {}, noSensorMs = 2500 } = {}) {
    Object.assign(this, { onReading, onNoSensor, noSensorMs });
    this.raw = null; this.origin = null; this.relative = { beta: 0, gamma: 0 }; this.tilt = { x: 0, y: 0 };
    this.stamps = []; this.events = 0; this.lastEventAt = 0; this.running = false;
    this.orientation = (e) => this.onOrientation(e);
  }

  start() {
    this.stop();
    this.running = true;
    this.origin = null; // (re)starting centres on the current pose
    addEventListener("deviceorientation", this.orientation);
    // Desktop browsers and some in-app browsers expose the API but never fire events.
    this.noSensorTimer = setTimeout(() => { if (this.running && !this.events) this.onNoSensor(); }, this.noSensorMs);
  }

  stop() {
    this.running = false;
    removeEventListener("deviceorientation", this.orientation);
    clearTimeout(this.noSensorTimer);
  }

  /** Makes the current pose the neutral (zero-tilt) pose. */
  recenter() {
    if (this.raw) this.origin = { ...this.raw };
    this.relative = { beta: 0, gamma: 0 }; this.tilt = { x: 0, y: 0 };
  }

  /** Sensor health for diagnostics strips. */
  diagnostics(now = performance.now()) {
    this.stamps = this.stamps.filter((t) => now - t < 2000);
    return { hz: this.stamps.length / 2, events: this.events, ageMs: this.lastEventAt ? now - this.lastEventAt : null, ...this.relative };
  }

  onOrientation(e) {
    if (!Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return;
    const now = performance.now();
    this.events++; this.lastEventAt = now; this.stamps.push(now);
    this.raw = { beta: e.beta, gamma: e.gamma };
    if (!this.origin) this.origin = { ...this.raw };
    // Landscape swaps physical tilt axes into screen coordinates.
    const angle = ((screen.orientation?.angle ?? /** @type {any} */ (globalThis).orientation ?? 0) * Math.PI) / 180;
    const gamma = shortest(this.raw.gamma, this.origin.gamma), beta = shortest(this.raw.beta, this.origin.beta);
    this.relative = { beta, gamma };
    this.tilt = { x: gamma * Math.cos(angle) + beta * Math.sin(angle), y: beta * Math.cos(angle) - gamma * Math.sin(angle) };
    this.onReading(this.tilt);
  }
}
