// =============================================================================
// CRT-9 · testpattern.js
// A generated video source for testing without footage.
//
// It draws an animation on a canvas and exposes it as a MediaStream
// (canvas.captureStream), which the main <video> element plays like any clip.
// The picture is a pure function of the virtual time `t`, so glitch seeks and
// speed changes work on it too.
//
// The 64-second timeline cycles through five 4-second "scenes" (so you get a
// scene cut every 4 s), with white flashes every 2.5 s:
//   0 BOXES  bouncing coloured boxes   → motion, zones
//   1 WHEEL  rotating colour field      → hue changes
//   2 NOISE  checkerboard + static      → edges, heavy motion
//   3 SWEEP  bright bar crossing zones  → zone triggers one by one
//   4 CALM   slow gradient              → near-silence, for contrast
// =============================================================================

const LENGTH = 64; // seconds in the virtual timeline

export class TestPattern {
  constructor(width = 640, height = 360) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d');
    this.t = 0;          // virtual time in seconds
    this.rate = 1;       // playback speed (glitch mode changes this)
    this.running = false;
    this.stream = null;
    this._last = 0;
    this.duration = LENGTH;
    this._draw();
  }

  /** The MediaStream to put in video.srcObject */
  getStream() {
    if (!this.stream) this.stream = this.canvas.captureStream(30);
    return this.stream;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._last = performance.now();
    const loop = (now) => {
      if (!this.running) return;
      const dt = Math.min(0.1, (now - this._last) / 1000);
      this._last = now;
      this.t = (((this.t + dt * this.rate) % LENGTH) + LENGTH) % LENGTH;
      this._draw();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
  }

  /** Jump to a fraction (0–1) of the timeline */
  seek(frac) {
    this.t = Math.max(0, Math.min(0.999, frac)) * LENGTH;
    this._draw();
  }

  skipBack(sec) {
    this.t = (this.t - sec + LENGTH) % LENGTH;
    this._draw();
  }

  _draw() {
    const { ctx } = this;
    const w = this.canvas.width, h = this.canvas.height;
    const t = this.t;
    const scene = Math.floor(t / 4) % 5;
    const local = t % 4;

    if (scene === 0) {
      // BOXES
      ctx.fillStyle = '#06101a';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 7; i++) {
        const x = (Math.sin(t * (0.9 + i * 0.37) + i * 2.1) * 0.5 + 0.5) * (w - 80);
        const y = (Math.cos(t * (1.3 + i * 0.29) + i) * 0.5 + 0.5) * (h - 80);
        ctx.fillStyle = `hsl(${(i * 51 + t * 40) % 360} 90% 55%)`;
        ctx.fillRect(x, y, 80, 80);
      }
    } else if (scene === 1) {
      // WHEEL: hue rotates through the whole circle every 4 seconds
      const hue = (local / 4) * 360;
      ctx.fillStyle = `hsl(${hue} 85% 45%)`;
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate(t * 1.5);
      ctx.fillStyle = `hsl(${(hue + 180) % 360} 90% 55%)`;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, h * 0.45, 0, Math.PI / 3);
      ctx.fill();
      ctx.restore();
    } else if (scene === 2) {
      // NOISE: checkerboard that changes size, with TV static on top
      const size = 6 + Math.floor((Math.sin(t * 2) * 0.5 + 0.5) * 30);
      const off = Math.floor(t * 60) % (size * 2);
      for (let y = 0; y < h; y += size) {
        for (let x = 0; x < w; x += size) {
          const on = (((x + off) / size) | 0) + ((y / size) | 0);
          ctx.fillStyle = on % 2 ? '#e8e8e8' : '#111';
          ctx.fillRect(x, y, size, size);
        }
      }
      for (let k = 0; k < 900; k++) {
        const g = (Math.random() * 255) | 0;
        ctx.fillStyle = `rgb(${g},${g},${g})`;
        ctx.fillRect(Math.random() * w, Math.random() * h, 4, 4);
      }
    } else if (scene === 3) {
      // SWEEP: a bright bar moving across, then down → zones fire in turn
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#9cffb8';
      const p = local / 4;
      ctx.fillRect(p * w - 30, 0, 60, h);
      ctx.fillStyle = '#ffd27a';
      ctx.fillRect(0, ((p * 2) % 1) * h - 20, w, 40);
    } else {
      // CALM: slow gradient, very little change
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, `hsl(${200 + Math.sin(t * 0.2) * 20} 40% 12%)`);
      g.addColorStop(1, `hsl(${260 + Math.cos(t * 0.2) * 20} 40% 18%)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    // FLASH: white frames for ~70 ms every 2.5 s
    if (t % 2.5 < 0.07) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
    }

    // Label + timecode
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, h - 26, w, 26);
    ctx.fillStyle = '#39ff7a';
    ctx.font = '16px monospace';
    const names = ['BOXES', 'WHEEL', 'NOISE', 'SWEEP', 'CALM'];
    ctx.fillText(`CRT-9 TEST PATTERN  ${t.toFixed(1).padStart(5, '0')}s  SCENE ${names[scene]}`, 10, h - 8);
  }
}
