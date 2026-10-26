# Pass the Panda

A tilt relay for 3 to 300 phones. Every phone becomes one tile on a grid that grows outward from the centre. When the panda rolls onto your screen, you tilt the phone to roll it off an edge, and it appears on that neighbour's screen. The goal is to get the panda through every active phone before the round ends. Big rooms get one panda per ~10 phones, so everyone has a turn within about a minute. The presenter screen shows every tile, the panda routes (coloured by age), hand-offs, delays and progress. The finale replays all the routes as one shared artwork.

The look borrows from mahjong. Tiles are ivory with a jade back. Missing neighbours are drawn as bamboo fences. Cinnabar, the red of mahjong numerals and seals, means "your turn". Dark mode uses the green felt of the table.

## Files

| File | Purpose |
| --- | --- |
| `pass-the-panda/index.html` | Landing, phone and presenter views (plain HTML/CSS/JS module) |
| `pass-the-panda/panda.js` | Core with no DOM: spiral seating, grid encoding, routes, ball physics, the presenter-authoritative `PandaRoom`, the phone's `PandaSession`, virtual phones, journey/JSONL/SVG exports |
| `shared/tilt.js` | Reusable tilt sensor (also used by Human Pixels' pen): iOS permission, recentred relative tilt, landscape axis swap, missing-sensor detection, diagnostics |
| `shared/mqtt.js`, `shared/signing.js` | MQTT relay client with an in-memory `LocalBus`; signed presenter messages |
| `tests/pass-the-panda.test.mjs` | Node tests, including 3/30/300-phone simulations |

## Run and deploy

```sh
uv run python -m http.server 8765 --bind 127.0.0.1   # from the repo root; open http://127.0.0.1:8765/pass-the-panda/
node --test tests/pass-the-panda.test.mjs            # 12 tests, ~5 s
```

Deployment works the same as the other games: any static HTTPS host serving `pass-the-panda/` and `shared/` side by side. Pushing to `main` publishes to GitHub Pages. Phones need **HTTPS** for motion sensors. There is no server to run: the presenter's browser is the authority, and messages travel over the public MQTT brokers listed in `shared/mqtt.js`.

## How a round runs

1. **Create a room.** The presenter's browser creates an ECDSA key; the room code is a hash of the public key. The audience QR links to `?room=CODE` and carries no secret.
2. **Join.** Each phone takes the free seat nearest the centre: (0, 0), then (+1, 0), (−1, 0), (0, +1)… Seats are sorted by on-screen distance, so the crowd grows as a disc. Positions are stable: x grows east and y grows north, and the phone shows its coordinates. Neighbours are the four tiles N/E/S/W.
3. **Practise.** **Start** asks for motion permission inside the tap, as iPhone Safari requires. In the lobby, a grey practice panda rolls inside the phone's own tile with every edge closed, and **Recenter** pulses until tapped. If no orientation events arrive within 2.5 s, or permission is denied, the phone switches to finger mode: drag or flick the panda, or tap a neighbour's tile. On a desktop, the arrow keys tilt 15°.
4. **Play.** The presenter presses **Start**, and `round(live / 10)` pandas (1 to 30) appear on live phones placed as far apart as possible. A phone holding a panda:
   - turns its banner cinnabar ("Your turn! Tilt east"), vibrates and chimes, pulses its frame, and shows a countdown;
   - draws an animated arrow from the panda to the edge to aim for, with chevrons on that neighbour. The suggested direction is the first step of the shortest route, over live phones that don't already hold a panda, to the nearest phone that hasn't had one yet;
   - rolls the panda with tilt (2.5° dead zone, so a phone held still keeps it still). An edge with a live, panda-free neighbour is open. Missing or away neighbours are bamboo fences, and neighbours holding a panda are blocked;
   - asks the presenter to pass when the panda crosses an open edge. Only the presenter moves the panda. It enters the neighbour's screen from the opposite edge at the same offset and settles there; it only moves on when that person tilts.
5. **Finale.** The round ends when every live phone has been visited, or when time runs out (1, 2, 3 or 5 minutes; bookmarkable as `&len=`). The presenter can also end it early with **Finale**. The grid fades back, and every route is redrawn from cool (start of the round) to hot (end), with an automatic replay. **Replay** runs it again. **Export** saves the artwork (PNG/SVG), the journey summary (JSON) and the transfer events (JSONL).

### Reliability rules (all enforced by the presenter)

| Situation | What happens |
| --- | --- |
| Pass to a live, free neighbour | Ownership moves; hop number +1. The new holder is told directly and confirms on its next roll; the time to that confirmation is recorded as latency. |
| Pass to a missing, away or busy neighbour | Rejected; the panda bounces back in through the same edge (counted as *blocked*). |
| Lost message (QoS 0) | Phones repeat a pass every 350 ms until answered. Every roll and heartbeat says what the phone thinks it holds, and the presenter corrects any mismatch. Unconfirmed hand-offs are resent after 1.2 s. Holds carry a serial number, so late duplicates are ignored. |
| Holder too slow | **Timeout** after 15 s on a first turn, or 7 s on a repeat: the panda moves one step along the route to the nearest unvisited phone. |
| Holder disconnects or backgrounds the page | Silent for 6 s means *away*: the panda is **rescued** to the next phone on that route. |
| No live path, or the panda keeps circling visited phones (4 repeats in a row) | **Flight**: it jumps straight to the nearest unvisited phone, drawn as a dashed arc. |
| Phone silent for 30 s | *Gone*: the next joiner takes the seat (holes nearest the centre fill first). |
| Late join | Takes a seat and joins the goal. The routes steer pandas towards it. |
| Phone reload | Same anonymous ID (`localStorage`), so the same seat. |
| Presenter reload | The room is restored from `localStorage` (a running round comes back paused). Phones re-announce themselves after the presenter's `hi`. If storage was lost, phones reclaim their old seats (within the same round). |
| Two pandas meet | A phone holds at most one panda; the simulations check this every 100 ms. |

## Presenter screen

- **Header:** live phones, away, hand-offs, timeouts, rescues (rescues + flights), median hold time, median hand-off latency, msg/s. A progress bar shows visited/live and the time left.
- **Grid:** every seated phone is a tile, faded when away. A cinnabar dot marks a phone still waiting for its turn and a jade dot one that has had it; repeat visits show `2×`. Each holder has a countdown ring that turns cinnabar as its time runs out. Pandas move inside their tile as the holder tilts and glide across on each hand-off.
- **Routes:** segments are coloured by age, hot = just now and cool = 30 s ago (legend in the side panel). Dotted grey lines show each panda's planned route to the nearest phone still waiting. Flights are dashed arcs.
- **Hover, or the arrow keys on the grid:** shows a tile's neighbourhood (3×3 outline) and a tooltip with status, input mode, visits, first-visit time, total hold time and each neighbour's state.
- **Side panel:** QR, room code, link, the route-age legend and a live feed of hand-offs with their hold times.
- **Controls:** Start / Pause / Resume / Play again, Finale, Replay, Add panda, round length, Export, Simulate, New round (same tiles, fresh visits; click twice), New room.

## Protocol (topic `pass-the-panda/v1/<ROOM>/…`)

| Direction | Topic | Messages |
| --- | --- | --- |
| phone → presenter | `up` | `hello {m, os, trace}`, `roll {p, h, x, y}` ~8 Hz while holding, `pass {p, h, d, o, s}`, `hb {p, h}` every 2 s otherwise, `bye` |
| presenter → one phone | `c/<id>` | `seat {idx, x, y}`, `hold {n, p, h, from, o, s, age, limit, bounce}` or `hold {n, p: null}` (signed) |
| presenter → all | `all` | `state {phase, round, g, pk, live, done, left}` at 1 Hz, `hi` (signed) |

- `p` is the panda, `h` its hop number, `d` an edge (N/E/S/W), `o` the offset along that edge, `s` the speed, and `x`/`y` the position in thousandths of the tile. The offset and speed fields are deliberately not named `at` or `v`, because those are the signed envelope's timestamp and version.
- `g` is the whole grid as one digit per seat index (0 empty, 1 live and waiting, 2 live and visited, 3 away). It is about 300 bytes for 300 phones. `pk` lists `[seat, hop, panda]` for every panda. From these, each phone draws its neighbours and minimap, works out its own hint, and knows which edges are open. Phones never receive other phones' sensor data.
- Load at 300 phones: about 30 holders × 8 Hz plus 270 heartbeats every 2 s, roughly 230–270 msg/s into the presenter (measured in the browser simulation). The presenter sends 1 broadcast per second plus 2 signed messages per hand-off.

## Privacy

- **No accounts:** no login or name. The phone ID is random and stays on the device.
- **What leaves the phone:** only the panda's position inside your tile while you hold it (~8 Hz), pass requests and heartbeats. Raw sensor readings never leave the phone.
- **Exports contain no client IDs.** The journey summary and transfer events use grid coordinates and timings only. In-tile roll traces (`pass-the-panda/roll-v1`) are kept **only for phones that ticked the optional research box** (off by default). Other phones' rolls are used for the live animation and then discarded.
- **Public relay:** anyone with the room code can read the room's topics, and could spoof a phone's messages. Presenter messages cannot be forged.

## Simulation

**Presenter → Simulate → Add 3 / 30 / 300 virtual phones**, or bookmark `?room=CODE&present&sim=300`. Virtual phones run the real `PandaSession` and signature checks over an in-memory bus with 2% loss. They react after a human-like delay and tilt towards the hint. With *chaos* on: 10% are slow (2.5–6 s to react), 8% tilt the wrong way 45% of the time, 5% never tilt (timeouts), 5% use finger mode, 6% leave for good, 6% drop out for 9 s and return (their panda is rescued), and 10% join 15 s late. **Remove virtual phones** frees their tiles. In the lobby, the real phones then move back to the centre.

## Tests

```sh
node --test tests/pass-the-panda.test.mjs
```

- **Seating:** the grid grows from the centre as a compact, round disc at 3, 30 and 300 phones, and neighbours are symmetric.
- **Routes:** go around missing and busy phones; return `null` when blocked.
- **Physics:** a phone held still keeps the panda still; closed edges bounce; open edges hand off with the offset and speed; an arriving panda settles inside the tile without tilt.
- **Roster:** centre-out order, rejoin keeps the seat, a gone phone's hole goes to the next joiner.
- **Hand-off:** valid passes move ownership and the panda enters at the matching edge; missing and busy neighbours bounce; stale duplicates are ignored.
- **Timeouts, rescues, flights:** an idle holder times out, a disconnected holder is rescued, and an isolated phone is reached by a flight.
- **Lossy network:** with 30% message loss, the panda crosses 12 phones with exactly one phone believing it holds it, and that phone matches the presenter.
- **Exports:** no client IDs; roll traces only with consent; the SVG has one path per route segment.
- **Simulations at 3, 30 and 300 phones** on a virtual clock with every failure mode. Checked: no phone ever holds two pandas, at most one phone believes it holds each panda, ≥95% of live phones visited, phones that never tilt lose the panda only by timeout/rescue/flight, rescues happen when phones drop, and the median hold is under 6 s. Typical results: 3 phones done in ~9 s; 30 phones (3 pandas) in ~40 s; 300 phones (28 pandas) visit all 287 live phones in ~58 s, with ~400 passes, ~20 timeouts, ~30 flights and a median hand-off latency of 100–200 ms.

## Test checklist

Verified on 26 Oct 2026 with Chrome desktop and mobile emulation against the live public broker:

- [x] The presenter creates a room and goes `Live`; QR, code and link are shown. A presenter reload restores the room, including a finished round's routes.
- [x] Phone at 390×844 and 375×667, light and dark: fixed-height banner, board, minimap, tools and a one-line diagnostics strip, with no horizontal scroll. Lighthouse accessibility, best practices and SEO all 100 on the phone and presenter views.
- [x] Synthetic `deviceorientation` events at 63 Hz drive the panda through `shared/tilt.js`. Tilting north, then east, made two real hand-offs through the public relay (~0.3 s from crossing the edge to "Passed").
- [x] With no sensor events, the phone switches to finger mode after 2.5 s with a toast.
- [x] Turn indicator: cinnabar banner with direction and countdown, pulsing frame, arrow from the panda to the edge, highlighted neighbour, vibration and chime.
- [x] Disconnect: phone offline for 10 s shows as away on the presenter; back online it keeps its tile and counts as live again.
- [x] 300 virtual phones in the browser: 27 pandas, 60 fps on the presenter, ~230–270 msg/s, all live phones visited in under a minute; finale, auto-replay, Replay, and all four exports (SVG 129 KB, PNG 2560×1440, journey JSON, 460-event JSONL).
- [x] Human Pixels' tilt pen still moves, recentres and reports diagnostics after the switch to `shared/tilt.js`.

Still to do on real hardware:

- [ ] **iPhone Safari over HTTPS:** permission prompt on *Start*; deny → finger mode; allow → tilt rolls the panda; Recenter; locking the screen while holding → the panda is rescued within ~6 s; returning keeps the tile.
- [ ] **Android Chrome over HTTPS:** event rate in diagnostics; landscape rotation swaps axes; vibration on arrival.
- [ ] **Feel:** tune `tiltToAccel` (gain 14, dead zone 2.5°) and the 15 s / 7 s turn limits with real people.
- [ ] **Room scale:** 30+ real phones on venue Wi-Fi; watch msg/s and the away count for broker throttling.
- [ ] **Projector:** legibility of route colours and panda names from the back of the room in both themes.
