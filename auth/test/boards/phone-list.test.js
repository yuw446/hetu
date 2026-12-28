import assert from 'node:assert/strict';
import test from 'node:test';
import { standing } from '../../desk/boards/phone-list.js';

test('a closed stack counts as one card, an open one with all that is in it', () => {
  const at = (open) => ({
    cables: [],
    panes: [
      { id: 's', app: 'folder', ...(open ? { open } : {}) },
      { id: 'a', app: 'note', folder: 's' },
      { id: 'b', app: 'note', folder: 's' },
      { id: 'c', app: 'note' },
    ],
  });
  assert.equal(standing(at(false)), 2);
  assert.equal(standing(at(true)), 4);
});
