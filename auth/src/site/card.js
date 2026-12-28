/* global SAVED, TEXTS, ACCENT */
/* Stands in for the board when a card is a page of its own (../site.js). It comes before Hetu's own start of a card's page (desk/custom/made-frame.js), which asks its
   parent for what the card needs: on a website that's this same window. SAVED, TEXTS and ACCENT are written in ahead of it. Nothing here keeps or sends anything. */
(() => {
  window.name = ''; // the board gives a card its theme that way; here the visitor's device chooses
  const hello = ({ source, data, ports }) => {
    if (source !== window || data?.hetu !== 'hello' || !ports[0]) return;
    removeEventListener('message', hello);
    const card = ports[0],
      answer = (n, x) => card.postMessage({ reply: { n: Number(n), ...x } });
    card.onmessage = ({ data: m }) => {
      if (!m || typeof m !== 'object') return;
      if (typeof m.problem === 'string') console.error(m.problem);
      else if (m.ask) answer(m.ask.n, { error: 'A website made with Hetu asks no other service.' });
      else if (m.pictures)
        answer(
          m.pictures.n,
          m.pictures.what === 'get' ? { error: 'That picture isn’t on the website.' } : { value: false },
        );
      else if (m.store)
        answer(
          m.store.n,
          m.store.do === 'set'
            ? { error: 'A website made with Hetu keeps nothing.' }
            : { value: { ask: false, get: null, delete: true }[m.store.do] ?? { used: 0, most: 0, pieces: [] } },
        );
      else if (m.tick) answer(m.tick.n, { value: 'Notes can’t be changed from the website.' });
      else if (m.picture) {
        m.picture.close();
        card.postMessage({ sent: true });
      } else if (Number.isInteger(m.n)) answer(m.n, { value: '' }); // a trigger: nothing comes after the card here
    };
    card.postMessage({ start: SAVED });
    if (ACCENT) card.postMessage({ accent: ACCENT, zooms: false, page: null });
    for (const [name, parts] of Object.entries(TEXTS))
      card.postMessage({
        in: name,
        text: parts
          .map((x) => x.text)
          .filter((t) => t.trim())
          .join('\n\n'),
        parts,
      });
  };
  addEventListener('message', hello);
  // The page's sandbox sends no form, so a form's button still tells the card's own code. Links are leave.js's.
  addEventListener('click', (e) => {
    const at = e.target.closest?.('button, input');
    if (!at || e.defaultPrevented) return;
    if (
      !at.form ||
      at.disabled ||
      !['submit', 'image'].includes(at.type) ||
      !(at.formNoValidate || at.form.noValidate || at.form.reportValidity())
    )
      return;
    at.form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: at }));
  });
})();
