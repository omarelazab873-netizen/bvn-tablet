/* ============================================================
   app.js
   Main controller wiring Ruffle, TouchControls, InputBridge,
   LAN Host/Join WebRTC multiplayer, and character selection.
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
  let selectedMatchMode = "1v1"; // Default selected match mode
  let rufflePlayer = null;
  let toastTimer = null;
  let veryLowQuality = false;
  let layoutEditMode = false;
  let lan = null;
  const nativeDpr = window.devicePixelRatio || 1;

  // Ensure game container visibility based on app mode
  function updateGameVisibility() {
    const gameContainer = document.getElementById("game-container");
    const remoteVideo = document.getElementById("remote-video");
    
    if (!gameContainer || !remoteVideo) return;
    
    if (appMode !== "guest") {
      // Host or Solo: show game container, hide remote video
      remoteVideo.style.display = "none";
      remoteVideo.style.pointerEvents = "none";
      remoteVideo.style.zIndex = "-1";
      gameContainer.style.display = "block";
      gameContainer.style.visibility = "visible";
      gameContainer.style.opacity = "1";
      gameContainer.style.zIndex = "1";
    } else {
      // Guest: hide game container, remote video will be shown when stream arrives
      gameContainer.style.display = "none";
      gameContainer.style.visibility = "hidden";
      gameContainer.style.opacity = "0";
      // Remote video display will be set when stream arrives
      remoteVideo.style.display = "block";
      remoteVideo.style.zIndex = "5";
    }
  }
  
  // Call on init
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
    // ONLY: Reduce devicePixelRatio for RAM/GPU savings (no visual zoom/crop)
    try {
      Object.defineProperty(window, "devicePixelRatio", {
        configurable: true,
        get: () => (veryLowQuality ? Math.max(0.5, nativeDpr * 0.65) : nativeDpr)
      });
    } catch (_) {
      // Fallback
    }
    window.dispatchEvent(new Event("resize"));
    saveVeryLowQuality();
  }

  function showError(title, htmlMessage) {
    statusTitle.textContent = title;
    statusMessage.innerHTML = htmlMessage;
    statusOverlay.classList.add("visible");
  }

  function showToast(message, durationMs = 3400) {
    toastBanner.textContent = message;
    toastBanner.classList.add("visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastBanner.classList.remove("visible");
    }, durationMs);
  }

  function setMenuOpen(open) {
    topMenu.classList.toggle("open", open);
    document.body.classList.toggle("menu-open", open);
  }

  function updateStatusUI() {
    btnSolo.classList.toggle("active", appMode === "solo");
    btnHost.classList.toggle("host-active", appMode === "host");
    btnJoin.classList.toggle("join-active", appMode === "guest");
    document.body.classList.toggle("mode-join", appMode === "guest");

    statusDot.className = "status-dot";
    if (appMode === "host") {
      statusDot.classList.add("waiting");
      menuLabel.textContent = "مضيف (Host)";
    } else if (appMode === "guest") {
      statusDot.classList.add("online");
      menuLabel.textContent = "لاعب 2 (Join)";
    } else {
      menuLabel.textContent = "القائمة";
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
      ".modal-card, #top-menu, #match-hud, #menu-toggle-btn, input, button"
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

  const touchControls = window.TouchControls.initTouchControls({
    dpadEl: document.getElementById("dpad"),
    actionClusterEl: document.getElementById("action-cluster"),
    pauseBtnEl: document.getElementById("pause-btn"),
       onAction: (action, type) => {
      if (appMode === "guest" && lan) {
        lan.sendInput(action, type === "down" ? 1 : 0);
      } else {
        // Local/solo mode: use InputBridge directly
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

  window.InputBridge.setPlayerGetter(() => rufflePlayer);

  // ---------- LAN Multiplayer (WebSocket + WebRTC) ----------

  lan = new window.LanMultiplayer({
    onMatchStart: ({ mode }) => {
      // Close lobby modal for both
      if (lobbyModal) lobbyModal.classList.remove("open");
      if (hostModal) hostModal.classList.remove("open");
      if (joinModal) joinModal.classList.remove("open");
      
      appMode = (appMode === "host") ? "host" : "guest";
      updateStatusUI();
      
      // Make lan available globally
      window.lan = lan;
      
      // Turbo Mode: Set Ruffle quality to low for tablet performance
      if (rufflePlayer) {
        try {
          rufflePlayer.quality = "low";
          console.log("Turbo Mode: Ruffle quality set to low");
        } catch (_) {}
      }
      
      // Switch to VS mode (2P)
      if (typeof window.switchToVSMode === "function") {
        window.switchToVSMode(mode);
      } else {
        showToast("تم بدء المباراة: " + mode + " - وضع VS (2P)", 4000);
      }
      
      // Enable touch controls sending immediately
      touchControls?.updateKeyHints?.(appMode === "guest" ? "p2" : "p1");
      showToast("تم بدء المباراة: " + mode + "! 🎮", 4000);
    },
    onRoomCreated: (info) => {
      hostIpEl.textContent = info.ip || "127.0.0.1";
      hostUrlEl.textContent = info.url || `http://${location.host}`;
      hostCodeEl.textContent = info.code;
      setBadge(hostBadgeEl, "في انتظار انضمام اللاعب الثاني...", "warn");
      showToast(`تم إنشاء الغرفة: ${info.code}`);
    },
    onGuestJoined: () => {
      statusDot.className = "status-dot online";
      setBadge(hostBadgeEl, "انضم اللاعب الثاني! جارٍ بث الشاشة...", "ok");
      showToast("تم اتصال اللاعب الثاني عبر الشبكة المحلية 🎮");
    },
    onLobbyReady: () => {
      // Show Lobby Modal for Host
      if (lobbyModal) {
        lobbyModal.classList.add("open");
      }
      showToast("اللاعب الثاني انضم! اختر وضع اللعب 🎮", 4000);
    },
    onGuestLeft: () => {
      window.InputBridge.releasePlayer2Keys();
      statusDot.className = "status-dot waiting";
      setBadge(hostBadgeEl, "غادر اللاعب الثاني. في انتظار لاعب جديد...", "warn");
      showToast("غادر اللاعب الثاني الغرفة.");
    },
    onJoinedRoom: (msg) => {
      appMode = "guest";
      updateStatusUI();
      touchControls?.updateKeyHints?.("p2");
      setBadge(joinBadgeEl, `تم الانضمام للغرفة ${msg.code}!`, "ok");
      joinModal.classList.remove("open");
      setMenuOpen(false);
      
      // Hide game container for guest to prevent black screen / RAM consumption
      const gameContainer = document.getElementById("game-container");
      if (gameContainer) {
        gameContainer.style.display = "none";
        gameContainer.style.visibility = "hidden";
        gameContainer.style.opacity = "0";
      }
      

      
      showToast(`تم الانضمام للغرفة ${msg.code} (أنت اللاعب الثاني P2)`, 3000);
    },
    onRemoteStream: ({ stream }) => {
      // Connect stream to video element
      remoteVideo.srcObject = stream;
      
      // Show video only for guest
      if (appMode === "guest") {
        remoteVideo.style.display = 'block';
        remoteVideo.style.zIndex = '5';
      }
      
      // Play video (handle autoplay policy)
      remoteVideo.play().catch(e => {
        console.log("Video play prevented:", e);
        // Show waiting text if autoplay failed
        if (appMode === "guest") {
          const statusOverlay = document.getElementById("status-overlay");
          if (statusOverlay) {
            statusOverlay.innerHTML = `
              <div style="text-align:center; color:#64748b; font-size:14px;">
                جاري استقبال البث من المضيف...
              </div>
              <div style="text-align:center; margin-top:8px; font-size:11px; color:#94a3b8;">
                الاتصال جاري، يرجى الانتظار...
              </div>
            `;
            statusOverlay.classList.add("visible");
          }
	  }});
      
      
      // Emit event for other handlers
      if (lan && lan.callbacks && lan.callbacks.onRemoteStream) {
        lan.callbacks.onRemoteStream({ stream });
      }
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
      window.InputBridge.releasePlayer2Keys();
    },
    onPeerState: ({ state }) => {
      if (appMode === "host") {
        if (state === "connected") {
          setBadge(hostBadgeEl, "متصل — يتم البث المباشر للاعب الثاني ✅", "ok");
        } else if (state === "disconnected" || state === "failed") {
          setBadge(hostBadgeEl, "انقطاع بث الفيديو مؤقتاً.", "err");
        }
      } else if (appMode === "guest") {
        if (state === "connected") {
          showToast("بدأت بث شاشة اللعبة بنجاح ✅", 2500);
        } else if (state === "disconnected" || state === "failed") {
          showToast("انقطع اتصال البث مع جهاز الـ Host.", 4000);
        }
      }
    },
    onHostLeft: () => {
      showToast("أغلق المضيف الغرفة. العودة للوضع الفردي.", 4000);
      switchToSolo();
    },
    onDisconnected: () => {
      if (appMode !== "solo") {
        showToast("انقطع الاتصال بالسيرفر المحلي.", 4000);
        switchToSolo();
      }
    },
    onError: ({ message }) => {
      if (hostModal && hostModal.classList.contains("open")) {
        setBadge(hostBadgeEl, message, "err");
      }
      if (joinModal && joinModal.classList.contains("open")) {
        setBadge(joinBadgeEl, message, "err");
      }
      showToast(message, 4500);
    }
  });

  lan.setCanvasGetter(() => {
    if (rufflePlayer && rufflePlayer.shadowRoot) {
      return rufflePlayer.shadowRoot.querySelector("canvas");
    }
    return null;
  });

  function switchToSolo() {
    touchControls?.releaseAllVisuals?.();
    window.InputBridge.releaseAll();
    lan.stop();
    remoteVideo.srcObject = null;
    appMode = "solo";
    touchControls?.updateKeyHints?.("p1");
    updateStatusUI();
    hostModal.classList.remove("open");
    joinModal.classList.remove("open");
  }

  // ---------- Menu & Modal Listeners ----------

  menuToggleBtn.addEventListener("click", () => {
    setMenuOpen(!topMenu.classList.contains("open"));
  });

  btnSolo?.addEventListener("click", () => {
    switchToSolo();
    setMenuOpen(false);
    showToast("تم التبديل إلى اللعب الفردي / المحلي (P1).");
  });

  btnHost?.addEventListener("click", async () => {
    if (hostModal) hostModal.classList.add("open");
    if (joinModal) joinModal.classList.remove("open");
    if (appMode === "host" && lan.roomCode) {
      return;
    }
    setBadge(hostBadgeEl, "جارٍ الاتصال بالسيرفر المحلي وإنشاء الغرفة...", "warn");
    try {
      const info = await lan.fetchServerInfo();
      if (info) {
        hostIpEl.textContent = info.ip;
        hostUrlEl.textContent = info.url;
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
    if (joinModal) joinModal.classList.add("open");
    if (hostModal) hostModal.classList.remove("open");
    if (!joinServerInput.value) {
      joinServerInput.value = location.host;
    }
    setBadge(joinBadgeEl, "أدخل كود الغرفة الذي يظهر على جهاز الـ Host.", "");
    setTimeout(() => joinCodeInput.focus(), 100);
  });

  if (hostModal) {
    hostModal.addEventListener("click", (e) => {
      if (e.target === hostModal) hostModal.classList.remove("open");
    });
  }
  if (joinModal) {
    joinModal.addEventListener("click", (e) => {
      if (e.target === joinModal) joinModal.classList.remove("open");
    });
  }

  document.getElementById("host-close-btn")?.addEventListener("click", () => {
    hostModal.classList.remove("open");
  });
  document.getElementById("host-stop-btn")?.addEventListener("click", () => {
    switchToSolo();
    showToast("تم إغلاق الغرفة.");
  });
  document.getElementById("host-copy-code-btn")?.addEventListener("click", async () => {
    const code = hostCodeEl.textContent.trim();
    if (!code || code === "----") return;
    try {
      await navigator.clipboard.writeText(code);
      showToast(`تم نسخ الكود: ${code}`);
    } catch {
      showToast(`الكود: ${code}`);
    }
  });
  document.getElementById("host-copy-url-btn")?.addEventListener("click", async () => {
    const url = hostUrlEl.textContent.trim();
    if (!url || url === "---") return;
    try {
      await navigator.clipboard.writeText(url);
      showToast("تم نسخ رابط الدخول للشبكة المحلية.");
    } catch {
      showToast(url);
    }
  });

  if (joinModal) {
    document.getElementById("join-close-btn")?.addEventListener("click", () => {
      joinModal.classList.remove("open");
    });
  }

  // Join Room Submit Button - Direct click binding
  const joinRoomSubmitBtn = document.getElementById("joinRoomSubmitBtn");
  if (joinRoomSubmitBtn) {
    joinRoomSubmitBtn.addEventListener("click", async function (e) {
      e.preventDefault();
      e.stopPropagation();
      const code = joinCodeInput.value.trim().toUpperCase();
      const serverHost = joinServerInput.value.trim() || location.host;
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
    });
  }

  document.getElementById("join-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = joinCodeInput.value.trim().toUpperCase();
    const serverHost = joinServerInput.value.trim() || location.host;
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
  });

  // Toggle Very Low quality - devicePixelRatio reduction only, no visual zoom
  if (btnVeryLow) {
    btnVeryLow.setAttribute("aria-pressed", "false");
    btnVeryLow.addEventListener("click", () => {
      applyVeryLowQuality(!veryLowQuality);
      setMenuOpen(false);
      showToast(
        veryLowQuality
          ? "تم تفعيل جودة Very Low (تقليل دقة الرسم 35% لتوفير الرام)."
          : "تمت إعادة الجودة العادية (100%)."
      );
    });
  }

  // Toggle virtual touch overlay visibility
  if (btnToggleTouch && touchOverlay) {
    btnToggleTouch.addEventListener("click", () => {
      const hidden = touchOverlay.classList.toggle("hidden");
      btnToggleTouch.textContent = hidden ? "🎮 إظهار الأزرار" : "🎮 إخفاء الأزرار";
      if (hidden && touchControls) {
        touchControls?.releaseAllVisuals?.();
        window.InputBridge.releaseAll();
      }
    });
  }

  // Edit Layout button
  if (btnEditLayout) {
    btnEditLayout.addEventListener("click", () => {
      if (window.LayoutEditor) {
        window.LayoutEditor.toggleEditMode();
      } else {
        showToast("خطأ: لم يتم تحميل وحدة تعديل الأزرار.");
      }
    });
  }

  // Fullscreen toggle
  if (btnFullscreen) {
    btnFullscreen.addEventListener("click", async () => {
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
  }

  // Resume remote video playback on user tap if browser paused autoplay
  if (remoteVideo) {
    remoteVideo.addEventListener("pointerdown", () => {
      if (remoteVideo.srcObject && remoteVideo.paused) {
        remoteVideo.play().catch(() => {});
      }
    });
  }

  // ---------- Pause button sends Escape + Backspace for character selection ----------

  function sendPauseEscapeBackspace() {
    window.InputBridge.pressKey("Escape");
    setTimeout(() => {
      window.InputBridge.pressKey("Backspace");
      setTimeout(() => {
        window.InputBridge.releaseKey("Escape");
        window.InputBridge.releaseKey("Backspace");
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

    // ---------- Load Ruffle & launch.swf (Local Folder + Server Fallback) ----------

  async function bootRuffleFromUrl(swfUrl, baseUrl) {
    if (!window.RufflePlayer) {
      showError(
        "Ruffle files not found",
        "تأكد من وجود مجلد <code>ruffle</code> بجانب <code>index.html</code>."
      );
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

  function showLocalFolderPicker() {
    statusOverlay.innerHTML = `
      <div style="text-align:center; padding: 20px; max-width: 420px; margin: auto;">
        <h3 style="color:#ff9800; margin-bottom:10px;">📂 تشغيل اللعبة من ذاكرة التابلت</h3>
        <p style="color:#cbd5e1; font-size:14px; line-height:1.6;">
          اختر مجلد اللعبة الكامل من ذاكرة جهازك (الذي يحتوي على <code>launch.swf</code> ومجلد <code>assets</code>).<br>
          <small style="color:#94a3b8;">* إذا كنت ستنضم كـ (Join) لغرفة صديقك، يمكنك إغلاق هذه النافذة والانضمام مباشرة.</small>
        </p>
        <label style="display:inline-block; margin-top:15px; background:#e65100; color:#fff; padding:12px 24px; border-radius:8px; cursor:pointer; font-weight:bold;">
          📁 تحديد مجلد اللعبة من الجهاز
          <input type="file" id="local-game-folder-input" webkitdirectory directory multiple style="display:none;">
        </label>
        <br>
        <button id="skip-folder-for-join" type="button" style="margin-top:12px; background:transparent; border:1px solid #475569; color:#94a3b8; padding:8px 16px; border-radius:6px; cursor:pointer;">
          تخطي (للدخول كـ Join فقط)
        </button>
        <div id="folder-load-status" style="margin-top:12px; color:#38bdf8; font-size:13px;"></div>
      </div>
    `;
    statusOverlay.classList.add("visible");

    document.getElementById("skip-folder-for-join")?.addEventListener("click", () => {
      statusOverlay.classList.remove("visible");
      showToast("تم التخطي. يمكنك الآن الضغط على Join والانضمام لغرفة صديقك.");
    });

    document.getElementById("local-game-folder-input")?.addEventListener("change", async (e) => {
      const files = Array.from(e.target.files || []);
      if (!files.length) return;

      const statusText = document.getElementById("folder-load-status");
      statusText.textContent = `جاري ربط ${files.length} ملف من التابلت...`;

      const fileMap = new Map();
      let hasLaunchSwf = false;

      for (const file of files) {
        const parts = file.webkitRelativePath.split("/");
        parts.shift(); // إزالة اسم الفولدر الرئيسي
        const relPath = parts.join("/");
        fileMap.set(relPath, file);
        if (relPath.toLowerCase() === "launch.swf") {
          hasLaunchSwf = true;
        }
      }

      if (!hasLaunchSwf) {
        statusText.style.color = "#f87171";
        statusText.textContent = "❌ لم يتم العثور على ملف launch.swf داخل هذا المجلد!";
        return;
      }

      if (!("serviceWorker" in navigator)) {
        statusText.style.color = "#f87171";
        statusText.textContent = "❌ المتصفح لا يدعم Service Worker (يجب فتح الصفحة عبر HTTPS).";
        return;
      }

      const reg = await navigator.serviceWorker.ready;
      reg.active.postMessage({ type: "SET_GAME_FOLDER", files: fileMap });

      navigator.serviceWorker.addEventListener("message", async (ev) => {
        if (ev.data && ev.data.type === "GAME_FOLDER_READY") {
          statusOverlay.classList.remove("visible");
          showToast("تم ربط مجلد اللعبة بنجاح! جاري التشغيل... 🚀");
          await bootRuffleFromUrl("./local-bvn/launch.swf", "./local-bvn/");
        }
      }, { once: true });
    });
  }

  window.addEventListener("load", async () => {
    updateStatusUI();
    loadVeryLowQuality();
    if (touchControls) touchControls?.updateKeyHints?.("p1");

    // تسجيل Service Worker أولاً
    if ("serviceWorker" in navigator) {
      try {
        await navigator.serviceWorker.register("./sw.js");
      } catch (e) {
        console.warn("SW registration failed:", e);
      }
    }

    // محاولة التحقق مما إذا كان launch.swf مرفوعاً على الموقع أم سنشغله من ذاكرة التابلت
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

    

  // ---------- Match Mode Selection ----------

  // Initialize selected match mode display
  function initMatchModeSelection() {
    // Set default selected mode
    selectedMatchMode = "1v1";
    
    // Add click handlers to match mode buttons inside lobby modal
    const matchModeBtns = lobbyModal?.querySelectorAll(".match-mode-btn");
    if (matchModeBtns) {
      matchModeBtns.forEach((btn) => {
        btn.addEventListener("click", () => {
          // Remove active class from all buttons
          matchModeBtns.forEach((b) => b.classList.remove("active"));
          // Add active class to clicked button
          btn.classList.add("active");
          // Update selected match mode
          selectedMatchMode = btn.dataset.mode;
          // Update status text
          const statusTextMap = {
            "1v1": "1v1",
            "1v2": "1v2",
            "2v1": "2v1",
            "3v3": "3v3"
          };
          const statusLabelMap = {
            "1v1": "1v1 Single",
            "1v2": "1v2",
            "2v1": "2v1",
            "3v3": "Team vs Team"
          };
          document.getElementById("lobby-status-badge").textContent = `تم اختيار: ${statusTextMap[selectedMatchMode]}`;
          showToast(`تم اختيار وضع: ${statusLabelMap[selectedMatchMode]}`);
        });
      });
    }
  }

  // ---------- Start Match Handler ----------

  function initLobbyStartHandler() {
    const startBtn = document.getElementById("lobby-start-btn");
    if (startBtn) {
      startBtn.addEventListener("click", () => {
        if (!selectedMatchMode) {
          showToast("يرجى اختيار وضع المباراة Firstly", 3000);
          return;
        }
        // Send match start to guest
        lan?.sendMatchStart(selectedMatchMode);
        // Close lobby modal for both
        if (lobbyModal) lobbyModal.classList.remove("open");
        if (hostModal) hostModal.classList.remove("open");
        if (joinModal) joinModal.classList.remove("open");
        appMode = "host";
        updateStatusUI();
        // Turbo Mode: Set Ruffle quality to low for tablet performance
        if (rufflePlayer) {
          try {
            rufflePlayer.quality = "low";
            console.log("Turbo Mode: Ruffle quality set to low");
          } catch (_) {}
        }
        // Switch to VS mode (2P)
        if (typeof window.switchToVSMode === "function") {
          window.switchToVSMode(selectedMatchMode);
        } else {
          showToast("تم بدء المباراة: " + selectedMatchMode + " - وضع VS (2P)", 4000);
        }
        // Enable touch controls sending immediately
        touchControls?.updateKeyHints?.(appMode === "guest" ? "p2" : "p1");
        showToast("تم بدء المباراة: " + selectedMatchMode + "! 🎮", 4000);
      });
    }
  }

  // Enter character selection screen
  function enterCharacterSelect(mode) {
    showToast("تم الدخول لشاشة اختيار الشخصيات — اختر مقاتليك الآن!", 5000);
    
    // Focus Ruffle container
    if (rufflePlayer) {
      rufflePlayer.focus();
    }
    
    // Precise menu navigation sequence for VS (PEOPLE)
    const sequence = [
      { k: "j", d: 400 }, // Confirm title screen
      { k: "s", d: 250 }, // Move down to VS / PEOPLE
      { k: "j", d: 250 }  // Confirm VS menu
    ];

    if (mode === "3v3") {
      sequence.push({ k: "s", d: 250 }); // Move down to Team VS
    }
    sequence.push({ k: "j", d: 250 }); // Confirm selection

    let totalDelay = 0;
    sequence.forEach((step) => {
      setTimeout(() => {
        window.InputBridge.pressKey(step.k);
        setTimeout(() => window.InputBridge.releaseKey(step.k), 50);
      }, totalDelay);
      totalDelay += step.d;
    });
  }
  
  // Initialize match mode selection and start handler on load
  // Will be called from the load event listener

  // ---------- Global Lobby Mode Functions ----------
  // Called from index.html button onclick handlers
  window.selectLobbyMode = function(mode, btnEl) {
    // Save mode to global variable
    window.currentLobbyMode = mode;
    
    // Remove active class from all match mode buttons
    const matchModeBtns = lobbyModal?.querySelectorAll(".match-mode-btn");
    if (matchModeBtns) {
      matchModeBtns.forEach((b) => b.classList.remove("active"));
    }
    
    // Add active class to clicked button
    if (btnEl) {
      btnEl.classList.add("active");
    }
    
    // Update status text in lobby
    const statusEl = document.getElementById("lobby-status-badge");
    if (statusEl) {
      const statusTextMap = {
        "1v1": "1v1",
        "1v2": "1v2",
        "2v1": "2v1",
        "3v3": "3v3"
      };
      statusEl.textContent = `تم اختيار: ${statusTextMap[mode] || mode}`;
    }
    
    // Show toast
    const statusLabelMap = {
      "1v1": "1v1 Single",
      "1v2": "1v2",
      "2v1": "2v1",
      "3v3": "Team vs Team"
    };
    showToast(`تم اختيار وضع: ${statusLabelMap[mode] || mode}`);
  };
  
  window.startLobbyMatch = function() {
    // Get current mode or default to 1v1
    const mode = window.currentLobbyMode || "1v1";
    
    // Send match start to guest
    lan?.sendMatchStart(mode);
    
    // Close lobby modal for both
    if (lobbyModal) lobbyModal.classList.remove("open");
    if (hostModal) hostModal.classList.remove("open");
    if (joinModal) joinModal.classList.remove("open");
    
    // Enter character selection screen
    enterCharacterSelect(mode);
    
    // Update app mode
    appMode = "host";
    updateStatusUI();
    
    // Turbo Mode: Set Ruffle quality to low for tablet performance
    if (rufflePlayer) {
      try {
        rufflePlayer.quality = "low";
        console.log("Turbo Mode: Ruffle quality set to low");
      } catch (_) {}
    }
    
    // Switch to VS mode (2P)
    if (typeof window.switchToVSMode === "function") {
      window.switchToVSMode(mode);
    } else {
      showToast("تم بدء المباراة: " + mode + " - وضع VS (2P)", 4000);
    }
    
    // Enable touch controls sending immediately
    touchControls?.updateKeyHints?.(appMode === "guest" ? "p2" : "p1");
    
    // Show success toast
    showToast("تم بدء المباراة: " + mode + "! 🎮", 4000);
  };
  
  // Initialize match mode selection and start handler on load

  // ---------- تشغيل مجلد اللعبة مباشرة بدون Service Worker (أسرع وأضمن) ----------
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

  document.getElementById("top-folder-picker")?.addEventListener("change", async (e) => {
    const files = Array.from(e.target.files || []);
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

    statusOverlay.classList.remove("visible");
    setMenuOpen(false);
    showToast(`تم تحميل ${files.length} ملف! جاري تشغيل اللعبة... 🚀`, 3000);

    const launchUrl = URL.createObjectURL(launchFile);
    await bootRuffleFromUrl(launchUrl, "./local-bvn/");
  });

});

})();
