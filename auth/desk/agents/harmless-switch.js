// "Let AIs use harmless controls", in the list of connected AIs (ais.js): one switch for all of them. What's harmless is in harmless.js, and the server keeps
// the switch (src/agents/harmless.js). Off counts at once; on again asks for a check that it's them.

/** send(path, method, body): asks the server, and answers an error in words, or ''. */
export function makeHarmlessSwitch({ el }, { send }) {
  let on = false;
  const wrong = el('p', { class: 'ai-apart bad', role: 'status', hidden: true }),
    input = el('input', {
      type: 'checkbox',
      onchange: async () => {
        input.disabled = true;
        const no = await send('/desk/api/ais/presses', 'PUT', { on: input.checked });
        input.disabled = false;
        wrong.textContent = no;
        wrong.hidden = !no;
        input.checked = on;
      },
    }),
    root = el(
      'section',
      { class: 'gate-set', hidden: true },
      el(
        'label',
        {
          class: 'gate-tick',
          title:
            'Buttons, sliders, pads and custom cards that lead to nothing which costs, sends or changes anything elsewhere. Hetu follows their cords to know. Not while you use the card yourself.',
        },
        input,
        el('span', {}, 'Let AIs use harmless controls'),
      ),
      wrong,
    );
  /** x: what the server says of it, or null where there's no such switch. */
  function show(x) {
    root.hidden = !x;
    on = !!x?.on;
    if (!input.disabled) input.checked = on;
  }
  return { root, show };
}
