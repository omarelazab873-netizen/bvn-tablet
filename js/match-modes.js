/* ============================================================
   match-modes.js
   2vs2 and 2vs1 custom match scoreboard & round tracker
   Note: assets/config/*.xml does not expose a team-count flag
   (3v3 Team Play is compiled inside launch.swf). This tracker
   lets players cleanly manage 2vs2 and 2vs1 Team Play matches.
   ============================================================ */
(function (global) {
  "use strict";

  function initMatchModes(options) {
    const { hudEl, onStateChange } = options;
    if (!hudEl) return null;

    const titleEl = hudEl.querySelector("#hud-mode-title");
    const roundEl = hudEl.querySelector("#hud-round-num");
    const teamALabelEl = hudEl.querySelector("#hud-team-a-label");
    const teamBLabelEl = hudEl.querySelector("#hud-team-b-label");
    const teamADotsEl = hudEl.querySelector("#hud-team-a-dots");
    const teamBDotsEl = hudEl.querySelector("#hud-team-b-dots");
    const scoreAEl = hudEl.querySelector("#hud-score-a");
    const scoreBEl = hudEl.querySelector("#hud-score-b");
    const tipEl = hudEl.querySelector("#hud-tip-text");

    let state = {
      active: false,
      mode: "2vs2", // "2vs2" | "2vs1"
      round: 1,
      scoreA: 0,
      scoreB: 0,
      teamASlots: [true, true], // true = alive, false = KO
      teamBSlots: [true, true],
      collapsed: false
    };

    function emitChange() {
      if (typeof onStateChange === "function") {
        onStateChange(getState());
      }
    }

    function getState() {
      return {
        ...state,
        teamASlots: [...state.teamASlots],
        teamBSlots: [...state.teamBSlots]
      };
    }

    function applyState(nextState, skipEmit) {
      if (!nextState) return;
      state = {
        active: Boolean(nextState.active),
        mode: nextState.mode === "2vs1" ? "2vs1" : "2vs2",
        round: Math.max(1, Number(nextState.round) || 1),
        scoreA: Math.max(0, Number(nextState.scoreA) || 0),
        scoreB: Math.max(0, Number(nextState.scoreB) || 0),
        teamASlots: Array.isArray(nextState.teamASlots)
          ? nextState.teamASlots.map(Boolean)
          : [true, true],
        teamBSlots: Array.isArray(nextState.teamBSlots)
          ? nextState.teamBSlots.map(Boolean)
          : nextState.mode === "2vs1"
          ? [true]
          : [true, true],
        collapsed: Boolean(nextState.collapsed)
      };
      render();
      if (!skipEmit) emitChange();
    }

    function renderDots(container, slots, teamKey) {
      container.innerHTML = "";
      slots.forEach((alive, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "fighter-slot" + (alive ? "" : " ko");
        btn.textContent = String(idx + 1);
        btn.title = alive ? "اضغط لتحديد خروج المقاتل (KO)" : "اضغط لإعادة المقاتل";
        btn.addEventListener("click", () => {
          const list = teamKey === "a" ? state.teamASlots : state.teamBSlots;
          list[idx] = !list[idx];
          checkRoundStatus();
          render();
          emitChange();
        });
        container.appendChild(btn);
      });
    }

    function checkRoundStatus() {
      const aAlive = state.teamASlots.some(Boolean);
      const bAlive = state.teamBSlots.some(Boolean);
      if (!aAlive && bAlive) {
        tipEl.textContent = "🏆 فاز الفريق الثاني بهذه الجولة! اضغط (الجولة التالية).";
      } else if (!bAlive && aAlive) {
        tipEl.textContent = "🏆 فاز الفريق الأول بهذه الجولة! اضغط (الجولة التالية).";
      } else {
        tipEl.textContent =
          state.mode === "2vs2"
            ? "اختر TEAM PLAY داخل اللعبة واستخدم عداد المقاتلين (2 ضد 2)."
            : "اختر TEAM PLAY أو جولة تتابع: مقاتلان (P1) ضد مقاتل واحد (P2).";
      }
    }

    function render() {
      hudEl.classList.toggle("visible", state.active);
      hudEl.classList.toggle("collapsed", state.collapsed);

      const is2v1 = state.mode === "2vs1";
      titleEl.textContent = is2v1 ? "⚔ وضع 2 ضد 1 (2vs1)" : "⚔ وضع 2 ضد 2 (2vs2)";
      teamALabelEl.textContent = "الفريق 1 (P1)";
      teamBLabelEl.textContent = is2v1 ? "المقاتل 2 (P2)" : "الفريق 2 (P2)";
      roundEl.textContent = String(state.round);
      scoreAEl.textContent = String(state.scoreA);
      scoreBEl.textContent = String(state.scoreB);

      renderDots(teamADotsEl, state.teamASlots, "a");
      renderDots(teamBDotsEl, state.teamBSlots, "b");
      checkRoundStatus();
    }

    function activateMode(mode) {
      const is2v1 = mode === "2vs1";
      state.active = true;
      state.mode = is2v1 ? "2vs1" : "2vs2";
      state.round = 1;
      state.scoreA = 0;
      state.scoreB = 0;
      state.teamASlots = [true, true];
      state.teamBSlots = is2v1 ? [true] : [true, true];
      state.collapsed = false;
      render();
      emitChange();
    }

    function hide() {
      state.active = false;
      render();
      emitChange();
    }

    hudEl.querySelector("#hud-toggle-collapse")?.addEventListener("click", () => {
      state.collapsed = !state.collapsed;
      render();
    });

    hudEl.querySelector("#hud-close-btn")?.addEventListener("click", () => {
      hide();
    });

    hudEl.querySelector("#hud-score-a-plus")?.addEventListener("click", () => {
      state.scoreA += 1;
      render();
      emitChange();
    });
    hudEl.querySelector("#hud-score-a-minus")?.addEventListener("click", () => {
      state.scoreA = Math.max(0, state.scoreA - 1);
      render();
      emitChange();
    });
    hudEl.querySelector("#hud-score-b-plus")?.addEventListener("click", () => {
      state.scoreB += 1;
      render();
      emitChange();
    });
    hudEl.querySelector("#hud-score-b-minus")?.addEventListener("click", () => {
      state.scoreB = Math.max(0, state.scoreB - 1);
      render();
      emitChange();
    });

    hudEl.querySelector("#hud-next-round")?.addEventListener("click", () => {
      state.round += 1;
      state.teamASlots = [true, true];
      state.teamBSlots = state.mode === "2vs1" ? [true] : [true, true];
      render();
      emitChange();
    });

    hudEl.querySelector("#hud-reset-btn")?.addEventListener("click", () => {
      activateMode(state.mode);
    });

    render();

    return {
      activateMode,
      hide,
      getState,
      applyState
    };
  }

  global.MatchModes = { initMatchModes };
})(window);
