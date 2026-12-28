<!-- {"title":"Sound","about":"A microphone or a loudspeaker in a custom card: Hetu carries the sound, and the code says how it's treated"} -->
A card with a `sound` port has sound without ever holding it. Hetu's own sound engine carries it, the one the synth cards use, and the card's
code gets how loud it is and says what to do with it. So a card like this can have its own meters, sliders and buttons, and
nobody has to trust its code with a recording.

What the card is follows from its ports. The port is always called `sound`, one on each side at most:

| Ports | It is | Its sound |
| --- | --- | --- |
| `sound` out only | A microphone | From the microphone its owner picks, on to the cards plugged in. It isn't played out loud by itself |
| `sound` in | A loudspeaker | Plays what's plugged in, on this device |
| `sound` in and out | Both ways | The same, and passes it on. When a Volume card or another loudspeaker comes after it, that one plays it |

`sound` plugs into and out of Mic, Volume, Scope, Spectrum, Sound filter, Capture, Listen, Pd and the rest ([[Cards to plug into]]).
`hetu.on` and `hetu.send` don't work with it.

## The calls

```js
hetu.sound.set({ gain: 6, gate: -50, lowCut: 80 });   // at any time, and what's left out stays
hetu.sound.start();                                   // in a press: takes the microphone, or plays
hetu.sound.stop();
hetu.sound.beep();                                    // a loudspeaker only: a soft tone on the left, then on the right
hetu.sound.on((s) => { /* how it is now, and 30 times a second while it's on */ });
```

`start` and `beep` count only while someone presses in the card. Called at another time they do nothing, and `s.problem` says so. Every
change is smoothed over a few milliseconds, so a slider makes no clicks.

| Setting | Range | What it does |
| --- | --- | --- |
| gain | −120 to 36 dB | Louder or softer. 0 leaves it as it is |
| gate | −90 to 0 dB, or `null` | Lets nothing through that's quieter than this, after the gain |
| lowCut | 20 to 1000 Hz, or 0 | Takes away what's lower: rumble, hum, wind |
| side | `both`, `left`, `right` | Which side of a microphone with two |
| mute | true or false | Silence, while the meter goes on |
| balance | −1 left to 1 right | A loudspeaker's |
| ceiling | −60 to −1 dB | Nothing gets out louder than this. Hetu has a limit of its own at −1 dB, which no card can raise |
| clean | true or false | The browser's clean-up for speech: echo, noise and an even loudness. Off, a room sounds as it is, which music needs |

## What `on` gives

| | |
| --- | --- |
| is | `off`, `starting` or `on` |
| peaks | `[left, right]`: the loudest since last time, in whole decibels, −120 for silence and 0 for full. Measured before the card's own settings, so add your gain to draw what goes out |
| problem | A sentence for people when something is wrong, or `''`. Show it |
| mic | Whether a microphone reaches this card. For a loudspeaker: it may howl, so suggest headphones |
| waits | The sound plays, but the owner hasn't allowed the loudness yet, so `peaks` stay at −120 |
| rate, delay | Samples a second, and how many seconds later it's heard |

## What the owner sees

How loud a room is tells who is in it. So Hetu asks the owner, under the card, with what you said in `reasons` under `microphone`, before the code hears that of a microphone, and asks
again when the code or the ports change. The question says that the card runs in the browser, and that the sound goes only to the cards it's plugged into. Some of those can keep it or pass it on: a Sample or a Capture card
records it, and a Listen card gives out the words it heard, which a cord can take to an AI. A loudspeaker that a microphone leads to is asked about too, and plays meanwhile.

Hetu also draws a row of its own under these cards. It has the microphone or speaker, which a press there changes, and says while a microphone is
on, with a stop button. Don't draw those: the code isn't told what the devices are called. Leave the row 48px. A speaker can be picked in
Chrome and Edge only.

A microphone stops when its card is closed, its code changes or the page goes, and on an iPad or a phone when someone leaves Hetu for another app. It never starts by itself. In a test (`artifact_test`) there's no sound:
the card hears `off`.

## A small one

```html {"name":"Small mic","about":"A microphone with one slider","outlets":[{"name":"sound","type":"sound","label":"Sound"}],"width":288,"height":240}
<main class="card-root">
  <div class="card-look">
    <p class="card-big" id="loud" role="status">Off</p>
    <div class="card-rows"><label class="card-row"><span>Gain</span><input type="range" id="gain" min="-24" max="24" value="0"><output id="gain-is">0 dB</output></label></div>
  </div>
  <div class="card-bar">
    <button class="icon card-go" type="button" data-icon="mic" aria-label="Listen" id="go"></button>
    <span class="card-said" id="said" role="status"></span>
  </div>
</main>

<script>
  const $ = (id) => document.getElementById(id), gain = () => Number($('gain').value);
  let is = 'off';
  $('gain').addEventListener('input', () => { $('gain-is').textContent = `${gain()} dB`; hetu.sound.set({ gain: gain() }); });
  $('go').addEventListener('click', () => (is === 'off' ? hetu.sound.start() : hetu.sound.stop()));
  hetu.sound.on((s) => {
    if (s.is !== is) hetu.icon($('go'), s.is === 'off' ? 'mic' : 'stop', s.is === 'off' ? 'Listen' : 'Stop');
    is = s.is;
    const db = Math.max(...s.peaks);
    $('loud').textContent = is !== 'on' ? 'Off' : db <= -120 ? 'Silent' : `${db + gain()} dB`;
    $('said').textContent = s.problem;
  });
</script>
```
