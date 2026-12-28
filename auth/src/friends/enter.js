// The door of the page a friend opens: their link, then the code from their email. A link with a key (#key=…) opens it at once, and the key can be typed too.
// What's behind the # of the link is sent once, by this page alone.
(async () => {
  const at = (id) => document.getElementById(id),
    said = location.hash.slice(1),
    key = /^key=(.+)$/.exec(said)?.[1],
    token = key ? '' : said;
  const call = async (path, body) => {
    try {
      const r = await fetch(
        path,
        body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
      );
      return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
    } catch {
      return { ok: false, error: 'This page can’t reach Hetu. Are you offline?' };
    }
  };
  const load = (src) =>
    new Promise((done, fail) => {
      const s = document.createElement('script');
      Object.assign(s, { src, onload: done, onerror: fail });
      document.body.append(s);
    });
  async function open() {
    history.replaceState(null, '', location.pathname); // the link isn't needed any more, and isn't left on the screen
    if ((await call('me')).together) return location.replace('with'); // the desk itself (room.js)
    try {
      await load('board.js');
      await load('follow.js');
    } catch {
      document.body.classList.add('waiting');
      at('code').hidden = true;
      at('ask').textContent = 'It can’t be opened just now. Load the page again in a moment.';
    }
  }
  /** Its key opens it, without anything else. */
  async function unlock(typed) {
    const got = await call('knock', { key: typed });
    if (got.in) await open();
    return got;
  }
  if (key) {
    history.replaceState(null, '', location.pathname); // also when it leads nowhere
    const got = await unlock(key);
    if (!got.in) at('ask').textContent = got.error || 'This link doesn’t lead anywhere any more.';
    return;
  }
  if (token) {
    const r = await call('knock', { token });
    if (r.in) return open();
    if (!r.code) {
      at('ask').textContent = r.error || 'This link doesn’t lead anywhere any more.';
      return;
    }
    at('ask').textContent = `${r.by || 'A friend'} is showing you something live. Hetu sent a code to ${r.to}.`;
    at('code').hidden = false;
    at('digits').focus();
    at('door').addEventListener('submit', async (e) => {
      e.preventDefault();
      at('wrong').textContent = '';
      const got = await call('enter', { token, code: at('digits').value });
      if (got.in) return open();
      at('wrong').textContent = got.error || 'That didn’t work. Try again.';
      at('digits').select();
    });
    return;
  }
  if ((await call('me')).in) return open();
  at('ask').textContent = 'Open the link you were given, or type its key.';
  const field = at('digits');
  document.querySelector('#code label').textContent = 'Key';
  Object.assign(field, { inputMode: 'text', autocomplete: 'off', autocapitalize: 'characters', maxLength: 20 });
  field.spellcheck = false;
  field.classList.add('key');
  at('code').hidden = false;
  at('door').addEventListener('submit', async (e) => {
    e.preventDefault();
    at('wrong').textContent = '';
    const got = await unlock(field.value);
    if (got.in) return;
    at('wrong').textContent = got.error || 'That didn’t work. Try again.';
    field.select();
  });
})();
