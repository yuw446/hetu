<!-- {"title":"Setting off an AI card","about":"Starting a Semantic card by a trigger, what happens while the last run still goes, and how many wait"} -->
A Semantic card reads the text you plug into it, but your text doesn't start it, since each run costs money. Give your card a
trigger outlet too, plug that into the Semantic card's `run`, and send it when something is finished, not on each key.

```html {"name":"Ask when done","about":"Text that goes to an AI when you press","outlets":[{"name":"text","type":"text","label":"Text"},{"name":"done","type":"trigger","label":"Done"}],"width":360,"height":240}
<main class="card-root">
  <div class="card-look text">
    <textarea class="card-fill-in" id="text" aria-label="Your question" placeholder="Write a question"></textarea>
  </div>
  <div class="card-bar">
    <button class="icon card-go" type="button" data-icon="play" aria-label="Send it on" id="go" disabled></button>
    <span class="card-said" id="said" role="status"></span>
  </div>
</main>

<script>
  const $ = (id) => document.getElementById(id);
  $('text').addEventListener('input', () => { $('go').disabled = !$('text').value.trim(); $('said').textContent = ''; });
  $('go').addEventListener('click', () => {
    hetu.send('text', $('text').value);
    hetu.send('done');
    $('said').textContent = 'Sent on';
  });
</script>
```

`await hetu.send('done')` gives why nothing started, or `''`. A card can set off AI cards once every 2 seconds.

## While the last one still runs

Each trigger starts a run of its own: the Semantic cards plugged into it, and those after them. `busy` says what a new one does while the last one of
your card isn't through yet:

```js
hetu.send('done', undefined, { busy: 'replace' });
```

| busy | What the new one does |
| --- | --- |
| `queue` | Waits its turn. That's also what happens without `busy` |
| `skip` | Nothing: it's left out |
| `replace` | Stops the last one, and those that wait, and takes their place |
| `beside` | Runs at the same time |

It's only about the runs your own card set off. What they may use in a day stays the same.

## How many wait: hetu.waiting(fn)

`fn(n, { forYes })` runs at once, and each time the number changes. `n` is how many runs of your card wait their turn. `forYes` is `true` when they wait for
the owner's yes further on, like at an "Ask me first" card.

```js
hetu.waiting((n, { forYes }) => {
  count.textContent = n ? `${n} waiting${forYes ? ' for your yes' : ''}` : '';
});
```

Hetu's own Button card does just this. Put the number in a `card-count`, last in the `card-bar`.
