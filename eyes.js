// Rysuje dwoje oczu na canvasie i kieruje źrenice na twarz.
// setFace(x, y, nx, ny): pozycja twarzy w obrazie kamery, 0..1 (x jak w lustrze: 0 = lewa strona ekranu),
// oraz punkt (nx, ny), w którym oczy mają patrzeć prosto (osoba na wprost oczek, nie kamery).

const EDGE = 0.15;          // twarz tak blisko krawędzi obrazu = oczy w skrajnym położeniu (mniej = spokojniej)
const FOLLOW = 12;          // szybkość podążania źrenic (więcej = szybciej)
const BLINK_MS = 160;       // czas mrugnięcia
const IDLE_AFTER_MS = 2500; // po takim czasie bez twarzy oczy zaczynają się rozglądać
const BG = '#000';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = (a, b) => a + Math.random() * (b - a);

export function createEyes(canvas) {
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1;
  let visible = true;

  const look = { x: 0, y: 0 };      // gdzie oczy mają patrzeć (-1..1)
  const cur = { x: 0, y: 0 };       // gdzie patrzą teraz (płynnie dochodzi do look)
  let lastFace = -Infinity;
  let wanderAt = 0;
  let sleepy = 0;                   // przymknięte powieki, gdy nikogo nie ma
  let blinkStart = -Infinity, nextBlink = performance.now() + rand(1500, 4000);
  let lastT = performance.now();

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

  function setFace(x, y, nx = 0.5, ny = 0.5) {
    lastFace = performance.now();
    look.x = axis(x, nx);
    look.y = axis(y, ny);
  }

  function drawEye(cx, cy, R, lid) {
    const ir = R * 0.48;                     // tęczówka
    const maxOff = R - ir - R * 0.06;
    let ox = cur.x * maxOff, oy = cur.y * maxOff;
    const len = Math.hypot(ox, oy);
    if (len > maxOff) { ox *= maxOff / len; oy *= maxOff / len; }

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = '#f2f2f2';
    ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);

    const ix = cx + ox, iy = cy + oy;
    const g = ctx.createRadialGradient(ix, iy, ir * 0.2, ix, iy, ir);
    g.addColorStop(0, '#5cf');
    g.addColorStop(1, '#147');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(ix, iy, ir, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.arc(ix, iy, ir * 0.5, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = 'rgba(255,255,255,.9)';
    ctx.beginPath(); ctx.arc(ix - ir * 0.3, iy - ir * 0.35, ir * 0.16, 0, Math.PI * 2); ctx.fill();

    // powieki: górna schodzi bardziej niż dolna, krawędź lekko wygięta
    if (lid > 0.01) {
      ctx.fillStyle = BG;
      const top = cy - R + lid * R * 1.15;
      ctx.beginPath();
      ctx.moveTo(cx - R, cy - R);
      ctx.lineTo(cx + R, cy - R);
      ctx.lineTo(cx + R, top);
      ctx.quadraticCurveTo(cx, top + R * 0.3 * lid, cx - R, top);
      ctx.fill();

      const bottom = cy + R - lid * R * 0.95;
      ctx.beginPath();
      ctx.moveTo(cx - R, cy + R);
      ctx.lineTo(cx + R, cy + R);
      ctx.lineTo(cx + R, bottom);
      ctx.quadraticCurveTo(cx, bottom - R * 0.15 * lid, cx - R, bottom);
      ctx.fill();
    }
    ctx.restore();
  }

  function frame(t) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (t - lastT) / 1000);
    lastT = t;
    if (!visible) return;

    // nikogo nie ma: rozglądaj się co kilka sekund i przymykaj oczy
    const idle = t - lastFace > IDLE_AFTER_MS;
    if (idle && t > wanderAt) {
      look.x = rand(-0.7, 0.7);
      look.y = rand(-0.3, 0.4);
      wanderAt = t + rand(1500, 4000);
    }
    sleepy += ((idle ? 0.35 : 0) - sleepy) * (1 - Math.exp(-dt * 2));

    const k = 1 - Math.exp(-dt * FOLLOW);
    cur.x += (look.x - cur.x) * k;
    cur.y += (look.y - cur.y) * k;

    if (t > nextBlink) { blinkStart = t; nextBlink = t + rand(2000, 6000); }
    const p = (t - blinkStart) / BLINK_MS;
    const blink = p >= 0 && p < 1 ? 1 - Math.abs(p * 2 - 1) : 0;
    const lid = Math.max(blink, sleepy);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, W, H);

    const R = Math.min(W * 0.19, H * 0.4);
    drawEye(W * 0.3, H * 0.5, R, lid);
    drawEye(W * 0.7, H * 0.5, R, lid);
  }
  requestAnimationFrame(frame);

  return {
    setFace,
    setVisible(v) { visible = v; }
  };
}
