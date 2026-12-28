// Puts the haiku contest on the owner's desk, the way an agent does through Hetu's MCP. It's for staging, which has no
// MCP (to try what an agent builds). It starts nothing: the board waits for Start, like any an agent makes.
//   node src/try-contest.js 3     (the number of rounds)
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeDesk } from './boards/desk.js';
import { makeMade } from './custom/made.js';

const POETS = [
  ['Minimalist', 'You are a minimalist poet: plain words, one small thing seen closely, no adjectives you could drop.'],
  ['Joker', 'You are a joker poet: warm and playful, with a turn in the last line.'],
  ['Stargazer', 'You are a stargazing poet: you set small human things beside vast ones, and leave them unexplained.'],
];
const JUDGES = [
  ['Strict judge', 'You are a strict judge. You care about the 5-7-5 count, exact images and no clichés.'],
  ['Dreamy judge', 'You are a dreamy judge. You care about mood, surprise and what stays with you afterwards.'],
  [
    'Grumpy judge',
    'You are a grumpy judge who dislikes most poems and says why in few words. Praise from you is rare and means something.',
  ],
];
const cord = (from, out, to, into) => ({ from, out, to, in: into });

export function contest(rounds, name = 'Haiku contest') {
  const poets = POETS.map(([title, who], i) => ({
    key: `poet${i + 1}`,
    kind: 'semantic',
    title,
    prompt: `${who}\nWrite one new haiku inspired by the starting text. If the last round left advice for the ${title}, follow it. Don't repeat an earlier haiku. Answer with the haiku only.`,
  }));
  const judges = JUDGES.map(([title, who], i) => ({
    key: `judge${i + 1}`,
    kind: 'semantic',
    title,
    prompt: `${who}\nScore each poet's haiku from 1 to 10, by the poet's name, with one short reason for each.`,
  }));
  return {
    name,
    cards: [
      { key: 'mic', kind: 'mic' },
      { key: 'listen', kind: 'listen', on: true },
      { key: 'loop', kind: 'loop', title: 'Haiku contest', rounds },
      ...poets,
      ...judges,
      {
        key: 'score',
        kind: 'semantic',
        title: 'Scorekeeper',
        prompt: `Add up the judges' scores to find this round's winner, then keep the contest's record. Carry over everything from the last round that still counts. Answer in this form, and nothing else:
**Best so far:** the poet and the round, then that haiku in full. Change it only if this round's winner is better.
**Rounds won:** each poet's total, this round included.
**Advice:** one short line for each poet, by name, on how to write a better haiku next round.`,
      },
      {
        key: 'winner',
        kind: 'semantic',
        title: 'Winner',
        prompt:
          'The contest is over. Announce the winning poet, the best haiku in full and the final count of rounds won, in a few festive lines.',
      },
    ],
    cords: [
      cord('mic', 'sound', 'listen', 'sound'),
      cord('listen', 'text', 'loop', 'text'),
      ...poets.flatMap((p) => [
        cord('loop', 'round', p.key, 'text'),
        ...judges.map((j) => cord(p.key, 'text', j.key, 'text')),
        cord(p.key, 'text', 'score', 'text'),
      ]),
      ...judges.map((j) => cord(j.key, 'text', 'score', 'text')),
      cord('loop', 'round', 'score', 'text'),
      cord('score', 'text', 'loop', 'back'),
      cord('loop', 'done', 'winner', 'text'),
    ],
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const owner = String(process.env.OWNER_EMAILS || '')
      .split(',')[0]
      .trim()
      .toLowerCase(),
    rounds = Number(process.argv[2] || 3);
  if (!owner || !process.env.DATA_DIR) {
    console.error('OWNER_EMAILS and DATA_DIR are needed.');
    process.exit(1);
  }
  // The chains (makeAi) belong to the server that's running: opening them a second time would end runs under way. So a
  // prompt is written straight to where they keep it.
  const db = new DatabaseSync(path.join(process.env.DATA_DIR, 'auth.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  const ask = db.prepare('INSERT INTO desk_ai (email, card, ask, updated_at) VALUES (?, ?, ?, ?)');
  const chains = {
    state: () => ({ cards: [] }),
    save: (email, card, x) => {
      ask.run(email, card, x.ask, Date.now());
      return { status: 200 };
    },
  };
  const made = makeMade({ db, desk: makeDesk({ db }), chains: () => chains });
  const names = new Set(made.tool(owner, 'board_get', {}).boards?.map((b) => b.name.toLowerCase()));
  let name = 'Haiku contest';
  for (let n = 2; names.has(name.toLowerCase()); n++) name = `Haiku contest ${n}`;
  const r = made.tool(owner, 'board_make', contest(rounds, name));
  if (r.status !== 200) {
    console.error(r.message);
    process.exit(1);
  }
  console.log(
    `"${name}" is on the desk, with ${rounds} ${rounds === 1 ? 'round' : 'rounds'}. Open it and press Start.`,
  );
}
