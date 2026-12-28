// Whether the AIs may read Hetu's own code, in Connected AIs: one switch for all of them and for Claude Code in the Work chats
// (src/agents/code-reading.js), with what it means under it.

/** send(path, method, body): ask the server; answers an error in words, or ''. Answers show(x) for what the server said, and block, for the panel. */
export function makeCodeSwitch({ el }, send) {
  let on = false;
  const wrong = el('p', { class: 'ai-apart bad', role: 'status', hidden: true }),
    input = el('input', {
      type: 'checkbox',
      'aria-describedby': 'code-switch-says',
      onchange: async () => {
        input.disabled = true;
        const no = await send('/desk/api/ais/code', 'PUT', { on: input.checked });
        input.disabled = false;
        wrong.textContent = no;
        wrong.hidden = !no;
        input.checked = on;
      },
    }),
    block = el(
      'section',
      { class: 'gate-set', hidden: true },
      el('label', { class: 'gate-tick' }, input, el('span', {}, 'Let AIs read Hetu’s code')),
      el('p', { class: 'gate-means', id: 'code-switch-says' }, 'What they read goes to their makers.'),
      wrong,
    );
  function show(x) {
    block.hidden = !x.code; // only the owner of this Hetu has a say in it
    on = !!x.code?.on;
    if (!input.disabled) input.checked = on;
  }
  return { show, block };
}
