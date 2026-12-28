// Which library an import names. Shared by the server, which puts the library in a card's page, and by the page.
const ALSO = {
  'react/jsx-runtime': 'react',
  'react-dom/client': 'react-dom/client',
  'lodash-es': 'lodash',
  'motion/react': 'framer-motion',
  'motion': 'framer-motion',
  'chart.js/auto': 'chart.js',
  'plotly.js': 'plotly',
  'plotly.js-dist': 'plotly',
  'plotly.js-dist-min': 'plotly',
  'zustand/middleware': 'zustand',
};
/** "https://esm.sh/react@18/jsx-runtime" and "react" both name react; every "@/components/ui/…" is ui. */
export function nameOf(at) {
  let s = String(at);
  const cdn = /^https:\/\/(?:esm\.sh|cdn\.skypack\.dev|esm\.run|unpkg\.com|cdn\.jsdelivr\.net\/npm)\/(.+)$/.exec(s);
  if (cdn) s = cdn[1].replace(/[?#].*$/, '');
  if (/^@\/(components\/ui\/|lib\/utils)/.test(s) || /^(\.{1,2}\/)*components\/ui\//.test(s)) return 'ui';
  const [, name, rest = ''] = /^((?:@[^/@]+\/)?[^/@]+)(?:@[^/]+)?(\/.*)?$/.exec(s) || [null, s];
  if (/^\/(examples\/jsm|addons)\/controls\/OrbitControls(\.js)?$/.test(rest) && name === 'three') return 'three/orbit';
  if (/^\/(\+esm|build\/.*|dist\/.*|es\/.*|src\/.*)$/.test(rest) || !rest) return ALSO[name] || name;
  if (name === 'date-fns' && /^\/\w+$/.test(rest)) return 'date-fns';
  return ALSO[name + rest] || name + rest;
}
