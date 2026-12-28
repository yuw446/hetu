// How a run's steps are put together for the chat (desk/agents/talk-steps.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rolled } from '../../desk/agents/talk-steps.js';

test('the steps between two texts are one line, and a run at work ends with one', () => {
  const say = { do: 'say', more: 'a' },
    read = { do: 'read' },
    think = { do: 'think' };
  const how = (...a) => rolled(...a).map((x) => (x.say ? `text ${x.i}` : `line ${x.n}: ${x.steps.length}`));
  assert.deepEqual(how([think, say, read, think, read, say]), ['line 0: 1', 'text 1', 'line 1: 3', 'text 5']);
  assert.deepEqual(how([say, read], true), ['text 0', 'line 1: 1']);
  assert.deepEqual(how([say], true), ['text 0', 'line 1: 0'], 'the same line as when its first step comes');
  assert.deepEqual(how([], true), ['line 0: 0']);
});
