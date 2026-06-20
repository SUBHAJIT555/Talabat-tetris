/**
 * MediaPipe Hands gesture controller for Blockrain Tetris.
 * Dispatches keyboard events on document (Blockrain listens globally).
 */
(function () {
  "use strict";

  var video = document.getElementById("webcam");
  var overlay = document.getElementById("webcam-overlay");
  var overlayCtx = overlay.getContext("2d");

  var elTracking = document.getElementById("status-tracking");
  var elGesture = document.getElementById("status-gesture");
  var elZone = document.getElementById("status-zone");
  var elFps = document.getElementById("status-fps");
  var elHandX = document.getElementById("status-hand-x");

  // Landmark indices (MediaPipe Hands)
  var WRIST = 0;
  var INDEX_TIP = 8;
  var INDEX_PIP = 6;
  var MIDDLE_TIP = 12;
  var MIDDLE_PIP = 10;
  var RING_TIP = 16;
  var RING_PIP = 14;
  var PINKY_TIP = 20;
  var PINKY_PIP = 18;
  var THUMB_TIP = 4;
  var THUMB_IP = 3;

  var KEY = {
    LEFT: 37,
    RIGHT: 39,
    UP: 38,
    DOWN: 40,
  };

  var COOLDOWN_MS = {
    drop: 1000,
  };

  var DROP_HOLD_MS = 500;
  var DROP_STATE = {
    NORMAL: "NORMAL",
    DROP_ARMING: "DROP_ARMING",
    COOLDOWN: "COOLDOWN",
  };

  var dropState = DROP_STATE.NORMAL;
  var dropArmingSince = null;
  var dropProgress = 0;
  var dropCooldownUntil = 0;

  var MOVE_FLASH_MS = 450;
  var ROTATE_FLASH_MS = 500;
  var currentZone = "CENTER";
  var moveFlashUntil = 0;
  var moveFlashText = null;
  var rotateGestureActive = false;
  var rotateFlashUntil = 0;
  var rotateFlashText = null;

  /** Move zones — narrow center so left/right trigger sooner (mirrored hand X). */
  var ZONE_LEFT = 0.44;
  var ZONE_RIGHT = 0.56;
  /** Hand center Y below this (raised in frame) enables rotate/drop. */
  var ACTION_ZONE_Y = 0.35;
  var SMOOTH = 0.35;
  var HARD_DROP_STEPS = 22;
  /** Stricter fold threshold than extension check (avoids accidental fist). */
  var FOLD_RATIO = 0.9;
  /** Finger must extend clearly past pip joint. */
  var EXTEND_RATIO = 1.08;

  /** Camera HUD theme — matches Talabat kiosk. */
  var HUD = {
    gap: 5,
    baseFill: "rgba(245, 89, 5, 0.07)",
    activeFill: "rgba(245, 89, 5, 0.26)",
    baseStroke: "rgba(245, 89, 5, 0.22)",
    activeStroke: "rgba(255, 140, 70, 0.95)",
    outerStroke: "rgba(245, 89, 5, 0.35)",
    titleActive: "#ffb380",
    titleIdle: "rgba(255, 150, 90, 0.55)",
    subActive: "rgba(255, 255, 255, 0.92)",
    subIdle: "rgba(255, 255, 255, 0.42)",
    actionActiveFill: "rgba(255, 122, 46, 0.12)",
    peaceActiveFill: "rgba(255, 180, 80, 0.22)",
    fistActiveFill: "rgba(255, 90, 50, 0.22)",
  };

  var lastActionAt = { drop: 0 };
  var smoothedX = 0.5;
  /** Active zone highlights for webcam HUD (updated each gesture frame). */
  var hudActive = {
    move: "center",
    inActionZone: false,
    actionGesture: null,
    dropProgress: 0,
    dropArming: false,
  };
  var gameActive = false;
  var handDetected = false;
  var handLostSince = null;
  var handLostVisible = false;
  /** Show hand-lost alert after this long with no hand during play. */
  var HAND_LOST_SHOW_MS = 700;
  var elHandLostOverlay = document.getElementById("hand-lost-overlay");
  var stream = null;
  var hands = null;
  var rafId = null;
  var isProcessing = false;
  var frameCount = 0;
  var fpsLastTime = performance.now();
  var fpsValue = 0;

  // MediaPipe drawing_utils global (must alias before any local shadowing).
  var mpDrawLandmarks =
    typeof drawLandmarks !== "undefined" ? drawLandmarks : null;

  // Temporary debug — set DBG to false or remove block when stable.
  var DBG = true;
  var dbg = {
    handsInits: 0,
    sendCalls: 0,
    sendInFlight: 0,
    sendErrors: 0,
    rafTicks: 0,
    skippedWhileBusy: 0,
    dropArming: false,
    dropProgress: 0,
    dropCooldown: 0,
    dropState: DROP_STATE.NORMAL,
    rotateGestureActive: false,
  };
  var dbgLastLog = 0;

  function dbgLogThrottled() {
    if (!DBG) {
      return;
    }
    var t = now();
    if (t - dbgLastLog < 1000) {
      return;
    }
    dbgLastLog = t;
    // console.log("[gesture debug]", {
    //   handsInits: dbg.handsInits,
    //   sendInFlight: dbg.sendInFlight,
    //   sendErrors: dbg.sendErrors,
    //   rafTicks: dbg.rafTicks,
    //   skippedWhileBusy: dbg.skippedWhileBusy,
    //   sendCalls: dbg.sendCalls,
    // });
  }

  function now() {
    return performance.now();
  }

  function canFire(action) {
    return now() - lastActionAt[action] >= COOLDOWN_MS[action];
  }

  function markFired(action) {
    lastActionAt[action] = now();
  }

  function dropLog(message) {
    if (DBG) {
      console.log("[gesture drop]", message);
    }
  }

  function updateDropDebug() {
    var t = now();
    dbg.dropArming = !!dropArmingSince;
    dbg.dropProgress = dropProgress;
    dbg.dropCooldown = Math.max(0, dropCooldownUntil - t);
    dbg.dropState = dropState;
    hudActive.dropArming = !!dropArmingSince;
    hudActive.dropProgress = dropProgress;
  }

  function isDropOnCooldown() {
    return now() < dropCooldownUntil;
  }

  function cancelDropArming(reason) {
    if (dropArmingSince) {
      dropLog(reason || "Drop cancelled");
    }
    dropArmingSince = null;
    dropProgress = 0;
    if (!isDropOnCooldown()) {
      dropState = DROP_STATE.NORMAL;
    }
    updateDropDebug();
  }

  function resetDropState() {
    cancelDropArming("Drop cancelled (reset)");
    dropCooldownUntil = 0;
    dropState = DROP_STATE.NORMAL;
    updateDropDebug();
  }

  function rotateLog(message) {
    if (DBG) {
      console.log("[gesture rotate]", message);
    }
  }

  function resetRotateState() {
    rotateGestureActive = false;
    rotateFlashUntil = 0;
    rotateFlashText = null;
    dbg.rotateGestureActive = false;
  }

  function flashRotateFeedback(text) {
    rotateFlashText = text;
    rotateFlashUntil = now() + ROTATE_FLASH_MS;
  }

  function isRotateFlashActive() {
    return !!(rotateFlashText && now() < rotateFlashUntil);
  }

  function getRotatePeaceLabel(didRotate) {
    if (isRotateFlashActive()) {
      return rotateFlashText;
    }
    if (didRotate) {
      return "↻ ROTATE";
    }
    if (rotateGestureActive) {
      return "Peace sign · release to rotate again";
    }
    return "Peace sign · show once to rotate";
  }

  /**
   * Edge-triggered rotate: fires once when peace sign appears in action zone.
   * Re-arms when peace sign is released.
   */
  function processEdgeTriggeredRotate(isPeace, inActionZone) {
    if (!inActionZone || !isPeace) {
      if (!isPeace && rotateGestureActive) {
        rotateLog("Rotate re-armed");
      }
      if (!isPeace) {
        rotateGestureActive = false;
        dbg.rotateGestureActive = false;
      }
      return false;
    }

    if (!rotateGestureActive) {
      rotateGestureActive = true;
      dbg.rotateGestureActive = true;
      tapKey(KEY.UP);
      flashRotateFeedback("↻ ROTATE");
      rotateLog("Rotate triggered");
      return true;
    }

    return false;
  }

  function buildDropHoldLabel() {
    if (!dropArmingSince) {
      return "HOLD TO DROP";
    }
    var elapsed = now() - dropArmingSince;
    var remaining = DROP_HOLD_MS - elapsed;
    var barLen = 10;
    var filled = Math.round(dropProgress * barLen);
    var bar = "";
    var i;
    for (i = 0; i < barLen; i += 1) {
      bar += i < filled ? "█" : "░";
    }
    var countdown = "";
    if (remaining > 0 && remaining <= DROP_HOLD_MS) {
      var sec = Math.ceil(remaining / 1000);
      if (sec >= 1 && sec <= 3) {
        countdown = "\nDROP IN… " + sec;
      }
    }
    return "HOLD TO DROP\n" + bar + countdown;
  }

  function drawDropHoldHud(ctx, w, h) {
    if (!dropArmingSince || dropProgress <= 0) {
      return;
    }

    var pad = 6;
    var innerW = w - pad * 2;
    var yAction = pad + ACTION_ZONE_Y * (h - pad * 2);
    var boxW = Math.min(200, innerW * 0.72);
    var boxH = 36;
    var boxX = pad + (innerW - boxW) / 2;
    var boxY = pad + (yAction - pad - boxH) / 2;

    ctx.save();
    roundRect(ctx, boxX, boxY, boxW, boxH, 0);
    ctx.fillStyle = "rgba(8, 10, 16, 0.88)";
    ctx.fill();
    ctx.strokeStyle = HUD.activeStroke;
    ctx.lineWidth = 2;
    ctx.stroke();

    var barX = boxX + 10;
    var barY = boxY + boxH - 12;
    var barW = boxW - 20;
    var barH = 6;
    roundRect(ctx, barX, barY, barW, barH, 0);
    ctx.fillStyle = "rgba(255, 255, 255, 0.15)";
    ctx.fill();
    if (dropProgress > 0) {
      roundRect(ctx, barX, barY, Math.max(4, barW * dropProgress), barH, 0);
      ctx.fillStyle = "rgba(255, 90, 0, 0.95)";
      ctx.fill();
    }

    ctx.translate(boxX + boxW / 2, boxY + 14);
    ctx.scale(-1, 1);
    ctx.fillStyle = HUD.titleActive;
    ctx.font = "600 10px TT Commons Pro, Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("HOLD TO DROP", 0, 0);
    ctx.restore();
  }

  function processHoldToDrop(landmarks, inActionZone) {
    var t = now();

    if (!inActionZone || !isClosedFist(landmarks)) {
      if (dropArmingSince) {
        cancelDropArming("Drop cancelled (fist released)");
      }
      if (isDropOnCooldown()) {
        dropState = DROP_STATE.COOLDOWN;
      } else if (!dropArmingSince) {
        dropState = DROP_STATE.NORMAL;
      }
      updateDropDebug();
      return false;
    }

    if (isDropOnCooldown()) {
      cancelDropArming("Drop cancelled (cooldown)");
      dropState = DROP_STATE.COOLDOWN;
      updateDropDebug();
      return false;
    }

    if (!canFire("drop")) {
      cancelDropArming("Drop cancelled (cooldown)");
      dropState = DROP_STATE.COOLDOWN;
      updateDropDebug();
      return false;
    }

    if (!dropArmingSince) {
      dropArmingSince = t;
      dropState = DROP_STATE.DROP_ARMING;
      dropLog("Drop armed");
    }

    dropProgress = Math.min(1, (t - dropArmingSince) / DROP_HOLD_MS);

    if (dropProgress >= 1) {
      triggerHardDrop();
      markFired("drop");
      dropCooldownUntil = t + COOLDOWN_MS.drop;
      dropArmingSince = null;
      dropProgress = 0;
      dropState = DROP_STATE.COOLDOWN;
      dropLog("Drop triggered");
      updateDropDebug();
      return true;
    }

    dropState = DROP_STATE.DROP_ARMING;
    updateDropDebug();
    return false;
  }

  function dispatchKey(keyCode, type) {
    var keyMap = {
      37: { key: "ArrowLeft", code: "ArrowLeft" },
      39: { key: "ArrowRight", code: "ArrowRight" },
      38: { key: "ArrowUp", code: "ArrowUp" },
      40: { key: "ArrowDown", code: "ArrowDown" },
    };
    var meta = keyMap[keyCode] || { key: "", code: "" };
    var evt = new KeyboardEvent(type, {
      key: meta.key,
      code: meta.code,
      keyCode: keyCode,
      which: keyCode,
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(evt);
  }

  function tapKey(keyCode) {
    dispatchKey(keyCode, "keydown");
    dispatchKey(keyCode, "keyup");
  }

  function triggerHardDrop() {
    var i;
    for (i = 0; i < HARD_DROP_STEPS; i += 1) {
      dispatchKey(KEY.DOWN, "keydown");
      dispatchKey(KEY.DOWN, "keyup");
    }
  }

  function dist(a, b) {
    var dx = a.x - b.x;
    var dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  /** Palm center from wrist + finger MCP cluster. */
  function handCenter(landmarks) {
    var ids = [WRIST, 5, 9, 13, 17];
    var x = 0;
    var y = 0;
    var i;
    for (i = 0; i < ids.length; i += 1) {
      x += landmarks[ids[i]].x;
      y += landmarks[ids[i]].y;
    }
    return { x: x / ids.length, y: y / ids.length };
  }

  /** Finger extended if tip is farther from wrist than pip. */
  function isFingerExtended(landmarks, tipIdx, pipIdx) {
    var wrist = landmarks[WRIST];
    return (
      dist(landmarks[tipIdx], wrist) >
      dist(landmarks[pipIdx], wrist) * EXTEND_RATIO
    );
  }

  /** Finger clearly folded (stricter than "not extended"). */
  function isFingerFolded(landmarks, tipIdx, pipIdx) {
    var wrist = landmarks[WRIST];
    return (
      dist(landmarks[tipIdx], wrist) <
      dist(landmarks[pipIdx], wrist) * FOLD_RATIO
    );
  }

  /** Peace sign: index + middle extended; ring + pinky folded. */
  function isPeaceSign(landmarks) {
    return (
      isFingerExtended(landmarks, INDEX_TIP, INDEX_PIP) &&
      isFingerExtended(landmarks, MIDDLE_TIP, MIDDLE_PIP) &&
      isFingerFolded(landmarks, RING_TIP, RING_PIP) &&
      isFingerFolded(landmarks, PINKY_TIP, PINKY_PIP)
    );
  }

  /** Intentional fist: all four fingers clearly folded. */
  function isClosedFist(landmarks) {
    return (
      isFingerFolded(landmarks, INDEX_TIP, INDEX_PIP) &&
      isFingerFolded(landmarks, MIDDLE_TIP, MIDDLE_PIP) &&
      isFingerFolded(landmarks, RING_TIP, RING_PIP) &&
      isFingerFolded(landmarks, PINKY_TIP, PINKY_PIP)
    );
  }

  function isInActionZone(center) {
    return center.y < ACTION_ZONE_Y;
  }

  function detectZoneFromSmoothedX() {
    if (smoothedX < ZONE_LEFT) {
      return "LEFT";
    }
    if (smoothedX > ZONE_RIGHT) {
      return "RIGHT";
    }
    return "CENTER";
  }

  function zoneToHudKey(zone) {
    if (zone === "LEFT") {
      return "left";
    }
    if (zone === "RIGHT") {
      return "right";
    }
    return "center";
  }

  function resetMoveZoneState() {
    currentZone = "CENTER";
    moveFlashUntil = 0;
    moveFlashText = null;
    hudActive.move = "center";
    updateZoneDisplay();
  }

  function flashMoveFeedback(text) {
    moveFlashText = text;
    moveFlashUntil = now() + MOVE_FLASH_MS;
    updateZoneDisplay();
  }

  function updateZoneDisplay() {
    var t = now();
    var displayText;
    var flashActive = moveFlashText && t < moveFlashUntil;

    if (flashActive) {
      displayText = moveFlashText;
    } else {
      moveFlashText = null;
      displayText = currentZone;
    }

    if (elZone) {
      elZone.textContent = displayText;
      elZone.className =
        "zone-badge zone-badge--" +
        (flashActive ? "flash" : zoneToHudKey(currentZone));
    }
    if (elGesture) {
      elGesture.textContent = displayText;
    }
  }

  function processEdgeTriggeredMove(newZone) {
    if (currentZone === "CENTER" && newZone === "LEFT") {
      tapKey(KEY.LEFT);
      flashMoveFeedback("LEFT MOVE");
    } else if (currentZone === "CENTER" && newZone === "RIGHT") {
      tapKey(KEY.RIGHT);
      flashMoveFeedback("RIGHT MOVE");
    }
    currentZone = newZone;
    hudActive.move = zoneToHudKey(currentZone);
    if (!moveFlashText || now() >= moveFlashUntil) {
      updateZoneDisplay();
    }
  }

  function updateHudHighlight(center) {
    hudActive.move = zoneToHudKey(currentZone);
    hudActive.inActionZone = isInActionZone(center);
    if (!hudActive.inActionZone) {
      hudActive.actionGesture = null;
    }
    if (moveFlashText && now() >= moveFlashUntil) {
      moveFlashText = null;
      updateZoneDisplay();
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    var radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function drawHudLabel(ctx, text, x, y, align) {
    ctx.save();
    ctx.font = "11px TT Commons Pro";
    var metrics = ctx.measureText(text);
    var padX = 6;
    var boxW = metrics.width + padX * 2;
    var boxH = 16;
    var boxX = x;
    if (align === "center") {
      boxX = x - boxW / 2;
    } else if (align === "right") {
      boxX = x - boxW;
    }
    var boxY = y - boxH / 2;
    roundRect(ctx, boxX, boxY, boxW, boxH, 0);
    ctx.fillStyle = "rgba(8, 10, 16, 0.82)";
    ctx.fill();
    ctx.strokeStyle = HUD.baseStroke;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.translate(x, y);
    ctx.scale(-1, 1);
    ctx.fillStyle = HUD.titleActive;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }

  /** Readable labels on CSS-mirrored canvas overlay. */
  function drawMirroredZoneText(ctx, title, subtitle, cx, cy, active) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(-1, 1);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (title) {
      ctx.fillStyle = active ? HUD.titleActive : HUD.titleIdle;
      ctx.font = "600 10px TT Commons Pro";
      ctx.fillText(title, 0, subtitle ? -8 : 0);
    }
    if (subtitle) {
      ctx.fillStyle = active ? HUD.subActive : HUD.subIdle;
      ctx.font = "9px TT Commons Pro";
      ctx.fillText(subtitle, 0, 9);
    }
    ctx.restore();
  }

  function drawZoneCell(ctx, x, y, w, h, active, title, subtitle, opts) {
    var gap = HUD.gap;
    var fill = HUD.baseFill;
    var stroke = HUD.baseStroke;

    if (opts && opts.fill) {
      fill = opts.fill;
    }
    if (opts && opts.activeFill && active) {
      fill = opts.activeFill;
    }
    if (active) {
      fill = opts && opts.activeFill ? opts.activeFill : HUD.activeFill;
      stroke = HUD.activeStroke;
    }

    var rx = x + gap * 0.5;
    var ry = y + gap * 0.5;
    var rw = Math.max(0, w - gap);
    var rh = Math.max(0, h - gap);

    ctx.save();
    roundRect(ctx, rx, ry, rw, rh, 0);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = active ? 2 : 1;
    if (active) {
      ctx.shadowColor = "rgba(245, 89, 5, 0.55)";
      ctx.shadowBlur = 12;
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.restore();

    drawMirroredZoneText(ctx, title, subtitle, x + w / 2, y + h * 0.58, active);
  }

  /** Zone guides on webcam overlay (Talabat theme). */
  function drawGestureZoneHud(ctx, w, h) {
    var pad = 6;
    var x0 = pad;
    var y0 = pad;
    var x1 = w - pad;
    var y1 = h - pad;
    var innerW = x1 - x0;
    var innerH = y1 - y0;

    var yAction = y0 + ACTION_ZONE_Y * innerH;
    var xLeft = x0 + ZONE_LEFT * innerW;
    var xRight = x0 + ZONE_RIGHT * innerW;
    var xMid = x0 + innerW / 2;
    var moveH = y1 - yAction;
    var actionH = yAction - y0;
    var leftW = xLeft - x0;
    var centerW = xRight - xLeft;
    var rightW = x1 - xRight;
    var halfGap = HUD.gap * 0.5;

    ctx.save();

    roundRect(ctx, x0, y0, innerW, innerH, 0);
    ctx.strokeStyle = HUD.outerStroke;
    ctx.lineWidth = 1;
    ctx.stroke();

    if (hudActive.inActionZone) {
      ctx.fillStyle = HUD.actionActiveFill;
      roundRect(ctx, x0 + 1, y0 + 1, innerW - 2, actionH - 2, 0);
      ctx.fill();
    }

    drawZoneCell(
      ctx,
      x0 + halfGap,
      y0 + halfGap,
      innerW / 2 - HUD.gap,
      actionH - HUD.gap,
      hudActive.actionGesture === "peace",
      "Peace",
      "Rotate",
      {
        fill: "rgba(245, 89, 5, 0.05)",
        activeFill: HUD.peaceActiveFill,
      }
    );

    drawZoneCell(
      ctx,
      xMid + halfGap,
      y0 + halfGap,
      innerW / 2 - HUD.gap * 1.5,
      actionH - HUD.gap,
      hudActive.dropArming || hudActive.actionGesture === "fist",
      "Fist",
      hudActive.dropArming ? "Hold…" : "Drop",
      {
        fill: "rgba(245, 89, 5, 0.05)",
        activeFill: HUD.fistActiveFill,
      }
    );

    ctx.strokeStyle = hudActive.inActionZone
      ? HUD.activeStroke
      : HUD.baseStroke;
    ctx.lineWidth = hudActive.inActionZone ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(x0, yAction + 0.5);
    ctx.lineTo(x1, yAction + 0.5);
    ctx.stroke();

    // Move zones: canvas is CSS mirror-flipped; swap labels/highlights so they
    // match the mirrored hand position the player sees on screen.
    drawZoneCell(
      ctx,
      x0,
      yAction,
      leftW,
      moveH,
      hudActive.move === "right",
      "RIGHT",
      "Move"
    );

    drawZoneCell(
      ctx,
      xLeft,
      yAction,
      centerW,
      moveH,
      hudActive.move === "center",
      "CENTER",
      "Idle"
    );

    drawZoneCell(
      ctx,
      xRight,
      yAction,
      rightW,
      moveH,
      hudActive.move === "left",
      "LEFT",
      "Move"
    );

    ctx.restore();
  }

  function setHandLostOverlayVisible(visible) {
    if (!elHandLostOverlay || handLostVisible === visible) {
      return;
    }
    handLostVisible = visible;
    if (visible) {
      elHandLostOverlay.removeAttribute("hidden");
      elHandLostOverlay.setAttribute("aria-hidden", "false");
      requestAnimationFrame(function () {
        elHandLostOverlay.classList.add("is-visible");
      });
      return;
    }
    elHandLostOverlay.classList.remove("is-visible");
    elHandLostOverlay.setAttribute("aria-hidden", "true");
    elHandLostOverlay.setAttribute("hidden", "");
  }

  function updateHandLostOverlay() {
    if (!elHandLostOverlay) {
      return;
    }
    if (!gameActive) {
      handLostSince = null;
      setHandLostOverlayVisible(false);
      return;
    }
    if (handDetected) {
      handLostSince = null;
      setHandLostOverlayVisible(false);
      return;
    }
    if (!handLostSince) {
      handLostSince = now();
    }
    if (now() - handLostSince >= HAND_LOST_SHOW_MS) {
      setHandLostOverlayVisible(true);
    }
  }

  function setTracking(active) {
    if (!elTracking) {
      return;
    }
    elTracking.textContent = active ? "Active" : "No hand";
    elTracking.className =
      "status-badge " + (active ? "status-on" : "status-off");
  }

  function setGestureState(state) {
    if (elGesture) {
      elGesture.textContent = state.label;
    }
  }

  function resolveGestureLabel(type, inActionZone) {
    if (type === "rotate") {
      return getRotatePeaceLabel(false);
    }
    if (type === "drop") {
      return buildDropHoldLabel();
    }
    if (type === "drop-cooldown") {
      return "Hard drop · ready soon";
    }
    if (type === "idle" && inActionZone) {
      return "Top zone · show peace or fist";
    }
    return "Open palm · center";
  }

  function updateFps() {
    frameCount += 1;
    var t = now();
    if (t - fpsLastTime >= 1000) {
      fpsValue = frameCount;
      frameCount = 0;
      fpsLastTime = t;
      elFps.textContent = String(fpsValue);
    }
  }

  function applyGesture(landmarks) {
    if (!gameActive) {
      setGestureState({ type: "waiting", label: "Waiting for player" });
      return;
    }

    var center = handCenter(landmarks);
    var mirroredX = 1 - center.x;
    smoothedX = smoothedX * (1 - SMOOTH) + mirroredX * SMOOTH;
    if (elHandX) {
      elHandX.textContent = smoothedX.toFixed(2);
    }

    var newZone = detectZoneFromSmoothedX();
    processEdgeTriggeredMove(newZone);
    updateHudHighlight(center);

    var inActionZone = hudActive.inActionZone;
    var hudType = "idle";
    hudActive.actionGesture = null;

    // Actions: only in raised hand zone (rotate/drop never from lower area).
    if (inActionZone) {
      if (isPeaceSign(landmarks)) {
        cancelDropArming("Drop cancelled (peace sign)");
        hudActive.actionGesture = "peace";
        hudType = "rotate";
        var didRotate = processEdgeTriggeredRotate(true, true);
        setGestureState({
          type: "rotate",
          label: getRotatePeaceLabel(didRotate),
        });
        updateZoneDisplay();
        return;
      }

      if (isClosedFist(landmarks)) {
        hudActive.actionGesture = "fist";
        hudType = "drop";
        var dropped = processHoldToDrop(landmarks, true);
        var dropLabel = dropped ? "Hard drop!" : resolveGestureLabel("drop", true);
        if (isDropOnCooldown() && !dropArmingSince) {
          dropLabel = resolveGestureLabel("drop-cooldown", true);
        }
        setGestureState({
          type: "drop",
          label: dropLabel,
        });
        updateZoneDisplay();
        return;
      }

      if (dropArmingSince) {
        cancelDropArming("Drop cancelled (left action zone)");
      }
    } else if (dropArmingSince) {
      cancelDropArming("Drop cancelled (left action zone)");
    }

    if (isDropOnCooldown()) {
      dropState = DROP_STATE.COOLDOWN;
    } else if (!dropArmingSince) {
      dropState = DROP_STATE.NORMAL;
    }
    updateDropDebug();

    if (!isPeaceSign(landmarks)) {
      processEdgeTriggeredRotate(false, inActionZone);
    }

    if (isRotateFlashActive() && now() >= rotateFlashUntil) {
      rotateFlashText = null;
    }

    if (!moveFlashText || now() >= moveFlashUntil) {
      setGestureState({
        type: hudType,
        label: resolveGestureLabel(hudType, inActionZone),
      });
      updateZoneDisplay();
    }
  }

  function renderHandOverlay(landmarks) {
    overlayCtx.save();
    overlayCtx.clearRect(0, 0, overlay.width, overlay.height);
    drawGestureZoneHud(overlayCtx, overlay.width, overlay.height);
    drawDropHoldHud(overlayCtx, overlay.width, overlay.height);

    if (
      landmarks &&
      typeof drawConnectors !== "undefined" &&
      typeof HAND_CONNECTIONS !== "undefined"
    ) {
      drawConnectors(overlayCtx, landmarks, HAND_CONNECTIONS, {
        color: "rgba(255, 140, 70, 0.85)",
        lineWidth: 2,
      });
      if (mpDrawLandmarks) {
        mpDrawLandmarks(overlayCtx, landmarks, {
          color: "#ff7a2e",
          lineWidth: 1,
          radius: 3,
        });
      }
    }
    overlayCtx.restore();
  }

  function onResults(results) {
    updateFps();

    if (
      !results.multiHandLandmarks ||
      results.multiHandLandmarks.length === 0
    ) {
      handDetected = false;
      setTracking(false);
      setGestureState({ type: "none", label: "No hand" });
      resetMoveZoneState();
      resetDropState();
      resetRotateState();
      hudActive.inActionZone = false;
      hudActive.actionGesture = null;
      renderHandOverlay(null);
      updateHandLostOverlay();
      return;
    }

    handDetected = true;
    setTracking(true);
    var landmarks = results.multiHandLandmarks[0];
    applyGesture(landmarks);
    renderHandOverlay(landmarks);
    updateHandLostOverlay();
  }

  function initHands() {
    dbg.handsInits += 1;
    hands = new Hands({
      locateFile: function (file) {
        return "https://cdn.jsdelivr.net/npm/@mediapipe/hands/" + file;
      },
    });

    hands.setOptions({
      maxNumHands: 1,
      modelComplexity: 1,
      minDetectionConfidence: 0.7,
      minTrackingConfidence: 0.7,
    });

    hands.onResults(onResults);
  }

  function processFrame() {
    rafId = requestAnimationFrame(processFrame);

    dbg.rafTicks += 1;
    if (dbg.rafTicks % 60 === 0) {
      dbgLogThrottled();
    }

    if (!hands || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      return;
    }

    if (isProcessing) {
      dbg.skippedWhileBusy += 1;
      return;
    }

    isProcessing = true;
    dbg.sendCalls += 1;
    dbg.sendInFlight = 1;

    Promise.resolve(hands.send({ image: video }))
      .catch(function (err) {
        dbg.sendErrors += 1;
        if (DBG && dbg.sendErrors <= 3) {
          console.warn("[gesture] hands.send error:", err);
        }
      })
      .finally(function () {
        dbg.sendInFlight = 0;
        isProcessing = false;
      });
  }

  function setupCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setTracking(false);
      setGestureState({ type: "none", label: "Camera API unavailable" });
      return Promise.reject(new Error("getUserMedia not supported"));
    }

    return navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: {
          facingMode: "user",
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
      })
      .then(function (mediaStream) {
        stream = mediaStream;
        video.srcObject = stream;
        return video.play();
      })
      .then(function () {
        overlay.width = video.videoWidth || 320;
        overlay.height = video.videoHeight || 240;
        initHands();
        processFrame();
        if (window.FaceController) {
          window.FaceController.start(video);
        }
        setGestureState({ type: "idle", label: "Camera ready · show hand" });
      })
      .catch(function (err) {
        console.error(err);
        setTracking(false);
        setGestureState({ type: "none", label: "Camera denied — use HTTPS" });
      });
  }

  function setGameActive(active) {
    gameActive = active;
    if (!active) {
      resetMoveZoneState();
      resetDropState();
      resetRotateState();
      handLostSince = null;
      setHandLostOverlayVisible(false);
      return;
    }
    updateHandLostOverlay();
  }

  function stop() {
    isProcessing = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (stream) {
      stream.getTracks().forEach(function (t) {
        t.stop();
      });
    }
    if (hands) {
      hands.close();
    }
  }

  window.GestureController = {
    setGameActive: setGameActive,
    isHandDetected: function () {
      return handDetected;
    },
    stop: stop,
  };

  if (DBG) {
    window.__gestureDbg = dbg;
    window.__gestureDropDbg = {
      get dropArming() {
        return dbg.dropArming;
      },
      get dropProgress() {
        return dbg.dropProgress;
      },
      get dropCooldown() {
        return dbg.dropCooldown;
      },
      get dropState() {
        return dbg.dropState;
      },
    };
    window.__gestureRotateDbg = {
      get rotateGestureActive() {
        return dbg.rotateGestureActive;
      },
    };
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", setupCamera);
  } else {
    setupCamera();
  }
})();
