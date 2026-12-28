# Sound

Synth cards, Pure Data, MIDI, and the sounds of the desk itself. File names count from `auth/`.

- The synth cards (`desk/sound/synth.js`): Piano, Oscillator, Envelope, Sound filter, Scope, Spectrum, Volume, Pads and Sample, wired with cords like a Pure Data
  patch. "Synth" in the + panel puts ten cards on the board, wired up. Unlike Pd cards they share one engine: all those of
  the open board run together on the browser's sound thread (`desk/sound/synth-worklet.js`), so a cord between them is exact to the sample.
  `desk/sound/synth-rules.js` says what each setting means and turns the board into an order to run in; `desk/sound/synth-dsp.js` makes the
  sound in plain JavaScript, and `test/synth.test.js` listens to it without a browser.
  - Up to ten notes sound at once, and a sound cord carries each note apart from the others. So one Envelope shapes every note by itself,
    and a finger on an MPE keyboard bends only its own note (48 semitones; a wheel 2). A pedal (controller 64) holds notes.
    An Envelope knows the notes from the sound plugged into it. With no sound plugged in it gives out its own shape, for a filter's Sweep.
    You drag its shape (`desk/sound/envelope.js`): times on a log scale from 3 ms to 8 s, and a bend for each slope, which the card and the
    engine work out from the same formula (`bent` in `synth-rules.js`). Its presets are only settings: the name is found from them, not kept.
  - An Oscillator set to Slow is the slow wave: into Bend for vibrato, into Sweep to open and close a filter. A fast one into Bend is FM,
    and keeps its tone all over the keyboard. With no notes plugged in, an Oscillator drones.
  - Settings are 0 to 1 (`knobs` on the pane), so a number from a cord moves one. It comes 60 times a second and is smoothed over 20 ms.
    What has to be faster goes by a sound cord. Loops are refused, as for all cords, so there's no feedback between cards.
  - Sound starts by Play on a Volume card, or by a key on a Piano card that leads to one that wasn't stopped by hand. Its
    loudness is held back at the end. A Mic, a Pd patch or a File card that plays can be plugged in (four at once; the File card is silent itself while a card further on plays it), and Capture, Listen and Pd take a synth's sound.
  - A Spectrum shows which pitches are in any sound, 20 Hz to 20 kHz from left to right, and names the strongest (`desk/sound/spectrum.js`). It looks at the
    last 8,192 samples, a sixth of a second, so that low notes come apart. A Scope or a Spectrum on a Mic or a Pd patch that's on
    draws it with no Volume card on the board, and plays nothing out loud.
  - A custom card can have a `sound` port, and is then a strip of this engine (`soundRole` in `synth-rules.js`): a microphone if it only gives sound out, a
    loudspeaker if it takes some in. Its code sets gain, gate, low cut, balance and ceiling, and hears only peaks in whole decibels (`desk/custom/made-sound.js`; the docs page
    Sound). The settings are made safe on both sides of the thread. The code hears a level that a microphone reaches only after a yes for that card, its code and its
    ports, kept in the browser. The row that says the microphone is on, and stops it, is Hetu's, outside the frame.
    These cards play left and right by themselves, past the Volume cards' output, through one more limiter. Between cards the sound is still mono.
  - A Scope takes a number too, and gives it on. That's drawn as it goes by, now at the right, over the last 5 to 60 seconds (`span` on the pane),
    always on the scale from 0 to 1 (`desk/cords/trace.js`). It needs no Play. The past isn't kept: it starts again when the board is opened.
  - The sampler (`desk/sound/sample.js`) is two more cards on the same engine. Pads gives notes 36 to 51, as pads on the table usually do. A Sample card holds one
    sound of up to a minute and answers one pad, or every key at its own pitch (as it is on middle C, or on the first pad). It plays to its end, while held, or over
    and over. "Sampler" in the + panel puts eight cards on the board, with four drums made in code (`desk/sound/drums.js`), so nobody's recordings are in Hetu.
  - Only the minute that's used is kept, as WAV, whatever file it came from, and a card reads nothing else when a board opens (`soundOf`). A small compressed file can unpack to
    hours of sound and crash the page, so a chosen one is asked for its length first, and more than ten minutes is refused.
  - A sound opened from a dropped file (`desk/cards/opening.js`) is read from that file each time, so there's no second copy of it, and where Start stands is kept on the device.
  - A Sample card records what's plugged into its sound inlet, a Mic or any sound on the board, which goes no further. The recording is cut to where it sounds, made
    louder, and kept as a WAV file in a note of its own, as File cards' files are, so the next one doesn't take its place. A board file leaves it out. On the board
    without a sign-in, and offline, it stays on the page only.
- Pure Data patches (`desk/sound/pd.js`): a Pd patch card opens a `.pd` file, with any others it uses, and runs it in the browser with
  Pd itself, built from [libpd](https://github.com/libpd/libpd) (`libs/pd/build.sh`, by hand; BSD licence). `desk/sound/pd-patch.js` reads
  the patch: its own window's inlets, outlets, sliders and buttons become sockets, eight on a side; so do sound (`[adc~]`, `[dac~]`)
  and MIDI (`[notein]` and the like). A number from a cord is 0 to 1; into a slider it's scaled to the slider's own range, into an
  `[inlet]` it stays as it is. Objects from other libraries aren't there, and the card names those it had to leave out.
  - The patch runs on the browser's sound thread (`desk/sound/pd-worklet.js`), which has no page, network or files, so one from a
    stranger can only make sound and numbers. `[netsend]`, `[netreceive]` and `[pd~]` aren't built in. A limiter holds back
    its sound, and one that never ends is turned off after four seconds.
  - The desk's policy has `'wasm-unsafe-eval'` for this: it lets the page's own scripts start WebAssembly, and nothing else.
  - The files are kept per card in `auth.db` (`src/cards/patches.js`), and go a month after their card did. Signed in only.
- MIDI (`desk/sound/midi.js`): a MIDI card passes on every event from the keyboards, pads and knobs plugged into the computer, by
  its MIDI outlet, which custom cards take (a port of type `midi`; the event is described in `src/boards.js`). For cards that
  take numbers it also gives the last note's height, force, bend and slide, and a knob, and a trigger at each key. It reads
  MPE keyboards (a Roli), where each note has its own channel and expression. It listens after Start is pressed. Chrome, Edge
  and Firefox on a computer have Web MIDI; Safari and iPads don't. A key that sets off a chain that's still running is
  skipped, not queued.
- Sounds (`desk/sound/sounds.js`): short ones for what they do on a board (moving and folding cards, cords, runs) and for what waits for them. They're
  worked out in code, so there are no recordings and nothing to license. `MOMENTS` holds the notes, a set (wood, bell or string) plays them, and
  `CHOSEN` says which set plays which moment. The desk plays one with `sfx(moment)`; what a sync or an agent changes makes none. A card that's dragged
  or resized ticks as it passes the grid's dots (`over`), softer the quicker it goes and never more than 16 times a second. None plays while a
  Mic or a Pd card is on, a synth plays, or a Capture card records: a new card that listens or plays joins `quiet` in `wireSounds`. On or off and the volume are in Settings,
  kept on the device.
- Beside other apps' sound (`desk/sound/mixing.js`): on an iPad or a phone Hetu's sound plays along with music from another app, the synth and Pd cards too. Safari's
  own choice comes too late to be sure of that, so the desk says it (`navigator.audioSession`) before it makes any sound. A video or sound with sound of its own takes the speaker while it plays,
  a Mic card while it's on, and a Browser card's site from the first press into it until the card is closed. A new card that opens a microphone calls `take(who, true)` before and `letGo` after, turns it off in `left`,
  and stops every copy (`clone`) of its track too: one copy keeps the whole iPad recording, with other apps stopped and Bluetooth headphones at a phone call's quality.
