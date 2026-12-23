# Eyes: oczka śledzące twarz

Animowane oczy na ekranie telefonu (Samsung Galaxy S10e, poziomo). Kamera przednia szuka twarzy
i oczy na nią patrzą. Gesty dłoni przełączają wygląd i nastrój. Wszystko działa w Chrome na
telefonie, bez internetu (MediaPipe w `vendor/`).

Komentarze w kodzie, komunikaty i nazwy w interfejsie są po polsku. Bez bibliotek i bez budowania:
zwykłe moduły ES, edytujesz plik i odświeżasz stronę.

## Pliki

| Plik | Co robi |
|---|---|
| `index.html` | Kamera, detekcja twarzy (MediaPipe FaceDetector), gesty, HUD, tryb podglądu kamery (przycisk 📷). Stałe do strojenia na górze skryptu. |
| `gesture_worker.js` | Rozpoznawanie gestów (MediaPipe GestureRecognizer) w osobnym wątku, żeby nie spowalniać twarzy. |
| `eyes.js` | Silnik oczu: patrzenie za twarzą, mruganie, zaskoczenie, zbieżność, nastroje, napisy. Nie rysuje sam, woła styl. |
| `shake.js` | Akcelerometr (zdarzenie `devicemotion`): wykrywanie potrząśnięcia i jego kierunku oraz pochylenie urządzenia (do snu). Czułość: stałe na górze pliku. |
| `eye_styles.js` | Wygląd: style `anime`, `toon`, `monster` (Potwór), każdy we wszystkich nastrojach. |
| `docs/` | Projekty graficzne, na których wzorowane są style (patrz niżej). |
| `dev_server.py` | Serwer z auto-odświeżaniem po zmianie pliku (tylko biblioteka standardowa Pythona). |
| `dev.ps1` | Praca na żywo: serwer na PC + `adb reverse`, telefon otwiera `http://localhost:5500`. |
| `deploy.ps1` | Wgranie na telefon do Termux (`~/Eyes`); zatrzymuje stary serwer, nowego nie uruchamia (robi to skrót „Oczka”). |
| `shortcuts/Oczka` | Skrót na pulpit telefonu (Termux:Widget): startuje serwer i otwiera oczka. |
| `shortcuts/Oczka stop` | Skrót: zatrzymuje serwer i zwalnia `termux-wake-lock` (chyba że działa symulator Hexapoda). |
| `models/`, `vendor/mediapipe/` | Modele i lokalna kopia `@mediapipe/tasks-vision@1.5.0`. Nie edytować. |

## Uruchamianie

- **Na żywo z PC:** w VS Code `Ctrl+Shift+B` (zadanie „Telefon: serwer + USB”, czyli `dev.ps1`).
  Telefon przez USB z włączonym debugowaniem. Konsola telefonu: na PC `chrome://inspect/#devices`.
- **Na telefon na stałe:** w Termux wpisać `sshd`, potem na PC `.\deploy.ps1`
  (pierwszy raz `.\deploy.ps1 -Setup`, poda hasło z Termux). Później oczka startuje skrót „Oczka”.
- Kamera wymaga bezpiecznego kontekstu, więc strona musi być otwarta przez `http://localhost`.
- `adb` jest w `%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe`. Połączenie ssh przez tunel adb
  musi iść na `127.0.0.1`, nie `localhost` (Windows próbuje najpierw IPv6, a tunel go nie przenosi).

## Sterowanie

- ✌️ przytrzymane ~0,4 s: następny styl (zapamiętany w `localStorage`).
- ✊ przytrzymana ~0,4 s: następny nastrój (Zwykłe → Złe → Przestraszone → Zdziwione), tylko gdy ktoś
  jest przed oczami. Jedno pokazanie = jedna zmiana. Wybrany nastrój zostaje, aż do następnej pięści.
- Potrząśnięcie na boki: zawroty głowy (źrenice kręcą się w kółko, `eyes.dizzy()`). Góra–dół: następny
  styl. Przód–tył: wolne. Akcje w `SHAKE_ACTIONS` w `index.html`; HUD w trybie 📷 pokazuje siłę ruchu.
  Potrząśnięcie = 4 szarpnięcia na zmianę w przeciwne strony w 1,2 s (próg 2 m/s²), więc zwykłe przestawienie go nie wywoła.
- Tablet leży płasko (pochylenie < 20°) przez 2 s: oczy zasypiają (zamknięte, wolny oddech, „Z z z”), kamera
  i wykrywanie stoją. Podniesiony (> 30°) budzi się po 0,3 s, mrugając dwa razy. Stałe `SLEEP_*`/`WAKE_*`
  w `index.html`. Na Lenovo Chrome podaje `e.acceleration` jako 0, 0, 0: liczymy z `accelerationIncludingGravity`.
- 🎯: ustawianie oczek „na wprost”, gdy kamera jest w rogu telefonu. Stanąć na wprost środka ekranu
  i nacisnąć „Ustaw na wprost”; strzałka = w którą stronę oczka mają spojrzeć bardziej, 0 = wyzeruj.
- Nikogo nie widać przez 2,5 s: oczy rozglądają się i robią się znudzone (automatycznie).
- Ktoś się pojawia po przerwie: zaskoczenie (duże źrenice, uniesione brwi).
- Podgląd nastroju na sztywno: `?mood=bored|angry|scared|confused` w adresie albo w konsoli
  `eyes.setMood('angry')`, `eyes.setMood(null)` = automatycznie (pięść też kasuje podgląd).
- Delegaty MediaPipe: domyślnie CPU (na S10e szybsze od GPU dla obu modeli); test: `?face=GPU&gest=GPU`.

## Jak jest zbudowany wygląd (`eye_styles.js`)

- Styl to obiekt `{ name, label, bg, draw(ctx, e) }`, a `draw` rysuje **jedno oko**. Stan oka `e`
  opisuje komentarz na początku pliku.
- Rysujemy w układzie oka: `(0, 0)` = środek, 1 = połowa szerokości oka, **u > 0 = do skroni**,
  v > 0 = w dół. Lewe oko jest lustrzanym odbiciem prawego (`side = -1`). Odblaski światła rysujemy
  w kierunkach ekranu (`flip()`), bo światło pada z jednej strony na oba oczy.
- Nastroje to wagi 0..1 (`e.mood`), zmieniane płynnie przez silnik. Zdziwienie jest asymetryczne:
  `moodsOf(e)` rozbija je na `wide` (lewe oko szeroko) i `squint` (prawe zmrużone).
- Każdy kształt zależny od nastroju to tabela `{ base, angry: ..., scared: ... }` mieszana przez
  `blend(w, tabela)` = baza + Σ waga · (wariant − baza). Dzięki temu przejścia są płynne. Przy
  dodawaniu wariantu trzymać tę samą liczbę i kolejność punktów co w `base`.
- Powieki w nastrojach: `moodShape(kształt, w, cuts)`. Każdy nastrój może mieć linię górnej
  (`top`) i dolnej (`bot`) powieki, uniesienie (`lift`) albo przymknięcie (`close`). Linie to funkcje
  `u => v` (`lidLine(a, b, c)` przez 3 punkty albo wielomian `poly(...)`).
- Mruganie (`e.lidTop`, `e.lidBot`) działa na wynik nastroju (`lidEdges`), więc mruga każdy nastrój.
- Kształty i linie są zmierzone na obrazkach z `docs/` (w jednostkach oka), stąd „dziwne” liczby.

### Obrazki w `docs/`

| Plik | Co przedstawia |
|---|---|
| `eye-designs.jpeg` | Zwykłe oczy wszystkich stylów (01 anime, 03 toon, 04 potwór; 02 nie jest zrobiony). |
| `Gemini_Generated_Image_a4a068bfa8349337.jpeg` | Znudzone (gdy nikogo nie widać). |
| `Gemini_Generated_Image_53650e669278b692.jpeg` | Złe. |
| `Gemini_Generated_Image_0c394f3141846e4c.jpeg` | Przestraszone. |
| `Gemini_Generated_Image_0c394f3141846e4c (1).jpeg` | Zdziwione (lewe oko szeroko, prawe zmrużone). |
| `eye-sleeping.jpeg` | Śpiące (nastrój `sleep`; 01 anime, 03 toon, 04 potwór). |

Zmiany wyglądu sprawdzać porównaniem z tymi obrazkami: wszystkie style × nastroje obok oryginałów,
do tego połowa przejścia między nastrojami, mrugnięcie i patrzenie w skrajne rogi.

## Silnik (`eyes.js`)

- `createEyes(canvas)` zwraca `setFace`, `nextStyle`, `nextMood`, `dizzy`, `setAsleep`, `setMood`, `setVisible`.
- Sen to nastrój `sleep` z `MOODS` (podgląd: `?mood=sleep`); styl może podać kolor „Z z z” w polu `zzz`.
- `setFace(x, y, nx, ny, size)`: pozycja twarzy w kadrze, punkt „na wprost oczek” (kamera nie jest
  między oczami) i wielkość twarzy (bliżej = oczy zbiegają się). Przesunięcie kamery w cm ustawia się na
  ekranie przyciskiem 🎯 („Ustaw na wprost” liczy je z położenia twarzy, strzałki po 0,5 cm); zapisane
  w `localStorage` (`eyesCameraOffset`), więc każde urządzenie ma swoje. Domyślnie 0 = kamera na środku.
- Nastrój docelowy: `setMood` (podgląd) > nuda bez twarzy > nastrój z pięści (`FACE_MOODS`).
- Stałe do strojenia na górze pliku: szybkość podążania, czas mrugnięcia, czas do nudy, tempo
  zmiany nastroju, drżenie w strachu.

## Dodawanie

- **Nowy styl:** obiekt w `eye_styles.js` dopisany do `STYLES`; obsłużyć wszystkie wagi z `moodsOf`.
- **Nowy nastrój:** dopisać do `MOODS` (i ewentualnie `FACE_MOODS`, `MOOD_LABELS`) w `eyes.js`,
  potem warianty w tabelach każdego stylu.
- **Nowy gest:** `GESTURE_ACTIONS` w `index.html` (nazwy gestów MediaPipe są w `GESTURES`).
- **Akcja na potrząśnięcie:** `SHAKE_ACTIONS` w `index.html` (kierunki: `boki`, `goraDol`, `przodTyl`).
- `deploy.ps1` wgrywa tylko pliki z listy `$Files`: nowy plik potrzebny na telefonie trzeba tam dopisać.
