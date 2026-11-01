// server/src/game-room.js — the GameRoom Durable Object: a thin transport shell
// around the pure reducer. It owns the WebSockets for one join code, authorizes
// via the sender's persisted playerId, applies intents through the reducer,
// persists the canonical game + token map, and broadcasts full snapshots.
//
// Uses the WebSocket Hibernation API (ctx.acceptWebSocket / webSocketMessage /
// webSocketClose) so idle games are evicted from memory and don't accrue cost.
import { DurableObject } from 'cloudflare:workers';
import { emptyGame, applyIntent } from './reducer.js';

const CODE_RE = /\/api\/game\/([A-Za-z0-9]+)\/ws/;
const send = (ws, obj) => { try { ws.send(JSON.stringify(obj)); } catch { /* socket gone */ } };

// The device id: an HttpOnly cookie minted by POST /api/device (server/index.js).
// It lives apart from localStorage (which browsers may evict, and where the
// per-game token lives), so it can reseat a player whose token is gone.
export const DEVICE_COOKIE = 'tb_dev';
export function deviceFrom(request) {
  const m = /(?:^|;\s*)tb_dev=([0-9a-f-]{36})(?:;|$)/.exec(request.headers.get('Cookie') || '');
  return m ? m[1] : null;
}

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.game = null;        // canonical game (see reducer.js shape)
    this.tokens = {};        // token -> playerId (seat reclaim)
    this.devices = {};       // device id -> the seat that device last took here
    ctx.blockConcurrencyWhile(async () => {
      this.game = (await ctx.storage.get('game')) || null;
      this.tokens = (await ctx.storage.get('tokens')) || {};
      this.devices = (await ctx.storage.get('devices')) || {};
      // Every action, accepted or refused, one row each and never rewritten. The
      // game object only holds the latest state; this is how it got there, so a
      // mix-up (table 98QQH) can be rebuilt from the record instead of guessed.
      ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS log (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, actor TEXT,
        intent TEXT NOT NULL, result TEXT NOT NULL, round INTEGER)`);
    });
  }

  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('expected websocket', { status: 426 });
    }
    if (!this.game) {
      const m = new URL(request.url).pathname.match(CODE_RE);
      this.game = emptyGame(m ? m[1].toUpperCase() : 'UNKNOWN');
      await this.persist();
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ playerId: null, device: deviceFrom(request) }); // seat assigned on hello/join
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    // Reconnect: reclaim a seat by token (or connect anonymously).
    // Token first; failing that, the seat this device last held. A device match
    // gets a fresh token so the phone's storage is repopulated.
    if (msg.t === 'hello') {
      let playerId = (msg.token && this.tokens[msg.token]) || null;
      let token = msg.token || null;
      const { device } = ws.deserializeAttachment() || {};
      if (!playerId && device && this.devices[device]) {
        playerId = this.devices[device];
        token = crypto.randomUUID();
        this.tokens[token] = playerId;
        await this.persist();
      }
      this.seat(ws, playerId);
      send(ws, { t: 'you', playerId, token, role: this.roleOf(playerId) });
      this.broadcast();
      return;
    }

    // Take a seat: the DO mints the id + token (keeps the reducer pure).
    if (msg.t === 'join') {
      // RECLAIM BY NAME. A seat whose player is not currently connected can be
      // walked back into by re-entering the same name. Without this, a player
      // who loses their identity token (cleared storage, a new phone, or the
      // app forgetting which game it was in) is locked out of their OWN game:
      // their still-seated name fails the reducer's name_taken check under a
      // freshly minted id, with no path back. The Join screen already promises
      // "Been here before? Same code puts you back in your seat."
      //
      // Only DISCONNECTED seats are reclaimable, so a name in active use is
      // still protected. The 5-char code remains the only gate, per the
      // casual/friends trust tier locked in the Phase-2 spec.
      const wanted = (msg.name || '').trim().toLowerCase();
      const live = this.connectedIds();
      // A socket never blocks itself. This socket may already hold the seat — a
      // client that reconnects sends `hello` (reclaiming by token, which marks
      // the seat connected) and can then send `join` for the same name, e.g.
      // after stepping away and tapping "Join as <name>". Without this the seat
      // would count as occupied by its own owner and the name check below would
      // reject the player from their own seat.
      const mySeat = (ws.deserializeAttachment() || {}).playerId;
      if (mySeat) live.delete(mySeat);
      // The seat this socket already holds (by token or device) wins when the
      // name matches — exact, where two same-named seats would be a coin toss.
      // A seated match first; failing that, a seat its player gave up (left or
      // was removed) — coming back puts them in it with their total.
      const free = (p) => p.name.trim().toLowerCase() === wanted && !live.has(p.id);
      const players = (this.game && this.game.players) || [];
      const reclaim = wanted && (players.find((p) => p.id === mySeat && free(p))
        || players.find((p) => !p.removed && free(p)) || players.find((p) => p.removed && free(p)));

      // Reusing the seat's id makes the reducer's `x.id !== intent.id` exclusion
      // skip their own row, so name_taken no longer fires and the existing
      // scores are kept (reducer only initialises scores for a brand-new id).
      const playerId = reclaim ? reclaim.id : 'p_' + crypto.randomUUID().slice(0, 8);
      const token = crypto.randomUUID();
      // `creator` rides along: this phone minted the code and is opening the
      // table, which claims the game even if a guest scanned the QR first. It is
      // client-asserted, which suits the locked casual/friends trust tier — the
      // 5-char code is already the only gate — and the reducer confines it to
      // the lobby so it cannot take a game in progress.
      const { game, error } = applyIntent(
        this.game, { t: 'join', id: playerId, name: msg.name, creator: Boolean(msg.creator) }, playerId);
      this.record(playerId, { t: 'join', name: msg.name, creator: Boolean(msg.creator) }, error);
      if (error) return send(ws, { t: 'error', code: error });
      this.game = game;
      this.tokens[token] = playerId;
      this.seat(ws, playerId);
      await this.persist();
      send(ws, { t: 'you', playerId, token, role: this.roleOf(playerId) });
      this.broadcast();
      return;
    }

    // Every other intent is authorized by the socket's persisted playerId.
    const actorId = (ws.deserializeAttachment() || {}).playerId;
    if (!actorId) return send(ws, { t: 'error', code: 'not_joined' });

    // The manager reads the game log. Not an intent: changes nothing, not logged.
    if (msg.t === 'getLog') {
      if (actorId !== this.game.managerId) return send(ws, { t: 'error', code: 'not_manager' });
      const entries = this.ctx.storage.sql
        .exec('SELECT seq, at, actor, intent, result, round FROM log ORDER BY seq DESC LIMIT 500')
        .toArray().map((r) => ({ ...r, intent: JSON.parse(r.intent) }));
      return send(ws, { t: 'log', entries });
    }

    const { game, error } = applyIntent(this.game, msg, actorId);
    this.record(actorId, msg, error);
    if (error) return send(ws, { t: 'error', code: error });
    this.game = game;
    await this.persist();
    this.broadcast();
  }

  async webSocketClose(ws, code, reason) {
    this.broadcast(); // `connected` is derived live from open sockets
    try { ws.close(code, reason); } catch { /* already closed */ }
  }

  // Bind a socket to a seat, and remember it as this device's seat in this game.
  // One device -> its LATEST seat: a phone passed to a second player takes a new
  // seat by name, and that becomes what the device reclaims.
  seat(ws, playerId) {
    const a = ws.deserializeAttachment() || {};
    ws.serializeAttachment({ ...a, playerId });
    if (a.device && playerId) this.devices[a.device] = playerId;
  }

  // Append one action to the log. Capped at the newest 5000 rows per game, far
  // more than a night of play, so a code that lives for months stays small.
  record(actor, intent, error) {
    const sql = this.ctx.storage.sql;
    sql.exec('INSERT INTO log (at, actor, intent, result, round) VALUES (?, ?, ?, ?, ?)',
      Date.now(), actor || null, JSON.stringify(intent), error || 'ok', this.game ? this.game.roundNum : null);
    sql.exec('DELETE FROM log WHERE seq <= (SELECT MAX(seq) FROM log) - 5000');
  }

  roleOf(playerId) {
    return playerId && playerId === this.game.managerId ? 'manager' : 'player';
  }

  connectedIds() {
    const ids = new Set();
    for (const s of this.ctx.getWebSockets()) {
      const a = s.deserializeAttachment();
      if (a && a.playerId) ids.add(a.playerId);
    }
    return ids;
  }

  // Full snapshot with live `connected` flags stamped from open sockets.
  snapshot() {
    const live = this.connectedIds();
    return { ...this.game, players: this.game.players.map((p) => ({ ...p, connected: live.has(p.id) })) };
  }

  broadcast() {
    const payload = JSON.stringify({ t: 'state', game: this.snapshot() });
    for (const s of this.ctx.getWebSockets()) { try { s.send(payload); } catch { /* skip */ } }
  }

  async persist() {
    await this.ctx.storage.put('game', this.game);
    await this.ctx.storage.put('tokens', this.tokens);
    await this.ctx.storage.put('devices', this.devices);
  }
}
