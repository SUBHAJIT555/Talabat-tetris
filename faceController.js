/**
 * Face + hand presence controller — kiosk session lifecycle.
 * Uses @mediapipe/face_detection (presence only, no landmarks).
 */
(function () {
  "use strict";

  var STATES = {
    WAITING: "WAITING",
    INTRO: "INTRO",
    COUNTDOWN: "COUNTDOWN",
    PLAYING: "PLAYING",
    PLAYER_MISSING: "PLAYER_MISSING",
    SCORE_SCREEN: "SCORE_SCREEN",
    SESSION_ENDED: "SESSION_ENDED",
  };

  var FACE_HOLD_MS = 2000;
  var GRACE_MS = 5000;
  var SESSION_ENDED_MS = 3000;
  var FACE_EVERY_N_FRAMES = 5;
  /** Set false to silence [FACE STATE] / [COUNTDOWN] logs. */
  var FACE_DEBUG_LOG = true;

  var state = STATES.WAITING;
  var video = null;
  var faceDetection = null;
  var faceDetectionOk = false;
  var rafId = null;
  var faceDetecting = false;
  var frameSkip = 0;
  var facePresentSince = null;
  var playerAbsentSince = null;
  var introActive = false;
  var sessionEndedTimeout = null;
  var lastFaceSeen = false;
  /** True once a session has started; cleared on game over / session timeout. */
  var gameStarted = false;

  var elPlayer = document.getElementById("status-player");

  function now() {
    return performance.now();
  }

  function faceLog() {
    if (FACE_DEBUG_LOG) {
      console.log.apply(console, arguments);
    }
  }

  function transitionState(newState, reason) {
    var old = state;
    if (old === newState) {
      return;
    }
    faceLog("[FACE STATE]", old, "->", newState, "reason:", reason);
    state = newState;
  }

  function getBlockrainInstance() {
    if (window.BlockrainGame && window.BlockrainGame.getInstance) {
      return window.BlockrainGame.getInstance();
    }
    if (window.BlockrainGame && window.BlockrainGame.$el) {
      return window.BlockrainGame.$el.data("aerolab-blockrain") || null;
    }
    return null;
  }

  function getBlockrainBoard() {
    var instance = getBlockrainInstance();
    return instance && instance._board ? instance._board : null;
  }

  /** Board-level session check (avoids FSM desync when isPlaying() flickers). */
  function isBlockrainSessionActive() {
    var board = getBlockrainBoard();
    return !!(board && board.started && !board.gameover);
  }

  function isBlockrainPlaying() {
    if (!window.BlockrainGame || !window.BlockrainGame.isPlaying) {
      return false;
    }
    return !!window.BlockrainGame.isPlaying();
  }

  function isHandDetected() {
    return !!(
      window.GestureController &&
      window.GestureController.isHandDetected &&
      window.GestureController.isHandDetected()
    );
  }

  function isPlayerPresent() {
    return lastFaceSeen || isHandDetected();
  }

  function logCountdownContext(tag) {
    var board = getBlockrainBoard();
    faceLog(tag, {
      state: state,
      isPlaying: isBlockrainPlaying(),
      gameStarted: gameStarted,
      introActive: introActive,
      faceDetected: lastFaceSeen,
      handDetected: isHandDetected(),
      board: board
        ? {
            started: board.started,
            gameover: board.gameover,
            paused: board.paused,
          }
        : null,
    });
  }

  function setHud(text) {
    if (!elPlayer) {
      return;
    }
    elPlayer.textContent = text;
    elPlayer.className = "status-badge status-off";
    if (state === STATES.PLAYING) {
      elPlayer.className = "status-badge status-playing";
    } else if (
      state === STATES.INTRO ||
      state === STATES.COUNTDOWN ||
      state === STATES.PLAYER_MISSING ||
      state === STATES.SCORE_SCREEN
    ) {
      elPlayer.className = "status-badge status-warn";
    }
  }

  function clearIntro() {
    introActive = false;
    if (window.GameStartIntro && window.GameStartIntro.cancel) {
      window.GameStartIntro.cancel();
    }
  }

  function clearSessionEndedTimer() {
    if (sessionEndedTimeout) {
      clearTimeout(sessionEndedTimeout);
      sessionEndedTimeout = null;
    }
  }

  /** Align FSM with an already-running Blockrain session (no startGame). */
  function syncIfBlockrainActive(reason) {
    if (!isBlockrainSessionActive()) {
      return false;
    }
    if (state === STATES.PLAYING && gameStarted) {
      return true;
    }
    onGameStarted(reason || "resync: blockrain session active");
    return true;
  }

  function canStartNewGame() {
    if (state !== STATES.WAITING) {
      return false;
    }
    if (gameStarted) {
      return false;
    }
    if (isBlockrainPlaying() || isBlockrainSessionActive()) {
      return false;
    }
    return true;
  }

  function canStartIntro() {
    if (introActive) {
      return false;
    }
    if (state !== STATES.WAITING) {
      return false;
    }
    if (gameStarted) {
      return false;
    }
    if (isBlockrainPlaying() || isBlockrainSessionActive()) {
      syncIfBlockrainActive("canStartIntro: blockrain already active");
      return false;
    }
    return true;
  }

  function markSessionStarted() {
    gameStarted = true;
    facePresentSince = null;
    playerAbsentSince = null;
    transitionState(STATES.PLAYING, "intro complete / startGame ok");
    setHud("Playing");
  }

  function safeStartGame(fromCountdown) {
    if (fromCountdown) {
      if (gameStarted || isBlockrainPlaying() || isBlockrainSessionActive()) {
        return false;
      }
      if (state !== STATES.INTRO && state !== STATES.COUNTDOWN) {
        return false;
      }
    } else if (!canStartNewGame()) {
      return false;
    }
    if (!window.BlockrainGame || !window.BlockrainGame.startGame) {
      return false;
    }
    window.BlockrainGame.startGame();
    if (isBlockrainPlaying()) {
      markSessionStarted();
      return true;
    }
    return false;
  }

  function resetToWaiting(reason) {
    clearIntro();
    clearSessionEndedTimer();
    facePresentSince = null;
    playerAbsentSince = null;
    gameStarted = false;
    transitionState(STATES.WAITING, reason || "reset to waiting");
    setHud("Waiting for player");
  }

  function endSession(reason) {
    clearIntro();
    facePresentSince = null;
    playerAbsentSince = null;
    gameStarted = false;

    if (window.BlockrainGame && window.BlockrainGame.endSession) {
      window.BlockrainGame.endSession();
    }

    transitionState(STATES.SESSION_ENDED, reason || "session timeout");
    setHud("Thanks for Playing!\nNext Rider Step Forward");

    clearSessionEndedTimer();
    sessionEndedTimeout = setTimeout(function () {
      sessionEndedTimeout = null;
      resetToWaiting("session ended screen complete");
    }, SESSION_ENDED_MS);
  }

  function startIntroSequence() {
    if (
      state !== STATES.WAITING ||
      gameStarted ||
      isBlockrainPlaying() ||
      isBlockrainSessionActive()
    ) {
      logCountdownContext("[INTRO] blocked");
      if (isBlockrainSessionActive()) {
        syncIfBlockrainActive("startIntro blocked: session active");
      }
      return;
    }
    if (!canStartIntro()) {
      return;
    }
    if (!window.GameStartIntro || !window.GameStartIntro.play) {
      startCountdownFallback();
      return;
    }

    logCountdownContext("[INTRO] starting video + countdown");

    introActive = true;
    transitionState(STATES.INTRO, "face detected hold complete");
    setHud("Get ready…");

    window.GameStartIntro.play({
      onComplete: function () {
        introActive = false;
        if (state !== STATES.INTRO) {
          return;
        }
        if (isBlockrainPlaying() || isBlockrainSessionActive()) {
          onGameStarted("intro end: game already active");
          return;
        }
        if (!safeStartGame(true)) {
          cancelIntro("intro end: safeStartGame failed");
        }
      },
      onCancel: function () {
        introActive = false;
      },
    });
  }

  /** Fallback if intro module missing. */
  function startCountdownFallback() {
    introActive = true;
    transitionState(STATES.INTRO, "intro fallback");
    setHud("Starting…");
    setTimeout(function () {
      introActive = false;
      if (state === STATES.INTRO && safeStartGame(true)) {
        return;
      }
      if (state === STATES.INTRO) {
        cancelIntro("fallback start failed");
      }
    }, 3000);
  }

  function cancelIntro(reason) {
    if (!introActive && state !== STATES.INTRO) {
      return;
    }
    clearIntro();
    transitionState(STATES.WAITING, reason || "intro cancelled");
    facePresentSince = null;
    setHud("Waiting for player");
  }

  function updatePlayerPresence() {
    if (
      state !== STATES.PLAYING &&
      state !== STATES.PLAYER_MISSING
    ) {
      return;
    }

    var t = now();
    var present = isPlayerPresent();

    if (present) {
      if (state === STATES.PLAYER_MISSING) {
        playerAbsentSince = null;
        transitionState(STATES.PLAYING, "face or hand returned during grace");
        setHud("Playing");
      }
      return;
    }

    if (state === STATES.PLAYING) {
      playerAbsentSince = t;
      transitionState(STATES.PLAYER_MISSING, "no face and no hand");
      setHud("Player missing\nSession ending in 5…");
    }
  }

  function onFacePresence(detected) {
    lastFaceSeen = detected;
    var t = now();

    switch (state) {
      case STATES.WAITING:
        if (!canStartNewGame()) {
          syncIfBlockrainActive("onPresence WAITING: blockrain active");
          facePresentSince = null;
          return;
        }
        if (!detected) {
          facePresentSince = null;
          setHud("Waiting for player");
          return;
        }
        if (!facePresentSince) {
          facePresentSince = t;
          setHud("Player detected");
          return;
        }
        if (t - facePresentSince >= FACE_HOLD_MS) {
          facePresentSince = null;
          startIntroSequence();
        }
        break;

      case STATES.INTRO:
        if (!detected) {
          cancelIntro("face lost during intro");
        }
        break;

      case STATES.COUNTDOWN:
        if (!detected) {
          cancelIntro("face lost during countdown");
        }
        break;

      case STATES.SESSION_ENDED:
      case STATES.SCORE_SCREEN:
        break;

      default:
        updatePlayerPresence();
        break;
    }
  }

  function tickTimers() {
    var t = now();

    updatePlayerPresence();

    if (
      (state === STATES.PLAYING || state === STATES.PLAYER_MISSING) &&
      gameStarted &&
      !isBlockrainPlaying()
    ) {
      var board = getBlockrainBoard();
      if (!board) {
        return;
      }
      if (board.started && !board.gameover) {
        faceLog(
          "[FACE] resync: isPlaying() false but board still active",
          board,
        );
        onGameStarted("tickTimers: resync board active");
        return;
      }
      resetToWaiting("tickTimers: game session ended");
      return;
    }

    if (state === STATES.PLAYER_MISSING && playerAbsentSince) {
      var elapsed = t - playerAbsentSince;
      var remaining = Math.ceil((GRACE_MS - elapsed) / 1000);
      if (remaining > 0) {
        setHud("Player missing\nSession ending in " + remaining + "…");
      } else {
        endSession("player absent grace elapsed");
      }
    }

    if (state === STATES.WAITING && facePresentSince && lastFaceSeen) {
      if (!canStartNewGame()) {
        syncIfBlockrainActive("tickTimers WAITING: blockrain active");
        facePresentSince = null;
        return;
      }
      if (t - facePresentSince >= FACE_HOLD_MS) {
        facePresentSince = null;
        startIntroSequence();
      }
    }
  }

  function onFaceResults(results) {
    var detected = false;
    try {
      detected = results && results.detections && results.detections.length > 0;
    } catch (err) {
      console.warn("[faceController] results parse error:", err);
      return;
    }
    onFacePresence(detected);
  }

  function initFaceDetection() {
    try {
      if (typeof FaceDetection === "undefined") {
        throw new Error("FaceDetection script not loaded");
      }
      faceDetection = new FaceDetection({
        locateFile: function (file) {
          return (
            "https://cdn.jsdelivr.net/npm/@mediapipe/face_detection/" + file
          );
        },
      });
      faceDetection.setOptions({
        model: "short",
        minDetectionConfidence: 0.5,
      });
      faceDetection.onResults(onFaceResults);
      faceDetectionOk = true;
      return true;
    } catch (err) {
      console.warn("[faceController] init failed:", err);
      faceDetectionOk = false;
      setHud("Face detection unavailable — gestures still work");
      return false;
    }
  }

  function processFaceFrame() {
    rafId = requestAnimationFrame(processFaceFrame);
    tickTimers();

    if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      return;
    }

    if (!faceDetectionOk || !faceDetection) {
      return;
    }

    frameSkip += 1;
    if (frameSkip % FACE_EVERY_N_FRAMES !== 0) {
      return;
    }

    if (faceDetecting) {
      return;
    }

    faceDetecting = true;
    Promise.resolve(faceDetection.send({ image: video }))
      .catch(function (err) {
        console.warn("[faceController] send error:", err);
      })
      .finally(function () {
        faceDetecting = false;
      });
  }

  function start(videoEl) {
    if (rafId) {
      return;
    }
    video = videoEl;
    initFaceDetection();
    if (isBlockrainPlaying() || isBlockrainSessionActive()) {
      onGameStarted("FaceController.start: game already running");
    } else {
      resetToWaiting("FaceController.start: initial");
    }
    processFaceFrame();
  }

  function stop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    clearIntro();
    clearSessionEndedTimer();
    if (faceDetection) {
      try {
        faceDetection.close();
      } catch (e) {
        /* ignore */
      }
      faceDetection = null;
    }
  }

  function onGameStarted(reason) {
    clearIntro();
    gameStarted = true;
    facePresentSince = null;
    playerAbsentSince = null;
    transitionState(STATES.PLAYING, reason || "blockrain onStart");
    setHud("Playing");
  }

  function onGameOver(score, levelInfo) {
    gameStarted = false;
    playerAbsentSince = null;
    facePresentSince = null;

    if (window.ScoreScreen && window.ScoreScreen.show) {
      transitionState(STATES.SCORE_SCREEN, "blockrain game over");
      setHud("Run complete");
      window.ScoreScreen.show(score, levelInfo);
      return;
    }

    resetToWaiting("blockrain game over");
  }

  function onScoreThanks() {
    transitionState(STATES.SESSION_ENDED, "score thanks screen");
    setHud("Thanks for Playing!\nNext Rider Step Forward");
  }

  function onScoreFlowComplete() {
    if (window.BlockrainGame && window.BlockrainGame.endSession) {
      window.BlockrainGame.endSession();
    }
    resetToWaiting("score flow complete");
  }

  window.FaceController = {
    start: start,
    stop: stop,
    getState: function () {
      return state;
    },
    onGameStarted: onGameStarted,
    onGameOver: onGameOver,
    onScoreThanks: onScoreThanks,
    onScoreFlowComplete: onScoreFlowComplete,
  };
})();
