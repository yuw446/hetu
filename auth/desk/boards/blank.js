import { LAYOUT_VERSION } from './layout.js';

/** What a new board starts with. */
export const blankLayout = () => ({
  v: LAYOUT_VERSION,
  camera: { x: 0, y: 0, scale: 1 },
  panes: [],
  deck: [],
  cables: [],
});
