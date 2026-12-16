// =============================================================================
// CRT-9 · midi.js
// Web MIDI outputs and inputs, note scheduling, active-note tracking, PANIC
// and incoming MIDI clock.
//
// Outputs are addressed by NAME (not by id), so presets and lane routing work
// when you move to another laptop with the same gear.
//
// The rule that keeps notes from hanging: every note-on is sent together with
// its note-off, already scheduled in the future with output.send(data, time).
// The browser/OS delivers the note-off on time even if this tab stutters.
// =============================================================================

export const MONITOR_NAME = 'CRT-9 Monitor Synth (built-in)';

export class Midi {
  /** @param {{ synth: { send(data:number[], ts?:number):void, allOff():void } }} opts */
  constructor({ synth }) {
    this.synth = synth;
    this.access = null;
    this.supported = typeof navigator.requestMIDIAccess === 'function';
    this.secure = window.isSecureContext;
    this.status = 'init'; // init | ready | unsupported | insecure | denied
    this.error = null;

    this.outs = new Map(); // name → { name, send(data, ts), port? }
    this.ins = new Map();  // name → { name, port }
    this.enabledOut = new Set();
    this.enabledIn = new Set();
    this._enabledList = [];

    // Active notes: key "out|ch|note" → { out, ch, note, on, off, stolen }
    // A "stolen" note was cut early (steal / panic). It stays in the map until
    // its original note-off time so the same key isn't reused and then cut
    // short by the old, already-queued note-off.
    this.active = new Map();
    this.poly = new Map();     // out name → number of sounding notes
    this.touched = new Set();  // outputs we have ever sent to (for PANIC)
    this.sigPorts = '';

    // Callbacks set by main.js
    this.onInput = null;        // (bytes, inputName)
    this.onPortsChanged = null; // ()
    this.onClock = null;        // ('tick'|'start'|'stop', tickCount)

    this.clock = { ticks: 0, lastT: 0, interval: 0, bpm: 0, running: false };

    this._refreshPorts();
  }

  async init() {
    if (!this.secure) { this.status = 'insecure'; return this.status; }
    if (!this.supported) { this.status = 'unsupported'; return this.status; }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
    } catch (err) {
      this.status = 'denied';
      this.error = err;
      return this.status;
    }
    // Hot-plugging: devices appear/disappear while running
    this.access.onstatechange = () => {
      clearTimeout(this._stTimer);
      this._stTimer = setTimeout(() => this._onPortsMaybeChanged(), 60);
    };
    this.status = 'ready';
    this._refreshPorts();
    this.onPortsChanged?.();
    return this.status;
  }

  // Note: opening a port also fires "statechange" (connection: open). We only
  // react when the set of *connected* ports actually changed.
  _onPortsMaybeChanged() {
    const sig = this._portSignature();
    if (sig === this.sigPorts) return;
    this.panic(); // outputs changed → make sure nothing is left hanging
    this._refreshPorts();
    this.onPortsChanged?.();
  }

  _portSignature() {
    if (!this.access) return '';
    const parts = [];
    for (const p of this.access.outputs.values()) if (p.state === 'connected') parts.push('o:' + p.id);
    for (const p of this.access.inputs.values()) if (p.state === 'connected') parts.push('i:' + p.id);
    return parts.sort().join(',');
  }

  _refreshPorts() {
    this.sigPorts = this._portSignature();
    const outs = new Map();
    outs.set(MONITOR_NAME, { name: MONITOR_NAME, virtual: true, send: (d, t) => this.synth.send(d, t) });
    const ins = new Map();
    if (this.access) {
      for (const p of this.access.outputs.values()) {
        if (p.state !== 'connected') continue;
        const name = uniqueName(outs, p.name || p.id);
        outs.set(name, { name, port: p, send: (d, t) => p.send(d, t) });
      }
      for (const p of this.access.inputs.values()) {
        if (p.state !== 'connected') continue;
        const name = uniqueName(ins, p.name || p.id);
        ins.set(name, { name, port: p });
      }
    }
    // Detach old input handlers, then attach to enabled inputs
    for (const i of this.ins.values()) if (i.port) i.port.onmidimessage = null;
    this.outs = outs;
    this.ins = ins;
    for (const [name, i] of ins) {
      if (this.enabledIn.has(name)) i.port.onmidimessage = (e) => this._onMessage(e.data, name);
    }
    this._rebuildEnabled();
  }

  // ---------------------------------------------------------------------------
  // Port selection
  // ---------------------------------------------------------------------------
  listOutputs() {
    return [...this.outs.values()].map((o) => ({ name: o.name, virtual: !!o.virtual, enabled: this.enabledOut.has(o.name) }));
  }
  listInputs() {
    return [...this.ins.values()].map((i) => ({ name: i.name, enabled: this.enabledIn.has(i.name) }));
  }

  /** Enable outputs by name. Names that aren't connected are remembered. */
  setEnabledOutputs(names) {
    // Silence outputs that are being switched off
    for (const n of this.enabledOut) if (!names.includes(n)) this.panicOutput(n);
    this.enabledOut = new Set(names);
    this._rebuildEnabled();
    // Open ports now so the first note has no extra latency
    for (const n of names) this.outs.get(n)?.port?.open?.().catch(() => {});
  }

  setEnabledInputs(names) {
    this.enabledIn = new Set(names);
    this._refreshPorts();
  }

  _rebuildEnabled() {
    this._enabledList = [...this.enabledOut].filter((n) => this.outs.has(n));
  }

  /** Enabled AND currently connected output names */
  enabledNames() {
    return this._enabledList;
  }

  isEnabled(name) {
    return this.enabledOut.has(name) && this.outs.has(name);
  }

  // ---------------------------------------------------------------------------
  // Sending
  // ---------------------------------------------------------------------------
  _send(name, data, ts) {
    const o = this.outs.get(name);
    if (!o) return false;
    try {
      if (ts) o.send(data, ts);
      else o.send(data);
      this.touched.add(name);
      return true;
    } catch (err) {
      console.warn('[midi] send failed on', name, err);
      return false;
    }
  }

  isNoteActive(out, ch, note, now = performance.now()) {
    const r = this.active.get(out + '|' + ch + '|' + note);
    return !!r && r.off + 5 > now;
  }

  polyCount(out) {
    return this.poly.get(out) || 0;
  }

  totalActive() {
    let n = 0;
    for (const v of this.poly.values()) n += v;
    return n;
  }

  /**
   * Play a note now and schedule its note-off.
   * ch is 0-based (0–15). Returns true if sent.
   */
  noteOn(out, ch, note, vel, durMs) {
    if (!this.isEnabled(out)) return false;
    const key = out + '|' + ch + '|' + note;
    const now = performance.now();
    if (this.isNoteActive(out, ch, note, now)) return false;
    const off = now + Math.max(5, durMs);
    if (!this._send(out, [0x90 | ch, note & 127, Math.max(1, Math.min(127, vel | 0))])) return false;
    this._send(out, [0x80 | ch, note & 127, 0], off);
    this.active.set(key, { out, ch, note, on: now, off, stolen: false });
    this.poly.set(out, (this.poly.get(out) || 0) + 1);
    return true;
  }

  /** Cut the oldest sounding note on an output (polyphony "steal" mode). */
  stealOldest(out) {
    let oldest = null;
    for (const r of this.active.values()) {
      if (r.out === out && !r.stolen && (!oldest || r.on < oldest.on)) oldest = r;
    }
    if (!oldest) return false;
    this._send(out, [0x80 | oldest.ch, oldest.note, 0]);
    oldest.stolen = true;
    this.poly.set(out, Math.max(0, (this.poly.get(out) || 1) - 1));
    return true;
  }

  cc(out, ch, num, val) {
    if (!this.isEnabled(out)) return false;
    return this._send(out, [0xb0 | ch, num & 127, val & 127]);
  }

  /** Forget notes whose note-off time has passed. Called every few ms. */
  prune(now = performance.now()) {
    for (const [k, r] of this.active) {
      if (r.off + 5 <= now) {
        if (!r.stolen) this.poly.set(r.out, Math.max(0, (this.poly.get(r.out) || 1) - 1));
        this.active.delete(k);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // PANIC: note-off for every tracked note, then CC 123 (All Notes Off) and
  // CC 120 (All Sound Off) on all 16 channels of every output we've used or
  // have enabled. Also resets sustain (CC 64) in case a synth latched it.
  // ---------------------------------------------------------------------------
  panic() {
    for (const r of this.active.values()) {
      if (!r.stolen) {
        this._send(r.out, [0x80 | r.ch, r.note, 0]);
        r.stolen = true;
      }
    }
    this.poly.clear();
    const targets = new Set([...this.touched, ...this.enabledNames()]);
    for (const name of targets) this._allOff(name);
    this.synth.allOff();
  }

  panicOutput(name) {
    for (const r of this.active.values()) {
      if (r.out === name && !r.stolen) {
        this._send(name, [0x80 | r.ch, r.note, 0]);
        r.stolen = true;
      }
    }
    this.poly.set(name, 0);
    if (this.touched.has(name)) this._allOff(name);
  }

  _allOff(name) {
    const o = this.outs.get(name);
    if (!o) return;
    // Drop anything still queued (if the browser supports it)
    if (o.port && typeof o.port.clear === 'function') {
      try { o.port.clear(); } catch (e) { /* not implemented */ }
    }
    for (let ch = 0; ch < 16; ch++) {
      this._send(name, [0xb0 | ch, 64, 0]);  // sustain off
      this._send(name, [0xb0 | ch, 123, 0]); // all notes off
      this._send(name, [0xb0 | ch, 120, 0]); // all sound off
    }
  }

  // ---------------------------------------------------------------------------
  // Input: controllers for MIDI Learn, and MIDI clock
  // ---------------------------------------------------------------------------
  _onMessage(data, name) {
    const st = data[0];
    if (st === 0xf8) {
      // Timing clock: 24 ticks per quarter note
      const now = performance.now();
      const c = this.clock;
      if (c.lastT) {
        const dt = now - c.lastT;
        if (dt > 0 && dt < 200) c.interval = c.interval ? c.interval * 0.9 + dt * 0.1 : dt;
        c.bpm = c.interval ? 60000 / (c.interval * 24) : 0;
      }
      c.lastT = now;
      c.ticks++;
      this.onClock?.('tick', c.ticks);
      return;
    }
    if (st === 0xfa) { this.clock.ticks = 0; this.clock.running = true; this.onClock?.('start', 0); return; }
    if (st === 0xfb) { this.clock.running = true; return; }
    if (st === 0xfc) { this.clock.running = false; this.onClock?.('stop', this.clock.ticks); return; }
    if (st >= 0xf0) return; // ignore other system messages
    this.onInput?.(data, name);
  }

  /** True if clock ticks arrived in the last half second */
  clockAlive(now = performance.now()) {
    return now - this.clock.lastT < 500;
  }
}

function uniqueName(map, base) {
  let name = base, n = 2;
  while (map.has(name)) name = `${base} #${n++}`;
  return name;
}
