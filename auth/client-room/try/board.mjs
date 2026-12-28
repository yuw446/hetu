// A test copy's boards: `room`, wired like a small Lamplight, `big`, about its real size, and `glow`, with its mix of cards: big and small ones,
// some only a bar, a stack, tall texts, and many cords. node board.mjs <repo> <data dir>
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const [repo, data] = process.argv.slice(2),
  me = 'fran@example.com',
  from = (f) => import(path.resolve(repo, f));
const { makeDesk } = await from('auth/src/boards/desk.js'),
  { makeMade } = await from('auth/src/custom/made.js'),
  { makeAi } = await from('auth/src/agents/ai.js');
const db = new DatabaseSync(path.join(data, 'auth.db')),
  desk = makeDesk({ db }),
  made = makeMade({ db, desk });
makeAi({ db, desk, keyFor: () => '', hasKey: () => false });
const code = `<main class="card-root"><div class="card-look full"><canvas></canvas></div><div class="card-bar"><button type="button" class="icon" data-icon="sun" aria-label="Touch"></button><span class="card-said">0%</span></div></main><script>const c=document.querySelector('canvas'),g=c.getContext('2d'),said=document.querySelector('.card-said');let v=0,t=0;hetu.on('level',(x)=>{v=+x||0;});document.querySelector('button').onclick=()=>{t=1;};function f(){t*=.985;c.width=c.clientWidth;c.height=c.clientHeight;const n=22,w=c.width/n;for(let i=0;i<n;i++){const k=Math.min(1,v*(.6+.4*Math.sin(i/3+v*6))+t);g.fillStyle='rgba(255,190,120,'+(.08+k*.92)+')';g.fillRect(i*w+2,c.height*.3,w-4,c.height*.4);}said.textContent=Math.round(v*100)+'%';requestAnimationFrame(f);}f();</script>`;
const r = made.tool(me, 'artifact_make', {
  name: 'Light bar',
  about: 'A bar of light',
  code,
  inlets: [{ name: 'level', type: 'number' }],
  outlets: [],
  place: false,
});
if (!r.artifact) console.error(r);
desk.list(me);
const P = (id, app, x, y, w, h, o = {}) => ({ id, app, title: '', x, y, w, h, ...o });
const panes = [
  P('slider1', 'slider', 24, 24, 288, 168, { value: 0.4 }),
  P('wave1', 'wave', 24, 240, 288, 216),
  P('bar1', 'made', 408, 24, 600, 240, { made: r.artifact, title: 'Light bar', ports: made.get(me, r.artifact).ports }),
  P('scope1', 'scope', 408, 312, 360, 240),
  P('ai1', 'ai', 816, 312, 384, 336),
  P('range1', 'range', 24, 504, 288, 240),
];
const cables = [
  { from: 'wave1', out: 'level', to: 'bar1', in: 'level' },
  { from: 'wave1', out: 'level', to: 'scope1', in: 'level' },
];
const put = (id, name, position, panes, cords) => {
  for (const cables of [cords, []]) {
    const q = desk.put(me, id, { name, position, layout: { camera: { x: 20, y: 80, scale: 0.8 }, panes, cables } });
    console.log(id, q.status, JSON.stringify(q).slice(0, 300));
    if (q.status === 200) break;
  }
};
put('room', 'Small Lamplight', 1, panes, cables);
// 27 cards on 4,056 by 2,328: nine light bars that never rest, three waves with scopes, and cards to press and type in.
const big = [],
  cords = [],
  ports = made.get(me, r.artifact).ports;
for (let i = 0; i < 3; i++) {
  const y = i * 792;
  big.push(
    P(`wave${i}`, 'wave', 0, y, 288, 216),
    P(`slider${i}`, 'slider', 0, y + 288, 288, 168, { value: 0.4 }),
    P(`range${i}`, 'range', 0, y + 504, 288, 240),
    P(`scope${i}`, 'scope', 384, y, 384, 240),
    P(`ai${i}`, 'ai', 384, y + 312, 384, 336),
    P(`note${i}`, 'ai', 3672, y, 384, 744),
  );
  cords.push({ from: `wave${i}`, out: 'level', to: `scope${i}`, in: 'level' });
  for (let j = 0; j < 3; j++) {
    const id = `bar${i}${j}`;
    big.push(
      P(id, 'made', 864 + j * 936, y, 840, 744, { made: r.artifact, title: `Light bar ${i * 3 + j + 1}`, ports }),
    );
    cords.push({ from: `wave${i}`, out: 'level', to: id, in: 'level' });
  }
}
put('big', 'Big Lamplight', 2, big, cords);
const look = (name, draw, buttons = '') =>
  made.tool(me, 'artifact_make', {
    name,
    about: name,
    code: `<main class="card-root"><div class="card-look full"><canvas></canvas></div><div class="card-bar">${buttons}<input type="range" min="0" max="100" value="40" aria-label="${name}"><span class="card-said">40%</span></div></main><script>const c=document.querySelector('canvas'),g=c.getContext('2d'),i=document.querySelector('input'),said=document.querySelector('.card-said');function f(){const v=i.value/100,W=c.width=c.clientWidth,H=c.height=c.clientHeight;said.textContent=i.value+'%';${draw}}i.oninput=f;addEventListener('resize',f);setTimeout(f,50);</script>`,
    inlets: [{ name: 'level', type: 'number' }],
    outlets: [],
    place: false,
  }).artifact;
const glow = [
  [
    'Lights',
    `g.font='13px system-ui';['Spot, start','Bulb','Spot, end'].forEach((t,k)=>{g.fillStyle='#cfccc0';g.fillText(t,16,28+k*34);g.fillStyle='#ff8a3d';g.fillRect(130,22+k*34,(W-160)*v*(1-k*.2),5)})`,
    384,
    408,
  ],
  [
    'How it fades',
    `g.strokeStyle='#5fbf93';g.fillStyle='#1d3a2d';g.lineWidth=2;g.beginPath();g.moveTo(16,H-16);g.lineTo(40,20);g.lineTo(W*.5,H*.35);g.bezierCurveTo(W*.7,H*.4,W*.7,H-24,W-16,H-20);g.fill();g.stroke()`,
    480,
    336,
  ],
  [
    'What each lamp shows',
    `const r=g.createRadialGradient(W/2,H/2,4,W/2,H/2,H/2);r.addColorStop(0,'rgba(255,190,130,'+(.4+v*.6)+')');r.addColorStop(1,'rgba(255,190,130,0)');g.fillStyle=r;g.fillRect(0,0,W,H)`,
    480,
    288,
  ],
  [
    'Lamplight room',
    `g.fillStyle='#2a2119';g.beginPath();g.moveTo(W/2,40);g.lineTo(W-30,H*.3);g.lineTo(W-30,H*.65);g.lineTo(W/2,H-30);g.lineTo(30,H*.65);g.lineTo(30,H*.3);g.fill();g.fillStyle='#1c4a50';g.beginPath();g.moveTo(W/2,H*.45);g.lineTo(W-60,H*.63);g.lineTo(W/2,H-60);g.lineTo(60,H*.63);g.fill();g.shadowBlur=40;g.shadowColor='#ffb06a';g.strokeStyle='rgba(255,205,150,'+(.3+v*.7)+')';g.lineWidth=6;g.beginPath();g.moveTo(W*.55,H*.2);g.lineTo(W*.85,H*.33);g.stroke()`,
    648,
    672,
  ],
  [
    'Layout',
    `g.strokeStyle='#3b5a78';for(let k=0;k<9;k++){g.strokeRect(20+k*12,20+k*8,W/2-40,H/2-30)}g.font='13px system-ui';for(let k=0;k<7;k++){g.fillStyle='#cfccc0';g.fillText('Light bar '+(k+1)+'   0.00 m   1.20 m',20,H/2+24+k*24)}`,
    648,
    576,
  ],
  [
    'Real light',
    `for(let k=0;k<26;k++){g.fillStyle='rgba(255,150,70,'+(.3+v*.7*Math.abs(Math.sin(k/3)))+')';g.fillRect(16+k*(W-32)/26,24,(W-32)/26-3,16)}`,
    576,
    192,
  ],
].map(([name, draw, w, h]) => ({ id: name.toLowerCase().replaceAll(' ', '-'), made: look(name, draw), name, w, h }));
const G = Object.fromEntries(glow.map((x) => [x.id, x])),
  M = (id, x, y, o = {}) =>
    P(id, 'made', x, y, G[id].w, G[id].h, {
      made: G[id].made,
      title: G[id].name,
      ports: made.get(me, G[id].made).ports,
      ...o,
    }),
  shut = (id, app, x, y, o = {}) => P(id, app, x, y, 264, 216, { collapsed: true, ...o }),
  wires = (from, ...to) => to.map((t) => ({ from, out: 'level', to: t, in: 'level' }));
put(
  'glow',
  'Lamplight',
  3,
  [
    M('lights', 0, 648),
    M('how-it-fades', 0, 1128),
    M('layout', 0, 1536),
    M('what-each-lamp-shows', 936, 1032),
    M('lamplight-room', 744, 1416),
    M('real-light', 1512, 1488),
    P('levels', 'folder', 456, 960, 288, 216, { title: 'Shape and sound', open: true }),
    P('shape', 'slider', 480, 1008, 288, 168, { value: 0.5, folder: 'levels' }),
    P('presence', 'wave', 480, 1224, 288, 216, { folder: 'levels' }),
    shut('floor-lamp', 'wave', 360, 504),
    shut('table-lamp', 'wave', 360, 576),
    shut('curve', 'range', 912, 840),
    shut('wave', 'wave', 912, 912),
    shut('simulator', 'scope', 1512, 1032),
    P('led', 'scope', 1512, 1728, 264, 216),
    P('history', 'note', 1296, 0, 960, 744),
    P('plan', 'note', 2304, 0, 624, 744),
    P('todo', 'ai', 2976, 0, 480, 744),
  ],
  [
    ...wires('floor-lamp', 'lights', 'lamplight-room', 'what-each-lamp-shows', 'real-light', 'simulator'),
    ...wires('table-lamp', 'lights', 'lamplight-room', 'layout', 'real-light'),
    ...wires('wave', 'lamplight-room', 'what-each-lamp-shows', 'how-it-fades', 'led', 'layout'),
    ...wires('presence', 'lights', 'layout', 'lamplight-room', 'how-it-fades'),
  ],
);
