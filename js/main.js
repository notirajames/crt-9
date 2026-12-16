// =============================================================================
// CRT-9 · main.js
// App wiring and UI.
//
//   video ──► Analyzer ──► ChaosEngine ──► Midi ──► hardware / DAW / monitor
//                 ▲              │
//                 └── glitch ◄───┘  (glitches change the video, which changes
//                                    the analysis: a feedback loop on purpose)
//
// All settings live in one plain object, `state` (see defaultState() in
// chaos.js). The UI writes into it, the engine reads from it, presets are
// snapshots of it. Every control is addressed by its path in that object,
// e.g. "global.chaos" or "lanes.motion.prob", and MIDI Learn maps controller
// messages to those same paths.
//
// Tip: open the browser console and type `crt9` to poke at everything live.
// =============================================================================

import { Analyzer } from './analyzer.js';
import { TestPattern } from './testpattern.js';
import { ChaosEngine, LANE_DEFS, LANE_BY_ID, defaultState, deepMerge } from './chaos.js';
import { Midi, MONITOR_NAME } from './midi.js';
import { MonitorSynth, getAudioCtx } from './audio.js';
import * as Presets from './presets.js';
import { OutputWindow } from './output.js';

const SESSION_KEY = 'crt9.session.v1';
const UI_KEY = 'crt9.ui.v1';
const LOG_MAX = 200;

// -----------------------------------------------------------------------------
// Small helpers
// -----------------------------------------------------------------------------
const $ = (sel, root = document) => root.querySelector(sel);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Tiny element builder: h('div', {class:'x', onclick: fn}, 'text', child) */
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : String(kid));
  }
  return el;
}

function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function setPath(obj, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  const target = keys.reduce((o, k) => (o[k] ??= {}), obj);
  target[last] = value;
}

const fmt = {
  pct: (v) => Math.round(v * 100) + '%',
  dec2: (v) => (+v).toFixed(2),
  int: (v) => String(Math.round(v)),
  ms: (v) => (v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1) + 's' : Math.round(v) + 'ms'),
  sec: (v) => (+v).toFixed(1) + 's',
  perSec: (v) => (+v).toFixed(2) + '/s',
};

function timeStamp() {
  const d = new Date();
  const p = (n, l = 2) => String(n).padStart(l, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

// -----------------------------------------------------------------------------
// State (restored from the last session if there is one)
// -----------------------------------------------------------------------------
const state = deepMerge(defaultState(), Presets.loadJSON(SESSION_KEY, {}) || {});
state.global.mute = false;

// UI-only preferences (not part of presets)
const ui = Object.assign(
  { theme: 'green', overlay: true, log: true, logCC: false, collapsed: {}, plMode: 'order', audioAnalysis: false, audioMute: false, monitorVol: 0.6, zonesOpen: false },
  Presets.loadJSON(UI_KEY, {}) || {}
);

let dirty = false;
let uiDirty = false;
const markDirty = () => { dirty = true; };
const markUiDirty = () => { uiDirty = true; };

// -----------------------------------------------------------------------------
// Core objects
// -----------------------------------------------------------------------------
const video = $('#video');
video.preservesPitch = false; // speed jumps bend the pitch, like tape
video.mozPreservesPitch = false;
video.webkitPreservesPitch = false;

const testPattern = new TestPattern();
const analyzer = new Analyzer(video);
const synth = new MonitorSynth();
synth.setVolume(ui.monitorVol);
const midi = new Midi({ synth });
const outWin = new OutputWindow(video);

// Runtime UI bits the engine hooks write into
const laneUI = {};        // lane id → { strip, meter, marker, led, readout }
const ledT = {};          // lane id → last fire time
const zoneFlash = new Float64Array(16);
const logQueue = [];

const engine = new ChaosEngine({
  state,
  midi,
  hooks: {
    onNote(ev, outs, fromLoop) {
      if (!ui.log) return;
      const label = LANE_BY_ID[ev.lane]?.label || ev.lane;
      logQueue.push({
        cls: fromLoop ? 'loop' : '',
        text: `${timeStamp()} ${(fromLoop ? '⟲' + label : label).padEnd(10)} n${String(ev.note).padStart(3, '0')} v${String(ev.vel).padStart(3, '0')} ch${String(ev.ch + 1).padStart(2, '0')} ${fmt.ms(ev.dur).padStart(6)} → ${outs.map(shortName).join(', ')}`,
      });
    },
    onLaneFire(id) {
      ledT[id] = performance.now();
      const d = LANE_BY_ID[id];
      if (d.zone !== undefined) zoneFlash[d.zone] = ledT[id];
    },
    onGlitch: doGlitch,
    onLoop(what, n) {
      logLine(`LOOP ${what}${n ? ' · ' + n + ' events' : ''}`, 'sys');
    },
  },
});

analyzer.setGrid(state.global.gridCols, state.global.gridRows);
analyzer.onFrame = (f, now) => {
  engine.process(f, now);
  // keep the analyzer's event detectors in step with the lanes
  const th = engine.eventThresholds();
  analyzer.cutThreshold = th.cut;
  analyzer.flashThreshold = th.flash;
  analyzer.hitThreshold = th.hit;
};
analyzer.start();
setInterval(() => engine.tick(performance.now()), 10);

midi.onClock = (type, ticks) => {
  if (type === 'tick' && state.global.clock.on) engine.clockTick(ticks);
};

function shortName(n) {
  return n === MONITOR_NAME ? 'MONITOR' : n;
}

// =============================================================================
// Controls: every control is registered by its state path
// =============================================================================
const controls = new Map(); // path → { type, label, sync(), setNorm(n), ... }

function register(path, ctrl) {
  controls.set(path, ctrl);
  return ctrl;
}

function syncAll() {
  for (const c of controls.values()) c.sync?.();
}

/** Change a setting from anywhere (UI, MIDI, keyboard, presets) */
function setParam(path, value, fromUI = false) {
  setPath(state, path, value);
  onParamChanged(path, value);
  if (!fromUI) controls.get(path)?.sync?.();
  markDirty();
}

function onParamChanged(path, value) {
  if (path === 'global.seed') engine.setSeed(value);
  if (path === 'global.gridCols' || path === 'global.gridRows') {
    analyzer.setGrid(state.global.gridCols, state.global.gridRows);
    updateZoneVisibility();
  }
  if (path === 'global.glitch.fx') outWin.fxEnabled = !!value;
  if (path === 'global.glitch.on' && !value) restorePlayback();
  if (path === 'global.mute') $('#btn-mute').classList.toggle('on', !!value);
  engine.recomputeEff();
}

/** Slider. Options: min, max, step, log (logarithmic), fmt, cls */
function slider(path, label, o) {
  const { min, max, step = 1, log = false, fmt: f = fmt.dec2, cls = '' } = o;
  const val = h('span', { class: 'ctl-val' });
  const input = h('input', { type: 'range', min: 0, max: 1000, step: 1, 'aria-label': label });
  const toPos = (v) => (log ? (Math.log(v / min) / Math.log(max / min)) * 1000 : ((v - min) / (max - min)) * 1000);
  const fromPos = (p) => {
    let v = log ? min * Math.pow(max / min, p / 1000) : min + ((max - min) * p) / 1000;
    v = Math.round(v / step) * step;
    return +clamp(v, min, max).toFixed(6);
  };
  const el = h('label', { class: 'ctl slider learnable ' + cls, 'data-path': path, title: label },
    h('span', { class: 'ctl-name' }, label), input, val);
  input.addEventListener('input', () => {
    setParam(path, fromPos(+input.value), true);
    val.textContent = f(getPath(state, path));
  });
  register(path, {
    type: 'range', label, el,
    sync() {
      const v = getPath(state, path);
      input.value = toPos(v);
      val.textContent = f(v);
    },
    setNorm(n) { setParam(path, fromPos(n * 1000)); },
  }).sync();
  return el;
}

/** On/off button bound to a boolean */
function toggle(path, label, cls = '') {
  const el = h('button', { class: 'btn toggle learnable ' + cls, 'data-path': path, type: 'button' }, label);
  el.addEventListener('click', () => setParam(path, !getPath(state, path)));
  register(path, {
    type: 'toggle', label, el,
    sync() {
      const on = !!getPath(state, path);
      el.classList.toggle('on', on);
      el.setAttribute('aria-pressed', on);
    },
  }).sync();
  return el;
}

/** Drop-down. options: [[value, text], …] */
function select(path, label, options) {
  const sel = h('select', { 'aria-label': label }, options.map(([v, t]) => h('option', { value: v }, t)));
  const el = h('label', { class: 'ctl select learnable', 'data-path': path }, h('span', { class: 'ctl-name' }, label), sel);
  sel.addEventListener('change', () => {
    const cur = getPath(state, path);
    setParam(path, typeof cur === 'number' ? +sel.value : sel.value, true);
  });
  register(path, {
    type: 'select', label, el, options,
    sync() { sel.value = String(getPath(state, path)); },
    setIndex(i) {
      const opt = options[clamp(i, 0, options.length - 1)];
      const cur = getPath(state, path);
      setParam(path, typeof cur === 'number' ? +opt[0] : opt[0]);
    },
    index() { return options.findIndex(([v]) => String(v) === String(getPath(state, path))); },
  }).sync();
  return el;
}

/** Button that does something; MIDI-learnable as "action:<id>" */
function action(id, label, fn, cls = '', title = '') {
  const el = h('button', { class: 'btn learnable ' + cls, 'data-path': 'action:' + id, type: 'button', title }, label);
  el.addEventListener('click', fn);
  register('action:' + id, { type: 'action', label: label.replace(/<[^>]+>/g, ''), el, trigger: fn });
  return el;
}

/** Register an existing static button as an action */
function bindAction(el, id, label, fn) {
  el.addEventListener('click', fn);
  register('action:' + id, { type: 'action', label, el, trigger: fn });
}

/** The big CHAOS knob. Drag up/down, scroll, or double-click to reset. */
function knob(path, label, { min = 0, max = 1, reset = 0.25 } = {}) {
  const R = 52, C = 2 * Math.PI * R, ARC = 0.75 * C;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 140 140');
  const mk = (cls, r, w) => {
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', 70); c.setAttribute('cy', 70); c.setAttribute('r', r);
    c.setAttribute('class', cls); c.setAttribute('stroke-width', w);
    c.setAttribute('transform', 'rotate(135 70 70)');
    svg.appendChild(c);
    return c;
  };
  const track = mk('knob-track', R, 12);
  track.setAttribute('stroke-dasharray', `${ARC} ${C}`);
  const arc = mk('knob-arc', R, 12);
  const R2 = 64, C2 = 2 * Math.PI * R2;
  const eff = mk('knob-eff', R2, 3);
  const valText = h('div', { class: 'knob-val' });
  const el = h('div', { class: 'knob learnable', 'data-path': path, tabindex: 0, role: 'slider', 'aria-label': label },
    svg, h('div', { class: 'knob-center' }, h('div', { class: 'knob-label' }, label), valText));

  const set = (v) => setParam(path, +clamp(v, min, max).toFixed(3));
  let dragging = false, startY = 0, startV = 0;
  el.addEventListener('pointerdown', (e) => {
    dragging = true; startY = e.clientY; startV = getPath(state, path);
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const k = e.shiftKey ? 0.001 : 0.005;
    set(startV + (startY - e.clientY) * k * (max - min));
  });
  const end = () => { dragging = false; };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    set(getPath(state, path) - Math.sign(e.deltaY) * 0.02 * (max - min));
  }, { passive: false });
  el.addEventListener('dblclick', () => set(reset));

  const ctrl = register(path, {
    type: 'range', label, el,
    sync() {
      const v = (getPath(state, path) - min) / (max - min);
      arc.setAttribute('stroke-dasharray', `${ARC * v} ${C}`);
      valText.textContent = getPath(state, path).toFixed(2);
      el.setAttribute('aria-valuenow', getPath(state, path));
    },
    setNorm(n) { set(min + n * (max - min)); },
    /** outer ring = effective value (with drift) */
    showEffective(v) {
      const a = 0.75 * C2;
      eff.setAttribute('stroke-dasharray', `${a * clamp(v, 0, 1)} ${C2}`);
    },
  });
  ctrl.sync();
  return el;
}

function panel(title, ...kids) {
  return h('div', { class: 'panel' }, h('h2', {}, title), ...kids);
}

// =============================================================================
// Video, playlist and transport
// =============================================================================
const pl = { items: [], index: -1, nextId: 1 };
let userPlaying = false;   // what the performer wants (glitch freezes don't change it)
let glitchFrozen = false;
let rateTimer = null;

function current() {
  return pl.items[pl.index] || null;
}

function addTestPattern() {
  pl.items.push({ id: pl.nextId++, kind: 'test', name: 'TEST PATTERN (generated)' });
  renderPlaylist();
  if (pl.index < 0) loadIndex(pl.items.length - 1, false);
}

function addFiles(fileList) {
  const files = [...fileList].filter((f) => f.type.startsWith('video/') || /\.(mp4|m4v|webm|mov|mkv|ogv|avi)$/i.test(f.name));
  if (!files.length) return;
  const first = pl.items.length;
  for (const f of files) {
    // Local object URL: the file is played from disk, nothing is uploaded
    pl.items.push({ id: pl.nextId++, kind: 'file', name: f.name, url: URL.createObjectURL(f) });
  }
  logLine(`+ ${files.length} clip(s)`, 'sys');
  renderPlaylist();
  // If only the test pattern (or nothing) was loaded, jump to the new clip
  if (pl.index < 0 || current()?.kind === 'test') loadIndex(first, userPlaying);
}

function loadIndex(i, autoplay) {
  const it = pl.items[i];
  if (!it) return;
  restorePlayback();
  pl.index = i;
  testPattern.stop();
  if (it.kind === 'test') {
    video.removeAttribute('src');
    video.srcObject = testPattern.getStream();
    video.loop = false;
  } else {
    video.srcObject = null;
    video.src = it.url;
    video.loop = ui.plMode === 'one';
  }
  video.load?.();
  analyzer.reset();
  $('#video-msg').classList.add('hidden');
  logLine(`CLIP ${i + 1}: ${it.name}`, 'sys');
  renderPlaylist();
  if (autoplay) play();
  else updateTransport();
}

async function play() {
  ensureAudio();
  if (!current()) {
    if (!pl.items.length) return;
    loadIndex(0, false);
  }
  userPlaying = true;
  glitchFrozen = false;
  if (current().kind === 'test') testPattern.start();
  try {
    await video.play();
  } catch (err) {
    console.warn('[video] play() failed', err);
  }
  updateTransport();
}

function pause() {
  userPlaying = false;
  video.pause();
  testPattern.stop();
  updateTransport();
}

function togglePlay() {
  if (userPlaying) pause();
  else play();
}

function nextClip() {
  if (!pl.items.length) return;
  loadIndex((pl.index + 1) % pl.items.length, userPlaying);
}

function randomClip() {
  const n = pl.items.length;
  if (!n) return;
  let j = Math.floor(Math.random() * n);
  if (n > 1) while (j === pl.index) j = Math.floor(Math.random() * n);
  loadIndex(j, userPlaying);
}

function removeItem(i) {
  const it = pl.items[i];
  if (!it) return;
  const wasCurrent = i === pl.index;
  pl.items.splice(i, 1);
  if (it.url) URL.revokeObjectURL(it.url);
  if (wasCurrent) {
    pl.index = -1;
    if (pl.items.length) loadIndex(Math.min(i, pl.items.length - 1), userPlaying);
    else { video.pause(); video.removeAttribute('src'); video.srcObject = null; testPattern.stop(); userPlaying = false; }
  } else if (i < pl.index) {
    pl.index--;
  }
  renderPlaylist();
  updateTransport();
}

function moveItem(i, dir) {
  const j = i + dir;
  if (j < 0 || j >= pl.items.length) return;
  [pl.items[i], pl.items[j]] = [pl.items[j], pl.items[i]];
  if (pl.index === i) pl.index = j;
  else if (pl.index === j) pl.index = i;
  renderPlaylist();
}

video.addEventListener('ended', () => {
  if (ui.plMode === 'shuffle') randomClip();
  else if (ui.plMode === 'order') nextClip();
});
video.addEventListener('error', () => {
  const it = current();
  if (it?.kind === 'file') logLine(`CAN'T PLAY ${it.name} (format not supported by this browser?)`, 'err');
});

function renderPlaylist() {
  const ol = $('#playlist');
  ol.replaceChildren(
    ...pl.items.map((it, i) =>
      h('li', { class: i === pl.index ? 'current' : '' },
        h('button', { class: 'pl-name', type: 'button', onclick: () => loadIndex(i, true), title: 'Play this clip' },
          `${String(i + 1).padStart(2, '0')} ${it.name}`),
        h('button', { class: 'btn small', type: 'button', onclick: () => moveItem(i, -1), title: 'Move up' }, '▲'),
        h('button', { class: 'btn small', type: 'button', onclick: () => moveItem(i, 1), title: 'Move down' }, '▼'),
        h('button', { class: 'btn small', type: 'button', onclick: () => removeItem(i), title: 'Remove' }, '✕'))
    )
  );
  if (!pl.items.length) ol.append(h('li', { class: 'dim' }, 'Empty. Load videos or add the test pattern.'));
}

// --- Audio ---------------------------------------------------------------------
function ensureAudio() {
  const ctx = getAudioCtx();
  if (ctx && ui.audioAnalysis) analyzer.enableAudio(ctx, true);
}

// --- Glitch: what each glitch does to the player ------------------------------
function setRate(r) {
  if (current()?.kind === 'test') testPattern.rate = r;
  else video.playbackRate = r;
}

function restorePlayback() {
  clearTimeout(rateTimer);
  testPattern.rate = 1;
  video.playbackRate = 1;
  if (glitchFrozen) {
    glitchFrozen = false;
    if (userPlaying) play();
  }
}

function doGlitch(type, p) {
  const it = current();
  if (!it || !userPlaying || glitchFrozen) return;
  outWin.pulse(type);
  pulseVideoFx();
  const isTest = it.kind === 'test';
  if (type === 'rate') {
    setRate(p.rate);
    clearTimeout(rateTimer);
    rateTimer = setTimeout(() => setRate(1), p.ms);
    logLine(`GLITCH speed ×${p.rate.toFixed(2)} for ${fmt.ms(p.ms)}`, 'glitch');
  } else if (type === 'skip') {
    // "reverse-ish": several short jumps backwards in a row
    let n = p.count;
    const step = () => {
      if (current() !== it) return;
      if (isTest) testPattern.skipBack(p.step);
      else video.currentTime = Math.max(0, video.currentTime - p.step);
      if (--n > 0) setTimeout(step, p.gap);
    };
    step();
    logLine(`GLITCH skip back ×${p.count}`, 'glitch');
  } else if (type === 'freeze') {
    glitchFrozen = true;
    video.pause();
    testPattern.stop();
    setTimeout(() => {
      if (!glitchFrozen) return;
      glitchFrozen = false;
      if (userPlaying && current() === it) {
        if (isTest) testPattern.start();
        video.play().catch(() => {});
      }
    }, p.ms);
    logLine(`GLITCH freeze ${fmt.ms(p.ms)}`, 'glitch');
  } else if (type === 'seek') {
    if (isTest) testPattern.seek(p.frac);
    else if (isFinite(video.duration)) video.currentTime = p.frac * video.duration;
    logLine(`GLITCH seek → ${Math.round(p.frac * 100)}%`, 'glitch');
  }
}

let videoFxT = 0;
function pulseVideoFx() {
  videoFxT = performance.now();
  $('#video-wrap').classList.add('glitching');
}

// --- Transport bar -------------------------------------------------------------
const transportEls = {};
function buildTransport() {
  const t = $('#transport');
  transportEls.play = action('play', 'PLAY', togglePlay, 'big', 'Space');
  transportEls.time = h('span', { class: 'clip-time' }, '--:--');
  const fileBtn = action('load', 'LOAD', () => $('#file-input').click(), '', 'Load video files');
  transportEls.audio = h('button', { class: 'btn toggle', type: 'button', title: 'Analyse the video soundtrack (AUDIO lanes)' }, 'AUDIO FX');
  transportEls.audio.addEventListener('click', () => {
    ui.audioAnalysis = !ui.audioAnalysis;
    const ctx = getAudioCtx();
    if (ctx) analyzer.enableAudio(ctx, ui.audioAnalysis);
    markUiDirty();
    updateTransport();
  });
  transportEls.mute = action('audioMute', 'MUTE A/V', () => {
    ui.audioMute = !ui.audioMute;
    analyzer.setMuted(ui.audioMute);
    markUiDirty();
    updateTransport();
  }, 'toggle', 'Mute the video soundtrack (analysis keeps running)');
  transportEls.grid = h('button', { class: 'btn toggle', type: 'button', title: 'Show the zone grid on the video' }, 'GRID');
  transportEls.grid.addEventListener('click', () => { ui.overlay = !ui.overlay; markUiDirty(); updateTransport(); });
  t.append(
    transportEls.play,
    action('next', 'NEXT', nextClip, '', 'N'),
    action('random', 'RND', randomClip, '', 'R: random clip'),
    fileBtn,
    action('test', '+TEST', addTestPattern, '', 'Add the generated test pattern'),
    action('output', 'OUTPUT WINDOW', openOutput, '', 'Open the projector window (O)'),
    transportEls.audio,
    transportEls.mute,
    transportEls.grid,
    transportEls.time
  );
  analyzer.setMuted(ui.audioMute);
}

function updateTransport() {
  transportEls.play.textContent = userPlaying ? 'PAUSE' : 'PLAY';
  transportEls.play.classList.toggle('on', userPlaying);
  transportEls.audio.classList.toggle('on', ui.audioAnalysis);
  transportEls.mute.classList.toggle('on', ui.audioMute);
  transportEls.grid.classList.toggle('on', ui.overlay);
}

function openOutput() {
  if (!outWin.open()) {
    banner('The browser blocked the output window. Allow pop-ups for this site, then click OUTPUT WINDOW again.', 'warn');
  } else {
    outWin.fxEnabled = state.global.glitch.fx;
    logLine('OUTPUT window open · drag it to the projector, double-click for fullscreen', 'sys');
  }
}
outWin.onKey = (e) => onKey(e);

// Drag and drop onto the whole page
document.addEventListener('dragover', (e) => {
  e.preventDefault();
  $('#video-wrap').classList.add('drag');
});
document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) $('#video-wrap').classList.remove('drag');
});
document.addEventListener('drop', (e) => {
  e.preventDefault();
  $('#video-wrap').classList.remove('drag');
  if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
});
$('#file-input').addEventListener('change', (e) => {
  addFiles(e.target.files);
  e.target.value = '';
});

// =============================================================================
// Feature meters
// =============================================================================
const METERS = [
  { id: 'motion', label: 'MOTION', get: (f) => f.motion },
  { id: 'cut', label: 'CUT', get: (f) => f.cutStrength, event: (f) => f.cut },
  { id: 'bright', label: 'BRIGHT', get: (f) => f.brightness },
  { id: 'flash', label: 'FLASH', get: (f) => f.flashStrength, event: (f) => f.flash },
  { id: 'hue', label: 'HUE', get: (f) => f.hue, hue: true },
  { id: 'sat', label: 'SAT', get: (f) => f.sat },
  { id: 'edges', label: 'EDGES', get: (f) => f.edges },
  { id: 'loud', label: 'AUDIO', get: (f) => f.loud },
  { id: 'hit', label: 'HIT', get: (f) => f.hitStrength, event: (f) => f.hit },
];
const meterEls = {};
const meterHold = {}; // event meters decay instead of dropping to 0

function buildMeters() {
  const box = $('#meters');
  for (const m of METERS) {
    const fill = h('div', { class: 'meter-fill' });
    const val = h('span', { class: 'meter-val' }, '0.00');
    const led = h('span', { class: 'led' });
    const row = h('div', { class: 'meter' + (m.event ? ' event' : '') },
      h('span', { class: 'meter-name' }, m.label), h('div', { class: 'meter-bar' }, fill), m.event ? led : h('span', { class: 'led blank' }), val);
    meterEls[m.id] = { fill, val, led, row };
    meterHold[m.id] = 0;
    box.append(row);
  }
}

function renderMeters(now) {
  const f = analyzer.f;
  for (const m of METERS) {
    const e = meterEls[m.id];
    let v = m.get(f);
    if (m.event) {
      if (v > 0) { meterHold[m.id] = v; e.ledT = now; }
      else meterHold[m.id] *= 0.9;
      v = meterHold[m.id];
      e.led.style.opacity = clamp(1 - (now - (e.ledT || 0)) / 250, 0.08, 1);
    }
    e.fill.style.width = (v * 100).toFixed(1) + '%';
    if (m.hue) e.fill.style.background = `hsl(${Math.round(f.hue * 360)} 90% 55%)`;
    e.val.textContent = v.toFixed(2);
  }
}

// =============================================================================
// Global section
// =============================================================================
const loopEls = {};
let chaosKnob;

function buildGlobal() {
  const g = $('#global');

  // CHAOS --------------------------------------------------------------------
  chaosKnob = knob('global.chaos', 'CHAOS', { reset: 0.25 });
  g.append(
    h('div', { class: 'panel chaos-panel' },
      h('h2', {}, 'CHAOS'),
      h('div', { class: 'chaos-row' }, chaosKnob,
        h('div', { class: 'chaos-side' },
          h('p', { class: 'dim small' }, 'One knob: widens every range, raises every probability, lowers thresholds.'),
          h('p', { class: 'dim small' }, 'Drag · scroll · ←/→ · double-click resets.'),
          h('div', { id: 'chaos-eff', class: 'readout' }, '')))
    )
  );

  // DENSITY -------------------------------------------------------------------
  g.append(panel('DENSITY',
    h('div', { class: 'grid2' },
      slider('global.maxRate', 'NOTES/S', { min: 1, max: 200, step: 1, log: true, fmt: fmt.int }),
      slider('global.maxPoly', 'POLY/OUT', { min: 1, max: 64, step: 1, fmt: fmt.int }),
      select('global.overflow', 'WHEN FULL', [['drop', 'drop new notes'], ['steal', 'steal oldest']]))
  ));

  // LOOP ----------------------------------------------------------------------
  loopEls.bar = h('div', { class: 'loop-fill' });
  loopEls.status = h('span', { class: 'readout' }, 'empty');
  loopEls.rec = action('loopRec', 'REC', () => engine.loopRecord(), 'rec', 'L: grab the last N seconds');
  loopEls.play = action('loopPlay', 'PLAY', () => engine.loopToggle(), '', 'P: loop play / stop');
  g.append(panel('TAPE LOOP',
    h('div', { class: 'btn-row' }, loopEls.rec, loopEls.play, action('loopClear', 'CLEAR', () => engine.loopClear()), toggle('global.loop.auto', 'AUTO-REC')),
    slider('global.loop.len', 'LENGTH', { min: 0.5, max: 30, step: 0.1, log: true, fmt: fmt.sec }),
    h('div', { class: 'loop-bar' }, loopEls.bar),
    loopEls.status,
    h('p', { class: 'dim small' }, 'REC grabs the last N seconds of notes and loops them on top of the live triggers. If nothing played yet, it records the next N seconds. AUTO-REC arms it whenever a preset loads.')
  ));

  // GLITCH --------------------------------------------------------------------
  g.append(panel('GLITCH',
    h('div', { class: 'btn-row' }, toggle('global.glitch.on', 'GLITCH ON', 'big'), toggle('global.glitch.fx', 'FX IN OUTPUT')),
    h('div', { class: 'grid2' },
      slider('global.glitch.rate', 'SPEED JUMP', { min: 0, max: 1, step: 0.01, fmt: fmt.perSec }),
      slider('global.glitch.skip', 'SKIP BACK', { min: 0, max: 1, step: 0.01, fmt: fmt.perSec }),
      slider('global.glitch.freeze', 'FREEZE', { min: 0, max: 1, step: 0.01, fmt: fmt.perSec }),
      slider('global.glitch.seek', 'RANDOM SEEK', { min: 0, max: 1, step: 0.01, fmt: fmt.perSec })),
    h('p', { class: 'dim small' }, 'Chance per second for each glitch. Glitches change the picture, so they feed back into the triggers.')
  ));

  // DRIFT ---------------------------------------------------------------------
  g.append(panel('DRIFT',
    h('div', { class: 'btn-row' }, toggle('global.drift.on', 'DRIFT ON', 'big')),
    h('div', { class: 'grid2' },
      slider('global.drift.speed', 'SPEED', { min: 0.01, max: 1, step: 0.01, log: true }),
      slider('global.drift.depth', 'DEPTH', { min: 0, max: 1, step: 0.01, fmt: fmt.pct }),
      slider('global.drift.chaosMin', 'CHAOS MIN', { min: 0, max: 1, step: 0.01 }),
      slider('global.drift.chaosMax', 'CHAOS MAX', { min: 0, max: 1, step: 0.01 })),
    h('p', { class: 'dim small' }, 'Set it and let it run: lane settings and CHAOS wander slowly around where you put them. DEPTH = how far, CHAOS MIN/MAX = hard bounds.')
  ));

  // ZONES + SEED + CLOCK ------------------------------------------------------
  const seedInput = h('input', { type: 'text', id: 'seed', placeholder: 'blank = truly random', value: state.global.seed, spellcheck: 'false' });
  seedInput.addEventListener('change', () => setParam('global.seed', seedInput.value.trim()));
  register('global.seed', { type: 'text', label: 'SEED', sync() { seedInput.value = state.global.seed; } });
  const clockStatus = h('span', { class: 'readout', id: 'clock-status' }, 'no clock');
  g.append(panel('ZONES · SEED · CLOCK',
    h('div', { class: 'grid2' },
      slider('global.gridCols', 'ZONE COLS', { min: 1, max: 4, step: 1, fmt: fmt.int }),
      slider('global.gridRows', 'ZONE ROWS', { min: 1, max: 4, step: 1, fmt: fmt.int })),
    h('label', { class: 'ctl text' }, h('span', { class: 'ctl-name' }, 'SEED'), seedInput,
      h('button', { class: 'btn small', type: 'button', onclick: () => setParam('global.seed', ''), title: 'Back to true randomness' }, '✕')),
    h('div', { class: 'btn-row' },
      toggle('global.clock.on', 'CLOCK SYNC'),
      select('global.clock.div', 'GRID', [[16, '1/16'], [8, '1/8'], [4, '1/4']]),
      clockStatus),
    h('p', { class: 'dim small' }, 'Same seed + same video = same choices. CLOCK SYNC holds triggers until the next step of incoming MIDI clock (off by default: chaos is the point).')
  ));

  // OUTPUTS / INPUTS ----------------------------------------------------------
  const volSlider = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: ui.monitorVol, 'aria-label': 'Monitor volume' });
  volSlider.addEventListener('input', () => { ui.monitorVol = +volSlider.value; synth.setVolume(ui.monitorVol); markUiDirty(); });
  g.append(panel('MIDI OUTPUTS',
    h('div', { id: 'outputs', class: 'ports' }),
    h('label', { class: 'ctl slider' }, h('span', { class: 'ctl-name' }, 'MONITOR VOL'), volSlider, h('span', { class: 'ctl-val' }, '')),
    h('p', { class: 'dim small' }, 'Turn on as many as you like (e.g. a USB interface + a virtual port into the DAW). Each lane can be routed to some or all of them.')
  ));
  g.append(panel('MIDI INPUTS (CONTROLLERS)', h('div', { id: 'inputs', class: 'ports' }),
    h('div', { class: 'readout', id: 'last-in' }, 'last in: –')));

  // PRESETS -------------------------------------------------------------------
  const nameInput = h('input', { type: 'text', id: 'preset-name', placeholder: 'preset name', spellcheck: 'false' });
  const importInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  importInput.addEventListener('change', async () => {
    const file = importInput.files[0];
    importInput.value = '';
    if (!file) return;
    try {
      const incoming = await Presets.readPresetFile(file);
      for (const p of incoming) upsertPreset(p.name, p.state);
      logLine(`IMPORTED ${incoming.length} preset(s)`, 'sys');
    } catch (err) {
      banner('Could not import: ' + err.message, 'warn');
    }
  });
  g.append(panel('PRESETS',
    h('div', { class: 'btn-row' }, nameInput,
      h('button', { class: 'btn', type: 'button', onclick: () => savePresetNamed(nameInput.value) }, 'SAVE')),
    h('ol', { id: 'presets', class: 'presets' }),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn small', type: 'button', onclick: exportAll }, 'EXPORT ALL'),
      h('button', { class: 'btn small', type: 'button', onclick: () => importInput.click() }, 'IMPORT'),
      h('button', { class: 'btn small', type: 'button', onclick: restoreStarters }, 'RESTORE STARTERS'),
      importInput),
    h('p', { class: 'dim small' }, 'Keys 1–9 recall the first nine. Presets keep lanes, globals, MIDI mappings and output choice (by port name).')
  ));

  // MAPPINGS ------------------------------------------------------------------
  g.append(panel('MIDI LEARN MAPPINGS',
    h('ul', { id: 'mappings', class: 'mappings' }),
    h('div', { class: 'btn-row' }, h('button', { class: 'btn small', type: 'button', onclick: () => { state.mappings = {}; renderMappings(); markDirty(); } }, 'CLEAR ALL'))
  ));
}

// --- Ports ---------------------------------------------------------------------
function renderPorts() {
  const outBox = $('#outputs');
  outBox.replaceChildren(
    ...midi.listOutputs().map((o) => {
      const b = h('button', { class: 'btn toggle port' + (o.enabled ? ' on' : ''), type: 'button' }, (o.virtual ? '◉ ' : '') + o.name);
      b.addEventListener('click', () => {
        const set = new Set(state.outputs);
        if (set.has(o.name)) set.delete(o.name); else set.add(o.name);
        state.outputs = [...set];
        midi.setEnabledOutputs(state.outputs);
        if (o.virtual) getAudioCtx();
        markDirty();
        renderPorts();
        renderLaneOuts();
      });
      return b;
    })
  );
  // Remembered outputs that aren't plugged in right now
  for (const n of state.outputs) {
    if (!midi.outs.has(n)) outBox.append(h('div', { class: 'port missing dim' }, `✕ ${n} (not connected)`));
  }

  const inBox = $('#inputs');
  const ins = midi.listInputs();
  inBox.replaceChildren(
    ...ins.map((i) => {
      const b = h('button', { class: 'btn toggle port' + (i.enabled ? ' on' : ''), type: 'button' }, i.name);
      b.addEventListener('click', () => {
        const set = new Set(state.inputs);
        if (set.has(i.name)) set.delete(i.name); else set.add(i.name);
        state.inputs = [...set];
        midi.setEnabledInputs(state.inputs);
        markDirty();
        renderPorts();
      });
      return b;
    })
  );
  if (!ins.length) inBox.append(h('div', { class: 'dim small' }, midi.status === 'ready' ? 'No MIDI inputs connected.' : 'MIDI not available.'));
  updateMidiStatus();
}

midi.onPortsChanged = () => {
  midi.setEnabledOutputs(state.outputs);
  midi.setEnabledInputs(state.inputs);
  renderPorts();
  renderLaneOuts();
  logLine('MIDI ports changed · PANIC sent', 'sys');
};

function updateMidiStatus() {
  const el = $('#midi-status');
  const nOut = midi.enabledNames().length;
  const s = midi.status;
  let text, cls = '';
  if (s === 'ready') text = `MIDI READY · ${midi.outs.size - 1} out · ${midi.ins.size} in`;
  else if (s === 'init') text = 'MIDI: waiting for permission…';
  else { text = 'NO WEB MIDI · monitor synth only'; cls = 'warn'; }
  if (!nOut) { text += state.outputs.length ? ' · SELECTED OUTPUT NOT CONNECTED' : ' · NO OUTPUT SELECTED'; cls = 'warn'; }
  else text += ` · sending to ${nOut}`;
  el.textContent = text;
  el.className = 'status ' + cls;
}

// =============================================================================
// Lanes
// =============================================================================
function buildLanes() {
  const box = $('#lanes');
  const main = h('div', { class: 'lane-group' });
  const zoneBody = h('div', { class: 'lane-group' });
  const zoneHead = h('div', { class: 'zone-head' },
    h('button', { class: 'btn', type: 'button', id: 'zones-toggle', onclick: () => { ui.zonesOpen = !ui.zonesOpen; markUiDirty(); updateZoneVisibility(); } }, 'ZONES'),
    h('span', { class: 'dim small' }, 'one lane per grid cell (set the grid under ZONES · SEED · CLOCK)'),
    h('button', { class: 'btn small', type: 'button', onclick: copyZone1, title: 'Copy all ZONE 1 settings to the other zones' }, 'COPY Z1 → ALL'),
    h('button', { class: 'btn small', type: 'button', onclick: () => setZonesOn(true) }, 'ALL ON'),
    h('button', { class: 'btn small', type: 'button', onclick: () => setZonesOn(false) }, 'ALL OFF'));
  for (const d of LANE_DEFS) (d.zone === undefined ? main : zoneBody).append(laneStrip(d));
  box.append(main, zoneHead, zoneBody);

  $('#lane-tools').append(
    h('button', { class: 'btn small', type: 'button', onclick: () => setAllCollapsed(false) }, 'EXPAND ALL'),
    h('button', { class: 'btn small', type: 'button', onclick: () => setAllCollapsed(true) }, 'COLLAPSE ALL'));
  updateZoneVisibility();
  renderLaneOuts();
}

function laneStrip(d) {
  const p = `lanes.${d.id}`;
  const isEvent = d.kind === 'event';
  const meterFill = h('div', { class: 'meter-fill' });
  const marker = h('div', { class: 'meter-mark' });
  const led = h('span', { class: 'led' });
  const readout = h('span', { class: 'lane-readout' });
  const nameBtn = h('button', { class: 'lane-name', type: 'button', title: 'Expand / collapse' }, d.label);
  const outsBox = h('div', { class: 'lane-outs' });
  const collapsed = ui.collapsed[d.id] ?? true;

  const threshHelp = isEvent ? 'detector threshold (lower = more sensitive)'
    : d.kind === 'level' ? 'fires while the value is above this' : 'fires when the value changes by this much';

  const body = h('div', { class: 'lane-body' },
    h('div', { class: 'grid3' },
      slider(p + '.threshold', 'THRESH', { min: 0.005, max: 1, step: 0.005, fmt: fmt.dec2 }),
      slider(p + '.prob', 'PROB', { min: 0, max: 1, step: 0.01, fmt: fmt.pct }),
      isEvent ? h('span', { class: 'dim small' }, 'cooldown is automatic') : slider(p + '.gap', 'MIN GAP', { min: 10, max: 10000, step: 1, log: true, fmt: fmt.ms }),
      slider(p + '.noteLo', 'NOTE LO', { min: 0, max: 127, step: 1, fmt: fmt.int }),
      slider(p + '.noteHi', 'NOTE HI', { min: 0, max: 127, step: 1, fmt: fmt.int }),
      slider(p + '.nMin', 'NOTES MIN', { min: 1, max: 12, step: 1, fmt: fmt.int }),
      slider(p + '.nMax', 'NOTES MAX', { min: 1, max: 12, step: 1, fmt: fmt.int }),
      slider(p + '.velLo', 'VEL LO', { min: 1, max: 127, step: 1, fmt: fmt.int }),
      slider(p + '.velHi', 'VEL HI', { min: 1, max: 127, step: 1, fmt: fmt.int }),
      select(p + '.velMode', 'VELOCITY', [['random', 'random'], ['follow', 'follow value'], ['mix', 'mix']]),
      slider(p + '.durLo', 'DUR LO', { min: 10, max: 30000, step: 1, log: true, fmt: fmt.ms }),
      slider(p + '.durHi', 'DUR HI', { min: 10, max: 30000, step: 1, log: true, fmt: fmt.ms }),
      select(p + '.chMode', 'CHANNEL', [['fixed', 'fixed'], ['random', 'random / note']]),
      slider(p + '.ch', 'CH', { min: 1, max: 16, step: 1, fmt: fmt.int }),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn small', type: 'button', title: 'Long notes: 8–30 s', onclick: () => { setParam(p + '.durLo', 8000); setParam(p + '.durHi', 30000); } }, 'DRONE'),
        h('button', { class: 'btn small', type: 'button', title: 'Short hits: 20–200 ms', onclick: () => { setParam(p + '.durLo', 20); setParam(p + '.durHi', 200); } }, 'HITS'),
        h('button', { class: 'btn small', type: 'button', title: 'Full range 0–127', onclick: () => { setParam(p + '.noteLo', 0); setParam(p + '.noteHi', 127); } }, '0–127'))),
    h('div', { class: 'lane-sub' }, h('span', { class: 'ctl-name' }, 'OUTPUTS'), outsBox),
    h('div', { class: 'grid3' },
      select(p + '.mode', 'SENDS', [['notes', 'notes'], ['cc', 'CC only'], ['both', 'notes + CC']]),
      slider(p + '.cc', 'CC #', { min: 0, max: 127, step: 1, fmt: fmt.int }),
      slider(p + '.ccSmooth', 'SMOOTH', { min: 0, max: 0.98, step: 0.01 }),
      slider(p + '.ccLo', 'CC MIN', { min: 0, max: 127, step: 1, fmt: fmt.int }),
      slider(p + '.ccHi', 'CC MAX', { min: 0, max: 127, step: 1, fmt: fmt.int })),
    h('p', { class: 'dim small' }, `THRESH: ${threshHelp}.${d.audio ? ' Needs AUDIO FX on (transport bar).' : ''} CC is sent on the lane's CH.`)
  );

  const strip = h('div', { class: 'lane' + (collapsed ? ' collapsed' : ''), 'data-lane': d.id },
    h('div', { class: 'lane-head' },
      toggle(p + '.on', 'ON', 'lane-on'),
      nameBtn,
      h('div', { class: 'meter-bar lane-meter' }, meterFill, d.kind === 'change' ? null : marker),
      led,
      readout),
    body);

  nameBtn.addEventListener('click', () => {
    strip.classList.toggle('collapsed');
    ui.collapsed[d.id] = strip.classList.contains('collapsed');
    markUiDirty();
  });
  laneUI[d.id] = { strip, meterFill, marker, led, readout, outsBox };
  return strip;
}

/** Output chips inside each lane: ALL, or a chosen subset */
function renderLaneOuts() {
  const enabled = midi.enabledNames();
  for (const d of LANE_DEFS) {
    const L = state.lanes[d.id];
    const box = laneUI[d.id]?.outsBox;
    if (!box) continue;
    const all = !L.outs.length;
    const chips = [h('button', { class: 'chip' + (all ? ' on' : ''), type: 'button', onclick: () => { L.outs = []; markDirty(); renderLaneOuts(); } }, 'ALL')];
    for (const n of enabled) {
      const on = !all && L.outs.includes(n);
      chips.push(h('button', {
        class: 'chip' + (on ? ' on' : ''), type: 'button',
        onclick: () => {
          const set = new Set(L.outs);
          if (set.has(n)) set.delete(n); else set.add(n);
          L.outs = [...set];
          markDirty();
          renderLaneOuts();
        },
      }, shortName(n)));
    }
    // Routed outputs that are currently off or unplugged
    for (const n of L.outs) if (!enabled.includes(n)) chips.push(h('span', { class: 'chip missing' }, shortName(n) + ' (off)'));
    if (!enabled.length) chips.push(h('span', { class: 'dim small' }, 'no outputs enabled'));
    box.replaceChildren(...chips);
  }
}

function updateZoneVisibility() {
  const n = state.global.gridCols * state.global.gridRows;
  for (const d of LANE_DEFS) {
    if (d.zone === undefined) continue;
    laneUI[d.id].strip.classList.toggle('hidden', !ui.zonesOpen || d.zone >= n);
  }
  const t = $('#zones-toggle');
  if (t) {
    t.textContent = `${ui.zonesOpen ? '▾' : '▸'} ZONES (${state.global.gridCols}×${state.global.gridRows})`;
    t.classList.toggle('on', ui.zonesOpen);
  }
}

function setAllCollapsed(c) {
  for (const d of LANE_DEFS) {
    laneUI[d.id].strip.classList.toggle('collapsed', c);
    ui.collapsed[d.id] = c;
  }
  markUiDirty();
}

function copyZone1() {
  const src = state.lanes.z0;
  for (let i = 1; i < 16; i++) {
    const cc = state.lanes['z' + i].cc;
    state.lanes['z' + i] = { ...JSON.parse(JSON.stringify(src)), cc }; // keep each zone's own CC number
  }
  syncAll();
  renderLaneOuts();
  markDirty();
}

function setZonesOn(on) {
  for (let i = 0; i < 16; i++) state.lanes['z' + i].on = on;
  syncAll();
  markDirty();
}

function renderLanes(now, slow) {
  const f = analyzer.f;
  const zones = state.global.gridCols * state.global.gridRows;
  for (const d of LANE_DEFS) {
    const u = laneUI[d.id];
    if (d.zone !== undefined && (d.zone >= zones || !ui.zonesOpen)) continue;
    const L = state.lanes[d.id];
    const e = engine.eff[d.id];
    let v = d.get(f);
    if (d.kind === 'event') { u.hold = v > 0 ? v : (u.hold || 0) * 0.9; v = u.hold; }
    u.meterFill.style.width = (v * 100).toFixed(1) + '%';
    if (d.kind !== 'change') u.marker.style.left = (e.threshold * 100).toFixed(1) + '%';
    u.led.style.opacity = clamp(1 - (now - (ledT[d.id] || 0)) / 200, 0.08, 1);
    if (slow) {
      u.strip.classList.toggle('off', !L.on);
      let t = `p${Math.round(e.prob * 100)}% · ${e.noteLo}–${e.noteHi} · ${fmt.ms(e.durLo)}–${fmt.ms(e.durHi)}`;
      if (L.mode !== 'notes') t += ` · CC${L.cc}=${Math.max(0, engine.mem[d.id].ccLast)}`;
      u.readout.textContent = t;
    }
  }
}

// =============================================================================
// Zone overlay on the video
// =============================================================================
const overlay = $('#overlay');
const octx = overlay.getContext('2d');

function drawOverlay(now) {
  const wrap = $('#video-wrap');
  const dpr = window.devicePixelRatio || 1;
  const W = Math.round(wrap.clientWidth * dpr), H = Math.round(wrap.clientHeight * dpr);
  if (overlay.width !== W || overlay.height !== H) { overlay.width = W; overlay.height = H; }
  octx.clearRect(0, 0, W, H);
  if (!ui.overlay || !video.videoWidth) return;

  // Where the picture actually sits inside the box (object-fit: contain)
  const s = Math.min(W / video.videoWidth, H / video.videoHeight);
  const dw = video.videoWidth * s, dh = video.videoHeight * s;
  const dx = (W - dw) / 2, dy = (H - dh) / 2;
  const cols = state.global.gridCols, rows = state.global.gridRows;
  const fg = getComputedStyle(document.body).getPropertyValue('--fg').trim() || '#39ff7a';
  const f = analyzer.f;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const z = r * cols + c;
      const x = dx + (dw / cols) * c, y = dy + (dh / rows) * r;
      const fire = clamp(1 - (now - zoneFlash[z]) / 300, 0, 1);
      const on = state.lanes['z' + z].on;
      octx.globalAlpha = (on ? 0.25 : 0.1) * f.zones[z].motion + fire * 0.55;
      octx.fillStyle = fg;
      octx.fillRect(x, y, dw / cols, dh / rows);
      octx.globalAlpha = on ? 0.6 : 0.25;
      octx.strokeStyle = fg;
      octx.lineWidth = dpr;
      octx.strokeRect(x + 0.5, y + 0.5, dw / cols - 1, dh / rows - 1);
      octx.globalAlpha = on ? 0.9 : 0.4;
      octx.font = `${12 * dpr}px monospace`;
      octx.fillText('Z' + (z + 1), x + 6 * dpr, y + 16 * dpr);
    }
  }
  // Flash the border on cuts and flashes
  const ev = Math.max(clamp(1 - (now - (ledT.cut || 0)) / 200, 0, 1), clamp(1 - (now - (ledT.flash || 0)) / 200, 0, 1));
  if (ev > 0) {
    octx.globalAlpha = ev;
    octx.lineWidth = 6 * dpr;
    octx.strokeRect(dx + 3 * dpr, dy + 3 * dpr, dw - 6 * dpr, dh - 6 * dpr);
  }
  octx.globalAlpha = 1;
}

// =============================================================================
// MIDI Learn and controller input
// =============================================================================
let learnMode = false;
let learnPath = null;
const lastCCVal = {}; // for rising-edge detection on buttons/toggles

function setLearn(on) {
  learnMode = on;
  learnPath = null;
  document.body.classList.toggle('learning', on);
  $('#learn-bar').classList.toggle('hidden', !on);
  $('#btn-learn').classList.toggle('on', on);
  document.querySelectorAll('.learn-armed').forEach((el) => el.classList.remove('learn-armed'));
  $('#learn-target').textContent = '';
  if (on && !state.inputs.length) {
    $('#learn-target').textContent = '(enable a controller under MIDI INPUTS first)';
  }
}

// In learn mode, clicks on learnable controls pick a target instead of acting
function learnPick(e) {
  if (!learnMode) return;
  const el = e.target.closest('.learnable');
  if (!el || !el.dataset.path) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.type !== 'pointerdown') return;
  document.querySelectorAll('.learn-armed').forEach((x) => x.classList.remove('learn-armed'));
  el.classList.add('learn-armed');
  learnPath = el.dataset.path;
  $('#learn-target').textContent = '→ ' + describePath(learnPath) + ' · now move a knob / hit a pad';
}
document.addEventListener('pointerdown', learnPick, true);
document.addEventListener('click', learnPick, true);

function describePath(path) {
  const c = controls.get(path);
  const m = path.match(/^lanes\.(\w+)\./);
  const lane = m ? (LANE_BY_ID[m[1]]?.label || m[1]) + ' ' : '';
  return lane + (c?.label || path);
}

midi.onInput = (data, inputName) => {
  const type = data[0] & 0xf0, ch = data[0] & 0x0f;
  let key, val, kind, isOff = false;
  if (type === 0xb0) { key = `cc:${ch}:${data[1]}`; val = data[2] / 127; kind = 'cc'; }
  else if (type === 0x90 && data[2] > 0) { key = `note:${ch}:${data[1]}`; val = data[2] / 127; kind = 'note'; }
  else if (type === 0x80 || type === 0x90) { key = `note:${ch}:${data[1]}`; isOff = true; kind = 'note'; }
  else return;

  $('#last-in').textContent = `last in: ${inputName} · ${kind.toUpperCase()} ch${ch + 1} #${data[1]} = ${data[2]}`;

  if (learnMode && learnPath && !isOff) {
    // Remove any older mapping to the same key, then map
    state.mappings[key] = learnPath;
    logLine(`LEARNED ${kind.toUpperCase()} ch${ch + 1} #${data[1]} → ${describePath(learnPath)}`, 'sys');
    document.querySelectorAll('.learn-armed').forEach((x) => { x.classList.remove('learn-armed'); x.classList.add('learn-ok'); setTimeout(() => x.classList.remove('learn-ok'), 600); });
    learnPath = null;
    $('#learn-target').textContent = 'mapped ✓ · click another control, or DONE';
    renderMappings();
    markDirty();
    return;
  }

  const path = state.mappings[key];
  if (!path) return;
  const c = controls.get(path);
  if (!c) return;
  const prev = lastCCVal[key] ?? 0;
  if (kind === 'cc') lastCCVal[key] = val;
  const rising = kind === 'note' ? !isOff : prev < 0.5 && val >= 0.5;

  if (c.type === 'range') {
    if (!isOff) c.setNorm(val);
  } else if (c.type === 'toggle') {
    if (rising) setParam(path, !getPath(state, path));
  } else if (c.type === 'select') {
    if (kind === 'cc') c.setIndex(Math.floor(val * (c.options.length - 0.001)));
    else if (rising) c.setIndex((c.index() + 1) % c.options.length);
  } else if (c.type === 'action') {
    if (rising) c.trigger();
  }
};

function renderMappings() {
  const ul = $('#mappings');
  const entries = Object.entries(state.mappings);
  ul.replaceChildren(
    ...entries.map(([key, path]) => {
      const [kind, ch, num] = key.split(':');
      return h('li', {},
        h('span', {}, `${kind.toUpperCase()} ch${+ch + 1} #${num}`),
        h('span', { class: 'arrow' }, '→'),
        h('span', { class: 'map-target' }, describePath(path)),
        h('button', { class: 'btn small', type: 'button', onclick: () => { delete state.mappings[key]; renderMappings(); markDirty(); } }, '✕'));
    })
  );
  if (!entries.length) ul.append(h('li', { class: 'dim small' }, 'None yet. Press MIDI LEARN, click a control, move a knob.'));
}

// =============================================================================
// Presets
// =============================================================================
let presets = Presets.loadPresets();
if (!presets) {
  presets = Presets.starterPresets();
  Presets.savePresets(presets);
}

function renderPresets() {
  const ol = $('#presets');
  ol.replaceChildren(
    ...presets.map((p, i) =>
      h('li', {},
        h('span', { class: 'preset-num' }, i < 9 ? String(i + 1) : '·'),
        h('button', { class: 'pl-name', type: 'button', onclick: () => applyPreset(p), title: 'Recall' }, p.name),
        h('button', { class: 'btn small', type: 'button', title: 'Export as JSON', onclick: () => Presets.downloadJSON(`crt9-${slug(p.name)}.json`, { app: 'CRT-9', ...p }) }, '⤓'),
        h('button', { class: 'btn small', type: 'button', title: 'Move up', onclick: () => movePreset(i, -1) }, '▲'),
        h('button', { class: 'btn small', type: 'button', title: 'Delete', onclick: () => { if (confirm(`Delete preset "${p.name}"?`)) { presets.splice(i, 1); Presets.savePresets(presets); renderPresets(); } } }, '✕')))
  );
  if (!presets.length) ol.append(h('li', { class: 'dim small' }, 'No presets.'));
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'preset';

function movePreset(i, dir) {
  const j = i + dir;
  if (j < 0 || j >= presets.length) return;
  [presets[i], presets[j]] = [presets[j], presets[i]];
  Presets.savePresets(presets);
  renderPresets();
}

function upsertPreset(name, st) {
  const i = presets.findIndex((p) => p.name === name);
  if (i >= 0) presets[i] = { name, state: st };
  else presets.push({ name, state: st });
  if (!Presets.savePresets(presets)) banner('Could not save presets (browser storage full or blocked). Use EXPORT to keep a copy.', 'warn');
  renderPresets();
}

function savePresetNamed(name) {
  name = (name || '').trim() || `Preset ${presets.length + 1}`;
  upsertPreset(name, Presets.snapshot(state));
  $('#preset-name').value = '';
  logLine(`SAVED preset "${name}"`, 'sys');
}

function applyPreset(p) {
  midi.panic();
  const next = deepMerge(defaultState(), p.state);
  // Starter presets (and presets saved with nothing selected) keep your
  // current outputs, inputs and mappings
  if (!p.state.outputs?.length) next.outputs = state.outputs.slice();
  if (!p.state.inputs?.length) next.inputs = state.inputs.slice();
  if (!p.state.mappings) next.mappings = state.mappings;
  next.global.mute = state.global.mute;
  for (const k of Object.keys(next)) state[k] = next[k];
  afterStateReplaced();
  logLine(`PRESET "${p.name}"`, 'sys');
}

function afterStateReplaced() {
  midi.setEnabledOutputs(state.outputs);
  midi.setEnabledInputs(state.inputs);
  analyzer.setGrid(state.global.gridCols, state.global.gridRows);
  outWin.fxEnabled = state.global.glitch.fx;
  engine.resetRuntime();
  if (!state.global.glitch.on) restorePlayback();
  syncAll();
  renderPorts();
  renderLaneOuts();
  renderMappings();
  updateZoneVisibility();
  markDirty();
}

function exportAll() {
  Presets.downloadJSON('crt9-presets.json', { app: 'CRT-9', version: 1, exported: new Date().toISOString(), presets });
}

function restoreStarters() {
  for (const p of Presets.starterPresets()) upsertPreset(p.name, p.state);
  logLine('Starter presets restored', 'sys');
}

// =============================================================================
// PANIC
// =============================================================================
function panic() {
  midi.panic();
  if (engine.loop.playing) engine.loopToggle();
  engine.quantQ.length = 0;
  const b = $('#btn-panic');
  b.classList.add('fired');
  setTimeout(() => b.classList.remove('fired'), 300);
  logLine('PANIC · all notes off · CC123 + CC120 on 16 channels', 'err');
}

window.addEventListener('beforeunload', () => {
  midi.panic();
  saveNow();
});

// =============================================================================
// Keyboard
// =============================================================================
function onKey(e) {
  const t = e.target;
  const typing = t && (t.tagName === 'INPUT' && /^(text|number|search)$/.test(t.type) || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
  if (e.key === 'Escape') {
    e.preventDefault();
    panic();
    if (learnMode) setLearn(false);
    $('#help').classList.add('hidden');
    if (typing) t.blur();
    return;
  }
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key;
  const nudge = (d) => setParam('global.chaos', +clamp(state.global.chaos + d * (e.shiftKey ? 5 : 1), 0, 1).toFixed(3));
  let handled = true;
  switch (k) {
    case ' ': togglePlay(); break;
    case 'n': case 'N': nextClip(); break;
    case 'r': case 'R': randomClip(); break;
    case 'l': case 'L': engine.loopRecord(); break;
    case 'p': case 'P': engine.loopToggle(); break;
    case 'g': case 'G': setParam('global.glitch.on', !state.global.glitch.on); break;
    case 'd': case 'D': setParam('global.drift.on', !state.global.drift.on); break;
    case 'm': case 'M': setParam('global.mute', !state.global.mute); break;
    case 'o': case 'O': openOutput(); break;
    case '?': $('#help').classList.toggle('hidden'); break;
    case 'ArrowRight': case 'ArrowUp': nudge(0.02); break;
    case 'ArrowLeft': case 'ArrowDown': nudge(-0.02); break;
    default:
      if (/^[1-9]$/.test(k)) {
        const p = presets[+k - 1];
        if (p) applyPreset(p);
      } else handled = false;
  }
  if (handled) {
    e.preventDefault();
    // Keep Space from also "clicking" whatever button has focus
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  }
}
window.addEventListener('keydown', onKey);

// =============================================================================
// Event log
// =============================================================================
function logLine(text, cls = '') {
  logQueue.push({ text: `${timeStamp()} ${text}`, cls });
}

function flushLog() {
  if (!logQueue.length) return;
  const box = $('#log');
  const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 20;
  const items = logQueue.splice(0, logQueue.length).slice(-LOG_MAX);
  const frag = document.createDocumentFragment();
  for (const it of items) frag.append(h('div', { class: 'log-line ' + it.cls }, it.text));
  box.append(frag);
  while (box.childElementCount > LOG_MAX) box.firstElementChild.remove();
  if (atBottom) box.scrollTop = box.scrollHeight;
}

function buildLogControls() {
  const b = h('button', { class: 'btn small toggle' + (ui.log ? ' on' : ''), type: 'button' }, 'NOTES');
  b.addEventListener('click', () => {
    ui.log = !ui.log;
    b.classList.toggle('on', ui.log);
    $('#log-panel').classList.toggle('log-off', !ui.log);
    markUiDirty();
  });
  $('#log-panel').classList.toggle('log-off', !ui.log);
  $('#log-controls').append(b, h('button', { class: 'btn small', type: 'button', onclick: () => $('#log').replaceChildren() }, 'CLEAR'));
}

// =============================================================================
// Banner / messages
// =============================================================================
function banner(msg, cls = '') {
  const b = $('#banner');
  b.className = 'banner ' + cls;
  b.replaceChildren(h('span', {}, msg), h('button', { class: 'btn small', type: 'button', onclick: () => b.classList.add('hidden') }, 'OK'));
}

function showMidiProblem() {
  const s = midi.status;
  if (s === 'insecure') {
    banner('Web MIDI needs a secure page. Open CRT-9 from GitHub Pages (https) or from http://localhost (run "python3 -m http.server" in the folder). Opening index.html as a file will not work.', 'warn');
  } else if (s === 'unsupported') {
    banner('This browser has no Web MIDI. Use Chrome or Edge on desktop (Safari does not support it; Firefox needs its site-permission add-on). You can still test with the built-in MONITOR synth.', 'warn');
  } else if (s === 'denied') {
    banner(`MIDI access was refused (${midi.error?.name || 'blocked'}). Click the lock icon in the address bar, allow MIDI devices, then reload. In Firefox, accept the site-permission add-on prompt. The MONITOR synth still works.`, 'warn');
  }
}

// =============================================================================
// Render loop (UI only; analysis has its own loop)
// =============================================================================
let lastSlow = 0;
function render(now) {
  renderMeters(now);
  const slow = now - lastSlow > 250;
  renderLanes(now, slow);
  drawOverlay(now);
  chaosKnob && controls.get('global.chaos').showEffective(engine.chaosEff);
  flushLog();

  // Loop position bar
  const L = engine.loop;
  loopEls.bar.style.width = (engine.loopPosition(now) * 100).toFixed(1) + '%';
  loopEls.bar.classList.toggle('armed', L.armed);

  if (videoFxT && now - videoFxT > 250) { $('#video-wrap').classList.remove('glitching'); videoFxT = 0; }

  if (slow) {
    lastSlow = now;
    const rt = engine.rateTimes;
    let n = 0;
    for (let i = rt.length - 1; i >= 0 && now - rt[i] <= 1000; i--) n++;
    $('#stats').textContent = `${n} n/s · ${midi.totalActive()} on · ${engine.stats.dropped} dropped`;
    $('#chaos-eff').textContent = state.global.drift.on ? `effective ${engine.chaosEff.toFixed(2)} (drifting)` : `effective ${engine.chaosEff.toFixed(2)}`;
    loopEls.status.textContent = L.armed ? 'REC… waiting for notes' : L.playing ? `PLAYING · ${L.events.length} events` : L.events.length ? `stopped · ${L.events.length} events` : 'empty';
    loopEls.rec.classList.toggle('on', L.armed);
    loopEls.play.classList.toggle('on', L.playing);
    loopEls.play.textContent = L.playing ? 'STOP' : 'PLAY';
    const cs = $('#clock-status');
    cs.textContent = midi.clockAlive(now) ? `clock ${midi.clock.bpm.toFixed(1)} bpm` : 'no clock';
    if (video.duration && isFinite(video.duration)) {
      const m = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
      transportEls.time.textContent = `${m(video.currentTime)} / ${m(video.duration)}`;
    } else transportEls.time.textContent = current()?.kind === 'test' ? `${testPattern.t.toFixed(1)}s` : '--:--';
    if (current() && userPlaying !== !video.paused && !glitchFrozen) updateTransport();
  }
  requestAnimationFrame(render);
}

// =============================================================================
// Persistence: autosave the session, so a browser restart picks up where you left
// =============================================================================
function saveNow() {
  if (dirty) { Presets.saveJSON(SESSION_KEY, Presets.snapshot(state)); dirty = false; }
  if (uiDirty) { Presets.saveJSON(UI_KEY, ui); uiDirty = false; }
}
setInterval(saveNow, 1000);

// =============================================================================
// Start up
// =============================================================================
function applyTheme() {
  document.body.classList.toggle('amber', ui.theme === 'amber');
  $('#btn-theme').textContent = ui.theme === 'amber' ? 'GREEN' : 'AMBER';
}

function boot() {
  applyTheme();
  $('#btn-theme').addEventListener('click', () => { ui.theme = ui.theme === 'amber' ? 'green' : 'amber'; applyTheme(); markUiDirty(); });
  $('#btn-help').addEventListener('click', () => $('#help').classList.toggle('hidden'));
  $('#btn-help-close').addEventListener('click', () => $('#help').classList.add('hidden'));
  $('#btn-learn').addEventListener('click', () => setLearn(!learnMode));
  $('#btn-learn-done').addEventListener('click', () => setLearn(false));
  bindAction($('#btn-panic'), 'panic', 'PANIC', panic);
  bindAction($('#btn-mute'), 'mute', 'MUTE TRIGGERS', () => setParam('global.mute', !state.global.mute));

  // The playlist mode selector lives in the playlist header
  const modeSel = h('select', { 'aria-label': 'Playlist mode' },
    h('option', { value: 'order' }, 'play in order'), h('option', { value: 'one' }, 'loop one'), h('option', { value: 'shuffle' }, 'shuffle'));
  modeSel.value = ui.plMode;
  modeSel.addEventListener('change', () => { ui.plMode = modeSel.value; video.loop = ui.plMode === 'one' && current()?.kind === 'file'; markUiDirty(); });
  $('#pl-mode-slot').append(modeSel);

  buildTransport();
  buildMeters();
  buildGlobal();
  buildLanes();
  buildLogControls();
  renderPresets();
  renderMappings();
  renderPorts();
  updateTransport();
  outWin.fxEnabled = state.global.glitch.fx;

  // Resume audio on the first interaction (browsers require a gesture)
  document.addEventListener('pointerdown', () => getAudioCtx(), { once: true });

  // The test pattern is ready from the start, so the app does something
  // even with no footage
  addTestPattern();

  midi.setEnabledOutputs(state.outputs);
  midi.setEnabledInputs(state.inputs);
  midi.init().then(() => {
    midi.setEnabledOutputs(state.outputs);
    midi.setEnabledInputs(state.inputs);
    renderPorts();
    renderLaneOuts();
    showMidiProblem();
    logLine(`MIDI ${midi.status}`, 'sys');
  });

  logLine('CRT-9 ready · Space = play · Esc = PANIC · ? = shortcuts', 'sys');
  requestAnimationFrame(render);
}

boot();

// For tinkering in the browser console
window.crt9 = { state, engine, midi, analyzer, synth, testPattern, outWin, presets: () => presets, applyPreset, panic };
