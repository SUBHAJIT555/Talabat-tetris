# Gesture Tetris — Full Documentation

Talabat-branded Tetris controlled by **hand gestures**, with **automatic start/pause** based on **face presence** in the webcam. Runs entirely in the browser (no backend).

---

## Table of contents

1. [Overview](#overview)
2. [Requirements](#requirements)
3. [Quick start](#quick-start)
4. [Architecture](#architecture)
5. [File structure](#file-structure)
6. [Script load order](#script-load-order)
7. [Player flow (face presence)](#player-flow-face-presence)
8. [State machine](#state-machine)
9. [Hand gestures](#hand-gestures)
10. [Public APIs](#public-apis)
11. [Blockrain integration](#blockrain-integration)
12. [Configuration](#configuration)
13. [HUD reference](#hud-reference)
14. [Debugging](#debugging)
15. [Failsafes](#failsafes)
16. [Verification checklist](#verification-checklist)
17. [Troubleshooting](#troubleshooting)
18. [What was not changed](#what-was-not-changed)

---

## Overview

| Layer | File | Responsibility |
|-------|------|----------------|
| Game | `game.js` | Blockrain setup, theme, sizing, `BlockrainGame` lifecycle API |
| Face | `faceController.js` | Face presence, countdown, auto pause/resume, session FSM |
| Hands | `gesture.js` | MediaPipe Hands, gesture → keyboard events, camera |
| Engine | `blockrain.jquery.js` | Tetris engine (unchanged internals) |
| UI | `index.html`, `style.css` | Layout, HUD, webcam preview |

**Design principle:** Face controls *starting* the game. Hands control *how* you play. In **kiosk mode**, leaving the camera ends the session after a grace period — the game is never paused or resumed.

**Session rule:** `startGame()` is only called from the face flow when `state === WAITING`, `gameStarted === false`, and Blockrain is not in an active session. While `PLAYING`, presence logic monitors face **and** hand; if both are absent for 5 seconds the session ends completely and the board resets.

---

## Requirements

- **Browser:** Chrome or Edge (desktop recommended)
- **Context:** HTTPS or `localhost` (required for `getUserMedia`)
- **Camera:** Webcam with user permission
- **Network:** CDN access for jQuery and MediaPipe scripts

---

## Quick start

1. Serve the project folder over HTTP (not `file://`).

   ```bash
   python -m http.server 8080
   ```

2. Open `http://localhost:8080/index.html`

3. Allow camera access when prompted.

4. Stand in front of the camera until the HUD shows **Player detected** → **Starting in 3…2…1…** → **Playing**, then use hand gestures.

Manual **Play** on the board still works if face detection is unavailable.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        index.html                            │
│  #webcam (video)  ← shared by face + hand pipelines         │
│  #webcam-overlay  ← hand zone HUD + landmarks only          │
│  #status-player   ← face lifecycle HUD                      │
│  #tetris-game     ← Blockrain board (.game)                 │
└─────────────────────────────────────────────────────────────┘
         │                    │                    │
         ▼                    ▼                    ▼
   faceController.js     gesture.js           game.js
   Face Detection        MediaPipe Hands      Blockrain + theme
   state machine         keyboard events      start/pause/resume
         │                    │                    │
         └────────────────────┴────────────────────┘
                              │
                    BlockrainGame / FaceController /
                    GestureController (window globals)
```

### Camera ownership

- **`gesture.js`** acquires the camera (`getUserMedia`), attaches it to `#webcam`, and starts the hand loop.
- After the stream is ready, it calls `FaceController.start(video)` so face detection uses the **same** video element (no second camera request).

### Separation of concerns

| Module | Does | Does not |
|--------|------|----------|
| `faceController.js` | Detect face yes/no, timers, countdown, kiosk session timeout | Hand landmarks, Blockrain theme |
| `gesture.js` | Hand tracking, gestures, overlay drawing | Face detection, game start logic |
| `game.js` | Blockrain config, `BlockrainGame.*` helpers | MediaPipe |
| `blockrain.jquery.js` | Tetris rules, render, pause flag | Gestures or face |

---

## File structure

```
blockrain/
├── index.html
├── game.js
├── faceController.js
├── gesture.js
├── style.css
├── blockrain.jquery.js
├── blockrain.css
├── play-button.css
├── assets/blocks/remix-logo.svg
└── docs/
    └── GESTURE_TETRIS.md
```

---

## Script load order

Order in `index.html` matters:

1. jQuery
2. `blockrain.jquery.js`
3. `@mediapipe/camera_utils`
4. `@mediapipe/drawing_utils`
5. `@mediapipe/hands`
6. `@mediapipe/face_detection`
7. `game.js` → `window.BlockrainGame`
8. `faceController.js` → `window.FaceController`
9. `gesture.js` → camera + `window.GestureController`

**Not used:** FaceMesh, Holistic, TensorFlow.js, or external face APIs.

---

## Player flow (kiosk mode)

| Phase | HUD | Game | Gestures |
|-------|-----|------|----------|
| 1. Lobby | Waiting for player | Start screen | Off |
| 2. Detected | Player detected | Idle | Off |
| 3. Countdown | Starting in 3…2…1… | Idle until end | Off |
| 4. Playing | Playing | Running | On |
| 5. Grace | Player missing / Session ending in N… | **Still running** (not paused) | On |
| 6. Timeout | Thanks for playing! / Next player step forward | Board reset | Off |
| 7. Lobby | Waiting for player | Start screen | Off |

**Player present** when `faceDetected === true` **OR** `handDetected === true`.

**Player absent** when **both** face and hand are undetected → 5-second grace timer starts.

During grace: if face **or** hand returns → timer cancelled → back to **Playing** (game never paused).

After 5s with no face and no hand → session ends, board resets, thanks screen (3s), then lobby.

**Timings:** 2s face hold to start · 3s countdown before first start · 5s absence grace · 3s post-timeout message.

**Game over (natural):** `onGameOver()` → `WAITING`, `gameStarted = false`; next face starts a new session.

**Kiosk rule:** A new visitor never inherits the previous visitor's game. After timeout the next detected face always starts a completely new session.

---

## State machine

### States

| State | Description |
|-------|-------------|
| `WAITING` | Lobby; waiting for 2s face hold to begin countdown |
| `COUNTDOWN` | 3-2-1 before first `startGame()` of this session |
| `PLAYING` | Active session; game running |
| `PLAYER_MISSING` | Grace period — no face **and** no hand; game still running |
| `SESSION_ENDED` | Post-timeout thanks screen (3s) before returning to lobby |

**Removed:** `PAUSED`, `FACE_MISSING`, resume flow.

### Diagram

```
WAITING ──face 2s──► COUNTDOWN ──3-2-1──► PLAYING ──game over──► WAITING
   ▲                    │ cancel              │
   │                    │                     │ no face AND no hand
   │                    ▼                     ▼
   │                 WAITING            PLAYER_MISSING
   │                                        │
   │                          face OR hand returns
   │                                        │
   │                                        ▼
   │                                   PLAYING (continues)
   │                                        │
   │                          5s both absent │
   │                                        ▼
   └──────── 3s thanks ── SESSION_ENDED ◄───┘
```

### Exact state transitions

| From | Event | To | Side effects |
|------|-------|-----|--------------|
| `WAITING` | Face held 2s | `COUNTDOWN` | HUD: Starting in 3… |
| `WAITING` | Face lost before hold complete | `WAITING` | HUD: Waiting for player |
| `COUNTDOWN` | Countdown reaches 0 | `PLAYING` | `BlockrainGame.startGame()` |
| `COUNTDOWN` | Face lost | `WAITING` | Cancel countdown |
| `PLAYING` | No face AND no hand | `PLAYER_MISSING` | Start 5s grace; **do not pause** |
| `PLAYER_MISSING` | Face OR hand returns | `PLAYING` | Cancel grace; game continues |
| `PLAYER_MISSING` | 5s elapsed, still absent | `SESSION_ENDED` | `BlockrainGame.endSession()` |
| `SESSION_ENDED` | 3s elapsed | `WAITING` | HUD: Waiting for player |
| `PLAYING` | Blockrain game over | `WAITING` | `gameStarted = false` |

### Countdown rules (strict)

Countdown **may only** start when:

- `state === WAITING`
- `gameStarted === false`
- `BlockrainGame.isPlaying() === false`
- `isBlockrainSessionActive() === false` (board not in active session)

Countdown **must not** start when:

- `state` is `PLAYING`, `PLAYER_MISSING`, `SESSION_ENDED`, or `COUNTDOWN`
- Blockrain session is already active (resync via `onGameStarted()` instead)

### Session flag: `gameStarted`

| Event | `gameStarted` |
|-------|----------------|
| `onGameStarted()` / `markSessionStarted()` | `true` |
| `resetToWaiting()` / `onGameOver()` | `false` |

While `PLAYING`: face detection does **not** call `startGame()`, restart Blockrain, or start a new countdown.

### Guards and resync

| Mechanism | Purpose |
|-----------|---------|
| `gameStarted` | Blocks duplicate join flow for same session |
| `canStartNewGame()` / `canStartCountdown()` | WAITING + no session |
| `safeStartGame(fromCountdown)` | Only face path to `startGame()`; countdown uses `fromCountdown: true` |
| `isBlockrainSessionActive()` | Reads `_board.started && !gameover` on widget instance |
| `syncIfBlockrainActive()` | If board active but FSM in lobby → `onGameStarted()` (no `startGame`) |
| `FaceController.start()` | If game already running → `onGameStarted()`, not `resetToWaiting()` |
| `tickTimers` | If board still active but `isPlaying()` false → resync; if `board` null → skip (no reset) |
| `countdownActive` + timer cleanup | One countdown at a time |

### Where `startGame()` is called

Only inside `safeStartGame()` → `BlockrainGame.startGame()`, which itself returns early if `isPlaying()` is already true.

Manual **Play** uses `$game.blockrain('start')` directly; `onStart` calls `FaceController.onGameStarted()` to align the FSM.

---

## Hand gestures

Active only when `GestureController.setGameActive(true)` (playing session; including grace — game is not paused).

| Input | Zone | Action |
|-------|------|--------|
| Hand left / right | Lower ~65% | Move (~280ms cooldown) |
| Peace sign ✌️ | Upper ~35% | Rotate (~550ms) |
| Fist ✊ | Upper ~35% | Hard drop (~700ms) |
| Open palm / center | Lower zone | Move only |
| No hand | — | No action |

Gestures dispatch synthetic `KeyboardEvent` (arrow keys) on `document`.

Tuning: `gesture.js` — `COOLDOWN_MS`, `ZONE_LEFT`, `ZONE_RIGHT`, `ACTION_ZONE_Y`.

---

## Public APIs

### `window.BlockrainGame` (`game.js`)

| Member | Description |
|--------|-------------|
| `$el` | jQuery wrapper for `.game` |
| `getInstance()` | Widget instance: `$game.data('aerolab-blockrain')` |
| `isPlaying()` | `true` if `started && !gameover` (boolean; includes paused) |
| `startGame()` | `blockrain('start')` if not already playing |
| `pauseGame()` | `blockrain('pause')` + gestures off (legacy; not used in kiosk flow) |
| `resumeGame()` | `blockrain('resume')` + gestures on (legacy; not used in kiosk flow) |
| `endSession()` | Stop animation, clear board, reset score, show start screen, gestures off |

Callbacks:

- `onStart` / `onRestart` → gestures on + `FaceController.onGameStarted(reason)`
- `onGameOver` → gestures off + `FaceController.onGameOver()`

### `window.FaceController` (`faceController.js`)

| Method | Description |
|--------|-------------|
| `start(videoEl)` | Init face detection + rAF loop on shared video |
| `stop()` | Tear down timers and FaceDetection |
| `getState()` | `WAITING` \| `COUNTDOWN` \| `PLAYING` \| `PLAYER_MISSING` \| `SESSION_ENDED` |
| `onGameStarted(reason?)` | FSM → `PLAYING`, `gameStarted = true`, clear countdown |
| `onGameOver()` | FSM → `WAITING`, `gameStarted = false` |

### `window.GestureController` (`gesture.js`)

| Method | Description |
|--------|-------------|
| `setGameActive(boolean)` | Gate hand actions |
| `isHandDetected()` | `true` when MediaPipe sees a hand in the current frame |
| `stop()` | Stop camera and hands |

---

## Blockrain integration

### jQuery widget data key

Blockrain is registered as `$.widget('aerolab.blockrain', …)`. The instance is stored under:

```javascript
$game.data('aerolab-blockrain')  // correct
```

**Not** `data('blockrain')` — that always returns `undefined` and breaks `isPlaying()`, pause/resume, and face session detection.

`game.js` uses `getBlockrainInstance()` internally; `faceController.js` uses `BlockrainGame.getInstance()`.

### Lifecycle mapping

| Face action | Blockrain API |
|-------------|---------------|
| Countdown complete (new session) | `startGame()` → `blockrain('start')` |
| Session timeout (kiosk) | `endSession()` — clears board, shows start screen |
| Game over (natural) | Board stops; face FSM resets via `onGameOver` |

Kiosk mode does **not** call `pauseGame()` or `resumeGame()`. Grace period keeps the game running; timeout fully ends the session.

No simulated Play-button clicks.

---

## Configuration

### `faceController.js`

| Constant | Default | Purpose |
|----------|---------|---------|
| `FACE_HOLD_MS` | `2000` | Hold face to start countdown |
| `GRACE_MS` | `5000` | No face **and** no hand before session ends |
| `COUNTDOWN_SEC` | `3` | Pre-start countdown length |
| `SESSION_ENDED_MS` | `3000` | Thanks screen duration |
| `FACE_EVERY_N_FRAMES` | `5` | Face model throttle (higher = less CPU) |
| `FACE_DEBUG_LOG` | `true` | Console `[FACE STATE]` / `[COUNTDOWN]` logs |

Face Detection (`initFaceDetection`):

| Option | Default | Notes |
|--------|---------|-------|
| `model` | `"short"` | Use `"full"` for better range, more CPU |
| `minDetectionConfidence` | `0.5` | Lower = more sensitive |

### `gesture.js`

`COOLDOWN_MS`, `ZONE_LEFT`, `ZONE_RIGHT`, `ACTION_ZONE_Y`, `DBG` (hand debug logs).

---

## HUD reference

### Player (`#status-player`)

| Message | FSM / meaning |
|---------|----------------|
| Waiting for player | `WAITING` |
| Player detected | Face hold before countdown |
| Starting in N… | `COUNTDOWN` |
| Playing | `PLAYING` |
| Player missing / Session ending in N… | `PLAYER_MISSING` |
| Thanks for playing! / Next player step forward | `SESSION_ENDED` |
| Face detection unavailable — gestures still work | FaceDetection init failed |

CSS: `status-playing` (green), `status-warn` (amber for countdown/grace).

### Gesture HUD

| Element | Content |
|---------|---------|
| `#status-tracking` | Hand tracked / no hand |
| `#status-gesture` | Current gesture |
| `#status-fps` | Hand pipeline FPS |
| `#status-hand-x` | Smoothed hand X |

---

## Debugging

### Enable / disable logs

In `faceController.js`:

```javascript
var FACE_DEBUG_LOG = true;  // set false for production
```

### Console filters

| Filter | Shows |
|--------|--------|
| `FACE STATE` | Every FSM transition with reason |
| `COUNTDOWN` | Context when countdown starts or is blocked |
| `FACE] resync` | Board active but FSM was out of sync |
| `gesture debug` | Hand pipeline stats (`gesture.js`, `DBG`) |

### Expected healthy sequence

```text
[COUNTDOWN] starting { state: 'WAITING', isPlaying: false, gameStarted: false, board: { started: false, ... } }
[FACE STATE] WAITING -> COUNTDOWN reason: face detected hold complete
[FACE STATE] COUNTDOWN -> PLAYING reason: blockrain onStart
```

You should **not** see `PLAYING -> WAITING` immediately after start unless the game actually ended.

### Inspect state in console

```javascript
FaceController.getState();
BlockrainGame.isPlaying();
BlockrainGame.getInstance()._board;  // started, gameover, paused
```

### Breakpoints (DevTools)

| File | Function | When |
|------|----------|------|
| `faceController.js` | `onPresence` | Every face yes/no |
| `faceController.js` | `startCountdownSequence` | Countdown armed |
| `faceController.js` | `tickTimers` | Session reset / resync |
| `faceController.js` | `safeStartGame` | Before `startGame()` |
| `game.js` | `onStart` | Blockrain started |

### Known bad log pattern (fixed)

```text
isPlaying: undefined, board: null
COUNTDOWN -> PLAYING
PLAYING -> WAITING reason: tickTimers: game session ended
[COUNTDOWN] starting ...  (repeats)
```

**Cause:** Wrong jQuery data key `blockrain` instead of `aerolab-blockrain`. Fixed in `game.js` + `faceController.js`.

---

## Failsafes

| Scenario | Behavior |
|----------|----------|
| FaceDetection unavailable | HUD warning; hands + manual Play work |
| `faceDetection.send()` error | Logged; loop continues |
| Camera denied | Gesture HUD: camera denied message |
| No face AND no hand while playing | 5s grace; game keeps running; HUD countdown |
| Face or hand returns during grace | Timer cancelled; back to Playing |
| Grace expires | Session ends; board reset; thanks screen 3s → lobby |
| Face lost during countdown | Cancel → `WAITING` |
| Manual Play | `onGameStarted()` syncs FSM; no duplicate countdown if session active |
| Camera ready after Play already pressed | `FaceController.start` resyncs to `PLAYING` |
| Blockrain active but FSM in `WAITING` | `syncIfBlockrainActive()` |

---

## Verification checklist

- [ ] HTTPS or localhost; camera works
- [ ] No face → **Waiting for player**; gestures idle
- [ ] Face ~2s → **Player detected** → **Starting in 3…2…1…** → **Playing**
- [ ] Console: `isPlaying` is `false`/`true`, never `undefined`; `board` is an object after init
- [ ] No `PLAYING -> WAITING` right after start
- [ ] Hands move / rotate / drop in upper zone
- [ ] Leave frame (no face, no hand) → **Session ending in 5…4…3…**; game **keeps running**
- [ ] Return (face or hand) during grace → timer cancelled → **Playing**; board unchanged
- [ ] Do not return within 5s → **Thanks for playing!** → 3s → **Waiting for player**; board reset
- [ ] Next visitor face ~2s → brand new game (not previous board)
- [ ] Game over → **Waiting for player**; new face can start again
- [ ] Manual Play → **Playing** without countdown loop
- [ ] `FACE_DEBUG_LOG = false` silences face logs

---

## Troubleshooting

| Problem | Likely cause | Fix |
|---------|--------------|-----|
| Countdown while game already running | FSM desync or wrong `data()` key | Confirm `aerolab-blockrain`; check logs for `PLAYING -> WAITING` |
| `isPlaying: undefined`, `board: null` in logs | Old `data('blockrain')` bug | Use updated `game.js` / `faceController.js` |
| Loop: countdown → playing → waiting → countdown | `tickTimers` reset while board active | Fixed: resync + correct instance key |
| Game never auto-starts | Face not held 2s or poor light | Lighting; lower `minDetectionConfidence` |
| Countdown cancels instantly | Face flicker (one missed frame) | Lighting; hold still; consider debounce (future) |
| Gestures ignored | `gameActive` false | Wait for **Playing** or click Play |
| Game pauses too often | False face negatives | `model: "full"` or lower confidence threshold |
| High CPU | Two MediaPipe models | Raise `FACE_EVERY_N_FRAMES` |
| Chrome “message channel closed” | Browser extension | Unrelated; ignore or disable extensions |

---

## What was not changed

- **`blockrain.jquery.js`** — no internal edits
- **`gesture.js`** — hand logic preserved; camera hook + `gameActive` gate only
- **Architecture** — game / face / hands split unchanged
- **No** FaceMesh, Holistic, TensorFlow, or server-side face APIs

---

## Related

- Upstream Blockrain: root `README.md`
- Demo: http://aerolab.github.io/blockrain.js/
