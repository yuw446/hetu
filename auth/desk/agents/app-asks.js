// What an agent wants to look up in a connected app, or to do in the day after it read from one, as a question in its row (ais.js). Everything that
// would be sent stands there whole, by field, with signs that can't be seen written out by the server (src/agents/app-tools.js).

import { riskList } from '../cards/risk-marks.js';
import { covers as upTo } from './up-to.js';

/** Everything that would be sent or set: [[field, value]], or [[field, value, what it is today]] for a change. */
export const sendsList = (el, input, whole = false) =>
  el(
    'dl',
    { class: 'ai-sends', tabindex: '0', 'aria-label': 'What would be sent', ...(whole ? { 'data-whole': '' } : {}) },
    input.map(([field, value, was]) =>
      el(
        'div',
        {},
        el('dt', {}, field),
        was === undefined ? null : el('dd', {}, `Now: ${was || '(empty)'}`),
        el('dd', {}, `${was === undefined ? '' : 'Then: '}${value || '(empty)'}`),
      ),
    ),
  );
/** The lines of a question an agent asked by way of src/agents/asks.js. */
export const askLines = (el, a) => [
  el('p', { class: 'ai-wrote' }, a.asks),
  el('p', { class: 'ai-would' }, a.does),
  a.to ? el('p', { class: 'ai-would' }, `This goes to ${a.to}.`) : null,
  a.up_to ? el('p', { class: 'ai-would' }, upTo(a.up_to)) : null,
  a.input ? sendsList(el, a.input, true) : null,
  a.why ? el('p', { class: 'ai-would' }, `It says why: “${a.why}”`) : null,
];

/** What a yes for a session covers, in words. name: what the agent is called. */
const covers = (a, name) =>
  `“Allow for this session” lets ${name} go on ${a.session.tool ? `using ${a.session.tool}` : 'changing things'} in ${a.session.app}, in all its chats, until 30 minutes after it last did, and 8 hours at most.${a.does === 'changes' ? ' It may also change pages that other people can see.' : ''}`;

/** The lines of one question. a: { asks, to, does, session, after, input: [[field, value]] }. */
function appLines(el, a, name) {
  const n = a.input.length,
    long = a.input.reduce((sum, [, value]) => sum + value.length, 0),
    much = n
      ? `All ${long.toLocaleString()} characters in ${n} ${n === 1 ? 'field' : 'fields'}:`
      : 'It puts nothing in.';
  return [
    el('p', { class: 'ai-wrote' }, a.asks),
    el(
      'p',
      { class: 'ai-would' },
      a.after
        ? `It read from a connected app or a web page in the last 24 hours, so this asks first. ${much}`
        : `This goes to ${a.to}. ${much}`,
    ),
    a.input.length ? sendsList(el, a.input) : null,
    riskList(
      el,
      (a.risks || ['unknown']).map((kind) => ({ kind })),
    ),
    a.session ? el('p', { class: 'ai-would' }, covers(a, name)) : null,
    a.does === 'weighs' ? el('p', { class: 'ai-would' }, 'It asks every time for these.') : null,
  ];
}

/** One question as its row draws it: its lines, what yes and no say, and what a yes for this once says where the first is for a session. */
export const appQuestion = (el, a, name) => [
  appLines(el, a, name),
  a.session ? 'Allow for this session' : 'Allow once',
  'No',
  null,
  a.session ? 'Only this once' : '',
];
