<!-- {"title":"Bringing in artifacts","about":"Using a page from Claude or ChatGPT, and the libraries a React file can import"} -->
A page made in Claude or ChatGPT works as it is. Paste it on the desk with "Paste an artifact" in the + panel, or pass its code unchanged to
`artifact_make`. Its look is kept, so it doesn't need `artifact_guide`.

It can be a whole HTML page, or one React file with a default export, in JSX or TypeScript, with Tailwind classes.

## Give it ports

It has none at first. Add some with `artifact_update`, with `inlets` and `outlets`, and use `window.hetu` in the code:

```jsx {"name":"Greeting","about":"A small React card","inlets":[{"name":"name","type":"text","label":"Name"}],"outlets":[{"name":"greeting","type":"text","label":"Greeting"}],"width":360,"height":240}
import { useEffect, useState } from 'react';

export default function Greeting() {
  const [name, setName] = useState('');
  const greeting = `Hello, ${name || 'you'}!`;
  useEffect(() => { window.hetu.on('name', setName); }, []);
  useEffect(() => { window.hetu.send('greeting', greeting); }, [greeting]);
  return <p className="p-6 text-xl">{greeting}</p>;
}
```

Call `hetu.on` once, in an effect with no dependencies: there's no way to stop listening.

## Libraries

- A React file can import react, recharts, lucide-react, framer-motion, d3, three, chart.js, plotly, lodash, mathjs, papaparse, tone,
  date-fns, zustand, clsx and `@/components/ui`. Anything else is refused, and the message lists what there is.
- An HTML page can load scripts, styles and fonts from cdnjs, jsDelivr, unpkg, jQuery, Plotly and Google Fonts, up to 12 files. Hetu fetches
  them once, when the code is saved, and writes them into the page.

## What doesn't work

- A dynamic `import()`, and a module script loaded by address.
- Claude's newer `claude.use(…)`, which answers `null`.

For a small card, plain HTML and JavaScript open faster and look like the rest of the desk. See [[Your first card]].
