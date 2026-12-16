# CRT-9

**The screen plays the synths.**

CRT-9 watches a video and plays random notes on your synthesizers based on what happens in the picture. Movement, cuts between shots, flashes of light and changes of colour all trigger notes. There are no keys, no scales and no rules. It is pure chaos, on purpose.

It runs in a web browser. There is nothing to install.

## 👉 Open CRT-9 here: [https://crt9.ggwptech.com](https://crt9.ggwptech.com)

Your videos never leave your computer. CRT-9 plays them from your own disk and uploads nothing.

---

## Built for Children of Cathode Ray

CRT-9 was made for Children of Cathode Ray, one of the earliest experimental sound art groups in the Philippines. The group was founded in 1989 by six bohemians who hung out at Red Rocks (later Club Dredd) on Timog Avenue. Their pieces layer radios, 4-second cassette tape loops, drums and electronic percussion, effected guitars, synth pads, vintage gear and vocals in an invented language.

CRT-9 is meant to fit that spirit. It's a machine that listens to the picture instead of the player, and it makes happy accidents on purpose.

---

## Start here: first-time setup (about 10 minutes)

Do these steps once, in order. After that, CRT-9 remembers your settings.

### What you need

- A laptop (Mac, Windows or Linux).
- **Google Chrome** or **Microsoft Edge**. Use one of these two. Safari does not work at all. Firefox can work, but it adds an extra step (see the table under "Which browser?" below).
- Your synths connected by a **USB MIDI interface** or a USB cable, if you want to play them. You can skip this for the first test.

### Step 1. Plug in your MIDI gear first

Connect your USB MIDI interface or USB synth **before** you open CRT-9. Turn the synths on.

> CRT-9 also notices gear plugged in later, but plugging in first avoids surprises.

### Step 2. Open CRT-9 in Chrome or Edge

Go to **https://crt9.ggwptech.com**

You will see a black and green screen with a video box on the left. A moving test picture called **TEST PATTERN** is already loaded.

### Step 3. Allow MIDI (the most important step)

A small box pops up near the top left of the browser. It says something like:

> **crt9.ggwptech.com wants to use your MIDI devices**

Click **Allow**.

This is how the browser lets CRT-9 talk to your synths. Without it, only the built-in test sound works.

**Missed the box, or clicked Block by mistake?** Fix it like this:

1. Click the small icon just to the **left of the web address** at the top of the browser (it looks like two sliders, or a padlock).
2. Find **MIDI devices** in the list.
3. Change it to **Allow**.
4. Press **F5** (or click the round reload arrow) to reload the page.

To check it worked, look at the top of the CRT-9 screen. It should say **MIDI READY** followed by how many outputs it found, for example **MIDI READY · 2 out · 1 in**.

### Step 4. Make a test sound (no synths needed)

1. On the right side, find the box called **MIDI OUTPUTS**.
2. Click **◉ CRT-9 Monitor Synth (built-in)**. It lights up solid green when it is on.
3. Press the **Space bar** on the keyboard. The test picture starts moving.
4. You should hear bleeps and drones from the laptop speakers within a few seconds.

If you hear sound, CRT-9 is working. 🎉

### Step 5. Send notes to your real synths

1. In **MIDI OUTPUTS**, click the name of your MIDI interface or synth so it lights up. You can turn on **as many as you like at the same time**.
2. Turn the **Monitor Synth** off again (click it) if you don't want the laptop beeping along.
3. Set your synth to receive on **MIDI channel 1** (or "omni", which means all channels). CRT-9 sends on channel 1 unless you change it.

Your synths should start playing as the picture moves.

### Step 6. Load your own video

- **Drag** a video file from your folder onto the video box, **or**
- Click **LOAD** under the video and pick one or more files.

The video shows up in the **PLAYLIST**. Click a name in the playlist to play it. MP4 and WebM files work best. Use 1080p or smaller.

### Step 7. Turn up the chaos

The big round **CHAOS** knob controls how wild it gets. Click on it and drag **up** for more, **down** for less. You can also use the **arrow keys** on the keyboard.

### Step 8. If anything gets stuck, press Esc

Press the **Esc** key (top left of the keyboard), or click the red **PANIC** button at the top right. Every note stops immediately.

---

## Getting CRT-9 into your music software (DAW)

To record CRT-9 or play software instruments, your music software (Ableton, Logic, Reaper, FL Studio, etc.) needs to "hear" CRT-9. You do this with a **virtual MIDI cable**: a pretend cable inside the computer. Set it up once.

### On a Mac

1. Open **Finder → Applications → Utilities → Audio MIDI Setup**.
2. In the top menu, click **Window → Show MIDI Studio**.
3. Double-click the red **IAC Driver** icon.
4. Tick the box **Device is online**. Click **Apply**, then close the window.
5. **Reload CRT-9** in the browser (press **Cmd + R**).
6. In CRT-9's **MIDI OUTPUTS**, click **IAC Driver Bus 1** so it lights up.
7. In your DAW, choose **IAC Driver Bus 1** as a MIDI input on a track with an instrument, and arm that track (or turn on its input monitoring).

### On Windows

1. Download and install **loopMIDI** from [tobias-erichsen.de/software/loopmidi.html](https://www.tobias-erichsen.de/software/loopmidi.html).
2. Open loopMIDI. Click the **+** button at the bottom left. A port called **loopMIDI Port** appears.
3. **Keep loopMIDI running.** Open it before CRT-9 every time (it can be set to start with Windows).
4. **Reload CRT-9** in the browser (press **F5**).
5. In CRT-9's **MIDI OUTPUTS**, click **loopMIDI Port** so it lights up.
6. In your DAW, choose **loopMIDI Port** as a MIDI input on a track with an instrument, and arm that track (or turn on its input monitoring).

> ⚠️ **Windows only:** many Windows MIDI drivers let **only one program at a time** use a USB MIDI interface. If your DAW is using the interface, CRT-9 can't, and the other way round. Easiest fix: let CRT-9 use the USB interface for the hardware synths, let the DAW use **loopMIDI Port**, and turn the USB interface **off** inside the DAW's MIDI settings.

### On Linux

- Run `sudo modprobe snd-virmidi` in a terminal to create virtual MIDI ports, then reload CRT-9 and pick one in **MIDI OUTPUTS**.
- With JACK or PipeWire, use `a2jmidid` or your patchbay to connect CRT-9's port to your DAW.

### Hardware synths and the DAW at the same time

Turn on **both** in **MIDI OUTPUTS**: the USB MIDI interface (for the synths) and the virtual cable (IAC Driver, loopMIDI Port) for the DAW. By default every trigger goes to every output that is lit up.

To send some triggers only to the synths and others only to the DAW, see "Choosing where each trigger goes" further down.

> Avoid a feedback loop: in the DAW, don't send MIDI **out** to the same virtual cable that CRT-9 sends into.

---

## If something isn't working

| What you see | What to do |
|---|---|
| A message box at the top says **"This browser has no Web MIDI"** | You are in Safari or an old browser. Open the page in **Chrome** or **Edge**. |
| Top of the screen says **NO OUTPUT SELECTED** | Click at least one name in **MIDI OUTPUTS** so it lights up. |
| Top says **SELECTED OUTPUT NOT CONNECTED** | The synth or interface is unplugged or switched off. Plug it in. CRT-9 picks it up again by itself. |
| Message says **"MIDI access was refused"** | Follow "Missed the box, or clicked Block by mistake?" in Step 3, then reload. |
| My synth or interface is **not in the list** | Check the USB cable and that it is switched on. Then reload the page (**F5** on Windows, **Cmd + R** on Mac). On Windows, close the DAW or turn the interface off in the DAW, then reload. |
| loopMIDI or IAC Driver is not in the list | Make sure loopMIDI is open (Windows) or IAC Driver is set to "online" (Mac), then **reload** CRT-9. |
| The picture moves but **nothing plays** | Press **Space** so the button under the video says **PAUSE** (which means it is playing). Check the **MUTE TRIG** button at the top is **not** lit. Turn the **CHAOS** knob up. |
| The synth plays but sounds wrong or silent | Set the synth to receive on **channel 1** or **omni**. |
| Notes keep ringing | Press **Esc** (PANIC). |
| The **OUTPUT WINDOW** doesn't open | The browser blocked the pop-up. Click the blocked-pop-up icon at the right of the address bar, choose **Always allow**, then click **OUTPUT WINDOW** again. |
| A video won't play | Convert it to MP4 (H.264) or use a smaller version (1080p or less). |
| The page says it "must be served over https" | You opened the file directly from a folder. Use **https://crt9.ggwptech.com** instead. |

### Which browser?

| Browser | Works? |
|---|---|
| **Chrome** (Mac, Windows, Linux) | ✅ Yes. Recommended. |
| **Edge** (Mac, Windows) | ✅ Yes. |
| Opera | ✅ Yes. |
| Firefox | ⚠️ Works after an extra step: Firefox asks to install a small "site permission add-on" for the page. Accept it, then allow MIDI. |
| Safari (Mac, iPhone, iPad) | ❌ No. Safari doesn't support MIDI in web pages. |

---

## Before a show: checklist

- [ ] Synths on and plugged in **before** opening CRT-9.
- [ ] On Windows: loopMIDI open. On Mac: IAC Driver online (only if you use a DAW).
- [ ] Open **https://crt9.ggwptech.com** in Chrome or Edge. Top says **MIDI READY**.
- [ ] Your outputs are lit up in **MIDI OUTPUTS**.
- [ ] Videos loaded into the **PLAYLIST** (they need to be added again each time the browser is restarted).
- [ ] Projector window tested on the venue screen during soundcheck (see below).
- [ ] Presets backed up to a USB stick (see "Presets").
- [ ] You know where **PANIC** is. The **Esc** key does the same thing.
- [ ] Keep the CRT-9 control window on the laptop screen. Don't minimize it: browsers slow down hidden pages.

---

## Showing the video on a projector

1. Click **OUTPUT WINDOW** under the video. A second window opens with only the video in it.
2. Drag that window onto the projector screen.
3. **Double-click** inside it (or press **F**) to make it fill the screen.
4. Keep the controls on the laptop. Both windows always show the same picture.

Keyboard shortcuts like **Space** and **Esc** also work while the projector window is selected.

---

## The controls, in plain words

### Top bar
- **PANIC** (red): stops every note right now. Same as the **Esc** key.
- **MUTE TRIG**: stops new notes, but the video keeps playing. Click again to start.
- **MIDI LEARN**: link a knob on your MIDI controller to a control on screen (see below).
- **AMBER / GREEN**: changes the screen colour. Amber can be easier on the eyes in the dark.
- **?**: shows all the keyboard shortcuts.

### Under the video
- **PLAY / PAUSE**: start or stop the video (or press **Space**).
- **NEXT**: next video in the playlist. **RND**: a random video.
- **LOAD**: add video files. **+TEST**: add the test pattern again.
- **OUTPUT WINDOW**: the projector window.
- **AUDIO FX**: lets the video's own sound trigger notes too.
- **MUTE A/V**: silences the video's sound.
- **GRID**: shows or hides the grid lines on the video.

### The big knob and the boxes on the right
- **CHAOS**: one knob for "how wild". Higher means more notes, wider ranges and longer and shorter notes. Drag up or down, or use the arrow keys. **Double-click** it to reset.
- **DENSITY**: limits how busy it can get. **NOTES/S** is the most notes per second. **POLY/OUT** is the most notes sounding at once on each output. Lower these for older synths.
- **TAPE LOOP**: like the band's cassette loops. **REC** grabs the last 4 seconds of notes and repeats them over and over. **PLAY** starts or stops the loop. **CLEAR** erases it. **LENGTH** changes how long the loop is.
- **GLITCH**: makes the video jump, skip, freeze and speed up by itself. Because the picture changes, the notes change too. Turn it on with **GLITCH ON** (or the **G** key).
- **DRIFT**: for leaving it running on its own. Turn it on (or press **D**) and the settings slowly wander by themselves so it never gets boring.
- **ZONES**: splits the picture into boxes (up to 4 × 4). Each box can trigger its own notes.
- **SEED**: leave empty. (Typing a word makes the "random" choices repeat the same way each time.)
- **CLOCK SYNC**: leave off. (If turned on, notes wait for the beat from a drum machine or DAW sending MIDI clock.)
- **MIDI OUTPUTS**: where the notes go. Click to turn each one on or off.
- **MIDI INPUTS (CONTROLLERS)**: turn on a MIDI keyboard or knob box here if you want to use MIDI LEARN.

### The LANES (bottom)

Each lane is one thing CRT-9 watches: **MOTION**, **CUT** (a jump to a new shot), **FLASH**, **BRIGHT**, **HUE** (colour), **EDGES** (how busy the picture is), **AUDIO LVL**, **AUDIO HIT** and one lane per **ZONE**.

- Click **ON** to turn a lane on or off. Motion, Cut and Flash start switched on.
- Click the lane's **name** to open its settings. The main ones:
  - **THRESH**: how big a change counts. Lower means more sensitive.
  - **PROB**: the chance that a note actually plays (100% = always).
  - **NOTE LO / NOTE HI**: lowest and highest note. 0–127 is the whole range.
  - **DUR LO / DUR HI**: shortest and longest note. The **DRONE** button sets very long notes (8–30 seconds). **HITS** sets short ones.
  - **CH**: which MIDI channel the notes go out on (1–16). Set **CHANNEL** to "random" to spread notes across all 16 channels.

### Choosing where each trigger goes

Inside each lane there is a row called **OUTPUTS**.
- **ALL** (the default) sends that lane to every lit-up output.
- Click output names instead to send that lane **only** there. For example, CUT only to the hardware synth, and MOTION only to the DAW.

### MIDI LEARN (use a knob on your controller)

1. Plug in your MIDI controller and turn it on in **MIDI INPUTS (CONTROLLERS)**.
2. Click **MIDI LEARN** at the top. Controls get a dotted outline.
3. Click the control on screen you want, for example the **CHAOS** knob. It blinks.
4. Turn a knob (or hit a pad) on your controller. It says **mapped ✓**.
5. Click **DONE**.

Now that knob controls CHAOS. Pads work well for buttons like **PANIC**. Your links are listed under **MIDI LEARN MAPPINGS**. Click **✕** to remove one.

---

## Keyboard shortcuts

| Key | What it does |
|---|---|
| `Space` | Play / pause |
| `Esc` | **PANIC**: stop all notes |
| `←` `→` (or `↑` `↓`) | CHAOS down / up (hold `Shift` for bigger steps) |
| `N` | Next video |
| `R` | Random video |
| `L` | Tape loop: record the last few seconds |
| `P` | Tape loop: play / stop |
| `G` | Glitch on / off |
| `D` | Drift on / off |
| `M` | Mute triggers (the video keeps playing) |
| `O` | Open the projector window |
| `1` to `9` | Load preset 1 to 9 |
| `?` | Show this list on screen |

In the projector window: double-click or press `F` for full screen.

---

## Presets

A preset saves all your settings so you can come back to a sound.

- **Save:** type a name in the **PRESETS** box and click **SAVE**.
- **Load:** click a preset's name, or press its number key (**1** to **9**).
- **Back up to a USB stick:** click **EXPORT ALL**. A file called `crt9-presets.json` goes to your Downloads folder. Copy it to the stick.
- **Load on another laptop:** click **IMPORT** and choose that file.

Settings and presets stay saved in the browser, even after you close it. They are kept per browser, so presets saved in Chrome don't show up in Edge. Use EXPORT/IMPORT to move them.

### Starter presets
1. **Static Choir:** quiet and sparse, with long drones.
2. **Tape Snap:** sharp hits on cuts and flashes, and the tape loop records by itself.
3. **Full Meltdown:** everything on, CHAOS high.

---

## What it does, in more detail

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
- Per-lane **probability, note range, velocity (random, follow the picture, or a mix), duration, cluster size, output and channel**
- **Drones** up to about 30 seconds long
- **CC mode:** a lane's **SENDS** setting can send the feature as a MIDI CC instead of (or as well as) notes, for example motion → filter cutoff, with CC number, min/max and smoothing
- **Multiple outputs at once:** hardware synths and a DAW in the same set

### Safety: how PANIC works
**PANIC** (or `Esc`) sends a note-off for every note CRT-9 is tracking, then All Notes Off (CC 123), All Sound Off (CC 120) and sustain off (CC 64) on all 16 channels of every output in use. It also stops the tape loop. It runs by itself when MIDI gear is plugged in or unplugged, when you switch an output off, and when you close or reload the page.

Every note's "off" message is scheduled at the same moment as the note itself, so notes end on time even if the computer hiccups.

---

## Known limits

- Browser only. It needs Chrome or Edge on a computer for MIDI.
- Long 4K files make the browser work hard. Use 1080p or lower.
- Which video formats play depends on the browser (MP4/H.264 and WebM are safest).
- The playlist isn't saved between sessions. Browsers don't allow a page to reopen your files by itself, so add your clips again after a restart. Settings and presets are saved.
- Timing is good, not sample-accurate. Triggers happen at the video's frame rate (25–60 times per second).

---

## For tinkerers

### Running it on your own computer

Web MIDI only works on secure pages: `https://` or `http://localhost`. Double-clicking `index.html` will **not** work.

```bash
git clone https://github.com/notirajames/crt-9.git
cd crt-9
python3 -m http.server 8000
```

Then open `http://localhost:8000` in Chrome.

### Publishing with GitHub Pages

1. Push the repo to GitHub.
2. Go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Select the `main` branch and the `/ (root)` folder, then save.
5. The site appears at `https://notirajames.github.io/crt-9/` within a minute or two.

### Custom domain (crt9.ggwptech.com)

The `CNAME` file in the repo root tells GitHub Pages to serve CRT-9 at `crt9.ggwptech.com`.

1. In Cloudflare (DNS for `ggwptech.com`), there is a record: type **CNAME**, name **crt9**, target **notirajames.github.io**, proxy status **DNS only** (grey cloud). It must stay grey. An orange "Proxied" cloud stops GitHub from issuing the HTTPS certificate, and the site shows "page not found".
2. In **Settings → Pages**, **Custom domain** shows `crt9.ggwptech.com` with a green DNS check, and **Enforce HTTPS** is ticked. Web MIDI only works over https.

The rest of `ggwptech.com` is not affected. To move CRT-9 to another address, edit or delete `CNAME`.

### Project structure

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

Plain HTML, CSS and JavaScript. No framework and no build step, so it's easy to open up and hack on. Every file is commented.

Tip: open the browser console (**F12**) and type `crt9` to look at the live settings, engine and MIDI state.

---

## License

MIT. See [LICENSE](LICENSE).
