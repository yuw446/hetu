// Two things for the whole of a connected app (linked.js): the bar over its tools, with how many are on, "Allow all" and "Turn all off", and the switch that lets its
// agents go ahead without asking. "Allow all" says what it turns on before it does, at the bottom of the window, where nothing in the list moves for it.

const some = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

/**
 * now(): the app as it is. words(text, onclick, attrs), info(id, about, text), flip(id, on, path, body, then): as in linked.js. foot: the window's bottom row, and usual() fills it as it was.
 * send(body): saves many at once, draws the page anew and answers what went wrong, or ''.
 */
export function appWhole({ el, fill, now, words, info, flip, foot, usual, send }) {
  const mine = () => now().tools.filter((t) => t.state !== 'barred'),
    /** Those one press may turn on. One the app changed waits for a look of its own. */
    off = () => mine().filter((t) => t.state === 'off'),
    count = el('small', {}),
    buttons = el('span', { class: 'app-bar-does' }),
    bar = el('div', { class: 'app-bar' }, el('div', { class: 'set-what' }, el('h4', {}, 'Tools'), count), buttons);

  /** Says how it is now. */
  function draw() {
    const on = mine().filter((t) => t.state === 'on').length;
    count.className = '';
    count.textContent = `${on} of ${mine().length} on${on && !now().lets.length ? ', but no agent may use them yet' : ''}`;
    fill(
      buttons,
      on ? words('Turn all off', (e) => save(e.currentTarget, { on: false })) : null,
      off().length ? words('Allow all', ask, { 'data-all': '' }) : null,
    );
  }
  async function save(button, body) {
    for (const b of button.parentElement.querySelectorAll('button')) b.disabled = true;
    button.setAttribute('aria-busy', 'true');
    return send(body);
  }
  const turnOn = (list) => ({ on: true, stamps: Object.fromEntries(list.map((t) => [t.name, t.stamp])) });

  function ask() {
    const a = now(),
      all = off(),
      looks = all.filter((t) => t.does === 'looks'),
      alters = all.length - looks.length;
    const what = [
        looks.length ? `${looks.length} ${looks.length === 1 ? 'looks' : 'look'} things up` : '',
        alters ? `${alters} ${alters === 1 ? 'changes' : 'change'} things` : '',
      ].filter(Boolean),
      asks = a.skips
        ? 'Agents go ahead here without asking, but for deleting, sharing, paying and sending.'
        : a.kind === 'custom'
          ? 'Agents still ask you first.'
          : alters
            ? 'Agents still ask before a change.'
            : 'Agents look things up without asking.';
    const back = () => {
      foot.classList.remove('asking', 'app-asking');
      usual();
      bar.querySelector('[data-all]')?.focus();
    };
    const go = (text, list, attrs) => words(text, (e) => save(e.currentTarget, turnOn(list)), attrs);
    const cancel = words('Cancel', back);
    foot.classList.add('asking', 'app-asking');
    fill(
      foot,
      el(
        'p',
        { class: 'win-ask', id: 'app-all-ask' },
        el('b', {}, `Turn on ${some(all.length, 'tool')}?`),
        ` ${what.join(', ')}. ${asks}`,
      ),
      cancel,
      looks.length && alters ? go(`Only the ${looks.length} that look`, looks) : null,
      go('Allow all', all, { class: 'card-go', 'aria-describedby': 'app-all-ask' }),
    );
    foot.querySelector('.card-go').focus();
  }

  /** The row under the agents that lets them go ahead without asking, or null where nothing would ask. then(): it was switched. */
  function ahead(then) {
    const a = now(),
      own = a.kind === 'custom';
    if (!own && !mine().some((t) => t.does !== 'looks')) return null;
    return el(
      'li',
      {},
      el(
        'span',
        { class: 'set-what' },
        el(
          'span',
          { class: 'set-name' },
          el('label', { for: 'app-skip' }, 'Go ahead without asking me'),
          info(
            'app-skip-tip',
            'About going ahead without asking',
            [
              own
                ? `Agents look things up and change them at once. What they look up goes to ${a.host}, and Hetu trusts what the app says its tools do.`
                : 'Agents change things at once.',
              'Other people may see those changes, and what an agent reads can mislead it, so look at “See changes” now and then.',
              `They still ask after 60 ${own ? 'uses' : 'changes'} in an hour, and for a day after reading in another app Hetu doesn’t know.`,
              'Stop everything, signing out or a new sign-in here ends it.',
            ].join(' '),
          ),
        ),
        el(
          'small',
          {},
          `Deleting for good, sharing, paying and sending still ask${own ? ', as far as Hetu can tell' : ''}.`,
        ),
      ),
      flip('app-skip', a.skips, 'skips', (on) => ({ on }), then),
    );
  }
  draw();
  return { bar, draw, ahead };
}
