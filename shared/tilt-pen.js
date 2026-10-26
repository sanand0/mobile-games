// @ts-check
// Tilt pen: the Air Ink interaction (tds-network-games/public/motion/air-ink) as a reusable module.
// Tilt aims a smoothed cursor relative to a recentred pose; holding a button inks; releasing lifts.
// Slow movement leaves thicker ink. A finger-drawing fallback covers missing or denied sensors.
// Calibration and axis mapping live in shared/tilt.js so other tilt games use the same sensor layer.
import { TiltSensor, requestMotion } from "./tilt.js";

export { requestMotion };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * Points are normalized: x, y in [0, 1] of the surface; r is the ink radius as a fraction of surface width.
 * @typedef {{x:number, y:number, r:number}} PenPoint
 */
export class TiltPen {
  /**
   * @param {{surface:HTMLElement, hold:HTMLElement, onDown?:(p:PenPoint)=>void, onPoint?:(p:PenPoint)=>void, onUp?:()=>void,
   *   onFrame?:(cursor:{x:number,y:number,down:boolean})=>void, onNoSensor?:()=>void, rangeX?:number, rangeY?:number, canDraw?:()=>boolean}} options
   */
  constructor({ surface, hold, onDown = () => {}, onPoint = () => {}, onUp = () => {}, onFrame = () => {}, onNoSensor = () => {}, rangeX = 29, rangeY = 34, canDraw = () => true }) {
    Object.assign(this, { surface, hold, onDown, onPoint, onUp, onFrame, onNoSensor, rangeX, rangeY, canDraw });
    /** @type {"off"|"tilt"|"touch"} */ this.mode = "off";
    this.cursor = { x: 0.5, y: 0.5 }; this.target = { x: 0.5, y: 0.5 };
    this.down = false; this.pointer = null;
    this.width = 1; this.height = 1; this.speed = 0; this.stillSince = 0; this.lastTime = 0; this.last = null;
    this.sensor = new TiltSensor({ onReading: (tilt) => this.onTilt(tilt), onNoSensor: () => { if (this.mode === "tilt") this.onNoSensor(); } });
    this.frame = (now) => this.tick(now);
    this.bindInputs();
  }

  /** @param {"tilt"|"touch"} mode */
  start(mode) {
    this.lift();
    this.mode = mode;
    this.hold.hidden = mode !== "tilt";
    // Switching back to tilt centres on the current pose.
    if (mode === "tilt") this.sensor.start(); else this.sensor.stop();
    cancelAnimationFrame(this.raf); this.previous = 0; this.raf = requestAnimationFrame(this.frame);
  }

  stop() {
    this.lift(); this.mode = "off";
    this.sensor.stop(); cancelAnimationFrame(this.raf);
  }

  /** Makes the current pose the centre of the canvas. */
  recenter() {
    this.lift();
    this.sensor.recenter();
    this.cursor = { x: 0.5, y: 0.5 }; this.target = { ...this.cursor };
  }

  /** Sensor health for the diagnostics strip. */
  diagnostics(now = performance.now()) { return { mode: this.mode, ...this.sensor.diagnostics(now) }; }

  /** Tilt relative to the recentred pose, in degrees (recorded with research-consented ink). */
  get relative() { return this.sensor.relative; }

  /** @param {{x:number, y:number}} tilt */
  onTilt({ x, y }) {
    this.target = { x: clamp(0.5 + (x / this.rangeX) * 0.46, 0.03, 0.97), y: clamp(0.5 + (y / this.rangeY) * 0.46, 0.03, 0.97) };
  }

  tick(now) {
    const rect = this.surface.getBoundingClientRect();
    this.width = rect.width || 1; this.height = rect.height || 1;
    // Exponential smoothing that is frame-rate independent (Air Ink uses 19/s).
    const k = this.mode === "touch" ? 1 : 1 - Math.exp(-Math.min(0.05, (now - (this.previous || now)) / 1000) * 19);
    this.cursor.x += (this.target.x - this.cursor.x) * k; this.cursor.y += (this.target.y - this.cursor.y) * k;
    if (this.down) this.addPoint(now);
    this.onFrame({ ...this.cursor, down: this.down });
    this.previous = now; this.raf = requestAnimationFrame(this.frame);
  }

  point() { return { x: this.cursor.x, y: this.cursor.y, r: 5 / this.width }; }

  addPoint(now, first = false) {
    const p = this.point();
    const px = p.x * this.width, py = p.y * this.height;
    const distance = this.last ? Math.hypot(px - this.last.px, py - this.last.py) : 0;
    const velocity = distance / clamp((now - this.lastTime) / 1000, 0.001, 0.06);
    this.speed = this.speed * 0.6 + velocity * 0.4;
    if (this.speed > 10) this.stillSince = now;
    // Scale Air Ink's pixel radius (tuned for ~360px canvases) to this surface.
    const radius = clamp(1 + 7.8 / (1 + (this.speed / 75) ** 1.7) + 2.2 * clamp((now - this.stillSince) / 650, 0, 1), 1, 11) * (this.width / 360);
    p.r = radius / this.width;
    this.lastTime = now;
    if (!first && this.last && distance < 1.2 && Math.abs(this.last.r - p.r) < 0.004) return;
    this.last = { px, py, r: p.r };
    (first ? this.onDown : this.onPoint)(p);
  }

  /** @param {Event} [event] */
  press(event) {
    if (this.down || this.mode === "off" || !this.canDraw()) return;
    if (this.mode === "tilt" && !this.sensor.raw) return;
    event?.preventDefault();
    this.down = true; this.speed = 0; this.last = null;
    this.stillSince = this.lastTime = performance.now();
    this.hold.classList.add("down");
    this.addPoint(this.lastTime, true);
    navigator.vibrate?.(8);
  }

  lift() {
    if (!this.down) return;
    this.down = false; this.pointer = null; this.last = null;
    this.hold.classList.remove("down");
    this.onUp();
  }

  bindInputs() {
    const { hold, surface } = this;
    // Capture is best-effort: it throws for pointers the browser no longer tracks (and synthetic test events).
    const capture = (el, id) => { try { el.setPointerCapture(id); } catch { /* keep drawing without capture */ } };
    hold.addEventListener("pointerdown", (e) => {
      if (this.mode !== "tilt") return;
      this.pointer = e.pointerId; capture(hold, e.pointerId); this.press(e);
    });
    for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) hold.addEventListener(name, (e) => { if (this.pointer === /** @type {PointerEvent} */ (e).pointerId) this.lift(); });
    hold.addEventListener("keydown", (e) => { if (e.code === "Space" && !e.repeat) this.press(e); });
    hold.addEventListener("keyup", (e) => { if (e.code === "Space") { e.preventDefault(); this.lift(); } });
    hold.addEventListener("contextmenu", (e) => e.preventDefault());
    // Finger fallback: the drawing surface itself is the pen.
    const toTarget = (e) => {
      const rect = surface.getBoundingClientRect();
      this.target = { x: clamp((e.clientX - rect.left) / rect.width, 0, 1), y: clamp((e.clientY - rect.top) / rect.height, 0, 1) };
    };
    surface.addEventListener("pointerdown", (e) => {
      if (this.mode !== "touch") return;
      toTarget(e); this.cursor = { ...this.target };
      this.pointer = e.pointerId; capture(surface, e.pointerId); this.press(e);
    });
    surface.addEventListener("pointermove", (e) => { if (this.mode === "touch" && this.pointer === e.pointerId) toTarget(e); });
    for (const name of ["pointerup", "pointercancel"]) surface.addEventListener(name, (e) => { if (this.mode === "touch" && this.pointer === /** @type {PointerEvent} */ (e).pointerId) this.lift(); });
    addEventListener("blur", () => this.lift());
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.lift(); });
  }
}
