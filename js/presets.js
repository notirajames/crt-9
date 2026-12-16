// =============================================================================
// CRT-9 · presets.js
// Save / recall named presets in localStorage, export/import as JSON files,
// and the three starter presets.
//
// A preset is { name, state } where state holds lanes, global settings,
// MIDI mappings and output/input selection (by port name).
// Everything touching localStorage is wrapped in try/catch: private windows
// or full storage must never crash the show.
// =============================================================================

import { LANE_DEFS } from './chaos.js';

const PRESETS_KEY = 'crt9.presets.v1';

export function loadJSON(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (err) {
    console.warn('[presets] could not read', key, err);
    return fallback;
  }
}

export function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    console.warn('[presets] could not save', key, err);
    return false;
  }
}

/** @returns {Array<{name:string,state:object}>|null} null on first run */
export function loadPresets() {
  const list = loadJSON(PRESETS_KEY, null);
  return Array.isArray(list) ? list.filter(isPreset) : null;
}

export function savePresets(list) {
  return saveJSON(PRESETS_KEY, list);
}

function isPreset(p) {
  return p && typeof p.name === 'string' && p.state && typeof p.state === 'object';
}

/** Strip runtime-only fields before saving */
export function snapshot(state) {
  const s = JSON.parse(JSON.stringify(state));
  if (s.global) delete s.global.mute;
  return s;
}

// --- Files -------------------------------------------------------------------
export function downloadJSON(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Read an imported file. Accepts one preset, a list, or { presets: [...] } */
export async function readPresetFile(file) {
  const text = await file.text();
  const data = JSON.parse(text);
  let list;
  if (Array.isArray(data)) list = data;
  else if (data && Array.isArray(data.presets)) list = data.presets;
  else if (isPreset(data)) list = [data];
  else if (data && data.lanes && data.global) list = [{ name: file.name.replace(/\.json$/i, ''), state: data }];
  else throw new Error('Not a CRT-9 preset file');
  const ok = list.filter(isPreset);
  if (!ok.length) throw new Error('No presets found in file');
  return ok;
}

// --- Starter presets ---------------------------------------------------------
// These are partial settings, merged on top of the defaults. Every lane starts
// OFF here so each preset only turns on what it lists.
function allLanes(patch) {
  return Object.fromEntries(LANE_DEFS.map((d) => [d.id, typeof patch === 'function' ? patch(d) : { ...patch }]));
}

export function starterPresets() {
  const staticChoir = {
    global: {
      chaos: 0.12, maxRate: 4, maxPoly: 10, overflow: 'steal', gridCols: 2, gridRows: 2,
      drift: { on: true, speed: 0.08, depth: 0.35, chaosMin: 0, chaosMax: 0.4 },
      glitch: { on: false },
      loop: { len: 4, auto: false },
    },
    lanes: {
      ...allLanes({ on: false }),
      motion: { on: true, threshold: 0.12, prob: 0.06, gap: 2500, noteLo: 12, noteHi: 108, velMode: 'mix', velLo: 20, velHi: 70, durLo: 6000, durHi: 30000, nMin: 1, nMax: 3 },
      bright: { on: true, threshold: 0.08, prob: 0.35, gap: 4000, velLo: 15, velHi: 60, durLo: 8000, durHi: 30000, nMin: 1, nMax: 2 },
      hue: { on: true, threshold: 0.15, prob: 0.25, gap: 5000, velLo: 20, velHi: 55, durLo: 10000, durHi: 30000, chMode: 'random' },
    },
  };

  const tapeSnap = {
    global: {
      chaos: 0.35, maxRate: 30, maxPoly: 16, overflow: 'drop',
      drift: { on: false },
      loop: { len: 4, auto: true },
      glitch: { on: true, rate: 0.05, skip: 0.25, freeze: 0.08, seek: 0.03, fx: true },
    },
    lanes: {
      ...allLanes({ on: false }),
      cut: { on: true, threshold: 0.45, prob: 1, nMin: 2, nMax: 5, velMode: 'random', velLo: 90, velHi: 127, durLo: 30, durHi: 300 },
      flash: { on: true, threshold: 0.15, prob: 0.9, nMin: 1, nMax: 3, velLo: 100, velHi: 127, durLo: 20, durHi: 150, chMode: 'random' },
      edges: { on: true, threshold: 0.12, prob: 0.4, gap: 220, velLo: 50, velHi: 110, durLo: 40, durHi: 400 },
      hit: { on: true, prob: 0.8, durLo: 30, durHi: 200 },
    },
  };

  const meltdown = {
    global: {
      chaos: 0.85, maxRate: 80, maxPoly: 32, overflow: 'steal', gridCols: 3, gridRows: 3,
      drift: { on: true, speed: 0.6, depth: 0.6, chaosMin: 0.5, chaosMax: 1 },
      loop: { len: 4, auto: true },
      glitch: { on: true, rate: 0.4, skip: 0.4, freeze: 0.25, seek: 0.15, fx: true },
    },
    lanes: allLanes((d) => ({
      on: d.zone === undefined || d.zone < 9,
      prob: 0.6, gap: 60, durLo: 20, durHi: 8000, nMin: 1, nMax: 4, chMode: 'random', velMode: 'mix',
    })),
  };

  return [
    { name: 'Static Choir', state: staticChoir },
    { name: 'Tape Snap', state: tapeSnap },
    { name: 'Full Meltdown', state: meltdown },
  ];
}
