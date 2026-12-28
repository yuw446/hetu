// What Hetu saw of a run in a Work chat, in words: for the note under an answer (talk-note.js) and for the agent that reads it (src/agents/agent-note.js).
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const TEST = { worked: 'worked', problem: 'had a problem', no: 'didn’t run' };

/** saw: { cards: [ids], tests: how many, test: how the last one went, code, board: whether it suggested a change to it, cut: 'stopped' or 'failed' }. */
export function sawSays({ cards = [], tests = 0, test = '', code, board, cut }) {
  const all = [
    cards.length && `read ${many(cards.length, 'other card')}`,
    tests && `ran ${many(tests, 'test')}${TEST[test] ? `${tests === 1 ? ', which' : ', the last'} ${TEST[test]}` : ''}`,
    (code || board) &&
      `suggested a change to ${code && board ? 'the code and the board' : code ? 'the code' : 'the board'}`,
  ].filter(Boolean);
  const did = all.join('; ');
  return [
    did && `It ${did}.`,
    cut && { stopped: 'It was stopped before it answered.', failed: 'It ended without an answer.' }[cut],
  ]
    .filter(Boolean)
    .join(' ');
}
