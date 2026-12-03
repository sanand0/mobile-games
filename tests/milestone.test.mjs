// Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { LocalBus } from "../shared/mqtt.js";
import {
  ACTS, PHASES, stepsPerKm, minutesPerKm, kmh, duration, stepLike, pitches, stepWorking, checkAnswer, cleanMe, cleanName, MilestoneRoom, Walker,
  presenterKey, verifier, topics, simulatedClass, virtualWalker, VIRTUAL_ID, summary, csv, latestRun,
} from "../milestone/milestone.js";

test("kilometre maths and friendly wording", () => {
  assert.equal(stepsPerKm(50), 2000);
  assert.equal(Math.round(minutesPerKm(1) * 10) / 10, 16.7, "1 m/s: 1 km in under 17 minutes");
  assert.equal(Math.round(kmh(1.25) * 10) / 10, 4.5);
  assert.deepEqual([duration(0.6), duration(4.2), duration(14.3), duration(200)], ["36 s", "4.2 min", "14 min", "3 h 20 min"]);
  assert.equal(stepLike(45), "about 1½ school rulers");
  assert.equal(stepLike(30), "about 1 school ruler");
  assert.equal(pitches(1000), "50 cricket pitches");
  const w = stepWorking(48);
  assert.equal(w.round, 50); assert.equal(w.answer, 2000);
  assert.match(w.lines.join(" | "), /100,000 ÷ 50 = 2,000 steps/);
  assert.match(w.hint, /1,000 × 2/);
  assert.match(stepWorking(42).hint, /About 2.5/);
  assert.ok(checkAnswer(2000, 48) && checkAnswer(2083, 48) && checkAnswer(2150, 48), "rounded, exact and close answers count");
  assert.ok(!checkAnswer(200, 48) && !checkAnswer(20000, 48), "place-value slips do not");
  assert.equal(ACTS.length, 4); assert.deepEqual(PHASES, ["lobby", "guess", "step", "race", "walk"]);
});

test("phone messages are untrusted: names, numbers and lists are cleaned and clamped", () => {
  assert.equal(cleanName("  <b>Diya</b>\u0000 "), "bDiyab");
  assert.equal(cleanName("Ananya Krishnamurthy"), "Ananya Krishna");
  assert.equal(cleanName("आरव"), "आरव", "Indian scripts survive");
  const me = cleanMe({ n: "x".repeat(50), a: 999, h: 5, g: [-3, "9"], s: [[300, 5, "camera", "huge"], "junk", [42, 6, "evil"]], r: [[40, "camera"]], top: 99, w: [1e9, -4], extra: "dropped" });
  assert.equal(me.n.length, 14); assert.equal(me.a, 0); assert.equal(me.h, 80);
  assert.deepEqual(me.g, [1, null]);
  assert.deepEqual(me.s, [[150, 5, "camera", "normal"], [42, 6, "tape", "normal"]]);
  assert.deepEqual(me.r, [[12, "camera"]]); assert.equal(me.top, 12);
  assert.deepEqual(me.w, [20000, 0]);
  assert.ok(!("extra" in me));
  const room = new MilestoneRoom();
  room.handle({ v: 1, t: "me", id: "bad id!", n: "x" });
  room.handle({ v: 2, t: "me", id: "abcdef12" });
  assert.equal(room.walkers.size, 0, "bad ids and versions are ignored");
  room.handle({ v: 1, t: "me", id: "abcdef12", r: [[40, "camera"]], top: 40, cl: room.clears });
  room.handle({ v: 1, t: "live", id: "abcdef12", sp: 30 });
  assert.equal(room.fastest().top.length, 0, "an impossible top speed is not crowned");
  assert.equal(room.fastest().live, null, "nor an impossible live speed");
});

/** Phones talking to a room directly, with signed presenter messages. */
async function direct(n) {
  let clock = 0;
  const now = () => clock, key = await presenterKey(), verify = verifier(key.room);
  const phones = [];
  const room = new MilestoneRoom({ now, send: async (_to, data) => { const env = await key.sign(data); for (const p of phones) { const d = await verify(env); if (d) p.receive(d); } } });
  for (let i = 0; i < n; i++) phones.push(new Walker({ id: `phone${i}xx`, now, send: (m) => room.handle(JSON.parse(JSON.stringify(m))) }));
  const sync = async () => { for (const p of phones) { p.dirty = true; p.lastSend = -1e9; p.flush(); } room.broadcast(); await new Promise((r) => setTimeout(r, 20)); };
  return { room, phones, sync, key, advance: (ms) => { clock += ms; } };
}

test("phases, pause and reveal reach phones; forged presenter messages do not", async () => {
  const { room, phones, sync, key } = await direct(2);
  await sync();
  room.setPhase("step"); room.togglePause(); await sync();
  assert.equal(phones[0].room.phase, "step"); assert.equal(phones[0].room.paused, true);
  room.toggleReveal(); await sync();
  assert.equal(phones[1].room.reveal, true);
  room.setPhase("lobby"); room.toggleReveal();
  assert.equal(room.reveal, false, "the lobby has nothing to reveal");
  const forger = await presenterKey(), verify = verifier(key.room);
  assert.equal(await verify(await forger.sign({ t: "state", phase: "walk" })), null);
  const real = await key.sign({ t: "state", phase: "walk" });
  assert.equal(await verify({ ...real, d: real.d.replace("walk", "race") }), null, "tampered payloads fail");
});

test("resetting an act clears it everywhere, and stale phone reports cannot bring it back", async () => {
  const { room, phones, sync } = await direct(3);
  await sync();
  phones.forEach((p, i) => { p.addWalk(100 + i); p.addStep(45, 6, "camera"); p.setGuess(900, 20); });
  await sync();
  assert.equal(Math.round(room.total()), 303);
  // 36 steps of 73.9 cm, one at a time, must add up to 26.6 m (rounding each step would lose ~4 cm a step).
  const one = new Walker({ id: "precise1", send: () => true });
  for (let i = 0; i < 36; i++) one.addWalk(0.739, 1);
  assert.equal(Math.round(one.me.w[0] * 10) / 10, 26.6);
  // Phone 0 is offline when the teacher resets the class walk: its next report still carries 100 m.
  const offline = phones[0].send;
  phones[0].send = () => false;
  room.clear("walk");
  assert.equal(room.total(), 0);
  await sync();
  phones[0].send = offline;
  room.handle(JSON.parse(JSON.stringify({ v: 1, t: "me", id: phones[0].id, ...phones[0].me, cl: { ...phones[0].me.cl, walk: 0 } })));
  assert.equal(room.total(), 0, "a stale report is ignored");
  assert.equal(phones[1].me.w[0], 0, "phones clear their own share");
  assert.equal(phones[1].me.s.length, 1, "other acts are untouched");
  assert.equal(room.walkers.get(phones[2].id).g[0], 900);
  // A brand-new phone adopts the room's counters without clearing anything.
  const fresh = new Walker({ id: "freshphone", send: (m) => room.handle(JSON.parse(JSON.stringify(m))) });
  fresh.setGuess(500, 10);
  fresh.receive({ t: "state", phase: "walk", cl: room.clears, places: [] });
  assert.equal(fresh.me.g[0], 500);
  fresh.flush();
  assert.equal(room.walkers.get("freshphone").g[0], 500);
});

test("class numbers: median step, closest guesses, pace and ETA", async () => {
  const { room, phones, sync, advance } = await direct(4);
  await sync();
  [40, 45, 50, 60].forEach((cm, i) => { phones[i].addStep(cm, 6, "camera"); phones[i].setGuess([2500, 100, 2000, 20000][i], 15); phones[i].addRun([1, 1.2, 4, 0.8][i], "camera"); });
  phones[2].addStep(25, 6, "camera", "baby");
  await sync();
  assert.equal(room.classStep(), 47.5, "baby steps don't change the class step");
  const close = room.guessVsReal();
  assert.equal(close[0].w.id, phones[0].id, "2,500 for a 40 cm step is exactly right");
  assert.equal(close.at(-1).w.id, phones[1].id, "100 steps is the furthest off");
  assert.equal(room.classWalk(), 1, "median walking speed ignores the run");
  assert.equal(room.fastest().top[0].id, phones[2].id);
  room.setPhase("walk");
  for (let s = 0; s < 20; s++) { advance(1000); phones.forEach((p) => p.addWalk(1)); await sync(); room.tick(); }
  const { mpm, eta } = room.pace();
  assert.ok(Math.abs(mpm - 240) < 15, `4 walkers at 1 m/s ≈ 240 m/min (got ${mpm.toFixed(0)})`);
  assert.ok(Math.abs(eta - (1000 - 80) / 240) < 0.3, `ETA ${eta}`);
});

test("presenter reload restores the room; exports keep only consenting rows, without names or ids", async () => {
  const { room, phones, sync } = await direct(3);
  phones.forEach((p, i) => p.set({ n: `Kid${i}`, c: i !== 1 }));
  phones.forEach((p) => p.addStep(44, 6, "tape"));
  await sync();
  room.setPhase("race"); room.clear("guess");
  const copy = new MilestoneRoom();
  assert.ok(copy.restore(room.serialize()));
  assert.equal(copy.phase, "race"); assert.equal(copy.clears.guess, 1); assert.equal(copy.walkers.size, 3);
  assert.equal(copy.counts().away, 3, "everyone is away until their phone speaks again");
  const s = summary(room), text = JSON.stringify(s) + csv(room);
  assert.equal(s.walkers, 3); assert.equal(s.consented, 2); assert.equal(s.rows.length, 2);
  assert.equal(csv(room).split("\n").length, 3);
  for (const p of phones) { assert.ok(!text.includes(p.id)); assert.ok(!text.includes(p.me.n)); }
  assert.equal(s.class.stepsPerKm, Math.round(100000 / 44));
});

/** A whole lesson over the in-memory bus on a virtual clock, with every failure mode from simulatedClass. */
async function lesson(n, { seed = 1 } = {}) {
  let clock = 0;
  const now = () => clock, bus = new LocalBus({ loss: 0.03 });
  const key = await presenterKey(), t = topics(key.room), verify = verifier(key.room);
  const room = new MilestoneRoom({ now, send: async (_to, data) => presenter.publish(t.all, await key.sign(data)) });
  const presenter = bus.client({ onMessage: (_topic, msg) => room.handle(msg) });
  presenter.subscribe(t.up); presenter.connect();
  const plans = simulatedClass(n, { seed, chaos: n > 3 });
  const kids = plans.map((plan) => virtualWalker({ bus, room: key.room, verify, plan, now }));
  let peakFastest = null;
  const run = async (ms, until = () => false) => {
    for (const end = clock + ms; clock < end && !until(); ) {
      clock += 100; kids.forEach((k) => k.step(100));
      if (clock % 250 === 0) room.tick();
      const f = room.fastest().live;
      if (f && (!peakFastest || f.live.sp > peakFastest)) peakFastest = f.live.sp;
      await new Promise((r) => setTimeout(r, 0));
    }
  };
  await run(8000);
  const joined = room.counts().live;
  for (const phase of ["guess", "step", "race"]) { room.setPhase(phase); await run(phase === "step" ? 120000 : 60000); }
  const msgsBefore = bus.count, before = clock;
  room.setPhase("walk");
  await run(300000, () => room.total() >= room.goal);
  const walkMs = clock - before, rate = (bus.count - msgsBefore) / (walkMs / 1000);
  await run(2000);
  kids.forEach((k) => k.stop());
  const active = plans.filter((p) => !["quiet", "leaver"].includes(p.role)).map((p) => room.walkers.get(p.id)).filter(Boolean);
  return { room, plans, kids, joined, active, walkMs, rate, peakFastest };
}

for (const n of [3, 30, 300]) {
  test(`lesson with ${n} virtual walkers: everyone guesses, measures, races and walks 1 km together`, { timeout: 300000 }, async () => {
    const { room, plans, active, walkMs, rate, peakFastest } = await lesson(n);
    const share = (f) => active.filter(f).length / active.length;
    assert.ok(active.length >= n * 0.75, `${active.length} active walkers`);
    assert.ok(share((w) => w.g[0]) >= 0.95, `guessed: ${share((w) => w.g[0])}`);
    assert.ok(share((w) => w.s.length) >= 0.95, `measured a step: ${share((w) => w.s.length)}`);
    assert.ok(share((w) => w.k) >= 0.9, `answered: ${share((w) => w.k)}`);
    assert.ok(share((w) => w.r.length) >= 0.9, `raced: ${share((w) => w.r.length)}`);
    const step = room.classStep();
    assert.ok(step > 40 && step < 57, `class step ${step} cm is a Class 4 child's`);
    assert.ok(room.guessVsReal().length >= active.length * 0.85);
    // Silly numbers are clamped and never crowned.
    for (const w of room.list()) { assert.ok(w.s.every((s) => s[0] <= 150)); assert.ok(w.r.every((r) => r[0] <= 12)); }
    const top = room.fastest().top[0];
    assert.ok(top && top.top <= 9, `fastest is plausible: ${top?.top}`);
    assert.ok(peakFastest === null || peakFastest <= 9);
    if (plans.some((p) => p.role === "silly")) assert.ok(room.list().some((w) => w.oddTop), "a 40 m/s run is flagged");
    // The class walk: a crowd reaches 1 km in minutes; three children make real progress.
    if (n >= 30) assert.ok(room.total() >= 1000, `walked ${room.total()} m`);
    else assert.ok(room.total() > 300, `three walkers covered ${Math.round(room.total())} m in ${walkMs / 1000} s`);
    if (n >= 30) assert.ok(walkMs < (n >= 300 ? 30000 : 90000), `1 km in ${walkMs / 1000} s`);
    const perWalker = rate / room.counts().live;
    assert.ok(perWalker < 3, `${perWalker.toFixed(2)} messages per walker per second`);
    const s = summary(room);
    assert.equal(s.rows.length, room.list().filter((w) => w.c).length);
    assert.ok(!JSON.stringify(s).match(/vw\d+x\d{4}/), "no ids in the export");
    room.release((id) => VIRTUAL_ID.test(id));
    assert.equal(room.walkers.size, 0);
    void latestRun;
  });
}
