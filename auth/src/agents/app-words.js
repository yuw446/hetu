// What an agent reads of a connected app's tool. They're the app's own words, so the window shows Fran the same ones, whole (app-links.js): an app
// can't tell an agent something that Fran had no way to see.
import { CHECKED } from './app-checked.js';
import { clean } from './app-net.js';

/** An app's description of a field, with only what Hetu passes on of it. f: the field in the table. */
function only(shape, f) {
  if (!f.of || !shape || typeof shape !== 'object') return shape;
  const list = f.is === 'rows',
    its = (list ? shape.items : shape)?.properties ?? {},
    inside = {
      type: 'object',
      properties: Object.fromEntries(
        Object.keys(f.of).map((k) => [k, its[k] ?? { type: TYPES[f.of[k].is] ?? 'string' }]),
      ),
    };
  return {
    ...(shape.description ? { description: shape.description } : {}),
    ...(list ? { type: 'array', maxItems: f.max, items: inside } : inside),
  };
}
const TYPES = { number: 'number', yes: 'boolean', list: 'array', values: 'object' };

/** { about, inputs, needs }: what a tool says of itself, its fields, and which of them it needs. kind: a name in CHECKED, or 'custom'. */
export function toldOf(kind, shape) {
  const its = Object.hasOwn(CHECKED, kind) ? CHECKED[kind].tools[shape.name] : null,
    all = shape.inputSchema?.properties ?? {},
    fields =
      kind === 'custom'
        ? all
        : Object.fromEntries(
            Object.entries(all)
              .filter(([k]) => Object.hasOwn(its?.fields ?? {}, k))
              .map(([k, v]) => [k, only(v, its.fields[k])]),
          );
  return {
    about: clean(shape.description, 1000, true),
    inputs: JSON.parse(JSON.stringify(fields), (k, v) => (typeof v === 'string' ? clean(v, 500, true) : v)),
    needs: (Array.isArray(shape.inputSchema?.required) ? shape.inputSchema.required : []).filter((k) =>
      Object.hasOwn(fields, k),
    ),
  };
}
