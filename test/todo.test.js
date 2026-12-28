import test from 'node:test';
import assert from 'node:assert/strict';
import { toGraph } from '../src/adapters/todo.js';
import { link } from '../src/linker.js';
import { relayApps } from '../src/relay.js';
import { tempStore } from './helpers.js';

const data = {
  base_url: 'https://todo.example.test',
  lists: [
    { id: 'L1', name: 'Workbench', sections: [{ id: 's', name: 'Parts' }] },
    { id: 'L2', name: 'Gone', deleted: true },
  ],
  tasks: [
    {
      id: 't1',
      title: 'Buy flux pen',
      notes: 'Read [[Touch sensing]] first. Spares in B-004.',
      list: 'L1',
      tags: ['Light bars'],
      priority: 1,
      due: { date: '2026-12-22', time: '19:00' },
      repeat: null,
    },
    { id: 't2', title: 'Pick a pen', parent: 't1', list: 'L1', tags: [], priority: 4 },
    { id: 't3', title: 'Old', deleted: true, tags: [] },
    {
      id: 't4',
      title: 'Lost parent',
      parent: 'nope',
      list: 'L2',
      tags: [],
      repeat: { every: 1, unit: 'week', days: [3] },
      due: { date: '2026-12-23' },
    },
  ],
};

test('To-do: lists, tasks, subtasks and tags become nodes and edges', () => {
  const g = toGraph(data);
  assert.deepEqual(g.nodes.map((n) => n.id).sort(), ['todo:list:L1', 'todo:task:t1', 'todo:task:t2', 'todo:task:t4']);
  const t1 = g.nodes.find((n) => n.id === 'todo:task:t1');
  assert.equal(t1.url, 'https://todo.example.test/#task/t1');
  assert.equal(t1.props.list, 'Workbench');
  assert.equal(t1.props.due, '2026-12-22');
  assert.equal(t1.props.priority, 1);
  assert.ok(g.edges.some((e) => e.src === 'todo:task:t1' && e.rel === 'IN_LIST' && e.dst === 'todo:list:L1'));
  assert.ok(g.edges.some((e) => e.src === 'todo:task:t2' && e.rel === 'SUBTASK_OF' && e.dst === 'todo:task:t1'));
  assert.ok(g.edges.some((e) => e.src === 'todo:task:t1' && e.rel === 'TAGGED' && e.dst === 'tag:light bars'));
  assert.ok(!g.edges.some((e) => e.src === 'todo:task:t4' && (e.rel === 'SUBTASK_OF' || e.rel === 'IN_LIST')));
  assert.equal(g.nodes.find((n) => n.id === 'todo:task:t4').props.repeat, 'every week on Wed');
});

test('To-do: a task mentions the thought it names in [[ ]] and the box whose code it writes', () => {
  const g = toGraph(data);
  const nodes = [
    ...g.nodes,
    { id: 'garden:thought:a', type: 'thought', label: 'Touch sensing', text: '' },
    { id: 'invento:box:4', type: 'box', label: 'B-004 Parts', props: { code: 'B-004' } },
  ];
  const edges = link(nodes);
  assert.ok(edges.some((e) => e.src === 'todo:task:t1' && e.rel === 'MENTIONS' && e.dst === 'garden:thought:a'));
  assert.ok(edges.some((e) => e.src === 'todo:task:t1' && e.rel === 'MENTIONS' && e.dst === 'invento:box:4'));
});

test('To-do: its tools are passed through as todo_…', () => {
  const a = relayApps({ TODO_URL: 'http://127.0.0.1:8796/', TODO_RELAY_TOKEN: 'x' }).find((x) => x.prefix === 'todo');
  assert.equal(a.url, 'http://127.0.0.1:8796/mcp');
});

test('To-do: search gives tasks and lists the app_id the todo_… tools take', (t) => {
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  store.replaceSource('todo', toGraph(data));
  store.finishSync([]);
  const [task] = store.search('flux', { type: 'task' });
  assert.equal(task.app_id, 't1');
  assert.equal(store.search('Workbench', { type: 'list' })[0].app_id, 'L1');
});
