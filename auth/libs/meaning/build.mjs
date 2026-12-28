// node build.mjs <folder>: makes ../../desk/meaning/, the table of words that the quick search uses to find a card by what's
// meant (desk/boards/meaning.js). The folder is where the downloads are kept between runs (about 530 MB).
// From potion-multilingual-128M (MinishLab, MIT): a list of 256 numbers for each of 500,353 pieces of words, in 101 languages.
// Kept: the English pieces, the Chinese ones and the digits, each number in 4 bits.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const HUB = 'https://huggingface.co/minishlab', DIM = 256;
const FROM = [
  ['words.json', `${HUB}/potion-multilingual-128M/resolve/73908c3438cf03b6a01bcb9611d62b23d0726f08/tokenizer.json`, '19f1909063da3cfe3bd83a782381f040dccea475f4816de11116444a73e1b6a1'],
  ['table.safetensors', `${HUB}/potion-multilingual-128M/resolve/73908c3438cf03b6a01bcb9611d62b23d0726f08/model.safetensors`, '14b5eb39cb4ce5666da8ad1f3dc6be4346e9b2d601c073302fa0a31bf7943397'],
  // Only to tell which pieces are English: the word list of BERT's English model, as potion-base-8M has it.
  ['english.json', `${HUB}/potion-base-8M/resolve/bf8b056651a2c21b8d2565580b8569da283cab23/tokenizer.json`, 'e67e803f624fb4d67dea1c730d06e1067e1b14d830e2c2202569e3ef0f70bb50'],
];
const dir = path.resolve(process.argv[2] || 'downloads'), out = new URL('../../desk/meaning/', import.meta.url);
fs.mkdirSync(dir, { recursive: true });
for (const [name, url, sum] of FROM) {
  const file = path.join(dir, name);
  if (!fs.existsSync(file)) { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} for ${url}`); fs.writeFileSync(file, Buffer.from(await r.arrayBuffer())); }
  if (crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== sum) throw new Error(`${file} isn't the one this was made from`);
}
const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
const english = new Set(Object.keys(read('english.json').model.vocab).map((w) => w.replace('##', '')));
const pieces = read('words.json').model.vocab;   // [piece, how likely it is], a word's first one begins with ▁
const kept = pieces.map(([piece, likely], i) => ({ piece, likely, i })).filter(({ piece, i }) => {
  const bare = piece.replace('▁', '');
  return i > 1 && (piece === '▁' || /^\d$/.test(bare) || /^▁?\p{Script=Han}+$/u.test(piece) || (/^▁?[a-z']+$/.test(piece) && english.has(bare)));
});

const raw = fs.readFileSync(path.join(dir, 'table.safetensors')), head = Number(raw.readBigUInt64LE(0)), { embeddings } = JSON.parse(raw.toString('utf8', 8, 8 + head));
if (embeddings.dtype !== 'F32' || embeddings.shape[1] !== DIM || embeddings.shape[0] !== pieces.length) throw new Error('The table has another shape');
const start = 8 + head + embeddings.data_offsets[0];
// First how large each piece's numbers are (a float each), then the numbers from -7 to 7, two in a byte with 8 added, the first in the low half.
const sizes = new Float32Array(kept.length), table = new Uint8Array(kept.length * DIM / 2);
kept.forEach(({ i }, row) => {
  const numbers = Array.from({ length: DIM }, (_, d) => raw.readFloatLE(start + (i * DIM + d) * 4)), most = Math.max(...numbers.map(Math.abs)) || 1;
  sizes[row] = most / 7;
  numbers.forEach((n, d) => { table[row * DIM / 2 + (d >> 1)] |= (Math.round(n / most * 7) + 8) << (d % 2 ? 4 : 0); });
});
const pack = (name, bytes) => fs.writeFileSync(new URL(`${name}.gz`, out), zlib.gzipSync(bytes, { level: 9 }));
fs.mkdirSync(out, { recursive: true });
pack('words.txt', kept.map(({ piece, likely }) => `${piece}\t${likely.toFixed(2)}`).join('\n'));
pack('table.bin', Buffer.concat([Buffer.from(sizes.buffer), Buffer.from(table.buffer)]));
console.log(`${kept.length} pieces`);
