// Turns a repository's own file, JavaScript or TypeScript, into plain JavaScript that a worker can run (src/code-run.js),
// line for line. Its imports become calls of require.
import { transform } from 'sucrase';
import { colours, patterns } from '../desk/custom/code.js';

/** export const a = 1, b = 2 as one export each: Sucrase only sees the first. */
function apart(code) {
  // The same code with its texts, notes and patterns blanked out, so that every place stays where it is.
  const blank = (t) => t.replace(/[^\n]/g, ' '), seen = colours(code).map(([k, t]) => (k === 'note' || k === 'text' ? blank(t) : patterns(t, (r) => '0'.repeat(r.length)))).join('');
  const cuts = [];
  for (const m of seen.matchAll(/^export[ \t]+(const|let|var)\b/gm)) {
    for (let i = m.index + m[0].length, deep = 0; i < seen.length; i++) {
      const c = seen[i];
      if ('({['.includes(c)) deep++; else if (')}]'.includes(c)) deep--;
      else if (!deep && (c === ';' || (c === '\n' && /^\n(?:export|import|const|let|var|function|class|async)\b/.test(seen.slice(i, i + 12))))) break;
      else if (!deep && c === ',' && /^,\s*[\w$]+\s*(?:=(?![=>])|:|,|;|\n)/.test(seen.slice(i, i + 200))) cuts.push([i, m[1]]);
    }
  }
  let out = '', at = 0;
  for (const [i, how] of cuts) { out += `${code.slice(at, i)}; export ${how}`; at = i + 1; }
  // What's on the next line stays on it.
  return (out + code.slice(at)).replace(/(; export (?:const|let|var))(?=\S)/g, '$1 ');
}
export const plain = (code) => transform(apart(code), { transforms: ['typescript', 'imports'], production: true, filePath: 'file.ts' }).code;
