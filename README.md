# Eyes

Animated cartoon eyes that live on a phone screen and look at you. The phone's front camera
finds your face and the eyes follow it. Hand gestures change their style and mood. Everything
runs offline in Chrome on an Android phone held in landscape.

![Eye styles](docs/eye-designs.jpeg)

## Features

- **Face tracking:** the eyes follow your face. They also converge as you come closer.
- **Three styles:** anime, toon and monster.
- **Moods:** normal, angry, scared and confused. A mood change is a smooth blend, not a jump.
- **Automatic reactions:**
  - The eyes blink.
  - With nobody in view, they look around and get bored.
  - When someone appears after a while, they look surprised.
  - Laid flat, the eyes fall asleep and the camera turns off. Pick the device up and they wake.
- **Shake control:** shaking the device side to side makes the eyes dizzy; up and down changes the style.
- **Gesture control:** hand gestures are recognised in a Web Worker, so face tracking stays smooth.
- **No internet needed:** MediaPipe and its models are bundled in the repo.
- **No build step:** the app is plain ES modules. Edit a file and reload the page.

## Controls

| Action | Effect |
|---|---|
| ✌️ Victory sign held for ~0.4 s | Next style (remembered between visits) |
| ✊ Fist held for ~0.4 s | Next mood: normal → angry → scared → confused (only when a face is in view) |
| Nobody in view for 2.5 s | The eyes get bored and look around |
| Shake side to side | The eyes get dizzy |
| Shake up and down | Next style |
| Lay the device flat for 2 s | The eyes fall asleep and the camera turns off; pick it up to wake them |
| 📷 button | Show the camera preview |
| 🎯 button | Make the eyes look straight at you when the camera is off-centre (calibrate + arrows) |

**URL parameters**

- `?mood=bored|angry|scared|confused` locks a mood, for previewing it.
- `?face=GPU&gest=GPU` runs the models on the GPU. They run on the CPU by default.

To lock a mood from the console, run `eyes.setMood('angry')`. `eyes.setMood(null)` returns to
automatic moods.

## Running it

The camera only works in a secure context, so the page must be opened at `http://localhost`.

**On a computer:**

```sh
python dev_server.py        # serves http://localhost:5500 and reloads on file changes
```

**On a phone over USB, served from a PC** (Windows, needs `adb` and USB debugging):

```powershell
.\dev.ps1
```

This runs the dev server, forwards the port with `adb reverse` and opens the page in Chrome on
the phone.

**Standalone on the phone,** with [Termux](https://termux.dev) running the server:

1. In Termux, install the packages: `pkg install python openssh`.
2. Set a password with `passwd` and start the SSH server with `sshd`.
3. On the PC, run `.\deploy.ps1 -Setup` once. It installs an SSH key and asks for the password.
4. For later updates, run `.\deploy.ps1`. It stops the old server and copies the files to
   `~/Eyes`. It does not start the server: the `Oczka` shortcut below does that.

The [Termux:Widget](https://github.com/termux/termux-widget) shortcut in `shortcuts/Oczka`
starts the server and opens the eyes from the home screen. `shortcuts/Oczka stop` stops the
server and releases the wake lock. Closing Termux with `exit` leaves the server running.

## Project layout

| File | Purpose |
|---|---|
| `index.html` | Camera, face detection, gestures and the on-screen display. The tuning constants are at the top of its script. |
| `eyes.js` | Eye engine: gaze, blinking, surprise, convergence and moods |
| `eye_styles.js` | Drawing code for each style in every mood |
| `gesture_worker.js` | Gesture recognition in a Web Worker |
| `dev_server.py` | Static server with live reload (Python standard library only) |
| `dev.ps1`, `deploy.ps1` | Live development over USB; deployment to Termux |
| `docs/` | Design images that the styles are based on |
| `models/`, `vendor/mediapipe/` | MediaPipe models and a local copy of `@mediapipe/tasks-vision` 1.5.0 |

**Camera position.** If the camera sits to one side of the eyes, the eyes would otherwise look
past a person who stands straight in front of them. Tap 🎯, stand in front of the middle of the
screen and tap "Ustaw na wprost" (set straight ahead). The arrows fine-tune it in 0.5 cm steps.
Each device remembers its own setting; the default is a camera in the centre.

Code comments and interface text are in Polish.

## Credits

Face detection and gesture recognition use [MediaPipe](https://ai.google.dev/edge/mediapipe)
(Apache License 2.0). The copy in `vendor/` and the models in `models/` are redistributed
unmodified.
