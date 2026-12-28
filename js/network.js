/* ============================================================
   network.js — Verified JSON DataChannel for Instant Controls
   ============================================================ */
(function (global) {
  "use strict";

  class LanMultiplayer {
    constructor(callbacks) {
      this.callbacks = callbacks || {};
      this.role = "solo";
      this.roomCode = null;
      this.peer = null;
      this.dataChannel = null;
      this._emit = (name, data) => {
        const fn = this.callbacks[name];
        if (typeof fn === "function") fn(data);
      };
    }

    _generateRoomCode() {
      const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      let code = "";
      for (let i = 0; i < 4; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      return code;
    }

    async startHost() {
      this.stop();
      this.role = "host";
      this.roomCode = this._generateRoomCode();
      const peerId = "bvn-room-" + this.roomCode;

      this.peer = new Peer(peerId, { debug: 1 });

      this.peer.on("open", () => {
        this._emit("onRoomCreated", {
          code: this.roomCode,
          ip: "P2P Gamepad",
          url: location.origin,
          port: 0
        });
      });

      this.peer.on("connection", (conn) => {
        this.dataChannel = conn;
        this._setupDataChannel(conn);
        this._emit("onGuestJoined", {});
        this._emit("onLobbyReady", {});
      });

      this.peer.on("error", (err) => {
        this._emit("onError", { message: "خطأ اتصال: " + err.message });
      });
    }

    async joinRoom(code) {
      const normalized = String(code || "").trim().toUpperCase();
      if (!normalized) throw new Error("يرجى إدخال كود الغرفة.");
      this.stop();
      this.roomCode = normalized;
      this.role = "guest";

      const hostPeerId = "bvn-room-" + normalized;
      this.peer = new Peer({ debug: 1 });

      this.peer.on("open", () => {
        const conn = this.peer.connect(hostPeerId, {
          reliable: true,
          serialization: "json"
        });
        this.dataChannel = conn;
        this._setupDataChannel(conn);
      });

      this.peer.on("error", (err) => {
        if (err.type === "peer-unavailable") {
          this._emit("onError", { message: "الغرفة غير موجودة. تأكد من الكود." });
        } else {
          this._emit("onError", { message: "فشل الاتصال: " + err.message });
        }
      });
    }

    _setupDataChannel(conn) {
      const onReady = () => {
        this._emit("onPeerState", { state: "connected" });
        if (this.role === "guest") {
          this._emit("onJoinedRoom", { code: this.roomCode });
        }
      };

      if (conn.open) {
        onReady();
      } else {
        conn.on("open", onReady);
      }

      conn.on("data", (raw) => {
        let data = raw;
        if (typeof raw === "string") {
          try { data = JSON.parse(raw); } catch (_) { return; }
        }
        if (!data || typeof data !== "object") return;

        if (data.t === "i" && this.role === "host") {
          this._emit("onRemoteInput", { key: data.k, action: data.a === 1 ? "down" : "up" });
        } else if (data.t === "r") {
          this._emit("onRemoteReleaseAll", {});
        } else if (data.t === "m" && this.role === "guest") {
          this._emit("onMatchStart", { mode: data.m });
        }
      });

      conn.on("close", () => {
        this._emit("onPeerState", { state: "disconnected" });
        if (this.role === "guest") this._emit("onHostLeft", {});
        else if (this.role === "host") this._emit("onGuestLeft", {});
      });
    }

    sendInput(keyOrAction, action) {
      if (this.role !== "guest" || !this.dataChannel) return;
      const isDown = action === 1 || action === "down" || action === true;
      try {
        this.dataChannel.send({ t: "i", k: keyOrAction, a: isDown ? 1 : 0 });
      } catch (err) {
        console.warn("sendInput failed:", err);
      }
    }

    sendReleaseAll() {
      if (this.role !== "guest" || !this.dataChannel) return;
      try {
        this.dataChannel.send({ t: "r" });
      } catch (_) {}
    }

    sendMatchStart(mode) {
      if (this.role !== "host" || !this.dataChannel) return;
      try {
        this.dataChannel.send({ t: "m", m: mode });
      } catch (_) {}
    }

    setCanvasGetter() {}
    getRole() { return this.role; }
    fetchServerInfo() { return Promise.resolve({ ip: "P2P Gamepad", url: location.origin, port: 0 }); }

    stop() {
      if (this.dataChannel) { try { this.dataChannel.close(); } catch (_) {} this.dataChannel = null; }
      if (this.peer) { try { this.peer.destroy(); } catch (_) {} this.peer = null; }
      this.role = "solo";
      this.roomCode = null;
    }
  }

  global.LanMultiplayer = LanMultiplayer;
})(window);
