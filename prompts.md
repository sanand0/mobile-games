# Prompts

## Distances, 03 Dec 2026

<!--
cd ~/code/mobile-games/
claude --model opus --effort high
-->

See `~/Dropbox/notes/transcripts/2026-11-27 AI Era Homework SNS.md` for context, where I (Anand) said I'd:

> send you a link which you can share on the screen and tell the students, "Scan this. You are on Zoom, or scan this QR code, whatever. Tell them to keep the phone far away from them so that it can see them walking at least five steps. And tell them, walk five steps." It will measure the distance. The first step was 1/2 m, second step was 1/2 m, etc. Then they'll say, "Oh, well, take small steps." "Okay, now it is only 1/4 m."
>
> And then tell them, "Now from this end of this room to this end of the room, walk. How long is that? Walk 15 times." And it'll count. "Now you have walked only 100 m or well, more like 15 m. If you do this for," and it took you, whatever, 60 seconds, 1 minute. "So, if you keep walking like this for 2 hours, that is 1 km," is the kind of engagement that you can have.
>
> And a speedometer that shows a dashboard for each student how fast they were walking. Now suddenly, one student will start running. "Okay, you are the fastest right now on camera." Now somebody else says, "No, I will I will overtake." Let them run. "Now you will take only about 1 hour 15 minutes, but it's still going to take you a long time to cover 1 km, so that's how far a kilometer is." Is an example of something that we can create. I'm not saying this is specifically the right thing to do, but is what popped into my head. I'll share something on Monday.

Think about this. How would you convert this into an engaging classroom activity for 1-40 students who will be joining in either via desktop or via phone that teaches them distances?

Plan thoughtfully using relevant skills. Aim to teach AND engage. Implement and test.

<!-- claude --resume a95411f0-a9ff-433d-820c-6ff78faac21e -->

## Pass the Panda, 26 Oct 2026

<!--
cd ~/code/mobile-games/
claude --model opus --effort medium
-->
<!-- Source: https://chatgpt.com/c/6adac7a9-0544-83ec-9747-a30ea1c9e3dd -->

Add pass-the-panda/, a collaborative tilt-controlled network game.

As participants join, place them on a stable grid position, like with human pixels - except that we want this grid to grow from the center. The X and Y position have meaning. Show the full grid in the presenter view.

Participants see their own phone's tile, neighbouring tiles, and an overview of their neighbourhood. When the panda enters their phone, they tilt to roll it toward an adjacent tile. On crossing the edge, the server transfers ownership to that neighbour, and the panda appears on the neighbour's screen. There should be a clear indicators to the person when the panda is on a their phone that they need to tilt to pass it.

The objective is to guide the panda through all active phones after the game starts. Everyone should have a meaningful turn within a short round.

Handle inactive participants, missing neighbours, disconnected phones, late joins, timeouts and rescue routes.

The presenter sees all neighbourhoods, animated routes and paths (with segments color-coded by age for clarity), successful transfers, delays and progress.

Create an attractive finale where completed routes form a shared artwork, with a replay and downloadable journey summary.

Capture anonymous transfer events and timing data. Test with 3, 30 and 300 simulated clients. Prioritize smooth interactions, clear directions and reliable transfers.

Re-use tilt calibration and any other mechanisms relevant. If any strong reusable mechanisms emerge (and IF they'll likely be used in future games), you may convert them into re-usable mechanisms across the existing games.

See the other games and prompts.md for additional context. Update README.md, index.html and any relevant shared files.

<!-- claude --resume 74483495-c0ee-43d6-902e-6bd582b1020d -->

## Home page and README, 23 Oct 2026

<!--
cd ~/code/mobile-games/
claude --model opus --effort medium
-->

Create a simple home page, index.html, that links to the individual games. Use cards, semantic HTML, make it visually attractive, no thumbnails required.

Create a README.md that briefly describes these games and links to them.

Enable GitHub Pages that efficiently (i.e. quickly, lightweight containers, aligned to GitHub recommendations) publishes the HTML files at https://sanand0.github.io/mobile-games/. Commit, push, and test. Ensure that the "About" section links to the GitHub Page.

<!-- claude --resume 1f225468-3a00-40ce-954b-a9c4bc86f110 -->

## Voice Choir, 23 Oct 2026

<!--
cd ~/code/mobile-games/
claude --model opus --effort medium
-->
<!-- Source: https://chatgpt.com/c/6adac7a9-0544-83ec-9747-a30ea1c9e3dd -->

Add voice-choir/ - a collaborative humming and harmony game.

Like with human-pixels, the presenter opens a room and allows participants to join via a QR code. A lot of the dynamics can be borrowed from human-pixels, but the audio processing is different.

Each participant grants microphone permission after pressing Start. Analyze audio locally using Web Audio and a reliable fundamental-pitch detector such as YIN/autocorrelation. Do not upload raw audio in the default mode.

Show the target musical note and actual pitch in a meter that allows the participant to increase / decrease pitch to match the target.
Play the target note as a synthesized tone, allowing the participant to hear it and match it. Allow them to control the volume or silence it.
If they sing an octave or few above or below, adjust for that. They should be able to see that they're singing at a different octave,
I think showing three lines - target pitch, actual pitch, and pitch converted to the target's octave (visually shown differently) would work.

Subtly display the target note name, their note name, and their actual pitch in Hz. Include confidence if relevant.
Show a volume level and silence indicator.

Send only pitch, amplitude, confidence, voiced/silent state and timestamps at approximately 10 Hz.

The presenter controls the target note and musical rounds:

1. Everyone hums the same note. Presenter can manually change notes.
2. Divide participants into three harmony groups forming a chord. Presenter can change chords.
3. Sequence notes together to create a simple, short composition. Presenter can change songs and tempo.

On the presenter's screen, play the synthesized audio and show hundreds of pitches converging into visually beautiful coloured ribbons.
Measure how accurately and quickly the group converges.

Synthesize the received notes locally on the presenter dashboard into an audible live choir. Make this reconstruction recordable and downloadable as maximally compressed WEBM audio, with an animated visualization and JSONL measurements.

Handle noise, harmonics, octave errors, latency, missing microphone permission and muted participants gracefully. Test with synthetic pitches, noise and 300 simulated clients (see human-pixels/ for what presenter needs). Do not label synthesized audio as recordings of people's actual voices.

--- <!-- steering -->

Avoid the phone's own tone leaking into the signal sent. Maybe fade it after a bit; avoid sustained perfect matches if the tone is audible; ... think about the most robust way to avoid this.

---

The "Hear note" is too soft. Make it louder. Play it for as long as the hear note button is pressed and fade a second after release.
The default tempo of the song is too fast. Halve it by default. I'll increase later if required.
When the song is playing, play the "Hear note" when the note changes, briefly, maybe for 0.5 seconds.

---

Include "Happy Birthday" as the first song. Include the modern version of "Twinkle Twinkle Little Star" as the second, and "Row Row Row Your Boat" as the third, "Mary Had a Little Lamb" as the fourth. Drop the rest.
When I click on "Pause" the song should pause as well.
Reduce the release fade duration to 0, i.e. releasing the "Hear note" button should stop the sound immediately.
During a song, play the note only for 0.25 seconds.

---

I take back what I said. Play the note for 0.25s every time the note changes - not just in the song.

<!-- claude --resume e59031b2-a8a2-4d0e-9825-0bf29fca6183 -->

## Human pixels, 23 Oct 2026

<!--
cd ~/code/mobile-games/
claude --model opus --effort medium
-->
<!-- Source: https://chatgpt.com/c/6adac7a9-0544-83ec-9747-a30ea1c9e3dd -->

Add **Human Pixels** at human-pixels.html - a collaborative handwriting game.

The presenter has a grid of canvases and as each participant joins, they are assigned the next position.
Each participant is assigned one letter based on a paragraph. "AI IS A TEAM SPORT. WORK WITH EACH OTHER." (Extend this to a 300-letter paragraph with short, simple words.)
As people join, they are assigned the next letter. Automatically add spaced and punctionation in the presenter view - don't assign them to participants.

Everyone sees their assigned letter with a faint guide and traces it by tilting their phone, holding a large button to draw and releasing to reposition.
See `~/code/tds-network-games/` - specifically AI Ink - for a working example. This works quite well, so use this as the basis.

Use relative tilt calibration, smoothing and clear cursor feedback. Reuse the Air Ink interaction where appropriate.

On the presenter screen, show everyone's strokes live. They should be able to see the words forming as they draw.
This will gradually reveal the complete sentence as participation grows.
If a participant drops off, re-assign their letter to the next participant who joins. If a participant joins late, they should be assigned the next available letter.
Allow the presenter to toggle any canvas between the participant's strokes vs the actual letter (drawn a bit faintly) in case participants drop off and cannot rejoin or the drawing is too bad.

Add animated replay, downloadable SVG/PNG artwork and optional anonymous JSONL motion-trace export for future ML experiments.

Make it work with 3, 30 or 300 participants.
Simulate late joins, missing sensors, disconnects, rejoins, and unreadable drawings. Verify the final sentence remains legible.

---

A few changes:

As a presenter, after I simulate 300 people, how do I get back to the view where I only have as many canvases as real people?

As a user, when I join:

- The header occupies too much space. The "Human Pixels" navbar is fine, but the "A" or the letter below it occupies too much space. Since the letter is anyway visible on the canvas, maybe we can delete that entire box? Other indicators (like letter 1/300, 1 person writing) could be in the header navbar or footer.
- The "Optional: also share..." is too verbose. Shorten to 1-2 lines, not the 4 lines it has now.
- Allow me to toggle between drawing by finger or by tilt at any time, rather than having to choose up-front. Prefer tilt.

Since there are multiple files, let's move this into `human-pixels/{index.html,human-pixels.js,README.md}`.
Similarly, move pendulum-gravity.html to pendulum-gravity/index.html and tidel-garden.html to tidel-garden/index.html.

--- <!-- steering -->

Include a close icon for the notifications near the bottom.

---

Ensure that the footer (showing the tilt, etc.) never takes up more than 1 line. Else it can change the screen layout, causing a jump.
Also, nudge the user to recenter first.
Drop the notification that appears when I switch between tilt and finger.

---

Drop the notification after recenter (Center Set), etc.
"Hold the phone comfortably..." is too prominent. Drop it. The "Recenter" button highlighting is enough.

<!-- claude --resume 8e3c68f7-f9a9-4f6f-b4de-5ae86130d4ae -->
