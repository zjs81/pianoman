import { noteBus } from './noteBus';

export type MidiStatus = 'idle' | 'unsupported' | 'denied' | 'no-device' | 'connected';

export interface MidiState {
  status: MidiStatus;
  inputs: { id: string; name: string }[];
  selectedId: string | null;
  /** The input actually being listened to. */
  activeId: string | null;
  deviceName: string | null;
  localControlOff: boolean;
  canSetLocalControl: boolean;
  error?: string;
}

const PREFERRED = /casio/i;

/** Parses a raw MIDI message into note-bus events. Exported for tests. */
export function handleMidiMessage(data: Uint8Array, time: number) {
  if (data.length < 1) return;
  const status = data[0];
  if (status >= 0xf0) return; // system / realtime (active sensing, clock...)
  const kind = status & 0xf0;
  const d1 = data[1] ?? 0;
  const d2 = data[2] ?? 0;
  if (kind === 0x90 && d2 > 0) noteBus.noteOn(d1, d2 / 127, 'midi', time);
  else if (kind === 0x80 || (kind === 0x90 && d2 === 0)) noteBus.noteOff(d1, 'midi', time);
  else if (kind === 0xb0 && d1 === 64) noteBus.sustain(d2 >= 64, 'midi', time);
}

class MidiService {
  private access: MIDIAccess | null = null;
  private input: MIDIInput | null = null;
  private listeners = new Set<() => void>();
  private state: MidiState = {
    status: 'idle',
    inputs: [],
    selectedId: localStorage.getItem('pianoman.midiInput'),
    activeId: null,
    deviceName: null,
    localControlOff: false,
    canSetLocalControl: false,
  };

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  getState = () => this.state;

  private set(patch: Partial<MidiState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  async init() {
    if (this.access) return;
    if (!('requestMIDIAccess' in navigator)) {
      this.set({ status: 'unsupported' });
      return;
    }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
    } catch (e) {
      this.set({ status: 'denied', error: String(e) });
      return;
    }
    this.access.onstatechange = () => this.refresh();
    window.addEventListener('beforeunload', () => {
      if (this.state.localControlOff) this.setLocalControl(true);
    });
    this.refresh();
  }

  select(id: string) {
    localStorage.setItem('pianoman.midiInput', id);
    this.set({ selectedId: id });
    this.refresh();
  }

  /** Re-scan devices, pick one, and attach the message handler. Handles hot-plug. */
  private refresh() {
    if (!this.access) return;
    // "Midi Through" is a Linux loopback port, not a keyboard: never offer it
    const inputs = [...this.access.inputs.values()].filter((i) => i.state === 'connected' && !/midi through/i.test(i.name ?? ''));
    const list = inputs.map((i) => ({ id: i.id, name: i.name ?? 'MIDI device' }));
    const chosen =
      inputs.find((i) => i.id === this.state.selectedId) ??
      inputs.find((i) => PREFERRED.test(i.name ?? '')) ??
      inputs[0] ??
      null;

    if (chosen !== this.input) {
      if (this.input) this.input.onmidimessage = null;
      noteBus.releaseAll('midi');
      this.input = chosen;
      if (chosen) {
        chosen.onmidimessage = (ev) => {
          if (ev.data) handleMidiMessage(ev.data, ev.timeStamp);
        };
      }
    }

    this.set({
      inputs: list,
      status: chosen ? 'connected' : 'no-device',
      deviceName: chosen?.name ?? null,
      activeId: chosen?.id ?? null,
      canSetLocalControl: !!this.matchingOutput(),
      localControlOff: chosen ? this.state.localControlOff : false,
    });
  }

  private matchingOutput(): MIDIOutput | null {
    if (!this.access || !this.input) return null;
    const outs = [...this.access.outputs.values()].filter((o) => o.state === 'connected');
    const base = (this.input.name ?? '').replace(/\s*(in|input|midi \d+)$/i, '');
    return outs.find((o) => o.name === this.input!.name) ?? outs.find((o) => (o.name ?? '').startsWith(base)) ?? null;
  }

  /**
   * Local Control (CC 122): when off, the Casio's keys stop sounding its own speakers
   * but still send MIDI, so only the PC piano is heard.
   */
  setLocalControl(on: boolean) {
    const out = this.matchingOutput();
    if (!out) return;
    for (let ch = 0; ch < 16; ch++) out.send([0xb0 | ch, 122, on ? 127 : 0]);
    this.set({ localControlOff: !on });
  }
}

export const midiService = new MidiService();
