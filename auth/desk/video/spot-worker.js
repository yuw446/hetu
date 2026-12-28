// Finds objects in pictures, away from the page so the board stays smooth. The page sends one picture at a time and gets
// back what's in it: [{ name, score, x, y, w, h }], the box as shares of the picture. Nothing leaves this browser: the
// server sends this file with a Content-Security-Policy that lets it reach only this site, and it only reads from it.
let finder = null;

async function load(base) {
  const { ObjectDetector } = await import(`${base}/vision.mjs`);
  const model = await fetch(`${base}/model.tflite`);
  if (!model.ok) throw new Error(`the model: ${model.status}`);
  finder = await ObjectDetector.createFromOptions(
    { wasmLoaderPath: `${base}/wasm.js`, wasmBinaryPath: `${base}/wasm.wasm` },
    {
      baseOptions: { modelAssetBuffer: new Uint8Array(await model.arrayBuffer()), delegate: 'CPU' },
      runningMode: 'IMAGE',
      scoreThreshold: 0.4,
      maxResults: 12,
    },
  );
}

self.addEventListener('message', async ({ data }) => {
  try {
    if (data.load) {
      await load(data.load);
      return self.postMessage({ ready: true });
    }
    const { width, height } = data.picture;
    const found = finder.detect(data.picture).detections.map(({ boundingBox: b, categories: [c] }) => ({
      name: c.categoryName,
      score: c.score,
      x: b.originX / width,
      y: b.originY / height,
      w: b.width / width,
      h: b.height / height,
    }));
    data.picture.close();
    self.postMessage({ found });
  } catch (e) {
    self.postMessage({ failed: String(e?.message || e) });
  }
});
