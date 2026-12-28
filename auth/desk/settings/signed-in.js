// On the page a sign-in window ends on (src/routes/signing-in.js): tells the desk that opened it (back.js), and closes.
import { CHANNEL } from './back.js';

const line = new BroadcastChannel(CHANNEL);
line.postMessage(location.hash.slice(1));
line.close();
setTimeout(() => window.close(), 50);
