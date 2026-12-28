// Which of Hetu's risks (desk/agents/risks.js) a tool of a connected app has. For telling only: what an agent may do there is decided in app-gate.js.
//
// For an app Hetu knows, the table in app-checked.js says it. For any other it's the app's own word and the names of the tool and its fields, and where they
// leave a doubt it's `unknown`, which counts as all of them.
import { inOrder } from '../../desk/agents/risks.js';
import { CHECKED } from './app-checked.js';
import { doesOf, wordless } from './app-gate.js';

const spaced = (s) => String(s ?? '').replace(/([a-z0-9])([A-Z])|[_./-]+/g, (m, a, b) => (a ? `${a} ${b}` : ' '));
/** The words by which a tool of another app has a risk, in its names and what it says of itself. */
const WORDS = {
  deletes: /\b(delet|remov|destroy|eras|purg|drop|clear|wip(e|ing)|trash|empty|reset)/i,
  money: /\b(pay|buy|purchas|order|charg|refund|transfer|checkout|subscri|donat|book(ing)?|spend)/i,
  access: /\b(shar(e|ing)|invit|grant|permission|member|role|public|visib|access|revok|publish)/i,
  sends:
    /\b(send|sent|mail|e-?mail|messag|sms|dm|notif|post|tweet|reply|repl(y|ies)|forward|broadcast|call|recipient|attendee|guest)/i,
};
/** Tools of Hetu's own that the desk asks about after an agent read from an app (app-after.js). */
export const HETU_ASKS = { video_make: ['money', 'sends'], computer_use: ['computer', 'unknown'] };

/** The kinds a tool has, in the list's order. does: what app-gate.js said of this very use, or left out: of the tool as it is. */
export function appRisks(kind, t, does = doesOf(kind, t)) {
  if (kind !== 'custom') {
    // Where strangers may write (Gmail), what's read there is from outside too.
    if (does === 'looks') return inOrder(['personal', ...(CHECKED[kind]?.strangers ? ['internet'] : [])]);
    // What weighs more in the apps Hetu knows is what tells other people, or what loads something from outside.
    return inOrder(does === 'weighs' ? ['sends', 'changes'] : ['changes']);
  }
  // What it answers is a stranger's word, and whatever can be written into it goes out.
  if (does === 'looks') return inOrder(['personal', 'internet', ...(wordless(t) ? [] : ['sends'])]);
  const names = [t.name, t.title, t.annotations?.title, ...Object.keys(t.inputSchema?.properties ?? {}), t.description]
      .map(spaced)
      .join(' \n '),
    found = Object.keys(WORDS).filter((k) => WORDS[k].test(names));
  if (does === 'changes') return inOrder(['changes', 'sends']);
  return found.length ? inOrder([...found, 'changes', ...(wordless(t) ? [] : ['sends'])]) : ['unknown'];
}
