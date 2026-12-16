// =============================================================================
// CRT-9 · analyzer.js
// Watches the video and turns every frame into a handful of numbers (0–1).
//
// Each frame is drawn into a tiny 64×36 canvas and read back with getImageData.
// That is ~2,300 pixels per frame, so analysis is cheap even on old laptops.
//
// Features produced (all normalized 0–1):
//   motion      mean absolute luma difference from the previous frame
//   cut         event: motion spikes above a threshold (with cooldown)
//   brightness  mean luma
//   flash       event: brightness jumps suddenly upward
//   hue / sat   dominant hue (0–1 around the colour wheel) and mean saturation
//   edges       edge density (neighbour-difference on the small frame)
//   zones[]     motion + brightness for each cell of a cols×rows grid (max 4×4)
//   loud / hit  optional: loudness and transient events from the video's audio
// =============================================================================

const W = 64;            // analysis width  (pixels)
const H = 36;            // analysis height (pixels)
const N = W * H;
const HUE_BINS = 24;

// Raw differences are small numbers, so they are multiplied by a gain to make
// the 0–1 range useful. Tweak these if your footage reads too hot or too cold.
const MOTION_GAIN = 3.0;
const EDGE_GAIN = 1.6;
const EDGE_STEP = 36;    // luma difference (0–255) that counts as an "edge"

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export class Analyzer {
  /** @param {HTMLVideoElement} video */
  constructor(video) {
    this.video = video;
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });

    this.luma = new Float32Array(N);
    this.prev = new Float32Array(N);
    this.hasPrev = false;
    this.hueBins = new Float32Array(HUE_BINS);

    // Zone grid (set from the UI)
    this.cols = 2;
    this.rows = 2;
    this.zMotion = new Float32Array(16);
    this.zBright = new Float32Array(16);
    this.zCount = new Float32Array(16);

    // Event thresholds. main.js keeps these in step with the lane settings.
    this.cutThreshold = 0.55;
    this.flashThreshold = 0.2;
    this.hitThreshold = 0.15;
    this.cutCooldownMs = 250;
    this.flashCooldownMs = 150;
    this.hitCooldownMs = 90;

    this._lastCut = -1e9;
    this._lastFlash = -1e9;
    this._lastHit = -1e9;
    this._motionAvg = 0;
    this._brightAvg = 0;
    this._loudAvg = 0;

    // The feature object is reused every frame (no garbage per frame).
    this.f = {
      motion: 0, brightness: 0, hue: 0, sat: 0, edges: 0,
      cut: false, cutStrength: 0,
      flash: false, flashStrength: 0,
      loud: 0, hit: false, hitStrength: 0,
      zones: Array.from({ length: 16 }, () => ({ motion: 0, brightness: 0 })),
      frame: 0,
    };

    /** Called after every analysed frame: onFrame(features, now) */
    this.onFrame = null;

    // Audio (created lazily, needs a user gesture for the AudioContext)
    this.audioOn = false;
    this.muted = false;
    this.srcNode = null;
    this.analyserNode = null;
    this.gainNode = null;
    this.abuf = null;

    this.mode = 'none';
    this._gen = 0;
    this._lastFrameT = 0;
    this._lastCT = -1;
    this._watchdog = null;
  }

  /** Start (or restart) the frame loop. Safe to call more than once. */
  start() {
    const gen = ++this._gen; // older loops see a stale generation and stop
    const v = this.video;
    if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
      this.mode = 'rvfc';
      const cb = () => {
        if (gen !== this._gen) return;
        this._process();
        v.requestVideoFrameCallback(cb);
      };
      v.requestVideoFrameCallback(cb);
    } else {
      // Fallback: poll on every animation frame, analyse when the time moved.
      this.mode = 'raf';
      const loop = () => {
        if (gen !== this._gen) return;
        if (!v.paused && v.currentTime !== this._lastCT) {
          this._lastCT = v.currentTime;
          this._process();
        }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
    // Watchdog: if the video is playing but frames stopped arriving (this can
    // happen after swapping sources), re-register the callback.
    if (!this._watchdog) {
      this._watchdog = setInterval(() => {
        if (!v.paused && v.readyState >= 2 && performance.now() - this._lastFrameT > 800) {
          this.start();
          this._lastFrameT = performance.now();
        }
      }, 500);
    }
  }

  /** Forget the previous frame (e.g. after switching clips). */
  reset() {
    this.hasPrev = false;
  }

  setGrid(cols, rows) {
    this.cols = Math.max(1, Math.min(4, cols | 0));
    this.rows = Math.max(1, Math.min(4, rows | 0));
  }

  // ---------------------------------------------------------------------------
  // Audio: video → MediaElementSource → Analyser (for features)
  //                                   → Gain → speakers (stays audible)
  // A media element can only be connected once, so this is created one time.
  // ---------------------------------------------------------------------------
  enableAudio(ctx, on = true) {
    if (on && !this.srcNode) {
      try {
        this.srcNode = ctx.createMediaElementSource(this.video);
        this.analyserNode = ctx.createAnalyser();
        this.analyserNode.fftSize = 1024;
        this.gainNode = ctx.createGain();
        this.srcNode.connect(this.analyserNode);
        this.srcNode.connect(this.gainNode);
        this.gainNode.connect(ctx.destination);
        this.abuf = new Float32Array(this.analyserNode.fftSize);
      } catch (err) {
        console.warn('[analyzer] audio routing failed', err);
        this.srcNode = null;
        return false;
      }
    }
    this.audioOn = on && !!this.srcNode;
    this.setMuted(this.muted);
    return this.audioOn;
  }

  /** Mute what you hear without stopping the audio analysis. */
  setMuted(m) {
    this.muted = !!m;
    if (this.gainNode) {
      // Once routed through Web Audio, the element must stay unmuted or the
      // analyser would hear silence. Mute with the gain node instead.
      this.video.muted = false;
      this.gainNode.gain.value = this.muted ? 0 : 1;
    } else {
      this.video.muted = this.muted;
    }
  }

  // ---------------------------------------------------------------------------
  // The per-frame work
  // ---------------------------------------------------------------------------
  _process() {
    const v = this.video;
    const now = performance.now();
    this._lastFrameT = now;
    if (v.readyState < 2 || !v.videoWidth) return;

    let px;
    try {
      this.ctx.drawImage(v, 0, 0, W, H);
      px = this.ctx.getImageData(0, 0, W, H).data;
    } catch (err) {
      // A cross-origin video would "taint" the canvas. Local files never do.
      return;
    }

    const f = this.f;
    const luma = this.luma;
    const prev = this.prev;
    const bins = this.hueBins;
    bins.fill(0);

    const cols = this.cols, rows = this.rows, zn = cols * rows;
    const zM = this.zMotion, zB = this.zBright, zC = this.zCount;
    zM.fill(0); zB.fill(0); zC.fill(0);

    let sumL = 0, sumS = 0, sumD = 0;

    for (let y = 0, i = 0; y < H; y++) {
      const zy = ((y * rows) / H) | 0;
      for (let x = 0; x < W; x++, i++) {
        const o = i * 4;
        const r = px[o], g = px[o + 1], b = px[o + 2];
        const L = 0.299 * r + 0.587 * g + 0.114 * b;
        luma[i] = L;
        sumL += L;

        // Saturation / hue (HSV)
        const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
        const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
        const c = max - min;
        const s = max > 0 ? c / max : 0;
        sumS += s;
        if (c > 8) {
          let hh;
          if (max === r) hh = ((g - b) / c + 6) % 6;
          else if (max === g) hh = (b - r) / c + 2;
          else hh = (r - g) / c + 4;
          const bin = ((hh / 6) * HUE_BINS) | 0;
          bins[bin < HUE_BINS ? bin : HUE_BINS - 1] += s * (max / 255);
        }

        // Motion (and per-zone motion / brightness)
        const d = this.hasPrev ? Math.abs(L - prev[i]) : 0;
        sumD += d;
        const z = zy * cols + (((x * cols) / W) | 0);
        zM[z] += d;
        zB[z] += L;
        zC[z] += 1;
      }
    }

    // Edge density: neighbour differences on the tiny frame
    let edgeCount = 0;
    for (let y = 0; y < H - 1; y++) {
      let i = y * W;
      for (let x = 0; x < W - 1; x++, i++) {
        const gx = Math.abs(luma[i] - luma[i + 1]);
        const gy = Math.abs(luma[i] - luma[i + W]);
        if (gx + gy > EDGE_STEP) edgeCount++;
      }
    }

    // --- Normalize -----------------------------------------------------------
    const brightness = sumL / N / 255;
    const motion = this.hasPrev ? clamp01((sumD / N / 255) * MOTION_GAIN) : 0;
    f.motion = motion;
    f.brightness = brightness;
    f.sat = sumS / N;
    f.edges = clamp01((edgeCount / ((W - 1) * (H - 1))) * EDGE_GAIN);

    // Dominant hue: biggest bin, refined by its neighbours
    let best = 0;
    for (let k = 1; k < HUE_BINS; k++) if (bins[k] > bins[best]) best = k;
    const l = bins[(best + HUE_BINS - 1) % HUE_BINS], r = bins[(best + 1) % HUE_BINS], m = bins[best];
    const denom = 2 * (2 * m - l - r); // parabolic peak interpolation
    const shift = denom > 0 ? Math.max(-0.5, Math.min(0.5, (r - l) / denom)) : 0;
    f.hue = (((best + 0.5 + shift) / HUE_BINS) % 1 + 1) % 1;

    for (let z = 0; z < 16; z++) {
      const zone = f.zones[z];
      if (z < zn && zC[z] > 0) {
        zone.motion = this.hasPrev ? clamp01((zM[z] / zC[z] / 255) * MOTION_GAIN) : 0;
        zone.brightness = zB[z] / zC[z] / 255;
      } else {
        zone.motion = 0;
        zone.brightness = 0;
      }
    }

    // --- Events ---------------------------------------------------------------
    // Cut: motion is above the threshold AND clearly above its recent average
    // (so constant shaky motion doesn't count as a cut).
    f.cut = false;
    if (
      this.hasPrev &&
      motion >= this.cutThreshold &&
      motion - this._motionAvg >= this.cutThreshold * 0.5 &&
      now - this._lastCut >= this.cutCooldownMs
    ) {
      f.cut = true;
      this._lastCut = now;
    }
    f.cutStrength = f.cut ? motion : 0;
    this._motionAvg = this._motionAvg * 0.85 + motion * 0.15;

    // Flash: sudden upward jump in brightness compared to the recent average
    f.flash = false;
    const jump = brightness - this._brightAvg;
    if (this.hasPrev && jump >= this.flashThreshold && now - this._lastFlash >= this.flashCooldownMs) {
      f.flash = true;
      this._lastFlash = now;
    }
    f.flashStrength = f.flash ? clamp01(jump * 2.5) : 0;
    this._brightAvg = this.hasPrev ? this._brightAvg * 0.7 + brightness * 0.3 : brightness;

    // --- Audio ----------------------------------------------------------------
    f.hit = false;
    f.hitStrength = 0;
    if (this.audioOn && this.analyserNode) {
      this.analyserNode.getFloatTimeDomainData(this.abuf);
      let acc = 0;
      for (let k = 0; k < this.abuf.length; k++) acc += this.abuf[k] * this.abuf[k];
      const rms = Math.sqrt(acc / this.abuf.length);
      const db = 20 * Math.log10(rms + 1e-9);
      const loud = clamp01((db + 60) / 60); // −60 dB … 0 dB → 0 … 1
      const aj = loud - this._loudAvg;
      if (aj >= this.hitThreshold && now - this._lastHit >= this.hitCooldownMs) {
        f.hit = true;
        f.hitStrength = clamp01(aj * 3);
        this._lastHit = now;
      }
      this._loudAvg = this._loudAvg * 0.85 + loud * 0.15;
      f.loud = loud;
    } else {
      f.loud = 0;
    }

    // Swap buffers: this frame becomes "previous"
    this.prev = luma;
    this.luma = prev;
    this.hasPrev = true;
    f.frame++;

    if (this.onFrame) this.onFrame(f, now);
  }
}
