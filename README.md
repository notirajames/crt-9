# CRT-9

**The screen plays the synths.**

CRT-9 is a video-driven chaos MIDI trigger for live sound art. Load your own footage, hit play, and CRT-9 watches every frame. Motion, scene cuts, flashes, colour shifts and busy textures roll the dice, and random MIDI notes and CCs fly out to your hardware synths and DAW at the same time.

No keys. No scales. No rules. Pure chaos.

It runs in the browser, so it works on macOS, Windows and Linux with nothing to install.

**Live demo:** [crt9.ggwptech.com](https://crt9.ggwptech.com/)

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
git clone https://github.com/notirajames/crt-9.git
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
5. Your site will be live at `https://notirajames.github.io/crt-9/` within a minute or two.

### Custom domain (crt9.ggwptech.com)

The `CNAME` file in the repo root tells GitHub Pages to serve CRT-9 at `crt9.ggwptech.com`. To make it work:

1. Where `ggwptech.com`'s DNS is managed, add a record: type **CNAME**, name **crt9**, value **notirajames.github.io**.
2. In **Settings → Pages**, check that **Custom domain** shows `crt9.ggwptech.com` and wait for the DNS check to pass.
3. Tick **Enforce HTTPS** once it's available (it can take up to an hour or so). Web MIDI only works over https.

The rest of `ggwptech.com` is not affected. If you move CRT-9 to another domain, edit or delete `CNAME`.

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
| `P` | Loop play / stop |
| `G` | Glitch on/off |
| `D` | Drift on/off |
| `M` | Mute triggers (video keeps playing) |
| `O` | Open the output (projector) window |
| `1`–`9` | Recall preset |
| `←` `→` (or `↑` `↓`) | Nudge CHAOS (hold `Shift` for big steps) |
| `?` | Show all shortcuts |

Shortcuts also work while the output window has focus. In the output window, double-click or press `F` for fullscreen.

---

## Controls at a glance

- **Lanes:** one strip per trigger source (motion, cut, flash, brightness, hue, edges, audio level, audio hit, and one per zone). Click a lane name to open it. Each lane has threshold, probability, min gap, note range, notes per event, velocity (random / follow the feature / mix), duration (up to 30 s; the **DRONE** button sets 8–30 s), channel (fixed or random per note), output routing (**ALL** or pick outputs) and **SENDS** (notes, CC only, or both, with CC number, min/max and smoothing).
- **CHAOS:** drag up/down, scroll, or use the arrow keys. Double-click resets. The thin outer ring shows the value actually in use when Drift is moving it.
- **Density:** max notes per second (all lanes together), max polyphony per output, and whether a full output drops new notes or steals the oldest.
- **Tape loop:** **REC** grabs the last N seconds of notes and loops them on top of the live triggers. If nothing has played yet, it records the next N seconds instead. **AUTO-REC** arms it whenever a preset loads.
- **Glitch:** chance per second of speed jumps, skip-backs, freezes and random seeks. **FX IN OUTPUT** adds tape-tear effects to the projector window when a glitch hits.
- **Drift:** speed, depth (how far settings wander from where you set them) and CHAOS min/max bounds.
- **Seed:** type any word for repeatable chaos. Leave it blank for true randomness.
- **Clock sync:** off by default. When on, triggers wait for the next 1/16, 1/8 or 1/4 of incoming MIDI clock.
- **AUDIO FX:** turns on soundtrack analysis for the audio lanes. **MUTE A/V** silences the soundtrack without stopping the analysis.
- **MIDI Learn:** press **MIDI LEARN**, click any knob, slider, toggle, menu or button, then move a knob or hit a pad. Mappings are listed under **MIDI LEARN MAPPINGS**, can be cleared one by one, and are saved with presets.

## PANIC

**PANIC** (or `Esc`) sends a note-off for every note CRT-9 is tracking, then All Notes Off (CC 123), All Sound Off (CC 120) and sustain off (CC 64) on all 16 channels of every output in use. It also stops the tape loop. It runs by itself when MIDI ports are plugged in or unplugged, when you switch an output off, and when you close or reload the page.

Every note's note-off is scheduled with the note itself, so notes end on time even if the browser stutters.

---

## Starter presets

- **Static Choir:** sparse triggers, long drones
- **Tape Snap:** hits on scene cuts and flashes, plus the 4-second loop (auto-records when loaded)
- **Full Meltdown:** everything on, CHAOS high

---

## Tips for shows

- Use 1080p or lower footage. 4K files make the browser work harder.
- Keep **Density cap** and **Max polyphony** sensible for older hardware synths.
- Export your presets to a USB stick before the gig.
- Test the projector window on the venue screen during soundcheck.
- Learn where PANIC is. You will need it.
- Keep the CRT-9 control window visible (not minimized). Browsers slow down timers in hidden tabs.

---

## Known limits

- Browser only. It needs Chrome or Edge on desktop for MIDI.
- Long 4K files make the browser work hard. Use 1080p or lower.
- Which video formats play depends on the browser (MP4/H.264 and WebM are safest).
- Playlists aren't saved between sessions. Browsers don't allow a page to reopen local files by itself, so re-add your clips after a restart. Settings and presets are saved.
- MIDI timing is good, not sample-accurate. Triggers happen at the video's frame rate (25–60 per second).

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
js/audio.js       shared audio context and the built-in monitor synth
js/testpattern.js generated test pattern video source
```

Tip: open the browser console and type `crt9` to inspect the live settings, engine and MIDI state.

Plain HTML, CSS and JavaScript. No framework and no build step, so it's easy to open up and hack on.

---

## License

MIT. See [LICENSE](LICENSE).
