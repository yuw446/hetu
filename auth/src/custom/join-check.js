// Whether two people's changes to a card's code still make one program. Lines that don't touch can be joined and yet not go together: one side renames a
// function that a new line of the other calls. So the joined code is read, never run, and every name it uses has to be there still.
//
// It finds what's missing by name only. That it reads well doesn't say that it does the right thing: nothing here tries it.
import { Parser } from '../libs/reader.js';
import { kids, names } from '../repos/repo-inside.js';

const ELSEWHERE = /\bsrc\s*=|\btype\s*=\s*["']?(?!module|text\/javascript)[a-z]/i,
  FN = /Function/,
  SOCKET = { send: 'out', ends: 'out', on: 'in' };

/** The code's scripts: [{ text, line }], line: where it begins. It goes through the code once, since a text of agents can be anything, and long. */
function scriptsIn(code) {
  const opens = /<script\b/gi,
    ends = /<\/script/gi,
    all = [];
  let line = 1,
    told = 0; // how far the lines are counted
  for (let m = opens.exec(code); m; m = opens.exec(code)) {
    const from = code.indexOf('>', m.index) + 1;
    ends.lastIndex = from;
    const end = from && ends.exec(code);
    if (!end) break;
    for (let i = code.indexOf('\n', told); i >= 0 && i < from; i = code.indexOf('\n', i + 1)) line++;
    told = from;
    if (!ELSEWHERE.test(code.slice(opens.lastIndex, from - 1))) all.push({ text: code.slice(from, end.index), line });
    opens.lastIndex = ends.lastIndex;
  }
  return all;
}

function parse(text) {
  const how = { ecmaVersion: 'latest', allowAwaitOutsideFunction: true };
  try {
    return Parser.parse(text, { ...how, sourceType: 'script', locations: true });
  } catch (err) {
    try {
      return Parser.parse(text, { ...how, sourceType: 'module', locations: true });
    } catch {
      throw err;
    }
  }
}

/** What a tree declares, anywhere in it, the names it uses, and the sockets it speaks to by name. */
function look(tree, into) {
  const declare = (p) => {
    for (const id of names(p)) into.declared.add(id.name);
  };
  const visit = (n, up) => {
    if (n.type === 'Identifier') {
      const named = up?.type === 'MemberExpression' ? up.property === n : 'key' in (up || {}) && up.key === n;
      if (
        (named && !up.computed && !up.shorthand) ||
        /^(?:Labeled|Break|Continue)Statement$|^MetaProperty$/.test(up?.type)
      )
        return;
      return void into.used.add(n.name);
    }
    if (n.type === 'VariableDeclarator' || n.type === 'ClassDeclaration' || n.type === 'ClassExpression') declare(n.id);
    if (FN.test(n.type)) {
      declare(n.id);
      n.params.forEach(declare);
    }
    if (n.type === 'CatchClause') declare(n.param);
    if (/^Import.*Specifier$/.test(n.type)) return declare(n.local);
    const to =
        n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed ? n.callee : null,
      side = to?.object.name === 'hetu' && Object.hasOwn(SOCKET, to.property.name) && SOCKET[to.property.name];
    if (side && typeof n.arguments[0]?.value === 'string') into.sockets.add(`${side} ${n.arguments[0].value}`);
    for (const x of kids(n)) visit(x, n);
  };
  visit(tree, null);
}
/** { declared, used, sockets }, or { wrong, line } for code that can't be read. */
export function readParts(code) {
  const all = { declared: new Set(), used: new Set(), sockets: new Set() };
  for (const { text, line } of scriptsIn(code))
    try {
      look(parse(text), all);
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
      return { wrong: true, line: line + (err.loc?.line || 1) - 1 };
    }
  return all;
}

/** Why the joined code wouldn't work, in words for the person, or ''. sides: the codes it was joined from. ports: the sockets it would have, and all that either side had. */
export function joinProblem(joined, sides, ports, before) {
  const now = readParts(joined);
  if (now.wrong)
    return sides.some((x) => readParts(x).wrong)
      ? 'Hetu can’t read this code, so it can’t say whether the two go together.'
      : `Together they aren’t whole code any more, around line ${now.line}.`;
  const known = new Set();
  for (const x of sides) for (const name of readParts(x).declared || []) known.add(name);
  const gone = [...now.used].find((name) => known.has(name) && !now.declared.has(name));
  if (gone) return `The joined code still uses “${gone}”, which isn’t in it any more.`;
  const has = (all, at) => {
    const [side, ...name] = at.split(' ');
    return all.some((p) => p[side].some((x) => x.name === name.join(' ')));
  };
  const lost = [...now.sockets].find((at) => !has([ports], at) && has(before, at));
  return lost ? `The joined code still uses the socket “${lost.replace(/^\w+ /, '')}”, which would be gone.` : '';
}
