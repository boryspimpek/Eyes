// Wykrywanie potrząśnięcia telefonem/tabletem (akcelerometr przez zdarzenie 'devicemotion').
// watchShake(onShake) woła onShake(kierunek) po potrząśnięciu; kierunek względem ekranu:
//   'boki'     - w lewo i w prawo
//   'goraDol'  - w górę i w dół
//   'przodTyl' - do siebie i od siebie
// Potrząśnięcie = kilka szybkich szarpnięć w przeciwne strony na tej samej osi, więc zwykłe
// przestawienie urządzenia go nie wywołuje. Oś to ta z największą energią ruchu w ostatnim oknie
// czasu, a nie najsilniejsza w pojedynczej próbce: przy machaniu góra-dół nadgarstek przechyla
// urządzenie i przód-tył chwilami przeważa, co inaczej zerowałoby licznik szarpnięć.
// Zwraca obiekt stanu: { ok, level (m/s², bieżąca siła ruchu), peak (najmocniejsze szarpnięcie
// z ostatnich sekund, do strojenia THRESHOLD), last (ostatni kierunek), tilt (stopnie: 0 = leży płasko
// ekranem w górę lub w dół, 90 = stoi pionowo; do usypiania oczek) }.
//
// Liczymy z przyspieszenia z grawitacją i grawitację odejmujemy sami: na Lenovo Tab M10 Chrome podaje
// czyste przyspieszenie (e.acceleration) jako stałe 0, 0, 0. Zdarzenia przychodzą tam tylko ~10 razy
// na sekundę (Chrome jest zajęty wykrywaniem twarzy), dlatego filtr liczy się według czasu, nie próbek.

const THRESHOLD = 2;     // m/s²: szarpnięcie mocniejsze od tego się liczy (mniej = czulej)
const PEAKS = 4;         // tyle szarpnięć na zmianę w jedną i drugą stronę = potrząśnięcie
const WINDOW_MS = 1200;  // w takim czasie (od pierwszego do ostatniego szarpnięcia)
const GAP_MS = 60;       // szarpnięcia bliżej niż to to jeden ruch, nie dwa
const COOLDOWN_MS = 1200; // po wykryciu przerwa, żeby jedno potrząśnięcie = jedna akcja
const GRAVITY_S = 0.4;   // jak szybko nadąża oszacowanie grawitacji (więcej = wolniej; obrót urządzenia to nie wstrząs)
const PEAK_MS = 3000;    // jak długo HUD pokazuje najmocniejsze szarpnięcie

const AXES = ['boki', 'goraDol', 'przodTyl'];

export function watchShake(onShake) {
  const state = { ok: false, level: 0, peak: 0, last: null, tilt: 90 };
  if (!('DeviceMotionEvent' in window)) return state;

  let peaks = [];          // ostatnie szarpnięcia: { t, axis, sign }
  let recent = [];         // próbki z ostatniego okna: { t, v } (do energii ruchu na każdej osi)
  let quietUntil = 0;
  let gravity = null;      // wolno zmieniająca się średnia = grawitacja
  let lastT = 0, peakAt = 0;

  addEventListener('devicemotion', e => {
    const g = e.accelerationIncludingGravity;
    if (g?.x == null) return;
    const t = performance.now();
    // filtr górnoprzepustowy: odejmujemy średnią, która nadąża za grawitacją w czasie ~GRAVITY_S
    const k = gravity ? 1 - Math.exp(-(t - lastT) / 1000 / GRAVITY_S) : 1;
    gravity = gravity ?? { x: 0, y: 0, z: 0 };
    for (const c of 'xyz') gravity[c] += k * (g[c] - gravity[c]);
    lastT = t;
    const a = { x: g.x - gravity.x, y: g.y - gravity.y, z: g.z - gravity.z };
    state.ok = true;
    // pochylenie: kąt między grawitacją a osią prostopadłą do ekranu
    const gLen = Math.hypot(gravity.x, gravity.y, gravity.z);
    if (gLen > 1) state.tilt = Math.acos(Math.min(1, Math.abs(gravity.z) / gLen)) * 180 / Math.PI;

    // osie urządzenia -> osie ekranu (przy obróconym ekranie X i Y się zamieniają; znak nie ma znaczenia)
    const turned = Math.abs(screen.orientation?.angle ?? window.orientation ?? 0) % 180 === 90;
    const v = turned ? [a.y, a.x, a.z] : [a.x, a.y, a.z];
    const mag = Math.hypot(...v);
    state.level += 0.2 * (mag - state.level);
    if (mag > state.peak || t - peakAt > PEAK_MS) { state.peak = mag; peakAt = t; }

    // oś machania: największa suma kwadratów przyspieszenia w ostatnim oknie
    recent.push({ t, v });
    while (t - recent[0].t > WINDOW_MS) recent.shift();
    const energy = [0, 1, 2].map(i => recent.reduce((sum, r) => sum + r.v[i] ** 2, 0));
    const axis = energy.indexOf(Math.max(...energy));

    if (t < quietUntil || Math.abs(v[axis]) < THRESHOLD) return;
    const sign = Math.sign(v[axis]);
    const prev = peaks[peaks.length - 1];
    if (prev && prev.axis === axis && prev.sign === sign) return;   // dalej ten sam ruch
    if (prev && t - prev.t < GAP_MS) return;

    // liczymy tylko ciąg szarpnięć na tej samej osi, w ostatnim oknie czasu
    peaks = peaks.filter(p => p.axis === axis && t - p.t < WINDOW_MS);
    peaks.push({ t, axis, sign });
    if (peaks.length >= PEAKS) {
      peaks = [];
      quietUntil = t + COOLDOWN_MS;
      state.last = AXES[axis];
      onShake(AXES[axis]);
    }
  });
  return state;
}
