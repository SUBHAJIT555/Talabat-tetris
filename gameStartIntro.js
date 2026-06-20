/**
 * Pre-game intro: Talabat video → 3-2-1 → Let's play! → onComplete.
 */
(function () {
  "use strict";

  var VIDEO_SRC = "assets/talabat-game-start.webm";
  var COUNTDOWN_SEC = 3;
  var GO_HOLD_MS = 1400;
  var VIDEO_MAX_MS = 45000;

  var elRoot = document.getElementById("pre-game-intro");
  var elVideo = document.getElementById("pre-game-video");
  var elCountdown = document.getElementById("pre-game-countdown");
  var elNum = document.getElementById("pre-game-countdown-num");
  var elGo = document.getElementById("pre-game-countdown-go");

  var active = false;
  var cancelled = false;
  var onCompleteCb = null;
  var onCancelCb = null;
  var timers = [];
  var videoMaxTimer = null;

  function clearTimers() {
    timers.forEach(function (id) {
      clearTimeout(id);
    });
    timers = [];
    if (videoMaxTimer) {
      clearTimeout(videoMaxTimer);
      videoMaxTimer = null;
    }
  }

  function schedule(fn, ms) {
    var id = setTimeout(fn, ms);
    timers.push(id);
    return id;
  }

  function hideAll() {
    if (!elRoot) {
      return;
    }
    elRoot.classList.remove("is-visible");
    elRoot.setAttribute("hidden", "");
    elRoot.setAttribute("aria-hidden", "true");
    if (elVideo) {
      elVideo.classList.remove("is-visible");
      elVideo.pause();
      elVideo.currentTime = 0;
    }
    if (elCountdown) {
      elCountdown.setAttribute("hidden", "");
      elCountdown.setAttribute("aria-hidden", "true");
      elCountdown.classList.remove("is-visible");
    }
    if (elNum) {
      elNum.hidden = false;
      elNum.classList.remove("pre-game-countdown__num--pop");
    }
    if (elGo) {
      elGo.setAttribute("hidden", "");
      elGo.classList.remove("pre-game-countdown__go--pop");
    }
  }

  function showRoot() {
    if (!elRoot) {
      return;
    }
    elRoot.removeAttribute("hidden");
    elRoot.setAttribute("aria-hidden", "false");
    requestAnimationFrame(function () {
      elRoot.classList.add("is-visible");
    });
  }

  function finishComplete() {
    if (!active || cancelled) {
      return;
    }
    active = false;
    clearTimers();
    hideAll();
    var cb = onCompleteCb;
    onCompleteCb = null;
    onCancelCb = null;
    if (cb) {
      cb();
    }
  }

  function finishCancel() {
    if (!active) {
      return;
    }
    cancelled = true;
    active = false;
    clearTimers();
    hideAll();
    var cb = onCancelCb;
    onCompleteCb = null;
    onCancelCb = null;
    if (cb) {
      cb();
    }
  }

  function showCountdownNumber(n) {
    if (!elCountdown || !elNum) {
      return;
    }
    elNum.textContent = String(n);
    elNum.hidden = false;
    elNum.classList.remove("pre-game-countdown__num--pop");
    void elNum.offsetWidth;
    elNum.classList.add("pre-game-countdown__num--pop");
  }

  function runCountdown() {
    if (!active || cancelled) {
      return;
    }
    if (elVideo) {
      elVideo.classList.remove("is-visible");
      elVideo.pause();
    }
    if (elCountdown) {
      elCountdown.removeAttribute("hidden");
      elCountdown.setAttribute("aria-hidden", "false");
      requestAnimationFrame(function () {
        elCountdown.classList.add("is-visible");
      });
    }
    if (elGo) {
      elGo.setAttribute("hidden", "");
    }

    var step = COUNTDOWN_SEC;

    function tick() {
      if (!active || cancelled) {
        return;
      }
      if (step > 0) {
        showCountdownNumber(step);
        step -= 1;
        schedule(tick, 1000);
        return;
      }
      if (elNum) {
        elNum.hidden = true;
        elNum.classList.remove("pre-game-countdown__num--pop");
      }
      if (elGo) {
        elGo.removeAttribute("hidden");
        elGo.classList.remove("pre-game-countdown__go--pop");
        void elGo.offsetWidth;
        elGo.classList.add("pre-game-countdown__go--pop");
      }
      schedule(finishComplete, GO_HOLD_MS);
    }

    tick();
  }

  function startVideoPhase() {
    if (!active || cancelled || !elVideo) {
      runCountdown();
      return;
    }

    elVideo.currentTime = 0;
    elVideo.classList.add("is-visible");

    function onVideoDone() {
      elVideo.removeEventListener("ended", onVideoDone);
      elVideo.removeEventListener("error", onVideoError);
      if (videoMaxTimer) {
        clearTimeout(videoMaxTimer);
        videoMaxTimer = null;
      }
      runCountdown();
    }

    function onVideoError() {
      elVideo.removeEventListener("ended", onVideoDone);
      elVideo.removeEventListener("error", onVideoError);
      if (videoMaxTimer) {
        clearTimeout(videoMaxTimer);
        videoMaxTimer = null;
      }
      runCountdown();
    }

    elVideo.addEventListener("ended", onVideoDone);
    elVideo.addEventListener("error", onVideoError);

    videoMaxTimer = setTimeout(function () {
      videoMaxTimer = null;
      onVideoDone();
    }, VIDEO_MAX_MS);

    var playPromise = elVideo.play();
    if (playPromise && typeof playPromise.then === "function") {
      playPromise.catch(function () {
        onVideoError();
      });
    }
  }

  function play(options) {
    options = options || {};
    if (active) {
      cancel();
    }
    if (!elRoot) {
      if (options.onComplete) {
        options.onComplete();
      }
      return;
    }

    active = true;
    cancelled = false;
    onCompleteCb = options.onComplete || null;
    onCancelCb = options.onCancel || null;

    showRoot();
    if (elCountdown) {
      elCountdown.setAttribute("hidden", "");
      elCountdown.classList.remove("is-visible");
    }
    startVideoPhase();
  }

  function cancel() {
    if (!active) {
      hideAll();
      return;
    }
    finishCancel();
  }

  function isActive() {
    return active;
  }

  window.GameStartIntro = {
    play: play,
    cancel: cancel,
    isActive: isActive,
  };
})();
