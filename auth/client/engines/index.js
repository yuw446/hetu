// What this client can do. The list is fixed here: Hetu can ask only for these, and only for what you shared.
//
// An engine is { offers(settings), run({ id, request, settings, signal, say }) }.
//   offers: what is switched on, [{ id, name, sees, on }]. on: whether it can be used right now.
//   run: does one job. say(text) sends a piece of the answer. Resolves to { tokens: { in, out }, cut }, or throws a Trouble.
// request comes from Hetu, so an engine takes from it only what it knows and never runs, opens or fetches anything it names.
import * as model from './model.js';
export const ENGINES = { model };
