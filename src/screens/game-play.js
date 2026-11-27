// app/src/screens/game-play.js — Phase-2 in-game screens: Round, Submit round
// score, Standings, Manager controls, Game over. Markup from the Tallybone
// Phase 2 Game design; derived data from game-state.js.
import { domino } from '../components/domino.js';
import { html, el, esc } from '../dom.js';
import { handTotal } from '../scoring.js';
import { enter, enterIfNew, isNew, reducedMotion } from '../motion.js';
import { helpIcon, leaveLink } from '../components/ui.js';
import { tallyMark } from '../brand.js';
import { initials, seated, scoredPlayers, ranked, finalRanked, wonThisRound, roundsSoFar, usedDoubles, describeLogEntry, SEAT_TOKENS } from '../game-state.js';

const NUM_WORD = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN', 'ELEVEN', 'TWELVE'];

function backChevron(dark, onBack) {
  const c = el('div', 'tb-hicon tb-hicon--chev tb-press', '‹');
  c.style.borderColor = dark ? 'var(--bone)' : 'var(--ink)';
  c.style.color = dark ? 'var(--bone)' : 'var(--ink)';
  if (onBack) c.addEventListener('click', onBack);
  return c;
}
function darkHeader(overline, title, onBack, onHelp) {
  const h = html('<div style="background:var(--ink);color:var(--bone);padding:14px 20px 16px;display:flex;align-items:center;gap:12px;flex:none;"></div>');
  h.appendChild(backChevron(true, onBack));
  h.appendChild(tallyMark(36));
  h.appendChild(html(`<div style="flex:1;display:flex;flex-direction:column;gap:1px;"><div class="tb-hoverline">${overline}</div><div class="tb-htext" style="color:var(--bone);">${title}</div></div>`));
  if (onHelp) h.appendChild(helpIcon(true, onHelp));
  return h;
}
function lightHeader(overline, title, onBack, onHelp) {
  const h = html('<div style="background:var(--bone);border-bottom:var(--ol-base) solid var(--ink);padding:14px 20px;display:flex;align-items:center;gap:12px;flex:none;"></div>');
  h.appendChild(backChevron(false, onBack));
  h.appendChild(tallyMark(36));
  h.appendChild(html(
    `<div style="flex:1;display:flex;flex-direction:column;gap:1px;">${overline ? `<div style="font-family:var(--font-mono);font-size:10.5px;letter-spacing:0.2em;color:var(--secondary-light-1);">${overline}</div>` : ''}<div class="tb-htext">${title}</div></div>`));
  if (onHelp) h.appendChild(helpIcon(false, onHelp));
  return h;
}

// 10 · Round
export function renderRound({ game, onBack, onScan, onWin, onScores, onRules, onLeave } = {}) {
  const dn = game.currentDouble;
  const root = html('<div class="screen screen--light"></div>');
  const header = lightHeader(`TABLE ${game.code}`, `ROUND ${game.roundNum}`, onBack, onRules);
  const scores = html('<div class="tb-press" style="cursor:pointer;font-weight:700;font-size:14px;border-bottom:2.5px solid var(--ink);">Scores</div>');
  scores.addEventListener('click', onScores);
  header.appendChild(scores);
  root.appendChild(header);

  const body = html('<div style="flex:1;overflow:auto;padding:22px 20px 20px;display:flex;flex-direction:column;align-items:center;gap:18px;"></div>');
  body.appendChild(html('<div style="font-family:var(--font-mono);font-size:11.5px;letter-spacing:0.22em;color:var(--secondary-light-1);text-align:center;">STARTING DOUBLE</div>'));
  body.appendChild(domino({ a: dn, b: dn, size: 104, vertical: false }));
  body.appendChild(html(
    `<div style="display:flex;flex-direction:column;align-items:center;gap:2px;margin-top:-6px;"><div style="font-family:var(--font-display);font-size:30px;letter-spacing:0.03em;">DOUBLE ${NUM_WORD[dn]}</div>` +
    `<div style="font-family:var(--font-mono);font-size:13px;color:var(--secondary-light-1);">${dn} / ${dn} · the manager sets the next double</div></div>`));
  body.appendChild(html('<div style="font-size:15px;line-height:1.5;text-align:center;color:var(--secondary-light-2);max-width:290px;">Play it down and run your train. When somebody goes out, the round\'s over.</div>'));

  const statusBlock = html('<div style="width:100%;display:flex;flex-direction:column;gap:9px;margin-top:4px;"><div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.2em;color:var(--secondary-light-1);">EVERYONE ELSE</div></div>');
  seated(game).filter((p) => !p.you).forEach((p, i) => {
    const done = !!(game.scores[p.id] && game.scores[p.id].turnedIn);
    const chipBg = done ? 'var(--success-bg)' : 'var(--check-bg)';
    const chipBorder = done ? 'var(--success)' : 'var(--check)';
    const chipFg = done ? 'var(--success-text)' : 'var(--check-text)';
    const chipIconFg = done ? 'var(--bone)' : 'var(--ink)';
    statusBlock.appendChild(html(
      `<div style="display:flex;align-items:center;gap:11px;background:var(--bone);border:2.5px solid var(--ink);border-radius:12px;padding:9px 12px;flex:none;">` +
      `<div style="width:32px;height:32px;flex:none;border-radius:50%;background:${SEAT_TOKENS[(i + 1) % SEAT_TOKENS.length]};border:2px solid var(--ink);display:flex;align-items:center;justify-content:center;font-family:var(--font-display);font-size:14px;">${initials(p.name)}</div>` +
      `<div style="flex:1;font-weight:700;font-size:15px;">${esc(p.name)}</div>` +
      `<div style="display:inline-flex;align-items:center;gap:6px;background:${chipBg};border:2px solid ${chipBorder};border-radius:999px;padding:3px 10px 3px 4px;"><div style="width:17px;height:17px;border-radius:50%;background:${chipBorder};border:1.5px solid var(--ink);display:flex;align-items:center;justify-content:center;color:${chipIconFg};font-size:10px;font-weight:800;">${done ? '✓' : '…'}</div><div style="font-weight:700;font-size:12px;color:${chipFg};">${done ? 'Turned in' : 'Counting'}</div></div></div>`));
  });
  body.appendChild(statusBlock);
  if (onLeave) body.appendChild(leaveLink(onLeave));
  root.appendChild(body);

  const foot = html('<div style="flex:none;background:var(--bone);border-top:var(--ol-base) solid var(--ink);padding:16px 20px 30px;display:flex;flex-direction:column;gap:11px;"></div>');
  const scan = html('<button type="button" class="tb-btn tb-btn--primary tb-press" style="height:58px;">Scan my tiles</button>');
  scan.addEventListener('click', onScan);
  const win = html('<button type="button" class="tb-btn tb-btn--secondary tb-press" style="height:58px;"><span class="tb-btn__icon" style="font-size:19px;">★</span>I won this round</button>');
  win.addEventListener('click', onWin);
  foot.append(scan, win);
  root.appendChild(foot);
  return root;
}

// 11 · Submit round score. tiles/total from the in-game scan (fallback seed if
// navigated directly).
const SEED_TILES = [{ a: 9, b: 4 }, { a: 6, b: 11 }, { a: 12, b: 0 }, { a: 5, b: 8 }, { a: 2, b: 2 }, { a: 3, b: 1 }];
export function renderSubmit({ game, tiles, onBack, onTurnIn, onChangeRead, onRules } = {}) {
  const list = (tiles && tiles.length ? tiles : SEED_TILES);
  const total = handTotal(list);   // never a bare pip sum: the 0/0 scores 40
  const root = html('<div class="screen screen--light"></div>');
  root.appendChild(darkHeader(`ROUND ${game.roundNum} · LAST LOOK`, 'TURN IN YOUR SCORE', onBack, onRules));

  const body = html('<div style="flex:1;overflow:auto;padding:18px 20px 20px;display:flex;flex-direction:column;gap:14px;"></div>');
  body.appendChild(html(
    `<div style="display:flex;gap:12px;align-items:flex-start;background:var(--success-bg);border:var(--ol-base) solid var(--success);border-radius:14px;box-shadow:var(--shadow-raised);padding:13px 15px;flex:none;"><div style="width:26px;height:26px;flex:none;border-radius:50%;background:var(--success);border:2.5px solid var(--ink);display:flex;align-items:center;justify-content:center;color:var(--bone);font-family:var(--font-display);font-size:15px;">✓</div><div style="font-size:14.5px;line-height:1.4;color:var(--success-text);"><strong>${list.length} bones scanned and confirmed.</strong> This is what goes on the board.</div></div>`));

  const card = html('<div style="background:var(--bone);border:var(--ol-base) solid var(--ink);border-radius:16px;box-shadow:var(--shadow-raised);padding:16px;display:flex;flex-direction:column;gap:14px;flex:none;"><div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.2em;color:var(--secondary-light-1);">YOUR LEFTOVERS</div></div>');
  const grid = html('<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(64px,1fr));gap:16px 10px;justify-items:center;"></div>');
  list.forEach((t) => {
    const cell = el('div'); cell.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:7px;';
    cell.appendChild(domino({ a: t.a, b: t.b, size: 40 }));
    cell.appendChild(html(`<div style="font-family:var(--font-mono);font-size:12px;">${t.a} / ${t.b}</div>`));
    grid.appendChild(cell);
  });
  card.appendChild(grid);
  const changeRow = html('<div style="border-top:2.5px solid var(--concrete);padding-top:13px;display:flex;align-items:center;justify-content:space-between;"></div>');
  const change = html('<div class="tb-press" style="cursor:pointer;font-weight:700;font-size:14px;border-bottom:2.5px solid var(--ink);">Change a read</div>');
  change.addEventListener('click', onChangeRead);
  changeRow.appendChild(change);
  changeRow.appendChild(html(`<div style="font-family:var(--font-mono);font-size:12px;color:var(--secondary-light-1);">${list.length} tiles</div>`));
  card.appendChild(changeRow);
  body.appendChild(card);

  body.appendChild(html(
    `<div style="background:var(--ink);border-radius:16px;padding:20px;display:flex;align-items:center;justify-content:space-between;flex:none;"><div style="display:flex;flex-direction:column;gap:3px;"><div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.2em;color:var(--sky);">ROUND ${game.roundNum} TOTAL</div><div style="font-size:14px;color:var(--secondary-on-dark);">Adds to your running score</div></div><div style="font-family:var(--font-display);font-size:56px;line-height:0.85;color:var(--bone);">${total}</div></div>`));
  body.appendChild(html(
    '<div style="display:flex;gap:11px;align-items:flex-start;flex:none;"><div style="width:24px;height:24px;flex:none;border-radius:50%;background:var(--check);border:2.5px solid var(--ink);display:flex;align-items:center;justify-content:center;font-family:var(--font-display);font-size:14px;">?</div><div style="font-size:13.5px;line-height:1.45;color:var(--secondary-light-2);">Once you turn it in, only the manager can change it.</div></div>'));
  root.appendChild(body);

  const foot = html('<div style="flex:none;background:var(--bone);border-top:var(--ol-base) solid var(--ink);padding:16px 20px 30px;display:flex;flex-direction:column;gap:10px;"></div>');
  const turnIn = html(`<button type="button" class="tb-btn tb-btn--primary tb-press" style="height:58px;">Turn in ${total} points</button>`);
  turnIn.addEventListener('click', () => onTurnIn(total));
  foot.appendChild(turnIn);
  root.appendChild(foot);
  return root;
}

// 12 · Standings

// The player who went out sees this on THEIR screen and nobody else's — one
// person, a few times a night, on the moment that is about them.
//
// Keyed to the round, not to insertion: Standings re-renders on every server
// snapshot, so anything tied to being rendered would replay each time another
// player turns in. `isNew` makes it fire once per round and never again.
// Standings is a LIGHT screen, so bone reads as nothing on it — ink instead.
const WIN_COLORS = ['var(--sky)', 'var(--flare)', 'var(--check)', 'var(--ink)'];
function roundWinOverlay(game, rows) {
  if (reducedMotion()) return null;                    // remove it, do not soften it
  if (!rows.some(wonThisRound)) return null;
  if (!isNew(`roundwin:${game.code}`, game.roundNum)) return null;

  const layer = el('div', 'tb-win');
  layer.appendChild(el('div', 'tb-win__badge', 'YOU WENT OUT'));
  // Deterministic-ish spread rather than a heavy particle count: a mid-range
  // phone has to animate these alongside a live-updating standings list.
  for (let i = 0; i < 26; i++) {
    const bit = el('div', 'tb-win__bit');
    bit.style.left = `${(i * 97) % 100}%`;
    bit.style.background = WIN_COLORS[i % WIN_COLORS.length];
    bit.style.setProperty('--tb-win-delay', `${(i % 9) * 90}ms`);
    bit.style.setProperty('--tb-win-dur', `${2200 + (i % 5) * 260}ms`);
    bit.style.setProperty('--tb-win-drift', `${((i % 7) - 3) * 22}px`);
    bit.style.setProperty('--tb-win-spin', `${360 + (i % 4) * 220}deg`);
    layer.appendChild(bit);
  }
  return layer;
}


// 12b · Round detail — what everyone turned in THIS round.
//
// The Standings card promising this used to open the player's own "turn in your
// score" screen, seeded with their last scan or, with no scan, with SEED_TILES —
// six hardcoded fakes — and a live Turn in button that would overwrite their
// real score. It showed nobody else's number and risked destroying your own.
//
// Only the CURRENT round is shown here; earlier rounds live in the round-by-round
// grid on Standings and Game Over.
export function renderRoundDetail({ game, onBack, onRules } = {}) {
  const root = html('<div class="screen screen--light"></div>');
  root.appendChild(lightHeader(`TABLE ${game.code}`, `ROUND ${game.roundNum} DETAIL`, onBack, onRules));

  const body = html('<div style="flex:1;overflow:auto;padding:16px 20px 20px;display:flex;flex-direction:column;gap:11px;"></div>');
  const rows = scoredPlayers(game);
  const out = rows.filter((p) => p.total !== null && p.last === 0);
  body.appendChild(html(
    '<div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.18em;color:var(--secondary-light-1);">' +
    `WHAT EACH PLAYER TURNED IN${out.length ? ` · ${esc(out.map((p) => p.name.toUpperCase()).join(', '))} WENT OUT` : ''}</div>`));

  rows.forEach((p) => {
    const pending = p.total === null;
    const row = html(`<div style="display:flex;align-items:center;gap:12px;background:${pending ? 'transparent' : 'var(--bone)'};border:${pending ? '3px dashed var(--placeholder-border)' : 'var(--ol-base) solid var(--ink)'};border-radius:14px;${pending ? '' : 'box-shadow:var(--shadow-raised);'}padding:12px 14px;flex:none;"></div>`);
    row.appendChild(html(`<div style="width:40px;height:40px;flex:none;border-radius:50%;background:${p.token};border:2.5px solid var(--ink);display:flex;align-items:center;justify-content:center;font-family:var(--font-display);font-size:17px;">${initials(p.name)}</div>`));
    row.appendChild(html(
      `<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:1px;">` +
      `<div style="font-weight:700;font-size:16px;">${esc(p.you ? p.name + ' (you)' : p.name)}</div>` +
      `<div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.14em;color:var(--secondary-light-1);">${pending ? 'STILL COUNTING…' : (p.last === 0 ? 'WENT OUT' : `RUNNING TOTAL ${p.final}`)}</div></div>`));
    row.appendChild(html(`<div style="font-family:var(--font-display);font-size:30px;line-height:1;color:${pending ? 'var(--disabled-text)' : 'var(--ink)'};">${pending ? '—' : p.last}</div>`));
    body.appendChild(row);
  });

  root.appendChild(body);
  return root;
}

// Round-by-round grid: one column per round (headed by its double), one row per
// player in the caller's order. "—" = never turned in (not the same as 0, went
// out); blank = not at the table yet. Scrolls sideways inside its own card, so a
// long game never widens the page.
// `onCell(round, playerId)`, given only to the manager, makes every cell a
// player sat in tappable — the way to fill or correct a finished round.
function roundsTable(game, rows, dark, onCell) {
  const rounds = roundsSoFar(game);
  const fg = dark ? 'var(--secondary-on-dark)' : 'var(--ink)';
  const dim = dark ? 'var(--dismissed-text)' : 'var(--disabled-text)';
  const cell = 'padding:6px 8px;text-align:center;white-space:nowrap;';
  const head = rounds.map((r) =>
    `<th style="${cell}font-weight:400;"><div style="font-family:var(--font-mono);font-size:10px;letter-spacing:0.12em;color:${dim};">R${r.round}</div><div style="font-family:var(--font-mono);font-size:11px;color:${fg};">${r.double}/${r.double}</div></th>`).join('');
  const tap = onCell ? 'cursor:pointer;text-decoration:underline dotted;text-underline-offset:4px;' : '';
  const body = rows.map((p) => '<tr>' +
    `<td style="${cell}text-align:left;position:sticky;left:0;background:${dark ? 'linear-gradient(rgba(242,235,213,0.07),rgba(242,235,213,0.07)),var(--ink)' : 'var(--bone)'};font-weight:700;font-size:13px;color:${fg};">${initials(p.name)}</td>` +
    rounds.map((r) => {
      const v = r.scores[p.id];
      if (v === undefined) return `<td style="${cell}"></td>`;
      const at = onCell ? ` class="tb-press" data-round="${r.round}" data-player="${p.id}"` : '';
      if (v === null) return `<td${at} style="${cell}${tap}font-family:var(--font-display);font-size:17px;color:${dim};">—</td>`;
      return `<td${at} style="${cell}${tap}font-family:var(--font-display);font-size:17px;color:${v === 0 ? (dark ? 'var(--sky)' : 'var(--link)') : fg};">${v}</td>`;
    }).join('') + '</tr>').join('');
  const wrap = html(
    `<div style="flex:none;overflow-x:auto;border-radius:14px;${dark ? 'background:rgba(242,235,213,0.07);' : 'background:var(--bone);border:var(--ol-base) solid var(--ink);'}padding:8px 6px;">` +
    `<div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.18em;color:${dark ? 'var(--secondary-on-dark)' : 'var(--secondary-light-1)'};padding:2px 8px 6px;position:sticky;left:0;">ROUND BY ROUND</div>` +
    `<table style="border-collapse:collapse;"><thead><tr><th></th>${head}</tr></thead><tbody>${body}</tbody></table>` +
    (onCell ? `<div style="font-size:12.5px;color:${dim};padding:6px 8px 2px;position:sticky;left:0;">Tap a score to fix it.</div>` : '') +
    '</div>');
  if (onCell) wrap.addEventListener('click', (e) => {
    const td = e.target.closest('td[data-round]');
    if (td) onCell(Number(td.dataset.round), td.dataset.player);
  });
  return wrap;
}

export function renderStandings({ game, canManage, onBack, onManager, onStartNext, onDetail, onRules, onLeave, onEditCell } = {}) {
  const rows = ranked(game);
  const winOverlay = roundWinOverlay(game, rows);
  const pending = rows.filter((p) => p.total === null);
  const root = html('<div class="screen screen--light"></div>');
  const header = lightHeader(`TABLE ${game.code} · ${game.phase === 'round' ? `ROUND ${game.roundNum} IN PLAY` : `AFTER ROUND ${game.roundNum}`}`, 'STANDINGS', onBack, onRules);
  if (canManage) {
    const gear = html('<div class="tb-press" style="cursor:pointer;width:44px;height:44px;flex:none;border:2.5px solid var(--ink);border-radius:10px;display:flex;align-items:center;justify-content:center;font-family:var(--font-ui);font-weight:800;font-size:20px;line-height:1;">⚙</div>');
    gear.addEventListener('click', onManager);
    header.appendChild(gear);
  }
  root.appendChild(header);

  const body = html('<div style="flex:1;overflow:auto;padding:16px 20px 20px;display:flex;flex-direction:column;gap:11px;"></div>');
  body.appendChild(html(
    `<div style="display:flex;align-items:center;justify-content:space-between;flex:none;"><div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.2em;color:var(--secondary-light-1);">LOWEST TOTAL WINS</div><div style="display:inline-flex;align-items:center;gap:7px;"><div style="width:9px;height:9px;border-radius:50%;background:var(--check);animation:tb-blink 1.6s ease-in-out infinite;"></div><div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.14em;color:var(--check-text);">${pending.length ? `${pending.length} STILL COUNTING` : 'ALL IN'}</div></div></div>`));

  rows.forEach((p, i) => {
    const leader = i === 0 && p.total !== null;
    const rowBg = p.total === null ? 'transparent' : 'var(--bone)';
    const bw = leader ? 4 : 3;
    const bc = leader ? 'var(--sky)' : (p.total === null ? 'var(--placeholder-border)' : 'var(--ink)');
    const shadow = p.total === null ? 'none' : 'var(--shadow-raised)';
    const rank = p.total === null ? '—' : String(i + 1);
    const rankFg = leader ? 'var(--link)' : 'var(--disabled-text)';
    const sub = leader ? '★ LOWEST — LEADING' : (p.total === null ? 'STILL SCANNING…' : `+${p.last} LAST ROUND`);
    const subFg = leader ? 'var(--link)' : 'var(--secondary-light-1)';
    const totalFg = p.total === null ? 'var(--disabled-text)' : 'var(--ink)';
    // Still counting this round: show the running total so far, greyed, rather
    // than a dash — mid-round that was hiding every score on the board. Round 1
    // has no total yet, so it stays a dash.
    const shown = p.total !== null ? p.total : (game.roundNum > 1 ? p.final : '—');
    body.appendChild(html(
      // data-pid lets main.js match this row to its previous position and FLIP
      // it, so a re-sort reads as movement rather than a silent jump.
      `<div data-pid="${p.id}" style="display:flex;align-items:center;gap:12px;background:${rowBg};border:${bw}px solid ${bc};border-radius:14px;box-shadow:${shadow};padding:12px 14px;flex:none;">` +
      `<div style="width:26px;flex:none;font-family:var(--font-display);font-size:20px;color:${rankFg};text-align:center;">${rank}</div>` +
      `<div style="width:44px;height:44px;flex:none;border-radius:50%;background:${p.token};border:2.5px solid var(--ink);display:flex;align-items:center;justify-content:center;font-family:var(--font-display);font-size:19px;">${initials(p.name)}</div>` +
      `<div style="flex:1;display:flex;flex-direction:column;gap:2px;min-width:0;"><div style="font-weight:700;font-size:17px;">${esc(p.you ? p.name + ' (you)' : p.name)}</div><div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.14em;color:${subFg};">${sub}</div></div>` +
      `<div style="font-family:var(--font-display);font-size:32px;line-height:0.9;color:${totalFg};">${shown}</div></div>`));
  });

  // Round 1's numbers are already the totals; the grid earns its place from round 2.
  if (game.roundNum > 1) body.appendChild(roundsTable(game, rows, false, canManage ? onEditCell : null));

  const detail = html('<div class="tb-press" style="cursor:pointer;background:var(--bone);border:var(--ol-base) solid var(--ink);border-radius:14px;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex:none;margin-top:4px;"><div style="display:flex;flex-direction:column;gap:2px;"><div style="font-weight:700;font-size:15px;">Round ' + game.roundNum + ' detail</div><div style="font-family:var(--font-mono);font-size:11.5px;color:var(--secondary-light-1);">See what everyone turned in</div></div><div style="font-family:var(--font-display);font-size:24px;">›</div></div>');
  detail.addEventListener('click', onDetail);
  body.appendChild(detail);
  if (onLeave) body.appendChild(leaveLink(onLeave));
  root.appendChild(body);

  const foot = html('<div style="flex:none;background:var(--bone);border-top:var(--ol-base) solid var(--ink);padding:16px 20px 30px;display:flex;flex-direction:column;gap:10px;"></div>');
  const pendNames = pending.length ? esc(pending.map((p) => p.name).join(' and ')) : 'nobody';
  if (canManage) {
    const start = html(`<button type="button" class="tb-btn tb-btn--primary tb-press" style="height:58px;">Start round ${game.roundNum + 1}</button>`);
    start.addEventListener('click', onStartNext);
    foot.appendChild(start);
    foot.appendChild(html(`<div style="text-align:center;font-size:13.5px;color:var(--secondary-light-1);">Waiting on ${pendNames} to turn in — you can start anyway.</div>`));
  } else {
    foot.appendChild(html('<div style="text-align:center;font-size:14px;color:var(--secondary-light-1);padding:6px 0;">Waiting for the manager to start the next round.</div>'));
  }
  root.appendChild(foot);
  // Last, so it layers over the list and the footer — and it is pointer-events:
  // none, so "Start round" underneath it stays tappable while it falls.
  if (winOverlay) root.appendChild(winOverlay);
  return root;
}

// 13 · Manager controls

// 12c · Manager enters a score for a player who cannot.
//
// A SCREEN, not an inline editor on the Manager list: that list re-renders on
// every server snapshot, so a half-typed number would be wiped the moment
// anyone else turned in. main.js deliberately does not register this one for
// live repaint while it is open.
// `round`/`value`: a finished round being corrected (value = its score there,
// null if none). Without them, the current round's turn-in.
export function renderFixScore({ game, player, round, value, onBack, onSave, onRules } = {}) {
  const r = round ?? game.roundNum;
  const v = value !== undefined ? value : (player.total === null ? null : player.last);
  const root = html('<div class="screen screen--light"></div>');
  root.appendChild(lightHeader(`ROUND ${r}`, v === null ? 'ENTER A SCORE' : 'FIX A SCORE', onBack, onRules));

  const body = html('<div style="flex:1;overflow:auto;padding:18px 20px 20px;display:flex;flex-direction:column;gap:16px;"></div>');
  body.appendChild(html(
    `<div style="display:flex;align-items:center;gap:12px;background:var(--bone);border:var(--ol-base) solid var(--ink);border-radius:14px;box-shadow:var(--shadow-raised);padding:13px 15px;">` +
    `<div style="width:44px;height:44px;flex:none;border-radius:50%;background:${player.token};border:2.5px solid var(--ink);display:flex;align-items:center;justify-content:center;font-family:var(--font-display);font-size:18px;">${initials(player.name)}</div>` +
    `<div style="flex:1;min-width:0;"><div style="font-weight:700;font-size:17px;">${esc(player.name)}</div>` +
    `<div style="font-family:var(--font-mono);font-size:11.5px;color:var(--secondary-light-1);">ROUND ${r} · ${v === null ? 'NO SCORE YET' : 'TURNED IN ' + v}</div></div></div>`));
  body.appendChild(html(
    '<div style="font-size:14.5px;line-height:1.5;">Count the pips left in their hand and enter the total. ' +
    'Use <strong>0</strong> if they went out. Remember the <strong>double blank is 40</strong>.</div>'));

  const input = html('<input type="number" inputmode="numeric" min="0" step="1" placeholder="0" ' +
    'style="width:100%;height:76px;text-align:center;font-family:var(--font-display);font-size:44px;color:var(--ink);' +
    'background:var(--field-white);border:var(--ol-base) solid var(--ink);border-radius:var(--r-card);box-shadow:var(--shadow-raised);">');
  if (v !== null) input.value = String(v);
  body.appendChild(input);
  root.appendChild(body);

  const foot = html('<div style="flex:none;background:var(--bone);border-top:var(--ol-base) solid var(--ink);padding:16px 20px 30px;display:flex;flex-direction:column;gap:10px;"></div>');
  const save = html('<button type="button" class="tb-btn tb-btn--primary tb-press" style="height:58px;">Save this score</button>');
  save.addEventListener('click', () => {
    const n = Math.max(0, Math.round(Number(input.value) || 0));
    if (onSave) onSave(n);
  });
  foot.appendChild(save);
  root.appendChild(foot);
  setTimeout(() => { try { input.focus(); } catch { /* not focusable yet */ } }, 0);
  return root;
}

export function renderManager({ game, onBack, onStartNext, onReopen, onChangeDouble, onUndoRound, onGameLog, onRemove, onCallGame, onFixScore, onRules } = {}) {
  const root = html('<div class="screen screen--light"></div>');
  root.appendChild(darkHeader('ONLY YOU SEE THIS', 'MANAGER CONTROLS', onBack, onRules));
  const body = html('<div style="flex:1;overflow:auto;padding:18px 20px 20px;display:flex;flex-direction:column;gap:20px;"></div>');

  const roundSec = html('<div style="display:flex;flex-direction:column;gap:11px;flex:none;"><div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.2em;color:var(--secondary-light-1);">THE ROUND</div></div>');
  const startNext = html(`<button type="button" class="tb-btn tb-btn--primary tb-press" style="height:56px;">Start round ${game.roundNum + 1}</button>`);
  startNext.addEventListener('click', onStartNext);
  const reopen = html(`<button type="button" class="tb-btn tb-btn--secondary tb-press" style="height:52px;font-size:16px;">Reopen round ${game.roundNum}</button>`);
  reopen.addEventListener('click', onReopen);
  const changeDbl = html(`<button type="button" class="tb-btn tb-btn--secondary tb-press" style="height:52px;font-size:16px;">Change round ${game.roundNum}'s double (${game.currentDouble} / ${game.currentDouble})</button>`);
  changeDbl.addEventListener('click', onChangeDouble);
  roundSec.append(startNext, reopen, changeDbl);
  if ((game.history || []).length && (game.phase === 'round' || game.phase === 'standings')) {
    const undo = html(`<button type="button" class="tb-btn tb-btn--secondary tb-press" style="height:52px;font-size:16px;">Undo — back to round ${game.roundNum - 1}</button>`);
    undo.addEventListener('click', onUndoRound);
    roundSec.appendChild(undo);
  }
  roundSec.appendChild(html('<div style="font-size:13.5px;line-height:1.45;color:var(--secondary-light-2);">Reopening lets anyone re-scan and replace what they turned in.</div>'));
  body.appendChild(roundSec);

  const playSec = html('<div style="display:flex;flex-direction:column;gap:11px;flex:none;"><div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.2em;color:var(--secondary-light-1);">PLAYERS</div></div>');
  scoredPlayers(game).forEach((p) => {
    const row = html('<div style="display:flex;align-items:center;gap:12px;background:var(--bone);border:var(--ol-base) solid var(--ink);border-radius:14px;box-shadow:var(--shadow-raised);padding:11px 13px;flex:none;"></div>');
    row.appendChild(html(`<div style="width:40px;height:40px;flex:none;border-radius:50%;background:${p.token};border:2.5px solid var(--ink);display:flex;align-items:center;justify-content:center;font-family:var(--font-display);font-size:17px;">${initials(p.name)}</div>`));
    row.appendChild(html(`<div style="flex:1;display:flex;flex-direction:column;gap:1px;min-width:0;"><div style="font-weight:700;font-size:16px;">${esc(p.you ? p.name + ' (you)' : p.name)}</div><div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.14em;color:var(--secondary-light-1);">${p.total === null ? 'NOT TURNED IN' : 'TOTAL ' + p.total}</div></div>`));
    if (!p.you) {
      // Was rendered with no click handler at all — a button that did nothing,
      // which is exactly the control a table needs when someone's phone cannot
      // turn in. Also offered when they have NOT turned in yet: that is the case
      // that stalls a round.
      const fix = html(`<div class="tb-press" style="cursor:pointer;height:40px;padding:0 12px;border:2.5px solid var(--ink);border-radius:10px;display:flex;align-items:center;font-weight:700;font-size:13px;">${p.total === null ? 'Enter score' : 'Fix score'}</div>`);
      fix.addEventListener('click', () => onFixScore && onFixScore(p.id));
      row.appendChild(fix);
    }
    if (!p.manager) {
      const x = html('<div class="tb-press" style="cursor:pointer;width:44px;height:44px;flex:none;border:2.5px solid var(--flare);border-radius:10px;display:flex;align-items:center;justify-content:center;font-family:var(--font-ui);font-weight:800;font-size:24px;line-height:1;color:var(--destructive-text);">×</div>');
      x.addEventListener('click', () => onRemove(p.id));
      row.appendChild(x);
    }
    playSec.appendChild(row);
  });
  playSec.appendChild(html('<div style="display:flex;gap:11px;align-items:flex-start;"><div style="width:24px;height:24px;flex:none;border-radius:50%;background:var(--check);border:2.5px solid var(--ink);display:flex;align-items:center;justify-content:center;font-family:var(--font-display);font-size:14px;">?</div><div style="font-size:13.5px;line-height:1.45;color:var(--secondary-light-2);">Removing a player keeps their scores in the round history but drops them from standings.</div></div>'));
  body.appendChild(playSec);

  const logBtn = html('<button type="button" class="tb-btn tb-btn--secondary tb-press" style="height:52px;font-size:16px;flex:none;">Game log — every action, in order</button>');
  logBtn.addEventListener('click', onGameLog);
  body.appendChild(logBtn);

  const endSec = html('<div style="display:flex;flex-direction:column;gap:11px;flex:none;"><div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.2em;color:var(--error-text);">END THE GAME</div></div>');
  const callIt = html('<button type="button" class="tb-btn tb-btn--blocked tb-press"><span class="tb-btn__icon">!</span>Call it — lowest total wins</button>');
  callIt.addEventListener('click', onCallGame);
  endSec.appendChild(callIt);
  endSec.appendChild(html('<div style="font-size:13.5px;line-height:1.45;color:var(--secondary-light-2);">Ends it for everyone at the table. No undo.</div>'));
  body.appendChild(endSec);
  root.appendChild(body);
  return root;
}

// 14 · Game over
export function renderOver({ game, canManage, onRunItBack, onHome, onRules, onEditCell } = {}) {
  const rows = finalRanked(game);
  const winner = rows[0];
  const root = html('<div class="screen screen--ink"></div>');
  const top = html('<div style="flex:none;padding:26px 20px 0;display:flex;flex-direction:column;align-items:center;gap:14px;"></div>');
  top.appendChild(tallyMark(46));
  top.appendChild(html('<div style="font-family:var(--font-mono);font-size:11.5px;letter-spacing:0.24em;color:var(--sky);">TABLE ' + game.code + ' · ' + game.roundNum + (game.roundNum === 1 ? ' ROUND PLAYED' : ' ROUNDS PLAYED') + '</div>'));
  top.appendChild(html('<div style="font-family:var(--font-display);font-size:52px;line-height:0.9;color:var(--bone);letter-spacing:0.02em;">GAME OVER</div>'));
  root.appendChild(top);

  const win = html('<div style="flex:none;padding:22px 20px 18px;display:flex;flex-direction:column;align-items:center;gap:12px;"></div>');
  win.appendChild(html(`<div style="width:96px;height:96px;border-radius:50%;background:var(--sky);border:4px solid var(--bone);display:flex;align-items:center;justify-content:center;font-family:var(--font-display);font-size:38px;color:var(--ink);animation:tb-bob 3.6s ease-in-out infinite;">${initials(winner.name)}</div>`));
  win.appendChild(html(`<div style="font-family:var(--font-display);font-size:34px;color:var(--bone);letter-spacing:0.02em;">${esc(winner.name.toUpperCase())} TAKES IT</div>`));
  // No header on this screen, so the rules get their own corner rather than
  // being the one place in the app you cannot reach them from.
  if (onRules) {
    const help = helpIcon(true, onRules);
    help.style.cssText += 'position:absolute;top:16px;right:20px;z-index:2;';
    root.style.position = root.style.position || 'relative';
    root.appendChild(help);
  }
  // Rare + high emotion: this is where the delight budget belongs. Once per
  // game, keyed on the winner so a re-render doesn't replay it.
  enterIfNew(win, 'over', winner.id, { from: 'scale(0.96)', duration: 'var(--dur-reveal)' });
  win.appendChild(html(`<div style="font-size:15px;line-height:1.5;color:var(--secondary-on-dark);text-align:center;">Lowest total wins — ${winner.final} points of leftovers all night.</div>`));
  root.appendChild(win);

  const list = html('<div style="flex:1;overflow:auto;padding:0 20px 16px;display:flex;flex-direction:column;gap:9px;"></div>');
  rows.forEach((p, i) => {
    const rowBg = i === 0 ? 'rgba(91,181,217,0.18)' : 'rgba(242,235,213,0.07)';
    const nameFg = i === 0 ? 'var(--bone)' : 'var(--secondary-on-dark)';
    const rankFg = i === 0 ? 'var(--sky)' : 'var(--dismissed-text)';
    list.appendChild(html(
      `<div style="display:flex;align-items:center;gap:12px;background:${rowBg};border-radius:13px;padding:11px 14px;flex:none;"><div style="width:24px;flex:none;font-family:var(--font-display);font-size:19px;color:${rankFg};text-align:center;">${i + 1}</div><div style="width:38px;height:38px;flex:none;border-radius:50%;background:${p.token};border:2.5px solid var(--ink);display:flex;align-items:center;justify-content:center;font-family:var(--font-display);font-size:16px;color:var(--ink);">${initials(p.name)}</div><div style="flex:1;font-weight:700;font-size:16px;color:${nameFg};">${esc(p.you ? p.name + ' (you)' : p.name)}</div><div style="font-family:var(--font-display);font-size:28px;line-height:0.9;color:${nameFg};">${p.final}</div></div>`));
  });
  if (roundsSoFar(game).length) list.appendChild(roundsTable(game, rows, true, canManage ? onEditCell : null));
  root.appendChild(list);

  const foot = html('<div style="flex:none;padding:14px 20px 32px;display:flex;flex-direction:column;gap:11px;"></div>');
  if (canManage) {
    const again = html('<button type="button" class="tb-btn tb-btn--primary tb-press" style="height:58px;box-shadow:var(--shadow-raised-bone);">Run it back — same table</button>');
    again.addEventListener('click', onRunItBack);
    foot.appendChild(again);
  }
  const home = html('<button type="button" class="tb-btn--ghost-bone tb-press" style="height:52px;font-size:16px;">Back to home</button>');
  home.addEventListener('click', onHome);
  foot.appendChild(home);
  root.appendChild(foot);
  return root;
}

// Choose-the-double picker (manager only), for round 1 from the Lobby and every
// round after from Standings. Pre-selects the suggestion but any 0–12 double can
// be picked (open on whatever's in a hand).
// `change`: the manager is correcting the CURRENT round's double instead of
// starting one; only closed rounds count as used then, not this one.
export function renderPickDouble({ game, suggested, change, onBack, onConfirm, onRules } = {}) {
  const opening = !change && game.phase === 'lobby';
  const nextRound = change ? game.roundNum : opening ? 1 : game.roundNum + 1;
  const used = change ? new Map((game.history || []).map((r) => [r.double, r.round])) : usedDoubles(game);
  let selected = suggested ?? 0;

  const root = html('<div class="screen screen--light"></div>');
  root.appendChild(lightHeader(`ROUND ${nextRound}`, 'CHOOSE THE DOUBLE', onBack, onRules));

  const body = html('<div style="flex:1;overflow:auto;padding:18px 20px 20px;display:flex;flex-direction:column;gap:16px;"></div>');
  body.appendChild(html(
    `<div style="font-size:14.5px;line-height:1.5;color:var(--secondary-light-2);">${change
      ? `Round ${nextRound} is set to <strong>${game.currentDouble} / ${game.currentDouble}</strong>. If the table opened on a different double, pick the one actually played. Scores are not affected.`
      : `Usually you'd ${opening ? 'open on' : 'step down to'} <strong>${suggested} / ${suggested}</strong> — but open on whichever double someone's holding. Tap to pick.`}</div>`));
  const grid = html('<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(84px,1fr));gap:12px;"></div>');
  body.appendChild(grid);
  root.appendChild(body);

  const foot = html('<div style="flex:none;background:var(--bone);border-top:var(--ol-base) solid var(--ink);padding:16px 20px 30px;display:flex;flex-direction:column;gap:10px;"></div>');
  const btnSlot = el('div');
  foot.appendChild(btnSlot);
  root.appendChild(foot);

  function refresh() {
    grid.replaceChildren(...Array.from({ length: 13 }, (_, d) => {
      const isSel = d === selected;
      const isSug = d === suggested;
      const cell = el('div', 'tb-press');
      cell.style.cssText = `display:flex;flex-direction:column;align-items:center;gap:6px;padding:10px 6px;border:${isSel ? 4 : 3}px solid ${isSel ? 'var(--sky)' : 'var(--ink)'};border-radius:14px;background:var(--bone);box-shadow:${isSel ? 'var(--shadow-raised)' : 'none'};cursor:pointer;`;
      cell.appendChild(domino({ a: d, b: d, size: 34 }));
      cell.appendChild(html(`<div style="font-family:var(--font-mono);font-size:11px;">${d} / ${d}</div>`));
      if (isSug) cell.appendChild(html(`<div style="font-family:var(--font-mono);font-size:8.5px;letter-spacing:0.12em;color:var(--link);">${change ? 'NOW' : 'SUGGESTED'}</div>`));
      // Marked, not disabled: a game past 13 rounds legitimately reuses doubles.
      else if (used.has(d)) {
        cell.style.opacity = isSel ? '1' : '0.45';
        cell.appendChild(html(`<div style="font-family:var(--font-mono);font-size:8.5px;letter-spacing:0.12em;color:var(--secondary-light-1);">PLAYED R${used.get(d)}</div>`));
      }
      cell.addEventListener('click', () => { selected = d; refresh(); });
      return cell;
    }));
    const btn = html(`<button type="button" class="tb-btn tb-btn--primary tb-press" style="height:58px;">${change ? `Round ${nextRound} opened on` : `Start round ${nextRound} on`} ${selected} / ${selected}</button>`);
    // One tap only (a table once advanced four rounds from one picker): main.js's
    // send() locks this button until the server answers, and the server rejects
    // a stale repeat anyway.
    btn.addEventListener('click', () => onConfirm(selected));
    btnSlot.replaceChildren(btn);
  }
  refresh();
  return root;
}

// Game log (manager): every action the table took, newest first, refused ones
// included with the reason — the record that shows how the game got here.
export function renderGameLog({ game, entries, onBack, onRules } = {}) {
  const root = html('<div class="screen screen--light"></div>');
  root.appendChild(lightHeader(`TABLE ${game.code}`, 'GAME LOG', onBack, onRules));
  const body = html('<div style="flex:1;overflow:auto;padding:14px 20px 24px;display:flex;flex-direction:column;gap:8px;"></div>');
  if (!entries) body.appendChild(html('<div style="font-family:var(--font-mono);font-size:12px;letter-spacing:0.14em;color:var(--secondary-light-1);">LOADING…</div>'));
  else if (!entries.length) body.appendChild(html('<div style="font-size:14.5px;color:var(--secondary-light-2);">Nothing has happened at this table yet.</div>'));
  else entries.forEach((e) => {
    const d = describeLogEntry(e, game.players);
    const at = new Date(e.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const row = el('div');
    row.style.cssText = `display:flex;gap:12px;align-items:baseline;padding:9px 12px;border-radius:12px;flex:none;${d.refused ? 'opacity:0.6;' : 'background:var(--bone);border:2px solid var(--ink);'}`;
    row.append(html(`<div style="flex:none;width:58px;font-family:var(--font-mono);font-size:11px;color:var(--secondary-light-1);">${at}</div>`));
    const txt = el('div'); txt.style.cssText = 'flex:1;min-width:0;font-size:14.5px;line-height:1.4;';
    const who = el('strong', null, d.who); txt.append(who, document.createTextNode(' ' + d.what));
    if (d.refused) txt.appendChild(html(`<div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.06em;color:var(--secondary-light-1);">${d.refused}</div>`));
    row.appendChild(txt);
    body.appendChild(row);
  });
  root.appendChild(body);
  return root;
}
