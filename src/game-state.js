// app/src/game-state.js — client-side view helpers over the LIVE server snapshot
// broadcast by the GameRoom Durable Object (see server/src/game-room.js). The
// screens still consume a `game` object with per-player flags + seat tokens;
// viewGame() adapts a raw snapshot into that shape, and the helpers derive
// standings from it. No fake players/scores here anymore — the DO is the truth.
import { JOIN_URL_BASE } from './config.js';
import { esc } from './dom.js';

// Code alphabet excludes the read-aloud lookalikes O/0/I/1 (the #1 join failure).
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const SEAT_TOKENS = ['#5BB5D9', '#E5DCC2', '#F23535', '#D9D8D0', '#9FD6EC', '#E0A02C'];
export const MAX_SEATS = 6;

export function mintCode() {
  let s = '';
  for (let i = 0; i < 5; i++) s += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return s;
}

// Escaped: every caller drops this into an html() template.
export function initials(name) {
  return esc((name || '').slice(0, 2).toUpperCase());
}

// ---------- join links ----------
// One definition of the deep-link format, shared by everything that touches it:
// the QR on Create/Lobby, the copy-to-clipboard action, and main.js's boot-time
// parser. A query param (not a path) means the static host needs no SPA-rewrite
// rule for join links to resolve.
export const JOIN_PARAM = 'j';

export function joinUrl(code) {
  return `${JOIN_URL_BASE}/?${JOIN_PARAM}=${encodeURIComponent(code)}`;
}

// Pull a join code out of a URL's query string. Returns '' when absent, and
// normalizes the same way the Join screen's input does (upper-case, alphanumeric
// only, 5 chars) so a hand-typed or mangled link still lands somewhere sane.
export function joinCodeFromUrl(search) {
  const raw = new URLSearchParams(search || '').get(JOIN_PARAM) || '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
}

// Every round so far, oldest first: { round, double, scores: { [id]: number|null } }.
// Closed rounds come from the server's `history`; while a round is live (round or
// standings) it is appended from `scores`, null until that player turns in.
export function roundsSoFar(game) {
  const rounds = [...(game.history || [])];
  if (game.phase === 'round' || game.phase === 'standings') {
    const scores = {};
    for (const p of seated(game)) {
      const s = game.scores[p.id];
      if (s) scores[p.id] = s.turnedIn ? s.last : null;
    }
    rounds.push({ round: game.roundNum, double: game.currentDouble, scores });
  }
  return rounds;
}

// double -> the round it opened, for every double already played this game.
export function usedDoubles(game) {
  return new Map(roundsSoFar(game).map((r) => [r.double, r.round]));
}

// Round 1 opens on double-twelve. After that the manager CHOOSES the next
// round's double (whatever double is in a player's hand). This is the suggested
// default in the picker: the next unplayed double stepping down, wrapping to the
// top once the blank is reached. If every double is used, one below the current.
// Before round 1 (lobby) the usual opener is double-twelve.
export function suggestedNextDouble(game) {
  if (game.phase === 'lobby') return 12;
  const used = usedDoubles(game);
  for (let i = 1; i <= 13; i++) {
    const d = (game.currentDouble - i + 13) % 13;
    if (!used.has(d)) return d;
  }
  return game.currentDouble > 0 ? game.currentDouble - 1 : 1;
}

// Adapt a raw DO snapshot { code, phase, roundNum, currentDouble, managerId,
// players:[{id,name,connected,removed}], scores:{[id]:{total,last,turnedIn}}, history }
// into the screen-facing shape (per-player manager/you flags; id-keyed scores).
export function viewGame(snap, myId) {
  if (!snap) return null;
  return {
    code: snap.code,
    phase: snap.phase,
    roundNum: snap.roundNum,
    currentDouble: snap.currentDouble,
    managerId: snap.managerId,
    players: (snap.players || []).map((p) => ({
      id: p.id,
      name: p.name,
      manager: p.id === snap.managerId,
      you: p.id === myId,
      connected: !!p.connected,
      removed: !!p.removed,
    })),
    scores: snap.scores || {},
    history: snap.history || [],
  };
}

export function seated(game) {
  return game.players.filter((p) => !p.removed);
}

// Attach seat token + display scores to each seated player. `total` is null when
// the player has not turned in THIS round (drives the "still counting" UI);
// `final` is the true running total used at game over.
export function scoredPlayers(game) {
  return seated(game).map((p, i) => {
    const sc = game.scores[p.id] || {};
    const running = sc.total ?? 0;
    return {
      ...p,
      token: SEAT_TOKENS[i % SEAT_TOKENS.length],
      total: sc.turnedIn ? running : null,
      last: sc.last ?? 0,
      final: running,
    };
  });
}

// Standings ascending by total; players who haven't turned in sort last, and
// among themselves by their running total so far.
export function ranked(game) {
  return [...scoredPlayers(game)].sort(
    (a, b) => (a.total === null) - (b.total === null) || (a.final - b.final));
}

export function finalRanked(game) {
  return [...scoredPlayers(game)].sort((a, b) => a.final - b.final);
}

/**
 * Did THIS player just win the round — i.e. go out?
 *
 * Takes a row from `scoredPlayers()`. `total` is null until they turn in, and
 * `last` is what they turned in this round (reset to 0 when the round opened),
 * so both are needed: a player who has not turned in also shows last === 0.
 *
 * Going out is the only way to finish on zero. Any hand still holding a tile is
 * worth at least 1, and the one tile that looks like nothing — the double blank
 * — scores 40 (see scoring.js). So a turned-in 0 is the round win, and the
 * server needs to record nothing extra for the app to know it.
 */
export function wonThisRound(p) {
  return Boolean(p && p.you && p.total !== null && p.last === 0);
}

// ---------- game log ----------
// One server log row -> a sentence for the manager's Game log screen.
// `entry` = { at, actor, intent, result, round } where `round` is the round the
// table was on when the action arrived; `players` includes removed players, so
// someone who left is still named.
const REFUSED = {
  stale_round: 'ignored: a repeat or out-of-date tap',
  round_closed: 'refused: that round already had a score',
  bad_phase: 'refused: not possible at that moment',
  not_manager: 'refused: manager only',
  name_taken: 'refused: name already taken',
};

export function describeLogEntry(entry, players) {
  const nameOf = (id) => (players.find((p) => p.id === id) || {}).name || 'Someone';
  const i = entry.intent || {};
  const r = i.round ?? entry.round;
  const dbl = (d) => `${d}/${d}`;
  const what = {
    join: () => `joined as ${i.name}`,
    startRound: () => `started round 1 on ${dbl(i.d ?? 12)}`,
    pickDouble: () => `started round ${r + 1} on ${dbl(i.d)}`,
    setDouble: () => `changed round ${entry.round}'s double to ${dbl(i.d)}`,
    undoRound: () => `undid round ${r}`,
    turnIn: () => (i.total === 0 ? `went out in round ${r}` : `turned in ${i.total} for round ${r}`),
    setScore: () => `set ${nameOf(i.id)}'s round ${r} score to ${i.total}`,
    removePlayer: () => `removed ${nameOf(i.id)}`,
    leave: () => 'left the table',
    reopenRound: () => `reopened round ${entry.round}`,
    callGame: () => 'called the game',
    runItBack: () => 'started a rematch',
  }[i.t];
  return {
    who: nameOf(entry.actor),
    what: what ? what() : i.t || 'did something',
    refused: entry.result === 'ok' ? null : (REFUSED[entry.result] || `refused: ${entry.result}`),
  };
}
