// The eye on a Browser card whose page is open on the owner's computer: whether agents may read that page (src/cards/browser-reads.js). It opens a line over the foot
// of the page with a switch that names the site. Only a person's press on it counts, meant for the site it names. While agents may read, the eye stays marked.
import { makeSteady } from './steady.js';

/** set({ host, on }): tell the server, and answer whether it did it. */
export function makeLet({ el, iconButton }, { set }) {
  const steady = makeSteady(),
    clock = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' });
  let site = '',
    is = null,
    open = false,
    busy = false,
    over = 0;
  const on = () => !!is && is.until > Date.now();
  const button = iconButton('eye', 'Let agents read this page', () => show(!open), {
    class: 'icon web-let',
    'aria-expanded': 'false',
  });
  const box = el('input', { type: 'checkbox' }),
    says = el('span'),
    when = el('small', { role: 'status' }),
    line = el(
      'div',
      { class: 'web-lets', role: 'group', 'aria-label': 'Agents and this page', hidden: true },
      el('label', {}, box, says),
      when,
    );
  box.addEventListener('keydown', steady.held);
  box.addEventListener('click', (e) => {
    e.preventDefault(); // it shows what the server says, not what was pressed
    setTimeout(draw);
    if (!e.isTrusted || !site || busy) return;
    if (on()) send(false);
    else steady.press(site, () => send(true))(e);
  });
  line.addEventListener('keydown', (e) => {
    e.stopPropagation(); // none of the desk's own keys
    if (e.key !== 'Escape') return;
    show(false);
    button.focus({ preventScroll: true });
  });
  async function send(to) {
    busy = true;
    await set({ host: site, on: to });
    busy = false;
    draw();
  }
  /** The switch may be pressed for this site once it has been seen for a moment. */
  function arm() {
    steady.drawn([]);
    const at = site;
    if (open && at) requestAnimationFrame(() => open && site === at && steady.drawn([[at, box]]));
  }
  function show(to) {
    open = to && !!site;
    draw();
    arm();
  }
  function draw() {
    const may = on();
    button.disabled = !site;
    button.classList.toggle('held', may);
    button.setAttribute('aria-expanded', String(open));
    button.title = may ? `Agents can read ${is.host} until ${clock.format(is.until)}` : 'Let agents read this page';
    button.setAttribute('aria-label', button.title);
    line.hidden = !open;
    says.textContent = `Agents can read ${site} here for an hour, also what only you can see there.`;
    box.checked = may;
    when.textContent = !may
      ? 'It ends sooner when you go to another site.'
      : `Until ${clock.format(is.until)}. ${is.last ? `${is.last.name} read it at ${clock.format(is.last.at)}.` : 'No agent has read it yet.'}`;
    clearTimeout(over);
    if (may) over = setTimeout(draw, Math.min(is.until - Date.now() + 50, 2 ** 31 - 1));
  }
  return {
    button,
    line,
    /** host: the site whose page is on the card, or ''. now: { host, until, last } or null. */
    draw(host, now) {
      is = now;
      if (host !== site) {
        site = host;
        if (!host) open = false;
        arm();
      }
      draw();
    },
    end: () => clearTimeout(over),
  };
}
