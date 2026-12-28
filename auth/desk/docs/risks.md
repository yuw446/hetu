<!-- {"title":"Actions with a risk","about":"Reset, delete, send, pay: which kind each is, how its button shows it, and when to ask first"} -->
Before you write a card, list what each button, key and inlet of it does that somebody could regret. Find its kind below. The kind says how the
button shows it and whether the card asks first.

## The kinds

| Kind | Such as | Its button | Before it happens |
| --- | --- | --- | --- |
| Comes back | Clear what's ticked, reset the settings, start over, take out a row, replace a text | Its plain icon, with `undo` beside it | Nothing. It happens at once, and `undo` brings it back |
| Deletes | Delete entries, empty the card, reset a count of months, write over what can't be kept | `card-risk`, in red | Ask, in a `card-ask` |
| Money | Run a paid service, buy, order | Words with the amount: "Make 4, $0.16" | The words are the warning. Ask when the amount isn't known, or is far more than usual |
| Sends | Mail, post, publish, message somebody | Words with who gets it: "Send to Ana" | Ask, and show what goes and to whom, unless both are in sight beside the button |
| Access | Share, invite, make a link, let something use a key | Words with who gets in | Ask, and say how to take it back |
| Devices | A lamp, a lock, a heater, a motor | Words or an icon that name the thing | Nothing for what a second press undoes, like a lamp. Ask for a lock, heat, or what moves |
| Computer | Run a program, write or delete a file | Words that name the computer | Ask, and show what will run |

When one action is of two kinds, take the stricter. When you can't tell, treat it as one that deletes.

## First, make it come back

A question before every press teaches people to press yes without reading. So turn as much as you can into the first kind:

- Keep what was there before you take it away, and save it with the rest (`hetu.save({ items, before })`), so that `undo` still works after the board was closed.
- Say what happened and how much, in `card-said`: "12 cleared". `undo` is `disabled` while there's nothing to bring back.
- "Reset" says what it resets. Settings and content are two buttons, never one.
- What costs nothing to make again, like a view, a search or a chart that fills again by itself, needs neither `undo` nor a question.

## Asking

A card can't open `confirm()`: it does nothing there. Ask on the card, between `card-look` and `card-bar`:

```html
<section class="card-ask" id="ask" role="group" aria-labelledby="asks" hidden>
  <p id="asks"></p>
  <button type="button" id="keep">Keep</button>
  <button class="card-risk" type="button" id="yes">Delete</button>
</section>
```

- **Say what goes, how much, and that it's for good:** "Delete all 12 entries? They can't come back." Never "Are you sure?".
- **The answers are verbs**, "Keep" and "Delete", not "Yes" and "OK". `card-risk` is only for what's lost: the yes to the other kinds is a plain button.
- **The safe answer has the focus**, so Enter keeps things. Escape keeps them too, and then the focus goes back to the button that asked.
- **The button that asks stands last in the bar's code**, so it shows farthest from the main one.
- **One yes is for one act**, as it was asked. When what it's about changes meanwhile, close the question.
- **Ask once.** No second question, no word to type, no "don't ask again".
- While it works, the button is `aria-busy`. Then say it's done, or in `card-said bad` that it isn't and what's still there.

## Without a hand

- A `trigger` inlet may do what comes back. For any other kind it opens the question and waits. Only a card whose whole job is that act, like one that sends,
  does it on a trigger, since plugging the cord in was the yes. Its inlet's label says it: "Send", not "Go".
- Nothing with a risk happens when the card opens, on a timer, or because a value came in again. A cord brings its last value each time a board opens.
- An agent can press and plug in too, and doesn't see a colour. Name each of these actions, its kind and whether it comes back in the card's `howto`.

## Before it's done

Press each one in `artifact_test`: `undo` brings everything back, "Keep" changes nothing, and a trigger deletes nothing by itself.

## A whole card

A log that clears with a way back, and deletes with a question:

```html {"name":"Small log","about":"Writes lines down with their time, and shows how to clear with a way back and delete with a question","width":360,"height":336,"inlets":[{"name":"line","type":"text","label":"Line"}],"outlets":[{"name":"lines","type":"text","label":"Lines"}]}
<main class="card-root">
  <div class="card-look text">
    <form id="form"><input id="add" aria-label="Write a line" placeholder="Write a line" maxlength="200" enterkeyhint="done"></form>
    <ul class="card-list" id="list"></ul>
    <p class="card-empty" id="empty">Nothing written yet.</p>
  </div>
  <section class="card-ask" id="ask" role="group" aria-labelledby="asks" hidden>
    <p id="asks"></p>
    <button type="button" id="keep">Keep</button>
    <button class="card-risk" type="button" id="yes">Delete</button>
  </section>
  <div class="card-bar">
    <button class="icon" type="button" data-icon="undo" aria-label="Bring back what was put away" id="undo" disabled></button>
    <button class="icon" type="button" data-icon="clear" aria-label="Put all lines away" id="clear" disabled></button>
    <button class="icon card-risk" type="button" data-icon="trash" aria-label="Delete everything for good…" id="trash" disabled></button>
    <span class="card-said" id="said" role="status"></span>
  </div>
</main>

<script>
  // A log of short lines.
  // In:    line   text, one more line
  // Out:   lines  all of them, a line each
  // Saved: the lines, those put away, so undo works after the board was closed, and the last text that came in
  // Risks: "Put away" comes back. "Delete everything" doesn't, so it asks.
  const MOST = 200;   // lines that are kept

  const $ = (id) => document.getElementById(id);
  let lines = [], before = null, last = '';   // lines: { at, text }; before: the ones put away

  function draw() {
    $('list').replaceChildren(...lines.map((l) => {
      const row = document.createElement('li'), text = document.createElement('span'), at = document.createElement('small');
      text.textContent = l.text; at.textContent = l.at;
      row.append(text, at);
      return row;
    }));
    $('empty').hidden = !!lines.length;
    $('clear').disabled = !lines.length;
    $('undo').disabled = !before;
    $('trash').disabled = !lines.length && !before;
    hetu.send('lines', lines.map((l) => l.text).join('\n'));
  }
  const count = (n) => `${n} ${n === 1 ? 'line' : 'lines'}`;
  function changed(says) { $('said').textContent = says; ask(false); draw(); hetu.save({ lines, before, last }); }
  function add(text) {
    if (!text.trim()) return;
    const at = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    lines = [{ at, text: text.trim() }, ...lines].slice(0, MOST);
    changed('');
  }
  /** Opens the question, or closes it. back: the button that asked gets the focus again. */
  function ask(open, back = false) {
    if (open) $('asks').textContent = `Delete ${count(lines.length + (before?.length || 0))}? This can’t be undone.`;
    $('ask').hidden = !open;
    if (open) $('keep').focus();
    else if (back) $('trash').focus();
  }

  $('form').addEventListener('submit', (e) => { e.preventDefault(); add($('add').value); $('add').value = ''; });
  $('clear').addEventListener('click', () => {
    const n = lines.length;
    before = [...lines, ...(before || [])]; lines = [];
    changed(`${count(n)} put away`); $('undo').focus();
  });
  $('undo').addEventListener('click', () => { lines = [...lines, ...before]; before = null; changed('Back again'); $('add').focus(); });
  $('trash').addEventListener('click', () => ask($('ask').hidden, true));
  $('keep').addEventListener('click', () => ask(false, true));
  $('ask').addEventListener('keydown', (e) => { if (e.key === 'Escape') ask(false, true); });
  $('yes').addEventListener('click', () => { lines = []; before = null; changed('Deleted'); $('add').focus(); });
  hetu.ready.then((kept) => {
    if (kept) { lines = [...lines, ...kept.lines]; ({ before, last } = kept); }
    draw();
    // A cord brings its last text again each time the board opens: that one isn't new.
    hetu.on('line', (text) => { if (text !== last) { last = text; add(text); } });
  });
</script>
```
