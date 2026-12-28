/* ============================================================
   touch-controls.js
   Original Touch Controls for Bleach vs Naruto Flash Game
   D-Pad + 6 Action Buttons + Pause Button
   connects with InputBridge for Ruffle/Flash gameplay
   ============================================================ */
(function (global) {
  "use strict";

  const PAD_DIRS = ["up", "down", "left", "right"];

  function initTouchControls(options) {
    const { dpadEl, actionClusterEl, pauseBtnEl, onAction } = options;
    if (!dpadEl || !actionClusterEl || !pauseBtnEl) return null;

    // State tracking for multi-touch or keyboard feedback
    const dpadPointerDirs = new Map(); // pointerId -> Set<dir>
    const dirCounts = { up: 0, down: 0, left: 0, right: 0 };

    // Cached element references
    const arrowEls = {
      up: dpadEl.querySelector('[data-dir="up"]'),
      down: dpadEl.querySelector('[data-dir="down"]'),
      left: dpadEl.querySelector('[data-dir="left"]'),
      right: dpadEl.querySelector('[data-dir="right"]')
    };

    function updateArrowVisual(dir) {
      const el = arrowEls[dir];
      if (!el) return;
      el.classList.toggle("active", dirCounts[dir] > 0);
    }

    // ---- D-Pad Direction Logic ----
    function applyDirDiff(pointerId, newDirs) {
      const prevDirs = dpadPointerDirs.get(pointerId) || new Set();

      // Release directions no longer held by this pointer
      for (const dir of prevDirs) {
        if (!newDirs.has(dir)) {
          dirCounts[dir] = Math.max(0, dirCounts[dir] - 1);
          updateArrowVisual(dir);
          if (dirCounts[dir] === 0) {
            onAction(dir, "up");
          }
        }
      }

      // Press newly entered directions
      for (const dir of newDirs) {
        if (!prevDirs.has(dir)) {
          dirCounts[dir] += 1;
          updateArrowVisual(dir);
          if (dirCounts[dir] === 1) {
            onAction(dir, "down");
          }
        }
      }

      if (newDirs.size > 0) {
        dpadPointerDirs.set(pointerId, newDirs);
      } else {
        dpadPointerDirs.delete(pointerId);
      }
    }

        let cachedDpadRect = null;
    window.addEventListener("resize", () => { cachedDpadRect = null; }, { passive: true });

    function computeDirsFromPoint(clientX, clientY) {
      if (!cachedDpadRect) cachedDpadRect = dpadEl.getBoundingClientRect();
      const rect = cachedDpadRect;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const distSq = dx * dx + dy * dy;
      const deadzone = rect.width * 0.1;

      const dirs = new Set();
      if (distSq < deadzone * deadzone) return dirs;

      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (angle >= -157.5 && angle <= -22.5) dirs.add("up");
      if (angle >= 22.5 && angle <= 157.5) dirs.add("down");
      if (angle >= -67.5 && angle <= 67.5) dirs.add("right");
      if (angle >= 112.5 || angle <= -112.5) dirs.add("left");

      return dirs;
    }



    // ---- Pointer Events for D-Pad ----
    function handleDpadStart(e) {
      e.preventDefault();
      try {
        dpadEl.setPointerCapture(e.pointerId);
      } catch (_) {}
      const dirs = computeDirsFromPoint(e.clientX, e.clientY);
      applyDirDiff(e.pointerId, dirs);
    }

    function handleDpadMove(e) {
      if (!dpadPointerDirs.has(e.pointerId) && e.buttons === 0 && e.pointerType === "mouse") {
        return;
      }
      if (!dpadPointerDirs.has(e.pointerId) && e.pointerType !== "touch") {
        return;
      }
      e.preventDefault();
      const dirs = computeDirsFromPoint(e.clientX, e.clientY);
      applyDirDiff(e.pointerId, dirs);
    }

    function handleDpadEnd(e) {
      if (!dpadPointerDirs.has(e.pointerId)) return;
      e.preventDefault();
      applyDirDiff(e.pointerId, new Set());
    }

    // Also handle pointerleave for quick key release when leaving D-Pad area
    function handleDpadLeave(e) {
      if (!dpadPointerDirs.has(e.pointerId)) return;
      e.preventDefault();
      // Release all directions when leaving the D-Pad area
      applyDirDiff(e.pointerId, new Set());
    }

    dpadEl.addEventListener("pointerdown", handleDpadStart);
    dpadEl.addEventListener("pointermove", handleDpadMove);
    dpadEl.addEventListener("pointerup", handleDpadEnd);
    dpadEl.addEventListener("pointercancel", handleDpadEnd);
    dpadEl.addEventListener("pointerleave", handleDpadLeave);
    dpadEl.addEventListener("lostpointercapture", handleDpadEnd);

    // ---- Right-side action buttons + Pause (multi-touch safe) ----
    const btnActivePointers = new Map(); // buttonEl -> Set<pointerId>

    function bindButton(btnEl, action) {
      const pointers = new Set();
      btnActivePointers.set(btnEl, pointers);

      btnEl.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          btnEl.setPointerCapture(e.pointerId);
        } catch (_) {}
        if (!pointers.has(e.pointerId)) {
          pointers.add(e.pointerId);
          if (pointers.size === 1) {
            btnEl.classList.add("active");
            onAction(action, "down");
          }
        }
      });

      const releasePointer = (e) => {
        if (!pointers.has(e.pointerId)) return;
        e.preventDefault();
        e.stopPropagation();
        pointers.delete(e.pointerId);
        if (pointers.size === 0) {
          btnEl.classList.remove("active");
          onAction(action, "up");
        }
      };

      btnEl.addEventListener("pointerup", releasePointer);
      btnEl.addEventListener("pointercancel", releasePointer);
      btnEl.addEventListener("lostpointercapture", releasePointer);
      // Also release on pointerleave for quick key release
      btnEl.addEventListener("pointerleave", releasePointer);
    }

    const actionButtons = actionClusterEl.querySelectorAll("[data-action]");
    actionButtons.forEach((btn) => {
      const action = btn.getAttribute("data-action");
      if (action) bindButton(btn, action);
    });

    // Pause button
    pauseBtnEl.setAttribute("data-action", "pause");
    pauseBtnEl.setAttribute("data-code", "KeyP");
    pauseBtnEl.setAttribute("data-key-code", "80");
    pauseBtnEl.setAttribute("title", "إيقاف مؤقت (P)");
    bindButton(pauseBtnEl, "pause");

    // ---- Original return value ----
    return {
      updateArrowVisual,
      applyDirDiff,
      computeDirsFromPoint
    };
  }

  // Additional methods for app.js compatibility
  global.TouchControls = {
    initTouchControls,
    // Update key hints display for player mode (P1/P2)
    updateKeyHints: function(mode) {
      // This is a no-op by default; implementations may override
    },
    // Release all visual key states and hide control highlights
    releaseAllVisuals: function() {
      const dpad = document.getElementById('dpad');
      if (dpad) {
        dpad.classList.remove('active');
      }
      const actionBtns = document.querySelectorAll('.touch-btn.active');
      if (actionBtns) {
        actionBtns.forEach(btn => btn.classList.remove('active'));
      }
    },
    // Enable or disable touch controls
    setEnabled: function(enabled) {
      const dpad = document.getElementById('dpad');
      if (dpad) {
        dpad.style.pointerEvents = enabled ? 'auto' : 'none';
      }
      const actionCluster = document.getElementById('action-cluster');
      if (actionCluster) {
        actionCluster.style.pointerEvents = enabled ? 'auto' : 'none';
      }
      const pauseBtn = document.getElementById('pause-btn');
      if (pauseBtn) {
        pauseBtn.style.pointerEvents = enabled ? 'auto' : 'none';
      }
    }
  };

})(window);