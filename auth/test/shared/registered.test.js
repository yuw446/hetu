// A custom property that's registered (@property) has one meaning on the whole page: where it isn't inherited, everything else that uses its name gets
// its first value. So only the folder that registers a name may set it. The side bar's --wide once made every cord 240 px thick.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const DESK = path.join(import.meta.dirname, '../../desk');
const files = fs
  .readdirSync(DESK, { recursive: true })
  .filter((f) => /\.(css|js)$/.test(f))
  .map((f) => ({ f, text: fs.readFileSync(path.join(DESK, f), 'utf8') }));

test('a registered custom property is set only in the folder that registers it', () => {
  const registered = files.flatMap(({ f, text }) =>
    [...text.matchAll(/@property\s+(--[\w-]+)/g)].map((m) => ({ name: m[1], folder: path.dirname(f) })),
  );
  assert.ok(registered.length, 'none was found, so this test looks in the wrong place');
  for (const { name, folder } of registered) {
    const sets = new RegExp(`(^|[\\s;{])${name}\\s*:|['"\`]${name}['"\`]\\s*[:,]`, 'm');
    const others = files.filter(({ f, text }) => path.dirname(f) !== folder && sets.test(text)).map(({ f }) => f);
    assert.deepEqual(others, [], `${name} is registered in ${folder}, and these set it too`);
  }
});
