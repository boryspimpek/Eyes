// Style oczu wzorowane na docs/eye-designs.jpeg, nastroje na pozostałych obrazkach z docs/
// (znudzone, złe, przestraszone, zdziwione, śpiące: docs/eye-sleeping.jpeg). Każdy styl rysuje jedno oko (z brwią / dodatkami)
// na podstawie stanu z eyes.js.
//
// e = { cx, cy, R,            środek i wielkość oka
//       side,                 -1 = lewe oko na ekranie, 1 = prawe
//       midX,                 x środka między oczami (na ekranie)
//       gx, gy,               kierunek patrzenia -1..1 (na ekranie)
//       lidTop, lidBot,       mrugnięcie: 0 = otwarte, 1 = zamknięte
//       dilate,               źrenica 0 = wąska .. 1 = szeroka (zaskoczenie)
//       surprise,             0..1: ktoś się właśnie pojawił
//       mood,                 { bored, angry, scared, confused, sleep }: wagi nastrojów 0..1
//       t, dpr }
//
// Rysujemy w układzie oka: (0, 0) = środek, 1 = połowa szerokości oka, u > 0 = na zewnątrz (do skroni),
// v > 0 = w dół. Lewe oko jest więc lustrzanym odbiciem prawego. Światło pada z lewej góry ekranu
// dla obu oczu naraz, dlatego odblaski rysujemy w kierunkach ekranu (flip()).

const TAU = Math.PI * 2;
// tło jak na obrazku: grafitowo-niebieskie, jaśniejsze na środku
const BG = 'radial-gradient(ellipse at 50% 50%, #34495e 0%, #25364a 50%, #0e1621 100%)';

// --- wspólne narzędzia ---

const lerp = (a, b, k) => a + (b - a) * k;
const mix = (p, q, k) => [lerp(p[0], q[0], k), lerp(p[1], q[1], k)];
const clamp01 = v => Math.min(1, Math.max(0, v));
const ramp = (s, a, b) => clamp01((s - a) / (b - a));   // 0 przed a, 1 za b
const hump = s => Math.sin(Math.PI * clamp01(s));        // 0 na końcach, 1 w środku

// krzywa Béziera 3. stopnia jako łamana z n + 1 punktów
function bezier(p0, p1, p2, p3, n = 32) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, s = 1 - t;
    const a = s * s * s, b = 3 * s * s * t, c = 3 * s * t * t, d = t * t * t;
    pts.push([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]]);
  }
  return pts;
}
// krzywa 2. stopnia (c = punkt kontrolny)
const curve = (p0, c, p2, n = 24) => bezier(p0, mix(p0, c, 2 / 3), mix(p2, c, 2 / 3), p2, n);
const shift = (pts, dx, dy) => pts.map(([x, y]) => [x + dx, y + dy]);

function polygon(pts) {
  const p = new Path2D();
  pts.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y));
  p.closePath();
  return p;
}

// pas wzdłuż łamanej, między odsunięciami a(s) i b(s) od niej (s = 0..1 wzdłuż łamanej);
// odsunięcie dodatnie = w lewo patrząc w kierunku łamanej
function strip(ctx, pts, a, b) {
  const n = pts.length, A = [], B = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i], q0 = pts[Math.max(0, i - 1)], q1 = pts[Math.min(n - 1, i + 1)];
    let tx = q1[0] - q0[0], ty = q1[1] - q0[1];
    const len = Math.hypot(tx, ty) || 1;
    tx /= len; ty /= len;
    const s = i / (n - 1), da = a(s), db = b(s);
    A.push([p[0] + ty * da, p[1] - tx * da]);
    B.push([p[0] + ty * db, p[1] - tx * db]);
  }
  ctx.fill(polygon(A.concat(B.reverse())));
}
// pociągnięcie pędzlem o zmiennej grubości w(s)
const brush = (ctx, pts, w) => strip(ctx, pts, s => w(s) / 2, s => -w(s) / 2);

function ellipse(ctx, x, y, rx, ry, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
}

// czteroramienna gwiazdka-odblask
function sparkle(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
  ctx.fill();
}

// wejście w układ oka (jednostka = unit pikseli); kończyć ctx.restore()
function enter(ctx, e, unit) {
  ctx.save();
  ctx.translate(e.cx, e.cy);
  ctx.scale(e.side * unit, unit);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
}
// w układzie oka: przejście na kierunki ekranu (x w prawo) w punkcie (x, y), ze spłaszczeniem (sx, sy)
function flip(ctx, e, x, y, sx = 1, sy = 1) {
  ctx.translate(x, y);
  ctx.scale(e.side * sx, sy);
}

// gdzie jest tęczówka (w układzie oka): kierunek patrzenia w elipsie (mx, my)
// + spłaszczenie przy patrzeniu w bok (efekt kuli)
function gaze(e, mx, my) {
  let x = e.side * e.gx * mx, y = e.gy * my;
  const k = Math.hypot(x / mx, y / my);
  if (k > 1) { x /= k; y /= k; }
  return { x, y, sx: 1 - 0.2 * Math.abs(x / mx), sy: 1 - 0.12 * Math.abs(y / my) };
}

// kropla (łza, pot): czubek u góry, (x, y) = środek okrągłego dołu
function drop(ctx, x, y, r) {
  const p = new Path2D();
  p.moveTo(x, y - 2.3 * r);
  p.bezierCurveTo(x + 0.25 * r, y - 1.4 * r, x + r, y - 0.8 * r, x + r, y);
  p.arc(x, y, r, 0, Math.PI);
  p.bezierCurveTo(x - r, y - 0.8 * r, x - 0.25 * r, y - 1.4 * r, x, y - 2.3 * r);
  ctx.fillStyle = '#a9dcf2';
  ctx.fill(p);
  ctx.strokeStyle = '#4f8fb8'; ctx.lineWidth = 0.22 * r;
  ctx.stroke(p);
  ctx.fillStyle = '#fff';
  ellipse(ctx, x - 0.35 * r, y - 0.1 * r, 0.22 * r, 0.32 * r, 0.3); ctx.fill();
}

// znak zapytania (pędzlem, bez czcionek), zawsze w kierunkach ekranu; (x, y) = środek, h = wysokość
function question(ctx, e, x, y, h, fill, outline) {
  const hook = bezier([-0.26, -0.2], [-0.26, -0.58], [0.31, -0.6], [0.29, -0.23], 16)
    .concat(bezier([0.29, -0.23], [0.27, -0.03], [0, -0.05], [0, 0.15], 12).slice(1));
  ctx.save();
  flip(ctx, e, x, y, h, h);
  const line = (lw, color) => {
    ctx.strokeStyle = color; ctx.lineWidth = lw;
    ctx.beginPath();
    hook.forEach(([px, py], i) => i ? ctx.lineTo(px, py) : ctx.moveTo(px, py));
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(0, 0.38, lw * 0.6, 0, TAU); ctx.fill();
  };
  if (outline) line(0.27, outline);
  line(0.15, fill);
  ctx.restore();
}

// krótka kreska-łuk (napięcie, drżenie, zmarszczki): krzywa 2. stopnia, najgrubsza w środku
const mark = (ctx, p0, c, p2, w) => brush(ctx, curve(p0, c, p2, 12), s => w * hump(s) ** 0.7);

// kolor bazowy przesuwany kolejno w stronę innych: mixColor('#000000', ['#ffffff', 0.5], ...)
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
function mixColor(base, ...steps) {
  let c = rgb(base);
  for (const [to, k] of steps) c = c.map((v, i) => lerp(v, rgb(to)[i], k));
  return `rgb(${c.map(Math.round).join(',')})`;
}

// --- nastroje ---
// Każdy nastrój to wariant tych samych liczb (punkty brwi, linie powiek, wielkość tęczówki...).
// Rysujemy mieszankę: baza + Σ waga * (wariant - baza), więc przejścia między nastrojami są płynne.
// Zdziwienie jest asymetryczne (lewe oko szeroko otwarte, prawe zmrużone, nad nim "?"), dlatego
// dla pojedynczego oka rozbijamy je na dwie wagi: wide i squint.
function moodsOf(e) {
  const m = e.mood || {}, c = m.confused || 0;
  return { bored: m.bored || 0, angry: m.angry || 0, scared: m.scared || 0, wide: e.side < 0 ? c : 0, squint: e.side > 0 ? c : 0, sleep: m.sleep || 0 };
}
// liczba, punkt albo lista punktów; warianty = { base, bored: ..., angry: ... } (brak = jak base)
const nudge = (out, base, v, k) => typeof out === 'number' ? out + k * (v - base) : out.map((o, i) => nudge(o, base[i], v[i], k));
function blend(w, table) {
  let out = table.base;
  for (const k in table) if (w[k]) out = nudge(out, table.base, table[k], w[k]);
  return out;
}

// y łamanej (rosnącej w x) w punkcie x
function yAt(pts, x) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    if (x <= x1) { const [x0, y0] = pts[i - 1]; return y0 + (y1 - y0) * (x - x0) / (x1 - x0 || 1); }
  }
  return pts[pts.length - 1][1];
}
// linia powieki w układzie oka przez punkty (-1, a), (0, b), (1, c): od nosa przez środek do skroni
const lidLine = (a, b, c) => u => b + (c - a) / 2 * u + ((a + c) / 2 - b) * u * u;

// Powieki: górna i dolna krawędź oka (łamane od wewnętrznego do zewnętrznego kącika) zjeżdżają
// do linii między nimi (meet: 0 = przy górnej krawędzi, 1 = przy dolnej). Kreska rzęs i obwódka
// rysowane wzdłuż tych krawędzi same idą za powiekami.
function closeLids(shape, lt, lb, meet) {
  const mid = shape.top.map((p, i) => mix(p, shape.bot[i], meet));
  return {
    top: shape.top.map((p, i) => mix(p, mid[i], lt)),
    bot: shape.bot.map((p, i) => mix(p, mid[i], lb))
  };
}
const lidEdges = (shape, e, meet) => closeLids(shape, e.lidTop, e.lidBot, meet);
const opening = ed => polygon(ed.top.concat(ed.bot.slice().reverse()));

// Kształt oka w nastroju. Każdy nastrój może mieć proste powieki (top / bot: linie, ponad / poniżej
// których oka nie widać), uniesienie górnej powieki (lift: o ile w górę, zależnie od u)
// albo przymknięcie (close: [górna, dolna] jak przy mrugnięciu);
// wynik to mieszanka tak zmienionych kształtów, ważona nastrojami.
function moodShape(shape, w, cuts, meet) {
  let top = shape.top, bot = shape.bot;
  for (const k in cuts) {
    if (!w[k]) continue;
    const { top: lt, bot: lb, lift, close } = cuts[k];
    let b = shape.bot.map(([x, y]) => [x, lb ? Math.min(y, lb(x)) : y]);
    let t = shape.top.map(([x, y]) => [x, y - (lift ? lift(x) : 0)]);
    t = t.map(([x, y]) => [x, Math.min(lt ? Math.max(y, lt(x)) : y, yAt(b, x))]);
    if (close) ({ top: t, bot: b } = closeLids({ top: t, bot: b }, close[0], close[1], meet));
    top = nudge(top, shape.top, t, w[k]);
    bot = nudge(bot, shape.bot, b, w[k]);
  }
  return { top, bot };
}

// --- 01. ANIME: gruba kreska rzęs z "ogonkami", tęczówka ciemna u góry i jasna u dołu, cienka długa brew ---

const ANIME = {
  top: bezier([-1, -0.02], [-1, -1.28], [1, -1.3], [1, 0.06]),
  bot: bezier([-1, -0.02], [-1, 1.3], [1, 1.3], [1, 0.06])
};
// Powieki w nastrojach (zmierzone na obrazkach z docs/, w jednostkach oka):
// znudzone = płaska powieka nisko i spłaszczony dół, złe = góra opada ku nosowi, dół podniesiony
// (oko zwęża się do środka), przestraszone = góra uniesiona łukiem, zmrużone = płasko z góry,
// dół płaski i podnosi się przy skroni
const ANIME_CUTS = {
  bored: { top: lidLine(-0.22, -0.3, -0.2), bot: u => 0.85 - 0.2 * u * u - 0.4 * u ** 4 },
  angry: { top: lidLine(-0.05, -0.76, -0.7), bot: u => 0.82 - 0.2 * u * u - 0.45 * u ** 4 },
  scared: { lift: u => 0.27 * Math.max(0, 1 - (Math.abs(u) / 0.85) ** 4) },
  squint: { top: lidLine(-0.12, -0.54, -0.24), bot: u => 0.64 - 0.1 * u * u - (u > 0.3 ? 0.55 * (u - 0.3) ** 2 : 0) },
  sleep: { close: [1, 1] }   // zamknięte jak przy mrugnięciu: kreska wygięta w dół, nisko
};
// brew: krzywa 3. stopnia od zewnętrznego końca (cienkiego) do wewnętrznego (grubego)
const ANIME_BROW = {
  base: [[1.42, -1.58], [0.673, -2.327], [-0.133, -2.467], [-1.0, -2.0]],
  bored: [[1.45, -1.5], [0.75, -1.9], [-0.2, -2.05], [-0.92, -1.88]],         // płaska, niska
  angry: [[1.25, -1.92], [0.55, -2.1], [-0.75, -0.6], [-1.5, -0.6]],        // płasko, ostro w dół, płasko przy nosie
  scared: [[1.42, -1.62], [0.6, -2.24], [-0.8, -1.96], [-1.15, -2.55]],       // płaska, koniec zadarty w górę
  wide: [[1.42, -1.68], [0.673, -2.427], [-0.133, -2.567], [-1.0, -2.1]],    // jak zwykła, trochę wyżej
  squint: [[1.42, -1.44], [0.8, -1.72], [-0.45, -1.25], [-1.08, -1.5]],       // nisko, z falką
  sleep: [[1.42, -1.42], [0.673, -2.18], [-0.133, -2.3], [-1.0, -1.86]]       // jak zwykła, rozluźniona niżej
};
// koniec brwi przy nosie: o ile chudnie (w złości ostry szpic, w strachu gruby)
const ANIME_BROW_END = { base: 0.09, angry: 0.19, scared: 0.03 };
// tęczówka [szerokość, wysokość]: w strachu mała i okrągła, w nudzie i przy zmrużeniu trochę mniejsza
const ANIME_IRIS = { base: [1, 1], bored: [0.99, 0.85], angry: [0.96, 0.92], scared: [0.82, 0.77], squint: [0.9, 0.9] };
// fałda powieki nad wewnętrzną połową oka; przy opuszczonej powiece schodzi niżej
const ANIME_CREASE = {
  base: [[-0.02, -1.38], [-0.62, -1.56], [-1.0, -1.04]],
  bored: [[0.15, -0.72], [-0.4, -0.86], [-0.95, -0.68]],
  scared: [[-0.02, -1.5], [-0.62, -1.68], [-1.0, -1.16]],
  squint: [[0.05, -0.92], [-0.4, -1.04], [-0.85, -0.9]],
  sleep: [[-0.2, -0.62], [-0.62, -0.78], [-0.95, -0.4]]   // krótki łuk nad wewnętrzną połową zamkniętego oka
};

const anime = {
  name: 'anime', label: 'Anime', bg: BG, zzz: '#a9d2ff',
  draw(ctx, e) {
    const ink = '#05070d';
    const w = moodsOf(e);
    enter(ctx, e, e.R * 0.76);
    const ed = lidEdges(moodShape(ANIME, w, ANIME_CUTS, 0.62), e, 0.62);
    const n = ed.top.length - 1;
    const g = gaze(e, 0.38, 0.2);
    g.x -= 0.1 + 0.08 * w.squint;   // w spoczynku tęczówki lekko bliżej nosa, jak na obrazku
    // wielkość tęczówki w nastroju (razem z odblaskami)
    const [ikx, iky] = blend(w, ANIME_IRIS);
    g.sx *= ikx; g.sy *= iky;
    g.y -= 0.08 * w.scared;   // w strachu tęczówka trochę wyżej, nad nią więcej białka

    ctx.save();
    ctx.clip(opening(ed));
    // białko z twardym cieniem pod rzęsami i przy zewnętrznym kąciku
    ctx.fillStyle = '#b3b8cc';
    ctx.fillRect(-1.2, -1.2, 2.4, 2.4);
    ctx.fillStyle = '#eef2f6';
    // (uniesiona w strachu powieka odsłania więcej białka, więc jasna część też rośnie)
    ellipse(ctx, -0.1, 0.14 - 0.14 * w.scared, 0.95, 0.93 + 0.12 * w.scared); ctx.fill();

    // tęczówka: duży pionowy owal, granatowy u góry, błękitny u dołu
    const irx = 0.63, iry = 0.9;
    ctx.save();
    flip(ctx, e, g.x, g.y, g.sx, g.sy);
    const ig = ctx.createLinearGradient(0, -iry, 0, iry);
    ig.addColorStop(0, '#0a2149'); ig.addColorStop(0.42, '#0f2e60'); ig.addColorStop(0.6, '#2458a8');
    ig.addColorStop(0.82, '#3689d4'); ig.addColorStop(1, '#2d70bb');
    ctx.fillStyle = ig;
    ellipse(ctx, 0, 0, irx, iry); ctx.fill();
    ctx.save();
    ctx.clip();
    const gl = ctx.createRadialGradient(0.15, 0.55, 0, 0.15, 0.55, 0.5);
    gl.addColorStop(0, 'rgba(150,230,255,0.95)'); gl.addColorStop(0.55, 'rgba(100,200,250,0.5)'); gl.addColorStop(1, 'rgba(80,170,240,0)');
    ctx.fillStyle = gl;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
    ctx.lineWidth = 0.06; ctx.strokeStyle = '#061638';
    ellipse(ctx, 0, 0, irx - 0.03, iry - 0.03); ctx.stroke();
    ctx.fillStyle = '#0a1c40';
    ellipse(ctx, 0, -0.06, 0.21 + 0.22 * e.dilate, 0.33 + 0.22 * e.dilate); ctx.fill();
    ctx.restore();

    // cień górnej powieki na oku
    ctx.fillStyle = 'rgba(25,35,85,0.28)';
    strip(ctx, ed.top, () => 0.02, s => -0.2 * hump(s) ** 0.6);

    // odblaski: duży owal, mały owal, trzy kreseczki
    ctx.save();
    flip(ctx, e, g.x, g.y, g.sx, g.sy);
    ctx.fillStyle = '#fff';
    ellipse(ctx, -0.29, -0.42 + 0.27 * w.bored, 0.25, 0.19, -0.5); ctx.fill();   // w nudzie tuż pod powieką
    ctx.globalAlpha = 0.92;
    ellipse(ctx, 0.36, 0.5, 0.09, 0.13, -0.6); ctx.fill();
    ctx.fillStyle = '#c4f1ff';
    for (const [x, y] of [[-0.43, 0.16], [-0.4, 0.27], [-0.35, 0.37]]) { ellipse(ctx, x, y, 0.06, 0.022, 0.3); ctx.fill(); }
    ctx.restore();
    ctx.restore();

    // gruba kreska rzęs: idzie za górną powieką i schodzi po zewnętrznym boku oka
    const N = ed.bot.length;
    const lash = ed.top.concat(ed.bot.slice(N - 7, N - 1).reverse());
    const k = n / (lash.length - 1);
    ctx.fillStyle = ink;
    const lashW = 1 + 0.5 * w.sleep;   // we śnie kreska rzęs grubsza, jak na obrazku
    strip(ctx, lash, () => -0.015, s => {
      if (s > k) return 0.14 * (1 - (s - k) / (1 - k)) ** 1.2;
      const q = s / k;
      return lashW * (0.2 + 0.07 * ramp(q, 0.5, 0.8) - 0.13 * ramp(q, 0.85, 1)) * ramp(q, 0.08, 0.3);
    });

    // rzęsy-"ogonki" w zewnętrznym kąciku (q = miejsce na krawędzi powieki, off = odsunięcie od niej)
    const at = (q, off) => {
      const i = Math.round(q * n), p = ed.top[i], a = ed.top[Math.max(0, i - 1)], b = ed.top[Math.min(n, i + 1)];
      const tx = b[0] - a[0], ty = b[1] - a[1], len = Math.hypot(tx, ty) || 1;
      return [p[0] + ty / len * off, p[1] - tx / len * off];
    };
    for (const [q, off, dx, dy, w] of [[0.8, 0.18, 0.4, -0.16, 0.1], [0.95, 0.1, 0.62, -0.1, 0.11]]) {
      const b = at(q, off);
      brush(ctx, curve(b, [b[0] + dx * 0.5, b[1] + dy * 0.2 + 0.04], [b[0] + dx, b[1] + dy], 12), s => w * (1 - s) ** 0.8);
    }

    // cienka dolna kreska
    brush(ctx, ed.bot.slice(Math.round(n * 0.25), Math.round(n * 0.88) + 1), s => 0.065 * hump(s) ** 0.7);

    // śpiące: dolne rzęsy w dół i na zewnątrz w zewnętrznej połowie, cienka fałda tuż nad kreską przy nosie
    if (w.sleep) {
      ctx.globalAlpha = w.sleep;
      for (const [q, dx, dy, lw] of [[0.55, 0.08, 0.2, 0.07], [0.7, 0.16, 0.22, 0.08], [0.84, 0.27, 0.18, 0.085]]) {
        const b = at(q, -0.12);
        brush(ctx, curve(b, [b[0] + dx * 0.3, b[1] + dy * 0.6], [b[0] + dx, b[1] + dy], 10), s => lw * (1 - s) ** 0.8);
      }
      brush(ctx, shift(ed.top.slice(Math.round(n * 0.12), Math.round(n * 0.45) + 1), 0, -0.17), s => 0.045 * hump(s) ** 0.7);
      ctx.globalAlpha = 1;
    }

    // fałda powieki nad wewnętrzną połową oka (z delikatnym cieniem); w złości chowa się pod brwią
    const raise = 0.22 * e.surprise - 0.08 * e.gy;
    const crease = shift(curve(...blend(w, ANIME_CREASE)), 0, -0.3 * raise);
    ctx.globalAlpha = 1 - w.angry;
    ctx.fillStyle = 'rgba(5,12,22,0.25)';
    strip(ctx, crease, () => 0, s => 0.12 * hump(s));
    ctx.fillStyle = ink;
    brush(ctx, crease, s => 0.05 * hump(s) ** 0.6);
    // znudzone: druga, wyższa fałda nad ciężką powieką
    ctx.globalAlpha = w.bored;
    if (w.bored) brush(ctx, curve([-0.22, -1.16], [-0.75, -1.3], [-1.22, -1.08]), s => 0.04 * hump(s) ** 0.6);
    // złe: fałda ściągnięta pod brew
    ctx.globalAlpha = w.angry;
    if (w.angry) brush(ctx, curve([0.32, -1.25], [0.0, -1.24], [-0.4, -1.06]), s => 0.035 * hump(s) ** 0.6);
    ctx.globalAlpha = 1;

    // brew: cienka, długa, zwężająca się ku skroni; w złości grubsza i z ostrym końcem
    const [bo, b1, b2, bi] = blend(w, ANIME_BROW);
    const lift = -raise - 0.1 * e.surprise;
    const brow = bezier([bo[0], bo[1] - 0.6 * raise], [b1[0], b1[1] + lift], [b2[0], b2[1] + lift], [bi[0], bi[1] - raise]);
    const bw = 1 + 0.3 * w.angry + 0.1 * w.squint + 0.12 * w.scared;
    const drop_ = blend(w, ANIME_BROW_END);
    brush(ctx, brow, s => bw * (s < 0.7 ? 0.19 * (s / 0.7) ** 0.7 : 0.19 - drop_ * ((s - 0.7) / 0.3) ** 2));
    const end = brow[brow.length - 1];
    ctx.beginPath(); ctx.arc(end[0], end[1], Math.max(0, 0.19 - drop_) / 2 * bw, 0, TAU); ctx.fill();

    // dodatki nastrojów
    if (w.angry) {   // zmarszczka między brwiami
      ctx.globalAlpha = w.angry;
      mark(ctx, [-1.5, -1.06], [-1.63, -0.8], [-1.46, -0.53], 0.05);
    }
    if (w.scared) {
      ctx.globalAlpha = w.scared;
      mark(ctx, [-1.33, -2.74], [-1.45, -2.5], [-1.36, -2.27], 0.045);   // drżenie przy brwi
      mark(ctx, [-1.47, -2.64], [-1.56, -2.46], [-1.5, -2.3], 0.035);
      mark(ctx, [-0.38, 1.1], [-0.6, 1.14], [-0.82, 1.03], 0.035);         // kreski pod okiem
      mark(ctx, [-0.5, 1.22], [-0.68, 1.24], [-0.86, 1.15], 0.03);
      if (e.side < 0) drop(ctx, 1.16, 1.22, 0.075);                         // łza
    }
    if (w.squint) {
      ctx.globalAlpha = w.squint;
      ctx.fillStyle = ink;
      mark(ctx, [-1.32, -1.72], [-1.47, -1.45], [-1.36, -1.2], 0.045);
      question(ctx, e, 0.64, -2.56 + 0.04 * Math.sin(e.t / 400), 1.0, '#8fb3cc');
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
};

// --- 03. TOON: wysoka jajowata gałka podcięta łukiem dolnej powieki, bursztynowe tęczówki, grube brwi-półksiężyce ---

// punkt na obrysie gałki dla kąta a (-π/2 = góra, 0 = bok zewnętrzny, π/2 = dół, π = bok wewnętrzny):
// wysoka elipsa, odrobinę szersza u dołu i przesunięta do nosa (zmierzone na obrazkach z docs/)
function toonEgg(a) {
  const s = Math.sin(a), c = Math.cos(a);
  return [0.98 * c * (1 + 0.03 * s) - 0.025, 1.31 * s];
}
const TOON_BALL = polygon(Array.from({ length: 96 }, (_, i) => toonEgg(-Math.PI + (i / 96) * TAU)));
// grubsza część obrysu: od zewnętrznego boku po czubek
const TOON_RIM = Array.from({ length: 25 }, (_, i) => toonEgg(-0.1 - (i / 24) * 1.55));
// powieki: krzywe [wewnętrzny koniec, punkt kontrolny, zewnętrzny koniec]
const TOON_LID_UP = {   // górna otwarta: nad okiem
  base: [[-1.3, -1.7], [0, -1.6], [1.3, -1.7]],
  bored: [[-1.2, -0.08], [0.025, -0.345], [1.25, 0.31]], // ciężka powieka do połowy: łuk, przy skroni opada
  angry: [[-1.15, -0.42], [0.1, -1.37], [1.2, -1.6]],   // skośnie, schowana pod dolną krawędzią brwi
  squint: [[-1.15, -0.05], [0, -0.05], [1.15, 0.04]],
  sleep: [[-1.25, 0.5], [0, 1.4], [1.25, 0.42]]         // zamknięta, kreska nisko i mocno wygięta
};
const TOON_LID_LOW = {  // dolna otwarta: łuk wygięty w górę, wychodzi poza oko
  base: [[-0.55, 1.45], [0.29, 0.95], [1.12, 0.93]],
  // w nastrojach zjeżdża pod gałkę (cała gałka widoczna) i zostaje z niej cienka kreska "worka"
  bored: [[-0.8, 1.32], [-0.15, 1.78], [0.45, 1.6]],
  angry: [[-0.9, 1.55], [0.1, 1.62], [1.0, 1.5]],
  scared: [[-0.6, 1.62], [0.1, 1.78], [0.75, 1.55]],
  wide: [[-0.9, 1.55], [0.1, 1.62], [1.0, 1.5]],
  squint: [[-1.1, 0.8], [0, 0.66], [1.1, 0.62]],
  sleep: [[-1.25, 0.5], [0, 1.4], [1.25, 0.42]]
};
const TOON_LOW_W = { base: 0.11, bored: 0.045, angry: 0, scared: 0.045, wide: 0, squint: 0.1, sleep: 0.13 };
const TOON_MEET = [[-1.3, 0.5], [0, 0.78], [1.3, 0.45]];          // tu się spotykają przy zamknięciu
const lidCurve = (a, b, k) => curve(mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k), 20);
// brew: krzywa 3. stopnia od zewnętrznego końca (cienkiego) do wewnętrznego (grubego); zmierzone na obrazkach
const TOON_BROW = {
  base: [[1.08, -1.3], [0.56, -2.03], [0.0, -2.25], [-0.6, -2.0]],     // łuk
  bored: [[1.17, -1.2], [0.75, -1.75], [-0.3, -1.8], [-0.7, -2.04]],    // skośnie w górę ku nosowi
  angry: [[1.15, -1.22], [0.55, -2.1], [-0.5, -0.6], [-1.02, -0.58]],   // łuk przy skroni, ostro w dół do nosa
  scared: [[1.08, -1.22], [0.6, -1.83], [-0.3, -1.85], [-0.72, -2.16]], // skośnie w górę ku nosowi
  wide: [[1.06, -1.52], [0.56, -2.24], [0.0, -2.46], [-0.6, -2.21]],    // zwykła, wyżej
  squint: [[1.15, -0.62], [0.6, -1.2], [-0.4, -0.8], [-1.03, -1.22]]    // nisko, skośnie, koniec przy skroni w dół
};
// grubość brwi [największa, na końcu przy nosie, w którym miejscu długości jest największa]
const TOON_BROW_W = {
  base: [0.34, 0.28, 0.55], bored: [0.34, 0.37, 0.55], angry: [0.44, 0.22, 0.4], scared: [0.26, 0.34, 0.55], squint: [0.31, 0.33, 0.55]
};
const TOON_IRIS = { base: 1, bored: 0.92, angry: 0.97, scared: 0.6 };

const toon = {
  name: 'toon', label: 'Toon', bg: BG, zzz: '#ffc84d',
  draw(ctx, e) {
    const ink = '#06070b';
    const w = moodsOf(e);
    const unit = e.R * 0.82;
    enter(ctx, e, unit);
    const up = lidCurve(blend(w, TOON_LID_UP), TOON_MEET, e.lidTop);
    const low = lidCurve(blend(w, TOON_LID_LOW), TOON_MEET, e.lidBot);
    const first = low[0], last = low[low.length - 1];
    const above = polygon([[first[0] - 2, first[1]], ...low, [last[0] + 2, last[1]], [3, -3], [-3, -3]]);
    // obszar pod górną powieką (end = 3) albo nad nią (end = -3)
    const lidTo = end => polygon([[up[0][0] - 2, up[0][1]], ...up, [up[20][0] + 2, up[20][1]], [3, end], [-3, end]]);
    // złe i zmrużone: nad powieką nie ma kopuły powieki ani obrysu, tylko tło (górą oka jest kreska powieki pod brwią)
    const hide = w.squint + w.angry;

    // złość: czerwona poświata między brwiami; każde oko maluje swoją połowę, żeby się nie dublowały
    if (w.angry && e.midX !== undefined) {
      const mu = (e.midX - e.cx) / (e.side * unit);
      ctx.save();
      ctx.beginPath(); ctx.rect(mu, -4, 6, 8); ctx.clip();
      const gl = ctx.createRadialGradient(mu, -0.9, 0, mu, -0.9, 1.6);
      gl.addColorStop(0, `rgba(235,75,80,${0.5 * w.angry})`);
      gl.addColorStop(0.45, `rgba(235,75,80,${0.24 * w.angry})`);
      gl.addColorStop(1, 'rgba(235,75,80,0)');
      ctx.fillStyle = gl;
      ctx.fillRect(mu, -2.6, 1.7, 3.4);
      ctx.restore();
    }

    ctx.save();
    ctx.clip(above);
    ctx.save();
    ctx.clip(TOON_BALL);
    ctx.save();
    ctx.clip(lidTo(3));   // białko i tęczówka tylko pod górną powieką
    // białko z cieniem u góry i od zewnątrz
    ctx.fillStyle = '#b9c1cd';
    ctx.fillRect(-1.5, -1.5, 3, 3.2);
    ctx.save();
    ctx.translate(-0.08, 0.17); ctx.scale(0.97, 0.97);
    ctx.fillStyle = '#f4f7fa';
    ctx.fill(TOON_BALL);
    ctx.restore();

    // tęczówka: pionowy owal, ciemniejszy u góry, złoty u dołu
    const g = gaze(e, 0.42, 0.42);
    const irx = 0.52, iry = 0.76, ik = blend(w, TOON_IRIS);
    ctx.save();
    // w spoczynku tęczówki bliżej nosa i trochę niżej, jak na obrazkach; w strachu jeszcze bliżej
    // (w znudzeniu tęczówka podjeżdża pod powiekę); że w spoczynku stoi przy nosie, w stronę nosa
    // ma mniej miejsca: tam rusza się mniej, w stronę skroni więcej, żeby nie chowała się za brzegiem gałki
    const gx = g.x > 0 ? 1.3 * g.x : 0.6 * g.x;
    flip(ctx, e, gx - 0.3 - 0.1 * w.scared, g.y + 0.17 - 0.22 * w.bored, g.sx * ik, g.sy * ik);
    const ig = ctx.createLinearGradient(0, -iry, 0, iry);
    ig.addColorStop(0, '#a5561a'); ig.addColorStop(0.4, '#cd8628'); ig.addColorStop(0.72, '#f3bb3d'); ig.addColorStop(1, '#fcd35c');
    ctx.fillStyle = ig;
    ellipse(ctx, 0, 0, irx, iry); ctx.fill();
    ctx.lineWidth = 0.07; ctx.strokeStyle = '#5a320f';
    ellipse(ctx, 0, 0, irx - 0.035, iry - 0.035); ctx.stroke();
    ctx.fillStyle = '#040404';
    ellipse(ctx, 0, 0, 0.2 + 0.23 * e.dilate, 0.38 + 0.28 * e.dilate); ctx.fill();
    ctx.fillStyle = '#fff';
    ellipse(ctx, -0.17, -0.3, 0.14, 0.14); ctx.fill();
    ellipse(ctx, 0.23, 0.39, 0.075, 0.075); ctx.fill();
    if (w.scared) {   // drżenie: kreski po bokach tęczówki
      ctx.globalAlpha = w.scared;
      ctx.fillStyle = ink;
      for (const s of [-1, 1]) mark(ctx, [s * (irx + 0.17), -0.36], [s * (irx + 0.32), 0], [s * (irx + 0.17), 0.36], 0.06);
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    if (up[10][1] > -1.6) {   // cień pod krawędzią powieki
      ctx.fillStyle = `rgba(25,35,85,${0.25 + 0.12 * w.bored})`;
      strip(ctx, up, () => 0, s => -0.18 * hump(s));
    }
    ctx.restore();

    // górna powieka: w kolorze twarzy (w znudzeniu pomarańczowa); otwarta jest nad gałką i jej nie widać
    if (up[10][1] > -1.6 && hide < 0.999) {
      const lid = polygon([...up, [1.5, -2], [-1.5, -2]]);
      const lg = ctx.createLinearGradient(0, -1.4, 0, up[10][1]);
      lg.addColorStop(0, mixColor('#2b3e52', ['#c88a44', w.bored]));
      lg.addColorStop(1, mixColor('#3a5068', ['#d59a52', w.bored]));
      ctx.fillStyle = lg;
      ctx.globalAlpha = (1 - hide) * (1 - w.sleep);   // we śnie przez zamkniętą powiekę widać tło
      ctx.fill(lid);
      ctx.globalAlpha = 1;
      if (w.bored) {
        // światłocień wypukłej powieki: ciemniejsze brzegi, jasny pas bliżej skroni z wyraźną
        // krawędzią od strony nosa (jak na obrazku), fałda przy nosie
        ctx.save();
        ctx.globalAlpha = w.bored;
        ctx.clip(lid);
        const sh = ctx.createRadialGradient(0.1, -0.7, 0.1, 0.1, -0.55, 1.3);
        sh.addColorStop(0, 'rgba(255,215,150,0.12)'); sh.addColorStop(0.55, 'rgba(255,215,150,0)'); sh.addColorStop(1, 'rgba(120,60,15,0.5)');
        ctx.fillStyle = sh;
        ctx.fillRect(-1.5, -1.5, 3, 3);
        ctx.save();
        ctx.translate(0.2, -0.55); ctx.scale(0.42, 1.05);
        const hl = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        hl.addColorStop(0, 'rgba(255,232,175,0.34)'); hl.addColorStop(0.82, 'rgba(255,232,175,0.26)'); hl.addColorStop(0.97, 'rgba(255,232,175,0)');
        ctx.fillStyle = hl;
        ctx.beginPath(); ctx.arc(0, 0, 1, 0, TAU); ctx.fill();
        ctx.restore();
        ctx.fillStyle = '#7d4a1d';
        const lm = yAt(up, -0.6);
        mark(ctx, [-0.3, lm - 0.24], [-0.6, lm - 0.29], [-0.9, lm - 0.24], 0.035);
        ctx.restore();
      }
    }
    ctx.restore();

    // krawędź górnej powieki; ciężka powieka wystaje trochę poza gałkę
    const out = 1 + 0.1 * (w.bored + w.angry + w.squint);
    ctx.save();
    ctx.scale(out, 1); ctx.clip(TOON_BALL); ctx.scale(1 / out, 1);
    ctx.fillStyle = ink;
    brush(ctx, up, s => 0.11 * hump(s) ** 0.3);
    ctx.restore();

    // obrys gałki (tylko nad dolną powieką), grubszy u góry od zewnątrz, w strachu jeszcze grubszy;
    // w złości nad powieką go nie ma (górą oka jest brew), przy zmrużeniu zostają z niego łuki po bokach
    const rim = () => {
      ctx.lineWidth = 0.1; ctx.strokeStyle = ink;
      ctx.stroke(TOON_BALL);
      ctx.fillStyle = ink;
      strip(ctx, TOON_RIM, () => 0, s => -(0.12 + 0.1 * w.scared) * hump(s) ** 0.8);
    };
    // śpiące: z obrysu zostają cienkie łuki po bokach gałki (bez czubka, dół zakrywa kreska powieki)
    if (w.sleep) {
      ctx.save();
      ctx.globalAlpha = w.sleep;
      ctx.beginPath(); ctx.rect(-3, -0.98, 6, 1.5); ctx.clip();
      ctx.lineWidth = 0.065; ctx.strokeStyle = ink;
      ctx.stroke(TOON_BALL);
      ctx.restore();
      ctx.globalAlpha = 1 - w.sleep;
    }
    if (hide > 0.001) {
      ctx.save(); ctx.clip(lidTo(3)); rim(); ctx.restore();
      ctx.save();
      ctx.clip(lidTo(-3));
      ctx.globalAlpha = 1 - hide;
      rim();
      if (w.squint) {
        ctx.globalAlpha = w.squint;
        ctx.beginPath(); ctx.rect(-3, -0.62, 6, 3); ctx.clip();
        ctx.lineWidth = 0.07;
        ctx.stroke(TOON_BALL);
      }
      ctx.restore();
    } else rim();
    ctx.restore();
    ctx.globalAlpha = 1;

    // dolna powieka: kreska wychodząca poza oko; w nastrojach cienki "worek" pod gałką albo nic
    // (kolor od nowa: restore() przywrócił ten sprzed rysowania oka, np. biały od napisu ze stylem)
    ctx.fillStyle = ink;
    const lw = lerp(blend(w, TOON_LOW_W), 0.11, e.lidBot);   // przy mrugnięciu kreska wraca
    if (lw > 0.001) brush(ctx, low, s => lw * hump(s) ** 0.55);

    // gruba brew: ostra przy skroni, zaokrąglona przy nosie; w złości kończy się ogonkiem zadartym w górę
    const raise = 0.18 * e.surprise - 0.05 * e.gy;
    const [bo, b1, b2, bi] = blend(w, TOON_BROW);
    const lift = -raise - 0.04 * e.surprise;
    const brow = bezier([bo[0], bo[1] - 0.5 * raise], [b1[0], b1[1] + lift], [b2[0], b2[1] + lift], [bi[0], bi[1] - raise]);
    const [bmax, bend, bpk] = blend(w, TOON_BROW_W);
    brush(ctx, brow, s => s < bpk ? bmax * (s / bpk) ** 0.6 : lerp(bmax, bend, ((s - bpk) / (1 - bpk)) ** 2));
    const end = brow[brow.length - 1];
    ctx.beginPath(); ctx.arc(end[0], end[1], bend / 2 * (1 - 0.6 * w.angry), 0, TAU); ctx.fill();
    if (w.angry) {
      brush(ctx, curve(end, [end[0] - 0.15, end[1] + 0.01], [end[0] - 0.21, end[1] - 0.22], 20),
        s => w.angry * bend * 0.8 * (1 - s) ** 0.9);
    }

    // dodatki nastrojów
    if (w.bored) {
      ctx.globalAlpha = w.bored;
      mark(ctx, [bi[0] - 0.16, bi[1] - 0.05], [bi[0] - 0.26, bi[1] + 0.15], [bi[0] - 0.17, bi[1] + 0.35], 0.04);
    }
    if (w.angry) {   // zmarszczki przy nasadzie nosa
      ctx.globalAlpha = w.angry;
      mark(ctx, [-1.27, -1.5], [-1.36, -1.33], [-1.3, -1.16], 0.045);
      mark(ctx, [-1.38, -0.95], [-1.52, -0.62], [-1.38, -0.28], 0.05);
    }
    if (w.scared) {
      ctx.globalAlpha = w.scared;
      mark(ctx, [bi[0] - 0.2, bi[1] - 0.25], [bi[0] - 0.32, bi[1]], [bi[0] - 0.22, bi[1] + 0.27], 0.045);
      mark(ctx, [1.17, 0.3], [1.32, 0.66], [1.13, 1.02], 0.04);   // drżenie obok gałki
      if (e.side < 0) drop(ctx, 1.38, -0.2, 0.085);
      else { drop(ctx, 1.34, -0.55, 0.11); drop(ctx, 1.42, 0.6, 0.05); }
    }
    if (w.sleep) {   // krótkie rzęsy przy zewnętrznym końcu kreski: dwie pod nią, jedna nad
      ctx.globalAlpha = w.sleep;
      mark(ctx, [0.42, 1.06], [0.62, 1.08], [0.8, 0.95], 0.045);
      mark(ctx, [0.5, 1.22], [0.72, 1.22], [0.9, 1.06], 0.04);
      mark(ctx, [0.35, 0.72], [0.55, 0.66], [0.75, 0.55], 0.04);
    }
    if (w.squint) {
      ctx.globalAlpha = w.squint;
      ctx.fillStyle = ink;
      mark(ctx, [-1.12, -1.46], [-1.3, -1.2], [-1.15, -0.92], 0.05);
      mark(ctx, [-0.86, 1.1], [-0.5, 1.3], [-0.1, 1.26], 0.04);
      question(ctx, e, 0.79, -2.13 + 0.04 * Math.sin(e.t / 400), 1.0, '#fff', ink);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
};

// --- 04. POTWÓR: migdałowe oko bez białka, pionowa źrenica, oczodół, rogi, kącik łzowy, kropki ---

// obrys zmierzony na obrazkach z docs/: góra najwyżej nad środkiem, bok przy skroni prawie pionowy
// (górna i dolna krzywa kończą się pionowo jedna nad drugą), kącik przy nosie ostry i niżej
const MONSTER = {
  top: bezier([-0.98, 0.52], [-0.767, -1.404], [0.98, -1.034], [0.98, -0.15]),
  bot: bezier([-0.98, 0.52], [-0.822, 1.047], [0.98, 1.142], [0.98, -0.05])
};
const MONSTER_SHAPE = polygon(MONSTER.top.concat(MONSTER.bot.slice().reverse()));
// wielomian od u: poly(a, b, c, d)(u) = a + b u + c u² + d u³
const poly = (...c) => u => c.reduce((s, k, i) => s + k * u ** i, 0);
// Powieki w nastrojach (linie zmierzone na obrazkach z docs/):
// znudzone = ciężka powieka, płaska przy skroni i opadająca do nosa; złe = wał brwiowy łukiem nad
// zewnętrzną połową oka, dalej skośnie w dół do nosa; zdziwione szeroko = góra uniesiona (najbardziej
// przy nosie); zmrużone = płaska góra opadająca do nosa i podniesiony dół
const MONSTER_CUTS = {
  bored: { top: poly(-0.155, -0.216, 0.285, -0.07) },
  angry: { top: poly(-0.484, -0.623, 0.534, 0.372) },
  wide: { lift: u => (0.1 + 0.08 * Math.max(0, -u)) * clamp01((u + 0.98) / 0.15) },
  squint: { top: poly(-0.393, -0.261, 0.469, -0.139), bot: poly(0.75, -0.072, -0.336, -0.175) },
  // śpiące: obie powieki schodzą się na linii nisko przy nosie, wyżej przy skroni, lekko wygiętej w dół
  sleep: { top: lidLine(0.5, 0.37, -0.07), bot: lidLine(0.5, 0.37, -0.07) }
};
// rogi: [podstawa w cieniu, kontrolny, czubek, kontrolny, druga podstawa, kontrolny podstawy],
// zmierzone na obrazkach. Zewnętrzny jak pazur, wypukły od skroni; wewnętrzny zwykle zagięty w dół
// ku nosowi, a w złości i strachu sterczy w górę (przy zmianie nastroju obraca się).
const MONSTER_HORNS = {
  base: [
    [[0.79, -1.21], [0.965, -1.54], [0.72, -1.87], [0.55, -1.72], [0.31, -1.46], [0.51, -1.1]],
    [[-0.21, -1.47], [-0.56, -1.38], [-0.86, -1.11], [-0.77, -1.69], [-0.24, -1.7], [-0.17, -1.585]]],
  angry: [
    [[0.8, -1.12], [1.12, -1.6], [0.76, -2.08], [0.58, -1.73], [0.3, -1.3], [0.55, -1.02]],
    [[-0.78, -1.02], [-0.68, -1.53], [-0.34, -1.71], [-0.22, -1.55], [-0.25, -1.33], [-0.5, -1.05]]],
  scared: [
    [[0.72, -1.22], [0.905, -1.545], [0.67, -1.87], [0.51, -1.72], [0.25, -1.47], [0.495, -1.095]],
    [[-0.78, -1.31], [-0.99, -1.555], [-0.8, -1.8], [-0.6, -1.6], [-0.47, -1.52], [-0.6, -1.3]]]
};
// szerokość źrenicy względem e.dilate: w złości węższa, w strachu mimo to nie całkiem kreska
const MONSTER_PUPIL = { base: 1, angry: 0.85, scared: 1.6, squint: 0.9 };
// kropki przy zewnętrznym kąciku: [u, v, rx, ry, obrót]
const MONSTER_DOTS = [[1.1, 0.75, 0.11, 0.07, 0.9], [0.83, 1.03, 0.14, 0.085, 0.3], [1.12, 1.04, 0.065, 0.05, 0.4]];
// włókna tęczówki: krótkie jasne kreski po bokach źrenicy (stałe, żeby nie migotały)
const MONSTER_FIBERS = (() => {
  let seed = 7;
  const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };
  return Array.from({ length: 18 }, (_, i) => [i % 2 ? 1 : -1, rnd(-0.6, 0.5), rnd(0.32, 0.62), rnd(0.05, 0.13)]);
})();

// róg: podstawa b1 -> czubek -> podstawa b2 -> (zaokrąglony spód) -> b1; strona b1 jest w cieniu
function horn(ctx, b1, c1, tip, c2, b2, cb, ink) {
  const shape = new Path2D();
  shape.moveTo(...b1);
  shape.quadraticCurveTo(...c1, ...tip);
  shape.quadraticCurveTo(...c2, ...b2);
  shape.quadraticCurveTo(...cb, ...b1);
  const base = mix(b1, b2, 0.5);
  const g = ctx.createLinearGradient(base[0], base[1], tip[0], tip[1]);
  g.addColorStop(0, '#a3af93'); g.addColorStop(1, '#dde2cd');
  ctx.fillStyle = g;
  ctx.fill(shape);
  ctx.fillStyle = 'rgba(95,110,98,0.6)';
  ctx.beginPath();
  ctx.moveTo(...b1);
  ctx.quadraticCurveTo(...c1, ...tip);
  ctx.quadraticCurveTo(...mix(c1, c2, 0.3), ...mix(b1, b2, 0.35));
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = ink; ctx.lineWidth = 0.045;
  ctx.stroke(shape);
}

// źrenica-soczewka: p = 0.5 owal, im większe p, tym ostrzejsze końce
function lens(rx, ry, p, n = 16) {
  const pts = [];
  for (let i = 0; i <= 2 * n; i++) {
    const a = Math.PI * (i / n - 0.5), c = Math.cos(a);
    pts.push([Math.sign(c) * rx * Math.abs(c) ** (2 * p), ry * Math.sin(a)]);
  }
  return polygon(pts);
}

const monster = {
  name: 'monster', label: 'Potwór', bg: BG, zzz: '#8cf06a',
  draw(ctx, e) {
    const ink = '#08130e';
    const w = moodsOf(e);
    enter(ctx, e, e.R * 0.9);
    // rogi i fałdy: wyżej przy zaskoczeniu, niżej przy zmrużeniu
    const raise = 0.14 * e.surprise + 0.13 * w.wide - 0.04 * w.bored - 0.3 * w.squint;

    // oczodół idzie za kształtem oka (szerokie / zmrużone); nuda i złość go nie zmieniają
    // (przykrywa go powieka / wał). W środku kolor powieki (widać go, gdy oko się zamyka).
    const reshaped = w.wide || w.squint;
    const sock = reshaped ? moodShape(MONSTER, w, { wide: MONSTER_CUTS.wide, squint: MONSTER_CUTS.squint }, 0.55) : MONSTER;
    const sockShape = reshaped ? opening(sock) : MONSTER_SHAPE;
    ctx.fillStyle = '#2a3d4b';
    ctx.fill(sockShape);
    ctx.strokeStyle = 'rgba(10,20,28,0.3)'; ctx.lineWidth = 0.4;
    ctx.stroke(sockShape);
    // jasny brzeg oczodołu tuż za obwódką: chłodny u góry, słaby z boku, zielonkawy (od oka) u dołu
    const rim = ctx.createLinearGradient(0, -1, 0, 1);
    rim.addColorStop(0, 'rgba(120,150,160,0.5)'); rim.addColorStop(0.45, 'rgba(90,120,130,0.2)');
    rim.addColorStop(1, 'rgba(110,150,130,0.85)');
    ctx.strokeStyle = rim; ctx.lineWidth = 0.27;
    ctx.stroke(sockShape);

    const ed = lidEdges(moodShape(MONSTER, w, MONSTER_CUTS, 0.55), e, 0.55);
    const open = opening(ed);
    const g = gaze(e, 0.36, 0.24);
    const px = g.x - 0.09, py = g.y + 0.08;

    ctx.save();
    ctx.clip(open);
    // cała gałka to tęczówka: ciemnozielona u góry, limonkowa u dołu, idzie za źrenicą
    const ig = ctx.createRadialGradient(px, py + 0.55, 0.05, px, py + 0.3, 1.5);
    ig.addColorStop(0, '#e4fb80'); ig.addColorStop(0.3, '#c0e966'); ig.addColorStop(0.55, '#8cc352');
    ig.addColorStop(0.8, '#4e9145'); ig.addColorStop(1, '#2a6232');
    ctx.fillStyle = ig;
    ctx.fillRect(-1.2, -1.2, 2.4, 2.4);
    // ciemniejszy pierścień przy brzegu (u góry i z boków, u dołu go nie ma)
    const ring = ctx.createLinearGradient(0, -0.9, 0, 0.7);
    ring.addColorStop(0, 'rgba(25,85,35,0.45)'); ring.addColorStop(0.6, 'rgba(25,85,35,0.3)');
    ring.addColorStop(1, 'rgba(25,85,35,0)');
    ctx.strokeStyle = ring; ctx.lineWidth = 0.3;
    ctx.stroke(open);

    ctx.save();
    flip(ctx, e, px, py, g.sx, g.sy);
    ctx.strokeStyle = 'rgba(225,255,170,0.45)'; ctx.lineWidth = 0.022;
    for (const [s, a, r, len] of MONSTER_FIBERS) {
      const dx = s * Math.cos(a), dy = Math.sin(a) * 1.3;
      ctx.beginPath();
      ctx.moveTo(dx * r, dy * r);
      ctx.lineTo(dx * (r + len), dy * (r + len));
      ctx.stroke();
    }
    ctx.restore();

    // cień pod ciężką powieką / wałem
    const lid = Math.min(1, w.bored + w.angry + w.squint);
    if (lid) {
      ctx.fillStyle = `rgba(10,45,20,${0.5 * lid})`;
      strip(ctx, ed.top, () => 0.02, s => -0.16 * hump(s) ** 0.5);
    }

    // pionowa źrenica-soczewka: szeroka = owalna, wąska = ostro zakończona
    ctx.save();
    flip(ctx, e, px, py, g.sx, g.sy);
    const prx = (0.06 + 0.37 * e.dilate) * blend(w, MONSTER_PUPIL), pry = 0.6 + 0.06 * e.dilate - 0.07 * w.scared;
    const pp = Math.min(1, Math.max(0.5, 1.2 - 3.3 * prx));
    ctx.fillStyle = 'rgba(25,60,10,0.8)';
    ctx.fill(lens(prx + 0.035, pry + 0.035, pp));
    const pupil = lens(prx, pry, pp);
    const pg = ctx.createLinearGradient(0, -pry, 0, pry);
    pg.addColorStop(0, '#0b1d12'); pg.addColorStop(1, '#1b3f20');
    ctx.fillStyle = pg;
    ctx.fill(pupil);
    ctx.save();
    ctx.clip(pupil);
    ctx.fillStyle = 'rgba(70,130,60,0.3)';   // odbicie tęczówki w dolnej części źrenicy
    ellipse(ctx, 0.3 * prx, 0.78 * pry, 1.1 * prx, 0.5 * pry); ctx.fill();
    ctx.restore();

    // odblaski: owal przy źrenicy i gwiazdki (na obrazku inne w każdym oku); pod ciężką powieką
    // owal zjeżdża niżej i robi się płaski, przy zmrużeniu górne odblaski schodzą pod powiekę
    const hy = 0.22 * w.squint;
    ctx.fillStyle = '#fff';
    ellipse(ctx, -0.27 - 0.07 * w.bored, hy - 0.36 + 0.28 * w.bored, 0.19 + 0.02 * w.bored, 0.15 - 0.09 * w.bored, -0.4 * (1 - w.bored));
    ctx.fill();
    if (e.side < 0) {
      ctx.beginPath(); ctx.arc(-0.57, hy - 0.53, 0.065, 0, TAU); ctx.fill();
      sparkle(ctx, -0.51, 0.27, 0.16);
    } else {
      sparkle(ctx, 0.49, hy - 0.46, 0.16);
      sparkle(ctx, 0.46, 0.36 - 0.08 * w.squint, 0.09);
    }
    ctx.restore();
    ctx.restore();

    // obwódka oka idzie za powiekami; u góry grubsza
    ctx.strokeStyle = ink; ctx.lineWidth = 0.08;
    ctx.stroke(open);
    ctx.fillStyle = ink;
    brush(ctx, ed.top, s => 0.08 + 0.06 * hump(s) ** 0.6);

    // kącik łzowy
    ctx.fillStyle = '#b97767';
    ctx.beginPath();
    ctx.moveTo(-0.84, 0.44);
    ctx.quadraticCurveTo(-0.92, 0.6, -1.05, 0.66);
    ctx.quadraticCurveTo(-0.9, 0.71, -0.78, 0.62);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 0.03; ctx.stroke();

    // fałdy nad i pod okiem (dolna podnosi się przy zmrużeniu)
    ctx.fillStyle = ink;
    ctx.globalAlpha = 0.8;
    brush(ctx, shift(curve([-0.42, -1.04], [-0.92, -0.98], [-1.02, -0.3]), 0, -0.5 * raise), s => 0.045 * hump(s) ** 0.6);
    brush(ctx, shift(curve([0.3, 1.12], [-0.1, 1.2], [-0.45, 1.06]), 0, -0.14 * w.squint), s => (0.035 + 0.015 * w.scared) * hump(s));
    ctx.globalAlpha = 1;

    // kropki przy zewnętrznym kąciku
    ctx.fillStyle = 'rgba(125,145,145,0.7)';
    for (const [x, y, rx, ry, rot] of MONSTER_DOTS) {
      ellipse(ctx, x, y, rx, ry, rot); ctx.fill();
    }

    if (w.bored) monsterLid(ctx, ed, w.bored, ink);
    if (w.sleep) monsterSleep(ctx, ed, w.sleep, ink);
    if (w.angry) monsterRidge(ctx, ed, w.angry, ink);

    // linia głowy (w złości zakrywa ją wał brwiowy, w strachu wał między rogami) i rogi
    ctx.save();
    ctx.translate(0, -raise);
    ctx.fillStyle = ink;
    ctx.globalAlpha = 1 - w.angry;
    brush(ctx, bezier([1.08, -0.8], [0.92, -1.42], [0.15, -1.62], [-0.35, -1.5], 24), s => 0.05 * ramp(s, 0, 0.25));
    ctx.globalAlpha = 1;
    if (w.scared) monsterBand(ctx, w.scared, ink);
    for (const h of blend(w, MONSTER_HORNS)) horn(ctx, ...h, ink);
    ctx.restore();

    // dodatki nastrojów: w strachu drżenie przy nosie i krople potu przy skroni
    if (w.scared) {
      ctx.globalAlpha = w.scared;
      ctx.fillStyle = ink;
      mark(ctx, [-1.12, -1.83], [-1.24, -1.52], [-1.05, -1.19], 0.045);
      drop(ctx, 1.28, -0.66, 0.07);
      drop(ctx, 1.22, 0.43, 0.05);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
};

// znudzenie: ciężka, błyszcząca zielona powieka-kopuła na górnej części oka
function monsterLid(ctx, ed, k, ink) {
  const area = polygon(MONSTER.top.concat(ed.top.slice().reverse()));
  ctx.save();
  ctx.globalAlpha = k;
  // najjaśniejsza nisko przy nosie, ciemniejsza i chłodniejsza ku skroni i do góry
  const g = ctx.createRadialGradient(-0.25, -0.3, 0.05, -0.25, -0.3, 1.35);
  g.addColorStop(0, '#80bb6a'); g.addColorStop(0.3, '#6a9c62'); g.addColorStop(0.65, '#4b7356'); g.addColorStop(1, '#2f4a48');
  ctx.fillStyle = g;
  ctx.fill(area);
  ctx.save();
  ctx.clip(area);
  ctx.strokeStyle = 'rgba(25,50,45,0.4)';   // ciemniejszy brzeg kopuły
  ctx.lineWidth = 0.3;
  ctx.beginPath();
  MONSTER.top.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = ink; ctx.lineWidth = 0.05;
  ctx.stroke(area);
  // gruba krawędź powieki; przy skroni wystaje trochę poza oko
  const edge = ed.top.filter(([x]) => x < 0.97);
  const [ex, ey] = edge[edge.length - 1];
  edge.push([ex + 0.08, ey + 0.025], [ex + 0.16, ey + 0.045]);
  ctx.fillStyle = ink;
  brush(ctx, edge, s => 0.11 * Math.min(1, s / 0.06, (1 - s) / 0.05));
  ctx.restore();
}

// sen: całe oko przykrywają błyszczące zielone powieki: górna jasna i wypukła, dolna ciemniejsza,
// między nimi gruba kreska zamknięcia
// (rysujemy je tylko nad i pod szparą oka, więc przy zasypianiu naprawdę zjeżdżają, a nie przenikają)
function monsterSleep(ctx, ed, k, ink) {
  const upper = polygon(MONSTER.top.concat(ed.top.slice().reverse()));
  const lower = polygon(ed.bot.concat(MONSTER.bot.slice().reverse()));
  ctx.save();
  ctx.globalAlpha = Math.min(1, 3 * k);
  const lg = ctx.createLinearGradient(0, 0, 0, 1);
  lg.addColorStop(0, '#5f9a3e'); lg.addColorStop(1, '#3d6e34');
  ctx.fillStyle = lg;
  ctx.fill(lower);
  // górna powieka: najjaśniejsza na środku, ciemniejsza ku brzegom
  const ug = ctx.createRadialGradient(0.05, -0.15, 0.05, 0.05, -0.2, 1.1);
  ug.addColorStop(0, '#a6d65e'); ug.addColorStop(0.45, '#86c04f'); ug.addColorStop(0.8, '#5c9a40'); ug.addColorStop(1, '#3f7334');
  ctx.fillStyle = ug;
  ctx.fill(upper);
  ctx.save();
  ctx.clip(upper);
  // połysk: łuk wzdłuż górnej krawędzi i kropki światła (w kierunkach ekranu nie trzeba: są rozsiane)
  ctx.fillStyle = 'rgba(225,255,190,0.35)';
  brush(ctx, shift(MONSTER.top.slice(8, 27), 0, 0.17), s => 0.07 * hump(s));
  ctx.fillStyle = 'rgba(230,255,190,0.6)';
  for (const [x, y, r] of [[-0.42, -0.42, 0.07], [-0.55, -0.22, 0.05], [-0.4, -0.08, 0.045], [0.55, -0.45, 0.04]]) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
  ctx.restore();
  // fałdy dolnej powieki pod kreską
  ctx.save();
  ctx.clip(lower);
  ctx.fillStyle = 'rgba(20,50,20,0.55)';
  brush(ctx, shift(ed.bot.slice(6, 28), 0, 0.17), s => 0.035 * hump(s) ** 0.7);
  brush(ctx, shift(ed.bot.slice(10, 24), 0, 0.33), s => 0.03 * hump(s) ** 0.7);
  ctx.restore();
  ctx.strokeStyle = ink; ctx.lineWidth = 0.07;
  ctx.stroke(MONSTER_SHAPE);
  // kreska zamknięcia (krawędź górnej powieki): gruba w środku, cienka na końcach
  ctx.globalAlpha = k;
  ctx.fillStyle = ink;
  brush(ctx, ed.top, s => 0.03 + 0.1 * hump(s) ** 0.6);
  ctx.restore();
}

// złość: mięsisty wał brwiowy; łukiem nad zewnętrzną połową oka, skośnie w dół do nosa,
// przy nosie zwisa zaokrąglonym płatem. Od spodu w cieniu, wyżej jasne guzy.
function monsterRidge(ctx, ed, k, ink) {
  // dolny brzeg = krawędź powieki od kącika przy nosie do miejsca, gdzie schodzi się z obrysem przy skroni
  const lower = ed.top.filter(([x]) => x > -0.9 && x < 0.97);
  const first = lower[0];
  const p = new Path2D();
  p.moveTo(...first);
  for (const q of lower) p.lineTo(...q);
  p.bezierCurveTo(1.07, -0.4, 1.12, -0.85, 0.85, -1.12);       // bok przy skroni
  p.bezierCurveTo(0.55, -1.3, 0.25, -1.5, -0.05, -1.48);       // grzbiet (pod rogiem)
  p.bezierCurveTo(-0.3, -1.46, -0.62, -1.2, -0.8, -1.0);       // pod wewnętrznym rogiem
  p.bezierCurveTo(-1.05, -0.8, -1.25, -0.45, -1.23, -0.12);    // płat przy nosie
  p.bezierCurveTo(-1.21, 0.12, -1.0, 0.24, first[0], first[1]);
  p.closePath();
  ctx.save();
  ctx.globalAlpha = k;
  const g = ctx.createLinearGradient(0, -1.5, 0, 0.2);
  g.addColorStop(0, '#4d6866'); g.addColorStop(0.5, '#425c5d'); g.addColorStop(1, '#3a5356');
  ctx.fillStyle = g;
  ctx.fill(p);
  ctx.save();
  ctx.clip(p);
  // połysk wzdłuż grzbietu
  ctx.fillStyle = 'rgba(150,185,170,0.3)';
  brush(ctx, curve([0.72, -1.12], [0.2, -1.42], [-0.6, -1.2], 16), s => 0.09 * hump(s));
  // jasne guzy nad krawędzią przy nosie i plamka światła na środku
  ctx.fillStyle = 'rgba(140,180,155,0.35)';
  ellipse(ctx, -0.57, -0.49, 0.37, 0.13, -0.71); ctx.fill();
  ctx.fillStyle = 'rgba(160,200,175,0.3)';
  ellipse(ctx, -0.62, -0.46, 0.2, 0.065, -0.71); ctx.fill();
  ctx.fillStyle = 'rgba(165,205,185,0.55)';
  ellipse(ctx, -0.11, -0.86, 0.07, 0.045, -0.3); ctx.fill();
  ctx.fillStyle = 'rgba(150,190,170,0.3)';
  brush(ctx, curve([-1.0, -0.68], [-1.16, -0.42], [-1.1, -0.08], 12), s => 0.07 * hump(s));
  // spód wału w cieniu (nad zewnętrzną połową oka szerszy), u góry cienka kreska fałdy
  const xAt = s => lower[Math.round(s * (lower.length - 1))][0];
  const shade = s => (0.16 + 0.1 * clamp01((xAt(s) - 0.2) / 0.3)) * Math.min(1, (1 - s) / 0.08);
  ctx.fillStyle = 'rgba(22,34,40,0.7)';
  strip(ctx, lower, () => 0, shade);
  ctx.fillStyle = 'rgba(8,19,14,0.55)';
  strip(ctx, lower, s => shade(s) + 0.012, s => shade(s) - 0.012);
  // zmarszczka pod wewnętrznym rogiem
  ctx.fillStyle = 'rgba(8,19,14,0.7)';
  mark(ctx, [-0.48, -0.92], [-0.66, -0.88], [-0.72, -0.66], 0.035);
  ctx.restore();
  ctx.strokeStyle = ink; ctx.lineWidth = 0.05;
  ctx.stroke(p);
  // dalszy ciąg linii głowy przy skroni
  ctx.fillStyle = ink;
  brush(ctx, curve([0.95, -1.08], [1.1, -1.02], [1.16, -0.84], 10), s => 0.045 * (1 - s));
  ctx.restore();
}

// strach: uniesiony mięsisty wał między rogami, skośnie w górę ku nosowi; przy skroni grubszy,
// końce chowają się pod rogami
function monsterBand(ctx, k, ink) {
  const top = curve([0.45, -1.47], [-0.05, -1.68], [-0.65, -1.62], 16);
  const bot = curve([0.62, -1.1], [0.0, -1.4], [-0.8, -1.33], 16);
  const band = polygon(top.concat(bot.slice().reverse()));
  ctx.save();
  ctx.globalAlpha = k;
  const g = ctx.createLinearGradient(0, -1.62, 0, -1.3);
  g.addColorStop(0, '#46665a'); g.addColorStop(1, '#6d8f75');
  ctx.fillStyle = g;
  ctx.fill(band);
  ctx.fillStyle = 'rgba(185,215,190,0.45)';   // połysk wzdłuż środka
  brush(ctx, curve([0.38, -1.3], [-0.05, -1.56], [-0.6, -1.5], 16), s => 0.06 * hump(s));
  ctx.strokeStyle = ink; ctx.lineWidth = 0.04;
  ctx.stroke(band);
  ctx.fillStyle = ink;                         // górna krawędź grubsza
  brush(ctx, top, s => 0.06 * hump(s) ** 0.4);
  ctx.restore();
}

export const STYLES = [anime, toon, monster];
