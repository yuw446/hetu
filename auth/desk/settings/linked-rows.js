// The rows of one connected app (linked.js): an agent with whether it may use the app and change things there, and a tool with what it is and its switch.

import { riskWords } from '../cards/risk-marks.js';

/**
 * app: as the server gives it. call(path, method, body), took(answer): how a change is sent and kept. flip(id, on, path, body, then): a switch that saves.
 * changed(): a switch was kept. tell(text, how), back(): the line under the app's name. find(id): the app as it is now.
 */
export function appRows({ el, app, call, took, flip, tell, back, find, changed }) {
  /** A tick box that saves. path, body(on): what it asks for. */
  function box(on, usable, path, body) {
    const b = el('input', { type: 'checkbox', checked: on ? true : null, disabled: !usable });
    b.addEventListener('change', async () => {
      b.disabled = true;
      const r = await call(`/${app.id}/${path}`, 'PUT', body(b.checked));
      b.disabled = false;
      if (took(r)) return back();
      b.checked = !b.checked;
      tell(r.error || 'That didn’t save. Try again.', { bad: true });
    });
    return b;
  }
  const alters = app.tools.some((t) => t.state !== 'barred' && t.does !== 'looks');

  /** What an agent's box for changes says. It goes with whether the app asks (linked-all.js). */
  const says = () =>
      find(app.id)?.skips ? 'May also change things, without asking' : 'May also change things, with my yes',
    boxes = [];
  const asks = () => {
    for (const x of boxes) x.textContent = says();
  };
  function agentRow(x, i) {
    const path = `agents/${x.conn}`,
      also = box(app.changers.includes(x.conn), app.lets.includes(x.conn), path, (on) => ({ changes: on }));
    const word = el('span', {}, says());
    boxes.push(word);
    return el(
      'li',
      {},
      el(
        'span',
        { class: 'set-what' },
        el('label', { for: `app-ai-${i}` }, x.name),
        alters ? el('label', { class: 'app-free' }, also, word) : null,
      ),
      flip(
        `app-ai-${i}`,
        app.lets.includes(x.conn),
        path,
        (on) => ({ on }),
        (on) => {
          also.disabled = !on;
          also.checked = !!find(app.id)?.changers.includes(x.conn);
          changed();
        },
      ),
    );
  }
  /** t: a tool, i: its place among all of the app's. */
  function toolRow({ t, i }) {
    const path = `tools/${encodeURIComponent(t.name)}`,
      free = box(t.free, t.state === 'on', path, (on) => ({ free: on, stamp: t.stamp }));
    return el(
      'li',
      {},
      el(
        'span',
        { class: 'set-what' },
        el('label', { for: `app-tool-${i}` }, t.name),
        t.risks ? riskWords(el, t.risks) : null,
        t.does === 'weighs' ? el('small', {}, 'Asks every time') : null,
        t.about ? el('small', { class: 'app-says', title: t.about }, t.about) : null,
        t.state === 'changed'
          ? el('small', { class: 'bad' }, 'The app changed this tool, so it’s off. Look at it before you switch it on.')
          : null,
        t.says
          ? el(
              'details',
              { class: 'app-all' },
              el('summary', {}, 'All an agent reads of it'),
              el('pre', { tabindex: '0' }, t.says),
            )
          : null,
        t.free === undefined ? null : el('label', { class: 'app-free' }, free, 'Without asking me'),
      ),
      flip(
        `app-tool-${i}`,
        t.state === 'on',
        path,
        (on) => ({ on, stamp: t.stamp }),
        (on) => {
          free.disabled = !on;
          free.checked = !!find(app.id)?.tools.find((x) => x.name === t.name)?.free;
          changed();
        },
      ),
    );
  }
  return { agentRow, toolRow, asks };
}
