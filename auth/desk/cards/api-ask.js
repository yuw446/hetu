// The question on an API call card (api-call.js): the whole request as it would go out, what it risks, and what a yes means.
import { DOES, LIMITS, risksOf } from './api-rules.js';
import { riskList } from './risk-marks.js';
import { exact } from './send.js';

const VERB = {
  GET: 'Read from',
  POST: 'Send to',
  PUT: 'Change something at',
  PATCH: 'Change something at',
  DELETE: 'Delete at',
};
const EACH = {
  delete: 'It asks you before every delete.',
  outside: 'Text from outside Hetu fills this, so it asks you each time.',
  others: 'What sets this off or fills it can change without you, so it asks you each time.',
};
/** What the request risks, a row each for the list of risks (risk-marks.js). */
function why(a) {
  const own = {
    deletes: 'Hetu can’t bring back what it removes.',
    money: `It goes on your account there. ${a.most || LIMITS.day} a day at most.`,
    sends:
      DOES[a.does]?.changes && a.does !== 'DELETE'
        ? 'It can change something there, and Hetu can’t undo that.'
        : 'What’s filled in goes to that service.',
    internet: 'Its answer is a stranger’s words.',
  };
  return risksOf(a).map((kind) => ({ kind, says: [[own[kind], []]] }));
}
const day = (ms) => new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });

export function apiQuestion({ el }, a) {
  const readable = (text) => {
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  };
  const coded = a.fills.filter(([, v]) => encodeURIComponent(v) !== v && a.address.includes(encodeURIComponent(v)));
  return [
    el('h3', { class: 'api-what' }, `${VERB[a.does] || 'Ask'} ${a.to}?`),
    el(
      'div',
      { class: 'api-request' },
      el('p', {}, el('b', {}, a.does), ` ${exact(a.address)}`),
      a.sends ? el('pre', {}, exact(readable(a.sends))) : null,
      a.heads.map((h) => el('p', {}, `${h.name}: ${exact(h.value)}`)),
    ),
    // In the address a filled-in text is encoded, so then it stands here as it reads.
    coded.length
      ? el(
          'dl',
          { class: 'api-fills' },
          coded.flatMap(([name, value]) => [el('dt', {}, exact(name)), el('dd', {}, exact(value) || 'Nothing')]),
        )
      : null,
    a.key
      ? el('p', { class: 'api-with' }, `With your key “${a.key.name}”${a.key.ends ? `, …${a.key.ends}` : ''}`)
      : null,
    riskList(el, why(a)),
    el(
      'p',
      { class: 'send-why' },
      EACH[a.each] ||
        `After Allow it goes by itself${a.until ? ` until ${day(a.until)}` : ''}. Another address, key or cord asks again.`,
    ),
  ];
}
