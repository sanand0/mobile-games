// Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { LocalBus } from "../shared/mqtt.js";
import {
  SPIRAL, NEIGHBOURS, indexOf, route, CELL, encodeGrid, decodeGrid, Ball, tiltToAccel, PandaRoom, PandaSession, presenterKey, verifier, topics,
  simulatedCrowd, virtualPhone, VIRTUAL_ID, journey, eventsJSONL, artworkSVG, segments, OPPOSITE,
} from "../pass-the-panda/panda.js";

test("seats grow from the centre as a compact disc with symmetric neighbours", () => {
  assert.equal(new Set(SPIRAL.map((c) => `${c.x},${c.y}`)).size, SPIRAL.length);
  assert.deepEqual(SPIRAL[0], { x: 0, y: 0 });
  assert.deepEqual(new Set(SPIRAL.slice(0, 9).map((c) => `${c.x},${c.y}`)), new Set(["0,0", "1,0", "-1,0", "0,1", "0,-1", "1,1", "1,-1", "-1,-1", "-1,1"]));
  for (const n of [3, 30, 300]) {
    const seats = SPIRAL.slice(0, n), w = Math.max(...seats.map((c) => c.x)) - Math.min(...seats.map((c) => c.x)) + 1, h = Math.max(...seats.map((c) => c.y)) - Math.min(...seats.map((c) => c.y)) + 1;
    assert.ok(n / (w * h) > 0.6, `${n} seats fill their bounding box (${w}×${h})`);
    assert.ok(Math.abs(w * 3 - h * 4) <= 8, `${n} seats look round on screen (${w}×${h} tiles)`);
  }
  for (let i = 0; i < 400; i++) for (const [d, j] of Object.entries(NEIGHBOURS[i])) if (j >= 0) assert.equal(NEIGHBOURS[j][OPPOSITE[d]], i);
});

test("routes go around missing and busy phones to the nearest unvisited one", () => {
  // Row y=0: x = -2..2. Make (1,0) missing so the route from the centre to (2,0) must detour via y=±1.
  const grid = [];
  for (let x = -2; x <= 2; x++) for (let y = -1; y <= 1; y++) grid[indexOf(x, y)] = CELL.VISITED;
  grid[indexOf(1, 0)] = CELL.EMPTY; grid[indexOf(2, 0)] = CELL.NEW;
  const path = route(grid, indexOf(0, 0));
  assert.equal(path.at(-1), indexOf(2, 0));
  assert.equal(path.length, 5);
  assert.ok(!path.includes(indexOf(1, 0)));
  const blocked = route(grid, indexOf(0, 0), new Set([indexOf(1, 1), indexOf(1, -1)]));
  assert.equal(blocked, null, "busy phones block the only ways round");
  assert.deepEqual(decodeGrid(encodeGrid([1, 2, 0, 3, 0, 0])), [1, 2, 0, 3]);
});

test("ball rests when flat, bounces off walls and leaves through open edges", () => {
  const ball = new Ball();
  for (let i = 0; i < 60; i++) ball.step(1 / 60, ...Object.values(tiltToAccel({ x: 1.5, y: -2 })), () => false);
  assert.deepEqual([ball.x, ball.y], [0.5, 0.5], "a resting phone inside the dead zone keeps the panda still");
  let out = null;
  for (let i = 0; i < 240 && !out; i++) out = ball.step(1 / 60, ...Object.values(tiltToAccel({ x: 15, y: 0 })), () => false);
  assert.equal(out, null);
  assert.ok(ball.x <= 1 - ball.r + 1e-9 && ball.x > 0.8, "closed edge: the panda rests against the wall");
  for (let i = 0; i < 240 && !out; i++) out = ball.step(1 / 60, ...Object.values(tiltToAccel({ x: 15, y: 0 })), (d) => d === "E");
  assert.equal(out, "E");
  const exit = ball.exit("E");
  assert.ok(exit.o > 0.3 && exit.o < 0.7 && exit.s >= 0.6);
  ball.enter("W", 0.25, 1);
  assert.ok(ball.x < 0.2 && Math.abs(ball.y - 0.25) < 1e-9 && ball.vx > 0, "enters from the opposite edge, moving inward");
  let t = 0;
  for (out = null, t = 0; t < 600 && !out; t++) out = ball.step(1 / 60, 0, 0, () => true);
  assert.equal(out, null, "without tilt, an arriving panda settles inside the tile");
  ball.enter("N", 0.5, 2);
  for (out = null, t = 0; t < 600 && !out; t++) out = ball.step(1 / 60, 0, -3.4, () => true);
  assert.equal(out, "N", "tilting back towards the entry edge returns it");
});

/** A room with phones talking directly (no bus): returns helpers to drive passes. */
function directRoom(n, options = {}) {
  let now = 0;
  const inbox = new Map();
  const room = new PandaRoom({ now: () => now, send: (to, data) => (to === "all" ? [...inbox.values()].forEach((s) => s.receive(data)) : inbox.get(to)?.receive(data)), ...options });
  const phones = Array.from({ length: n }, (_, i) => {
    const s = new PandaSession({ id: `phone${String(i).padStart(3, "0")}`, now: () => now, send: (d) => (room.handle(d), true) });
    inbox.set(s.id, s);
    s.hello();
    return s;
  });
  return { room, phones, advance: (ms) => { now += ms; }, at: (x, y) => phones.find((p) => p.x === x && p.y === y) };
}

test("roster: centre-out seats, rejoin keeps the seat, a gone phone's hole goes to the next joiner", () => {
  const { room, phones, advance } = directRoom(9);
  assert.deepEqual(phones.map((p) => p.seat), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  phones[4].hello();
  assert.equal(phones[4].seat, 4, "rejoin keeps the same position");
  advance(31000);
  for (const p of phones) if (p !== phones[2]) p.flush();
  room.tick();
  assert.equal(room.status(room.seats[2]), "gone");
  const late = new PandaSession({ id: "latecomer1", now: () => 31000, send: (d) => (room.handle(d), true) });
  room.send = (to, data) => (to === late.id ? late.receive(data) : null);
  late.hello();
  assert.equal(late.seat, 2, "the late joiner fills the hole nearest the centre");
  assert.equal(room.seats[2].history, 1);
});

test("hand-off: valid pass moves ownership; missing, busy and stale passes bounce or are ignored", () => {
  const { room, phones, at } = directRoom(5); // centre plus E, W, N, S
  room.start();
  assert.equal(room.pandas.length, 1);
  const holder = phones.find((p) => p.holding);
  assert.equal(holder.seat, 0, "the first panda starts in the centre");
  holder.flush(); // ack
  holder.passing = { p: 0, h: 0, d: "E", o: 0.4, s: 1, sentAt: -1e9, tries: 0 };
  holder.flush();
  const east = at(1, 0);
  assert.equal(room.pandas[0].idx, east.seat);
  assert.deepEqual([east.holding.p, east.holding.h], [0, 1]);
  assert.ok(east.ball.x < 0.2 && Math.abs(east.ball.y - 0.4) < 0.01, "arrives from the west edge at the same height");
  assert.equal(holder.holding, null); assert.equal(holder.passing, null); assert.equal(holder.passes, 1);
  // East has no eastern neighbour: bounce back in through the same edge.
  east.passing = { p: 0, h: 1, d: "E", o: 0.5, s: 1, sentAt: -1e9, tries: 0 };
  east.flush();
  assert.equal(room.pandas[0].idx, east.seat);
  assert.equal(east.passing, null);
  assert.ok(east.ball.x > 0.8, "bounced back in through the east edge");
  assert.equal(room.blocked, 1);
  // A stale duplicate from the old holder changes nothing.
  room.handle({ v: 1, t: "pass", id: holder.id, p: 0, h: 0, d: "E", o: 0.5, s: 1 });
  assert.equal(room.pandas[0].idx, east.seat);
  // Busy: a second panda in the centre blocks east → west.
  room.spawn(1);
  const second = room.pandas[1];
  assert.notEqual(second.idx, east.seat);
  room.transfer(second, 0, "pass");
  east.passing = { p: 0, h: 1, d: "W", o: 0.5, s: 1, sentAt: -1e9, tries: 0 };
  east.flush();
  assert.equal(room.pandas[0].idx, east.seat, "cannot pass into a phone that already has a panda");
  assert.equal(room.events.filter((e) => e.kind === "pass" && e.p === 0).length, 1);
});

test("timeouts, rescues from disconnected phones and flights out of dead ends", () => {
  const { room, phones, advance, at } = directRoom(5, { holdMs: 10000, revisitMs: 5000 });
  room.start();
  const live = () => phones.filter((p) => p.id !== "phone001").forEach((p) => p.flush());
  advance(10500); live(); room.tick();
  assert.equal(room.events.at(-1).kind, "timeout", "an idle holder loses the panda to the next phone on the route");
  const holder = phones.find((p) => p.seat === room.pandas[0].idx);
  assert.ok(holder.holding, "the next phone was told it holds the panda");
  // Holder disconnects: after awayMs the panda is rescued to a live neighbour.
  advance(3000); phones.filter((p) => p !== holder).forEach((p) => p.flush()); room.tick();
  advance(4000); phones.filter((p) => p !== holder).forEach((p) => { p.lastSend = -1e9; p.flush(); }); room.tick();
  assert.equal(room.events.at(-1).kind, "rescue");
  assert.notEqual(room.pandas[0].idx, holder.seat);
  // An isolated unvisited phone (no live path) is reached by a flight.
  const iso = new PandaRoom({ now: () => 0 });
  for (const [i, id] of [[0, "centre01"], [indexOf(3, 3), "far0001"]]) iso.handle({ v: 1, t: "hello", id, seat: i, round: 1 });
  iso.start();
  assert.equal(iso.pandas.length, 1);
  iso.autoPass(iso.pandas[0], "timeout");
  assert.equal(iso.events.at(-1).kind, "flight");
  void at;
});

test("lossy network: a panda crosses a line of phones with exactly one owner", async () => {
  let clock = 0;
  const now = () => clock;
  const bus = new LocalBus({ loss: 0.3 });
  const key = await presenterKey(), t = topics(key.room), verify = verifier(key.room);
  const room = new PandaRoom({ now, holdMs: 1e9, revisitMs: 1e9, roundMs: 1e9, send: async (to, data) => presenter.publish(to === "all" ? t.all : t.client(to), await key.sign(data)) });
  const presenter = bus.client({ onMessage: (_topic, msg) => room.handle(msg) });
  presenter.subscribe(t.up); presenter.connect();
  const phones = Array.from({ length: 12 }, (_, i) => virtualPhone({ bus, room: key.room, verify, now, plan: { id: `lossy${String(i).padStart(3, "0")}`, joinAt: 0, reaction: [200, 400], wrong: 0, role: "good" } }));
  const run = async (ms) => { for (const end = clock + ms; clock < end; ) { clock += 50; phones.forEach((p) => p.step(50)); if (clock % 200 === 0) room.tick(); await new Promise((r) => setTimeout(r, 0)); } };
  await run(3000);
  room.start();
  await run(40000);
  const owners = phones.filter((p) => p.session.holding);
  assert.equal(owners.length, 1, "only one phone believes it holds the panda");
  assert.equal(owners[0].session.seat, room.pandas[0].idx, "and it is the presenter's holder");
  assert.ok(room.events.filter((e) => e.kind === "pass").length >= 8, `passes survive 30% loss (${room.events.length} events)`);
  phones.forEach((p) => p.stop());
});

test("exports: journey and events carry no client ids; roll traces only with consent", () => {
  const { room, phones } = directRoom(5);
  phones[0].trace = true; phones[0].hello();
  room.start();
  for (let i = 0; i < 5; i++) phones[0].flush(), (phones[0].lastSend = -1e9);
  phones[0].passing = { p: 0, h: 0, d: "E", o: 0.5, s: 1, sentAt: -1e9, tries: 0 }; phones[0].flush();
  const j = journey(room), text = eventsJSONL(room, "s1");
  for (const p of phones) { assert.ok(!JSON.stringify(j).includes(p.id)); assert.ok(!text.includes(p.id)); }
  const lines = text.split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.schema), ["pass-the-panda/event-v1", "pass-the-panda/event-v1", "pass-the-panda/roll-v1"]);
  assert.equal(lines[1].kind, "pass"); assert.deepEqual(lines[1].from, [0, 0]); assert.deepEqual(lines[1].to, [1, 0]);
  phones[1].lastSend = -1e9; phones[1].flush();
  phones[1].passing = { p: 0, h: 1, d: "W", o: 0.5, s: 1, sentAt: -1e9, tries: 0 }; phones[1].flush();
  assert.equal(eventsJSONL(room).split("\n").filter((l) => l.includes("roll-v1")).length, 1, "the non-consenting holder's rolls are not kept");
  assert.equal(j.transfers.pass, 1);
  const svg = artworkSVG(room);
  assert.match(svg, /^<svg[^>]+viewBox="0 0 1920 1080"/);
  assert.equal((svg.match(/<path /g) ?? []).length, segments(room).reduce((n, s) => n + (s.kind === "flight" ? 1 : 2), 0));
});

test("removing virtual phones in the lobby pulls real phones back to the centre", () => {
  const sent = [];
  const room = new PandaRoom({ send: (to, data) => sent.push({ to, ...data }) });
  const ids = simulatedCrowd(6, { seed: 4 }).map((p) => p.id);
  assert.ok(ids.every((id) => VIRTUAL_ID.test(id)));
  for (const id of [ids[0], ids[1], "realone01", ids[2], "realtwo02", ids[3]]) room.handle({ v: 1, t: "hello", id });
  assert.equal(room.release((id) => VIRTUAL_ID.test(id)), 4);
  assert.deepEqual([room.seats[0].cid, room.seats[1].cid, room.seats.length], ["realone01", "realtwo02", 2]);
  assert.deepEqual(sent.filter((m) => m.t === "seat").slice(-2).map((m) => [m.to, m.idx]), [["realone01", 0], ["realtwo02", 1]]);
});

/** A whole round over the in-memory bus on a virtual clock, with every failure mode from simulatedCrowd. */
async function simulate(n, { seed = 1, roundMs = 150000 } = {}) {
  let clock = 0;
  const now = () => clock;
  const bus = new LocalBus({ loss: 0.03 });
  const key = await presenterKey(), t = topics(key.room), verify = verifier(key.room);
  const room = new PandaRoom({ now, roundMs, send: async (to, data) => presenter.publish(to === "all" ? t.all : t.client(to), await key.sign(data)) });
  const presenter = bus.client({ onMessage: (_topic, msg) => room.handle(msg) });
  presenter.subscribe(t.up); presenter.connect();
  const crowd = simulatedCrowd(n, { seed, chaos: n > 3 });
  const phones = crowd.map((plan) => virtualPhone({ bus, room: key.room, verify, plan, now }));
  let doubleOwned = 0;
  const run = async (ms, until = () => false) => {
    for (const end = clock + ms; clock < end && !until(); ) {
      clock += 100; phones.forEach((p) => p.step(100));
      if (clock % 200 === 0) room.tick();
      const held = room.pandas.map((p) => p.idx);
      if (new Set(held).size !== held.length) doubleOwned++;
      await new Promise((r) => setTimeout(r, 0));
    }
  };
  await run(5000);
  const liveAtStart = room.counts().live;
  room.start();
  const pandas = room.pandas.length;
  await run(roundMs + 1000, () => room.phase === "finale");
  await run(3000); // let the last hand-offs settle on the phones
  phones.forEach((p) => p.stop());
  const roles = {};
  for (const p of crowd) roles[p.role] = (roles[p.role] ?? 0) + 1;
  return { room, phones, pandas, liveAtStart, roles, doubleOwned, ms: room.clock() };
}

for (const n of [3, 30, 300]) {
  test(`simulation with ${n} phones: reliable transfers and everyone gets a turn`, { timeout: 240000 }, async () => {
    const { room, phones, pandas, liveAtStart, roles, doubleOwned, ms } = await simulate(n);
    const c = room.counts(), j = journey(room);
    assert.equal(doubleOwned, 0, "two pandas never share a phone");
    assert.equal(pandas, Math.max(1, Math.round(liveAtStart / 10)), "about one panda per 10 phones");
    for (const panda of room.pandas) {
      const believers = phones.filter((p) => p.client.live && p.session.holding?.p === panda.p);
      assert.ok(believers.length <= 1, `panda ${panda.p} has at most one holder on the phones`);
      if (believers.length) assert.equal(believers[0].session.seat, panda.idx);
    }
    assert.ok(c.visited / c.live >= 0.95, `≥95% of live phones visited (${c.visited}/${c.live})`);
    const sleepy = new Set(phones.filter((p) => p.plan.role === "sleepy" && p.session.seat !== null).map((p) => `${p.session.x},${p.session.y}`));
    const fromSleepy = room.events.filter((e) => e.kind !== "spawn" && sleepy.has(e.from.join()));
    assert.ok(fromSleepy.every((e) => e.kind !== "pass"), "phones that never tilt only lose the panda by timeout, rescue or flight");
    if ((roles.leaver ?? 0) + (roles.rejoin ?? 0)) assert.ok(c.rescue + c.flight > 0, "pandas are rescued from dropped phones");
    assert.ok(j.timing.holdMedianMs < 6000, `median hold ${j.timing.holdMedianMs} ms`);
    console.log(`n=${n} pandas=${room.pandas.length} ended=${room.endReason} at ${(ms / 1000).toFixed(1)}s roles=${JSON.stringify(roles)} counts=${JSON.stringify(c)} holdMedian=${j.timing.holdMedianMs} latencyMedian=${j.timing.latencyMedianMs} messages=${room.messages}`);
  });
}
