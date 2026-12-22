// Style oczu wzorowane na docs/eye-designs.jpeg. Każdy styl rysuje jedno oko (z brwią / dodatkami)
// na podstawie stanu z eyes.js.
//
// e = { cx, cy, R,            środek i wielkość oka
//       side,                 -1 = lewe oko na ekranie, 1 = prawe
//       gx, gy,               kierunek patrzenia -1..1 (na ekranie)
//       lidTop, lidBot,       powieki 0 = otwarte, 1 = zamknięte
//       dilate,               źrenica 0 = wąska (senność) .. 1 = szeroka (zaskoczenie)
//       surprise, sleepy,     nastrój 0..1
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

// Powieki: górna i dolna krawędź oka (łamane od wewnętrznego do zewnętrznego kącika) zjeżdżają
// do linii między nimi (meet: 0 = przy górnej krawędzi, 1 = przy dolnej). Kreska rzęs i obwódka
// rysowane wzdłuż tych krawędzi same idą za powiekami.
function lidEdges(shape, e, meet) {
  const mid = shape.top.map((p, i) => mix(p, shape.bot[i], meet));
  return {
    top: shape.top.map((p, i) => mix(p, mid[i], e.lidTop)),
    bot: shape.bot.map((p, i) => mix(p, mid[i], e.lidBot))
  };
}
const opening = ed => polygon(ed.top.concat(ed.bot.slice().reverse()));

// --- 01. ANIME: gruba kreska rzęs z "ogonkami", tęczówka ciemna u góry i jasna u dołu, cienka długa brew ---

const ANIME = {
  top: bezier([-1, -0.02], [-1, -1.28], [1, -1.3], [1, 0.06]),
  bot: bezier([-1, -0.02], [-1, 1.3], [1, 1.3], [1, 0.06])
};

const anime = {
  name: 'anime', label: 'Anime', bg: BG,
  draw(ctx, e) {
    const ink = '#05070d';
    enter(ctx, e, e.R * 0.76);
    const ed = lidEdges(ANIME, e, 0.62);
    const n = ed.top.length - 1;
    const g = gaze(e, 0.38, 0.2);
    g.x -= 0.1;   // w spoczynku tęczówki lekko bliżej nosa, jak na obrazku

    ctx.save();
    ctx.clip(opening(ed));
    // białko z twardym cieniem pod rzęsami i przy zewnętrznym kąciku
    ctx.fillStyle = '#b3b8cc';
    ctx.fillRect(-1.2, -1.2, 2.4, 2.4);
    ctx.fillStyle = '#eef2f6';
    ellipse(ctx, -0.1, 0.14, 0.95, 0.93); ctx.fill();

    // tęczówka: duży pionowy owal, granatowy u góry, błękitny u dołu
    const irx = 0.68, iry = 0.9;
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
    ellipse(ctx, -0.29, -0.42, 0.25, 0.19, -0.5); ctx.fill();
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
    strip(ctx, lash, () => -0.015, s => {
      if (s > k) return 0.14 * (1 - (s - k) / (1 - k)) ** 1.2;
      const q = s / k;
      return (0.2 + 0.07 * ramp(q, 0.5, 0.8) - 0.13 * ramp(q, 0.85, 1)) * ramp(q, 0.08, 0.3);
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

    // fałda powieki nad wewnętrzną połową oka (z delikatnym cieniem)
    const raise = 0.22 * e.surprise - 0.15 * e.sleepy - 0.08 * e.gy;
    const crease = shift(curve([-0.02, -1.38], [-0.62, -1.56], [-1.0, -1.04]), 0, -0.3 * raise);
    ctx.fillStyle = 'rgba(5,12,22,0.25)';
    strip(ctx, crease, () => 0, s => 0.12 * hump(s));
    ctx.fillStyle = ink;
    brush(ctx, crease, s => 0.05 * hump(s) ** 0.6);

    // brew: cienka, długa, zwężająca się ku skroni
    const brow = curve(
      [1.42, -1.5 + 0.15 * e.sleepy - 0.6 * raise],
      [0.3, -2.62 - raise - 0.1 * e.surprise],
      [-1.0, -1.92 - raise]);
    brush(ctx, brow, s => s < 0.7 ? 0.19 * (s / 0.7) ** 0.7 : 0.19 - 0.09 * ((s - 0.7) / 0.3) ** 2);
    const end = brow[brow.length - 1];
    ctx.beginPath(); ctx.arc(end[0], end[1], 0.05, 0, TAU); ctx.fill();
    ctx.restore();
  }
};

// --- 03. TOON: wysoka jajowata gałka podcięta łukiem dolnej powieki, bursztynowe tęczówki, grube brwi-półksiężyce ---

// punkt na obrysie gałki dla kąta a (-π/2 = góra, 0 = bok zewnętrzny, π/2 = dół, π = bok wewnętrzny):
// jajko szersze u dołu, bok zewnętrzny bardziej pękaty niż wewnętrzny, góra lekko pochylona do nosa;
// górna połowa trochę "kwadratowa" (superelipsa), żeby czubek był zaokrąglony, a nie spiczasty
function toonEgg(a) {
  const s = Math.sin(a), c = Math.cos(a);
  const k = s < 0 ? 0.92 : 1;
  const cu = Math.sign(c) * Math.abs(c) ** k, su = Math.sign(s) * Math.abs(s) ** k;
  return [cu * (1 + (0.115 + 0.045 * s) * s) * (0.96 + 0.06 * c) + 0.06 * s, 1.38 * su];
}
const TOON_BALL = polygon(Array.from({ length: 96 }, (_, i) => toonEgg(-Math.PI + (i / 96) * TAU)));
// grubsza część obrysu: od zewnętrznego boku po czubek
const TOON_RIM = Array.from({ length: 25 }, (_, i) => toonEgg(-0.1 - (i / 24) * 1.55));
// powieki: krzywe [wewnętrzny koniec, punkt kontrolny, zewnętrzny koniec]
const TOON_LID_UP = [[-1.3, -1.7], [0, -1.6], [1.3, -1.7]];       // górna otwarta: nad okiem
const TOON_LID_LOW = [[-0.78, 1.36], [0.12, 0.72], [1.14, 1.2]];  // dolna otwarta: łuk wygięty w górę, wychodzi poza oko
const TOON_MEET = [[-1.3, 0.5], [0, 0.78], [1.3, 0.45]];          // tu się spotykają przy zamknięciu
const lidCurve = (a, b, k) => curve(mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k), 20);

const toon = {
  name: 'toon', label: 'Toon', bg: BG,
  draw(ctx, e) {
    const ink = '#06070b';
    enter(ctx, e, e.R * 0.82);
    const up = lidCurve(TOON_LID_UP, TOON_MEET, e.lidTop);
    const low = lidCurve(TOON_LID_LOW, TOON_MEET, e.lidBot);
    const first = low[0], last = low[low.length - 1];
    const above = polygon([[first[0] - 2, first[1]], ...low, [last[0] + 2, last[1]], [3, -3], [-3, -3]]);

    ctx.save();
    ctx.clip(above);
    ctx.save();
    ctx.clip(TOON_BALL);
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
    const irx = 0.52, iry = 0.76;
    ctx.save();
    flip(ctx, e, g.x - 0.1, g.y, g.sx, g.sy);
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
    ctx.restore();

    // górna powieka: w kolorze twarzy, z czarną krawędzią
    if (e.lidTop > 0.005) {
      ctx.fillStyle = 'rgba(25,35,85,0.25)';
      strip(ctx, up, () => 0, s => -0.18 * hump(s));
      const lg = ctx.createLinearGradient(0, -1.4, 0, up[10][1]);
      lg.addColorStop(0, '#2b3e52'); lg.addColorStop(1, '#3a5068');
      ctx.fillStyle = lg;
      ctx.fill(polygon([...up, [1.5, -2], [-1.5, -2]]));
      ctx.fillStyle = ink;
      brush(ctx, up, s => 0.11 * hump(s) ** 0.3);
    }
    ctx.restore();

    // obrys gałki (tylko nad dolną powieką), grubszy u góry od zewnątrz
    ctx.lineWidth = 0.1; ctx.strokeStyle = ink;
    ctx.stroke(TOON_BALL);
    ctx.fillStyle = ink;
    strip(ctx, TOON_RIM, () => 0, s => -0.12 * hump(s) ** 0.8);
    ctx.restore();

    // dolna powieka: kreska wychodząca poza oko
    brush(ctx, low, s => 0.11 * hump(s) ** 0.55);

    // gruba brew-półksiężyc: ostra przy skroni, zaokrąglona przy nosie
    const raise = 0.18 * e.surprise - 0.14 * e.sleepy - 0.05 * e.gy;
    const brow = curve(
      [1.0, -1.32 + 0.12 * e.sleepy - 0.5 * raise],
      [0.3, -2.28 - raise - 0.04 * e.surprise],
      [-0.62, -1.92 - raise]);
    brush(ctx, brow, s => s < 0.6 ? 0.27 * (s / 0.6) ** 0.75 : 0.27 - 0.06 * ((s - 0.6) / 0.4) ** 2);
    const end = brow[brow.length - 1];
    ctx.beginPath(); ctx.arc(end[0], end[1], 0.105, 0, TAU); ctx.fill();
    ctx.restore();
  }
};

// --- 04. POTWÓR: migdałowe oko bez białka, pionowa źrenica, oczodół, rogi, kącik łzowy, kropki ---

const MONSTER = {
  top: bezier([-1, 0.62], [-0.9, -0.95], [0.95, -1.55], [1, -0.05]),
  bot: bezier([-1, 0.62], [-0.6, 1.05], [1, 1.2], [1, -0.05])
};
const MONSTER_SHAPE = polygon(MONSTER.top.concat(MONSTER.bot.slice().reverse()));
// włókna tęczówki: krótkie jasne kreski po bokach źrenicy (stałe, żeby nie migotały)
const MONSTER_FIBERS = (() => {
  let seed = 7;
  const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };
  return Array.from({ length: 18 }, (_, i) => [i % 2 ? 1 : -1, rnd(-0.6, 0.5), rnd(0.32, 0.62), rnd(0.05, 0.13)]);
})();

// róg: podstawa b1 -> czubek -> podstawa b2; strona b1 jest w cieniu
function horn(ctx, b1, c1, tip, c2, b2, ink) {
  const shape = new Path2D();
  shape.moveTo(...b1);
  shape.quadraticCurveTo(...c1, ...tip);
  shape.quadraticCurveTo(...c2, ...b2);
  shape.closePath();
  const base = mix(b1, b2, 0.5);
  const g = ctx.createLinearGradient(base[0], base[1], tip[0], tip[1]);
  g.addColorStop(0, '#a3af93'); g.addColorStop(1, '#dde2cd');
  ctx.fillStyle = g;
  ctx.fill(shape);
  ctx.fillStyle = 'rgba(95,110,98,0.75)';
  ctx.beginPath();
  ctx.moveTo(...b1);
  ctx.quadraticCurveTo(...c1, ...tip);
  ctx.quadraticCurveTo(...mix(c1, c2, 0.3), ...mix(b1, b2, 0.4));
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = ink; ctx.lineWidth = 0.045;
  ctx.stroke(shape);
}

const monster = {
  name: 'monster', label: 'Potwór', bg: BG,
  draw(ctx, e) {
    const ink = '#08130e';
    enter(ctx, e, e.R * 0.9);
    const raise = 0.14 * e.surprise - 0.08 * e.sleepy;

    // linia głowy i rogi (unoszą się przy zaskoczeniu)
    ctx.save();
    ctx.translate(0, -raise);
    ctx.fillStyle = ink;
    brush(ctx, bezier([1.08, -0.8], [0.92, -1.42], [0.15, -1.62], [-0.35, -1.5], 24), s => 0.05 * ramp(s, 0, 0.25));
    horn(ctx, [0.88, -1.27], [0.8, -1.55], [0.76, -1.95], [0.42, -1.78], [0.33, -1.47], ink);
    horn(ctx, [-0.36, -1.4], [-0.62, -1.36], [-0.9, -1.1], [-0.75, -1.62], [-0.18, -1.68], ink);
    ctx.restore();

    // oczodół; w środku kolor powieki (widać go, gdy oko się zamyka)
    ctx.fillStyle = '#2a3d4b';
    ctx.fill(MONSTER_SHAPE);
    ctx.strokeStyle = 'rgba(10,20,28,0.35)'; ctx.lineWidth = 0.44;
    ctx.stroke(MONSTER_SHAPE);
    // odbicia światła na brzegu oczodołu: chłodne u góry, zielone (od oka) u dołu
    ctx.fillStyle = 'rgba(125,160,175,0.35)';
    strip(ctx, MONSTER.top.slice(4, 22), () => 0.1, s => 0.1 + 0.09 * hump(s));
    ctx.fillStyle = 'rgba(110,170,125,0.5)';
    strip(ctx, MONSTER.bot.slice(6, 28), () => -0.08, s => -0.08 - 0.08 * hump(s));

    const ed = lidEdges(MONSTER, e, 0.55);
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

    // cień pod górną powieką: ciemnozielony pas
    ctx.fillStyle = 'rgba(8,45,18,0.6)';
    strip(ctx, ed.top, () => 0.02, s => -0.2 * hump(s) ** 0.5);

    // pionowa źrenica: szparka w senności, prawie okrągła przy zaskoczeniu
    ctx.save();
    flip(ctx, e, px, py, g.sx, g.sy);
    const prx = 0.07 + 0.38 * e.dilate, pry = 0.6 + 0.06 * e.dilate;
    ctx.fillStyle = 'rgba(25,60,10,0.85)';
    ellipse(ctx, 0, 0, prx + 0.045, pry + 0.04); ctx.fill();
    const pg = ctx.createLinearGradient(0, -pry, 0, pry);
    pg.addColorStop(0, '#030c07'); pg.addColorStop(1, '#16401f');
    ctx.fillStyle = pg;
    ellipse(ctx, 0, 0, prx, pry); ctx.fill();

    // odblaski: owal przy źrenicy i gwiazdki (na obrazku inne w każdym oku)
    ctx.fillStyle = '#fff';
    ellipse(ctx, -0.21, -0.29, 0.17, 0.13, -0.4); ctx.fill();
    if (e.side < 0) {
      ctx.beginPath(); ctx.arc(-0.55, -0.46, 0.065, 0, TAU); ctx.fill();
      sparkle(ctx, -0.45, 0.32, 0.13);
    } else {
      sparkle(ctx, 0.49, -0.46, 0.15);
      sparkle(ctx, 0.46, 0.36, 0.085);
    }
    ctx.restore();
    ctx.restore();

    // obwódka oka idzie za powiekami
    ctx.strokeStyle = ink; ctx.lineWidth = 0.11;
    ctx.stroke(open);

    // kącik łzowy
    ctx.fillStyle = '#b97767';
    ctx.beginPath();
    ctx.moveTo(-0.84, 0.44);
    ctx.quadraticCurveTo(-0.92, 0.6, -1.05, 0.66);
    ctx.quadraticCurveTo(-0.9, 0.71, -0.78, 0.62);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 0.03; ctx.stroke();

    // fałdy nad i pod okiem
    ctx.fillStyle = ink;
    ctx.globalAlpha = 0.8;
    brush(ctx, shift(curve([-0.42, -1.04], [-0.92, -0.98], [-1.02, -0.3]), 0, -0.5 * raise), s => 0.045 * hump(s) ** 0.6);
    brush(ctx, curve([0.3, 1.12], [-0.1, 1.2], [-0.45, 1.06]), s => 0.035 * hump(s));
    ctx.globalAlpha = 1;

    // kropki przy zewnętrznym kąciku
    ctx.fillStyle = 'rgba(125,145,145,0.7)';
    for (const [x, y, rx, ry, rot] of [[1.08, 0.72, 0.12, 0.075, 0.8], [0.86, 1.1, 0.14, 0.085, 0.3], [1.18, 1.1, 0.09, 0.06, 0.5]]) {
      ellipse(ctx, x, y, rx, ry, rot); ctx.fill();
    }
    ctx.restore();
  }
};

export const STYLES = [anime, toon, monster];
