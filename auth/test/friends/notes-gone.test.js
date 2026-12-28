// A shown note that goes to the bin, over HTTP as a friend's page asks: its words are in no answer any more, for who watches and for who comes later.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSite } from '../../src/cards/site.js';
import { GONE } from '../../src/friends/notes.js';
import { makeShows } from '../../src/friends/shows.js';
import { makeWriting } from '../../src/friends/writing.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';
import { makePieces } from '../pieces.js';

const E = 'fran@example.com',
  WORDS = 'The bell rings.';

test('a note that goes to the bin is in no answer any more, also for a friend who comes later', async (t) => {
  let friends;
  const mails = [],
    { store } = makePieces(),
    note = store.createNote(E, { text: `# Alicia\n\n${WORDS}`, by: 'Fran' }),
    other = store.createNote(E, { text: '# Pip\n\nAlways.', by: 'Fran' });
  // As the pieces service answers: also for what's in the bin, and 404 (GONE) once that's emptied.
  const readNote = async (e, id) => {
    try {
      const p = store.get(e, id, { binned: true });
      return { ...p, body: p.content.split('\n').slice(2).join('\n') };
    } catch {
      return GONE;
    }
  };
  const w = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: E },
    friends: ({ db, desk, made, auth, base }) => {
      const host = 'hetu.example.com',
        { boards } = makeSite({ db, desk, made, host, readNote, may: () => true });
      return (friends = makeShows({
        ...{ desk, made, boards, writing: makeWriting({ host, boards, readNote }) },
        origin: `${base}/friends`,
        send: async (to, subject, text) => (mails.push(text), ''),
        may: (e) => auth.isOwner(e),
      }));
    },
  });
  t.after(() => friends.stop(E));
  await w.call('/login?rd=/');
  const b = w.desk.list(E)[0],
    layout = structuredClone(b.layout),
    size = { app: 'note', x: 0, w: 360, h: 480 };
  layout.panes.push(
    { ...size, id: 'alicianote', piece: note.id, title: 'Alicia', y: 0 },
    { ...size, id: 'pipsnote01', piece: other.id, title: 'Pip', y: 600 },
  );
  assert.equal(w.desk.put(E, b.id, { name: b.name, version: b.version, layout }).status, 200);
  const seen = await friends.offer(E, {
    ...{ board: b.id, cards: ['alicianote', 'pipsnote01'], by: 'Fran' },
    people: ['mira@example.com', 'noa@example.com'],
  });
  assert.equal((await friends.start(E, seen.chosen, seen.stamp, () => true)).status, 200);
  const enter = async (n) => {
    const post = (path, body) =>
        fetch(`${w.base}/friends/${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: w.base },
          body: JSON.stringify(body),
        }),
      token = /#([\w-]+)/.exec(mails[n])[1];
    await post('knock', { token });
    const r = await post('enter', { token, code: /code is (\d{6})/.exec(mails.at(-1))[1] }),
      cookie = r.headers.getSetCookie()[0].split(';')[0];
    return (path) => fetch(`${w.base}/friends/${path}`, { headers: { cookie } });
  };
  const mira = await enter(0);
  assert.ok((await (await mira('board.js')).text()).includes(WORDS));
  store.toBin(E, note.id);
  await new Promise((r) => setTimeout(r, 1100)); // what was just read counts for a second
  const noa = await enter(1),
    page = await (await noa('board.js')).text();
  assert.ok(!page.includes(WORDS));
  assert.ok(page.includes('Always.'));
  const reader = (await noa('live')).body.getReader(),
    { value } = await reader.read();
  assert.ok(!new TextDecoder().decode(value).includes(WORDS));
  await reader.cancel();
  assert.deepEqual(friends.state(E).cards, ['pipsnote01']);
});
