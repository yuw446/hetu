// The code that a run in a card's Work chat (agent.js) makes its change to: its own suggestion that still waits, or the card's as it is, and only as the agent has read it.
import crypto from 'node:crypto';

export const hash = (v) => crypto.createHash('sha256').update(v).digest('hex');

/** made: as in agent.js. conn: whose suggestion counts as its own. No: the error whose words the AI gets. */
export function makeBase({ made, conn, No }) {
  /** The code it works on: its own change that waits, or the card's. */
  function codeNow(e, a) {
    const w = made.waitsOn(e, a.id),
      got = made.tool(e, 'artifact_get', { artifact: a.id });
    if (got.status !== 200) throw new No(got.message);
    const own = w?.conn === conn && !got.editing;
    return {
      got,
      own,
      code: own ? w.code : (got.editing?.unsaved_code ?? got.code),
      ports: own ? w.ports : { in: got.inlets, out: got.outlets },
      hosts: own ? w.hosts : got.hosts,
    };
  }
  /** The change it asks for, on the code that it has read. */
  function change(r, a) {
    if (!a)
      throw new No(
        'This card has no code of its own, so it can’t be changed from here. Say in your answer what Fran can set on it.',
      );
    const c = codeNow(r.email, a),
      seen = hash(`${a.version} ${c.code}`);
    if (!r.read) throw new No('Read the card with card_read first.');
    if (r.read !== seen) {
      r.read = null;
      throw new No('The code changed since you read it. Read it again with card_read, and make your change to that.');
    }
    return c;
  }
  return { codeNow, change };
}
