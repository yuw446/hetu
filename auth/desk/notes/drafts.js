// Drafts of a note. Every pause in typing is saved as a version, and a draft is one its owner kept on purpose, with a line on why. This has the
// row that keeps one, the list of versions with the saves between drafts folded, and an older text to read before going back to it.
import { comparing } from '../cards/compare-item.js';
import { changedWords, nameOf, rowsOf } from './draft-rules.js';

const WHY = 200,
  count = (n, one) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;

/** h: the desk's { el, fill, iconButton }. api: the notes' own calls (notes.js). when(iso): a time in words. formatted(markdown): the text as it's read. */
export function makeDrafts({ el, fill, iconButton }, { api, when, formatted }) {
  const post = (id, body) => api(`/${id}/draft`, { method: 'POST', body });

  /**
   * The button that opens a row to keep a version as a draft, and the row. of(): the version, as { id, n, draft, why }, once all that was written is
   * saved, or null when it isn't. kept({ draft, why }): it is one now, or with nothing in it, it isn't any more.
   */
  function keeper({ of, kept }) {
    let now = {};
    const why = el('input', {
        maxlength: String(WHY),
        placeholder: 'Why? You can leave it empty',
        'aria-label': 'Why you keep it',
      }),
      keep = el('button', { type: 'button', onclick: () => send({ why: why.value }) }, 'Keep draft'),
      off = el('button', { type: 'button', hidden: true, onclick: () => send({ off: true }) }, 'Not a draft'),
      bad = el('p', { class: 'notes-draft-bad', role: 'alert', hidden: true }),
      line = el('div', { class: 'card-more notes-draft', hidden: true }, why, el('span', {}, off, keep), bad),
      button = iconButton('keep', 'Keep draft', () => (line.hidden ? open() : shut()), { 'aria-expanded': 'false' });
    function shut() {
      line.hidden = true;
      button.setAttribute('aria-expanded', 'false');
    }
    function open() {
      bad.hidden = true;
      line.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      why.focus();
    }
    /** What the version is now. */
    function show({ draft, why: said = '' }) {
      if (draft !== now.draft || said !== now.why) why.value = said;
      now = { draft, why: said };
      const label = draft ? `Draft ${draft}` : 'Keep draft';
      button.classList.toggle('held', !!draft);
      button.title = label;
      button.setAttribute('aria-label', label);
      keep.textContent = draft ? 'Save' : 'Keep draft';
      off.hidden = !draft;
    }
    async function send(what) {
      const pressed = what.off ? off : keep;
      if (pressed.getAttribute('aria-busy')) return;
      pressed.setAttribute('aria-busy', 'true');
      bad.hidden = true;
      const v = await of(),
        r = v ? await post(v.id, { version: v.n, ...what }) : { error: 'What you wrote last isn’t saved yet.' };
      pressed.removeAttribute('aria-busy');
      if (!r.ok) {
        bad.textContent = `Not kept: ${r.error || 'it couldn’t be reached. Try again.'}`;
        if (what.off) bad.textContent = `Still a draft: ${r.error || 'it couldn’t be reached. Try again.'}`;
        bad.hidden = false;
        return;
      }
      const { draft, why: said } = r.version;
      show({ draft, why: said });
      const here = line.contains(document.activeElement);
      shut();
      if (here) button.focus({ preventScroll: true });
      kept({ n: v.n, draft, why: said });
    }
    line.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        shut();
        button.focus({ preventScroll: true });
      } else if (e.key === 'Enter' && e.target === why && !e.isComposing) {
        e.preventDefault();
        send({ why: why.value });
      }
    });
    return { button, line, show };
  }

  /**
   * A note's versions in its card, instead of its text. root: the card's. id, binned: the note. still(): whether this is still what the card shows.
   * back(): to the note. went(note): it went back to an older text, and is this now.
   */
  async function list(root, { id, card, binned, still, back, went }) {
    const out = iconButton('back', 'Back to the note', back),
      r = await api(`/${id}/history`);
    if (!still()) return;
    root.classList.remove('reading');
    if (!r.ok)
      return fill(
        root,
        el('p', { class: 'notes-msg' }, r.error || 'The content version history can’t be read just now.'),
        out,
      );
    const rows = rowsOf(r.versions),
      drafts = r.versions.filter((v) => v.draft).length,
      row = (v, save) =>
        el(
          'li',
          { ...(save ? { class: 'notes-save' } : {}) },
          el(
            'button',
            { type: 'button', 'data-n': String(v.n), onclick: () => read(v) },
            el('span', {}, v.draft || v.name ? nameOf(v) : when(v.at), el('small', {}, saysOf(v))),
            v.n === r.versions[0].n ? el('small', {}, 'Now') : v.draft || v.name ? el('small', {}, when(v.at)) : null,
          ),
        );
    fill(
      root,
      el(
        'div',
        { class: 'notes-top' },
        out,
        el('span', { class: 'notes-status' }, drafts ? count(drafts, 'draft') : count(r.versions.length, 'version')),
        r.versions.length > 1 && comparing.button(card),
      ),
      el(
        'ul',
        { class: 'card-pick notes-versions' },
        rows.flatMap(({ v, saves }) => {
          if (v) return [row(v)];
          // Without a draft or a name there's nothing to fold them between.
          if (rows.length === 2) return saves.map((x) => row(x, true));
          let shown = null;
          const byAgent = saves.filter((s) => s.by === 'Claude').length,
            fold = el(
              'button',
              {
                type: 'button',
                class: 'notes-saves',
                'aria-expanded': 'false',
                onclick: () => {
                  if (shown) for (const x of shown) x.remove();
                  shown = shown ? null : saves.map((x) => row(x, true));
                  if (shown) fold.parentNode.after(...shown);
                  fold.setAttribute('aria-expanded', String(!!shown));
                },
              },
              el('span', {}, `${count(saves.length, 'save')}${byAgent ? `, ${byAgent} by Claude` : ''}`),
            );
          return [el('li', {}, fold)];
        }),
      ),
    );

    /** One version, as it reads. Nothing changes in the note until Go back. */
    async function read(v) {
      const pressed = root.querySelector(`[data-n="${v.n}"]`),
        at = root.scrollTop;
      pressed?.setAttribute('aria-busy', 'true');
      const [old, now] = await Promise.all([api(`/${id}/versions/${v.n}`), api(`/${id}`)]);
      if (!still()) return;
      pressed?.removeAttribute('aria-busy');
      if (!old.ok || !now.ok) {
        root.querySelector('.notes-trouble')?.remove();
        return root
          .querySelector('.notes-top')
          .after(
            el('p', { class: 'notes-trouble', role: 'alert' }, old.error || now.error || 'It can’t be read just now.'),
          );
      }
      const was = old.version,
        isNow = v.n === now.note.version,
        same = was.body.trimEnd() === now.note.body.trimEnd() && was.title === now.note.title,
        name = el('b', {}, nameOf(was)),
        sub = el('small', {}, `${isNow ? 'Now' : when(was.at)}${was.why ? ` · ${was.why}` : ''}`),
        page = el('article', { class: 'notes-old', tabindex: '0', 'aria-label': `${nameOf(was)}, to read` }),
        said = el('span', { class: 'card-said', role: 'status' });
      const asText = () =>
          was.body.trim()
            ? el('div', { class: 'notes-view' }, formatted(was.body))
            : el('p', { class: 'empty' }, 'Empty.'),
        asChanges = () =>
          el(
            'div',
            { class: 'notes-diff' },
            el('p', { class: 'notes-key' }, el('del', {}, `Only in ${nameOf(was)}`), ' ', el('ins', {}, 'Only now')),
            was.title === now.note.title
              ? null
              : el('p', { class: 'notes-diff-title' }, el('del', {}, was.title), ' ', el('ins', {}, now.note.title)),
            el(
              'div',
              {},
              changedWords(was.body, now.note.body).map(({ how, text }) =>
                how ? el(how === 'gone' ? 'del' : 'ins', {}, text) : text,
              ),
            ),
          );
      const marks = el(
        'button',
        {
          type: 'button',
          'aria-pressed': 'false',
          onclick: () => {
            const on = marks.getAttribute('aria-pressed') !== 'true',
              far = page.scrollTop / (page.scrollHeight - page.clientHeight || 1);
            marks.setAttribute('aria-pressed', String(on));
            fill(page, on ? asChanges() : asText());
            page.scrollTop = far * (page.scrollHeight - page.clientHeight);
          },
        },
        'Changes',
      );
      const go = el(
        'button',
        {
          type: 'button',
          onclick: async () => {
            if (go.getAttribute('aria-busy')) return;
            go.setAttribute('aria-busy', 'true');
            const x = await api(`/${id}/restore`, { method: 'POST', body: { version: v.n } });
            if (!still()) return;
            if (x.ok) return went(x.note);
            go.removeAttribute('aria-busy');
            said.classList.add('bad');
            said.textContent = x.error || 'It couldn’t go back just now. Try again.';
          },
        },
        'Go back to this',
      );
      const keep = binned
        ? null
        : keeper({
            of: async () => ({ id, n: v.n }),
            kept: (k) => {
              Object.assign(was, { draft: k.draft, why: k.why });
              name.textContent = nameOf(was);
              sub.textContent = `${isNow ? 'Now' : when(was.at)}${was.why ? ` · ${was.why}` : ''}`;
            },
          });
      keep?.show(was);
      fill(page, asText());
      root.classList.add('reading');
      fill(
        root,
        el(
          'div',
          { class: 'notes-top' },
          iconButton('back', 'Back to the versions', async () => {
            await list(root, { id, card, binned, still, back, went });
            if (!still()) return;
            root.scrollTop = at;
            root.querySelector(`[data-n="${v.n}"]`)?.focus({ preventScroll: true });
          }),
          el('span', { class: 'notes-which' }, name, sub),
          keep?.button,
        ),
        page,
        el(
          'div',
          { class: 'notes-foot card-root' },
          keep?.line,
          isNow
            ? null
            : el(
                'div',
                { class: 'card-bar' },
                said,
                same ? el('span', {}, 'The same as now') : null,
                binned || same ? null : go,
                same ? null : marks,
              ),
        ),
      );
      page.focus({ preventScroll: true });
    }
  }
  return { keeper, list };
}
/** What a row says of a version under its name: why it was kept, or how long it is, whose it is and what happened. */
const saysOf = (v) =>
  v.why || [count(v.words, 'word'), v.by === 'Claude' ? 'Claude' : '', v.note || ''].filter(Boolean).join(' · ');
