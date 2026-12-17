import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { activeFx } from '../fx/fxStage';
import { playback, secondsAt } from '../player/playback';
import { Waterfall } from '../player/Waterfall';
import { ChordTrainer } from './ChordTrainer';
import { SongSheet } from './SongSheet';
import { consumeNav, useNav } from '../state/nav';
import { SONGS } from '../songs/library';
import { loadImported, removeImported, saveImported, songFromMidi } from '../songs/midiImport';
import type { Song } from '../songs/types';
import './player.css';

type View = 'falling' | 'sheet' | 'chords';

const usePlayback = () => useSyncExternalStore(playback.subscribe, playback.getState);

const DIFF = ['', 'Beginner', 'Easy', 'Intermediate'];

function fmtTime(sec: number) {
  sec = Math.max(0, sec);
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
}

/** Accepts any file name: MIDI files are recognised by their contents. Saves it to the list. */
async function readMidiFile(file: File): Promise<Song> {
  const buf = await file.arrayBuffer();
  const song = songFromMidi(buf, file.name);
  saveImported(song, buf);
  return song;
}

// ---------------------------------------------------------------- library

function Library({ onPick }: { onPick: (s: Song, view?: View) => void }) {
  const [imported, setImported] = useState<Song[]>(loadImported);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const importFile = async (file: File) => {
    try {
      const song = await readMidiFile(file);
      setError(null);
      onPick(song);
    } catch (e) {
      setError(`Couldn't read ${file.name}: ${(e as Error).message}`);
    }
  };

  const card = (s: Song, removable = false) => {
    const bars = Math.ceil(s.notes.reduce((m, n) => Math.max(m, n.time + n.dur), 0) / s.beatsPerBar);
    return (
      <div key={s.id} className="song-card" role="button" tabIndex={0} onClick={() => onPick(s, 'sheet')} onKeyDown={(e) => e.key === 'Enter' && onPick(s, 'sheet')}>
        <div className="sc-head">
          <div className="sc-play" title="Open the sheet music">🎼</div>
          <div className="sc-body">
            <div className="sc-title" title={s.title}>{s.title}</div>
            <div className="sc-meta">
              {s.composer} · {bars} bars · {s.bpm} bpm
            </div>
          </div>
          {removable ? (
            <button
              className="sc-remove"
              title="Remove from list"
              onClick={(e) => {
                e.stopPropagation();
                removeImported(s.id);
                setImported((songs) => songs.filter((song) => song.id !== s.id));
              }}
            >
              ✕
            </button>
          ) : (
            <span className={`sc-diff d${s.difficulty}`}>{DIFF[s.difficulty]}</span>
          )}
        </div>
        <div className="sc-actions">
          <button
            className="sc-sheet"
            title="Falling notes: watch and listen"
            onClick={(e) => {
              e.stopPropagation();
              onPick(s, 'falling');
            }}
          >
            ▶ Watch it play
          </button>
          <button
            className="sc-sheet"
            title="Learn the chords in this song"
            onClick={(e) => {
              e.stopPropagation();
              onPick(s, 'chords');
            }}
          >
            🎹 Chords
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="library">
      <div className="lib-head">
        <div>
          <h1>Song Player</h1>
          <p className="sub">Watch songs play on the keyboard. Notes fall onto the keys they belong to: cyan = right hand, pink = left hand.</p>
        </div>
        <button className="primary-btn" onClick={() => fileRef.current?.click()}>
          Open MIDI file…
        </button>
        <input
          ref={fileRef}
          type="file"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) importFile(f);
            e.target.value = '';
          }}
        />
      </div>
      {error && <div className="lib-error">{error}</div>}
      <div className="song-list">{SONGS.map((s) => card(s))}</div>
      {imported.length > 0 && (
        <>
          <h2>Your MIDI files</h2>
          <div className="song-list">{imported.map((s) => card(s, true))}</div>
        </>
      )}
      <p className="drop-hint">Tip: drag a MIDI file anywhere onto this window to open it. Files without a .mid ending work too.</p>
    </div>
  );
}

// ---------------------------------------------------------------- transport

function Transport({ onBack, onSheet, onChords }: { onBack: () => void; onSheet: () => void; onChords: () => void }) {
  const st = usePlayback();
  const song = st.song!;
  const len = playback.songLength;
  const bar = Math.max(1, Math.min(Math.floor(st.pos / song.beatsPerBar) + 1, len / song.beatsPerBar));

  return (
    <div className="transport">
      <button className="ghost-btn" onClick={onBack}>← Songs</button>
      <div className="tp-title">
        <b>{song.title}</b>
        <span>{song.composer}</span>
      </div>

      <button className={`tp-play${st.playing ? ' on' : ''}`} onClick={() => playback.toggle()} title="Play / pause (Space)">
        {st.playing ? '❚❚' : '▶'}
      </button>
      <button className="ghost-btn" onClick={() => playback.seek(-song.beatsPerBar)} title="Back to start (Home)">⏮</button>

      <div className="tp-seek">
        <input
          type="range"
          min={0}
          max={len}
          step={song.beatsPerBar / 4}
          value={Math.max(0, st.pos)}
          onChange={(e) => playback.seek(+e.target.value)}
        />
        <div className="tp-time">
          Bar {bar} / {len / song.beatsPerBar} · {fmtTime(secondsAt(song, Math.max(0, st.pos)) / st.speed)} / {fmtTime(secondsAt(song, len) / st.speed)}
        </div>
      </div>

      <label className="tp-speed" title="Playback speed">
        <span>Speed {Math.round(st.speed * 100)}%</span>
        <input type="range" min={0.25} max={1.5} step={0.05} value={st.speed} onChange={(e) => playback.setSpeed(+e.target.value)} />
      </label>

      <button className="ghost-btn" onClick={onSheet} title="Show as sheet music and practice">🎼 Sheet music</button>
      <button className="ghost-btn" onClick={onChords} title="Learn the chords in this song">🎹 Chords</button>
      <div className="tp-hands">
        <button className={`hand L${st.hands.L ? ' on' : ''}`} onClick={() => playback.setHand('L', !st.hands.L)} title="Hear the left hand">
          Left
        </button>
        <button className={`hand R${st.hands.R ? ' on' : ''}`} onClick={() => playback.setHand('R', !st.hands.R)} title="Hear the right hand">
          Right
        </button>
        <button className={`hand loop${st.loop ? ' on' : ''}`} onClick={() => playback.setLoop(!st.loop)} title="Loop the song">
          ⟳ Loop
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- mode

export function Player() {
  const loaded = useSyncExternalStore(playback.subscribe, () => playback.getState().song);
  // the song that's open (the audio player may be playing a practice version of it)
  const [openSong, setOpenSong] = useState<Song | null>(null);
  const [cold, setCold] = useState(false);
  const [bars, setBars] = useState<[number, number] | undefined>(undefined);
  const [view, setView] = useState<View>('falling');
  const viewRef = useRef(view);
  viewRef.current = view;
  const [zoom, setZoom] = useState(1);
  const [dragging, setDragging] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);

  const open = (s: Song, v: View = 'sheet', isCold = false) => {
    setCold(isCold);
    setBars(undefined);
    playback.load(s);
    setOpenSong(s);
    setView(v);
    // tiny delay so the waterfall has measured the keys before notes appear
    if (v === 'falling') window.setTimeout(() => playback.play(), 250);
  };

  // stop when leaving the player
  useEffect(() => () => playback.unload(), []);

  // the daily plan can open a song (built-in or one of yours) in a given view
  const nav = useNav();
  useEffect(() => {
    if (nav?.tab !== 'songs' || !nav.songId) return;
    const s = [...SONGS, ...loadImported()].find((x) => x.id === nav.songId);
    consumeNav(nav.id);
    if (s) open(s, nav.songView ?? 'sheet', !!nav.cold);
    setBars(nav.songBars); // after open(), which clears it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav]);

  const close = () => {
    playback.unload();
    setOpenSong(null);
  };
  const toFalling = () => {
    if (openSong && playback.getState().song !== openSong) playback.load(openSong);
    setView('falling');
    playback.play();
  };

  // light columns would cover the falling notes here: keep them faint
  useEffect(() => {
    const fx = activeFx;
    if (fx) fx.trailOpacity = 0.12;
    return () => {
      if (fx) fx.trailOpacity = 0.5;
    };
  }, []);

  // keyboard shortcuts (capture phase so Space doesn't also toggle sustain)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const song = playback.getState().song;
      if (!song || viewRef.current !== 'falling' || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      const bar = song.beatsPerBar;
      if (e.code === 'Space') playback.toggle();
      else if (e.code === 'ArrowRight') playback.seek(playback.pos + bar);
      else if (e.code === 'ArrowLeft') playback.seek(playback.pos - bar);
      else if (e.code === 'Home') playback.seek(-bar);
      else if (e.code === 'Equal' || e.code === 'NumpadAdd') setZoom((z) => Math.min(2.5, z * 1.2));
      else if (e.code === 'Minus' || e.code === 'NumpadSubtract') setZoom((z) => Math.max(0.4, z / 1.2));
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // drag & drop a .mid file anywhere
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      setDragging(true);
    };
    const leave = (e: DragEvent) => {
      if (e.relatedTarget === null) setDragging(false);
    };
    const drop = async (e: DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const f = e.dataTransfer?.files[0];
      if (!f) return;
      try {
        const song = await readMidiFile(f);
        setDropError(null);
        open(song);
      } catch (err) {
        setDropError(`Couldn't read ${f.name}: ${(err as Error).message}`);
      }
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);

  return (
    <div className="player">
      {openSong && view === 'chords' ? (
        <ChordTrainer
          key={`c-${openSong.id}`}
          song={openSong}
          onBack={close}
          onSheet={() => setView('sheet')}
          onFalling={toFalling}
        />
      ) : openSong && view === 'sheet' ? (
        <SongSheet
          key={openSong.id}
          song={openSong}
          cold={cold}
          initialBars={bars}
          onBack={close}
          onFalling={toFalling}
          onChords={() => setView('chords')}
        />
      ) : openSong && loaded ? (
        <>
          <Waterfall pxPerBeat={70 * zoom} />
          <Transport
            onBack={close}
            onSheet={() => {
              playback.pause();
              setView('sheet');
            }}
            onChords={() => {
              playback.pause();
              setView('chords');
            }}
          />
          <div className="zoom">
            <button className="ghost-btn" onClick={() => setZoom((z) => Math.max(0.4, z / 1.2))} title="Zoom out (−)">−</button>
            <button className="ghost-btn" onClick={() => setZoom((z) => Math.min(2.5, z * 1.2))} title="Zoom in (+)">+</button>
          </div>
        </>
      ) : (
        <Library onPick={open} />
      )}
      {dropError && <div className="lib-error floating">{dropError}</div>}
      {dragging && <div className="drop-overlay">Drop your MIDI file to play it</div>}
    </div>
  );
}
