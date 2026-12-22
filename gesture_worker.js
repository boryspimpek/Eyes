// Rozpoznawanie gestów w osobnym wątku, żeby nie blokować detekcji twarzy.
// Główna strona przysyła klatki (ImageBitmap), worker odsyła wynik.
const BASE = new URL('vendor/mediapipe', self.location.href).href;
const MODEL = new URL('models/gesture_recognizer.task', self.location.href).href;

let recognizer = null;

async function init({ delegate, numHands }) {
  const mp = await import(`${BASE}/vision_bundle.mjs`);
  const files = await mp.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
  const make = d => mp.GestureRecognizer.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL, delegate: d },
    runningMode: 'VIDEO',
    numHands
  });
  let used = delegate;
  if (delegate === 'CPU') recognizer = await make('CPU');
  else {
    try { recognizer = await make('GPU'); used = 'GPU'; }
    catch (e) { console.warn('Gesty: GPU nie działa, przechodzę na CPU', e); recognizer = await make('CPU'); used = 'CPU'; }
  }
  postMessage({ type: 'ready', delegate: used, connections: mp.GestureRecognizer.HAND_CONNECTIONS });
}

function recognize({ frame, time }) {
  const t0 = performance.now();
  try {
    const r = recognizer.recognizeForVideo(frame, time);
    // tylko zwykłe dane, żeby dało się je odesłać do strony
    postMessage({
      type: 'result',
      ms: performance.now() - t0,
      landmarks: r.landmarks.map(h => h.map(({ x, y, z }) => ({ x, y, z }))),
      gestures: r.gestures.map(g => g.map(({ categoryName, score }) => ({ categoryName, score }))),
      handedness: r.handedness.map(g => g.map(({ categoryName, score }) => ({ categoryName, score })))
    });
  } catch (e) {
    postMessage({ type: 'error', message: String(e.message || e) });
  } finally {
    frame.close();
  }
}

onmessage = ({ data }) => {
  if (data.type === 'init') init(data).catch(e => postMessage({ type: 'error', message: String(e.message || e), fatal: true }));
  else if (data.type === 'frame') recognize(data);
};
