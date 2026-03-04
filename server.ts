import express from "express";
import { createServer as createViteServer } from "vite";
import { WebSocketServer, WebSocket } from "ws";
import { createServer } from "http";
import Database from "better-sqlite3";

const db = new Database("bingo.db");

// Initialize Database
db.exec(`
  CREATE TABLE IF NOT EXISTS games (
    id TEXT PRIMARY KEY,
    room_id TEXT,
    caller_name TEXT,
    numbers_called TEXT,
    winner_name TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

const PORT = 3000;

// Game State
interface Player {
  id: string;
  name: string;
  ws: WebSocket;
}

interface GameRoom {
  id: string;
  callerId: string;
  callerName: string;
  numbersCalled: number[];
  players: Map<string, Player>;
}

const rooms = new Map<string, GameRoom>();

wss.on("connection", (ws) => {
  let currentRoomId: string | null = null;
  let playerId: string | null = null;

  ws.on("message", (data) => {
    const message = JSON.parse(data.toString());

    switch (message.type) {
      case "join": {
        const { roomId, name, isCaller } = message;
        currentRoomId = roomId;
        playerId = Math.random().toString(36).substring(7);

        if (!rooms.has(roomId)) {
          rooms.set(roomId, {
            id: roomId,
            callerId: isCaller ? playerId : "",
            callerName: isCaller ? name : "",
            numbersCalled: [],
            players: new Map(),
          });
        }

        const room = rooms.get(roomId)!;
        if (isCaller && !room.callerId) {
          room.callerId = playerId;
          room.callerName = name;
        }

        room.players.set(playerId, { id: playerId, name, ws });

        // Notify everyone in the room
        broadcast(roomId, {
          type: "room_update",
          players: Array.from(room.players.values()).map(p => ({ id: p.id, name: p.name })),
          numbersCalled: room.numbersCalled,
          callerId: room.callerId
        });
        break;
      }

      case "draw": {
        if (!currentRoomId || !playerId) return;
        const room = rooms.get(currentRoomId);
        if (!room || room.callerId !== playerId) return;

        if (room.numbersCalled.length >= 75) return;

        let nextNumber;
        do {
          nextNumber = Math.floor(Math.random() * 75) + 1;
        } while (room.numbersCalled.includes(nextNumber));

        room.numbersCalled.push(nextNumber);

        broadcast(currentRoomId, {
          type: "number_drawn",
          number: nextNumber,
          history: room.numbersCalled
        });
        break;
      }

      case "bingo": {
        if (!currentRoomId || !playerId) return;
        const room = rooms.get(currentRoomId);
        if (!room) return;

        const player = room.players.get(playerId);
        const winnerName = player?.name || "Alguém";

        // Save game to database
        try {
          const stmt = db.prepare("INSERT INTO games (id, room_id, caller_name, numbers_called, winner_name) VALUES (?, ?, ?, ?, ?)");
          stmt.run(
            Math.random().toString(36).substring(2, 15),
            currentRoomId,
            room.callerName,
            JSON.stringify(room.numbersCalled),
            winnerName
          );
        } catch (e) {
          console.error("Erro ao salvar no banco:", e);
        }

        broadcast(currentRoomId, {
          type: "bingo_called",
          playerName: winnerName,
          playerId: playerId
        });
        break;
      }

      case "reset": {
        if (!currentRoomId || !playerId) return;
        const room = rooms.get(currentRoomId);
        if (!room || room.callerId !== playerId) return;

        room.numbersCalled = [];
        broadcast(currentRoomId, {
          type: "game_reset"
        });
        break;
      }
    }
  });

  ws.on("close", () => {
    if (currentRoomId && playerId) {
      const room = rooms.get(currentRoomId);
      if (room) {
        room.players.delete(playerId);
        if (room.players.size === 0) {
          rooms.delete(currentRoomId);
        } else {
          broadcast(currentRoomId, {
            type: "room_update",
            players: Array.from(room.players.values()).map(p => ({ id: p.id, name: p.name })),
            numbersCalled: room.numbersCalled,
            callerId: room.callerId
          });
        }
      }
    }
  });
});

function broadcast(roomId: string, message: any) {
  const room = rooms.get(roomId);
  if (!room) return;

  const data = JSON.stringify(message);
  room.players.forEach((player) => {
    if (player.ws.readyState === WebSocket.OPEN) {
      player.ws.send(data);
    }
  });
}

// API to get history
app.get("/api/history", (req, res) => {
  const games = db.prepare("SELECT * FROM games ORDER BY created_at DESC LIMIT 10").all();
  res.json(games);
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static("dist"));
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
