# Pianoman: plan

A Chrome web game that teaches you to read sheet music by playing it on your Casio over USB-MIDI.

**Target player:** a beginner reader.
**Hardware:** Casio "CASIO USB-MIDI" (USB ID 07cf:6803, CTK-3500 family), 61 keys = MIDI notes 36–96 (C2–C7). Check this on the first run.
**v1 modes:** scrolling sight-reading, rhythm training, play real songs.

---

## 1. Tech stack

| Concern | Choice | Why |
|---|---|---|
| Build | Vite + TypeScript + React | Fast dev server on `localhost` (Web MIDI needs a secure context, and localhost counts) |
| MIDI input | Web MIDI API (`navigator.requestMIDIAccess`) | Built into Chrome. The Casio is class-compliant, so no drivers |
| Notation rendering | **VexFlow** | Draws staves and notes we generate in code (sight-reading, rhythm) |
| Song sheet music | **OpenSheetMusicDisplay** (OSMD) | Renders MusicXML files properly, with a cursor API |
| MIDI file parsing | `@tonejs/midi` | Reads `.mid` files for song mode |
| Audio | **Tone.js** `Sampler` + Salamander Grand Piano samples (CC-BY, stored locally in `public/samples/`) | Real piano sound through the PC speakers for every note you play, plus metronome clicks and song previews |
| Visual FX | **PixiJS** (WebGL) layer over the staff/keyboard, plus CSS animations | Particles, glows and the light-trail effects in §4b without slowing down the notation |
| Storage | `localStorage` / IndexedDB | Progress, settings, imported songs. No backend |
| Tests | Vitest | Unit tests for the note judge, timing windows and generators |

---

## 2. Architecture

```
src/
  midi/        MidiService: connect, device picker, hot-plug, noteOn/noteOff events
               (velocity-0 noteOn = noteOff, which Casios commonly send), timestamps
               on the performance.now() clock.
               QwertyFallback: play with the computer keyboard when the piano is unplugged.
  music/       Core model: Pitch (midi <-> name <-> staff position), Note, Measure,
               KeySignature, TimeSignature, Exercise.
               generators/: random note exercises by level, rhythm patterns.
  engine/      GameClock (tempo, beats <-> ms), Judge (expected vs played -> hit/miss/early/late),
               WaitMode vs TempoMode drivers, ScoreKeeper (accuracy, streak, XP).
  render/      StaffView (VexFlow, scrolling, colouring notes green/red),
               SongView (OSMD + cursor), PianoKeyboard (on-screen 61-key keyboard
               that lights up for what you play and what to play next).
  modes/       SightReading, Rhythm, Songs: each is a screen built from engine + render.
  progress/    Per-note stats (which notes you miss / are slow on), level unlocks, daily streak.
  content/     Bundled public-domain songs as MusicXML (Ode to Joy, Twinkle, Minuet in G, ...).
```

Key rule: **every mode goes through the same `Judge`**. A mode only supplies a stream of expected notes and a clock (wait or tempo).

---

## 3. Game modes

### 3a. Scrolling sight-reading (the core loop)
- Generated sheet music scrolls past a "play line". You play each note on the Casio.
- **Wait mode** (default for beginners): the music stops until you hit the right note. It scores accuracy and reaction time.
- **Tempo mode** (unlocked later): the music keeps moving at a BPM and gets judged on time.
- **Hints that fade out:** at first each note shows its letter name and the on-screen keyboard highlights the key. At higher levels the hints switch off, and you can toggle them manually.
- **Adaptive:** the generator weights the notes you miss or play slowly most often, so practice goes where you're weak.

**Before each level (first time):** a "How to play" card shows hand position on a keyboard diagram (finger numbers, right hand cyan / left hand pink) with step-by-step instructions, then a demo plays the exercise from start to finish. After that it's your turn. Both stay available from the level's top bar ("How to play", "Demo").

**Beginner curriculum (levels):**
1. Middle C position, treble: C4–G4
2. Treble C4–C5
3. Bass, C3–C4 (middle C position, left hand)
4. Grand staff: both clefs, one note at a time
5. Ledger lines (A3–E4 between the staves, plus above and below)
6. Wider range: the full staff in both clefs
7. Simple intervals (2nds, 3rds) and two-note chords
8. Accidentals and easy key signatures (G, F)
9. Two hands at once (melody plus bass notes)

You pass a level at ≥90% accuracy with an average reaction time under a target that drops level by level. All notes are clamped to the keyboard's 36–96 range.

### 3b. Rhythm training: built
- **Rhythm tab:** 8 levels (quarters/halves → rests → eighths → dotted → syncopation → 3/4 → sixteenths → 6/8). A one-bar count-in, a metronome on the audio clock, scrolling notation, every tap judged perfect/good/OK/missed and early/late, adjustable tempo, Listen first, and one-time latency calibration.
- **Song practice "In time":** the music moves at tempo, the other hand plays along, and each note is judged with a summary (rushing/dragging).

### 3b-old. Rhythm training (original notes)
- Metronome count-in (1 bar), then a rhythm on a one-line staff. You hit **any key** (or one target key) on each note.
- Judged by timing: **Perfect** ±40 ms, **Good** ±90 ms, **Miss** otherwise, with an early/late indicator.
- Progression: quarters/halves → wholes and rests → eighths → dotted notes → ties/syncopation. Then 3/4 time.
- **Latency calibration** on first use: tap along to clicks and store the average offset (USB + audio latency on Linux varies).

### 3c. Song Player (watch it play): built
- Built-in public-domain songs plus any `.mid` file (Open button or drag and drop). Imports are remembered.
- Falling notes drop onto the virtual keyboard: cyan = right hand, pink = left hand. Bar numbers and note names are drawn on the bars.
- The song plays through the PC speakers and lights the keys. Controls: play/pause (Space), seek, ←/→ by bar, speed 25–150%, hear left/right hand, loop, zoom (+/−).
- This is the base for 3d: the same song data and waterfall get a "you play it" mode.

### 3d. Sheet music + practice for any song: built
- Any song (built-in or imported MIDI) converts to a grand staff. Notes are snapped to 16ths, split into bars, tied across bar lines and beamed. The key is detected and accidentals spelled for it, and the lower staff switches to treble clef while the left hand plays high.
- **Listen:** the song plays and the music scrolls under a cursor.
- **Practice:** wait-for-me, with right / left / both hands. The app can play the other hand for you. Keys can be highlighted, and you can loop a range of bars.
- Limits: one voice per staff (held notes under a moving line get shortened), no triplets.

### 3e. Song versions, fingering and chords: built
- **Version menu** for any song: Middle C (transposed to C, right hand C4–C5 melody, left hand one held note per bar in C3–B3, so the hands never move) / Easy (1 note per hand) / Comfortable (max a 6th per hand, octave doublings dropped first) / Octave stretch / As written.
- **Suggested fingering** (Viterbi over hand positions): finger numbers in the music and on the keys, plus a band over the keyboard showing where each hand rests.
- **Chord Trainer**: chords detected from any song/MIDI (per bar or half bar, template matching, inversions as slash chords), with a Simple chords option that reduces to triads. Modes: Learn (picture and fingering), Quiz (name only), and Play along (you play the chords, the app plays the melody).

### 3f. Find the Octave track: built
- The C Ladder, Landmark Notes, and Octave Jumps levels, with a staff-to-keyboard landmark picture. Wrong notes say the exact note and octave you played, and which way to go.

### 3g. Play real songs (remaining ideas)
- Bundled public-domain songs, plus import of your own **MusicXML** (best, since it has real notation) or **MIDI** files.
- **Wait-for-me mode:** the cursor advances only when you play the right note(s), so you can learn at your own speed.
- Practice tools: right hand / left hand / both, loop a range of bars, tempo slider (50–100%), "listen first" preview.
- Honest limitation: MIDI files don't carry notation, so converting them to sheet music gets messy. For `.mid` imports we'll quantize and show a simplified staff (or a piano-roll fallback). MusicXML is the recommended format (MuseScore exports it, and free scores are easy to find).

---

## 4. Shared UI
- **Connect screen:** pick the MIDI device, auto-reconnect on hot-plug, and a "press any key" test that confirms the range (lowest/highest key).

### 4a. Virtual keyboard (always visible)
- A full 61-key keyboard (C2–C7) along the bottom of every screen, matching the Casio layout, so you can glance at it instead of your hands.
- Keys press down and glow when you play them on the Casio. You can also play it with the mouse/touch or the computer keyboard (QWERTY fallback).
- Colour coding: **next note to play** pulses blue, **correct** flashes green, **wrong** flashes red, and the right key is shown when you miss.
- Note-name labels (C, D, E…) on keys, with a toggle. Middle C is marked. Left and right hand get different colours in song mode.
- A line connects the note on the staff to its key while hints are on, the fastest way to learn which note is which key.

### 4b. Visuals
- **Look:** a dark stage theme (deep navy/black) with neon accents. The staff is drawn bright on dark, and fonts are clean.
- **Hit effects:** a burst of particles from the key and the staff note on each correct note. Particle colour follows pitch (low notes warm, high notes cool).
- **Light trails:** glowing columns rise from the keys while they're held (a visualizer-style effect), and they also show as a "notes falling toward the keyboard" preview in song mode.
- **Combo meter:** the streak counter grows and changes colour as your combo climbs (×10, ×25, ×50), with screen-edge glow at high combos.
- **Misses:** a short shake and red flash on the note. No harsh sound.
- **Level up / results:** animated star rating (1–3 stars), XP bar filling, a confetti burst for new levels.
- **Background:** a subtle animated gradient/particle field that reacts softly to what you play.
- A "reduced motion" setting turns the effects down.

### 4c. Sound through the speakers
- Every note you play on the Casio (or the virtual keyboard) plays a sampled grand piano through the PC speakers, with velocity → volume. The user has no sustain pedal, so there is an on-screen **Sustain** toggle (also on the Space bar). A pedal (CC64) would still work if one is added later.
- **Sound source setting:** `PC speakers` / `Casio only` / `Both`. Use PC speakers with the Casio's volume turned down, or turn off **Local Control** on the Casio, to avoid hearing every note twice.
- Extra sounds: metronome clicks, a "listen first" preview of exercises and songs, a soft chime on level up.
- Volume sliders for piano, metronome and effects.
- **Results screen:** accuracy, streak, slowest notes, XP earned.
- **Stats page:** a per-note heatmap on the staff (which notes you know vs. struggle with), plus practice time per day.

---

## 5. Build phases

| Phase | Deliverable | Done when |
|---|---|---|
| **P0: Plumbing** ✅ | Vite app, MidiService, connect screen, the full virtual keyboard, piano samples playing through the speakers, dark theme, basic glow/particle effects, QWERTY fallback | Pressing keys on the Casio lights the virtual keys, plays piano through the speakers and sparkles |
| **P1: First playable** ✅ | VexFlow staff, sight-reading wait mode, Level 1 (C4–G4 treble), hit/miss colouring, score | You can play a 20-note round and see your accuracy |
| **P2: Curriculum** ✅ | Levels 1–10 (added Hands Together), bass and grand staff, adaptive weighting, progress saved, level unlocks | Progress survives a reload, and weak notes come up more often |
| **P3: Rhythm** ✅ | Metronome, rhythm generator, timing judge, latency calibration, tempo mode for sight-reading | Timing judgments feel right after calibration |
| **P4: Songs** ✅ | Song Player (falling notes), MIDI import, MIDI → sheet music, Listen and wait-for-me Practice with hands, accompaniment and bar loops. Possible later: MusicXML import, tempo-mode play-along | Ode to Joy is playable with hands separate and together |
| **P5: Polish** (mostly ✅: Today tab with daily plan, streak, goal, practice-time chart, note-mastery map; fading hints) | Stats page, streaks/XP, combo meter, level-up/results animations, reactive background, settings | Feels like a game, not a tool |

Unit tests with Vitest cover the Judge, the pitch to staff-position mapping and the generators from P1 onward.

---

## 6. Risks and notes
- **Chrome only:** Firefox's Web MIDI support is limited and Safari has none. That's fine for this.
- **Linux timing:** MIDI events go through ALSA/PipeWire, with small and variable latency. The calibration step handles it.
- **Casio quirks:** note-off may arrive as a noteOn with velocity 0. Sustain pedal (CC64) is ignored for judging.
- **61 keys:** all content stays within C2–C7. Imported songs outside that range get a warning, and the out-of-range notes can be transposed by an octave.

## Research build-out (Dec 2026)

Based on `adult_piano_research_reviewed.md`:
- **Today** follows a ~30-minute template: cold check → warm-up 3 → ear & rhythm 5 → sight-read 7 → repair 12 → quick log. Saturday = reading test + recorded performance; Sunday = light. Short-session switch. Day-one lesson (echo Ode to Joy, first notes, held bass). Tiles: cold-check accuracy, clean first reads, ear best, hint-free share, comfort.
- **Sight-read** tab: fresh passages, 20–30 s preview, 2-bar count-in, no stopping, no hints; bar-by-bar pitch/rhythm/stops. Move up after 3 clean reads (≥7/8 bars both, 0 stops) on 2 days. Old levels renamed **Notes**.
- **Ear** tab: echo phrases that grow as you succeed; 7-second animated auto-advance.
- **Touch** tab: soft/loud, crescendo, diminuendo, balance, legato, staccato, phrase shaping (uses key velocity).
- **Songs**: open on sheet music; modes First read / Repair (trouble-spot coach: isolate → widen → reconnect) / Performance (tempo ladder 60→80→100%); cold checks; transpose ±6.
- ● Rec / 🎧 playback in the top bar; break reminder after 25 min; 8 more public-domain songs.
