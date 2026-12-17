<div align="center">

# 🎹 Piano<sub>man</sub>

### Learn to read music by *playing* it.

A browser game that turns your real digital piano into a game controller and teaches you to sight-read, keep time, play by ear, and learn real songs, one small win at a time.

**Plug in a keyboard → press Start → play.**

![Free Play: chords named as you play them](docs/screenshots/freeplay.png)

</div>

---

## 📖 Contents

- [What is this?](#-what-is-this)
- [Why it's worth your practice time](#-why-its-worth-your-practice-time)
- [A tour of the app](#-a-tour-of-the-app)
- [Getting started](#-getting-started)
- [Playing without a piano](#%EF%B8%8F-playing-without-a-piano)
- [Under the hood](#-under-the-hood)
- [Credits](#-credits)

---

## 🎯 What is this?

Pianoman is a practice coach for **adult beginners** who own a digital keyboard but get stuck at the same place everyone does: *reading the notes.*

You connect your keyboard over USB, open the app in Chrome, and every key you press goes straight into the game. Pianoman listens to **which** note you played, **when** you played it, and **how hard** you pressed. It uses that to:

- 🎼 show you sheet music and wait for you (or keep the beat) while you play it
- ✅ tell you right away what was right, early, late, or wrong
- 📈 track the notes you keep missing and give you more of those
- 🗓️ build a short daily plan so you always know what to practise next

No account, no server, no subscription. It runs locally in your browser and saves progress on your machine.

---

## 💡 Why it's worth your practice time

| | |
|---|---|
| 🎹 **It uses your real piano** | You're building real finger habits on real keys, not tapping a phone screen. Velocity-sensitive keys mean it can even coach *loud vs. soft*. |
| ⚡ **Instant feedback** | Every note is judged the moment you play it. You never practise a mistake for a week before a teacher catches it. |
| 🧠 **It adapts to you** | Notes you miss or play slowly come up more often. Your practice time goes where you're weak, not where you're comfortable. |
| 🪜 **Small, earned steps** | Levels unlock with stars (2★ to move on), so the next step is always just a little harder than the last. |
| 🗓️ **A plan, not a menu** | The **Today** tab builds a ~30-minute session (warm-up → ear & rhythm → sight-reading → repair) so you don't waste time deciding what to do. |
| 🎧 **Hear yourself back** | Hit **● Rec** on any screen and play it back. Uneven rhythm and muddy balance are obvious when you listen, but hard to notice while you're playing. |
| 🧩 **It covers all of musicianship** | Reading, rhythm, ear, touch and real repertoire, each in its own tab and all working together. |
| 🔒 **Private & offline-friendly** | Everything stays in your browser's storage. Nothing is uploaded anywhere. |

---

## 🗺️ A tour of the app

### 🏠 Today: your practice plan
Your daily dashboard: minutes practised vs. your goal, streak, timing accuracy, clean first reads, and a heat map of **which notes you know**. Brand-new players get a guided *first lesson*.

![Today tab](docs/screenshots/today.png)

---

### 🎵 Notes: find it on the staff
Read a note, find it on the keyboard. The music **waits for you**, so there's no pressure. Ten levels go from *Middle C Position* through bass clef, ledger lines, sharps & flats, key signatures, and both hands together. A **Find the Octave** track drills landmark notes across the whole keyboard.

![Notes tab](docs/screenshots/notes.png)

---

### 👀 Sight-read: keep going no matter what
Fresh music you've never seen. You get a short look-over, a count-in, and then the music **doesn't stop**. A missed note is fine; stopping isn't. You're scored bar by bar on pitch, rhythm and stops, and you move up after three clean reads on two different days.

![Sight-read tab](docs/screenshots/sightread.png)

---

### 🥁 Rhythm: tap in time
A metronome counts you in and every tap is judged **early, on time, or late**. It works from quarter notes up through syncopation, 3/4, sixteenths and 6/8. A one-minute **calibration** measures your setup's audio delay so the judging is fair.

![Rhythm tab](docs/screenshots/rhythm.png)

---

### 👂 Ear: hear it, play it back
Hear a short phrase, echo it on the keys. Phrases get longer as you succeed. **Echo a song** teaches a real tune phrase by phrase, then plays your phrases back together.

![Ear tab](docs/screenshots/ear.png)

---

### ✋ Touch: make it musical
Music is more than the right notes. These exercises use your keyboard's touch sensitivity to coach **soft/loud, crescendo, diminuendo, staccato, legato**, melody-over-accompaniment balance, and phrase shaping.

![Touch tab](docs/screenshots/touch.png)

---

### 🎶 Songs: learn real pieces
A library of public-domain pieces from *Twinkle Twinkle* to *Für Elise*, Satie and Clementi. You can also **open your own MIDI file**.

![Song library](docs/screenshots/songs.png)

**Watch it play.** Notes fall onto the keys they belong to (cyan = right hand, pink = left hand), with speed control, looping and per-hand mute.

![Falling notes](docs/screenshots/watch.png)

**Then practise it from the sheet music.** Choose right hand, left hand or both, and let the computer play the other hand. Turn on fingering numbers, pick an easier arrangement, or transpose. Practice modes: **Listen → First read → Repair** (a trouble-spot coach: isolate → widen → reconnect) **→ Performance** (a tempo ladder 60 → 80 → 100%).

![Sheet music practice](docs/screenshots/sheet.png)

---

### 🎹 Free Play: just play
Noodle around and the app names every chord you play (*C major · root position*). Turn on **Chord mode** and it adds a matching bass part under your chords.

*(Screenshot at the top of this page.)*

---

## 🚀 Getting started

### What you need

- **Google Chrome** (or another Chromium browser). Pianoman uses the Web MIDI API, which Firefox and Safari don't fully support.
- **Node.js 20+** and npm
- *(Optional but recommended)* a **USB-MIDI keyboard**. Any class-compliant keyboard works. It was built and tested on a 61-key Casio (CTK-3500 family), and the on-screen keyboard covers C2–C7.

### Run it

```bash
# 1. clone
git clone https://github.com/zjs81/pianoman.git
cd pianoman

# 2. install
npm install

# 3. start the dev server
npm run dev
```

Then open **http://localhost:5173** in Chrome.

1. 🔌 Plug your keyboard in over USB (before or after, both work: hot-plug is supported).
2. ▶️ Press **Start**. This unlocks audio and loads the piano samples.
3. ✅ When Chrome asks to use **MIDI devices**, click **Allow**.
4. 🎉 The pill in the top bar shows your keyboard's name. Start playing.

> **Hearing double?** If your keyboard's own speakers and your PC both make sound, open ⚙ **Settings → Sound for the Casio's keys** and pick **Casio only**. The app's own playback (songs, ear phrases, recordings) still comes through the PC.

### Other commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server with hot reload |
| `npm run build` | Type-check and build a production bundle into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm test` | Run the Vitest test suite |

---

## ⌨️ Playing without a piano

No keyboard handy? Your computer keyboard is laid out like a piano:

```
  W E   T Y U   O P        ← black keys
 A S D F G H J K L ;       ← white keys  (A = C)
```

| Key | Action |
|---|---|
| `A` … `;` | White keys, starting on C |
| `W E T Y U O P` | Black keys |
| `Z` / `X` | Octave down / up |
| `Space` | Sustain pedal |

You can also just click the on-screen keys.

---

## 🛠️ Under the hood

| Concern | Tech |
|---|---|
| App | **React 19** + **TypeScript**, built with **Vite** |
| Piano input | **Web MIDI API**, no drivers needed for class-compliant keyboards |
| Sheet music | **VexFlow**, notation generated in code |
| Sound | **Tone.js** sampler + the Salamander Grand Piano, low-latency, zero look-ahead |
| MIDI files | **@tonejs/midi** |
| Visual effects | **PixiJS** (WebGL) particles and glows |
| Storage | `localStorage`, no backend |
| Tests | **Vitest** |

Every input (USB keyboard, computer keys, on-screen clicks, and the app's own playback) flows through one **note bus**. Each mode just supplies the notes it expects and a clock; the shared judge does the rest.

```
src/
├── midi/      Web MIDI connection, hot-plug, computer-keyboard fallback, the note bus
├── audio/     piano sampler, recorder / playback, metronome
├── music/     pitch & notation model, exercise generators
├── engine/    clock, judge (hit / miss / early / late), scoring
├── render/    staff, falling notes, on-screen keyboard
├── modes/     one screen per tab: Today, Notes, Sight-read, Rhythm, Ear, Touch, Songs…
├── songs/     bundled song library + MIDI import
├── state/     settings, progress, streaks, navigation
└── fx/        particles and visual effects
```

---

## 🙏 Credits

- 🎹 Piano sound: **[Salamander Grand Piano](https://archive.org/details/SalamanderGrandPianoV3)** by Alexander Holm (CC-BY)
- 🎼 Notation: **[VexFlow](https://www.vexflow.com/)**
- 🔊 Audio: **[Tone.js](https://tonejs.github.io/)**
- ✨ Effects: **[PixiJS](https://pixijs.com/)**
- 🎶 All bundled songs are public-domain compositions

<div align="center">

**Now go play something.** 🎶

</div>
