// @ts-check
// Pass the Panda core: spiral seating, grid encoding, routes, ball physics, the presenter-authoritative room,
// the phone session, virtual phones and exports. No DOM access: shared by the page and Node tests.
// Grid coordinates: x grows east (right), y grows north (up). Ball coordinates inside a tile: x right, y down, in [0, 1].

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const median = (xs) => quantile(xs, 0.5);
const quantile = (xs, q) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

/** Tiles are drawn 3 wide × 4 tall (phone-shaped); seating distance uses the same proportions so the crowd grows as a disc. */
export const TILE = { w: 3, h: 4 };
export const DIRS = { N: [0, 1], E: [1, 0], S: [0, -1], W: [-1, 0] };
export const OPPOSITE = { N: "S", E: "W", S: "N", W: "E" };
export const DIR_NAMES = { N: "north", E: "east", S: "south", W: "west" };
/** Screen-space unit vector of each direction (screen y grows down). */
export const SCREEN = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
export const NAMES = ["Bao", "Mochi", "Tofu", "Dumpling", "Sesame", "Bamboo", "Lychee", "Noodle", "Pebble", "Miso", "Yuzu", "Kumo", "Lotus", "Jade", "Plum", "Ginger", "Hana", "Pip", "Momo", "Cocoa", "Taro", "Kiwi", "Biscuit", "Nori", "Peach", "Soba", "Udon", "Mango", "Boba", "Chai"];
export const MAX_PANDAS = NAMES.length;
/** Each panda's scarf colour: golden-angle hues so neighbours in the list never look alike. */
export const pandaColor = (p) => `oklch(68% 0.17 ${Math.round((p * 137.508 + 20) % 360)})`;
/**
 * Route colour by age. f = 0 is newest (hot cinnabar), f = 1 is oldest (cool, faded blue). Lightness and chroma fall
 * with age too, so the order reads without colour vision.
 */
export const ageColor = (f, alpha = 1) => {
  f = clamp(f, 0, 1);
  return `oklch(${(74 - f * 26).toFixed(1)}% ${(0.19 - f * 0.1).toFixed(3)} ${(35 + f * 225).toFixed(0)} / ${alpha})`;
};

// ---------- Seating ----------
const R = 16;
/** Seat order: every cell within ±16, sorted by visual distance from the centre, then clockwise from north. */
export const SPIRAL = (() => {
  const cells = [];
  for (let x = -R; x <= R; x++) for (let y = -R; y <= R; y++) cells.push({ x, y, d: (x * TILE.w) ** 2 + (y * TILE.h) ** 2, a: (Math.atan2(x, y) + 2 * Math.PI) % (2 * Math.PI) });
  return cells.sort((p, q) => p.d - q.d || p.a - q.a).map(({ x, y }) => ({ x, y }));
})();
const INDEX = new Map(SPIRAL.map((c, i) => [`${c.x},${c.y}`, i]));
export const indexOf = (x, y) => INDEX.get(`${x},${y}`) ?? -1;
/** NEIGHBOURS[i][dir] is the seat index next to seat i in that direction, or -1 off the board. */
export const NEIGHBOURS = SPIRAL.map(({ x, y }) => Object.fromEntries(Object.entries(DIRS).map(([d, [dx, dy]]) => [d, indexOf(x + dx, y + dy)])));
export const dirBetween = (a, b) => Object.keys(DIRS).find((d) => NEIGHBOURS[a]?.[d] === b) ?? null;
export const label = (idx) => { const { x, y } = SPIRAL[idx]; const s = (v) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : "0"); return `${s(x)}, ${s(y)}`; };

/** Grid cell codes, one character per seat index in the `state` broadcast. */
export const CELL = { EMPTY: 0, NEW: 1, VISITED: 2, AWAY: 3 };
export const encodeGrid = (codes) => codes.join("").replace(/0+$/, "");
export const decodeGrid = (text = "") => [...text].map(Number);
const passable = (code) => code === CELL.NEW || code === CELL.VISITED;

/**
 * Shortest route over live, panda-free seats from `from` to the nearest seat whose code is `want` (default: not yet visited).
 * @returns {number[]|null} seat indices from `from` to the target, inclusive
 */
export function route(grid, from, busy = new Set(), want = CELL.NEW) {
  const prev = new Map([[from, -1]]), queue = [from];
  for (let q = 0; q < queue.length; q++) {
    const at = queue[q];
    if (at !== from && grid[at] === want) {
      const path = [];
      for (let i = at; i !== -1; i = prev.get(i)) path.push(i);
      return path.reverse();
    }
    for (const next of Object.values(NEIGHBOURS[at])) {
      if (next < 0 || prev.has(next) || !passable(grid[next]) || busy.has(next)) continue;
      prev.set(next, at); queue.push(next);
    }
  }
  return null;
}

// ---------- Ball physics ----------
/** Tilt (degrees, screen space) to acceleration in tiles/s². A small dead zone keeps a resting phone still. */
export function tiltToAccel({ x, y }, gain = 14, dead = 2.5) {
  const f = (deg) => Math.sign(deg) * Math.sin((clamp(Math.abs(deg) - dead, 0, 30) * Math.PI) / 180) * gain;
  return { ax: f(x), ay: f(y) };
}

/** A panda rolling inside one tile. Closed edges bounce; crossing an open edge returns that direction. */
export class Ball {
  constructor() { this.x = 0.5; this.y = 0.5; this.vx = 0; this.vy = 0; this.r = 0.11; /** @type {{x:number,y:number}|null} */ this.grab = null; }

  /** Enters through edge `from` (null drops into the centre) at offset `at` along that edge, moving inward at `v` tiles/s. */
  enter(from, at = 0.5, v = 0.8) {
    // Gentle entry: with friction 1.1/s it coasts at most ~0.45 tiles, so the panda settles in view and only tilt moves it on.
    const r = this.r, speed = clamp(v * 0.3, 0.25, 0.5), a = clamp(at, r, 1 - r);
    Object.assign(this, { x: 0.5, y: 0.5, vx: 0, vy: 0, grab: null });
    if (from === "N") Object.assign(this, { x: a, y: r, vy: speed });
    if (from === "S") Object.assign(this, { x: a, y: 1 - r, vy: -speed });
    if (from === "W") Object.assign(this, { x: r, y: a, vx: speed });
    if (from === "E") Object.assign(this, { x: 1 - r, y: a, vx: -speed });
  }

  /**
   * @param {number} dt seconds @param {number} ax @param {number} ay tiles/s² @param {(dir:string)=>boolean} open
   * @returns {string|null} the edge the panda rolled out through
   */
  step(dt, ax, ay, open) {
    dt = clamp(dt, 0, 0.05);
    if (this.grab) {
      // Finger drag: follow the finger, remember its velocity for the flick.
      const k = dt ? 1 / dt : 0;
      this.vx = this.vx * 0.5 + (this.grab.x - this.x) * k * 0.5; this.vy = this.vy * 0.5 + (this.grab.y - this.y) * k * 0.5;
      this.x = this.grab.x; this.y = this.grab.y;
    } else {
      const friction = Math.exp(-1.1 * dt);
      this.vx = (this.vx + ax * dt) * friction; this.vy = (this.vy + ay * dt) * friction;
      const speed = Math.hypot(this.vx, this.vy);
      if (speed > 3) { this.vx *= 3 / speed; this.vy *= 3 / speed; }
      this.x += this.vx * dt; this.y += this.vy * dt;
    }
    const r = this.r;
    const edges = [["W", this.x < r, () => { this.x = r; this.vx = Math.abs(this.vx) * 0.45; }, this.x < 0],
      ["E", this.x > 1 - r, () => { this.x = 1 - r; this.vx = -Math.abs(this.vx) * 0.45; }, this.x > 1],
      ["N", this.y < r, () => { this.y = r; this.vy = Math.abs(this.vy) * 0.45; }, this.y < 0],
      ["S", this.y > 1 - r, () => { this.y = 1 - r; this.vy = -Math.abs(this.vy) * 0.45; }, this.y > 1]];
    for (const [dir, touching, bounce, crossed] of edges) {
      if (!touching) continue;
      if (!open(dir)) bounce();
      else if (crossed) { this.grab = null; return dir; }
    }
    return null;
  }

  /** Offset `o` along `dir`'s edge and outward speed `s`, for the hand-off. (Not `at` or `v`: those are the envelope's timestamp and version.) */
  exit(dir) {
    const along = dir === "N" || dir === "S" ? this.x : this.y;
    const out = { N: -this.vy, S: this.vy, W: -this.vx, E: this.vx }[dir];
    return { o: Math.round(clamp(along, 0, 1) * 1000) / 1000, s: Math.round(clamp(out, 0.6, 2.2) * 100) / 100 };
  }
}

export const topics = (room) => {
  const base = `pass-the-panda/v1/${room}`;
  return { up: `${base}/up`, all: `${base}/all`, client: (id) => `${base}/c/${id}` };
};
export { roomFromKey, presenterKey, verifier } from "../shared/signing.js";

// ---------- Presenter room (the authoritative "server") ----------
const ID = /^[a-z0-9]{6,32}$/i;
const int = (v, lo, hi) => (Number.isFinite(v) ? Math.round(clamp(v, lo, hi)) : lo);
const MAX_TRACE = 400;

/**
 * Seats, pandas and every hand-off. `send(to, data)` delivers to "all" or a client id; the caller signs.
 * Seat lifecycle: live → away (silent > awayMs: its panda is rescued) → gone (silent > goneMs: the next joiner takes the seat).
 * Pandas move only here: phones ask to pass, this room decides, and the new holder is told directly.
 */
export class PandaRoom {
  constructor({ send = (_to, _data) => {}, now = () => Date.now(), awayMs = 6000, goneMs = 30000, holdMs = 15000, revisitMs = 7000, roundMs = 120000, ackMs = 1200 } = {}) {
    Object.assign(this, { send, now, awayMs, goneMs, holdMs, revisitMs, roundMs, ackMs });
    /** @type {any[]} sparse, by seat index */ this.seats = [];
    /** @type {Map<string, number>} */ this.clients = new Map();
    /** @type {any[]} */ this.pandas = [];
    /** @type {any[]} */ this.events = [];
    /** @type {any[]} consented in-tile rolls, one per hold */ this.traces = [];
    this.phase = "lobby"; this.round = 1; this.playMs = 0; this.lastTick = now(); this.serial = 0; this.stateAt = -1e9;
    this.version = 0; this.messages = 0; this.joins = 0; this.blocked = 0; this.endReason = null;
  }

  status(seat, now = this.now()) {
    if (!seat?.cid) return "empty";
    const silent = now - seat.seen;
    return silent < this.awayMs ? "live" : silent < this.goneMs ? "away" : "gone";
  }

  /** Milliseconds of play in this round (pauses excluded). */
  clock(now = this.now()) { return Math.round(this.playMs + (this.phase === "play" ? now - this.lastTick : 0)); }

  code(idx, now = this.now()) {
    const seat = this.seats[idx], st = this.status(seat, now);
    return st === "live" ? (seat.visits ? CELL.VISITED : CELL.NEW) : st === "away" ? CELL.AWAY : CELL.EMPTY;
  }

  grid(now = this.now()) {
    const codes = Array(this.seats.length).fill(0);
    this.seats.forEach((s, i) => { if (s) codes[i] = this.code(i, now); });
    return codes;
  }

  pandaAt(idx) { return this.pandas.find((p) => p.idx === idx) ?? null; }
  busy(except = null) { return new Set(this.pandas.filter((p) => p !== except).map((p) => p.idx)); }
  limitFor(seat) { return (seat?.visits ?? 0) > 1 ? this.revisitMs : this.holdMs; }

  counts(now = this.now()) {
    const c = { live: 0, away: 0, gone: 0, visited: 0, seated: 0, pass: 0, timeout: 0, rescue: 0, flight: 0, blocked: this.blocked };
    for (const seat of this.seats) {
      if (!seat?.cid) continue;
      const st = this.status(seat, now);
      c.seated++; c[st]++;
      if (st === "live" && seat.visits) c.visited++;
    }
    for (const e of this.events) if (e.kind in c) c[e.kind]++;
    return c;
  }

  /** @param {any} msg a phone message from the up topic */
  handle(msg) {
    if (!msg || msg.v !== 1 || typeof msg.id !== "string" || !ID.test(msg.id)) return;
    this.messages++;
    const { id } = msg, now = this.now();
    if (msg.t === "hello") return this.join(id, msg);
    if (!["roll", "hb", "pass", "bye"].includes(msg.t)) return;
    const seat = this.seats[this.clients.get(id) ?? -1];
    if (!seat || seat.cid !== id) { if (msg.t !== "bye") this.join(id, msg); return; }
    if (msg.t === "bye") { seat.seen = Math.min(seat.seen, now - this.awayMs); this.version++; return; }
    const wasLive = this.status(seat, now) === "live";
    seat.seen = now;
    if (!wasLive) this.version++;
    const truth = this.pandaAt(seat.idx);
    if (msg.t === "pass") return this.pass(seat, truth, msg);
    // roll / hb: does the phone agree about what it holds?
    if (!truth) { if (msg.p != null) this.sync(seat); return; }
    if (msg.p !== truth.p || msg.h !== truth.h) return this.sync(seat);
    if (!truth.ackAt) {
      truth.ackAt = now;
      const e = this.events[truth.event];
      if (e?.h === truth.h && e.latency == null) e.latency = now - truth.sentAt;
    }
    if (msg.t === "roll") {
      truth.rx = int(msg.x, 0, 1000); truth.ry = int(msg.y, 0, 1000); truth.rollAt = now;
      if (seat.trace && truth.trace.length < MAX_TRACE) truth.trace.push([now - truth.since, truth.rx, truth.ry]);
    }
  }

  join(id, msg) {
    const now = this.now();
    let idx = this.clients.get(id);
    if (idx === undefined || this.seats[idx]?.cid !== id) {
      // A presenter that lost its state lets a phone reclaim its old, still-free seat.
      const claim = Number.isInteger(msg.seat) && msg.round === this.round && msg.seat >= 0 && msg.seat < SPIRAL.length && !this.seats[msg.seat]?.cid ? msg.seat : -1;
      idx = claim >= 0 ? claim : SPIRAL.findIndex((_, i) => ["empty", "gone"].includes(this.status(this.seats[i], now)));
      if (idx < 0) return this.send(id, { t: "seat", to: id, idx: null, round: this.round, phase: this.phase });
      const old = this.seats[idx];
      if (old?.cid) this.clients.delete(old.cid);
      this.seats[idx] = { idx, ...SPIRAL[idx], cid: id, seen: now, visits: 0, firstAt: null, holdTotal: 0, mode: null, os: null, trace: false, history: (old?.history ?? 0) + (old?.cid ? 1 : 0), syncAt: 0 };
      this.clients.set(id, idx);
      this.joins++;
    }
    const seat = this.seats[idx];
    seat.seen = now;
    if (msg.t === "hello") {
      seat.mode = msg.m === "touch" ? "touch" : "tilt";
      seat.os = ["ios", "android", "other"].includes(msg.os) ? msg.os : "other";
      seat.trace = msg.trace === true;
    }
    this.version++;
    this.send(id, { t: "seat", to: id, idx, x: seat.x, y: seat.y, round: this.round, phase: this.phase });
    this.sync(seat, true);
  }

  /** Tells a seat what it holds. Rate-limited unless forced. `entry` describes how the panda rolls in. */
  sync(seat, force = false, entry = {}) {
    const now = this.now();
    if (!seat?.cid || (!force && now - seat.syncAt < 700)) return;
    seat.syncAt = now;
    const panda = this.pandaAt(seat.idx);
    this.send(seat.cid, panda
      ? { t: "hold", to: seat.cid, n: ++this.serial, p: panda.p, h: panda.h, from: null, o: 0.5, s: 0.8, ...entry, age: now - panda.since, limit: this.limitFor(seat) }
      : { t: "hold", to: seat.cid, n: ++this.serial, p: null });
  }

  pass(seat, panda, msg) {
    if (!panda || panda.p !== msg.p) return this.sync(seat, true); // stale: tell the phone it holds nothing (or something else)
    if (panda.h !== msg.h) return this.sync(seat);
    const to = NEIGHBOURS[seat.idx][msg.d] ?? -1, o = clamp(+msg.o || 0.5, 0, 1), s = clamp(+msg.s || 0.8, 0.6, 2.2);
    if (this.phase !== "play" || to < 0 || this.status(this.seats[to]) !== "live" || this.pandaAt(to)) {
      // Missing, inactive or busy neighbour: bounce the panda back in through the edge it tried.
      this.blocked++;
      return this.sync(seat, true, { from: msg.d, o, s: 0.6, bounce: true });
    }
    this.transfer(panda, to, "pass", { from: OPPOSITE[msg.d], o, s });
  }

  /** Moves a panda to seat `to`: the one place ownership changes. */
  transfer(panda, to, kind, entry = {}) {
    const now = this.now(), t = this.clock(now), was = SPIRAL[panda.idx], from = this.seats[panda.idx], seat = this.seats[to];
    const holdMs = now - panda.since;
    if (from) from.holdTotal += holdMs;
    if (panda.trace.length) this.traces.push({ p: panda.p, h: panda.h, x: was.x, y: was.y, points: panda.trace });
    seat.visits++;
    seat.firstAt ??= t;
    panda.streak = seat.visits > 1 ? panda.streak + 1 : 0;
    Object.assign(panda, { idx: to, h: panda.h + 1, since: now, sentAt: now, ackAt: null, rx: 500, ry: 500, rollAt: 0, trace: [], event: this.events.length });
    panda.path.push({ x: seat.x, y: seat.y, t, kind });
    this.events.push({ t, p: panda.p, h: panda.h, kind, from: [was.x, was.y], to: [seat.x, seat.y], holdMs, latency: null, revisit: seat.visits > 1 });
    this.version++;
    this.sync(seat, true, entry);
    if (from && from !== seat) this.sync(from, true);
  }

  /**
   * Moves a panda on without its holder: one step along the route to the nearest unvisited phone, or a "flight" straight
   * there when no live path exists (or the panda keeps circling visited phones).
   */
  autoPass(panda, kind, fly = false) {
    const grid = this.grid(), busy = this.busy(panda);
    const path = route(grid, panda.idx, busy) ?? (this.status(this.seats[panda.idx]) === "live" ? null : route(grid, panda.idx, busy, CELL.VISITED));
    if (path && !fly && path.length > 1) return this.transfer(panda, path[1], kind, { from: OPPOSITE[dirBetween(panda.idx, path[1])] });
    if (path && fly) return this.transfer(panda, path.at(-1), "flight");
    // No live path: fly to the nearest free live phone, preferring ones still waiting for a turn.
    const { x, y } = SPIRAL[panda.idx];
    const options = this.seats.filter((s) => s && s.idx !== panda.idx && this.status(s) === "live" && !busy.has(s.idx));
    const best = options.sort((a, b) => (a.visits ? 1 : 0) - (b.visits ? 1 : 0) || ((a.x - x) * TILE.w) ** 2 + ((a.y - y) * TILE.h) ** 2 - (((b.x - x) * TILE.w) ** 2 + ((b.y - y) * TILE.h) ** 2))[0];
    if (best && (!best.visits || this.status(this.seats[panda.idx]) !== "live")) return this.transfer(panda, best.idx, "flight");
    panda.since = this.now(); // nowhere better to go: the holder keeps it for another turn
  }

  /** Places `n` new pandas on live, free phones, as far as possible from every other panda. */
  spawn(n = 1) {
    const now = this.now();
    for (let k = 0; k < n && this.pandas.length < MAX_PANDAS; k++) {
      const busy = this.busy(), free = this.seats.filter((s) => s && this.status(s, now) === "live" && !busy.has(s.idx));
      if (!free.length) return;
      const far = (s) => this.pandas.length ? Math.min(...this.pandas.map((p) => ((SPIRAL[p.idx].x - s.x) * TILE.w) ** 2 + ((SPIRAL[p.idx].y - s.y) * TILE.h) ** 2)) - (s.visits ? 1e6 : 0) : -s.idx;
      const seat = free.reduce((a, b) => (far(b) > far(a) ? b : a));
      const used = new Set(this.pandas.map((p) => p.p)), p = [...NAMES.keys()].find((i) => !used.has(i));
      const panda = { p, idx: seat.idx, h: 0, since: now, sentAt: now, ackAt: null, streak: 0, rx: 500, ry: 500, rollAt: 0, trace: [], event: this.events.length, path: [{ x: seat.x, y: seat.y, t: this.clock(now), kind: "spawn" }] };
      this.pandas.push(panda);
      seat.visits++; seat.firstAt ??= this.clock(now);
      this.events.push({ t: this.clock(now), p, h: 0, kind: "spawn", from: [seat.x, seat.y], to: [seat.x, seat.y], holdMs: 0, latency: null, revisit: false });
      this.sync(seat, true);
    }
    this.version++;
  }

  /** About one panda per 10 live phones, so a 2-minute round gives everyone a turn. */
  pandaCount(live = this.counts().live) { return clamp(Math.round(live / 10), 1, MAX_PANDAS); }

  start() {
    if (this.phase === "finale") this.reset();
    const fresh = this.phase === "lobby";
    this.advance();
    this.phase = "play"; this.endReason = null;
    if (fresh) this.spawn(this.pandaCount());
    this.version++; this.broadcast();
  }

  pause() { this.advance(); this.phase = "pause"; this.version++; this.broadcast(); }

  finish(reason = "presenter") {
    this.advance();
    this.phase = "finale"; this.endReason = reason;
    for (const p of this.pandas) if (this.seats[p.idx]) this.seats[p.idx].holdTotal += this.now() - p.since;
    this.version++; this.broadcast();
  }

  /** New round: same seats, no pandas, no visits. */
  reset() {
    const holders = this.pandas.map((p) => this.seats[p.idx]);
    Object.assign(this, { phase: "lobby", round: this.round + 1, playMs: 0, pandas: [], events: [], traces: [], blocked: 0, endReason: null });
    for (const seat of this.seats) if (seat) Object.assign(seat, { visits: 0, firstAt: null, holdTotal: 0 });
    for (const seat of holders) this.sync(seat, true);
    this.version++; this.broadcast();
  }

  /** Housekeeping, every ~250 ms: rescues, timeouts, resends, the round's end and the 1 Hz state broadcast. */
  /** Accounts for the time since the last call: play time runs, paused pandas' timers freeze. */
  advance() {
    const now = this.now(), dt = now - this.lastTick;
    this.lastTick = now;
    if (this.phase === "play") this.playMs += dt;
    if (this.phase === "pause") for (const p of this.pandas) { p.since += dt; p.sentAt += dt; }
    return now;
  }

  tick() {
    const now = this.advance();
    if (this.phase === "play") {
      for (const panda of [...this.pandas]) {
        const seat = this.seats[panda.idx];
        if (this.status(seat, now) !== "live") this.autoPass(panda, "rescue");
        else if (panda.streak >= 4 && now - panda.since > 1500) this.autoPass(panda, "flight", true);
        else if (now - panda.since > this.limitFor(seat)) this.autoPass(panda, "timeout");
        else if (!panda.ackAt && now - panda.sentAt > this.ackMs && now - seat.syncAt > this.ackMs) this.sync(seat, true);
      }
      const c = this.counts(now);
      if (c.live && c.visited === c.live && this.playMs > 2000) this.finish("complete");
      else if (this.playMs >= this.roundMs) this.finish("time");
    }
    if (now - this.stateAt >= 1000) this.broadcast();
  }

  broadcast() {
    const now = this.now(), c = this.counts(now);
    this.stateAt = now;
    this.send("all", { t: "state", phase: this.phase, round: this.round, g: encodeGrid(this.grid(now)), pk: this.pandas.map((p) => [p.idx, p.h, p.p]), live: c.live, done: c.visited, left: Math.max(0, this.roundMs - this.clock(now)) });
  }

  /**
   * Frees every seat held by clients matching `drop` (e.g. virtual phones). In the lobby, the remaining phones move inward
   * in seat order so the grid shrinks back around the real crowd; during play they stay put and pandas are rescued.
   * @param {(id:string)=>boolean} drop
   */
  release(drop) {
    let freed = 0;
    for (const seat of this.seats) if (seat?.cid && drop(seat.cid)) { this.clients.delete(seat.cid); this.seats[seat.idx] = undefined; freed++; }
    if (this.phase === "lobby") {
      const kept = this.seats.filter(Boolean);
      this.seats = [];
      kept.forEach((seat, i) => {
        Object.assign(seat, { idx: i, ...SPIRAL[i] });
        this.seats[i] = seat; this.clients.set(seat.cid, i);
        this.send(seat.cid, { t: "seat", to: seat.cid, idx: i, x: seat.x, y: seat.y, round: this.round, phase: this.phase });
      });
    }
    this.version++;
    return freed;
  }

  serialize() {
    return JSON.stringify({ v: 1, phase: this.phase === "play" ? "pause" : this.phase, round: this.round, playMs: this.playMs, joins: this.joins, blocked: this.blocked, endReason: this.endReason, roundMs: this.roundMs, seats: this.seats, pandas: this.pandas, events: this.events, traces: this.traces });
  }

  /** Restores a saved room. Running games come back paused; phones re-announce themselves after the presenter's `hi`. */
  restore(json) {
    const data = JSON.parse(json);
    if (data.v !== 1) return false;
    const now = this.now();
    Object.assign(this, { phase: data.phase, round: data.round, playMs: data.playMs, joins: data.joins, blocked: data.blocked, endReason: data.endReason, roundMs: data.roundMs, pandas: data.pandas, events: data.events, traces: data.traces });
    this.seats = data.seats.map((s) => s && { ...s, seen: now - this.awayMs + 4000, syncAt: 0 });
    this.clients = new Map(this.seats.filter((s) => s?.cid).map((s) => [s.cid, s.idx]));
    for (const p of this.pandas) { p.since = now; p.sentAt = now; p.ackAt = null; }
    this.lastTick = now; this.version++;
    return true;
  }
}

// ---------- Phone session ----------
/**
 * Phone-side protocol state. `send(data)` publishes to the up topic and returns false when offline.
 * The phone never moves a panda on its own: it rolls its ball, asks to pass, and waits for the presenter's `hold`.
 */
export class PandaSession {
  constructor({ id, send, now = () => performance.now(), onChange = (_type) => {} }) {
    Object.assign(this, { id, send, now, onChange });
    this.seat = null; this.x = 0; this.y = 0; this.ready = false; this.waiting = false;
    this.round = 0; this.phase = "lobby"; this.grid = []; this.pandas = []; this.live = 0; this.done = 0; this.endsAt = null;
    /** @type {{p:number, h:number, since:number, limit:number}|null} */ this.holding = null;
    /** @type {any} */ this.passing = null;
    this.lastN = 0; this.lastSend = -1e9; this.ball = new Ball(); this.hintAt = -1e9; this.hintDir = null;
    this.mode = "tilt"; this.os = "other"; this.trace = false;
    this.turns = 0; this.passes = 0; this.heldMs = 0; this.lastPass = null;
  }

  // seat and round ride on every message so a presenter that lost its state can hand the same seat back.
  msg(t, data = {}) { return this.send({ v: 1, t, id: this.id, seat: this.seat ?? undefined, round: this.round, ...data }); }
  hello() { this.lastSend = this.now(); return this.msg("hello", { m: this.mode, os: this.os, trace: this.trace, p: this.holding?.p ?? null, h: this.holding?.h ?? null }); }

  /** @param {any} data a verified presenter message */
  receive(data) {
    if (data.to && data.to !== this.id) return;
    const now = this.now();
    let type = data.t;
    if (data.t === "hi") { this.lastN = 0; this.hello(); } // a restarted presenter numbers its messages afresh
    if (data.t === "state") {
      if (this.round && data.round !== this.round) { this.turns = this.passes = this.heldMs = 0; this.lastPass = null; }
      Object.assign(this, { phase: data.phase, round: data.round, grid: decodeGrid(data.g), pandas: data.pk ?? [], live: data.live, done: data.done, endsAt: now + data.left });
    }
    if (data.t === "seat") {
      this.waiting = data.idx === null; this.ready = !this.waiting;
      Object.assign(this, { seat: data.idx, x: data.x ?? 0, y: data.y ?? 0, round: data.round, phase: data.phase });
    }
    if (data.t === "hold") {
      if (data.n <= this.lastN) return; // late duplicate or reordered message
      this.lastN = data.n;
      const mine = this.holding, same = !!mine && data.p === mine.p && data.h === mine.h;
      if (data.p == null) {
        if (this.passing) { this.passes++; this.lastPass = { d: this.passing.d, at: now }; type = "passed"; }
        if (mine) this.heldMs += now - mine.since;
        this.holding = this.passing = null;
      } else if (!same || data.bounce) {
        if (mine && !same) this.heldMs += now - mine.since;
        if (!same) this.turns++;
        this.holding = { p: data.p, h: data.h, since: now - (data.age ?? 0), limit: data.limit ?? 15000 };
        this.passing = null; this.hintAt = -1e9;
        this.ball.enter(data.from ?? null, data.o, data.s);
        type = same ? "bounce" : "arrive";
      } else if (mine) mine.limit = data.limit ?? mine.limit; // a resend of what we already hold (maybe mid-pass): keep rolling
    }
    this.onChange(type);
  }

  busy() { return new Set(this.pandas.map((p) => p[0]).filter((i) => i !== this.seat)); }

  /** Can the panda roll out through this edge? Missing, inactive and busy neighbours are walls. */
  open(dir) {
    if (this.phase !== "play" || this.seat === null) return false;
    const n = NEIGHBOURS[this.seat][dir];
    return n >= 0 && passable(this.grid[n]) && !this.busy().has(n);
  }

  /** The edge to roll towards: the first step to the nearest phone still waiting for a panda, else any open edge. */
  hint() {
    const now = this.now();
    if (now - this.hintAt < 250) return this.hintDir;
    this.hintAt = now;
    if (this.seat === null) return (this.hintDir = null);
    const path = route(this.grid, this.seat, this.busy());
    return (this.hintDir = path && path.length > 1 ? dirBetween(this.seat, path[1]) : Object.keys(DIRS).find((d) => this.open(d)) ?? null);
  }

  /** Rolls the panda (or the lobby's practice panda). Returns the edge it left through, if any. */
  step(dt, ax, ay) {
    if (this.passing || this.phase === "pause" || (!this.holding && this.phase !== "lobby")) return null;
    const d = this.ball.step(dt, ax, ay, (dir) => !!this.holding && this.open(dir));
    if (!d) return null;
    this.passing = { p: this.holding.p, h: this.holding.h, d, ...this.ball.exit(d), sentAt: -1e9, tries: 0, since: this.now() };
    this.flush();
    return d;
  }

  /** Call every frame (or ≥ 8 Hz): pass requests repeat until answered; rolls go out at ~8 Hz; heartbeats every 2 s. */
  flush() {
    const now = this.now();
    if (!this.ready) { if (now - this.lastSend > (this.waiting ? 10000 : 2000)) this.hello(); return; }
    const pass = this.passing;
    if (pass) {
      if (now - pass.sentAt < 350) return;
      // No answer for ~4 s: keep the panda. The presenter's resync will correct us if it actually moved.
      if (pass.tries >= 12) { this.passing = null; this.ball.enter(pass.d, pass.o, 0.6); this.onChange("bounce"); return; }
      pass.tries++; pass.sentAt = now; this.lastSend = now;
      this.msg("pass", { p: pass.p, h: pass.h, d: pass.d, o: pass.o, s: pass.s });
    } else if (this.holding && now - this.lastSend >= 120) {
      this.lastSend = now;
      this.msg("roll", { p: this.holding.p, h: this.holding.h, x: Math.round(this.ball.x * 1000), y: Math.round(this.ball.y * 1000) });
    } else if (now - this.lastSend > 2000) {
      this.lastSend = now;
      this.msg("hb", { p: this.holding?.p ?? null, h: this.holding?.h ?? null });
    }
  }
}

// ---------- Simulation ----------
/** Deterministic PRNG so simulations and tests are reproducible. */
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) ^ Math.imul(s ^ (s >>> 13), 3266489917)), (s >>> 0) / 4294967296);
}

/** Ids that simulatedCrowd generates, so the presenter can remove virtual phones even after a reload. */
export const VIRTUAL_ID = /^vp\d+x\d{4}$/;
const ROLES = [["slow", 0.1], ["wrong", 0.08], ["sleepy", 0.05], ["touch", 0.05], ["leaver", 0.06], ["rejoin", 0.06], ["late", 0.1]];

/**
 * Plans for a rehearsal crowd. With chaos: 10% slow, 8% often tilt the wrong way, 5% never tilt (timeouts), 5% finger mode,
 * 6% leave for good, 6% drop for 9 s and return (their panda is rescued), 10% join late. Times in ms.
 */
export function simulatedCrowd(n, { seed = 1, chaos = true, lateAt = 15000 } = {}) {
  const random = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    let r = chaos ? random() : 1, role = "good";
    for (const [name, share] of ROLES) { if (r < share) { role = name; break; } r -= share; }
    return {
      id: `vp${seed}x${String(i).padStart(4, "0")}`, role, seed: seed * 1000 + i, trace: i % 3 === 0, mode: role === "touch" ? "touch" : "tilt",
      joinAt: (role === "late" ? lateAt : 0) + random() * Math.min(4000, 200 + n * 10),
      dropAt: role === "leaver" ? 8000 + random() * 20000 : role === "rejoin" ? 6000 + random() * 10000 : null,
      returnAfter: role === "rejoin" ? 9000 : null,
      reaction: role === "slow" ? [2500, 6000] : [350, 1400], wrong: role === "wrong" ? 0.45 : 0.04,
    };
  });
}

/**
 * A virtual phone running the real PandaSession and signature checks over any bus. Call `step(dtMs)` regularly
 * (a browser interval, or a test's virtual clock). It reacts after a human-like delay and tilts towards the hint.
 */
export function virtualPhone({ bus, room, verify, plan, now = () => Date.now() }) {
  const t = topics(room), random = rng(plan.seed ?? 1);
  let chain = Promise.resolve();
  const client = bus.client({
    onMessage: (_topic, envelope) => { chain = chain.then(() => verify(envelope)).then((data) => data && session.receive(data)); },
    onLive: () => session.hello(),
  });
  const session = new PandaSession({ id: plan.id, send: (data) => client.publish(t.up, data), now });
  Object.assign(session, { mode: plan.mode ?? "tilt", trace: !!plan.trace });
  const born = now();
  let stage = 0, react = null;
  const step = (dt) => {
    const age = now() - born;
    if (stage === 0 && age >= plan.joinAt) { stage = 1; client.subscribe(t.all); client.subscribe(t.client(plan.id)); client.connect(); }
    if (stage === 1 && plan.dropAt != null && age >= plan.joinAt + plan.dropAt) { stage = 2; client.drop(); }
    if (stage === 2 && plan.returnAfter != null && age >= plan.joinAt + plan.dropAt + plan.returnAfter) { stage = 3; client.connect(); }
    if (!client.live) return;
    let ax = 0, ay = 0;
    const held = session.holding;
    if (held && !session.passing && session.phase === "play" && plan.role !== "sleepy") {
      if (react?.p !== held.p || react?.h !== held.h) react = { p: held.p, h: held.h, at: now() + plan.reaction[0] + random() * (plan.reaction[1] - plan.reaction[0]), dir: null };
      if (now() >= react.at) {
        react.dir ??= random() < plan.wrong ? Object.keys(DIRS)[Math.floor(random() * 4)] : session.hint();
        if (react.dir) {
          // Tilt towards the edge and centre the panda along it, like a person aiming for the doorway.
          const [sx, sy] = SCREEN[react.dir];
          ({ ax, ay } = tiltToAccel({ x: sx * 14 + (sx ? 0 : (0.5 - session.ball.x) * 30), y: sy * 14 + (sy ? 0 : (0.5 - session.ball.y) * 30) }));
        }
        if (now() - react.at > 2500) Object.assign(react, { at: now(), dir: null }); // stuck against a wall: rethink
      }
    }
    session.step(dt / 1000, ax, ay);
    session.flush();
  };
  return { session, client, plan, step, stop: () => client.close() };
}

// ---------- Geometry and exports ----------
/** Sideways offset (in tiles) per panda, so routes that share an edge run side by side instead of on top of each other. */
export const lane = (p) => ((p % 5) - 2) * 0.08;

/** Every hop as a segment between consecutive stops, oldest first. Coordinates are grid units. */
export function segments(room) {
  const out = [];
  for (const panda of room.pandas) for (let i = 1; i < panda.path.length; i++) out.push({ p: panda.p, a: panda.path[i - 1], b: panda.path[i], t: panda.path[i].t, kind: panda.path[i].kind });
  return out.sort((a, b) => a.t - b.t);
}

/** Fits grid cells into a width × height box. Returns pixel centre functions and the tile size. */
export function fitBoard(cells, width, height, pad = 0) {
  const xs = cells.map((c) => c.x), ys = cells.map((c) => c.y);
  const [x0, x1, y0, y1] = cells.length ? [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] : [0, 0, 0, 0];
  const unit = Math.min((width - 2 * pad) / ((x1 - x0 + 1) * TILE.w), (height - 2 * pad) / ((y1 - y0 + 1) * TILE.h));
  const cw = unit * TILE.w, ch = unit * TILE.h;
  const ox = (width - (x1 - x0 + 1) * cw) / 2, oy = (height - (y1 - y0 + 1) * ch) / 2;
  return { cw, ch, cx: (x) => ox + (x - x0 + 0.5) * cw, cy: (y) => oy + (y1 - y + 0.5) * ch };
}

/** The anonymous journey summary: no client ids, only grid positions, hops and timings. */
export function journey(room, now = room.now()) {
  const c = room.counts(now), hops = room.events.filter((e) => e.kind !== "spawn");
  const holds = hops.map((e) => e.holdMs), latency = room.events.map((e) => e.latency).filter((v) => v != null);
  const seats = room.seats.filter((s) => s?.cid);
  return {
    schema: "pass-the-panda/journey-v1", round: room.round, ended: room.endReason, durationMs: room.clock(now), pandas: room.pandas.length,
    phones: { seated: c.seated, live: c.live, visited: seats.filter((s) => s.visits).length, liveVisited: c.visited },
    transfers: { total: hops.length, pass: c.pass, timeout: c.timeout, rescue: c.rescue, flight: c.flight, blocked: room.blocked },
    timing: { holdMedianMs: median(holds), holdP90Ms: quantile(holds, 0.9), latencyMedianMs: median(latency), latencyP90Ms: quantile(latency, 0.9) },
    routes: room.pandas.map((p) => ({ name: NAMES[p.p], hops: p.path.length - 1, phones: new Set(p.path.map((s) => `${s.x},${s.y}`)).size, path: p.path.map((s) => [s.x, s.y, s.t, s.kind]) })),
    cells: seats.map((s) => ({ x: s.x, y: s.y, visits: s.visits, firstMs: s.firstAt, holdMs: Math.round(s.holdTotal) })),
  };
}

/** One line per transfer event, plus in-tile roll traces from phones that opted in. No client ids. */
export function eventsJSONL(room, session = Math.random().toString(36).slice(2, 10)) {
  return [
    ...room.events.map((e) => JSON.stringify({ schema: "pass-the-panda/event-v1", session, round: room.round, t_ms: e.t, panda: NAMES[e.p], hop: e.h, kind: e.kind, from: e.from, to: e.to, hold_ms: Math.round(e.holdMs), latency_ms: e.latency, revisit: e.revisit })),
    ...room.traces.map((tr) => JSON.stringify({ schema: "pass-the-panda/roll-v1", session, round: room.round, panda: NAMES[tr.p], hop: tr.h, cell: [tr.x, tr.y], fields: ["t_ms", "x", "y"], units: "x, y per 1000 of the tile (x right, y down); t from the panda's arrival", points: tr.points })),
  ].join("\n");
}

export const clockText = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
const n1 = (v) => Math.round(v * 10) / 10;

/** The finale artwork as a standalone SVG: every route as a ribbon coloured by when it happened (cool = early, hot = late). */
export function artworkSVG(room, { width = 1920, height = 1080, bg = "#0d2a22", tile = "#f2ecd8", ink = "#f2efe3", muted = "#a6b8ae" } = {}) {
  const j = journey(room), segs = segments(room), T = Math.max(1, j.durationMs);
  const cells = [...room.seats.filter((s) => s?.cid), ...room.pandas.flatMap((p) => p.path)];
  const head = height * 0.1, b = fitBoard(cells, width, height - head, Math.min(width, height) * 0.05);
  const X = (c, p) => n1(b.cx(c.x) + lane(p) * b.cw), Y = (c, p) => n1(head + b.cy(c.y) + lane(p) * b.ch);
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
    `<title>Pass the Panda · ${j.transfers.total} hand-offs</title>`, `<rect width="100%" height="100%" fill="${bg}"/>`,
    `<text x="${width / 2}" y="${n1(head * 0.55)}" text-anchor="middle" font-family="Georgia, serif" font-size="${n1(head * 0.42)}" fill="${ink}">Pass the Panda</text>`,
    `<text x="${width / 2}" y="${n1(head * 0.9)}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="${n1(head * 0.18)}" fill="${muted}">${esc(`${j.transfers.total} hand-offs · ${j.phones.visited} phones visited · ${j.pandas} pandas · ${clockText(j.durationMs)}`)}</text>`,
    `<g opacity="0.16">`];
  for (const s of room.seats) if (s?.cid) out.push(`<rect x="${n1(b.cx(s.x) - b.cw * 0.42)}" y="${n1(head + b.cy(s.y) - b.ch * 0.42)}" width="${n1(b.cw * 0.84)}" height="${n1(b.ch * 0.84)}" rx="${n1(b.cw * 0.12)}" fill="${tile}"/>`);
  out.push(`</g><g fill="none" stroke-linecap="round" stroke-linejoin="round">`);
  for (const s of segs) {
    const color = ageColor(1 - s.t / T), [x0, y0, x1, y1] = [X(s.a, s.p), Y(s.a, s.p), X(s.b, s.p), Y(s.b, s.p)];
    const d = s.kind === "flight" ? `M${x0} ${y0} Q${n1((x0 + x1) / 2)} ${n1(Math.min(y0, y1) - Math.hypot(x1 - x0, y1 - y0) * 0.35)} ${x1} ${y1}` : `M${x0} ${y0} L${x1} ${y1}`;
    out.push(s.kind === "flight" ? `<path d="${d}" stroke="${color}" stroke-width="${n1(b.cw * 0.05)}" stroke-opacity="0.45" stroke-dasharray="${n1(b.cw * 0.2)} ${n1(b.cw * 0.2)}"/>`
      : `<path d="${d}" stroke="${color}" stroke-width="${n1(b.cw * 0.34)}" stroke-opacity="0.22"/><path d="${d}" stroke="${color}" stroke-width="${n1(b.cw * 0.11)}"/>`);
  }
  out.push(`</g><g>`);
  for (const p of room.pandas) {
    const end = p.path.at(-1), x = X(end, p.p), y = Y(end, p.p), r = n1(b.cw * 0.2);
    out.push(`<g><circle cx="${n1(x - r * 0.75)}" cy="${n1(y - r * 0.75)}" r="${n1(r * 0.42)}" fill="#1b1b1b"/><circle cx="${n1(x + r * 0.75)}" cy="${n1(y - r * 0.75)}" r="${n1(r * 0.42)}" fill="#1b1b1b"/><circle cx="${x}" cy="${y}" r="${r}" fill="#fbfaf5" stroke="${pandaColor(p.p)}" stroke-width="${n1(r * 0.3)}"/><text x="${x}" y="${n1(y + r * 2.1)}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="${n1(Math.max(10, r * 0.9))}" fill="${ink}">${esc(NAMES[p.p])}</text></g>`);
  }
  out.push("</g></svg>");
  return out.join("\n");
}
