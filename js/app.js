/* ============================================================
   app.js
   Main controller wiring Ruffle, TouchControls, InputBridge,
   LAN Host/Join WebRTC multiplayer, and local tablet folder loader.
   ============================================================ */
(function () {
  "use strict";

  const container = document.getElementById("game-container");
  const remoteVideo = document.getElementById("remote-video");
  const menuToggleBtn = document.getElementById("menu-toggle-btn");
  const topMenu = document.getElementById("top-menu");
  const statusDot = document.getElementById("menu-status-dot");
  const menuLabel = document.getElementById("menu-toggle-label");
  const toastBanner = document.getElementById("toast-banner");

  const btnSolo = document.getElementById("btn-solo");
  const btnHost = document.getElementById("btn-host");
  const btnJoin = document.getElementById("btn-join");
  const btnVeryLow = document.getElementById("btn-very-low");
  const btnToggleTouch = document.getElementById("btn-toggle-touch");
  const btnFullscreen = document.getElementById("btn-fullscreen");
  const btnEditLayout = document.getElementById("btn-edit-layout");

  const hostModal = document.getElementById("host-modal");
  const joinModal = document.getElementById("join-modal");
  const lobbyModal = document.getElementById("lobby-modal");
  const hostIpEl = document.getElementById("host-ip-value");
  const hostUrlEl = document.getElementById("host-url-value");
  const hostCodeEl = document.getElementById("host-room-code");
  const hostBadgeEl = document.getElementById("host-conn-badge");
  const joinCodeInput = document.getElementById("join-code-input");
  const joinServerInput = document.getElementById("join-server-input");
  const joinBadgeEl = document.getElementById("join-conn-badge");

  const touchOverlay = document.getElementById("touch-overlay");
  const statusOverlay = document.getElementById("status-overlay");
  const statusTitle = document.getElementById("status-title");
  const statusMessage = document.getElementById("status-message");

  let appMode = "solo"; // "solo" | "host" | "guest"
  let selectedMatchMode = "1v1";
  let rufflePlayer = null;
  let toastTimer = null;
  let veryLowQuality = false;
  let lan = null;
  const nativeDpr = window.devicePixelRatio || 1;

  // ---------- Local Folder Interceptor (No Server / No ServiceWorker Needed) ----------
  const localBlobMap = new Map();
  const originalFetch = window.fetch.bind(window);

  window.fetch = async function (input, init) {
    const urlStr = typeof input === "string" ? input : input?.url || "";
    if (urlStr.includes("/local-bvn/")) {
      const relPath = decodeURIComponent(urlStr.split("/local-bvn/")[1].split("?")[0]);
      const file = localBlobMap.get(relPath);
      if (file) {
        return new Response(file, {
          status: 200,
          headers: { "Content-Type": file.type || "application/octet-stream" }
        });
      }
      return new Response("Not Found: " + relPath, { status: 404 });
    }
    return originalFetch(input, init);
  };

  function updateGameVisibility() {
    if (!container || !remoteVideo) return;
    if (appMode !== "guest") {
      remoteVideo.style.display = "none";
      remoteVideo.style.pointerEvents = "none";
      remoteVideo.style.zIndex = "-1";
      container.style.display = "block";
      container.style.visibility = "visible";
      container.style.opacity = "1";
      container.style.zIndex = "1";
    } else {
      container.style.display = "none";
      container.style.visibility = "hidden";
      container.style.opacity = "0";
      remoteVideo.style.display = "block";
      remoteVideo.style.zIndex = "5";
    }
  }

  updateGameVisibility();

  function loadVeryLowQuality() {
    try {
      const saved = localStorage.getItem("bvn_very_low");
      veryLowQuality = saved === "true";
      if (btnVeryLow) {
        btnVeryLow.classList.toggle("mode-active", veryLowQuality);
        btnVeryLow.setAttribute("aria-pressed", String(veryLowQuality));
      }
    } catch (_) {}
  }

  function saveVeryLowQuality() {
    try {
      localStorage.setItem("bvn_very_low", String(veryLowQuality));
    } catch (_) {}
  }

  function applyVeryLowQuality(enabled) {
    veryLowQuality = Boolean(enabled);
    document.body.classList.toggle("quality-very-low", veryLowQuality);
    if (btnVeryLow) {
      btnVeryLow.classList.toggle("mode-active", veryLowQuality);
      btnVeryLow.setAttribute("aria-pressed", String(veryLowQuality));
    }
    try {
      Object.defineProperty(window, "devicePixelRatio", {
        configurable: true,
        get: () => (veryLowQuality ? Math.max(0.5, nativeDpr * 0.65) : nativeDpr)
      });
    } catch (_) {}
    window.dispatchEvent(new Event("resize"));
    saveVeryLowQuality();
  }

  function showError(title, htmlMessage) {
    if (statusTitle) statusTitle.textContent = title;
    if (statusMessage) statusMessage.innerHTML = htmlMessage;
    if (statusOverlay) statusOverlay.classList.add("visible");
  }

  function showToast(message, durationMs = 3400) {
    if (!toastBanner) return;
    toastBanner.textContent = message;
    toastBanner.classList.add("visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastBanner.classList.remove("visible");
    }, durationMs);
  }

  function setMenuOpen(open) {
    if (topMenu) topMenu.classList.toggle("open", open);
    document.body.classList.toggle("menu-open", open);
  }

  function updateStatusUI() {
    btnSolo?.classList.toggle("active", appMode === "solo");
    btnHost?.classList.toggle("host-active", appMode === "host");
    btnJoin?.classList.toggle("join-active", appMode === "guest");
    document.body.classList.toggle("mode-join", appMode === "guest");

    if (statusDot) statusDot.className = "status-dot";
    if (appMode === "host") {
      statusDot?.classList.add("waiting");
      if (menuLabel) menuLabel.textContent = "مضيف (Host)";
    } else if (appMode === "guest") {
      statusDot?.classList.add("online");
      if (menuLabel) menuLabel.textContent = "لاعب 2 (Join)";
    } else {
      if (menuLabel) menuLabel.textContent = "القائمة";
    }
  }

  function setBadge(el, text, cls) {
    if (!el) return;
    el.textContent = text;
    el.className = "conn-badge" + (cls ? " " + cls : "");
  }
  // ---------- Prevent accidental scroll / zoom on touch ----------
  const preventTouch = (e) => {
    const interactive = e.target.closest(
      ".modal-card, #top-menu, #match-hud, #menu-toggle-btn, input, button, label"
    );
    if (interactive && !e.target.closest("#touch-overlay")) {
      return;
    }
    if (e.cancelable) e.preventDefault();
  };
  document.addEventListener("touchmove", preventTouch, { passive: false });
  document.addEventListener("gesturestart", preventTouch, { passive: false });
  document.addEventListener("gesturechange", preventTouch, { passive: false });
  document.addEventListener("gestureend", preventTouch, { passive: false });
  document.addEventListener(
    "wheel",
    (e) => {
      if (e.ctrlKey && e.cancelable) e.preventDefault();
    },
    { passive: false }
  );

  // ---------- Touch Controls -> InputBridge or Network ----------
  const touchControls = window.TouchControls?.initTouchControls({
    dpadEl: document.getElementById("dpad"),
    actionClusterEl: document.getElementById("action-cluster"),
    pauseBtnEl: document.getElementById("pause-btn"),
    onAction: (action, type) => {
      if (appMode === "guest" && lan) {
        lan.sendInput(action, type === "down" ? 1 : 0);
      } else {
        const keyCode = window.InputBridge.getCodeForAction(action, "p1");
        if (!keyCode) return;
        if (type === "down") {
          window.InputBridge.pressKey(keyCode);
        } else {
          window.InputBridge.releaseKey(keyCode);
        }
      }
    }
  });

  window.InputBridge?.setPlayerGetter(() => rufflePlayer);

  // ---------- Multiplayer (PeerJS / WebRTC) ----------
  if (window.LanMultiplayer) {
    lan = new window.LanMultiplayer({
      onMatchStart: ({ mode }) => {
        lobbyModal?.classList.remove("open");
        hostModal?.classList.remove("open");
        joinModal?.classList.remove("open");

        appMode = appMode === "host" ? "host" : "guest";
        updateStatusUI();
        window.lan = lan;

        if (rufflePlayer) {
          try {
            rufflePlayer.quality = "low";
          } catch (_) {}
        }

        if (typeof window.switchToVSMode === "function") {
          window.switchToVSMode(mode);
        }

        touchControls?.updateKeyHints?.(appMode === "guest" ? "p2" : "p1");
        showToast("تم بدء المباراة: " + mode + "! 🎮", 4000);
      },
      onRoomCreated: (info) => {
        if (hostIpEl) hostIpEl.textContent = info.ip || "P2P Cloud";
        if (hostUrlEl) hostUrlEl.textContent = info.url || location.href;
        if (hostCodeEl) hostCodeEl.textContent = info.code;
        setBadge(hostBadgeEl, "في انتظار انضمام اللاعب الثاني...", "warn");
        showToast(`تم إنشاء الغرفة: ${info.code}`);
      },
      onGuestJoined: () => {
        if (statusDot) statusDot.className = "status-dot online";
        setBadge(hostBadgeEl, "انضم اللاعب الثاني! جارٍ بث الشاشة...", "ok");
        showToast("تم اتصال اللاعب الثاني 🎮");
      },
      onLobbyReady: () => {
        lobbyModal?.classList.add("open");
        showToast("اللاعب الثاني انضم! اختر وضع اللعب 🎮", 4000);
      },
      onGuestLeft: () => {
        window.InputBridge?.releasePlayer2Keys();
        if (statusDot) statusDot.className = "status-dot waiting";
        setBadge(hostBadgeEl, "غادر اللاعب الثاني. في انتظار لاعب جديد...", "warn");
        showToast("غادر اللاعب الثاني الغرفة.");
      },
      onJoinedRoom: (msg) => {
        appMode = "guest";
        updateStatusUI();
        touchControls?.updateKeyHints?.("p2");
        setBadge(joinBadgeEl, `تم الانضمام للغرفة ${msg.code}!`, "ok");
        joinModal?.classList.remove("open");
        setMenuOpen(false);
        updateGameVisibility();
        showToast(`تم الانضمام للغرفة ${msg.code} (أنت اللاعب الثاني P2)`, 3000);
      },
      onRemoteStream: ({ stream }) => {
        if (!remoteVideo) return;
        remoteVideo.srcObject = stream;
        if (appMode === "guest") {
          remoteVideo.style.display = "block";
          remoteVideo.style.zIndex = "5";
        }
        remoteVideo.play().catch(() => {});
      },
      onRemoteInput: ({ key, action }) => {
        const isDown = action === "down" || action === "press" || action === 1;
        const p2Code = window.InputBridge.getCodeForAction(key, "p2") || key;
        if (isDown) {
          window.InputBridge.focusPlayer();
          window.InputBridge.pressKey(p2Code);
        } else {
          window.InputBridge.releaseKey(p2Code);
        }
      },
      onRemoteReleaseAll: () => {
        window.InputBridge?.releasePlayer2Keys();
      },
      onPeerState: ({ state }) => {
        if (appMode === "host" && state === "connected") {
          setBadge(hostBadgeEl, "متصل — يتم البث المباشر للاعب الثاني ✅", "ok");
        } else if (appMode === "guest" && state === "connected") {
          showToast("تم الاتصال بجهاز الـ Host بنجاح ✅", 2500);
        }
      },
      onHostLeft: () => {
        showToast("أغلق المضيف الغرفة. العودة للوضع الفردي.", 4000);
        switchToSolo();
      },
      onDisconnected: () => {
        if (appMode !== "solo") {
          showToast("انقطع الاتصال.", 4000);
          switchToSolo();
        }
      },
      onError: ({ message }) => {
        if (hostModal?.classList.contains("open")) setBadge(hostBadgeEl, message, "err");
        if (joinModal?.classList.contains("open")) setBadge(joinBadgeEl, message, "err");
        showToast(message, 4500);
      }
    });

    lan.setCanvasGetter(() => {
      if (rufflePlayer && rufflePlayer.shadowRoot) {
        return rufflePlayer.shadowRoot.querySelector("canvas");
      }
      return null;
    });
  }

  function switchToSolo() {
    touchControls?.releaseAllVisuals?.();
    window.InputBridge?.releaseAll();
    lan?.stop();
    if (remoteVideo) remoteVideo.srcObject = null;
    appMode = "solo";
    updateGameVisibility();
    touchControls?.updateKeyHints?.("p1");
    updateStatusUI();
    hostModal?.classList.remove("open");
    joinModal?.classList.remove("open");
  }

  // ---------- Menu & Modal Listeners ----------
  menuToggleBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    setMenuOpen(!topMenu.classList.contains("open"));
  });

  btnSolo?.addEventListener("click", () => {
    switchToSolo();
    setMenuOpen(false);
    showToast("تم التبديل إلى اللعب الفردي / المحلي (P1).");
  });

  btnHost?.addEventListener("click", async () => {
    hostModal?.classList.add("open");
    joinModal?.classList.remove("open");
    setMenuOpen(false);
    if (appMode === "host" && lan?.roomCode) return;
    setBadge(hostBadgeEl, "جارٍ إنشاء الغرفة...", "warn");
    try {
      const info = await lan.fetchServerInfo();
      if (info) {
        if (hostIpEl) hostIpEl.textContent = info.ip;
        if (hostUrlEl) hostUrlEl.textContent = info.url;
      }
      appMode = "host";
      updateStatusUI();
      touchControls?.updateKeyHints?.("p1");
      await lan.startHost();
    } catch (err) {
      appMode = "solo";
      updateStatusUI();
      setBadge(hostBadgeEl, err.message, "err");
    }
  });

  btnJoin?.addEventListener("click", () => {
    joinModal?.classList.add("open");
    hostModal?.classList.remove("open");
    setMenuOpen(false);
    if (joinServerInput && !joinServerInput.value) {
      joinServerInput.value = location.host;
    }
    setBadge(joinBadgeEl, "أدخل كود الغرفة الذي يظهر على جهاز الـ Host.", "");
    setTimeout(() => joinCodeInput?.focus(), 100);
  });

  hostModal?.addEventListener("click", (e) => {
    if (e.target === hostModal) hostModal.classList.remove("open");
  });
  joinModal?.addEventListener("click", (e) => {
    if (e.target === joinModal) joinModal.classList.remove("open");
  });

  document.getElementById("host-close-btn")?.addEventListener("click", () => {
    hostModal?.classList.remove("open");
  });
  document.getElementById("host-stop-btn")?.addEventListener("click", () => {
    switchToSolo();
    showToast("تم إغلاق الغرفة.");
  });
  document.getElementById("host-copy-code-btn")?.addEventListener("click", async () => {
    const code = hostCodeEl?.textContent.trim();
    if (!code || code === "----") return;
    try {
      await navigator.clipboard.writeText(code);
      showToast(`تم نسخ الكود: ${code}`);
    } catch {
      showToast(`الكود: ${code}`);
    }
  });
  document.getElementById("host-copy-url-btn")?.addEventListener("click", async () => {
    const url = hostUrlEl?.textContent.trim();
    if (!url || url === "---") return;
    try {
      await navigator.clipboard.writeText(url);
      showToast("تم نسخ الرابط.");
    } catch {
      showToast(url);
    }
  });

  document.getElementById("join-close-btn")?.addEventListener("click", () => {
    joinModal?.classList.remove("open");
  });

  const handleJoinSubmit = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const code = joinCodeInput?.value.trim().toUpperCase();
    const serverHost = joinServerInput?.value.trim() || location.host;
    if (!code) {
      setBadge(joinBadgeEl, "يرجى إدخال كود الغرفة.", "err");
      return;
    }
    setBadge(joinBadgeEl, "جارٍ الاتصال بالغرفة...", "warn");
    try {
      await lan.joinRoom(code, serverHost);
    } catch (err) {
      setBadge(joinBadgeEl, err.message, "err");
    }
  };

  document.getElementById("joinRoomSubmitBtn")?.addEventListener("click", handleJoinSubmit);
  document.getElementById("join-form")?.addEventListener("submit", handleJoinSubmit);

  if (btnVeryLow) {
    btnVeryLow.addEventListener("click", () => {
      applyVeryLowQuality(!veryLowQuality);
      setMenuOpen(false);
      showToast(
        veryLowQuality
          ? "تم تفعيل جودة Very Low لتوفير الرام."
          : "تمت إعادة الجودة العادية (100%)."
      );
    });
  }

  if (btnToggleTouch && touchOverlay) {
    btnToggleTouch.addEventListener("click", () => {
      const hidden = touchOverlay.classList.toggle("hidden");
      btnToggleTouch.textContent = hidden ? "🎮 إظهار الأزرار" : "🎮 إخفاء الأزرار";
      if (hidden && touchControls) {
        touchControls?.releaseAllVisuals?.();
        window.InputBridge?.releaseAll();
      }
    });
  }

  btnEditLayout?.addEventListener("click", () => {
    if (window.LayoutEditor) {
      window.LayoutEditor.toggleEditMode();
    } else {
      showToast("خطأ: لم يتم تحميل وحدة تعديل الأزرار.");
    }
  });

  btnFullscreen?.addEventListener("click", async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch (_) {
      showToast("المتصفح لا يدعم ملء الشاشة تلقائياً هنا.");
    }
  });

  remoteVideo?.addEventListener("pointerdown", () => {
    if (remoteVideo.srcObject && remoteVideo.paused) {
      remoteVideo.play().catch(() => {});
    }
  });

  function sendPauseEscapeBackspace() {
    window.InputBridge?.pressKey("Escape");
    setTimeout(() => {
      window.InputBridge?.pressKey("Backspace");
      setTimeout(() => {
        window.InputBridge?.releaseKey("Escape");
        window.InputBridge?.releaseKey("Backspace");
      }, 50);
    }, 100);
  }

  if (touchControls) {
    const originalOnAction = touchControls.onAction;
    touchControls.onAction = (action, type) => {
      if (action === "pause") {
        sendPauseEscapeBackspace();
      } else if (originalOnAction) {
        originalOnAction(action, type);
      }
    };
  }

  // ---------- Load Ruffle & Local Folder Picker ----------
  async function bootRuffleFromUrl(swfUrl, baseUrl) {
    if (!window.RufflePlayer) {
      showError("Ruffle files not found", "تأكد من وجود مجلد ruffle بجانب index.html.");
      return;
    }
    const ruffle = window.RufflePlayer.newest();
    const player = ruffle.createPlayer();
    player.style.width = "100%";
    player.style.height = "100%";
    container.innerHTML = "";
    container.appendChild(player);
    rufflePlayer = player;
    player.quality = "low";

    await player.load({
      url: swfUrl,
      base: baseUrl
    });
  }

  async function handleFolderFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    localBlobMap.clear();
    let launchFile = null;

    for (const file of files) {
      const parts = file.webkitRelativePath.split("/");
      parts.shift();
      const relPath = parts.join("/");
      localBlobMap.set(relPath, file);
      if (relPath.toLowerCase() === "launch.swf") {
        launchFile = file;
      }
    }

    if (!launchFile) {
      showToast("❌ لم يتم العثور على launch.swf داخل المجلد المختار!", 4000);
      return;
    }

    statusOverlay?.classList.remove("visible");
    setMenuOpen(false);
    showToast(`تم تحميل ${files.length} ملف من جهازك! جاري التشغيل... 🚀`, 3000);

    const launchUrl = URL.createObjectURL(launchFile);
    await bootRuffleFromUrl(launchUrl, "./local-bvn/");
  }

  document.getElementById("top-folder-picker")?.addEventListener("change", (e) => {
    handleFolderFiles(e.target.files);
  });

  function showLocalFolderPicker() {
    if (!statusOverlay) return;
    statusOverlay.innerHTML = `
      <div style="text-align:center; padding: 20px; max-width: 420px; margin: auto;">
        <h3 style="color:#ff9800; margin-bottom:10px;">📂 تشغيل اللعبة من ذاكرة التابلت</h3>
        <p style="color:#cbd5e1; font-size:14px; line-height:1.6;">
          اختر مجلد اللعبة الكامل من ذاكرة جهازك (الذي يحتوي على <code>launch.swf</code> ومجلد <code>assets</code>).<br>
          <small style="color:#94a3b8;">* إذا كنت ستنضم كـ (Join) لغرفة صديقك، يمكنك تخطي هذه الخطوة والانضمام مباشرة.</small>
        </p>
        <label style="display:inline-block; margin-top:15px; background:#e65100; color:#fff; padding:12px 24px; border-radius:8px; cursor:pointer; font-weight:bold;">
          📁 تحديد مجلد اللعبة من الجهاز
          <input type="file" id="overlay-folder-input" webkitdirectory directory multiple style="display:none;">
        </label>
        <br>
        <button id="skip-folder-for-join" type="button" style="margin-top:12px; background:transparent; border:1px solid #475569; color:#94a3b8; padding:8px 16px; border-radius:6px; cursor:pointer;">
          تخطي (للدخول كـ Join فقط)
        </button>
      </div>
    `;
    statusOverlay.classList.add("visible");

    document.getElementById("skip-folder-for-join")?.addEventListener("click", () => {
      statusOverlay.classList.remove("visible");
      showToast("تم التخطي. يمكنك الآن الضغط على Join والانضمام لغرفة صديقك.");
    });

    document.getElementById("overlay-folder-input")?.addEventListener("change", (e) => {
      handleFolderFiles(e.target.files);
    });
  }

  window.addEventListener("load", async () => {
    updateStatusUI();
    loadVeryLowQuality();
    touchControls?.updateKeyHints?.("p1");

    try {
      const probe = await fetch("./launch.swf", { method: "HEAD" });
      if (probe.ok) {
        await bootRuffleFromUrl("./launch.swf", "./");
      } else {
        showLocalFolderPicker();
      }
    } catch (_) {
      showLocalFolderPicker();
    }
  });

  // ---------- Global Lobby Mode Functions ----------
  window.selectLobbyMode = function (mode, btnEl) {
    window.currentLobbyMode = mode;
    selectedMatchMode = mode;
    const matchModeBtns = lobbyModal?.querySelectorAll(".match-mode-btn");
    matchModeBtns?.forEach((b) => b.classList.remove("active"));
    btnEl?.classList.add("active");

    const statusEl = document.getElementById("lobby-status-badge");
    if (statusEl) {
      statusEl.textContent = `تم اختيار: ${mode}`;
    }
    showToast(`تم اختيار وضع: ${mode}`);
  };

  window.startLobbyMatch = function () {
    const mode = window.currentLobbyMode || selectedMatchMode || "1v1";
    lan?.sendMatchStart(mode);

    lobbyModal?.classList.remove("open");
    hostModal?.classList.remove("open");
    joinModal?.classList.remove("open");

    appMode = "host";
    updateStatusUI();

    if (rufflePlayer) {
      try {
rufflePlayer.quality = "low";
} catch (_) {}
}
if (typeof window.switchToVSMode === "function") {
window.switchToVSMode(mode);
}
touchControls?.updateKeyHints?.(appMode === "guest" ? "p2" : "p1");
showToast("تم بدء المباراة: " + mode + "! 🎮", 4000);
};
})();