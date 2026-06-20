/**
 * Row-based level progression — speed from rows cleared, not time.
 */
(function () {
  "use strict";

  var BASE_SPEED = 18;
  var BASE_DROP_DELAY = 5;
  var LEVEL_UP_MS = 1500;
  var MAX_LEVEL = 5;

  var LEVELS = [
    {
      level: 1,
      minRows: 0,
      maxRows: 2,
      title: "Getting Started",
      speedMultiplier: 1.0,
      gameOverPraise: "Great start!",
      gameOverMessage:
        "Every delivery journey begins with the first step.\n\nStep forward and give it another go.",
    },
    {
      level: 2,
      minRows: 3,
      maxRows: 5,
      title: "On The Move",
      speedMultiplier: 1.15,
      gameOverPraise: "Nice run!",
      gameOverMessage:
        "You're finding your rhythm.\n\nKeep stacking and keep delivering.",
    },
    {
      level: 3,
      minRows: 6,
      maxRows: 8,
      title: "Delivery Expert",
      speedMultiplier: 1.3,
      gameOverPraise: "Great Job!",
      gameOverMessage:
        "You handled the pressure like a pro.\n\nGreat job out there.",
    },
    {
      level: 4,
      minRows: 9,
      maxRows: 12,
      title: "Talabat Pro",
      speedMultiplier: 1.45,
      gameOverPraise: "Well done!",
      gameOverMessage:
        "Outstanding performance.\n\nYou've mastered the route.",
    },
    {
      level: 5,
      minRows: 13,
      maxRows: Infinity,
      title: "Top Rider",
      speedMultiplier: 1.6,
      gameOverPraise: "Champion effort!",
      gameOverMessage:
        "Incredible run.\n\nYou've earned your place among today's best players.",
    },
  ];

  var rowsCleared = 0;
  var currentLevelInfo = null;
  var levelUpTimeout = null;

  var elDashboardLevel = document.getElementById("dashboard-level");
  var elDashboardTitle = document.getElementById("dashboard-level-title");
  var elLevelUpOverlay = document.getElementById("level-up-overlay");
  var elLevelUpNum = document.getElementById("level-up-num");
  var elLevelUpTitle = document.getElementById("level-up-title");

  function getLevelByRows(cleared) {
    var rows = Math.max(0, parseInt(cleared, 10) || 0);
    var i;
    for (i = LEVELS.length - 1; i >= 0; i -= 1) {
      if (rows >= LEVELS[i].minRows) {
        return {
          level: LEVELS[i].level,
          title: LEVELS[i].title,
          speedMultiplier: LEVELS[i].speedMultiplier,
          gameOverPraise: LEVELS[i].gameOverPraise,
          gameOverMessage: LEVELS[i].gameOverMessage,
        };
      }
    }
    return {
      level: 1,
      title: LEVELS[0].title,
      speedMultiplier: LEVELS[0].speedMultiplier,
      gameOverPraise: LEVELS[0].gameOverPraise,
      gameOverMessage: LEVELS[0].gameOverMessage,
    };
  }

  function getBlockrainInstance() {
    if (window.BlockrainGame && window.BlockrainGame.getInstance) {
      return window.BlockrainGame.getInstance();
    }
    return null;
  }

  function getRowsFromBoard() {
    var instance = getBlockrainInstance();
    if (!instance || !instance._board) {
      return rowsCleared;
    }
    return instance._board.lines || 0;
  }

  function applySpeed(multiplier) {
    var instance = getBlockrainInstance();
    if (!instance) {
      return;
    }
    var mult = Math.min(1.6, Math.max(1, multiplier || 1));
    var speed = BASE_SPEED * mult;
    instance.options.speed = speed;
    if (instance._board) {
      instance._board.animateDelay = 1000 / speed;
      instance._board.dropDelay = BASE_DROP_DELAY;
    }
  }

  function updateHud(levelInfo) {
    if (elDashboardLevel) {
      elDashboardLevel.textContent = String(levelInfo.level);
    }
    if (elDashboardTitle) {
      elDashboardTitle.textContent = levelInfo.title;
    }
  }

  function hideLevelUp() {
    if (levelUpTimeout) {
      clearTimeout(levelUpTimeout);
      levelUpTimeout = null;
    }
    if (elLevelUpOverlay) {
      elLevelUpOverlay.hidden = true;
      elLevelUpOverlay.classList.remove("is-visible");
      elLevelUpOverlay.setAttribute("aria-hidden", "true");
    }
  }

  function showLevelUp(levelInfo) {
    if (!elLevelUpOverlay) {
      return;
    }
    hideLevelUp();
    if (elLevelUpNum) {
      elLevelUpNum.textContent = String(levelInfo.level);
    }
    if (elLevelUpTitle) {
      elLevelUpTitle.textContent = levelInfo.title;
    }
    elLevelUpOverlay.hidden = false;
    elLevelUpOverlay.setAttribute("aria-hidden", "false");
    elLevelUpOverlay.classList.add("is-visible");
    levelUpTimeout = setTimeout(hideLevelUp, LEVEL_UP_MS);
  }

  function reset() {
    hideLevelUp();
    rowsCleared = 0;
    currentLevelInfo = getLevelByRows(0);
    applySpeed(currentLevelInfo.speedMultiplier);
    updateHud(currentLevelInfo);
  }

  function onGameStart() {
    reset();
  }

  function onLinesCleared() {
    var prevLevel = currentLevelInfo ? currentLevelInfo.level : 1;
    rowsCleared = getRowsFromBoard();
    var newLevel = getLevelByRows(rowsCleared);

    if (newLevel.level > prevLevel) {
      showLevelUp(newLevel);
    }

    currentLevelInfo = newLevel;
    applySpeed(newLevel.speedMultiplier);
    updateHud(newLevel);

    var instance = getBlockrainInstance();
    if (instance && instance._board) {
      instance._board.dropDelay = BASE_DROP_DELAY;
    }
  }

  function onGameOver() {
    rowsCleared = getRowsFromBoard();
    currentLevelInfo = getLevelByRows(rowsCleared);
    updateHud(currentLevelInfo);
    return currentLevelInfo;
  }

  function getCurrentLevel() {
    if (!currentLevelInfo) {
      currentLevelInfo = getLevelByRows(rowsCleared);
    }
    return currentLevelInfo;
  }

  currentLevelInfo = getLevelByRows(0);
  updateHud(currentLevelInfo);

  window.LevelSystem = {
    LEVELS: LEVELS,
    BASE_SPEED: BASE_SPEED,
    MAX_LEVEL: MAX_LEVEL,
    getLevelByRows: getLevelByRows,
    getRowsCleared: function () {
      return rowsCleared;
    },
    getCurrentLevel: getCurrentLevel,
    onGameStart: onGameStart,
    onLinesCleared: onLinesCleared,
    onGameOver: onGameOver,
    reset: reset,
    applySpeed: applySpeed,
    hideLevelUp: hideLevelUp,
  };
})();
