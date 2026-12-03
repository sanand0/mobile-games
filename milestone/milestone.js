// @ts-check
// Milestone core: the lesson (acts, teacher prompts, reference objects), kilometre maths, the presenter's room, the phone's
// session, virtual walkers and exports. No DOM access: shared by the page and the Node tests.
//
// Protocol (topic milestone/v1/<ROOM>/…). Every phone message is its whole small state, so a lost message (QoS 0) is
// repaired by the next one; the presenter never needs to ask for anything again.
//   phone → presenter `up`:  me {n, a, h, c, cl, g, s, k, r, top, w}  on change (≤ 2.5 Hz) and every 3 s
//                            live {sp}                                  ≤ 5 Hz, only while a race sensor is running
//                            bye
//   presenter → all `all`:  state {phase, paused, reveal, goal, total, n, med, places, cl}  1 Hz and on change (signed)
//                            hi                                                              on (re)connect (signed)

export { roomFromKey, presenterKey, verifier } from "../shared/signing.js";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const topics = (room) => { const base = `milestone/v1/${room}`; return { up: `${base}/up`, all: `${base}/all` }; };

// ---------- The lesson ----------
/** The four acts. `say` is the presenter's script; `ask` is the discussion question that closes the act. */
export const ACTS = [
  { id: "guess", name: "Guess", title: "How far is a kilometre?", reveal: null,
    say: ["Last week you walked 1 kilometre. How many of YOUR steps was that? Guess. No working it out yet!", "And how many minutes did it take?"],
    ask: "Look at the dots. Why are our guesses so different?" },
  { id: "step", name: "Step", title: "How long is your step?", reveal: "Guess vs real",
    say: ["Prop your phone or laptop 3 big steps away, so it sees you from head to toe.", "Walk across it, side-on, like walking past a shop window. Five or six normal steps.", "Now baby steps! Now giant steps!"],
    ask: "1 km = 1,000 m = 100,000 cm. Who needs more steps for 1 km: a long step or a short step? Work out yours." },
  { id: "race", name: "Race", title: "How fast do you walk?", reveal: "Minutes for 1 km",
    say: ["Walk across your camera at your normal speed.", "Now run! (Clear the space first.)", "Speed is how many metres you go every second."],
    ask: "At your walking speed, how many minutes would 1 km take? Who would beat the cheetah?" },
  { id: "walk", name: "Walk", title: "Walk 1 km together", reveal: "Our places",
    say: ["Can our class walk 1 km together, right now?", "Carry your phone and walk, or walk back and forth in front of your camera.", "Every 20 m is one cricket pitch."],
    ask: "How far did each of us walk? What is 1,000 m ÷ the number of us?" },
];
export const ACT_IDS = ACTS.map((a) => a.id);
export const PHASES = ["lobby", ...ACT_IDS];
export const LOBBY = { title: "Scan to join", say: ["Scan the code. Pick an animal and type your first name.", "Type your height in cm. Don't know it? Keep 135.", "In class, make teams of 3: walker, camera holder, checker. Swap each turn."] };

/** Animal avatars. Deliberately no slow animals: nobody wants to be the snail. */
export const AVATARS = [["🐯", "Tiger"], ["🦁", "Lion"], ["🐼", "Panda"], ["🐨", "Koala"], ["🐵", "Monkey"], ["🐸", "Frog"], ["🐰", "Rabbit"], ["🦊", "Fox"], ["🐻", "Bear"], ["🐮", "Cow"], ["🐧", "Penguin"], ["🦉", "Owl"], ["🦋", "Butterfly"], ["🐝", "Bee"], ["🐙", "Octopus"], ["🐬", "Dolphin"], ["🦒", "Giraffe"], ["🦓", "Zebra"], ["🐘", "Elephant"], ["🦏", "Rhino"], ["🐪", "Camel"], ["🦘", "Kangaroo"], ["🦚", "Peacock"], ["🦜", "Parrot"], ["🐿️", "Squirrel"], ["🦔", "Hedgehog"], ["🦦", "Otter"], ["🦩", "Flamingo"], ["🐊", "Crocodile"], ["🦕", "Dino"], ["🐆", "Leopard"], ["🦅", "Eagle"]];

/** Race opponents: memorable speeds to compare against. */
export const GHOSTS = [["🐢", "Tortoise", 0.3], ["🚲", "Bicycle", 15], ["🛺", "Auto-rickshaw", 30], ["🐆", "Cheetah", 100]].map(([e, name, kmh]) => ({ e, name, mps: /** @type {number} */ (kmh) / 3.6 }));
export const PITCH_M = 20; // a cricket pitch is 22 yards ≈ 20 m
export const DEFAULT_PLACES = [{ name: "School running track (1 lap)", km: 0.4 }, { name: "Kilometre walk", km: 1 }, { name: "A 5 km fun run", km: 5 }];
export const DEFAULT_HEIGHT = 135; // cm: a typical Class 4 child

// ---------- Kilometre maths ----------
export const KM_CM = 100000;
export const stepsPerKm = (cm) => KM_CM / cm;
export const minutesPerKm = (mps) => 1000 / mps / 60;
export const kmh = (mps) => mps * 3.6;
/** Guess for someone who hasn't measured: a child's step is about 0.37 × their height. */
export const stepFromHeight = (cm) => Math.round(cm * 0.37);
export const fmt = (n, digits = 0) => (n == null || !Number.isFinite(n) ? "–" : n.toLocaleString("en-IN", { maximumFractionDigits: digits, minimumFractionDigits: 0 }));
/** "45 s", "14 min", "3 h 20 min". */
export function duration(minutes) {
  if (!Number.isFinite(minutes)) return "–";
  if (minutes < 1) return `${Math.round(minutes * 60)} s`;
  if (minutes < 60) return `${fmt(minutes, minutes < 10 ? 1 : 0)} min`;
  const h = Math.floor(minutes / 60), m = Math.round(minutes % 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}
/** A step compared with a 30 cm school ruler, in halves: "about 1½ school rulers". */
export function stepLike(cm) {
  const halves = Math.max(1, Math.round(cm / 15)), whole = Math.floor(halves / 2), half = halves % 2 ? "½" : "";
  return halves === 1 ? "about half a school ruler" : `about ${whole || ""}${half} school ruler${halves > 2 ? "s" : ""}`;
}
/** Distance in friendly units: "12 m · about ½ a cricket pitch", "1,000 m = 50 cricket pitches". */
export function pitches(m) {
  const p = m / PITCH_M;
  return p < 1 ? `${p < 0.4 ? "less than half" : "about half"} a cricket pitch` : `${fmt(p, p < 10 ? 1 : 0)} cricket pitch${p >= 1.05 ? "es" : ""}`;
}

/**
 * The working for "how many of my steps make 1 km?". The step is rounded to the nearest 5 cm so a Class 4 child can divide.
 * @returns {{round:number, answer:number, exact:number, lines:string[], hint:string}}
 */
export function stepWorking(cm) {
  const round = Math.max(5, Math.round(cm / 5) * 5), answer = KM_CM / round, perM = 100 / round;
  return {
    round, answer, exact: KM_CM / cm,
    lines: ["1 km = 1,000 m = 100,000 cm", `Your step ≈ ${round} cm`, `100,000 ÷ ${round} = ${fmt(answer)} steps`],
    hint: Number.isInteger(perM) ? `In 1 m you take ${perM} steps of ${round} cm. So 1,000 m takes 1,000 × ${perM}.` : `How many ${round} cm steps fit in 100 cm (1 m)? About ${fmt(perM, 1)}. So 1,000 m takes 1,000 × ${fmt(perM, 1)}.`,
  };
}
/** Accepts an answer within 10% of the exact or the rounded-step answer: estimating well is the skill. */
export function checkAnswer(answer, cm) {
  const { answer: rounded, exact } = stepWorking(cm);
  return [rounded, exact].some((x) => Math.abs(answer - x) <= 0.1 * x);
}

// ---------- Validation (phones are untrusted: anyone can publish to a public relay) ----------
const ID = /^[a-z0-9]{6,32}$/i;
const num = (v, lo, hi) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : null);
/** Names: letters, digits, spaces and a little punctuation; 14 characters (places: 30, with brackets). */
export const cleanName = (s, max = 14) => (typeof s === "string" ? s.normalize("NFC").replace(/[^\p{L}\p{N}\p{M} .'()-]/gu, "").replace(/\s+/g, " ").trim().slice(0, max) : "");
const list = (v, max, item) => (Array.isArray(v) ? v.slice(0, max).map(item).filter(Boolean) : []);
export const SRC = ["camera", "tape", "carry", "watch", "count", "height", "sim"];
const src = (v) => (SRC.includes(v) ? v : "tape");
export const KINDS = ["normal", "baby", "giant"];
/** Plausible limits; beyond them a number is shown with a "?" rather than trusted or crowned. Children sprint at up to
 * ~6 m/s, and even a giant stride is under a metre. */
export const MAX_SPEED = 9, MAX_STEP = 110;
export const oddStep = (cm) => cm > MAX_STEP;

/** Sanitises a phone's `me` message into the presenter's record. */
export function cleanMe(msg) {
  return {
    n: cleanName(msg.n), a: Number.isInteger(msg.a) && msg.a >= 0 && msg.a < AVATARS.length ? msg.a : 0,
    h: num(msg.h, 80, 210) ?? DEFAULT_HEIGHT, c: msg.c === true,
    cl: Object.fromEntries(ACT_IDS.map((a) => [a, Number.isInteger(msg.cl?.[a]) ? msg.cl[a] : -1])),
    g: [num(msg.g?.[0], 1, 1e7), num(msg.g?.[1], 0.1, 1e5)],
    // steps: [cm, steps seen, source, kind] newest first
    s: list(msg.s, 3, (x) => (Array.isArray(x) && num(x[0], 5, 200) ? [Math.round(num(x[0], 10, 150) * 10) / 10, num(x[1], 0, 100) ?? 0, src(x[2]), KINDS.includes(x[3]) ? x[3] : "normal"] : null)),
    k: num(msg.k, 0, 1e7), // their answer to "steps in 1 km"
    // runs: [m/s, source] newest first
    r: list(msg.r, 5, (x) => (Array.isArray(x) && num(x[0], 0.05, 50) ? [Math.round(num(x[0], 0.05, 12) * 100) / 100, src(x[1])] : null)),
    top: num(msg.top, 0, 12) ?? 0,
    w: [num(msg.w?.[0], 0, 20000) ?? 0, Math.round(num(msg.w?.[1], 0, 40000) ?? 0)],
  };
}

// ---------- Presenter room ----------
/** What the room knows about a walker, from their latest message. */
export const latestStep = (w) => w.s?.[0]?.[0] ?? null;
export const normalStep = (w) => (w.s?.find((s) => s[3] === "normal") ?? w.s?.[0])?.[0] ?? null;
/** Their normal step if it is plausible: what class numbers and call-outs use. */
export const trustedStep = (w) => { const cm = normalStep(w); return cm && !oddStep(cm) ? cm : null; };
export const latestRun = (w) => w.r?.[0]?.[0] ?? null;
const odd = (mps) => mps > MAX_SPEED;

/**
 * Presenter-authoritative state: phase, pause, reveal, per-act resets, goal and places; plus every walker's latest numbers.
 * `send(to, data)` signs and publishes ("all" only). Walkers: live → away (silent > awayMs) → gone (silent > goneMs, hidden).
 */
export class MilestoneRoom {
  constructor({ send = (_to, _data) => {}, now = () => Date.now(), awayMs = 10000, goneMs = 90000 } = {}) {
    Object.assign(this, { send, now, awayMs, goneMs });
    /** @type {Map<string, any>} */ this.walkers = new Map();
    this.phase = "lobby"; this.paused = false; this.reveal = false; this.goal = 1000; this.places = DEFAULT_PLACES;
    this.clears = Object.fromEntries(ACT_IDS.map((a) => [a, 0]));
    /** @type {[number, number][]} [ms since the walk started, class total m] */ this.samples = [];
    this.walkAt = null; this.stateAt = -1e9; this.version = 0; this.messages = 0; this.dirty = true;
  }

  status(w, now = this.now()) { const quiet = now - w.seen; return quiet < this.awayMs ? "live" : quiet < this.goneMs ? "away" : "gone"; }
  /** Everyone not gone, in join order. */
  list(now = this.now()) { return [...this.walkers.values()].filter((w) => this.status(w, now) !== "gone"); }
  counts(now = this.now()) {
    const c = { live: 0, away: 0, guessed: 0, stepped: 0, answered: 0, raced: 0, walking: 0 };
    for (const w of this.list(now)) {
      c[this.status(w, now)]++;
      if (w.g[0]) c.guessed++;
      if (w.s.length) c.stepped++;
      if (w.k) c.answered++;
      if (w.r.length) c.raced++;
      if (w.w[0] > 0) c.walking++;
    }
    return c;
  }

  /** @param {any} msg a phone message from the up topic */
  handle(msg) {
    if (!msg || msg.v !== 1 || typeof msg.id !== "string" || !ID.test(msg.id)) return;
    this.messages++;
    const now = this.now();
    let w = this.walkers.get(msg.id);
    if (msg.t === "bye") { if (w) { w.seen = Math.min(w.seen, now - this.awayMs); this.version++; } return; }
    if (msg.t === "live") {
      if (!w) return;
      const sp = num(msg.sp, 0, 50);
      if (sp !== null) { w.live = { sp: Math.min(sp, 12), odd: odd(sp), at: now }; w.seen = now; }
      return;
    }
    if (msg.t !== "me") return;
    const me = cleanMe(msg);
    // A phone that hasn't applied a reset yet still reports the old act's numbers: drop those parts. (-1: it has never
    // heard this room's counters, so it cannot be holding numbers from before a reset.)
    const stale = (act) => me.cl[act] >= 0 && me.cl[act] !== this.clears[act];
    if (stale("guess")) me.g = [null, null];
    if (stale("step")) { me.s = []; me.k = null; }
    if (stale("race")) { me.r = []; me.top = 0; }
    if (stale("walk")) me.w = [0, 0];
    if (!w) { w = { id: msg.id, joined: now, order: this.walkers.size, live: null, hidden: false }; this.walkers.set(msg.id, w); }
    const flags = { oddTop: odd(me.top) };
    Object.assign(w, me, flags, { seen: now });
    this.version++; this.dirty = true;
  }

  // ---------- Controls ----------
  setPhase(phase) {
    if (!PHASES.includes(phase)) return;
    if (phase === "walk" && this.phase !== "walk") this.walkAt ??= this.now();
    Object.assign(this, { phase, reveal: false, paused: false });
    this.changed();
  }
  next(step = 1) { this.setPhase(PHASES[clamp(PHASES.indexOf(this.phase) + step, 0, PHASES.length - 1)]); }
  togglePause() { this.paused = !this.paused; this.changed(); }
  toggleReveal() { if (ACTS.find((a) => a.id === this.phase)?.reveal) { this.reveal = !this.reveal; this.changed(); } }
  setGoal(m) { this.goal = clamp(Math.round(m) || 1000, 10, 100000); this.changed(); }
  setPlaces(places) { this.places = places.slice(0, 8).map((p) => ({ name: cleanName(p.name, 30) || "Somewhere", km: clamp(+p.km || 1, 0.01, 1000) })); this.changed(); }

  /** Clears one act's numbers for everyone. Phones see the bumped counter and clear their own copy. */
  clear(act) {
    if (!ACT_IDS.includes(act)) return;
    this.clears[act]++;
    for (const w of this.walkers.values()) {
      if (act === "guess") w.g = [null, null];
      if (act === "step") { w.s = []; w.k = null; }
      if (act === "race") { w.r = []; w.top = 0; w.live = null; }
      if (act === "walk") w.w = [0, 0];
    }
    if (act === "walk") { this.samples = []; this.walkAt = this.phase === "walk" ? this.now() : null; }
    this.reveal = false;
    this.changed();
  }

  changed() { this.version++; this.dirty = true; this.broadcast(); }

  // ---------- Class numbers ----------
  total(now = this.now()) { return this.list(now).reduce((sum, w) => sum + w.w[0], 0); }
  classStep(now = this.now()) { return median(this.list(now).map(trustedStep).filter(Boolean)); }
  /** Median walking speed (runs under 2.2 m/s), else 1.1 m/s, a typical child's walk. */
  classWalk(now = this.now()) { return median(this.list(now).flatMap((w) => w.r.map((r) => r[0]).filter((v) => v < 2.2))) ?? 1.1; }
  /** Metres per minute over the last 30 s of the class walk, and the minutes left to the goal at that rate. */
  pace(now = this.now()) {
    if (this.walkAt === null || this.samples.length < 2) return { mpm: 0, eta: null };
    const t = now - this.walkAt, recent = this.samples.filter(([at]) => t - at <= 30000), [t0, d0] = recent[0] ?? this.samples[0], [t1, d1] = this.samples.at(-1);
    const mpm = t1 > t0 ? ((d1 - d0) / (t1 - t0)) * 60000 : 0, left = this.goal - d1;
    return { mpm, eta: left <= 0 ? 0 : mpm > 0.5 ? left / mpm : null };
  }
  /** Guess vs measured steps per km, for the Step reveal. Closest first (by ratio, so 2× over and 2× under are equally far). */
  guessVsReal(now = this.now()) {
    return this.list(now).filter((w) => w.g[0] && trustedStep(w))
      .map((w) => ({ w, guess: w.g[0], real: stepsPerKm(trustedStep(w)), off: Math.abs(Math.log(w.g[0] / stepsPerKm(trustedStep(w)))) }))
      .sort((a, b) => a.off - b.off);
  }
  /** Guessed minutes vs minutes for 1 km at their latest measured speed. */
  minutesVsReal(now = this.now()) {
    return this.list(now).filter((w) => w.g[1] && latestRun(w))
      .map((w) => ({ w, guess: w.g[1], real: minutesPerKm(latestRun(w)), off: Math.abs(Math.log(w.g[1] / minutesPerKm(latestRun(w)))) }))
      .sort((a, b) => a.off - b.off);
  }
  /** The fastest live speed right now (sent while a race sensor runs) and the fastest of the day. */
  fastest(now = this.now()) {
    const live = this.list(now).filter((w) => w.live && now - w.live.at < 2500 && !w.live.odd && w.live.sp > 0.3).sort((a, b) => b.live.sp - a.live.sp)[0] ?? null;
    const top = this.list(now).filter((w) => w.top > 0 && !w.oddTop).sort((a, b) => b.top - a.top);
    return { live, top };
  }

  // ---------- Housekeeping ----------
  /** Every ~250 ms: the class-walk samples and the 1 Hz state broadcast. */
  tick() {
    const now = this.now();
    if (this.phase === "walk" && this.walkAt !== null && !this.paused) {
      const t = now - this.walkAt, last = this.samples.at(-1);
      if (!last || t - last[0] >= 1000) { this.samples.push([t, this.total(now)]); if (this.samples.length > 1800) this.samples.splice(0, 600); }
    }
    if (now - this.stateAt >= 1000) this.broadcast();
  }

  broadcast() {
    const now = this.now();
    this.stateAt = now;
    this.send("all", { t: "state", phase: this.phase, paused: this.paused, reveal: this.reveal, goal: this.goal, total: Math.round(this.total(now)), n: this.counts(now).live, med: this.classStep(now), places: this.places, cl: this.clears });
  }

  /** Forgets walkers matching `drop` (e.g. virtual ones). */
  release(drop) {
    let n = 0;
    for (const id of [...this.walkers.keys()]) if (drop(id)) { this.walkers.delete(id); n++; }
    this.changed();
    return n;
  }

  serialize() {
    return JSON.stringify({ v: 1, phase: this.phase, reveal: this.reveal, goal: this.goal, places: this.places, clears: this.clears, walkers: [...this.walkers.values()] });
  }

  /** Restores a saved room after a presenter reload. Walkers come back as away until their next message. */
  restore(json) {
    const data = JSON.parse(json);
    if (data.v !== 1) return false;
    const now = this.now();
    Object.assign(this, { phase: data.phase, reveal: data.reveal, goal: data.goal, places: data.places, clears: data.clears });
    this.walkers = new Map(data.walkers.map((w) => [w.id, { ...w, seen: now - this.awayMs, live: null }]));
    if (this.phase === "walk") this.walkAt = now; // the pace restarts; totals live on the phones and come back with them
    this.version++;
    return true;
  }
}

// ---------- Phone session ----------
/** Phone-side state and protocol. `send(data)` publishes to the up topic and returns false when offline. */
export class Walker {
  constructor({ id, send, now = () => performance.now(), onChange = (_type) => {} }) {
    Object.assign(this, { id, send, now, onChange });
    this.me = { n: "", a: 0, h: DEFAULT_HEIGHT, c: false, cl: Object.fromEntries(ACT_IDS.map((a) => [a, -1])), g: [null, null], s: [], k: null, r: [], top: 0, w: [0, 0] };
    this.room = { phase: "lobby", paused: false, reveal: false, goal: 1000, total: 0, n: 0, med: null, places: DEFAULT_PLACES, cl: null };
    this.dirty = true; this.lastSend = -1e9; this.lastLive = -1e9; this.heard = false;
  }

  /** The step length to use for distances: their latest normal step, else any step, else one estimated from height. */
  step() { return normalStep(this.me) ?? stepFromHeight(this.me.h); }
  hasStep() { return this.me.s.length > 0; }

  set(patch) { Object.assign(this.me, patch); this.dirty = true; this.onChange("me"); }
  setGuess(steps, minutes) { this.set({ g: [steps ?? this.me.g[0], minutes ?? this.me.g[1]] }); }
  /** Records a measured step (newest first, 3 kept). */
  addStep(cm, steps, source, kind = "normal") { this.set({ s: [[Math.round(cm * 10) / 10, steps, source, kind], ...this.me.s].slice(0, 3) }); }
  /** Records one run's average speed. */
  addRun(mps, source) { this.set({ r: [[Math.round(mps * 100) / 100, source], ...this.me.r].slice(0, 5), top: Math.max(this.me.top, Math.round(mps * 100) / 100) }); }
  /** Adds to this phone's share of the class walk. */
  // Kept to the millimetre: rounding the running total to 0.1 m after each step would lose ~4 cm per 74 cm step.
  addWalk(m, steps = 0) { this.set({ w: [Math.round((this.me.w[0] + m) * 1000) / 1000, Math.round((this.me.w[1] + steps) * 1000) / 1000] }); }

  msg(t, data = {}) { return this.send({ v: 1, t, id: this.id, ...data }); }
  /** Live speed while a race sensor runs: at most 5 Hz. */
  live(sp) {
    const now = this.now();
    if (now - this.lastLive < 200) return;
    this.lastLive = now;
    this.msg("live", { sp: Math.round(sp * 100) / 100 });
  }

  /** Call often: sends `me` when it changed (at most every 400 ms) and every 3 s as a heartbeat. */
  flush() {
    const now = this.now(), gap = now - this.lastSend;
    if ((this.dirty && gap >= 400) || gap >= 3000) {
      if (this.msg("me", this.me) !== false) { this.dirty = false; this.lastSend = now; }
    }
  }

  /** @param {any} data a verified presenter message */
  receive(data) {
    if (data.t === "hi") { this.dirty = true; this.lastSend = -1e9; this.flush(); return; }
    if (data.t !== "state") return;
    this.heard = true;
    const was = this.room.phase;
    Object.assign(this.room, { phase: data.phase, paused: data.paused, reveal: data.reveal, goal: data.goal, total: data.total, n: data.n, med: data.med, places: data.places, cl: data.cl });
    // Apply resets. A phone that has never heard this room's counters adopts them without clearing its own numbers.
    let cleared = false;
    for (const act of ACT_IDS) {
      const theirs = data.cl?.[act] ?? 0, mine = this.me.cl[act];
      if (mine === theirs) continue;
      if (mine >= 0) {
        if (act === "guess") this.me.g = [null, null];
        if (act === "step") { this.me.s = []; this.me.k = null; }
        if (act === "race") { this.me.r = []; this.me.top = 0; }
        if (act === "walk") this.me.w = [0, 0];
        cleared = true;
      }
      this.me.cl[act] = theirs; this.dirty = true;
    }
    this.onChange(cleared ? "cleared" : was !== data.phase ? "phase" : "state");
  }
}

// ---------- Simulation ----------
/** Deterministic PRNG so simulations and tests are reproducible. */
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) ^ Math.imul(s ^ (s >>> 13), 3266489917)), (s >>> 0) / 4294967296);
}
const normal = (random, mean, sd) => mean + sd * Math.sqrt(-2 * Math.log(random() || 1e-9)) * Math.cos(2 * Math.PI * random());

/** Ids that simulatedClass generates, so the presenter can remove virtual walkers. */
export const VIRTUAL_ID = /^vw\d+x\d{4}$/;
const ROLES = [["late", 0.1], ["leaver", 0.05], ["rejoin", 0.07], ["slow", 0.1], ["silly", 0.04], ["quiet", 0.05]];
const NAMES = ["Aarav", "Diya", "Kabir", "Ananya", "Vihaan", "Isha", "Arjun", "Meera", "Reyansh", "Saanvi", "Aditya", "Anika", "Rohan", "Tara", "Ishaan", "Kiara", "Dev", "Myra", "Advik", "Pari"];

/**
 * A rehearsal class. Children: height ~135 ± 7 cm, step 0.33–0.42 × height, walk 0.9–1.4 m/s, run 2.5–5 m/s; guesses spread
 * ×4 either way around 800 steps and 25 minutes. With chaos: 10% join late, 5% leave, 7% drop out and come back, 10% are
 * slow, 4% send silly numbers (a 3 m step, a 40 m/s run), 5% never answer anything.
 */
export function simulatedClass(n, { seed = 1, chaos = true, lateAt = 20000 } = {}) {
  const random = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    let r = chaos ? random() : 1, role = "good";
    for (const [name, share] of ROLES) { if (r < share) { role = name; break; } r -= share; }
    const h = Math.round(normal(random, 135, 7));
    return {
      id: `vw${seed}x${String(i).padStart(4, "0")}`, role, seed: seed * 1000 + i, h, a: Math.floor(random() * AVATARS.length),
      n: random() < 0.85 ? NAMES[Math.floor(random() * NAMES.length)] : "", c: random() < 0.5,
      step: h * (0.33 + random() * 0.09), walk: 0.9 + random() * 0.5, run: 2.5 + random() * 2.5,
      guess: [Math.round(800 * 4 ** normal(random, 0, 0.8)), Math.round(25 * 4 ** normal(random, 0, 0.8))],
      mode: random() < 0.5 ? "camera" : random() < 0.6 ? "carry" : "tape", skill: random(),
      joinAt: (role === "late" ? lateAt : 0) + random() * Math.min(5000, 300 + n * 15),
      dropAt: role === "leaver" ? 10000 + random() * 30000 : role === "rejoin" ? 8000 + random() * 20000 : null,
      returnAfter: role === "rejoin" ? 12000 : null, delay: role === "slow" ? 3 : 1,
    };
  });
}

/**
 * A virtual walker running the real Walker session and signature checks over any bus. Call `step(dtMs)` regularly.
 * It does what the current act asks, after a human-like delay: guesses, measures steps (and sometimes baby/giant
 * steps), answers the calculation, races (sending live speeds), and walks with the class.
 */
export function virtualWalker({ bus, room, verify, plan, now = () => Date.now() }) {
  const t = topics(room), random = rng(plan.seed ?? 1);
  let chain = Promise.resolve();
  const client = bus.client({
    onMessage: (_topic, envelope) => { chain = chain.then(() => verify(envelope)).then((data) => data && session.receive(data)); },
    onLive: () => { session.dirty = true; session.lastSend = -1e9; },
  });
  const session = new Walker({ id: plan.id, send: (data) => client.publish(t.up, data), now });
  const silly = plan.role === "silly";
  session.set({ n: plan.n, a: plan.a, h: plan.h, c: plan.c });
  const born = now();
  let stage = 0, todo = null, race = null;
  const later = (s) => now() + (s[0] + random() * (s[1] - s[0])) * 1000 * plan.delay;
  const act = () => {
    const phase = session.room.phase, me = session.me;
    if (plan.role === "quiet" || session.room.paused) return;
    if (phase === "guess" && !me.g[0]) return (todo ??= { at: later([3, 15]), run: () => session.setGuess(...plan.guess) });
    if (phase === "step" && !me.s.length) return (todo ??= { at: later([6, 25]), run: () => session.addStep(silly ? 300 : plan.step * (0.95 + random() * 0.1), 5 + Math.floor(random() * 3), plan.mode === "tape" ? "tape" : "camera") });
    if (phase === "step" && me.s.length === 1 && plan.skill > 0.6) return (todo ??= { at: later([5, 15]), run: () => session.addStep(plan.step * (random() < 0.5 ? 0.5 : 1.4), 6, "camera", random() < 0.5 ? "baby" : "giant") });
    if (phase === "step" && me.s.length && !me.k) {
      const right = stepWorking(session.step()).answer;
      return (todo ??= { at: later([8, 30]), run: () => session.set({ k: plan.skill > 0.3 ? Math.round(right) : plan.skill > 0.15 ? Math.round(right * 1.07) : Math.round(right / 10) }) });
    }
    if (phase === "race" && me.r.length < 2 && !race) {
      const speed = silly ? 40 : me.r.length ? plan.run : plan.walk;
      return (todo ??= { at: later([2, 12]), run: () => { race = { speed, until: now() + (3.5 / Math.min(speed, 8)) * 1000 + 500 }; } });
    }
    if (phase === "walk" && session.room.total < session.room.goal * 1.05) {
      // Walk in bursts (children pace, stop, turn round): each second, walking or not, about 60% of the time.
      if (now() >= pace.until) pace = { on: random() < 0.6, until: now() + 1000 };
      if (pace.on) { const m = (plan.walk * tick) / 1000; session.addWalk(m, m / (plan.step / 100)); }
    }
  };
  let pace = { on: false, until: 0 }, tick = 100;
  const step = (dt) => {
    tick = dt;
    const age = now() - born;
    if (stage === 0 && age >= plan.joinAt) { stage = 1; client.subscribe(t.all); client.connect(); }
    if (stage === 1 && plan.dropAt != null && age >= plan.joinAt + plan.dropAt) { stage = 2; client.drop(); }
    if (stage === 2 && plan.returnAfter != null && age >= plan.joinAt + plan.dropAt + plan.returnAfter) { stage = 3; client.connect(); }
    if (!client.live || !session.heard) return;
    if (race) {
      session.live(race.speed * (0.9 + random() * 0.2));
      if (now() >= race.until) { session.addRun(race.speed * (0.95 + random() * 0.1), plan.mode === "carry" ? "carry" : "camera"); race = null; todo = null; }
    } else if (todo && now() >= todo.at) { todo.run(); todo = null; }
    else act();
    session.flush();
  };
  return { session, client, plan, step, stop: () => client.close() };
}

// ---------- Exports ----------
/**
 * The class summary. Class-wide numbers use everyone; per-walker rows only include walkers who ticked "my teacher may keep
 * my numbers", and never include names or ids.
 */
export function summary(room, now = room.now()) {
  const all = room.list(now), kept = all.filter((w) => w.c);
  const steps = all.map(trustedStep).filter(Boolean), runs = all.map(latestRun).filter(Boolean);
  return {
    schema: "milestone/summary-v1", at: new Date(now).toISOString(), walkers: all.length, consented: kept.length,
    class: {
      stepCm: { median: median(steps), min: steps.length ? Math.min(...steps) : null, max: steps.length ? Math.max(...steps) : null },
      stepsPerKm: steps.length ? Math.round(stepsPerKm(median(steps))) : null,
      guessStepsMedian: median(all.map((w) => w.g[0]).filter(Boolean)), guessMinutesMedian: median(all.map((w) => w.g[1]).filter(Boolean)),
      answered: all.filter((w) => w.k).length, answeredWell: all.filter((w) => w.k && normalStep(w) && checkAnswer(w.k, normalStep(w))).length,
      walkMps: room.classWalk(now), fastestMps: runs.filter((r) => !odd(r)).reduce((a, b) => Math.max(a, b), 0) || null,
      walkTogetherM: Math.round(room.total(now)), goalM: room.goal,
    },
    places: room.places.map((p) => ({ ...p, classSteps: steps.length ? Math.round((p.km * KM_CM) / median(steps)) : null, walkMinutes: Math.round(minutesPerKm(room.classWalk(now)) * p.km) })),
    rows: kept.map((w) => ({ heightCm: w.h, guessSteps: w.g[0], guessMinutes: w.g[1], steps: w.s.map(([cm, n, source, kind]) => ({ cm, seen: n, source, kind })), answer: w.k, runsMps: w.r.map(([v, source]) => ({ v, source })), walkedM: Math.round(w.w[0] * 10) / 10, walkedSteps: Math.round(w.w[1]) })),
  };
}

/** The consenting rows as CSV, one line per walker, for a spreadsheet. */
export function csv(room, now = room.now()) {
  const head = ["height_cm", "guess_steps_per_km", "guess_minutes_per_km", "step_cm", "step_source", "baby_step_cm", "giant_step_cm", "steps_per_km", "their_answer", "answer_ok", "walk_mps", "top_mps", "minutes_per_km", "walked_m"];
  const rows = room.list(now).filter((w) => w.c).map((w) => {
    const step = normalStep(w), kind = (k) => w.s.find((s) => s[3] === k)?.[0] ?? "", run = latestRun(w);
    return [w.h, w.g[0] ?? "", w.g[1] ?? "", step ?? "", w.s[0]?.[2] ?? "", kind("baby"), kind("giant"), step ? Math.round(stepsPerKm(step)) : "", w.k ?? "", w.k && step ? checkAnswer(w.k, step) : "", run ?? "", w.top || "", run ? minutesPerKm(run).toFixed(1) : "", Math.round(w.w[0] * 10) / 10];
  });
  return [head, ...rows].map((r) => r.join(",")).join("\n");
}
