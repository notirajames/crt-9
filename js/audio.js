// =============================================================================
// CRT-9 · audio.js
// Shared AudioContext + the built-in monitor synth.
//
// The monitor synth pretends to be a MIDI output: it has a send(data, time)
// method that understands raw MIDI bytes, exactly like a real MIDIOutput.
// So midi.js treats it as just another port, and everything (routing,
// polyphony, note-off scheduling, PANIC) is tested by the same code path.
// =============================================================================

let ctx = null;

/** Create (once) and resume the AudioContext. Call from a user gesture. */
export function getAudioCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC({ latencyHint: 'interactive' });
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

export function hasAudioCtx() {
  return !!ctx;
}

// Waveform pair per MIDI channel (channel % 4), so channels sound different.
const WAVES = [
  ['sawtooth', 'sawtooth'],
  ['square', 'sawtooth'],
  ['triangle', 'square'],
  ['sine', 'triangle'],
];
const MAX_VOICES = 24;

export class MonitorSynth {
  constructor() {
    this.ctx = null;
    this.voices = [];
    this.volume = 0.6;
  }

  _init() {
    if (this.ctx) return true;
    const c = getAudioCtx();
    if (!c) return false;
    this.ctx = c;
    // voices → lowpass filter (CC 74) → master gain → compressor → speakers
    this.filter = c.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 6000;
    this.filter.Q.value = 1.5;
    this.master = c.createGain();
    this.master.gain.value = this.volume;
    this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -18;
    this.comp.ratio.value = 6;
    this.filter.connect(this.master);
    this.master.connect(this.comp);
    this.comp.connect(c.destination);
    return true;
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  /** performance.now() timestamp → AudioContext time */
  _t(ts) {
    const now = this.ctx.currentTime;
    if (!ts) return now;
    return now + Math.max(0, (ts - performance.now()) / 1000);
  }

  /** Receive raw MIDI bytes, like MIDIOutput.send(data, timestamp) */
  send(data, ts) {
    if (!this._init()) return;
    const st = data[0] & 0xf0, ch = data[0] & 0x0f;
    const t = this._t(ts);
    if (st === 0x90 && data[2] > 0) this._noteOn(ch, data[1], data[2], t);
    else if (st === 0x80 || st === 0x90) this._noteOff(ch, data[1], t);
    else if (st === 0xb0) {
      const num = data[1], val = data[2];
      if (num === 120 || num === 123) this.allOff();
      else if (num === 74) {
        // CC 74 = brightness/cutoff: 80 Hz … ~20 kHz
        this.filter.frequency.setTargetAtTime(80 * Math.pow(2, (val / 127) * 8), t, 0.03);
      }
    }
  }

  _noteOn(ch, note, vel, t) {
    // Voice limit: drop the oldest voice quickly
    const live = this.voices.filter((x) => !x.dead);
    if (live.length >= MAX_VOICES) this._kill(live[0]);
    const c = this.ctx;
    const freq = 440 * Math.pow(2, (note - 69) / 12);
    const [w1, w2] = WAVES[ch % 4];
    const g = c.createGain();
    const peak = 0.16 * Math.pow(vel / 127, 1.5);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.006);
    g.gain.setTargetAtTime(peak * 0.6, t + 0.006, 0.12);
    const o1 = c.createOscillator();
    const o2 = c.createOscillator();
    o1.type = w1;
    o2.type = w2;
    o1.frequency.value = freq;
    o2.frequency.value = freq;
    o2.detune.value = 7 + ch;
    o1.connect(g);
    o2.connect(g);
    g.connect(this.filter);
    o1.start(t);
    o2.start(t);
    const v = { ch, note, t, relT: null, g, osc: [o1, o2], dead: false };
    o1.onended = () => this._cleanup(v);
    this.voices.push(v);
  }

  _noteOff(ch, note, t) {
    // Find the oldest matching voice whose release is not already earlier.
    for (const v of this.voices) {
      if (v.ch === ch && v.note === note && !v.dead && (v.relT === null || v.relT > t)) {
        this._release(v, t);
        return;
      }
    }
  }

  _release(v, t, rel) {
    // Longer notes (drones) get a longer, gentler release.
    rel = rel ?? (t - v.t > 2 ? 0.9 : 0.12);
    v.relT = t;
    v.g.gain.cancelScheduledValues(t);
    v.g.gain.setTargetAtTime(0, t, rel / 4);
    for (const o of v.osc) {
      try { o.stop(t + rel * 1.5); } catch (e) { /* already stopped */ }
    }
  }

  _kill(v) {
    if (!v || v.dead) return;
    this._release(v, this.ctx.currentTime, 0.02);
    v.dead = true;
  }

  _cleanup(v) {
    v.dead = true;
    try { v.g.disconnect(); } catch (e) { /* ignore */ }
    const i = this.voices.indexOf(v);
    if (i >= 0) this.voices.splice(i, 1);
  }

  /** Silence every voice right now (PANIC, CC 120/123). */
  allOff() {
    if (!this.ctx) return;
    for (const v of this.voices.slice()) this._kill(v);
  }
}
