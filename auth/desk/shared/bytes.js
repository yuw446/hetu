/** Bytes in words, in the units a disk is sold in: 1.4 GB. */
export function bytes(n) {
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB'];
  let i = 0,
    x = Math.max(0, n);
  while (i < units.length - 1 && x >= (i ? 999.5 : 1000)) {
    x /= 1000;
    i++;
  }
  return `${i && x < 9.95 ? x.toFixed(1).replace(/\.0$/, '') : Math.round(x)} ${units[i]}`;
}
