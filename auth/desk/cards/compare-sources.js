// What each kind of card has in each version of its content, as parts that each have a name and a type: 'text', 'value' (a word or two), 'picture', 'clip', 'file' or 'data'. How two of a
// type are compared (compare-views.js) knows nothing of the card, so a new kind of card needs only a reader here. All of it is only read.
import { ownId } from '../boards/nest.js';
import { api } from '../shared/api.js';
import { stretches, nameOf } from './compare-rules.js';
import { onlyFile } from './file-kinds.js';

const ask = async (path) => {
  try {
    const r = await api(`/desk/api/${path}`, { signal: AbortSignal.timeout(30_000) });
    return { ...(await r.json().catch(() => ({}))), ok: r.ok };
  } catch {
    return { ok: false, error: 'Hetu can’t be reached. Check your connection.' };
  }
};
class Unread extends Error {}
/** What the server says, or a stop with its words. */
const need = async (path) => {
  const r = await ask(path);
  if (!r.ok) throw new Unread(r.error || 'The versions can’t be read just now.');
  return r;
};
export const saysOf = (e) =>
  e instanceof Unread ? e.message : 'The versions can’t be compared just now. Try again in a moment.';

/** A note's versions, or a file's: a File card stands for a note with only that file. */
async function ofNote(p, parts) {
  const { versions } = await need(`notes/${p.piece}/history`),
    list = p.app === 'file' ? versions : stretches(versions);
  return {
    versions: list.map((v, i) => ({
      key: String(v.n),
      at: Date.parse(v.at),
      now: !i,
      minor: !!v.minor,
      says: [v.draft || v.name ? nameOf(v) : '', v.by === 'Claude' ? 'Claude' : ''].filter(Boolean).join(' · '),
    })),
    read: async (v) => parts((await need(`notes/${p.piece}/versions/${v.key}`)).version),
  };
}
/** Runs of a Semantic or a Picture card. What's on the card now can differ from its last run: an edited prompt, or an earlier answer put back. */
async function ofRuns(p, desk, parts) {
  const id = ownId(p.id),
    [{ runs }, { cards }] = await Promise.all([
      need(`ai/cards/${id}/history`),
      need(`ai?board=${encodeURIComponent(desk.board().id)}`),
    ]),
    made = runs.filter((r) => r.answer),
    c = cards.find((x) => x.card === id || x.card === p.id),
    on = c?.answer ? made.find((r) => r.answer === c.answer) : null,
    // The prompt a run got is filled in when it has placeholders or comes by a cord, so only a typed one can be held against it.
    typed =
      on?.why !== 'said' &&
      !p.blanks?.length &&
      !desk.board().layout.cables.some((x) => x.to === p.id && x.in === 'prompt'),
    edited = !!on && typed && c.ask.trim() !== on.ask.trim(),
    asNow =
      on && (edited || on !== made[0])
        ? { ...on, id: 'now', at: edited ? 0 : on.at, ask: edited ? c.ask : on.ask }
        : null,
    list = asNow ? [asNow, ...made] : made;
  return {
    versions: list.map((r, i) => ({
      key: String(r.id),
      at: r.at,
      now: on ? !i : false,
      says: r === asNow && edited ? 'prompt edited since' : r.by || '',
    })),
    read: async (v) => parts(list.find((r) => String(r.id) === v.key)),
  };
}
const cameIn = (r) =>
  r.cameIn.map((c) => ({
    name: `From ${c.title}`,
    ...(c.kept
      ? { is: 'picture', value: `/desk/api/ai/drawn/${c.kept}` }
      : { is: 'text', value: c.picture ? 'A picture that isn’t kept.' : c.text || '' }),
  }));
const prompt = (r) => (r.ask ? [{ name: r.why === 'said' ? 'Message' : 'Prompt', is: 'text', value: r.ask }] : []);
const model = (r) => (r.by ? [{ name: 'Model', is: 'value', value: r.by }] : []);

const READ = {
  note: (p) =>
    ofNote(p, (v) => [
      { name: 'Title', is: 'value', value: v.title },
      { name: 'Text', is: 'text', value: v.body },
    ]),
  file: (p) =>
    ofNote(p, (v) => {
      const file = onlyFile(v.body);
      return file ? [{ name: 'File', is: 'file', value: file }] : [{ name: 'Text', is: 'text', value: v.body }];
    }),
  ai: (p, desk) =>
    ofRuns(p, desk, (r) => [{ name: 'Answer', is: 'text', value: r.answer }, ...prompt(r), ...cameIn(r), ...model(r)]),
  paint: (p, desk) =>
    ofRuns(p, desk, (r) => [
      { name: 'Picture', is: 'picture', value: `/desk/api/ai/drawn/${r.answer}` },
      ...prompt(r),
      ...cameIn(r),
      ...model(r),
    ]),
  async shot(p) {
    const s = await need(`shots/cards/${ownId(p.id)}`),
      made = s.runs.filter((r) => r.size),
      on = made.find((r) => r.id === s.shown),
      list = on ? [on, ...made.filter((r) => r !== on)] : made;
    return {
      versions: list.map((r) => ({ key: r.id, at: r.at, now: r === on, says: `${r.secs} s, ${r.res}` })),
      read: async (v) => {
        const r = list.find((x) => x.id === v.key);
        return [
          { name: 'Clip', is: 'clip', value: `/desk/api/shots/file/${r.id}` },
          { name: 'Prompt', is: 'text', value: r.ask },
          { name: 'Length', is: 'value', value: `${r.secs} s` },
          { name: 'Shape', is: 'value', value: r.shape },
          { name: 'Sharpness', is: 'value', value: r.res },
        ];
      },
    };
  },
  /** What a custom card saved. Its code isn't run for it: the names of its settings are only read from it. */
  async made(p, desk) {
    const at = `made/cards/${ownId(p.id)}/saved`,
      [r, { code }] = await Promise.all([need(at), need(`made/${p.made}`)]),
      now = r.saves.find((s) => s.now),
      list = [...(r.empty ? [] : [now || { n: 0, at: r.at }]), ...r.saves.filter((s) => s !== now)];
    return {
      versions: list.map((s) => ({
        key: String(s.n),
        at: s.at,
        now: !r.empty && s === list[0],
        says: s.code && s.code !== r.version ? `code version ${s.code}` : '',
      })),
      read: async (v) => [
        {
          name: 'Saved content',
          is: 'data',
          value: v.key === '0' ? desk.saved(p.id) : (await need(`${at}/${v.key}`)).state,
          code,
        },
      ],
    };
  },
};
/** A card's content versions, newest first, what it has now ahead of all: { versions: [{ key, at, now, minor, says }], read(version): its parts }. Throws what saysOf puts in words. */
export const versionsOf = (p, desk) => READ[p.app](p, desk);
