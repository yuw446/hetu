/* What a Semantic, API call, Picture, Video or File card came to, on a friend's page (results.js sends it), after reading.js in the same script. Only to look at. */
/* global CARDS, by, give, reading */
// eslint-disable-next-line no-unused-vars -- follow.js uses it
const came = (() => {
  const { el, drawn } = reading,
    all = CARDS.filter((c) => c.result);
  /** The words of a table as its rows, by the usual rules of such files. */
  function rowsOf(text, sep) {
    const rows = [[]];
    let cell = '',
      quoted = false;
    const ends = () => {
      rows.at(-1).push(cell);
      cell = '';
    };
    for (let i = 0; i < text.length && rows.length <= 500; i++) {
      const x = text[i];
      if (quoted) {
        if (x !== '"') cell += x;
        else if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else if (x === '"' && !cell) quoted = true;
      else if (x === sep) ends();
      else if (x === '\n') {
        ends();
        rows.push([]);
      } else if (x !== '\r') cell += x;
    }
    if (cell || rows.at(-1).length) ends();
    return rows.filter((r) => r.length).slice(0, 500);
  }
  const inLines = (text) => {
    try {
      const v = JSON.parse(text);
      return v && typeof v === 'object' ? JSON.stringify(v, null, 2) : text;
    } catch {
      return text;
    }
  };
  const tableOf = (text, sep) => {
    const [head = [], ...rows] = rowsOf(text, sep);
    return el(
      'table',
      {},
      el('thead', {}, el('tr', {}, ...head.map((x) => el('th', {}, x)))),
      el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((x) => el('td', {}, x))))),
    );
  };
  function show(c, is) {
    const kind = is && ['picture', 'video', 'sound'].find((k) => is[k]),
      src = kind && `card/${c.id}?${is[kind]}`,
      none = (words) => el('p', { className: 'none' }, words),
      onerror = () => c.view.replaceChildren(none('It can’t be shown in this browser.'));
    c.view.classList.toggle('empty', !is);
    c.view.classList.toggle('whole', kind === 'picture' || kind === 'video');
    if (!is) c.view.replaceChildren(none('Nothing here yet'));
    else if (kind === 'picture') c.view.replaceChildren(el('img', { src, alt: c.name, draggable: false, onerror }));
    else if (kind) {
      const n = el(kind === 'video' ? 'video' : 'audio', { src, controls: true, preload: 'metadata', onerror });
      n.playsInline = true;
      n.setAttribute('aria-label', c.name);
      c.view.replaceChildren(n);
    } else
      c.view.replaceChildren(
        ...(is.as === 'words'
          ? drawn(is.text.split('\n'))
          : is.as === 'plain'
            ? [el('pre', {}, inLines(is.text))]
            : [tableOf(is.text, is.as === 'tsv' ? '\t' : ',')]),
        ...(is.cut ? [none('The rest is too long to show here.')] : []),
      );
  }
  for (const c of all) {
    c.view = el('div', { className: 'paper came-to', tabIndex: 0 });
    c.view.setAttribute('role', 'group');
    c.view.setAttribute('aria-label', c.name);
    c.pane.append(c.view);
    show(c, null);
  }
  /** What it gives on in a friend's own copy: its words. */
  const says = (c) => {
    for (const o of c.out) if (o.type === 'text') give(c.id, o.name, c.is?.text ?? '');
  };
  return {
    says,
    /** x: { card: what it came to }. */
    news(x) {
      for (const [id, is] of Object.entries(x)) {
        const c = by.get(id),
          key = JSON.stringify(is);
        if (!c?.view || key === c.had) continue;
        c.had = key;
        c.is = is;
        show(c, is);
        says(c);
      }
    },
  };
})();
