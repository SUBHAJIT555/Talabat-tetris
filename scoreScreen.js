/**
 * Talabat-branded final score screen — kiosk game-over flow.
 */
(function () {
  "use strict";

  var SCORE_DISPLAY_MS = 6000;
  var THANKS_DISPLAY_MS = 3000;
  var COUNT_UP_MS = 1500;

  var overlay = document.getElementById("score-overlay");
  var panel = document.getElementById("score-panel");
  var thanksPanel = document.getElementById("score-thanks");
  var elValue = document.getElementById("score-value");
  var elLevel = document.getElementById("score-level");
  var elLevelTitle = document.getElementById("score-level-title");
  var elPraise = document.getElementById("score-praise");
  var elMessage = document.getElementById("score-message");

  var flowTimeouts = [];
  var countUpRaf = null;
  var active = false;

  function clearFlow() {
    flowTimeouts.forEach(function (id) {
      clearTimeout(id);
    });
    flowTimeouts = [];
    if (countUpRaf) {
      cancelAnimationFrame(countUpRaf);
      countUpRaf = null;
    }
  }

  function schedule(fn, ms) {
    flowTimeouts.push(setTimeout(fn, ms));
  }

  function hideBlockrainGameOver() {
    if (!window.BlockrainGame || !window.BlockrainGame.getInstance) {
      return;
    }
    var instance = window.BlockrainGame.getInstance();
    if (instance && instance._$gameover) {
      instance._$gameover.hide();
    }
  }

  function animateScore(target, onDone) {
    if (!elValue) {
      if (onDone) {
        onDone();
      }
      return;
    }

    var startTime = null;

    function frame(ts) {
      if (!startTime) {
        startTime = ts;
      }
      var progress = Math.min(1, (ts - startTime) / COUNT_UP_MS);
      var eased = 1 - Math.pow(1 - progress, 3);
      elValue.textContent = String(Math.floor(target * eased));
      if (progress < 1) {
        countUpRaf = requestAnimationFrame(frame);
      } else {
        elValue.textContent = String(target);
        countUpRaf = null;
        if (onDone) {
          onDone();
        }
      }
    }

    elValue.textContent = "0";
    countUpRaf = requestAnimationFrame(frame);
  }

  function showScorePhase(score, levelInfo) {
    if (!overlay || !panel || !thanksPanel) {
      return;
    }

    hideBlockrainGameOver();

    if (elLevel) {
      elLevel.textContent = String(levelInfo.level);
    }
    if (elLevelTitle) {
      elLevelTitle.textContent = levelInfo.title;
    }
    if (elPraise) {
      elPraise.textContent = levelInfo.gameOverPraise;
    }
    if (elMessage) {
      elMessage.textContent = levelInfo.gameOverMessage;
    }

    panel.hidden = false;
    thanksPanel.hidden = true;
    overlay.hidden = false;
    overlay.setAttribute("aria-hidden", "false");
    overlay.classList.add("is-visible");

    animateScore(score);
  }

  function showThanksPhase() {
    if (!panel || !thanksPanel) {
      return;
    }
    panel.hidden = true;
    thanksPanel.hidden = false;
  }

  function hideOverlay() {
    if (!overlay) {
      return;
    }
    overlay.hidden = true;
    overlay.setAttribute("aria-hidden", "true");
    overlay.classList.remove("is-visible");
    if (panel) {
      panel.hidden = false;
    }
    if (thanksPanel) {
      thanksPanel.hidden = true;
    }
  }

  function finishFlow() {
    active = false;
    clearFlow();
    hideOverlay();
    if (
      window.FaceController &&
      window.FaceController.onScoreFlowComplete
    ) {
      window.FaceController.onScoreFlowComplete();
    }
  }

  function show(score, levelInfo) {
    if (active) {
      clearFlow();
      hideOverlay();
    }

    active = true;
    clearFlow();

    if (!levelInfo && window.LevelSystem) {
      levelInfo = window.LevelSystem.onGameOver();
    }
    if (!levelInfo && window.LevelSystem) {
      levelInfo = window.LevelSystem.getLevelByRows(0);
    }
    if (!levelInfo) {
      levelInfo = {
        level: 1,
        title: "Getting Started",
        gameOverPraise: "Great start!",
        gameOverMessage: "Thanks for playing!",
      };
    }

    showScorePhase(score, levelInfo);

    schedule(function () {
      showThanksPhase();
      if (window.FaceController && window.FaceController.onScoreThanks) {
        window.FaceController.onScoreThanks();
      }
    }, SCORE_DISPLAY_MS);

    schedule(finishFlow, SCORE_DISPLAY_MS + THANKS_DISPLAY_MS);
  }

  function cancel() {
    if (!active) {
      return;
    }
    active = false;
    clearFlow();
    hideOverlay();
  }

  window.ScoreScreen = {
    show: show,
    cancel: cancel,
  };
})();
