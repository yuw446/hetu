<!-- {"title":"Web services and keys","about":"Asking a web service with hetu.fetch, and how a key is allowed"} -->
If all you need is a service's answer, or to send it something, use the built-in API call card (kind `api_call` in `board_add_card`, with `call`).
It takes no code: a placeholder in the address is an inlet, and a part of the answer an outlet. The owner sees the whole request and allows it. You can't, and you can't read the answer.
Write a custom card when it has to be drawn, or takes several requests.

A card reaches no address by itself. `hetu.fetch` goes through Hetu's server, which adds the API key. The code never sees the key, and
must not ask for one.

1. Name the services in the artifact's `hosts`, like `["api.openai.com"]`: up to 3, with no `https://` and no path.
   Say in `reasons` what each is for, in one line: `{ "api.openai.com": "Lists the models your key can use" }`. The owner reads it beside the question.
2. The owner needs a key for each, under API keys in the Hetu menu. A service that takes no key needs none: see below.
3. The owner presses Allow on the card. That counts for this code and these hosts, so a change to either asks again.

For a service Hetu may not know, say in a comment in the code how it takes its key, so the owner only has to paste it:

```js
// hetu-key: api.example.com query appid
// hetu-key: api.example.com header x-api-key
// hetu-key: api.example.com bearer
// hetu-key: api.example.com none
```

Until then the request waits. If the owner says "Not now", it fails. So show something meanwhile, and catch the error:

```html {"name":"Models","about":"The models a key can use","hosts":["api.openai.com"],"outlets":[{"name":"names","type":"text","label":"Names"}],"width":360,"height":288}
<main class="card-root">
  <div class="card-look text">
    <ul class="card-list" id="list"></ul>
    <p class="card-empty" id="empty">Press the button to ask OpenAI which models your key can use.</p>
  </div>
  <p class="card-said bad" id="bad" role="status" hidden></p>
  <div class="card-bar">
    <button class="icon card-go" type="button" data-icon="reload" aria-label="Get the list" id="go"></button>
  </div>
</main>

<script>
  const $ = (id) => document.getElementById(id);
  $('go').addEventListener('click', async () => {
    $('go').disabled = true; $('go').setAttribute('aria-busy', 'true'); $('bad').hidden = true;
    try {
      const r = await hetu.fetch('https://api.openai.com/v1/models');
      if (!r.ok) throw new Error(`OpenAI answered ${r.status}.`);
      const names = (await r.json()).data.map((m) => m.id).sort();
      $('list').replaceChildren(...names.map((n) => { const li = document.createElement('li'), s = document.createElement('span'); s.textContent = n; li.append(s); return li; }));
      $('empty').hidden = true;
      hetu.send('names', names.join('\n'));
    } catch (e) { $('bad').textContent = e.message; $('bad').hidden = false; }
    $('go').disabled = false; $('go').removeAttribute('aria-busy');
  });
</script>
```

## A service that takes no key

Name it in `hosts` and ask it with `hetu.fetch` in the same way. Say `none` in the comment above, so the owner isn't asked for a key.
The card still asks the owner first, unless they opened that site for all cards in Settings, under Sites, or for one board in its Access, under Sites. A board can also be set to ask only its listed sites, or none, and then the card is refused there. That opens reading alone: a request
that isn't a GET waits until the owner lets this card change things there. Some cards ask even
then, such as one that rows of a Records card reach. A site the owner blocked can't be asked at all.

## The limits

- `https` only, to exactly the hosts you named.
- 8 requests at a time from a card. 30 a minute and 500 in 24 hours for each key, or each site without one, all cards together.
- An answer up to 5 MB, within 60 seconds. No streaming.
- Without a key, up to 100 KB out in a request, and 1,000 requests in 24 hours for all such sites together.
- `body` is text or something JSON can hold. Leave out sign-in headers: Hetu sets them.

## A page made for Claude or ChatGPT

Its own `fetch` and `window.claude.complete` go the same way, so they work once the key is allowed. Whatever key the code sends itself is
left out.

## What an allowed card can do

It can send that service whatever is plugged into it. So name only the hosts the card needs, and say in its how-to what it sends.
