// Silnik oczu: śledzenie twarzy, mruganie, nastroje. Wygląd rysują style z eye_styles.js.
// setFace(x, y, nx, ny, size): pozycja twarzy w obrazie kamery, 0..1 (x jak w lustrze: 0 = lewa strona ekranu),
// punkt (nx, ny), w którym oczy mają patrzeć prosto (osoba na wprost oczek, nie kamery),
// oraz size: szerokość twarzy jako ułamek szerokości obrazu (im bliżej, tym większa).
import { STYLES } from './eye_styles.js';

const EDGE = 0.15;          // twarz tak blisko krawędzi obrazu = oczy w skrajnym położeniu (mniej = spokojniej)
const FOLLOW = 12;          // szybkość podążania źrenic (więcej = szybciej)
const BLINK_MS = 160;       // czas mrugnięcia
const IDLE_AFTER_MS = 2500; // po takim czasie bez twarzy oczy zaczynają się rozglądać
const CROSS_EYE = 0.9;      // jak mocno oczy zbiegają się, gdy twarz jest blisko (0 = wcale)
const LABEL_MS = 1500;      // jak długo widać nazwę stylu po przełączeniu

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = (a, b) => a + Math.random() * (b - a);
const approach = (cur, target, speed, dt) => cur + (target - cur) * (1 - Math.exp(-dt * speed));

export function createEyes(canvas) {
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1;
  let visible = true;

  let styleIndex = Math.max(0, STYLES.findIndex(s => s.name === localStorage.getItem('eyesStyle')));
  let labelUntil = 0;

  const look = { x: 0, y: 0 };      // gdzie oczy mają patrzeć (-1..1)
  const cur = { x: 0, y: 0 };       // gdzie patrzą teraz (płynnie dochodzi do look)
  const micro = { x: 0, y: 0 };     // drobne drgnięcia oczu, jak u prawdziwych
  let nextMicro = 0;
  let lastFace = -Infinity, faceSize = 0, wasIdle = true;
  let wanderAt = 0;
  let sleepy = 0;                   // 0..1: przymknięte powieki, opadnięte brwi
  let surprise = 0;                 // 0..1: brwi w górę, duże źrenice (gdy ktoś się pojawi)
  let dilate = 0.35;                // 0..1: wielkość źrenicy
  let cross = 0;                    // zbieżność oczu
  let blinkStart = -Infinity, nextBlink = performance.now() + rand(1500, 4000);
  let lastT = performance.now();

  function applyStyle() {
    canvas.style.background = STYLES[styleIndex].bg;
  }
  applyStyle();

  // rozmiar bierzemy z samego canvasa (paski Chrome, obrót, pełny ekran zmieniają go w locie)
  function resize() {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;      // ukryty (tryb kamery)
    dpr = window.devicePixelRatio || 1;
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  // każda strona skalowana osobno: gdy punkt "prosto" nie jest na środku obrazu,
  // obie strony i tak dochodzą do skrajnego położenia przy krawędzi kadru
  function axis(v, neutral) {
    const d = v - neutral;
    const span = d > 0 ? (1 - EDGE) - neutral : neutral - EDGE;
    return clamp(d / Math.max(span, 0.05), -1, 1);
  }

  function setFace(x, y, nx = 0.5, ny = 0.5, size = 0) {
    lastFace = performance.now();
    look.x = axis(x, nx);
    look.y = axis(y, ny);
    faceSize = size;
  }

  function nextStyle() {
    styleIndex = (styleIndex + 1) % STYLES.length;
    localStorage.setItem('eyesStyle', STYLES[styleIndex].name);
    applyStyle();
    labelUntil = performance.now() + LABEL_MS;
    blinkStart = performance.now();   // mrugnięcie maskuje podmianę wyglądu
  }

  function frame(t) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (t - lastT) / 1000);
    lastT = t;
    if (!visible || !W) return;

    const seen = t - lastFace < 400;
    const idle = t - lastFace > IDLE_AFTER_MS;

    // ktoś się pojawił po przerwie: zaskoczenie
    if (idle) wasIdle = true;
    else if (seen && wasIdle) { surprise = 1; wasIdle = false; }
    surprise = approach(surprise, 0, 1.2, dt);

    // nikogo nie ma: rozglądaj się co kilka sekund i przymykaj oczy
    if (idle && t > wanderAt) {
      look.x = rand(-0.7, 0.7);
      look.y = rand(-0.3, 0.4);
      wanderAt = t + rand(1500, 4000);
    }
    sleepy = approach(sleepy, idle ? 1 : 0, 1.5, dt);

    // drobne drgnięcia, tylko gdy patrzy na kogoś
    if (t > nextMicro) {
      const amp = seen ? 0.05 : 0;
      micro.x = rand(-amp, amp); micro.y = rand(-amp, amp);
      nextMicro = t + rand(300, 1200);
    }

    cur.x = approach(cur.x, look.x + micro.x, FOLLOW, dt);
    cur.y = approach(cur.y, look.y + micro.y, FOLLOW, dt);
    dilate = approach(dilate, idle ? 0 : 0.35 + 0.65 * surprise, 4, dt);
    cross = approach(cross, seen ? clamp((faceSize - 0.25) * CROSS_EYE, 0, 0.3) : 0, 3, dt);

    if (t > nextBlink) { blinkStart = t; nextBlink = t + rand(2000, 6000); }
    const p = (t - blinkStart) / BLINK_MS;
    const blink = p >= 0 && p < 1 ? 1 - Math.abs(p * 2 - 1) : 0;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // "oddech": całość delikatnie faluje
    const R = Math.min(W * 0.17, H * 0.28);
    const cy = H * 0.57 + Math.sin(t / 1000 * 1.7) * R * 0.025;
    const common = {
      cy, R, gy: cur.y, dilate, surprise, sleepy, t, dpr,
      lidTop: Math.max(blink, 0.38 * sleepy),
      lidBot: Math.max(blink, 0.12 * sleepy)
    };
    const style = STYLES[styleIndex];
    style.draw(ctx, { ...common, cx: W * 0.31, side: -1, gx: clamp(cur.x + cross, -1, 1) });
    style.draw(ctx, { ...common, cx: W * 0.69, side: 1, gx: clamp(cur.x - cross, -1, 1) });

    // nazwa stylu po przełączeniu
    const left = labelUntil - t;
    if (left > 0) {
      ctx.globalAlpha = Math.min(1, left / 400);
      ctx.fillStyle = '#fff';
      ctx.font = `bold ${Math.round(R * 0.28)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(style.label, W / 2, H * 0.12);
      ctx.globalAlpha = 1;
    }
  }
  requestAnimationFrame(frame);

  return {
    setFace,
    nextStyle,
    setVisible(v) { visible = v; }
  };
}
