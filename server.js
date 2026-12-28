"use strict";

const http = require("http");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const { WebSocketServer, WebSocket } = require("ws");

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = __dirname;

const app = express();
app.disable("x-powered-by");

function getLocalIPv4Addresses() {
  const interfaces = os.networkInterfaces();
  const candidates = [];
  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family !== "IPv4" || addr.internal) continue;
      let priority = 3;
      if (addr.address.startsWith("192.168.")) priority = 1;
      else if (addr.address.startsWith("10.")) priority = 2;
      else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(addr.address)) priority = 2;
      candidates.push({ name, address: addr.address, priority });
    }
  }
  candidates.sort((a, b) => a.priority - b.priority);
  return candidates.map((c) => c.address);
}

app.get("/api/info", (_req, res) => {
  const ips = getLocalIPv4Addresses();
  const primaryIp = ips[0] || "127.0.0.1";
  res.json({
    ip: primaryIp,
    ips,
    port: PORT,
    url: `http://${primaryIp}:${PORT}`,
    roomsCount: rooms.size
  });
});

app.use(
  express.static(ROOT_DIR, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith(".wasm")) {
        res.setHeader("Content-Type", "application/wasm");
      } else if (filePath.endsWith(".swf")) {
        res.setHeader("Content-Type", "application/x-shockwave-flash");
      } else if (filePath.endsWith(".html")) {
        res.setHeader("Cache-Control", "no-cache");
      }
    }
  })
);

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

/**
 * rooms: Map<code, {
 *   code: string,
 *   host: WebSocket,
 *   guest: WebSocket | null,
 *   createdAt: number,
 *   modeState: object | null
 * }>
 */
const rooms = new Map();

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function generateRoomCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = "";
    const bytes = crypto.randomBytes(4);
    for (let i = 0; i < 4; i++) {
      code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    if (!rooms.has(code)) return code;
  }
  return String(Date.now()).slice(-6);
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function cleanupSocket(ws) {
  const code = ws._roomCode;
  const role = ws._role;
  if (!code) return;

  const room = rooms.get(code);
  if (!room) {
    ws._roomCode = null;
    ws._role = null;
    return;
  }

  if (role === "host" && room.host === ws) {
    if (room.guest) {
      sendJson(room.guest, { type: "host_left", code });
      room.guest._roomCode = null;
      room.guest._role = null;
    }
    rooms.delete(code);
    console.log(`[Room ${code}] closed (host disconnected)`);
  } else if (role === "guest" && room.guest === ws) {
    room.guest = null;
    sendJson(room.host, { type: "guest_left", code });
    console.log(`[Room ${code}] guest disconnected`);
  }

  ws._roomCode = null;
  ws._role = null;
}

// Keep-alive ping so dropped Wi-Fi clients are cleaned up promptly
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws._isAlive === false) {
      cleanupSocket(ws);
      ws.terminate();
      continue;
    }
    ws._isAlive = false;
    ws.ping();
  }
}, 15000);

wss.on("close", () => clearInterval(heartbeat));

wss.on("connection", (ws, req) => {
  ws._isAlive = true;
  ws._roomCode = null;
  ws._role = null;

  ws.on("pong", () => {
    ws._isAlive = true;
  });

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      sendJson(ws, { type: "error", message: "Invalid JSON payload" });
      return;
    }

    if (!msg || typeof msg.type !== "string") return;

    switch (msg.type) {
      case "create_room": {
        cleanupSocket(ws);
        const code = generateRoomCode();
        rooms.set(code, {
          code,
          host: ws,
          guest: null,
          createdAt: Date.now(),
          modeState: null
        });
        ws._roomCode = code;
        ws._role = "host";

        const ips = getLocalIPv4Addresses();
        sendJson(ws, {
          type: "room_created",
          code,
          ip: ips[0] || "127.0.0.1",
          ips,
          port: PORT,
          url: `http://${ips[0] || "127.0.0.1"}:${PORT}`
        });
        console.log(`[Room ${code}] created by ${req.socket.remoteAddress}`);
        break;
      }

      case "join_room": {
        const code = String(msg.code || "")
          .trim()
          .toUpperCase();
        if (!code) {
          sendJson(ws, { type: "error", message: "يرجى إدخال كود الغرفة." });
          return;
        }
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, { type: "error", message: `الغرفة ${code} غير موجودة.` });
          return;
        }
        if (room.guest && room.guest !== ws && room.guest.readyState === WebSocket.OPEN) {
          sendJson(ws, { type: "error", message: `الغرفة ${code} ممتلئة حالياً.` });
          return;
        }

        cleanupSocket(ws);
        room.guest = ws;
        ws._roomCode = code;
        ws._role = "guest";

        sendJson(ws, {
          type: "joined_room",
          code,
          modeState: room.modeState
        });
        sendJson(room.host, {
          type: "guest_joined",
          code
        });
        sendJson(room.host, {
          type: "lobby_ready",
          code,
          guestCount: 1
        });
        console.log(`[Room ${code}] guest joined from ${req.socket.remoteAddress}`);
        break;
      }

      case "leave_room": {
        cleanupSocket(ws);
        sendJson(ws, { type: "left_room" });
        break;
      }

      case "webrtc_offer": {
        const room = rooms.get(ws._roomCode);
        if (room && ws._role === "host" && room.guest) {
          sendJson(room.guest, {
            type: "webrtc_offer",
            code: room.code,
            sdp: msg.sdp
          });
        }
        break;
      }

      case "webrtc_answer": {
        const room = rooms.get(ws._roomCode);
        if (room && ws._role === "guest" && room.host) {
          sendJson(room.host, {
            type: "webrtc_answer",
            code: room.code,
            sdp: msg.sdp
          });
        }
        break;
      }

      case "webrtc_ice": {
        const room = rooms.get(ws._roomCode);
        if (!room) return;
        const target = ws._role === "host" ? room.guest : room.host;
        if (target) {
          sendJson(target, {
            type: "webrtc_ice",
            code: room.code,
            candidate: msg.candidate
          });
        }
        break;
      }

      case "input": {
        const room = rooms.get(ws._roomCode);
        if (!room || ws._role !== "guest" || !room.host) return;
        const action = msg.action === "down" ? "down" : msg.action === "up" ? "up" : null;
        if (!action || typeof msg.key !== "string") return;
        sendJson(room.host, {
          type: "remote_input",
          code: room.code,
          key: msg.key,
          action
        });
        break;
      }

      case "release_all": {
        const room = rooms.get(ws._roomCode);
        if (room && ws._role === "guest" && room.host) {
          sendJson(room.host, { type: "remote_release_all", code: room.code });
        }
        break;
      }

      case "mode_sync": {
        const room = rooms.get(ws._roomCode);
        if (!room || ws._role !== "host") return;
        room.modeState = msg.state || null;
        if (room.guest) {
          sendJson(room.guest, {
            type: "mode_sync",
            state: room.modeState
          });
        }
        break;
      }

      case "ping": {
        sendJson(ws, { type: "pong", t: msg.t });
        break;
      }

      default:
        break;
    }
  });

  ws.on("close", () => cleanupSocket(ws));
  ws.on("error", () => cleanupSocket(ws));
});

server.listen(PORT, "0.0.0.0", () => {
  const ips = getLocalIPv4Addresses();
  console.log("==============================================");
  console.log("  Bleach vs Naruto - Local LAN Server (Offline)");
  console.log("==============================================");
  console.log(`  Local (PC):     http://localhost:${PORT}`);
  if (ips.length > 0) {
    ips.forEach((ip) => {
      console.log(`  LAN (Wi-Fi):    http://${ip}:${PORT}`);
    });
  } else {
    console.log("  LAN (Wi-Fi):    No external IPv4 detected");
  }
  console.log(`  WebSocket:      ws://<IP>:${PORT}/ws`);
  console.log("==============================================");
});
