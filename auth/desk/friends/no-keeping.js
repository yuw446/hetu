// On the page of somebody who works together on a board (visiting.js) the browser keeps nothing: what the desk would store lasts as long as the page. Runs before the desk's own files.
function memory() {
  const all = new Map();
  return {
    getItem: (k) => all.get(String(k)) ?? null,
    setItem: (k, v) => void all.set(String(k), String(v)),
    removeItem: (k) => void all.delete(String(k)),
    clear: () => all.clear(),
    key: (n) => [...all.keys()][n] ?? null,
    get length() {
      return all.size;
    },
  };
}
for (const name of ['localStorage', 'sessionStorage'])
  Object.defineProperty(window, name, { value: memory(), configurable: true });
