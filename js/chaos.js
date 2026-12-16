// =============================================================================
// CRT-9 · chaos.js
// The trigger and randomization engine.
//
// Every video/audio feature is a LANE. Each frame, a lane looks at its feature
// and decides whether an "event" happened. Each event rolls the dice
// (probability) and, if it wins, fires 1…N random notes anywhere in the lane's
// note range. There is no scale and no key, anywhere. Notes are uniform random
// integers between noteLo and noteHi.
//
// Global layers on top:
//   CHAOS     one macro: widens ranges, raises probability, lowers thresholds
//   density   max notes/second and max polyphony per output (drop or steal)
//   drift     slow random walk of lane parameters around where you set them
//   seed      fixed seed → repeatable random choices (blank = truly random)
//   loop      record the last N seconds of notes and replay them as a loop
//   glitch    random speed jumps / skips / freezes / seeks on the video
//   clock     optional: quantize triggers to incoming MIDI clock
// =============================================================================

export const ZONE_MAX = 16;

// Lane kinds:
//   'level'  fires while the value is above the threshold (with a min gap)
//   'change' fires when the value moved by more than the threshold since the
//            last event (e.g. brightness rose or fell, hue rotated)
//   'event'  fires on discrete analyzer events (cut, flash, audio hit). The
//            threshold is handed to the analyzer as its detection threshold.
export const LANE_DEFS = [
  { id: 'motion', label: 'MOTION', kind: 'level', get: (f) => f.motion, cc: (f) => f.motion,
    defaults: { on: true, threshold: 0.2, prob: 0.25, gap: 140, cc: 74 } },
  { id: 'cut', label: 'CUT', kind: 'event', get: (f) => f.cutStrength, cc: (f) => f.motion, event: (f) => f.cut,
    defaults: { on: true, threshold: 0.5, prob: 0.9, nMin: 1, nMax: 3, durLo: 60, durHi: 600, cc: 75 } },
  { id: 'flash', label: 'FLASH', kind: 'event', get: (f) => f.flashStrength, cc: (f) => f.brightness, event: (f) => f.flash,
    defaults: { on: true, threshold: 0.2, prob: 0.8, velLo: 80, velHi: 127, durLo: 30, durHi: 250, cc: 76 } },
  { id: 'bright', label: 'BRIGHT', kind: 'change', get: (f) => f.brightness, cc: (f) => f.brightness,
    defaults: { threshold: 0.12, prob: 0.5, gap: 300, cc: 77 } },
  { id: 'hue', label: 'HUE', kind: 'change', circular: true, get: (f) => f.hue, cc: (f) => f.hue,
    defaults: { threshold: 0.12, prob: 0.5, gap: 300, cc: 78 } },
  { id: 'edges', label: 'EDGES', kind: 'change', get: (f) => f.edges, cc: (f) => f.edges,
    defaults: { threshold: 0.1, prob: 0.5, gap: 200, cc: 79 } },
  { id: 'loud', label: 'AUDIO LVL', kind: 'level', audio: true, get: (f) => f.loud, cc: (f) => f.loud,
    defaults: { threshold: 0.6, prob: 0.2, gap: 200, cc: 80 } },
  { id: 'hit', label: 'AUDIO HIT', kind: 'event', audio: true, get: (f) => f.hitStrength, cc: (f) => f.loud, event: (f) => f.hit,
    defaults: { threshold: 0.15, prob: 0.8, durLo: 40, durHi: 400, cc: 81 } },
];
for (let i = 0; i < ZONE_MAX; i++) {
  LANE_DEFS.push({
    id: 'z' + i, label: 'ZONE ' + (i + 1), kind: 'level', zone: i,
    get: (f) => f.zones[i].motion, cc: (f) => f.zones[i].motion,
    defaults: { threshold: 0.3, prob: 0.3, gap: 200, cc: 20 + i },
  });
}
export const LANE_BY_ID = Object.fromEntries(LANE_DEFS.map((d) => [d.id, d]));

function laneDefaults(def) {
  return Object.assign(
    {
      on: false,
      threshold: 0.3,  // how much counts as an event (lower = more sensitive)
      prob: 0.5,       // 0–1 chance that an event actually plays
      gap: 150,        // ms minimum between events (level/change lanes)
      noteLo: 0,       // full chromatic MIDI range by default
      noteHi: 127,
      velMode: 'random', // random | follow (feature value) | mix
      velLo: 40,
      velHi: 120,
      durLo: 80,       // ms
      durHi: 900,      // ms (up to 30000 for drones)
      nMin: 1,         // notes per event (clusters)
      nMax: 1,
      chMode: 'fixed', // fixed | random (per note)
      ch: 1,           // 1–16
      outs: [],        // output names; empty = all enabled outputs
      mode: 'notes',   // notes | cc | both
      cc: 74,
      ccLo: 0,
      ccHi: 127,
      ccSmooth: 0.7,   // 0 = raw, 0.98 = very slow
    },
    def.defaults
  );
}

/** The complete default settings object (lanes + global + mappings). */
export function defaultState() {
  const lanes = {};
  for (const d of LANE_DEFS) lanes[d.id] = laneDefaults(d);
  return {
    version: 1,
    lanes,
    global: {
      chaos: 0.25,
      maxRate: 24,       // notes per second, all lanes together
      maxPoly: 12,       // sounding notes per output
      overflow: 'drop',  // drop | steal
      seed: '',
      gridCols: 2,
      gridRows: 2,
      mute: false,       // stop sending triggers (not saved in presets)
      drift: { on: false, speed: 0.2, depth: 0.35, chaosMin: 0, chaosMax: 1 },
      loop: { len: 4, auto: false },
      glitch: { on: false, rate: 0.15, skip: 0.15, freeze: 0.08, seek: 0.04, fx: true },
      clock: { on: false, div: 16 },
    },
    mappings: {}, // "cc:ch:num" / "note:ch:num" → control path
    outputs: [],  // enabled output names
    inputs: [],   // enabled input names
  };
}

/** Recursive merge: objects merge, arrays and values replace. */
export function deepMerge(base, over) {
  if (over === undefined) return base;
  if (Array.isArray(over) || typeof over !== 'object' || over === null) return over;
  const out = base && typeof base === 'object' && !Array.isArray(base) ? { ...base } : {};
  for (const k of Object.keys(over)) out[k] = deepMerge(out[k], over[k]);
  return out;
}

// --- Random numbers ----------------------------------------------------------
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function trueRandomSeed() {
  const a = new Uint32Array(1);
  (window.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : (a[0] = (Math.random() * 2 ** 32) >>> 0);
  return a[0];
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const DRIFT_KEYS = ['threshold', 'prob', 'noteLo', 'noteHi', 'velLo', 'velHi', 'durLo', 'durHi'];

// =============================================================================
export class ChaosEngine {
  /**
   * @param {object} opts
   * @param {object} opts.state  shared settings object (mutated by the UI)
   * @param {import('./midi.js').Midi} opts.midi
   * @param {object} opts.hooks  { onNote, onLaneFire, onGlitch, onLoop }
   */
  constructor({ state, midi, hooks = {} }) {
    this.state = state;
    this.midi = midi;
    this.hooks = hooks;
    this.setSeed(state.global.seed);

    this.mem = {};   // per-lane runtime memory
    this.eff = {};   // per-lane effective values (after drift + CHAOS)
    this.off = {};   // per-lane drift offsets (−1 … 1)
    for (const d of LANE_DEFS) {
      this.mem[d.id] = { last: -1e9, ref: null, ccS: null, ccLast: -1, ccT: 0, fired: 0 };
      this.eff[d.id] = {};
      this.off[d.id] = Object.fromEntries(DRIFT_KEYS.map((k) => [k, 0]));
    }
    this.chaosOff = 0;
    this.chaosEff = state.global.chaos;

    this.rateTimes = [];   // timestamps of notes in the last second
    this.history = [];     // recent notes, for the loop recorder
    this.loop = { events: [], playing: false, start: 0, lastPos: -1, armed: false, armedFrom: 0 };
    this.quantQ = [];      // notes waiting for the next clock division
    this.stats = { dropped: 0, played: 0 };

    this._tEff = 0;
    this._tDrift = 0;
    this._tGlitch = 0;
    this._tHist = 0;
    this.recomputeEff();
  }

  // ---------------------------------------------------------------------------
  setSeed(str) {
    const s = (str || '').trim();
    this.seeded = !!s;
    this.rng = mulberry32(s ? hashString(s) : trueRandomSeed());
  }
  rand() { return this.rng(); }
  randInt(a, b) {
    if (b < a) [a, b] = [b, a];
    return a + Math.floor(this.rng() * (b - a + 1));
  }
  /** Log-uniform pick: good for durations from 20 ms to 30 s */
  randLog(a, b) {
    if (b < a) [a, b] = [b, a];
    a = Math.max(1, a);
    return Math.exp(Math.log(a) + this.rng() * (Math.log(b) - Math.log(a)));
  }

  /** Call after loading a preset: drift starts again from home. */
  resetRuntime() {
    for (const d of LANE_DEFS) {
      for (const k of DRIFT_KEYS) this.off[d.id][k] = 0;
      const m = this.mem[d.id];
      m.ref = null;
      m.ccS = null;
      m.ccLast = -1;
    }
    this.chaosOff = 0;
    this.quantQ.length = 0;
    this.setSeed(this.state.global.seed);
    this.recomputeEff();
    if (this.state.global.loop.auto) this.loopArm(performance.now());
  }

  // ---------------------------------------------------------------------------
  // Effective lane values = your settings + drift offsets, then widened by
  // CHAOS. Recomputed ~20×/s (not every frame) and cached.
  // ---------------------------------------------------------------------------
  recomputeEff() {
    const g = this.state.global;
    const D = g.drift;
    if (D.on) {
      this.chaosEff = clamp(g.chaos + this.chaosOff * D.depth * 0.6, Math.min(D.chaosMin, D.chaosMax), Math.max(D.chaosMin, D.chaosMax));
    } else {
      this.chaosEff = g.chaos;
    }
    const c = this.chaosEff;
    for (const d of LANE_DEFS) {
      const L = this.state.lanes[d.id];
      const o = this.off[d.id];
      const e = this.eff[d.id];
      const dv = (k, span) => (D.on ? o[k] * D.depth * span : 0);

      const th = clamp(L.threshold + dv('threshold', 0.4), 0.005, 1);
      const p = clamp(L.prob + dv('prob', 0.6), 0, 1);
      let lo = clamp(L.noteLo + dv('noteLo', 64), 0, 127);
      let hi = clamp(L.noteHi + dv('noteHi', 64), 0, 127);
      if (lo > hi) [lo, hi] = [hi, lo];
      let vlo = clamp(L.velLo + dv('velLo', 64), 1, 127);
      let vhi = clamp(L.velHi + dv('velHi', 64), 1, 127);
      if (vlo > vhi) [vlo, vhi] = [vhi, vlo];
      // Durations drift multiplicatively (×/÷ up to 4 at full depth)
      let dlo = clamp(L.durLo * Math.pow(2, dv('durLo', 2)), 5, 30000);
      let dhi = clamp(L.durHi * Math.pow(2, dv('durHi', 2)), 5, 30000);
      if (dlo > dhi) [dlo, dhi] = [dhi, dlo];

      // CHAOS widens everything toward the extremes
      e.threshold = th * (1 - 0.6 * c);
      e.prob = p + (1 - p) * c * 0.85;
      e.noteLo = Math.round(lo * (1 - c));
      e.noteHi = Math.round(hi + (127 - hi) * c);
      e.velLo = Math.max(1, Math.round(vlo * (1 - c)));
      e.velHi = Math.round(vhi + (127 - vhi) * c);
      e.durLo = Math.max(5, dlo * (1 - 0.8 * c));
      e.durHi = Math.min(30000, Math.max(e.durLo, dhi * (1 + 2 * c)));
      e.nMin = Math.max(1, L.nMin | 0);
      e.nMax = Math.max(e.nMin, (L.nMax | 0) + Math.round(c * 3));
      e.gap = L.gap * (1 - 0.7 * c);
    }
  }

  /** Thresholds for the analyzer's event detectors (cut, flash, audio hit). */
  eventThresholds() {
    return { cut: this.eff.cut.threshold, flash: this.eff.flash.threshold, hit: this.eff.hit.threshold };
  }

  // ---------------------------------------------------------------------------
  // Per video frame: look at every lane
  // ---------------------------------------------------------------------------
  process(f, now) {
    const st = this.state;
    if (st.global.mute) return;
    const zones = st.global.gridCols * st.global.gridRows;
    for (const d of LANE_DEFS) {
      const L = st.lanes[d.id];
      if (!L.on) continue;
      if (d.zone !== undefined && d.zone >= zones) continue;
      const m = this.mem[d.id];
      const e = this.eff[d.id];

      // Continuous controller output
      if (L.mode !== 'notes') this._sendCC(L, m, d.cc(f), now);
      if (L.mode === 'cc') continue;

      const v = d.get(f);
      let hit = false;
      if (d.kind === 'event') {
        hit = d.event(f);
      } else if (d.kind === 'level') {
        hit = v >= e.threshold && now - m.last >= e.gap;
      } else {
        // 'change': compare with the value at the last event
        if (m.ref === null) m.ref = v;
        let delta = Math.abs(v - m.ref);
        if (d.circular) delta = Math.min(delta, 1 - delta);
        // Hue means nothing on a grey picture
        if (d.id === 'hue' && f.sat < 0.12) delta = 0;
        hit = delta >= e.threshold && now - m.last >= e.gap;
        if (hit) m.ref = v;
      }
      if (!hit) continue;
      m.last = now;
      this._fire(d, L, e, d.kind === 'change' ? Math.max(v, 0.3) : v, now);
    }
  }

  _fire(d, L, e, value, now) {
    if (this.rng() >= e.prob) return; // the dice said no
    const outs = this._outsFor(L);
    if (!outs.length) return;
    const n = this.randInt(e.nMin, e.nMax);
    let any = false;
    for (let k = 0; k < n; k++) {
      const ch = L.chMode === 'random' ? this.randInt(0, 15) : clamp((L.ch | 0) - 1, 0, 15);
      // Pick a random note; re-roll a few times if it is already sounding
      let note = this.randInt(e.noteLo, e.noteHi);
      for (let tries = 0; tries < 4 && this.midi.isNoteActive(outs[0], ch, note, now); tries++) {
        note = this.randInt(e.noteLo, e.noteHi);
      }
      const ev = {
        lane: d.id,
        note,
        vel: this._velocity(L, e, value),
        dur: Math.round(this.randLog(e.durLo, e.durHi)),
        ch,
        outs,
      };
      if (this._emit(ev, now)) any = true;
    }
    if (any) {
      this.mem[d.id].fired = now;
      this.hooks.onLaneFire?.(d.id, value);
    }
  }

  _velocity(L, e, value) {
    const r = this.randInt(e.velLo, e.velHi);
    const f = Math.round(e.velLo + clamp(value, 0, 1) * (e.velHi - e.velLo));
    const v = L.velMode === 'follow' ? f : L.velMode === 'mix' ? Math.round((r + f) / 2) : r;
    return clamp(v, 1, 127);
  }

  _outsFor(L) {
    const enabled = this.midi.enabledNames();
    if (!L.outs || !L.outs.length) return enabled;
    return L.outs.filter((n) => enabled.includes(n));
  }

  // Either play now, or hold for the next clock division
  _emit(ev, now) {
    const clk = this.state.global.clock;
    if (clk.on && this.midi.clockAlive(now)) {
      if (this.quantQ.length < 128) this.quantQ.push(ev);
      return true;
    }
    return this.play(ev, now, false);
  }

  /** Actually send a note to its outputs, respecting the density caps. */
  play(ev, now, fromLoop) {
    const g = this.state.global;
    if (g.mute) return false;
    const rt = this.rateTimes;
    while (rt.length && now - rt[0] > 1000) rt.shift();
    if (rt.length >= g.maxRate) {
      this.stats.dropped++;
      return false;
    }
    let sent = 0;
    const playedOn = [];
    for (const out of ev.outs) {
      if (this.midi.isNoteActive(out, ev.ch, ev.note, now)) continue;
      if (this.midi.polyCount(out) >= g.maxPoly) {
        if (g.overflow === 'steal') this.midi.stealOldest(out);
        else { this.stats.dropped++; continue; }
      }
      if (this.midi.noteOn(out, ev.ch, ev.note, ev.vel, ev.dur)) {
        sent++;
        playedOn.push(out);
      }
    }
    if (!sent) return false;
    rt.push(now);
    this.stats.played++;
    if (!fromLoop) this._record(ev, now);
    this.hooks.onNote?.(ev, playedOn, fromLoop);
    return true;
  }

  _sendCC(L, m, v, now) {
    const s = clamp(L.ccSmooth, 0, 0.99);
    m.ccS = m.ccS === null ? v : m.ccS * s + v * (1 - s);
    const val = Math.round(L.ccLo + clamp(m.ccS, 0, 1) * (L.ccHi - L.ccLo));
    if (val === m.ccLast || now - m.ccT < 15) return;
    m.ccLast = val;
    m.ccT = now;
    const ch = clamp((L.ch | 0) - 1, 0, 15);
    for (const out of this._outsFor(L)) this.midi.cc(out, ch, L.cc, val);
  }

  // ---------------------------------------------------------------------------
  // MIDI clock (only when sync is on): release queued notes on the division
  // ---------------------------------------------------------------------------
  clockTick(ticks) {
    const div = this.state.global.clock.div | 0;
    const per = div === 4 ? 24 : div === 8 ? 12 : 6; // 24 ticks per quarter
    if (ticks % per !== 0 || !this.quantQ.length) return;
    const now = performance.now();
    const q = this.quantQ.splice(0);
    for (const ev of q) this.play(ev, now, false);
  }

  // ---------------------------------------------------------------------------
  // The 4-second loop (cassette-style)
  //   REC grabs the last N seconds of played notes and starts looping them.
  //   If nothing was played yet, it waits and records the next N seconds.
  // ---------------------------------------------------------------------------
  _record(ev, now) {
    // While the loop is armed, the recording window is read from this history
    this.history.push({ t: now, note: ev.note, vel: ev.vel, dur: ev.dur, ch: ev.ch, outs: ev.outs, lane: ev.lane });
  }

  loopRecord(now = performance.now()) {
    const len = this.state.global.loop.len * 1000;
    const from = now - len;
    const evs = this.history.filter((h) => h.t >= from).map((h) => ({ ...h, off: h.t - from }));
    if (evs.length) {
      this._loopStart(evs, now);
    } else {
      this.loopArm(now);
    }
  }

  /** Record forward: capture the next N seconds, then loop them */
  loopArm(now = performance.now()) {
    const L = this.loop;
    L.armed = true;
    L.armedFrom = now;
    L.playing = false;
    this.hooks.onLoop?.('armed');
  }

  _loopStart(evs, now) {
    const L = this.loop;
    L.events = evs;
    L.start = now;
    L.lastPos = -1;
    L.playing = true;
    L.armed = false;
    this.hooks.onLoop?.('playing', evs.length);
  }

  loopToggle(now = performance.now()) {
    const L = this.loop;
    if (L.playing) {
      L.playing = false;
      this.hooks.onLoop?.('stopped');
    } else if (L.events.length) {
      L.playing = true;
      L.start = now;
      L.lastPos = -1;
      this.hooks.onLoop?.('playing', L.events.length);
    } else {
      this.loopRecord(now);
    }
  }

  loopClear() {
    const L = this.loop;
    L.events = [];
    L.playing = false;
    L.armed = false;
    this.hooks.onLoop?.('cleared');
  }

  /** 0–1 position in the loop, for the UI */
  loopPosition(now = performance.now()) {
    const L = this.loop;
    const per = this.state.global.loop.len * 1000;
    if (L.armed) return Math.min(1, (now - L.armedFrom) / per);
    if (!L.playing) return 0;
    return ((now - L.start) % per) / per;
  }

  _loopTick(now) {
    const L = this.loop;
    const per = Math.max(100, this.state.global.loop.len * 1000);
    if (L.armed && now - L.armedFrom >= per) {
      const from = L.armedFrom;
      const evs = this.history.filter((h) => h.t >= from && h.t < from + per).map((h) => ({ ...h, off: h.t - from }));
      if (evs.length) this._loopStart(evs, now);
      else L.armedFrom = now; // still nothing: keep listening
      return;
    }
    if (!L.playing || !L.events.length) return;
    const pos = (now - L.start) % per;
    const prev = L.lastPos;
    const wrapped = pos < prev;
    for (const ev of L.events) {
      if (ev.off >= per) continue; // loop got shorter: these fall off the tape
      const due = wrapped ? ev.off > prev || ev.off <= pos : ev.off > prev && ev.off <= pos;
      if (due) this.play(ev, now, true);
    }
    L.lastPos = pos;
  }

  // ---------------------------------------------------------------------------
  // Housekeeping, ~every 10 ms (main.js runs the timer)
  // ---------------------------------------------------------------------------
  tick(now) {
    this.midi.prune(now);
    if (!this.state.global.mute) this._loopTick(now);

    if (now - this._tDrift >= 200) {
      this._driftTick();
      this._tDrift = now;
    }
    if (now - this._tEff >= 50) {
      this.recomputeEff();
      this._tEff = now;
    }
    if (now - this._tGlitch >= 100) {
      this._glitchTick((now - this._tGlitch) / 1000);
      this._tGlitch = now;
    }
    if (now - this._tHist >= 1000) {
      // keep 31 s of history (max loop length is 30 s), capped in size
      const cut = now - 31000;
      let i = 0;
      while (i < this.history.length && this.history[i].t < cut) i++;
      if (i) this.history.splice(0, i);
      if (this.history.length > 4000) this.history.splice(0, this.history.length - 4000);
      this._tHist = now;
    }
  }

  // Drift: every parameter offset takes a small random step, with a gentle
  // pull back toward zero so it wanders but doesn't get stuck at an edge.
  _driftTick() {
    const D = this.state.global.drift;
    if (!D.on) return;
    const step = D.speed * 0.25;
    for (const d of LANE_DEFS) {
      const o = this.off[d.id];
      for (const k of DRIFT_KEYS) o[k] = clamp(o[k] * 0.995 + (this.rng() * 2 - 1) * step, -1, 1);
    }
    this.chaosOff = clamp(this.chaosOff * 0.995 + (this.rng() * 2 - 1) * step, -1, 1);
  }

  // Glitch: each type rolls its own dice (chance per second), boosted by CHAOS
  _glitchTick(dt) {
    const G = this.state.global.glitch;
    if (!G.on || this.state.global.mute) return;
    const boost = 0.5 + this.chaosEff;
    const r = () => this.rng();
    if (r() < G.rate * dt * boost) {
      const rates = [0.25, 0.5, 0.75, 1.5, 2, 3, 0.1 + r() * 3.9];
      this.hooks.onGlitch?.('rate', { rate: rates[this.randInt(0, rates.length - 1)], ms: 200 + r() * 2300 });
    }
    if (r() < G.skip * dt * boost) {
      this.hooks.onGlitch?.('skip', { count: this.randInt(2, 6), step: 0.08 + r() * 0.35, gap: 50 + r() * 90 });
    }
    if (r() < G.freeze * dt * boost) {
      this.hooks.onGlitch?.('freeze', { ms: 80 + r() * 1400 });
    }
    if (r() < G.seek * dt * boost) {
      this.hooks.onGlitch?.('seek', { frac: r() });
    }
  }
}
