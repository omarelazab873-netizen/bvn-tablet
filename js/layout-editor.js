/* ============================================================
   layout-editor.js
   Edit Layout feature for Bleach vs Naruto Touch Controls
   Allows dragging and scaling touch controls with localStorage persistence.
   ============================================================ */
(function (global) {
  "use strict";

  let isEditing = false;
  let activeElement = null;
  let floatingPanel = null;
  let currentScale = 1.0;
  let isDragging = false;
  let sliderMoved = false;

  const STORAGE_KEY = "bvn_touch_layout_v1";

  // Elements to make draggable & resizable
  const TARGET_SELECTORS = [
    "#dpad",
    "#action-cluster .touch-btn",
    "#pause-btn"
  ];

  function loadSavedLayout() {
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      if (!data) return;
      const layout = JSON.parse(data);
      for (const selector in layout) {
        const els = document.querySelectorAll(selector);
        els.forEach((el, idx) => {
          const item = layout[selector][idx];
          if (!item) return;
          if (item.left !== undefined) el.style.left = item.left;
          if (item.top !== undefined) el.style.top = item.top;
          if (item.right !== undefined) el.style.right = item.right;
          if (item.bottom !== undefined) el.style.bottom = item.bottom;
          if (item.transform) el.style.transform = item.transform;
          if (item.position) el.style.position = item.position;
        });
      }
    } catch (e) {
      console.error("Failed to load layout:", e);
    }
  }

  function saveLayout() {
    const layout = {};
    TARGET_SELECTORS.forEach((selector) => {
      const els = document.querySelectorAll(selector);
      layout[selector] = [];
      els.forEach((el) => {
        layout[selector].push({
          left: el.style.left || "",
          top: el.style.top || "",
          right: el.style.right || "",
          bottom: el.style.bottom || "",
          transform: el.style.transform || "",
          position: el.style.position || ""
        });
      });
    });
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
      showToastMessage("تم حفظ أماكن وأحجام الأزرار بنجاح! 💾");
    } catch (e) {
      console.error("Failed to save layout:", e);
    }
  }

  function resetLayout() {
    localStorage.removeItem(STORAGE_KEY);
    TARGET_SELECTORS.forEach((selector) => {
      const els = document.querySelectorAll(selector);
      els.forEach((el) => {
        el.style.left = "";
        el.style.top = "";
        el.style.right = "";
        el.style.bottom = "";
        el.style.transform = "";
        el.style.position = "";
      });
    });
    showToastMessage("تمت إعادة ضبط الأزرار للوضع الافتراضي 🔄");
    if (floatingPanel) syncSliderToElement(activeElement);
  }

  function showToastMessage(msg) {
    let toast = document.getElementById("toast-banner");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "toast-banner";
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.classList.add("visible");
    setTimeout(() => toast.classList.remove("visible"), 3000);
  }

  function getScaleFromElement(el) {
    if (!el || !el.style.transform) return 1.0;
    const match = el.style.transform.match(/scale\(([^)]+)\)/);
    return match ? (parseFloat(match[1]) || 1.0) : 1.0;
  }

  function createFloatingPanel() {
    if (floatingPanel) return;
    floatingPanel = document.createElement("div");
    floatingPanel.id = "layout-control-panel";
    floatingPanel.innerHTML = `
      <div class="layout-panel-title">⚙️ تخصيص أماكن وأحجام الأزرار</div>
      <div class="layout-panel-row">
        <label for="layout-scale-slider">الحجم: <span id="layout-scale-val">100%</span></label>
        <input type="range" id="layout-scale-slider" min="0.5" max="2.0" step="0.05" value="1.0">
      </div>
      <div class="layout-panel-buttons">
        <button id="layout-save-btn" type="button">حفظ</button>
        <button id="layout-reset-btn" type="button">إعادة ضبط</button>
        <button id="layout-close-btn" type="button">إغلاق</button>
      </div>
    `;
    document.body.appendChild(floatingPanel);

    const slider = floatingPanel.querySelector("#layout-scale-slider");
    const scaleVal = floatingPanel.querySelector("#layout-scale-val");

    function syncSliderToElement(el) {
      const scale = getScaleFromElement(el);
      slider.value = scale;
      scaleVal.textContent = Math.round(scale * 100) + "%";
    }

    window.syncSliderToElement = syncSliderToElement;

    // ONLY change scale when slider is manually moved
    slider.addEventListener("input", (e) => {
      if (!activeElement) return;
      sliderMoved = true;
      const val = parseFloat(e.target.value);
      scaleVal.textContent = Math.round(val * 100) + "%";
      activeElement.style.transform = `scale(${val})`;
    });

    floatingPanel.querySelector("#layout-save-btn").addEventListener("click", () => {
      saveLayout();
    });

    floatingPanel.querySelector("#layout-reset-btn").addEventListener("click", () => {
      resetLayout();
    });

    floatingPanel.querySelector("#layout-close-btn").addEventListener("click", () => {
      toggleEditMode(false);
    });
  }

  function makeDraggable(el) {
    let startX = 0, startY = 0;
    let initialLeft = 0, initialTop = 0;
    let hasMoved = false;

    const onPointerDown = (e) => {
      if (!isEditing) return;
      e.preventDefault();
      e.stopPropagation();

      // Highlight selected
      document.querySelectorAll(".selected-control").forEach(n => n.classList.remove("selected-control"));
      el.classList.add("selected-control");
      activeElement = el;

      // Sync slider to this element's actual scale (READ ONLY - no mutation)
      const scale = getScaleFromElement(el);
      if (window.syncSliderToElement) {
        window.syncSliderToElement(el);
      }

      // Convert to fixed positioning if not already
      const rect = el.getBoundingClientRect();
      const computedTransform = el.style.transform || "";
      el.style.position = "fixed";
      el.style.right = "auto";
      el.style.bottom = "auto";
      el.style.left = rect.left + "px";
      el.style.top = rect.top + "px";
      // Preserve scale exactly
      el.style.transform = computedTransform || "scale(1.0)";

      startX = e.clientX;
      startY = e.clientY;
      initialLeft = rect.left;
      initialTop = rect.top;
      hasMoved = false;

      try {
        el.setPointerCapture(e.pointerId);
      } catch (_) {}

      el.addEventListener("pointermove", onPointerMove);
      el.addEventListener("pointerup", onPointerUp);
      el.addEventListener("pointercancel", onPointerUp);
    };

    const onPointerMove = (e) => {
      if (!isEditing) return;
      e.preventDefault();
      e.stopPropagation();

      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      // Only apply drag movement, never change scale
      el.style.left = (initialLeft + dx) + "px";
      el.style.top = (initialTop + dy) + "px";
      hasMoved = true;
    };

    const onPointerUp = (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        el.releasePointerCapture(e.pointerId);
      } catch (_) {}
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("pointercancel", onPointerUp);
    };

    el.addEventListener("pointerdown", onPointerDown);
  }

  function toggleEditMode(forceState) {
    isEditing = forceState !== undefined ? forceState : !isEditing;
    const touchOverlay = document.getElementById("touch-overlay");

    if (isEditing) {
      document.body.classList.add("layout-edit-mode");
      if (touchOverlay) touchOverlay.classList.add("layout-edit-mode");
      createFloatingPanel();
      if (floatingPanel) floatingPanel.classList.add("visible");
      showToastMessage("وضع التعديل مفعل: اسحب أي زر لتغيير مكانه، أو استخدم الشريط لتغيير الحجم.");

      // Bind draggable to all targets
      TARGET_SELECTORS.forEach((selector) => {
        document.querySelectorAll(selector).forEach((el) => {
          makeDraggable(el);
          el.style.pointerEvents = "auto";
        });
      });
    } else {
      document.body.classList.remove("layout-edit-mode");
      if (touchOverlay) touchOverlay.classList.remove("layout-edit-mode");
      if (floatingPanel) floatingPanel.classList.remove("visible");
      document.querySelectorAll(".selected-control").forEach(n => n.classList.remove("selected-control"));
      activeElement = null;
      showToastMessage("تم الخروج من وضع التعديل وحفظ الحالة مؤقتاً.");
    }
  }

  function initLayoutEditor() {
    loadSavedLayout();

    const editBtn = document.getElementById("btn-edit-layout");
    if (editBtn) {
      editBtn.removeEventListener("click", toggleEditMode);
      editBtn.addEventListener("click", toggleEditMode);
    }
  }

  // Initialize on DOM load or immediately if already loaded
  if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", initLayoutEditor);
  } else {
    initLayoutEditor();
  }

  global.LayoutEditor = { toggleEditMode, loadSavedLayout, saveLayout, resetLayout };
})(window);