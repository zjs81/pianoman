import { Midi } from '@tonejs/midi';
import type { Hand, Song, SongNote } from './types';

/** True if the bytes start like a Standard MIDI File ("MThd"), whatever the file is called. */
export function isMidiData(data: ArrayBuffer): boolean {
  const b = new Uint8Array(data, 0, Math.min(4, data.byteLength));
  return b.length === 4 && b[0] === 0x4d && b[1] === 0x54 && b[2] === 0x68 && b[3] === 0x64;
}

/** "Golden_Hour_–_JVKE_(Updated_Ver_).mid" -> "Golden Hour – JVKE (Updated Ver)" */
export function titleFromFileName(name: string): string {
  return name
    .replace(/\.(midi?|kar)$/i, '')
    .replace(/_/g, ' ')
    .replace(/\s+\)/g, ')')
    .replace(/\(\s+/g, '(')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Turn a .mid file into a Song.
 * Hands: if the file has exactly two piano tracks, the higher one is the right hand;
 * otherwise notes are split at middle C. Drums (channel 10) are dropped.
 * Notes outside the 61-key range are moved by octaves so they fit.
 */
export function songFromMidi(data: ArrayBuffer, fileName: string): Song {
  if (!isMidiData(data)) throw new Error("this isn't a MIDI file.");
  const midi = new Midi(data);
  const ppq = midi.header.ppq || 480;
  const tracks = midi.tracks.filter((t) => t.notes.length > 0 && t.channel !== 9);
  if (tracks.length === 0) throw new Error('No notes found in this MIDI file.');

  const avg = (t: (typeof tracks)[number]) => t.notes.reduce((a, n) => a + n.midi, 0) / t.notes.length;
  let handOf: (trackIdx: number, midiNote: number) => Hand;
  if (tracks.length === 2) {
    const rightIdx = avg(tracks[0]) >= avg(tracks[1]) ? 0 : 1;
    handOf = (ti) => (ti === rightIdx ? 'R' : 'L');
  } else {
    handOf = (_, m) => (m >= 60 ? 'R' : 'L');
  }

  const notes: SongNote[] = [];
  tracks.forEach((t, ti) => {
    for (const n of t.notes) {
      let m = n.midi;
      while (m < 36) m += 12;
      while (m > 96) m -= 12;
      notes.push({
        midi: m,
        time: n.ticks / ppq,
        dur: Math.max(0.05, n.durationTicks / ppq),
        hand: handOf(ti, n.midi),
        vel: n.velocity,
      });
    }
  });
  notes.sort((a, b) => a.time - b.time || a.midi - b.midi);

  // Meter: use the time signature that covers most of the song. A short pickup at the start is
  // padded so it ends bar 1; an odd-length bar later on is padded with rest so later bars line up.
  const end = notes.reduce((m, n) => Math.max(m, n.time + n.dur), 0);
  const plan = planMeter(midi.header.timeSignatures.map((t) => ({ beat: t.ticks / ppq, ts: t.timeSignature as [number, number] })), end);
  const ts = plan.ts;
  const beatsPerBar = plan.beatsPerBar;
  const remap = (b: number) => b + plan.inserts.reduce((a, x) => a + (b >= x.at - 1e-6 ? x.pad : 0), 0);
  for (const n of notes) n.time = remap(n.time);

  // Shift so the music starts at the first bar line before the first note.
  const first = notes[0].time;
  const shift = Math.floor(first / beatsPerBar) * beatsPerBar;
  if (shift > 0) for (const n of notes) n.time -= shift;

  // tempo changes (in beats, moved like the notes)
  const tempos = midi.header.tempos
    .map((t) => ({ beat: Math.max(0, remap(t.ticks / ppq) - shift), bpm: t.bpm }))
    .sort((a, b) => a.beat - b.beat)
    .filter((t, i, arr) => i === arr.length - 1 || arr[i + 1].beat > t.beat); // last one wins at the same beat
  if (tempos.length === 0 || tempos[0].beat > 0) tempos.unshift({ beat: 0, bpm: tempos[0]?.bpm ?? 120 });

  return {
    id: `import:${fileName}:${notes.length}`,
    title: titleFromFileName(fileName),
    composer: 'Imported MIDI',
    bpm: Math.round(tempos[0].bpm),
    tempos: tempos.length > 1 ? tempos : undefined,
    beatsPerBar,
    timeSig: [ts[0], ts[1]],
    difficulty: 2,
    notes,
    source: fileName,
  };
}

/**
 * Pick one meter for the whole song (the one covering the most beats) and work out where to pad
 * so bar lines stay in the right places: a pickup (anacrusis) is padded at the start so it falls
 * at the end of bar 1; an odd-length passage later is padded with rest at its end.
 */
export function planMeter(sigs: { beat: number; ts: [number, number] }[], endBeat: number) {
  const list = sigs.length ? [...sigs].sort((a, b) => a.beat - b.beat) : [{ beat: 0, ts: [4, 4] as [number, number] }];
  if (list[0].beat > 0) list.unshift({ beat: 0, ts: list[0].ts });
  const segs = list.map((s, i) => ({ ...s, len: Math.max(0, (list[i + 1]?.beat ?? Math.max(endBeat, s.beat)) - s.beat) }));
  const cover = new Map<string, { ts: [number, number]; beats: number }>();
  for (const s of segs) {
    const k = s.ts.join('/');
    cover.set(k, { ts: s.ts, beats: (cover.get(k)?.beats ?? 0) + s.len });
  }
  const best = [...cover.values()].sort((a, b) => b.beats - a.beats)[0];
  const ts = best.ts;
  const L = (ts[0] * 4) / ts[1];
  const inserts: { at: number; pad: number }[] = [];
  segs.forEach((s, i) => {
    const last = i === segs.length - 1;
    const rem = s.len % L;
    if (last || rem < 1e-6 || L - rem < 1e-6) return;
    const pad = L - rem;
    // first segment shorter than a bar = pickup: pad before it; otherwise pad after the segment
    if (i === 0) inserts.push({ at: 0, pad });
    else inserts.push({ at: s.beat + s.len, pad });
  });
  return { ts, beatsPerBar: L, inserts };
}

// ---- saved imports (kept in localStorage so they survive reloads) ----
// The original file is stored too, and re-read with the current importer on every load,
// so improvements to importing (meters, hands…) apply to songs saved earlier.

const KEY = 'pianoman.importedSongs';

interface Stored {
  song: Song;
  raw?: string; // base64 of the original MIDI file
}

function toB64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(b64: string): ArrayBuffer {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes.buffer;
}

function readStored(): Stored[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as (Stored | Song)[];
    return list.map((e) => ('song' in e ? e : { song: e })); // older format: bare songs
  } catch {
    return [];
  }
}

export function loadImported(): Song[] {
  return readStored().map((e) => {
    if (!e.raw) return e.song;
    try {
      return songFromMidi(fromB64(e.raw), e.song.source ?? e.song.title);
    } catch {
      return e.song;
    }
  });
}

export function saveImported(song: Song, raw?: ArrayBuffer): void {
  const entry: Stored = { song, raw: raw ? toB64(raw) : undefined };
  const list = [entry, ...readStored().filter((e) => e.song.id !== song.id && e.song.source !== song.source)].slice(0, 20);
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // storage full: keep it for this session only
  }
}

export function removeImported(id: string): void {
  const list = readStored().filter((e) => e.song.id !== id);
  localStorage.setItem(KEY, JSON.stringify(list));
}
