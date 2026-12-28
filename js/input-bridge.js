/* ============================================================
   input-bridge.js
   Accurate KeyboardEvent dispatcher for Ruffle (P1 & P2 Numpad)
   ============================================================ */
(function (global) {
  "use strict";

  const KEY_DEFS = {
    // Player 1
    KeyW: { key: "w", code: "KeyW", keyCode: 87, location: 0 },
    KeyA: { key: "a", code: "KeyA", keyCode: 65, location: 0 },
    KeyS: { key: "s", code: "KeyS", keyCode: 83, location: 0 },
    KeyD: { key: "d", code: "KeyD", keyCode: 68, location: 0 },
    KeyJ: { key: "j", code: "KeyJ", keyCode: 74, location: 0 },
    KeyK: { key: "k", code: "KeyK", keyCode: 75, location: 0 },
    KeyL: { key: "l", code: "KeyL", keyCode: 76, location: 0 },
    KeyU: { key: "u", code: "KeyU", keyCode: 85, location: 0 },
    KeyI: { key: "i", code: "KeyI", keyCode: 73, location: 0 },
    KeyO: { key: "o", code: "KeyO", keyCode: 79, location: 0 },

    // Pause / Confirm
    Enter: { key: "Enter", code: "Enter", keyCode: 13, location: 0 },
    Escape: { key: "Escape", code: "Escape", keyCode: 27, location: 0 },
    Backspace: { key: "Backspace", code: "Backspace", keyCode: 8, location: 0 },

    // Player 2 (Arrows + Numpad 1..6)
    ArrowUp: { key: "ArrowUp", code: "ArrowUp", keyCode: 38, location: 0 },
    ArrowDown: { key: "ArrowDown", code: "ArrowDown", keyCode: 40, location: 0 },
    ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", keyCode: 37, location: 0 },
    ArrowRight: { key: "ArrowRight", code: "ArrowRight", keyCode: 39, location: 0 },
    Numpad1: { key: "1", code: "Numpad1", keyCode: 97, location: 3 },
    Numpad2: { key: "2", code: "Numpad2", keyCode: 98, location: 3 },
    Numpad3: { key: "3", code: "Numpad3", keyCode: 99, location: 3 },
    Numpad4: { key: "4", code: "Numpad4", keyCode: 100, location: 3 },
    Numpad5: { key: "5", code: "Numpad5", keyCode: 101, location: 3 },
    Numpad6: { key: "6", code: "Numpad6", keyCode: 102, location: 3 }
  };

  const ACTION_MAP = {
    up: { p1: "KeyW", p2: "ArrowUp" },
    down: { p1: "KeyS", p2: "ArrowDown" },
    left: { p1: "KeyA", p2: "ArrowLeft" },
    right: { p1: "KeyD", p2: "ArrowRight" },
    attack: { p1: "KeyJ", p2: "Numpad1" },
    jump: { p1: "KeyK", p2: "Numpad2" },
    dash: { p1: "KeyL", p2: "Numpad3" },
    shuriken: { p1: "KeyU", p2: "Numpad4" },
    ultimate: { p1: "KeyI", p2: "Numpad5" },
    assist: { p1: "KeyO", p2: "Numpad6" },
    pause: { p1: "Escape", p2: "Escape" }
  };

  const pressedCounts = new Map();
  let targetPlayerGetter = () => document.querySelector("ruffle-player");

  function setPlayerGetter(fn) {
    targetPlayerGetter = fn;
  }

  function getDispatchTargets() {
    const player = targetPlayerGetter ? targetPlayerGetter() : null;
    const targets = [];
    if (player) {
      targets.push(player);
      if (player.shadowRoot) {
        const canvas = player.shadowRoot.querySelector("canvas");
        if (canvas) targets.push(canvas);
      }
    }
    targets.push(document);
    return targets;
  }

  let isFocused = false;
  function focusPlayer() {
    if (isFocused) return;
    const player = targetPlayerGetter ? targetPlayerGetter() : null;
    if (!player) return;
    try {
      if (player.shadowRoot) {
        const canvas = player.shadowRoot.querySelector("canvas");
        if (canvas) {
          canvas.focus({ preventScroll: true });
          isFocused = true;
          return;
        }
      }
      if (typeof player.focus === "function") {
        player.focus({ preventScroll: true });
        isFocused = true;
      }
    } catch (_) {}
  }


    const cachedEvents = new Map();
  function createKeyboardEvent(type, def) {
    const cacheKey = type + "_" + def.code;
    if (cachedEvents.has(cacheKey)) return cachedEvents.get(cacheKey);

    const evt = new KeyboardEvent(type, {
      key: def.key,
      code: def.code,
      keyCode: def.keyCode,
      which: def.keyCode,
      location: def.location,
      bubbles: true,
      cancelable: true,
      composed: true,
      repeat: false
    });
    try {
      Object.defineProperty(evt, "keyCode", { get: () => def.keyCode });
      Object.defineProperty(evt, "which", { get: () => def.keyCode });
    } catch (_) {}
    cachedEvents.set(cacheKey, evt);
    return evt;
  }


    function dispatchCode(code, type) {
    const def = KEY_DEFS[code];
    if (!def) return;
    if (type === "keydown") focusPlayer();
    const player = targetPlayerGetter ? targetPlayerGetter() : null;
    const target = (player && player.shadowRoot && player.shadowRoot.querySelector("canvas")) || player || document;
    target.dispatchEvent(createKeyboardEvent(type, def));
  }


  function pressKey(code) {
    if (!KEY_DEFS[code]) return;
    const count = pressedCounts.get(code) || 0;
    pressedCounts.set(code, count + 1);
    if (count === 0) {
      dispatchCode(code, "keydown");
    }
  }

  function releaseKey(code) {
    if (!KEY_DEFS[code]) return;
    const count = pressedCounts.get(code) || 0;
    if (count <= 0) return;
    if (count === 1) {
      pressedCounts.delete(code);
      dispatchCode(code, "keyup");
    } else {
      pressedCounts.set(code, count - 1);
    }
  }

  function forceReleaseKey(code) {
    if (!pressedCounts.has(code)) return;
    pressedCounts.delete(code);
    dispatchCode(code, "keyup");
  }

  function releaseAll() {
    const codes = Array.from(pressedCounts.keys());
    pressedCounts.clear();
    for (const code of codes) {
      dispatchCode(code, "keyup");
    }
  }

  function releasePlayer2Keys() {
    const p2Codes = new Set(Object.values(ACTION_MAP).map((m) => m.p2));
    for (const code of Array.from(pressedCounts.keys())) {
      if (p2Codes.has(code) && code !== "Escape" && code !== "Enter") {
        forceReleaseKey(code);
      }
    }
  }

  function getCodeForAction(action, playerRole) {
    const entry = ACTION_MAP[action];
    if (!entry) return null;
    return playerRole === "p2" ? entry.p2 : entry.p1;
  }

  window.addEventListener("blur", releaseAll);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) releaseAll();
  });

  global.InputBridge = {
    KEY_DEFS,
    ACTION_MAP,
    setPlayerGetter,
    focusPlayer,
    pressKey,
    releaseKey,
    forceReleaseKey,
    releaseAll,
    releasePlayer2Keys,
    getCodeForAction
  };
})(window);
