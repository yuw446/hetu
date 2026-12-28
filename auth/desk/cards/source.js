// The Source card (app 'source'): fed by something outside Hetu, a GitHub repo, a web page or a search. It looks again each time its Check inlet is
// triggered, on the server (src/cards/sources.js), so a Timer keeps it going with this page closed. This only draws it: what it reads, how
// that stands, and what changed last. ai.js, which it's a part of, knows how far it is and lends it the rest.
import { late } from '../shared/late.js';
import { SOURCES, pageIn, repoOf, wordsIn } from './source-rules.js';

const some = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** How a source stands, for the card: a figure (big, line), and in words what waits, the last deploy and what isn't known. */
export const STANDS = {
  github(is) {
    const drafts = is.open.filter((p) => p.draft).length,
      done = is.deploys?.find((d) => d.state === 'done'),
      first = is.deploys?.[0],
      waits = is.merged.filter((p) => p.live === false).length;
    return {
      big: `${is.open.length}${is.open.length >= 50 ? '+' : ''} open`,
      line: is.open.length ? `${is.open.length - drafts} ready, ${some(drafts, 'draft')}` : '',
      waits: waits ? `${waits} merged, not live yet.` : '',
      deploy:
        first?.state === 'running'
          ? { text: 'Deploying now' }
          : first?.state === 'failed'
            ? { text: 'The last deploy failed', bad: true }
            : done
              ? { text: 'Last deploy', at: Date.parse(done.ended) }
              : null,
      unknown: is.deploys ? '' : 'Your token can’t read “Actions”, so what’s live isn’t known.',
    };
  },
  web: (is) => ({
    big: '',
    line: '',
    unknown: `${is.title || 'This page has no title'}${is.cut ? ' (only its first part is read)' : ''}`,
  }),
  search: (is) => ({
    big: '',
    line: '',
    unknown: is.results.length
      ? ''
      : is.cleared
        ? 'What it found is kept for a day. Check again to see it.'
        : 'Nothing was found.',
    found: is.results.map((x) => `- [${x.title.replace(/[\\`*_[\]<>|~#]/g, '\\$&')}](<${x.url}>)`).join('\n'),
  }),
};

/** What someone types on each kind of card: read(typed) gives it as it's saved, or ''. stuck: what to do when it failed and has read nothing yet. may, at: for one that needs a yes, the question, and where the server takes the answer. */
const ASKS = {
  github: {
    label: 'Repo on GitHub',
    placeholder: 'owner/name',
    read: repoOf,
    wrong: 'Type it as owner/name, or paste its address.',
    first: 'Type a repo on GitHub and press Check now.',
    about:
      'It only reads. What it finds goes on along its cords when something changed, and not otherwise. Connected AIs can’t read it here.',
  },
  web: {
    label: 'Address of a public page',
    may: 'May Hetu read this page for you?',
    at: 'page',
    placeholder: 'example.com/news',
    read: pageIn,
    wrong: 'Paste the address of a public page.',
    first: 'Paste a page’s address and press Check now.',
    stuck: 'Nothing read yet. If it stays so, try the site’s feed (RSS), or another page.',
    about:
      'Hetu reads the text of this page and nothing behind a sign-in, by a Timer every 30 minutes at most. Only what changed goes on along its cords. Connected AIs can’t read it here.',
  },
  search: {
    label: 'What to search the web for',
    may: 'May Hetu search the web for this?',
    at: 'search',
    placeholder: 'new bridges in Boston',
    read: wordsIn,
    wrong: 'Type what to search for, 200 characters at most.',
    first: 'Type what to search for and press Check now.',
    about:
      'Brave, a search company, gets these words and nothing else from Hetu. A search costs about half a cent on the Brave Search key. By a Timer it searches every 30 minutes at most, and only pages it hadn’t found before go on along its cords.',
  },
};

/** x: what ai.js lends, { call, cards, pane, set, flush, start, refresh, add, tell, when, answerEl, plugged }. */
export function sourceView({ el, fill, iconButton }, x, p) {
  const now = () => x.pane(p.id) || p,
    from = Object.hasOwn(ASKS, p.from) ? p.from : 'github',
    asks = ASKS[from],
    key = SOURCES[from].field,
    saved = () => now()[key] || '';
  const field = el('input', {
    type: 'text',
    ...(from === 'web' ? { inputmode: 'url' } : {}),
    'aria-label': asks.label,
    placeholder: asks.placeholder,
    value: saved(),
    maxlength: from === 'web' ? '1000' : '200',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    onkeydown: (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        field.value = saved();
        field.blur();
      }
    },
    oninput: () => {
      view.trouble = '';
      view.refresh();
    },
  });
  const go = iconButton('reload', 'Check now', null);
  go.type = 'submit';
  const big = el('b'),
    line = el('small'),
    figure = el('p', { class: 'card-figure' }, big, line),
    deploy = el('p', { class: 'source-says' }),
    out = el('div', { class: 'ai-out' });
  // An address or words that this person didn't type here themselves, as when an AI put it there: whole, with the yes to it.
  const whole = el('p', { class: 'source-address' }),
    allow = el('button', { type: 'button', class: 'save', onclick: (e) => e.isTrusted && yes(e) }, 'Allow'),
    asking = el('div', { class: 'source-asks', hidden: true, 'data-asks': '' }, el('p', {}, asks.may), whole, allow);
  const why = el('p'),
    addKey = el('button', { type: 'button', onclick: () => x.addKey('brave', p.id) }, 'Add a key'),
    barred = el('div', { class: 'source-asks', hidden: true }, why, addKey);
  const said = el('span', { class: 'card-said', role: 'status' }),
    tip = `tip-${p.id}`;
  const info = el(
    'span',
    { class: 'card-info' },
    iconButton('info', 'About', null, { 'aria-expanded': 'false', 'aria-describedby': tip }),
    el('span', { class: 'card-tip', id: tip, role: 'tooltip' }, asks.about),
  );
  let yes = () => {};
  const view = {
    id: p.id,
    trouble: '',
    starting: false,
    shown: null,
    root: el(
      'div',
      { class: 'card-root' },
      el(
        'form',
        {
          class: 'repo-ask',
          onsubmit: (e) => {
            e.preventDefault();
            check();
          },
        },
        field,
        go,
      ),
      el('div', { class: 'card-look text' }, asking, barred, figure, deploy, out),
      el('div', { class: 'card-bar' }, info, said),
    ),
  };
  /** Whether what stands there needs a yes first, and nothing else was typed. */
  const unasked = () =>
    !!asks.at && !!saved() && x.cards.get(p.id)?.allowed === false && [saved(), ''].includes(field.value.trim());

  async function check(yes = false) {
    const what = asks.read(yes ? saved() : field.value);
    if (!what) {
      view.trouble = asks.wrong;
      view.refresh();
      return field.focus();
    }
    if (view.starting || (unasked() && !yes)) return;
    view.starting = true;
    view.trouble = '';
    field.value = what;
    if (what !== saved()) x.set(p.id, { [key]: what });
    view.refresh();
    await x.flush();
    // Typed here and sent off, or seen whole and allowed: either is the yes to exactly this.
    const r = asks.at ? await x.call(`/cards/${p.id}/${asks.at}`, 'PUT', { [key]: what }) : { ok: true };
    view.trouble = r.ok ? (await x.start(p.id)) || '' : r.error || 'That didn’t work. Try again.';
    if (!r.ok) await x.refresh();
    view.starting = false;
    view.refresh();
  }
  view.refresh = () => {
    const c = x.cards.get(p.id),
      it = now(),
      busy = view.starting || (!!c && c.state !== 'idle'),
      waits = unasked() && !busy;
    if (document.activeElement !== field && !view.trouble && field.value !== saved()) field.value = saved();
    go.disabled = busy || waits;
    if (busy) go.setAttribute('aria-busy', 'true');
    else go.removeAttribute('aria-busy');
    view.root.closest('.pane')?.classList.toggle('working', busy);
    const now_ = JSON.stringify([
      c?.answer,
      c?.news,
      c?.answeredAt,
      !!c,
      x.plugged(p.id, 'run'),
      saved(),
      waits,
      c?.cant,
      !!c?.problem,
    ]);
    if (now_ !== view.shown) {
      view.shown = now_;
      // What the yes is to has only just come: a press that was on its way to something else doesn't count.
      if (waits && (asking.hidden || whole.textContent !== saved())) yes = late(() => check(true));
      asking.hidden = !waits;
      whole.textContent = saved();
      let is = null;
      try {
        is = c?.answer ? STANDS[it.from](JSON.parse(c.answer)) : null;
      } catch {
        /* as if it had read nothing */
      }
      figure.hidden = !is || waits || !is.big;
      deploy.hidden = !is || waits || !(is.waits || is.deploy || is.unknown);
      if (is) {
        big.textContent = is.big;
        line.textContent = is.line;
        deploy.textContent = [
          is.waits,
          is.unknown,
          is.deploy && `${is.deploy.text}${is.deploy.at ? ` ${x.when(is.deploy.at)}` : ''}.`,
        ]
          .filter(Boolean)
          .join(' ');
        deploy.classList.toggle('bad', !!is.deploy?.bad);
      }
      const alone = !x.plugged(p.id, 'run');
      // What keeps it from asking, such as a key that's missing. What it found before stays under that.
      barred.hidden = !c?.cant || waits;
      why.textContent = c?.cant || '';
      addKey.hidden = !c?.needsKey;
      fill(
        out,
        !c || waits
          ? null
          : c.news
            ? [
                el('p', { class: 'source-when' }, `${from === 'search' ? 'New' : 'Changed'} ${x.when(c.answeredAt)}`),
                x.answerEl(c.news),
              ]
            : is?.found
              ? [el('p', { class: 'source-when' }, `Found ${x.when(c.answeredAt)}`), x.answerEl(is.found)]
              : el(
                  'p',
                  { class: 'card-empty' },
                  !is && c.problem && saved()
                    ? asks.stuck || 'Press Check now to try again.'
                    : !is
                      ? `${saved() ? 'Press Check now.' : asks.first}${alone ? ' Plug in a Timer, and it checks by itself.' : ''}`
                      : alone
                        ? 'What changes shows here. Plug a Timer into Check, and it looks by itself.'
                        : 'What changes shows here.',
                ),
      );
    }
    const bad = view.trouble || (!busy && !waits && c?.problem) || '';
    x.tell(view.root, bad || (busy ? 'Checking…' : c?.checkedAt ? `Checked ${x.when(c.checkedAt)}` : ''), !!bad);
  };
  return x.add(view);
}
