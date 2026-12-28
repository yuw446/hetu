import { wire } from './wire.js';
import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { checkGltf, checkStl, checkZip, glbText, leftOut, newFile } from './bounds.js';

const text = (b) => new TextDecoder().decode(b), SEEN = 35;   // degrees
const clay = (g) => new T.MeshStandardMaterial({ color: g?.attributes.color ? 0xffffff : 0xb9b4aa, roughness: 0.6, metalness: 0.1, side: T.DoubleSide, vertexColors: !!g?.attributes.color });
const solid = (g) => { if (!g.index && !g.attributes.position?.count) throw new Error('empty'); if (!g.attributes.normal) g.computeVertexNormals(); return new T.Mesh(g, clay(g)); };
const gltf = async (doc, b) => { checkGltf(JSON.parse(doc)); return (await new GLTFLoader().parseAsync(b, '')).scene; };
const READ = {
  glb: (b) => gltf(glbText(b), b), gltf: (b) => { const t = text(b); return gltf(t, t); },
  stl: (b) => { checkStl(b); return solid(new STLLoader().parse(b)); }, ply: (b) => solid(new PLYLoader().parse(b)),
  '3mf': (b) => { checkZip(b); return new ThreeMFLoader().parse(b); },
  obj: (b) => { const o = new OBJLoader().parse(text(b)); o.traverse((m) => { if (m.isMesh) m.material = clay(m.geometry); }); return o; },
};
const Z_UP = new Set(['stl', 'ply', '3mf']);   // made for a printer, whose height is the third number
let home = () => {}, dress = () => {};

wire(async ({ bytes, kind, dark }, tell) => {
  newFile();
  const thing = await READ[kind](bytes);
  if (Z_UP.has(kind)) thing.rotation.x = -Math.PI / 2;
  thing.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(thing), size = box.getSize(new T.Vector3()), mid = box.getCenter(new T.Vector3()), r = size.length() / 2;
  if (!(r > 0) || !Number.isFinite(r)) throw new Error('empty');
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true }), canvas = renderer.domElement;
  // A browser keeps only some sixteen of these going and drops the oldest. The card then offers to show it again.
  canvas.addEventListener('webglcontextlost', () => tell({ dropped: true }));
  renderer.setPixelRatio(Math.min(2, devicePixelRatio)); document.body.append(canvas);
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(SEEN, 1, r / 100, r * 100);
  scene.environment = new T.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const sun = new T.DirectionalLight(0xffffff, 1.6); sun.position.set(3, 5, 4); scene.add(sun, thing);
  let floor = null, next = 0, told = 0, late = 0;
  // What it looks like goes out along the card's cords, so the card gets a picture of each new view, a few in a second at most.
  const view = () => {
    clearTimeout(late); late = 0;
    if (performance.now() - told < 80) { late = setTimeout(draw, 90); return; }
    told = performance.now();
    const k = Math.min(1, 1280 / Math.max(canvas.width, canvas.height));
    createImageBitmap(canvas, { resizeWidth: Math.max(1, Math.round(canvas.width * k)), resizeHeight: Math.max(1, Math.round(canvas.height * k)) }).then((b) => tell({ view: b }, [b]), () => {});
  };
  const render = () => { renderer.render(scene, camera); view(); };
  const draw = () => { next ||= requestAnimationFrame(() => { next = 0; render(); }); };
  dress = (on) => {
    if (floor) { scene.remove(floor); floor.dispose(); }
    floor = new T.GridHelper(r * 4, 20, on ? 0x55534c : 0xc9c4b8, on ? 0x3a3934 : 0xe2ded3); floor.position.set(mid.x, box.min.y, mid.z); scene.add(floor);
    scene.environmentIntensity = on ? 0.55 : 0.8; draw();
  };
  const turn = new OrbitControls(camera, canvas); turn.enableDamping = false; turn.minDistance = r / 20; turn.maxDistance = r * 40;
  turn.addEventListener('change', draw);
  home = () => {
    const far = r / Math.sin(T.MathUtils.degToRad(SEEN / 2)) / Math.min(1, camera.aspect) * 0.92;
    camera.position.copy(mid).add(new T.Vector3(0.75, 0.5, 1).normalize().multiplyScalar(far)); turn.target.copy(mid); turn.update(); draw();
  };
  // The arrow keys turn it, for someone without a mouse.
  canvas.tabIndex = 0; canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', '3D model. The arrow keys turn it, plus and minus zoom.');
  canvas.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] }[e.key], near = { '+': 0.85, '=': 0.85, '-': 1.18 }[e.key];
    if (!by && !near) return;
    e.preventDefault();
    const s = new T.Spherical().setFromVector3(camera.position.clone().sub(mid));
    if (by) { s.theta += by[0]; s.phi = Math.min(Math.PI - 0.05, Math.max(0.05, s.phi + by[1])); } else s.radius = Math.min(turn.maxDistance, Math.max(turn.minDistance, s.radius * near));
    camera.position.setFromSpherical(s).add(mid); turn.update(); draw();
  });
  let seen = false;
  const fit = () => { const w = innerWidth, h = innerHeight; if (!w || !h) return; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); if (!seen) { seen = true; home(); } render(); };
  dress(dark); fit(); new ResizeObserver(fit).observe(document.documentElement);
  const n = (v) => String(+v.toPrecision(3)), across = Z_UP.has(kind) ? [size.x, size.z, size.y] : [size.x, size.y, size.z];
  return { says: `${across.map(n).join(' × ')}${leftOut() ? ', without its largest pictures' : ''}` };
}, { home: () => home(), dark: (on) => dress(on) });
