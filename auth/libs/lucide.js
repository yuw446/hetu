// lucide-react's icons change names between versions. One this version doesn't have is drawn as a plain circle, so the
// rest of the page still shows.
import * as icons from 'lucide-react';
const all = new Proxy({ ...icons, __esModule: true }, { get: (o, k) => (k in o || typeof k !== 'string' || !/^[A-Z]/.test(k) ? o[k] : icons.Circle) });
export { all };
