// Silnik oczu: śledzenie twarzy, mruganie, nastroje. Wygląd rysują style z eye_styles.js.
// setFace(x, y, nx, ny, size): pozycja twarzy w obrazie kamery, 0..1 (x jak w lustrze: 0 = lewa strona ekranu),
// punkt (nx, ny), w którym oczy mają patrzeć prosto (osoba na wprost oczek, nie kamery),
// oraz size: szerokość twarzy jako ułamek szerokości obrazu (im bliżej, tym większa).
// setMood(name): nastrój z MOODS na sztywno (podgląd) albo null = automatycznie.
// nextMood(): następny nastrój z FACE_MOODS (gest ✊); działa, gdy ktoś jest przed oczami.
// Automatycznie: gdy nikogo nie widać, oczy się nudzą; gdy ktoś jest, mają nastrój wybrany przez nextMood.
import { STYLES } from './eye_styles.js';

export const MOODS = ['bored', 'angry', 'scared', 'confused'];
// kolejność nastrojów pod gestem ✊, gdy ktoś jest przed oczami (null = zwykłe oczy)
const FACE_MOODS = [null, 'angry', 'scared', 'confused'];
const MOOD_LABELS = { normal: 'Zwykłe', angry: 'Złe', scared: 'Przestraszone', confused: 'Zdziwione' };

const EDGE = 0.15;          // twarz tak blisko krawędzi obrazu = oczy w skrajnym położeniu (mniej = spokojniej)
const FOLLOW = 30;          // szybkość podążania źrenic (więcej = szybciej)
const BLINK_MS = 160;       // czas mrugnięcia
const IDLE_AFTER_MS = 2500; // po takim czasie bez twarzy oczy zaczynają się rozglądać i nudzić
const CROSS_EYE = 0.9;      // jak mocno oczy zbiegają się, gdy twarz jest blisko (0 = wcale)
const LABEL_MS = 1500;      // jak długo widać nazwę stylu / nastroju po przełączeniu
const MOOD_SPEED = 3;       // szybkość zmiany nastroju (więcej = szybciej)
const SHAKE = 0.035;        // drżenie oczu w strachu

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = (a, b) => a + Math.random() * (b - a);
const approach = (cur, target, speed, dt) => cur + (target - cur) * (1 - Math.exp(-dt * speed));

export function createEyes(canvas) {
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1;
  let visible = true;

  let styleIndex = Math.max(0, STYLES.findIndex(s => s.name === localStorage.getItem('eyesStyle')));
  let labelUntil = 0, labelText = '';

  const look = { x: 0, y: 0 };      // gdzie oczy mają patrzeć (-1..1)
  const cur = { x: 0, y: 0 };       // gdzie patrzą teraz (płynnie dochodzi do look)
  const micro = { x: 0, y: 0 };     // drobne drgnięcia oczu, jak u prawdziwych
  let nextMicro = 0;
  let lastFace = -Infinity, faceSize = 0, wasIdle = true;
  let wanderAt = 0;
  // nastroje: wagi 0..1, wszystkie zmieniają się w tym samym tempie, więc razem dają zawsze 1 albo mniej
  const mood = Object.fromEntries(MOODS.map(m => [m, 0]));
  let forcedMood = null;            // ustawiony z zewnątrz (setMood); null = automatycznie
  let faceMood = null;              // nastrój, gdy ktoś jest przed oczami (nextMood); null = zwykłe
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

  function showLabel(text) {
    labelText = text;
    labelUntil = performance.now() + LABEL_MS;
  }

  function nextStyle() {
    styleIndex = (styleIndex + 1) % STYLES.length;
    localStorage.setItem('eyesStyle', STYLES[styleIndex].name);
    applyStyle();
    showLabel(STYLES[styleIndex].label);
    blinkStart = performance.now();   // mrugnięcie maskuje podmianę wyglądu
  }

  // Gdy nikogo nie widać, nic nie zmienia (oczy się nudzą). Liczy się czas bez twarzy jak przy nudzie,
  // a nie tylko ostatnia klatka, bo pięść przy twarzy potrafi ją na chwilę zasłonić.
  function nextMood() {
    if (performance.now() - lastFace > IDLE_AFTER_MS) return false;
    forcedMood = null;
    faceMood = FACE_MOODS[(FACE_MOODS.indexOf(faceMood) + 1) % FACE_MOODS.length];
    showLabel(MOOD_LABELS[faceMood ?? 'normal']);
    return true;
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

    // nikogo nie ma: rozglądaj się co kilka sekund i nudź się
    if (idle && t > wanderAt) {
      look.x = rand(-0.7, 0.7);
      look.y = rand(-0.3, 0.4);
      wanderAt = t + rand(1500, 4000);
    }
    const want = forcedMood ?? (idle ? 'bored' : faceMood);
    for (const m of MOODS) mood[m] = approach(mood[m], m === want ? 1 : 0, MOOD_SPEED, dt);

    // drobne drgnięcia, tylko gdy patrzy na kogoś
    if (t > nextMicro) {
      const amp = seen ? 0.05 : 0;
      micro.x = rand(-amp, amp); micro.y = rand(-amp, amp);
      nextMicro = t + rand(300, 1200);
    }

    cur.x = approach(cur.x, look.x + micro.x, FOLLOW, dt);
    cur.y = approach(cur.y, look.y + micro.y, FOLLOW, dt);
    // źrenice: duże przy zaskoczeniu, małe w nudzie, złości i strachu
    const pupil = 0.35 + 0.65 * surprise - 0.15 * mood.bored - 0.2 * mood.angry - 0.35 * mood.scared;
    dilate = approach(dilate, clamp(pupil, 0, 1), 4, dt);
    cross = approach(cross, seen ? clamp((faceSize - 0.25) * CROSS_EYE, 0, 0.3) : 0, 3, dt);

    if (t > nextBlink) { blinkStart = t; nextBlink = t + rand(2000, 6000); }
    const p = (t - blinkStart) / BLINK_MS;
    const blink = p >= 0 && p < 1 ? 1 - Math.abs(p * 2 - 1) : 0;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // "oddech": całość delikatnie faluje
    const R = Math.min(W * 0.17, H * 0.28);
    const cy = H * 0.57 + Math.sin(t / 1000 * 1.7) * R * 0.025;
    const shake = SHAKE * mood.scared * Math.sin(t * 0.07);
    const common = {
      cy, R, midX: W / 2, gy: cur.y, dilate, surprise, mood, t, dpr,
      lidTop: blink, lidBot: blink
    };
    const style = STYLES[styleIndex];
    style.draw(ctx, { ...common, cx: W * 0.31, side: -1, gx: clamp(cur.x + cross + shake, -1, 1) });
    style.draw(ctx, { ...common, cx: W * 0.69, side: 1, gx: clamp(cur.x - cross + shake, -1, 1) });

    // nazwa stylu / nastroju po przełączeniu
    const left = labelUntil - t;
    if (left > 0) {
      ctx.globalAlpha = Math.min(1, left / 400);
      ctx.fillStyle = '#fff';
      ctx.font = `bold ${Math.round(R * 0.28)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(labelText, W / 2, H * 0.12);
      ctx.globalAlpha = 1;
    }
  }
  requestAnimationFrame(frame);

  return {
    setFace,
    nextStyle,
    nextMood,
    setMood(name) { forcedMood = MOODS.includes(name) ? name : null; },
    setVisible(v) { visible = v; }
  };
}
