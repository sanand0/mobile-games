# Milestone

A 30–40 minute Class 4 lesson that turns "a kilometre" from a word into something children feel in their legs. They have already walked 1 km. Now each child measures their own step and walking speed with a phone or laptop camera, and the class discovers what a kilometre means *in their own steps and minutes*. Then the class walks 1 km together, and finally sees the distance to real places, such as school to Sector 15, in its own steps and minutes.

It works for 1 to 40 children on phones or laptops, in a classroom or at home. The presenter screen is projected; a solo mode (`?solo`) serves as homework.

The look borrows from Indian highway milestones: white stones with a yellow cap, the act number on the cap and its name on the stone. Fonts are Overpass, a highway-signage face, and Atkinson Hyperlegible for young readers. Dark mode is asphalt.

## The lesson

| Act | Children do | Presenter screen shows | The idea |
| --- | --- | --- | --- |
| **0 Join** | Scan, pick an animal, type a first name (optional) and height (default 135 cm). Teams of 3: walker, camera holder, checker. | Big QR and a wall of animals. | – |
| **1 Guess** | Guess how many of *their* steps make 1 km, and how many minutes it takes. | Every guess on a log scale. Guesses usually spread 100× apart. | Commitment before measurement, so the reveal surprises. |
| **2 Step** | Walk side-on past the camera: 5–6 normal steps, then baby steps and giant steps. Then work out 100,000 cm ÷ my step. Wrong answers get a hint; the working is shown after. | A ruler with every child's step; the class's middle step; *how many of our steps make 1 km*. **Reveal:** each child's guess vs the real number ("we guessed 600; the real number is 2,000: 3.3× more!"). | 1 km = 1,000 m = 100,000 cm. Shorter steps need more of them. |
| **3 Race** | Walk, then run, across the camera. Or carry the phone (pedometer), or use a stopwatch over a measured distance. | A speedometer per child, a "fastest right now" banner and a leaderboard in m/s and minutes per km. **Race replay:** everyone's walking speed races 1 km against a tortoise, bicycle, auto-rickshaw and cheetah, at 1 second = 1 minute. | Speed = metres per second. A walker needs about 12–15 minutes for 1 km; a cheetah needs 36 seconds. |
| **4 Walk** | Carry the phone and walk, walk back and forth in front of the camera, or tap a counter for each step. | The class walking along a road of milestones (0–1 km), in metres and cricket pitches, with a pace and ETA. A celebration at 1 km. **Reveal:** "Our places": each place in class steps and walking minutes. | Many small distances add up to a kilometre. 1,000 m ÷ 30 children ≈ 33 m each. |

Each act has a **Say this** script (2–3 lines) and an **Ask** question on the presenter screen. The places come from the teacher's Google Maps distances (**Places** menu, or `&places=School to Sector 15~2.5;…` in the URL). Children leave with a **kilometre card**: their step, their speed, and each place in their own steps and minutes, plus "Tonight: measure someone at home."

Reference objects make the numbers concrete: a school ruler (30 cm) for steps, a cricket pitch (20 m) for distances, and animals and vehicles for speed.

## Files

| File | Purpose |
| --- | --- |
| `milestone/index.html` | Landing, phone, solo and presenter views (plain HTML/CSS/JS module) |
| `milestone/milestone.js` | Core with no DOM: acts and scripts, km maths, the presenter's `MilestoneRoom`, the phone's `Walker`, validation, virtual walkers and exports |
| `shared/walk.js` | Camera walking: pose landmarks → steps, step length, distance and speed. Lazily loads MediaPipe's pose model. |
| `shared/pedometer.js` | Accelerometer step counter (`devicemotion`), with iOS permission and missing-sensor detection |
| `shared/mqtt.js`, `shared/signing.js` | MQTT relay client with an in-memory `LocalBus`; signed presenter messages |
| `tests/milestone.test.mjs`, `tests/milestone-sensors.test.mjs` | Node tests: maths, protocol, 3/30/300-walker lessons; camera and pedometer algorithms on synthetic walkers |

## Run and deploy

```sh
uv run python -m http.server 8765 --bind 127.0.0.1   # from the repo root; open http://127.0.0.1:8765/milestone/
node --test tests/milestone.test.mjs tests/milestone-sensors.test.mjs   # 18 tests, ~40 s
```

Deploy like the other games: any static HTTPS host serving `milestone/` and `shared/` side by side. Pushing to `main` publishes to GitHub Pages. Phones need **HTTPS** for the camera and motion sensors. There is no server: the presenter's browser is the authority, and messages travel over the public MQTT brokers in `shared/mqtt.js`.

Before class, open the presenter screen and one phone over the school Wi-Fi. The first **Start camera** downloads about 10 MB (the pose model), then the browser caches it.

## How measuring works

**Camera (`shared/walk.js`).** MediaPipe's pose landmarker (lite model, GPU with a CPU fallback) finds 33 body points per frame, at about 15–30 fps on a phone.

- **Scale.** The child's eye-to-heel height in pixels is about 90% of their real height. That gives metres per pixel, which stays right whether they walk near or far, as long as they walk *across* the view.
- **Distance.** Hip movement is smoothed and added up in chunks of at least 4 cm, so standing still adds nothing.
- **Steps.** The gap between the heels opens to about a step at each heel strike and closes as the feet pass. One open-close cycle is one step. Thresholds adapt to the last stride, so low frame rates still work. Because only the gap's size counts, the model swapping left and right legs, which it often does side-on, cannot add steps.
- **Step length** is the hip distance between the first and last heel strike ÷ (strikes − 1). **Speed** is distance ÷ time over each stretch of continuous movement.
- **Warnings.** The camera warns "Step back: I can't see your feet" or "Walk across, not towards me."

Accuracy, on 200 synthetic walks per case: normal walking at 24 fps, median error 2.1% (90th percentile 3.6%); noisy 12 fps video, median 1.9% (90th percentile 20%); baby steps, 0.6%; giant steps, 3.6%. On real video of a walker with a known 71.8 cm step and 1.43 m/s speed, played through Chrome's fake camera, the full browser pipeline measured steps of 68–75 cm and speeds of 1.45–1.51 m/s.

**Carry the phone (`shared/pedometer.js`).** Peaks in acceleration (magnitude minus gravity) with a 0.24–1.6 s gap count as steps, confirmed after 4 in a row so a single bump counts nothing. Distance = steps × the child's measured step (or 0.37 × height until they measure).

**Fallbacks.** Tape (type a measured step), stopwatch (time a known distance), and a step counter to tap. A laptop works for Guess, Step and Race; Walk needs a phone, the camera or the counter.

Implausible numbers (a step over 110 cm, a speed over 9 m/s) are shown with a "?" and left out of class numbers and the leaderboard.

## Protocol (topic `milestone/v1/<ROOM>/…`)

| Direction | Topic | Messages |
| --- | --- | --- |
| phone → presenter | `up` | `me {n, a, h, c, cl, g, s, k, r, top, w}` on change (≤ 2.5 Hz) and every 3 s; `live {sp}` ≤ 5 Hz only while a race sensor runs; `bye` |
| presenter → all | `all` | `state {phase, paused, reveal, goal, total, n, med, places, cl}` 1 Hz and on change (signed); `hi` on (re)connect (signed) |

- Every `me` is the phone's whole small state (name, avatar, height, consent, guesses, latest 3 steps, answer, latest 5 runs, top speed, walk total), about 200 bytes. A lost message (QoS 0) is repaired by the next one.
- `cl` holds per-act reset counters. After **Reset act**, a phone's report from before the reset is ignored, and the phone clears that act on the next `state`.
- Phones never receive other phones' data. They only see the class total, count and middle step.
- At 300 walkers: about 100–150 msg/s into the presenter while racing, and 1 broadcast per second out.

## Presenter screen

- **Stones:** the five acts. Click one, or press ←/→.
- **Next**, **Eyes up** (Space; covers every phone with "Eyes on your teacher"), **Reveal** (r), **Race replay** (p), **Goal** (100 m, 250 m, 500 m, 1 km or 2 km), **Places**, **Names** (n; click a child's chip to hide a typed name), **Reset act** (click twice), **Export**, **Simulate**, **New room**. **QR** (q) pins the QR in the side panel or shows it full screen.
- Bookmarkable: `?room=CODE&present&qr=1&names=0&goal=1000&places=name~km;…`.
- A presenter reload restores the room from `localStorage`.

## Privacy

- **No accounts.** The name is optional and limited to 14 letters; the phone ID is random and stays on the device.
- **What leaves the phone:** the small summary above. Camera frames are analysed on the phone and never sent. Raw sensor readings are never sent.
- **Exports contain no names or IDs.** *Class summary (JSON)* holds class-level numbers only. *Consenting students (CSV)* holds one row per child who ticked "My teacher may keep my numbers (no name) to look at later" (off by default).
- **Public relay:** anyone with the room code can read the room's topics and could spoof a phone's message. Presenter messages cannot be forged, and phone numbers are cleaned and clamped.

## Simulation

**Presenter → Simulate → Add 3 / 30 / 300 virtual students.** Virtual walkers run the real `Walker` and signature checks over the relay. They follow the act on screen: they guess, measure normal, baby and giant steps with a camera, tape or pedometer, answer the calculation (most correctly), race, and walk in bursts. Children are 135 ± 7 cm tall with steps 0.33–0.42 × height. With chaos on, 10% join late, 5% leave, 7% drop out and come back, 10% are slow, 4% send silly numbers and 5% never answer.

## Tests

```sh
node --test tests/milestone.test.mjs tests/milestone-sensors.test.mjs
```

- **Maths and wording:** steps per km, minutes per km, km/h, en-IN numbers ("1,00,000"), durations, the calculation check (within 10%) and its working.
- **Untrusted input:** names, numbers and lists from phones are cleaned and clamped.
- **Protocol:** phases, pause and reveal reach phones; forged presenter messages are ignored; **Reset act** clears an act everywhere, and stale reports cannot bring it back.
- **Class numbers:** middle step, closest guesses, pace and ETA; implausible values are excluded.
- **Restore and exports:** a presenter reload restores the room; exports keep consenting rows only, with no names or IDs.
- **Lessons with 3, 30 and 300 virtual walkers,** with chaos, on a virtual clock: everyone guesses, measures, races and walks 1 km together.
- **Camera:** step length within 10% over many synthetic walks; baby and giant steps; running at 15 fps; a wrong height scales the result proportionally; label swaps and dropped frames add no steps; standing still adds no steps; the out-of-view and walking-towards warnings fire.
- **Pedometer:** walking and running within 5%; a phone held still or bumped counts nothing.

## Test checklist

Verified on 3 Dec 2026 in Chrome with mobile emulation, against the live public relay:

- [x] Presenter creates a room and goes Live; QR, code and link; QR pin. A presenter reload restores numbers, and a 1 km goal reached before the reload does not re-celebrate.
- [x] A phone (390×844, Android emulation) joins through the relay and appears on the wall. Setup dialog fits; light and dark themes.
- [x] **Real MediaPipe on real walking video** (a Muybridge walker, through Chrome's fake camera): steps of 68–75 cm against 71.8 cm true; race speed 1.45–1.51 m/s against 1.43 m/s true; the live overlay tracks hips and heels; the big step counter and the result card update.
- [x] Calculation card: a wrong answer gets a hint; the right answer shows the working and compares it with their guess ("2.7× more than you thought!").
- [x] 30 virtual walkers: Guess beeswarm, Step histogram (stays the same height for 3 or 300) and the Guess-vs-real reveal; Race speedometers, fastest banner, leaderboard, and a race replay that fits 34 lanes on screen; Walk road, cricket pitches, pace, ETA, celebration and the Our places reveal.
- [x] Synthetic `devicemotion` at ~34 Hz for 20 s at 1.8 steps/s: 36 steps × 73.9 cm counted on the phone and reached the presenter.
- [x] **Eyes up** covers the phone within 2.5 s; resuming restores it; phones follow the teacher's act.
- [x] **Reset act** in Walk clears the presenter and the phone and stays cleared; other acts' numbers survive.
- [x] Exports: the JSON summary and consenting-only CSV contain no names or IDs.
- [x] Solo mode (`?solo`) works without a room.
- [x] Lighthouse accessibility, best practices and SEO all 100 on the phone and presenter views. No console errors (MediaPipe logs two harmless warnings).

Still to do on real hardware:

- [ ] **iPhone Safari over HTTPS:** camera permission; motion permission on "Start walking"; the model loads on GPU or falls back to CPU; frame rate shown in diagnostics.
- [ ] **Android Chrome over HTTPS:** frame rate on a mid-range phone; the back camera (switch-camera button) for a camera holder.
- [ ] **Real children:** a child walking side-on at 2–3 m in a classroom. Check the step against a measuring tape. Expect the camera to miss steps in a crowded room; teams of 3 and taking turns help.
- [ ] **Remote class on Zoom:** a laptop camera already in use by Zoom may be unavailable to the browser tab. Fallback: phone camera, or tape and stopwatch.
- [ ] **School Wi-Fi:** 40 phones each downloading the 10 MB model at once. Fallback: start the camera in teams of 3 (about 13 downloads), or warm the cache before class.
