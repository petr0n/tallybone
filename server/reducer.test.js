import { describe, it, expect } from 'vitest';
import { emptyGame, applyIntent } from './reducer.js';

const join = (g, id, name) => applyIntent(g, { t: 'join', id, name }, id).game;
const open = (g, id, name) => applyIntent(g, { t: 'join', id, name, creator: true }, id).game;

describe('reducer', () => {
  // The Create screen shows the join code and a scannable QR BEFORE the creator
  // has taken their own seat — they still have to type a name and tap "Open the
  // table". A guest scanning that QR therefore lands first, and first-join-wins
  // handed them the game. Reported from a real table.
  it('the creator gets the game even when a guest joins first', () => {
    let g = emptyGame('KX7Q2');
    g = join(g, 'guest', 'Dee');          // scanned the QR while Rosa was typing
    expect(g.managerId).toBe('guest');
    g = open(g, 'rosa', 'Rosa');          // Rosa taps "Open the table"
    expect(g.managerId).toBe('rosa');
    expect(g.players.map((p) => p.name)).toEqual(['Dee', 'Rosa']);
    expect(g.scores.guest).toEqual({ total: 0, last: 0, turnedIn: false });
  });

  it('a creator claim cannot take the game once it has started', () => {
    let g = emptyGame('KX7Q2');
    g = join(g, 'a', 'Rosa');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;
    g = open(g, 'late', 'Someone');       // forged or stale claim, mid-game
    expect(g.managerId).toBe('a');
  });

  it('a plain join never takes the game from the creator', () => {
    let g = emptyGame('KX7Q2');
    g = open(g, 'rosa', 'Rosa');
    g = join(g, 'b', 'Dee');
    expect(g.managerId).toBe('rosa');
  });
  it('first joiner becomes manager, second is a player', () => {
    let g = emptyGame('KX7Q2');
    g = join(g, 'a', 'Rosa');
    expect(g.managerId).toBe('a');
    expect(g.players).toHaveLength(1);
    g = join(g, 'b', 'Dee');
    expect(g.managerId).toBe('a');
    expect(g.players.map((p) => p.name)).toEqual(['Rosa', 'Dee']);
    expect(g.scores.b).toEqual({ total: 0, last: 0, turnedIn: false });
  });

  it('rejects a blank name', () => {
    const g = emptyGame('C');
    expect(applyIntent(g, { t: 'join', id: 'a', name: '  ' }, 'a').error).toBe('name_required');
  });

  it('caps a name at 12 characters', () => {
    const g = join(emptyGame('ABCDE'), 'a', 'x'.repeat(40));
    expect(g.players[0].name).toBe('x'.repeat(12));
  });

  it('rejects a duplicate active name (case-insensitive)', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa');
    expect(applyIntent(g, { t: 'join', id: 'b', name: 'rosa' }, 'b').error).toBe('name_taken');
    // a removed player's name frees up again
    g = applyIntent(g, { t: 'removePlayer', id: 'a' }, 'a').game;
    expect(applyIntent(g, { t: 'join', id: 'b', name: 'Rosa' }, 'b').error).toBeUndefined();
  });

  it('startRound is manager-only and opens on double-12', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa'); g = join(g, 'b', 'Dee');
    expect(applyIntent(g, { t: 'startRound' }, 'b').error).toBe('not_manager');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;
    expect(g.phase).toBe('round');
    expect(g.currentDouble).toBe(12);
    expect(g.scores.a.turnedIn).toBe(false);
  });

  it('turnIn records last + running total and rejects in lobby', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa'); g = join(g, 'b', 'Dee');
    expect(applyIntent(g, { t: 'turnIn', total: 10 }, 'a').error).toBe('bad_phase');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;
    g = applyIntent(g, { t: 'turnIn', total: 10 }, 'a').game;
    expect(g.scores.a).toMatchObject({ last: 10, total: 10, turnedIn: true });
    expect(g.phase).toBe('round'); // b hasn't turned in yet
    g = applyIntent(g, { t: 'turnIn', total: 22 }, 'b').game;
    expect(g.phase).toBe('standings'); // all active players in
  });

  it('re-turnIn corrects rather than double-counting (round still open)', () => {
    // Two players so the round does not auto-advance after a's first turn-in.
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa'); g = join(g, 'b', 'Dee');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;
    g = applyIntent(g, { t: 'turnIn', total: 10 }, 'a').game;
    g = applyIntent(g, { t: 'turnIn', total: 4 }, 'a').game;
    expect(g.phase).toBe('round');
    expect(g.scores.a).toMatchObject({ last: 4, total: 4 });
  });

  // A player whose phone cannot scan or reach the turn-in screen at all — a real
  // table, an iPhone whose scanner would not load — must not stall the game. The
  // manager enters it for them.
  it('setScore lets the manager turn a score in for someone else', () => {
    let g = emptyGame('KX7Q2');
    g = join(g, 'a', 'Rosa');
    g = join(g, 'b', 'Dee');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;

    g = applyIntent(g, { t: 'setScore', id: 'b', total: 18 }, 'a').game;
    expect(g.scores.b).toEqual({ total: 18, last: 18, turnedIn: true });

    // Corrects rather than double-counting, exactly like turnIn.
    g = applyIntent(g, { t: 'setScore', id: 'b', total: 12 }, 'a').game;
    expect(g.scores.b.total).toBe(12);

    // And it closes the round when it was the last one outstanding.
    g = applyIntent(g, { t: 'turnIn', total: 0 }, 'a').game;
    expect(g.phase).toBe('standings');
  });

  it('setScore is manager-only and rejects an unknown player', () => {
    let g = emptyGame('KX7Q2');
    g = join(g, 'a', 'Rosa');
    g = join(g, 'b', 'Dee');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;

    expect(applyIntent(g, { t: 'setScore', id: 'a', total: 5 }, 'b').error).toBe('not_manager');
    expect(applyIntent(g, { t: 'setScore', id: 'nobody', total: 5 }, 'a').error).toBe('no_player');
    expect(g.scores.a).toEqual({ total: 0, last: 0, turnedIn: false });
  });

  it('turnIn by a non-player is rejected', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;
    expect(applyIntent(g, { t: 'turnIn', total: 5 }, 'ghost').error).toBe('not_joined');
  });

  it('pickDouble increments round, keeps totals, resets turnedIn', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;
    g = applyIntent(g, { t: 'turnIn', total: 10 }, 'a').game; // solo -> standings
    expect(g.phase).toBe('standings');
    g = applyIntent(g, { t: 'pickDouble', d: 9 }, 'a').game;
    expect(g).toMatchObject({ phase: 'round', roundNum: 2, currentDouble: 9 });
    expect(g.scores.a).toMatchObject({ total: 10, last: 0, turnedIn: false });
  });

  it('startRound opens on the double the manager picks (default 12)', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa');
    expect(applyIntent(g, { t: 'startRound', d: 9 }, 'a').game.currentDouble).toBe(9);
    expect(applyIntent(g, { t: 'startRound', d: 0 }, 'a').game.currentDouble).toBe(0);
    expect(applyIntent(g, { t: 'startRound', d: 99 }, 'a').game.currentDouble).toBe(12);
    expect(applyIntent(g, { t: 'startRound' }, 'a').game.currentDouble).toBe(12);
  });

  it('setDouble corrects the current round only, and history records the fix', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa'); g = join(g, 'b', 'Dee');
    expect(applyIntent(g, { t: 'setDouble', d: 9 }, 'a').error).toBe('bad_phase');    // lobby
    g = applyIntent(g, { t: 'startRound' }, 'a').game;                               // on 12
    g = applyIntent(g, { t: 'turnIn', total: 4 }, 'b').game;
    expect(applyIntent(g, { t: 'setDouble', d: 9 }, 'b').error).toBe('not_manager');
    g = applyIntent(g, { t: 'setDouble', d: 9 }, 'a').game;
    expect(g).toMatchObject({ phase: 'round', roundNum: 1, currentDouble: 9 });
    expect(g.scores.b).toEqual({ total: 4, last: 4, turnedIn: true });
    g = applyIntent(g, { t: 'turnIn', total: 0 }, 'a').game;                         // -> standings
    g = applyIntent(g, { t: 'pickDouble', d: 8 }, 'a').game;
    expect(g.history[0].double).toBe(9);
  });

  it('pickDouble can start the next round while players are still counting', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa'); g = join(g, 'b', 'Dee');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;
    g = applyIntent(g, { t: 'turnIn', total: 6 }, 'a').game;           // Dee never turns in
    expect(applyIntent(g, { t: 'pickDouble', d: 11 }, 'a').error).toBe('stale_round'); // no round named
    g = applyIntent(g, { t: 'pickDouble', d: 11, round: 1 }, 'a').game;
    expect(g).toMatchObject({ phase: 'round', roundNum: 2, currentDouble: 11 });
    expect(g.history[0].scores).toEqual({ a: 6, b: null });
  });

  // A live table advanced four phantom rounds: one picker, tapped repeatedly.
  it('a repeated pickDouble for the same round is rejected, not a second round', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa'); g = join(g, 'b', 'Dee');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;
    g = applyIntent(g, { t: 'pickDouble', d: 10, round: 1 }, 'a').game;
    const again = applyIntent(g, { t: 'pickDouble', d: 10, round: 1 }, 'a');
    expect(again.error).toBe('stale_round');
    expect(again.game.roundNum).toBe(2);
  });

  // Table 98QQH, as found on the server: round 3 had only GooseGossage's 82,
  // then three phantom starts, and the other three turned in during "round 7".
  it('undoRound carries turn-ins back: phantom rounds collapse into the real one', () => {
    let g = emptyGame('C');
    for (const [id, n] of [['sp', 'saltypete'], ['sd', 'Salty Dog'], ['go', 'GooseGossage'], ['mc', 'Mc']]) g = join(g, id, n);
    const all = (pts) => { for (const [id, v] of Object.entries(pts)) g = applyIntent(g, { t: 'turnIn', total: v }, id).game; };
    g = applyIntent(g, { t: 'startRound' }, 'sp').game;
    all({ sp: 101, sd: 30, go: 0, mc: 93 });
    g = applyIntent(g, { t: 'pickDouble', d: 12, round: 1 }, 'sp').game;
    all({ sp: 61, sd: 15, go: 26, mc: 9 });
    g = applyIntent(g, { t: 'pickDouble', d: 10, round: 2 }, 'sp').game;
    all({ go: 82 });
    for (const r of [3, 4, 5, 6]) g = applyIntent(g, { t: 'pickDouble', d: r === 6 ? 9 : 10, round: r }, 'sp').game;
    all({ sp: 84, sd: 35, mc: 37 });                                    // into "round 7"
    expect(g.roundNum).toBe(7);
    for (const r of [7, 6, 5, 4]) g = applyIntent(g, { t: 'undoRound', round: r }, 'sp').game;
    expect(g).toMatchObject({ phase: 'standings', roundNum: 3, currentDouble: 10 });
    expect(g.history.map((h) => h.round)).toEqual([1, 2]);
    expect(g.scores).toEqual({
      sp: { total: 246, last: 84, turnedIn: true }, sd: { total: 80, last: 35, turnedIn: true },
      go: { total: 108, last: 82, turnedIn: true }, mc: { total: 139, last: 37, turnedIn: true },
    });
    expect(applyIntent(g, { t: 'undoRound', round: 3 }, 'mc').error).toBe('not_manager');
    expect(applyIntent(g, { t: 'undoRound', round: 4 }, 'sp').error).toBe('stale_round'); // a queued repeat
  });

  it('undoRound: a newer turn-in replaces the older one, counted once', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa'); g = join(g, 'b', 'Dee');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;
    g = applyIntent(g, { t: 'turnIn', total: 20 }, 'b').game;          // round 1: Dee 20
    g = applyIntent(g, { t: 'pickDouble', d: 11, round: 1 }, 'a').game; // mistaken start
    g = applyIntent(g, { t: 'turnIn', total: 25 }, 'b').game;          // Dee re-counts: 25
    g = applyIntent(g, { t: 'undoRound', round: 2 }, 'a').game;
    expect(g).toMatchObject({ phase: 'round', roundNum: 1, currentDouble: 12 });
    expect(g.scores.b).toEqual({ total: 25, last: 25, turnedIn: true });
    expect(g.scores.a).toEqual({ total: 0, last: 0, turnedIn: false });
    expect(applyIntent(g, { t: 'undoRound', round: 2 }, 'a').error).toBe('stale_round'); // queued repeat
    expect(applyIntent(g, { t: 'undoRound', round: 1 }, 'a').error).toBe('nothing_to_undo');
  });

  // 98QQH: players counting round 3 when the round moved on. Their turn-in must
  // land in round 3, not in whatever round is current now.
  it('a turn-in for a round that moved on fills that round, not the new one', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa'); g = join(g, 'b', 'Dee');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;
    g = applyIntent(g, { t: 'turnIn', total: 0, round: 1 }, 'a').game;   // Rosa went out
    g = applyIntent(g, { t: 'pickDouble', d: 11, round: 1 }, 'a').game;  // started anyway
    g = applyIntent(g, { t: 'turnIn', total: 40, round: 1 }, 'b').game;  // Dee's round-1 hand
    expect(g.history[0].scores).toEqual({ a: 0, b: 40 });
    expect(g.scores.b).toEqual({ total: 40, last: 0, turnedIn: false }); // still owes round 2
    expect(g).toMatchObject({ phase: 'round', roundNum: 2 });
    // a second late turn-in for the same round is refused, not overwritten
    expect(applyIntent(g, { t: 'turnIn', total: 5, round: 1 }, 'b').error).toBe('round_closed');
    expect(applyIntent(g, { t: 'turnIn', total: 5, round: 3 }, 'b').error).toBe('stale_round');
    // the manager can fill a missed round for someone else the same way
    g = join(g, 'c', 'Late');                                             // not seated in round 1
    expect(applyIntent(g, { t: 'setScore', id: 'c', total: 9, round: 1 }, 'a').error).toBe('stale_round');
    g = applyIntent(g, { t: 'turnIn', total: 7, round: 2 }, 'b').game;    // the current round as usual
    expect(g.scores.b).toEqual({ total: 47, last: 7, turnedIn: true });
  });

  // The manager edits a finished round: fills a missing score (98QQH's round 3)
  // or corrects a wrong one, even after the game is over. Totals follow.
  it('setScore lets the manager correct any finished round; a player cannot', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa'); g = join(g, 'b', 'Dee');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;
    g = applyIntent(g, { t: 'turnIn', total: 30, round: 1 }, 'a').game;
    g = applyIntent(g, { t: 'turnIn', total: 0, round: 1 }, 'b').game;
    g = applyIntent(g, { t: 'pickDouble', d: 11, round: 1 }, 'a').game;
    expect(applyIntent(g, { t: 'turnIn', total: 5, round: 1 }, 'a').error).toBe('round_closed'); // player: no
    g = applyIntent(g, { t: 'setScore', id: 'a', total: 25, round: 1 }, 'a').game;               // manager: yes
    expect(g.history[0].scores.a).toBe(25);
    expect(g.scores.a.total).toBe(25);
    g = applyIntent(g, { t: 'turnIn', total: 4, round: 2 }, 'a').game;
    g = applyIntent(g, { t: 'callGame' }, 'a').game;                                             // round 2: Dee null
    g = applyIntent(g, { t: 'setScore', id: 'b', total: 12, round: 2 }, 'a').game;               // fill after game over
    expect(g.history[1].scores).toEqual({ a: 4, b: 12 });
    expect(g.scores.b.total).toBe(12);
    expect(applyIntent(g, { t: 'setScore', id: 'b', total: 1, round: 2 }, 'b').error).toBe('not_manager');
  });

  it('pickDouble clamps to 0..12', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;
    g = applyIntent(g, { t: 'turnIn', total: 0 }, 'a').game;
    g = applyIntent(g, { t: 'pickDouble', d: 99 }, 'a').game;
    expect(g.currentDouble).toBe(12);
  });

  it('removePlayer marks removed (manager-only)', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa'); g = join(g, 'b', 'Dee');
    expect(applyIntent(g, { t: 'removePlayer', id: 'b' }, 'b').error).toBe('not_manager');
    g = applyIntent(g, { t: 'removePlayer', id: 'b' }, 'a').game;
    expect(g.players.find((p) => p.id === 'b').removed).toBe(true);
  });

  // Leaving mid-game must not stall the table: the round stops waiting on the
  // leaver, the manager role moves on, and the leaver's numbers stay put.
  it('leave: closes a round waiting only on the leaver, hands off the manager', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa'); g = join(g, 'b', 'Dee'); g = join(g, 'c', 'Jo');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;
    g = applyIntent(g, { t: 'turnIn', total: 6 }, 'a').game;
    g = applyIntent(g, { t: 'turnIn', total: 4 }, 'b').game;
    g = applyIntent(g, { t: 'leave' }, 'c').game;              // the only one still counting
    expect(g.phase).toBe('standings');
    expect(g.players.find((p) => p.id === 'c').removed).toBe(true);
    g = applyIntent(g, { t: 'leave' }, 'a').game;              // the manager walks out
    expect(g.managerId).toBe('b');
    expect(g.scores.a.total).toBe(6);
    expect(applyIntent(g, { t: 'leave' }, 'nobody').error).toBe('not_joined');
  });

  it('a manager removing the last player still counting closes the round', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa'); g = join(g, 'b', 'Dee');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;
    g = applyIntent(g, { t: 'turnIn', total: 6 }, 'a').game;
    g = applyIntent(g, { t: 'removePlayer', id: 'b' }, 'a').game;
    expect(g.phase).toBe('standings');
  });

  it('rejoining keeps the seat; a turn-in counts once whenever they come back', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa'); g = join(g, 'b', 'Dee');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;
    g = applyIntent(g, { t: 'turnIn', total: 9 }, 'b').game;
    g = applyIntent(g, { t: 'leave' }, 'b').game;              // a still counting
    g = join(g, 'b', 'Dee');                                   // back, same round
    expect(g.scores.b).toEqual({ total: 9, last: 9, turnedIn: true });
    g = applyIntent(g, { t: 'turnIn', total: 5 }, 'b').game;   // a correction, not 9 + 5
    expect(g.scores.b.total).toBe(5);
    g = applyIntent(g, { t: 'leave' }, 'b').game;
    g = applyIntent(g, { t: 'turnIn', total: 2 }, 'a').game;   // -> standings
    g = applyIntent(g, { t: 'pickDouble', d: 11 }, 'a').game;
    g = join(g, 'b', 'Dee');                                   // back, a later round
    expect(g.scores.b).toEqual({ total: 5, last: 0, turnedIn: false });
  });

  it('reopenRound returns standings -> round (manager-only)', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;
    g = applyIntent(g, { t: 'turnIn', total: 3 }, 'a').game; // -> standings
    expect(applyIntent(g, { t: 'reopenRound' }, 'zzz').error).toBe('not_manager');
    g = applyIntent(g, { t: 'reopenRound' }, 'a').game;
    expect(g.phase).toBe('round');
  });

  it('callGame -> over, runItBack resets and keeps roster', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa'); g = join(g, 'b', 'Dee');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;
    g = applyIntent(g, { t: 'turnIn', total: 5 }, 'a').game;
    g = applyIntent(g, { t: 'turnIn', total: 8 }, 'b').game; // -> standings
    g = applyIntent(g, { t: 'callGame' }, 'a').game;
    expect(g.phase).toBe('over');
    g = applyIntent(g, { t: 'runItBack' }, 'a').game;
    expect(g).toMatchObject({ phase: 'lobby', roundNum: 1, currentDouble: 12 });
    expect(g.players).toHaveLength(2);
    expect(g.scores.a).toEqual({ total: 0, last: 0, turnedIn: false });
  });

  // Each closed round keeps its double and what everyone turned in, so the
  // table can see "what did I get in round 2" and which doubles are used.
  it('history records each closed round: double, scores, missed turn-ins', () => {
    let g = emptyGame('C'); g = join(g, 'a', 'Rosa'); g = join(g, 'b', 'Dee');
    g = applyIntent(g, { t: 'startRound' }, 'a').game;
    g = applyIntent(g, { t: 'turnIn', total: 0 }, 'a').game;   // went out
    g = applyIntent(g, { t: 'turnIn', total: 14 }, 'b').game;
    g = applyIntent(g, { t: 'reopenRound' }, 'a').game;        // reopen + reclose
    g = applyIntent(g, { t: 'turnIn', total: 9 }, 'b').game;   // must not record twice
    expect(g.history).toEqual([]);                             // standings: still open
    g = applyIntent(g, { t: 'pickDouble', d: 7 }, 'a').game;
    g = join(g, 'c', 'Late');                                  // no key for round 1
    g = applyIntent(g, { t: 'turnIn', total: 3 }, 'a').game;   // b and c never turn in
    g = applyIntent(g, { t: 'callGame' }, 'a').game;
    expect(g.history).toEqual([
      { round: 1, double: 12, scores: { a: 0, b: 9 } },
      { round: 2, double: 7, scores: { a: 3, b: null, c: null } },
    ]);
    g = applyIntent(g, { t: 'runItBack' }, 'a').game;
    expect(g.history).toEqual([]);
  });

  it('does not mutate the input game', () => {
    const g0 = emptyGame('C');
    const g1 = join(g0, 'a', 'Rosa');
    expect(g0.players).toHaveLength(0);
    expect(g1.players).toHaveLength(1);
  });
});
