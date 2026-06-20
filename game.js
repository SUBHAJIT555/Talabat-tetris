/**
 * Blockrain.js game setup — custom theme, medium speed, responsive layout.
 */
(function () {
  'use strict';

  var BRAND_ORANGE = '#F55905';

  /** All tetrominoes use one color via primary + secondary. */
  var gestureTheme = {
    background: '#0a0c10',
    backgroundGrid: '#161b26',
    primary: BRAND_ORANGE,
    secondary: BRAND_ORANGE,
    stroke: '#1e2636',
    innerStroke: '#2d3748',
    blocks: {
      line: BRAND_ORANGE,
      square: BRAND_ORANGE,
      arrow: BRAND_ORANGE,
      rightHook: BRAND_ORANGE,
      leftHook: BRAND_ORANGE,
      rightZag: BRAND_ORANGE,
      leftZag: BRAND_ORANGE
    }
  };

  /** Display ratio width:height — 100cm × 200cm → 1:2 */
  var GAME_HEIGHT_RATIO = 2;

  var $game = $('.game');
  /** jQuery UI widget instance key (see $.widget('aerolab.blockrain') in blockrain.jquery.js). */
  var BLOCKRAIN_DATA_KEY = 'aerolab-blockrain';

  var PIECE_LABELS = {
    line: 'I-piece',
    square: 'O-piece',
    arrow: 'T-piece',
    leftHook: 'L-piece',
    rightHook: 'J-piece',
    leftZag: 'Z-piece',
    rightZag: 'S-piece'
  };

  var nextPreviewEl = document.getElementById('next-block-preview');
  var nextCanvas = document.getElementById('next-block-canvas');
  var nextNameEl = document.getElementById('next-block-name');
  var nextCtx = nextCanvas ? nextCanvas.getContext('2d') : null;
  var dashboardScoreEl = document.getElementById('dashboard-score');
  var PREVIEW_CELL = 22;

  function syncDashboardScore() {
    if (!dashboardScoreEl) {
      return;
    }
    var score = 0;
    try {
      score = $game.blockrain('score');
    } catch (e) {
      score = 0;
    }
    dashboardScoreEl.textContent = String(score);
  }

  function getBlockrainInstance() {
    return $game.data(BLOCKRAIN_DATA_KEY) || null;
  }

  function getNextPiece() {
    var instance = getBlockrainInstance();
    if (!instance || !instance._board) {
      return null;
    }
    var board = instance._board;
    if (!board.started || board.gameover || !board.next) {
      return null;
    }
    return board.next;
  }

  function drawNextBlockPreview() {
    if (!nextCtx || !nextPreviewEl) {
      return;
    }

    var next = getNextPiece();
    var w = nextCanvas.width;
    var h = nextCanvas.height;

    nextCtx.clearRect(0, 0, w, h);

    if (!next) {
      nextPreviewEl.classList.add('is-empty');
      if (nextNameEl) {
        nextNameEl.textContent = '';
      }
      return;
    }

    nextPreviewEl.classList.remove('is-empty');

    var blocks = next.getBlocks();
    var minX = 999;
    var maxX = -999;
    var minY = 999;
    var maxY = -999;
    var i;

    for (i = 0; i < blocks.length; i += 2) {
      if (blocks[i] < minX) {
        minX = blocks[i];
      }
      if (blocks[i] > maxX) {
        maxX = blocks[i];
      }
      if (blocks[i + 1] < minY) {
        minY = blocks[i + 1];
      }
      if (blocks[i + 1] > maxY) {
        maxY = blocks[i + 1];
      }
    }

    var pieceW = maxX - minX + 1;
    var pieceH = maxY - minY + 1;
    var offsetX = Math.floor((4 - pieceW) / 2) - minX;
    var offsetY = Math.floor((4 - pieceH) / 2) - minY;
    var pad = (w - PREVIEW_CELL * 4) / 2;

    for (i = 0; i < blocks.length; i += 2) {
      var cx = blocks[i] + offsetX;
      var cy = blocks[i + 1] + offsetY;
      var x = pad + cx * PREVIEW_CELL;
      var y = pad + cy * PREVIEW_CELL;
      var inner = Math.round(PREVIEW_CELL * 0.23);

      nextCtx.fillStyle = BRAND_ORANGE;
      nextCtx.fillRect(x, y, PREVIEW_CELL, PREVIEW_CELL);
      nextCtx.strokeStyle = gestureTheme.stroke;
      nextCtx.lineWidth = 2;
      nextCtx.strokeRect(x + 1, y + 1, PREVIEW_CELL - 2, PREVIEW_CELL - 2);
      nextCtx.strokeStyle = gestureTheme.innerStroke;
      nextCtx.strokeRect(
        x + inner,
        y + inner,
        PREVIEW_CELL - inner * 2,
        PREVIEW_CELL - inner * 2
      );
    }

    if (nextNameEl) {
      nextNameEl.textContent = PIECE_LABELS[next.blockType] || next.blockType;
    }
  }

  function hideBlockrainGameOver() {
    var instance = getBlockrainInstance();
    if (instance && instance._$gameover) {
      instance._$gameover.hide();
    }
  }

  function sizeGame() {
    var stage = document.querySelector('.game-stage');
    if (!stage) {
      return;
    }

    var rect = stage.getBoundingClientRect();
    var wrapPad = 24;
    var hintReserve = 0;
    var maxW = Math.floor(rect.width - wrapPad - 8);
    var maxH = Math.floor(rect.height - wrapPad - hintReserve - 8);

    var w = maxW;
    var h = w * GAME_HEIGHT_RATIO;
    if (h > maxH) {
      h = maxH;
      w = Math.floor(h / GAME_HEIGHT_RATIO);
    }

    w = Math.max(120, Math.round(w));
    h = Math.max(240, Math.round(h));
    $game.css({ width: w + 'px', height: h + 'px' });
    if (getBlockrainInstance()) {
      $game.blockrain('updateSizes');
    }
  }

  var playLabel = 'Play';
  var restartLabel = 'Play Again';

  function pixelBtnIconMarkup() {
    return (
      '<span class="pixel-btn__icon" aria-hidden="true">' +
      '<svg viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">' +
      '<path d="M8 5.14v13.72L19 12 8 5.14z"/>' +
      '</svg></span>'
    );
  }

  function playButtonHtml(label, actionClass) {
    return (
      '<div class="play-control">' +
      '<div class="pixel-btn">' +
      '<button type="button" class="pixel-btn__hit ' +
      actionClass +
      '" aria-label="' +
      label +
      '"></button>' +
      '<span></span><span></span><span></span><span></span>' +
      pixelBtnIconMarkup() +
      '</div>' +
      '<span class="play-control__label">' +
      label +
      '</span></div>'
    );
  }

  /** Upgrade legacy <a class="blockrain-btn"> if Blockrain HTML is cached/old. */
  function enhancePlayButtons() {
    var $holder = $game.find('.blockrain-game-holder');
    if (!$holder.length) {
      return false;
    }

    $holder.find('.blockrain-start .play-control').replaceWith(
      playButtonHtml(playLabel, 'blockrain-start-btn')
    );
    $holder.find('a.blockrain-start-btn').replaceWith(
      playButtonHtml(playLabel, 'blockrain-start-btn')
    );
    $holder.find('.blockrain-game-over .play-control').replaceWith(
      playButtonHtml(restartLabel, 'blockrain-game-over-btn')
    );
    $holder.find('a.blockrain-game-over-btn').replaceWith(
      playButtonHtml(restartLabel, 'blockrain-game-over-btn')
    );

    $holder.find('.blockrain-start-btn').off('click.play').on('click.play', function (e) {
      e.preventDefault();
      $game.blockrain('start');
    });
    $holder.find('.blockrain-game-over-btn').off('click.play').on('click.play', function (e) {
      e.preventDefault();
      $game.blockrain('restart');
    });
    return true;
  }

  $game.blockrain({
    theme: gestureTheme,
    speed: 18,
    difficulty: 'normal',
    autoBlockWidth: true,
    autoBlockSize: 22,
    showFieldOnStart: true,
    asdwKeys: true,
    playText: 'Talabat Tetris',
    playButtonText: playLabel,
    gameOverText: '',
    restartButtonText: restartLabel,
    scoreText: 'Score',
    onStart: function () {
      window.GestureController && window.GestureController.setGameActive(true);
      window.LevelSystem && window.LevelSystem.onGameStart();
      window.FaceController && window.FaceController.onGameStarted();
      drawNextBlockPreview();
      syncDashboardScore();
    },
    onRestart: function () {
      window.GestureController && window.GestureController.setGameActive(true);
      window.LevelSystem && window.LevelSystem.onGameStart();
      window.FaceController && window.FaceController.onGameStarted();
      drawNextBlockPreview();
      syncDashboardScore();
    },
    onPlaced: function () {
      drawNextBlockPreview();
      syncDashboardScore();
    },
    onLine: function () {
      syncDashboardScore();
      window.LevelSystem && window.LevelSystem.onLinesCleared();
    },
    onGameOver: function (score) {
      window.GestureController && window.GestureController.setGameActive(false);
      hideBlockrainGameOver();
      drawNextBlockPreview();
      syncDashboardScore();
      var levelInfo =
        window.LevelSystem && window.LevelSystem.onGameOver();
      window.FaceController &&
        window.FaceController.onGameOver(score, levelInfo);
    }
  });

  if (!enhancePlayButtons()) {
    window.setTimeout(enhancePlayButtons, 0);
    window.setTimeout(enhancePlayButtons, 150);
  }

  sizeGame();
  window.addEventListener('resize', sizeGame);

  window.BlockrainGame = {
    $el: $game,
    getInstance: getBlockrainInstance,
    isPlaying: function () {
      var instance = getBlockrainInstance();
      return !!(
        instance &&
        instance._board &&
        instance._board.started &&
        !instance._board.gameover
      );
    },
    startGame: function () {
      if (this.isPlaying()) {
        return;
      }
      $game.blockrain('start');
    },
    pauseGame: function () {
      var instance = getBlockrainInstance();
      if (
        instance &&
        instance._board &&
        instance._board.started &&
        !instance._board.gameover
      ) {
        $game.blockrain('pause');
      }
      if (window.GestureController) {
        window.GestureController.setGameActive(false);
      }
    },
    resumeGame: function () {
      var instance = getBlockrainInstance();
      if (
        instance &&
        instance._board &&
        instance._board.started &&
        !instance._board.gameover
      ) {
        $game.blockrain('resume');
      }
      if (window.GestureController) {
        window.GestureController.setGameActive(true);
      }
    },
    /** Kiosk: end session — stop gameplay, reset board, return to start screen. */
    endSession: function () {
      if (window.ScoreScreen && window.ScoreScreen.cancel) {
        window.ScoreScreen.cancel();
      }
      if (window.LevelSystem) {
        window.LevelSystem.hideLevelUp();
        window.LevelSystem.reset();
      }
      var instance = getBlockrainInstance();
      if (!instance || !instance._board) {
        return;
      }
      var board = instance._board;

      if (board.animateTimeoutId) {
        clearTimeout(board.animateTimeoutId);
        board.animateTimeoutId = null;
      }

      instance._filled.clearAll();
      instance._filled._resetScore();
      board.started = false;
      board.gameover = false;
      board.paused = false;
      board.lines = 0;
      board.dropCount = 0;
      board.dropDelay = 5;
      board.holding = { left: null, right: null, drop: null };
      board.cur = board.nextShape();

      if (instance.options.showFieldOnStart && board.createRandomBoard) {
        board.createRandomBoard();
      }
      board.render(true);

      if (instance._$start) {
        instance._$start.show();
      }
      if (instance._$gameover) {
        instance._$gameover.hide();
      }
      if (instance._$score) {
        instance._$score.hide();
      }

      if (window.GestureController) {
        window.GestureController.setGameActive(false);
      }

      drawNextBlockPreview();
      syncDashboardScore();
    },
    getNextPiece: getNextPiece,
    updateNextBlockPreview: drawNextBlockPreview,
    syncDashboardScore: syncDashboardScore
  };

  drawNextBlockPreview();
  syncDashboardScore();
})();
