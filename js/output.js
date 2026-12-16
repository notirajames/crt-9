// =============================================================================
// CRT-9 · output.js
// The projector window: a second browser window that shows only the video.
//
// Drag it to the projector, then double-click it (or press F) for fullscreen.
// It has no video of its own: on every animation frame it draws the main
// window's <video> element into its canvas, so both windows always show the
// same frame, glitches included. If drawing across windows fails for some
// reason, it falls back to video.captureStream().
//
// Keys pressed in the output window are forwarded to the main window, so
// Esc (PANIC), Space, N, R, G… work from either one.
// =============================================================================

const HTML = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>CRT-9 · OUTPUT</title>
<style>
  html,body{margin:0;height:100%;background:#000;overflow:hidden}
  canvas,video{position:fixed;inset:0;width:100%;height:100%;display:block}
  video{object-fit:contain;display:none}
  #hint{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);
    font:16px monospace;color:#39ff7a;background:rgba(0,0,0,.7);padding:8px 14px;
    border:1px solid #1f8a45;transition:opacity 1s;text-shadow:0 0 6px #39ff7a}
  body.idle{cursor:none} body.idle #hint{opacity:0}
</style></head>
<body><canvas id="c"></canvas><video id="v" muted playsinline autoplay></video>
<div id="hint">CRT-9 OUTPUT · drag to the projector · double-click or F = fullscreen</div>
</body></html>`;

export class OutputWindow {
  /** @param {HTMLVideoElement} video the main window's video element */
  constructor(video) {
    this.video = video;
    this.win = null;
    this.fxEnabled = true;
    this.fx = { type: null, until: 0, seed: 0 };
    this.onKey = null; // set by main.js
    this._fallback = false;
  }

  isOpen() {
    return !!this.win && !this.win.closed;
  }

  /** Open (or focus) the output window. Must be called from a click. */
  open() {
    if (this.isOpen()) {
      this.win.focus();
      return true;
    }
    const w = window.open('', 'crt9-output', 'popup,width=960,height=540');
    if (!w) return false; // popup blocked
    this.win = w;
    this._fallback = false;
    w.document.open();
    w.document.write(HTML);
    w.document.close();

    const doc = w.document;
    this.canvas = doc.getElementById('c');
    this.ctx = this.canvas.getContext('2d');
    this.fbVideo = doc.getElementById('v');

    const fullscreen = () => {
      if (doc.fullscreenElement) doc.exitFullscreen();
      else doc.documentElement.requestFullscreen().catch(() => {});
    };
    doc.addEventListener('dblclick', fullscreen);
    w.addEventListener('keydown', (e) => {
      if (e.key === 'f' || e.key === 'F') { fullscreen(); return; }
      this.onKey?.(e);
    });

    // Hide the cursor and hint after 2 s without mouse movement
    let idleT;
    const wake = () => {
      doc.body.classList.remove('idle');
      clearTimeout(idleT);
      idleT = w.setTimeout(() => doc.body.classList.add('idle'), 2000);
    };
    doc.addEventListener('mousemove', wake);
    wake();

    const loop = () => {
      if (!this.isOpen()) return;
      this._draw();
      w.requestAnimationFrame(loop);
    };
    w.requestAnimationFrame(loop);
    return true;
  }

  close() {
    if (this.isOpen()) this.win.close();
    this.win = null;
  }

  /** Called by glitch mode: show a short visual effect */
  pulse(type) {
    if (!this.fxEnabled) return;
    this.fx.type = type;
    this.fx.until = performance.now() + 120 + Math.random() * 300;
    this.fx.seed = Math.random();
  }

  _draw() {
    const w = this.win;
    const c = this.canvas;
    const dpr = w.devicePixelRatio || 1;
    const cw = Math.round(w.innerWidth * dpr), ch = Math.round(w.innerHeight * dpr);
    if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    const ctx = this.ctx;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, cw, ch);

    const v = this.video;
    if (this._fallback || v.readyState < 2 || !v.videoWidth) return;

    // Letterbox: fit the video inside the window
    const s = Math.min(cw / v.videoWidth, ch / v.videoHeight);
    const dw = v.videoWidth * s, dh = v.videoHeight * s;
    const dx = (cw - dw) / 2, dy = (ch - dh) / 2;

    try {
      const fxOn = this.fxEnabled && performance.now() < this.fx.until;
      if (!fxOn) {
        ctx.drawImage(v, dx, dy, dw, dh);
      } else {
        this._drawFx(ctx, v, dx, dy, dw, dh);
      }
    } catch (err) {
      // Some setups refuse to draw an element from another window.
      // Fall back to a captured stream played by a video in this window.
      console.warn('[output] falling back to captureStream', err);
      this._useFallback();
    }
  }

  _drawFx(ctx, v, dx, dy, dw, dh) {
    const vw = v.videoWidth, vh = v.videoHeight;
    const t = this.fx.type;
    if (t === 'skip' || t === 'freeze') {
      // Tape tear: horizontal slices shifted sideways
      const slices = 14;
      for (let i = 0; i < slices; i++) {
        const sy = (vh / slices) * i, sh = vh / slices;
        const shift = (Math.random() - 0.5) * dw * (t === 'skip' ? 0.15 : 0.05);
        ctx.drawImage(v, 0, sy, vw, sh, dx + shift, dy + (dh / slices) * i, dw, dh / slices + 1);
      }
    } else if (t === 'rate') {
      // Ghosting: two offset copies, added together
      ctx.drawImage(v, dx, dy, dw, dh);
      ctx.globalAlpha = 0.5;
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(v, dx + dw * 0.015, dy, dw, dh);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    } else {
      // Seek: inverted flash
      ctx.drawImage(v, dx, dy, dw, dh);
      ctx.globalCompositeOperation = 'difference';
      ctx.fillStyle = '#fff';
      ctx.fillRect(dx, dy, dw, dh);
      ctx.globalCompositeOperation = 'source-over';
    }
    // Rolling scanline band
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    const by = dy + ((performance.now() / 4) % dh);
    ctx.fillRect(dx, by, dw, dh * 0.06);
  }

  _useFallback() {
    this._fallback = true;
    try {
      const stream = this.video.captureStream ? this.video.captureStream() : null;
      if (stream) {
        this.fbVideo.srcObject = stream;
        this.fbVideo.style.display = 'block';
        this.canvas.style.display = 'none';
        this.fbVideo.play().catch(() => {});
      }
    } catch (err) {
      console.warn('[output] captureStream failed too', err);
    }
  }
}
