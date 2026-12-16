# CRT-9

**The screen plays the synths.**

CRT-9 is a video-driven chaos MIDI trigger for live sound art. Load your own footage, hit play, and CRT-9 watches every frame. Motion, scene cuts, flashes, colour shifts and busy textures roll the dice, and random MIDI notes and CCs fly out to your hardware synths and DAW at the same time.

No keys. No scales. No rules. Pure chaos.

It runs in the browser, so it works on macOS, Windows and Linux with nothing to install.

**Live demo:** `https://<your-username>.github.io/crt-9/`

---

## Built for Children of Cathode Ray

CRT-9 was made for Children of Cathode Ray, one of the earliest experimental sound art groups in the Philippines. The group was founded in 1989 by six bohemians who hung out at Red Rocks (later Club Dredd) on Timog Avenue. Their pieces layer radios, 4-second cassette tape loops, drums and electronic percussion, effected guitars, synth pads, vintage gear and vocals in an invented language.

CRT-9 is meant to fit that spirit. It's a machine that listens to the picture instead of the player, and it makes happy accidents on purpose.

---

## Features

### It watches
- **Motion:** how much the picture changes from frame to frame
- **Scene cuts:** sudden jumps between shots
- **Flashes and brightness:** light hits and overall luminance
- **Hue:** the dominant colour of the frame
- **Edges:** how busy or detailed the image is
- **Zones:** split the screen into a grid (up to 4×4) where every cell is its own trigger
- **Audio (optional):** loudness and transients from the video's soundtrack

### It plays
- Random notes across the **full MIDI range (0–127)**, with no scale quantization anywhere
- Per-trigger **probability, note range, velocity, duration, cluster size, output and channel**
- **Drones** up to about 30 seconds long
- **CC mode:** send video features as continuous controllers (for example, motion → filter cutoff)
- **Multiple outputs at once:** hardware synths and a DAW in the same set

### It performs
- **CHAOS knob:** one macro that pushes every random range wider
- **MIDI Learn:** map any on-screen control to a knob or pad on your controller
- **Projector window:** a clean fullscreen video output for the second screen, with controls kept on the laptop
- **4-second loop:** record the last few seconds of triggers and loop them, a nod to the cassette loops
- **Glitch mode:** random speed jumps, skips, freezes and seeks that feed back into the triggers
- **Drift mode:** set it and walk away while parameters slowly mutate on their own
- **Playlist:** play in order, loop one clip or shuffle
- **Presets:** save, recall and export/import as JSON
- **PANIC:** kills every note instantly

---

## Requirements

CRT-9 uses the **Web MIDI API**, which works in:

| Browser | Support |
|---|---|
| Chrome / Edge / Opera (desktop) | ✅ Supported |
| Firefox | ⚠️ Needs Firefox's site permission add-on prompt |
| Safari | ❌ Not supported |

Use **Chrome or Edge** for shows.

Web MIDI only runs on a secure page. GitHub Pages (https) and `localhost` both work. Opening `index.html` straight from your file browser will not.

Your videos never leave your computer. CRT-9 plays them locally and uploads nothing.

---

## Quick start

1. Open the live demo (or run it locally, below) in Chrome.
2. Click **Allow** when the browser asks for MIDI access.
3. Choose one or more **MIDI outputs**.
4. Drag a video file onto the player, or use **Load video**.
5. Press **Space** to play.
6. Turn up the **CHAOS** knob.
7. Press **Esc** if anything gets stuck.

No gear handy? Turn on the built-in **monitor synth** to hear the triggers, and use the **test pattern** source to try it without footage.

---

## Running locally

```bash
git clone https://github.com/<your-username>/crt-9.git
cd crt-9
python3 -m http.server 8000
```

Then open `http://localhost:8000` in Chrome.

---

## Deploying to GitHub Pages

1. Push the repo to GitHub.
2. Go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Select the `main` branch and the `/ (root)` folder, then save.
5. Your site will be live at `https://<your-username>.github.io/crt-9/` within a minute or two.

---

## Routing MIDI into your DAW

The browser sends MIDI to ports your system can see. To reach a DAW on the same computer, create a virtual MIDI port.

**macOS**
1. Open **Audio MIDI Setup** → **Window → Show MIDI Studio**.
2. Double-click **IAC Driver** and tick **Device is online**.
3. Pick **IAC Driver Bus 1** in CRT-9 and as a MIDI input in your DAW.

**Windows**
1. Install [loopMIDI](https://www.tobias-erichsen.de/software/loopmidi.html).
2. Click **+** to add a port.
3. Pick that port in CRT-9 and as a MIDI input in your DAW.

**Linux**
- ALSA: `sudo modprobe snd-virmidi` creates virtual MIDI ports.
- JACK/PipeWire: use `a2jmidid` or your patchbay to connect CRT-9's port to your DAW.

**Hardware and DAW together:** connect your synths through a USB MIDI interface, then enable both the interface and the virtual port in CRT-9. Each trigger lane can go to either one, or both.

---

## Keyboard shortcuts

| Key | Action |
|---|---|
| `Space` | Play / pause |
| `Esc` | **PANIC** (all notes off) |
| `N` | Next clip |
| `R` | Random clip |
| `L` | Loop record |
| `G` | Glitch on/off |
| `1`–`9` | Recall preset |
| `←` `→` | Nudge CHAOS |
| `?` | Show all shortcuts |

---

## Starter presets

- **Static Choir:** sparse triggers, long drones
- **Tape Snap:** hits on scene cuts, plus the 4-second loop
- **Full Meltdown:** everything on, CHAOS high

---

## Tips for shows

- Use 1080p or lower footage. 4K files make the browser work harder.
- Keep **Density cap** and **Max polyphony** sensible for older hardware synths.
- Export your presets to a USB stick before the gig.
- Test the projector window on the venue screen during soundcheck.
- Learn where PANIC is. You will need it.

---

## Project structure

```
index.html
css/style.css
js/main.js        app wiring and UI
js/analyzer.js    video frame analysis
js/chaos.js       trigger and randomization engine
js/midi.js        MIDI out/in, scheduling, panic
js/presets.js     save/load/export/import
js/output.js      projector window
```

Plain HTML, CSS and JavaScript. No framework and no build step, so it's easy to open up and hack on.

---

## License

MIT. See [LICENSE](LICENSE).
