const { contextBridge, ipcRenderer } = require('electron');
const on = (what) => (f) => ipcRenderer.on(what, (_, x) => f(x)),
  send =
    (what) =>
    (...x) =>
      ipcRenderer.send(what, ...x);
contextBridge.exposeInMainWorld('hetu', {
  onPaint: on('paint'),
  onBoard: on('board'),
  onAsks: on('asks'),
  onClear: on('clear'),
  onDoor: on('door'),
  drawn: send('drawn'),
  view: send('view'),
  press: send('press'),
  shown: send('shown'),
  bring: send('bring'),
  door: send('door'),
  ask: (...x) => ipcRenderer.invoke('ask', ...x),
  tries: process.argv.includes('--hetu-tries'),
});
