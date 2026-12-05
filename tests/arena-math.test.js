const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const M = require('../arena-math.js');
const data = require(path.join(__dirname, '..', 'data', 'arena.json'));
const meta = data._meta;
const T = (name) => data.teams.find((t) => t.name === name);

test('data has 64 teams, each with ratings, stats and a logo path', () => {
  assert.strictEqual(data.teams.length, 64);
  for (const t of data.teams) {
    assert.ok(t.adjoe > 80 && t.adjde > 80 && t.tempo > 55, t.name);
    assert.ok(t.logo && t.color, t.name);
    assert.ok(require('fs').existsSync(path.join(__dirname, '..', t.logo)), 'logo file missing: ' + t.logo);
    for (const m of M.MOVES) { assert.ok(t.pct[m.stat] >= 0 && t.pct[m.stat] <= 1, t.name + ' ' + m.stat); }
  }
});

test('Michigan vs Houston: simulated win share matches the formula within 2 points (10,000 fights, moves off)', () => {
  const a = T('Michigan'), b = T('Houston');
  const p = M.expected(a, b, meta).winProb;
  const r = M.rng(12345);
  let w = 0; const N = 10000;
  for (let i = 0; i < N; i++) if (M.fight(a, b, meta, r, { nudge: false }).winner === a) w++;
  const share = w / N;
  console.log(`  formula ${(p * 100).toFixed(1)}%, simulated ${(share * 100).toFixed(1)}%`);
  assert.ok(Math.abs(share - p) < 0.02, `share ${share} vs formula ${p}`);
});

test('moves can never move a fight by more than 5 points of win chance', () => {
  // Worst case: every round the full shift goes one way. Check every expected margin from -30 to +30.
  for (let m = -30; m <= 30; m += 0.25) {
    const base = M.phi(m / M.CFG.MARGIN_SD);
    const up = M.phi((m + M.CFG.MAX_SHIFT) / M.CFG.MARGIN_SD);
    assert.ok(up - base <= M.CFG.MAX_NUDGE_PROB, `margin ${m}: ${up - base}`);
  }
  // And in practice, for every pair of bracket teams the per-round shift stays inside the cap.
  for (const a of data.teams) for (const b of data.teams) {
    if (a === b) continue;
    for (const ea of M.moveEdges(a, b)) for (const eb of M.moveEdges(b, a)) {
      assert.ok(Math.abs((ea.edge - eb.edge) * M.CFG.NUDGE_PER_ROUND) <= M.CFG.MAX_SHIFT / M.CFG.ROUNDS + 1e-9);
    }
  }
});

test('moves on vs off: Michigan vs Houston win share moves by 5 points or less', () => {
  const a = T('Michigan'), b = T('Houston'); const N = 20000;
  const share = (nudge, seed) => { const r = M.rng(seed); let w = 0; for (let i = 0; i < N; i++) if (M.fight(a, b, meta, r, { nudge }).winner === a) w++; return w / N; };
  const off = share(false, 7), on = share(true, 7);
  console.log(`  moves off ${(off * 100).toFixed(1)}%, moves on ${(on * 100).toFixed(1)}%`);
  assert.ok(Math.abs(on - off) <= 0.05 + 0.01, `${on} vs ${off}`);
});

test('same seed replays the same tournament; a new seed changes it', () => {
  const sig = (t) => t.rounds.map((rd) => rd.games.map((g) => `${g.winner.name}:${g.scoreA}-${g.scoreB}`).join(',')).join('|');
  const x = M.tournament(data.teams, meta, 42), y = M.tournament(data.teams, meta, 42), z = M.tournament(data.teams, meta, 43);
  assert.strictEqual(sig(x), sig(y));
  assert.notStrictEqual(sig(x), sig(z));
});

test('a tournament has 63 games, winners feed the next round, one champion', () => {
  const t = M.tournament(data.teams, meta, 99);
  assert.deepStrictEqual(t.rounds.map((r) => r.games.length), [32, 16, 8, 4, 2, 1]);
  for (let k = 1; k < 6; k++) {
    const prevWinners = t.rounds[k - 1].games.map((g) => g.winner);
    const entrants = t.rounds[k].games.flatMap((g) => [g.a, g.b]);
    assert.deepStrictEqual(entrants, prevWinners);
  }
  assert.strictEqual(t.champion, t.rounds[5].games[0].winner);
  for (const rd of t.rounds) for (const g of rd.games) {
    assert.notStrictEqual(g.scoreA, g.scoreB);
    assert.ok(g.rounds.length >= M.CFG.ROUNDS);
  }
});

test('title odds add up to 100%, and each round to its number of survivors', () => {
  const odds = M.advanceOdds(data.teams, meta);
  const sums = [0, 0, 0, 0, 0, 0];
  for (const v of odds.values()) v.forEach((p, k) => { sums[k] += p; });
  [32, 16, 8, 4, 2, 1].forEach((n, k) => assert.ok(Math.abs(sums[k] - n) < 1e-6, `round ${k}: ${sums[k]}`));
});

test('the live health bar ends at 100 or 0 and starts at the pre-game win chance', () => {
  const a = T('Duke'), b = T('Siena');
  const f = M.fight(a, b, meta, M.rng(5));
  const last = f.rounds[f.rounds.length - 1];
  assert.ok(last.hpA === 1 || last.hpA === 0);
  assert.ok(Math.abs(M.liveWinProb(0, f.exp.margin, 0) - f.exp.winProb) < 1e-9);
});

test('overtime rounds carry no move nudge, and regulation nudges stay inside the cap', () => {
  // Two teams with very uneven move edges, so regulation rounds really do carry a shift.
  const a = T('Michigan'), b = T('Siena');
  let otRounds = 0, regShifted = 0;
  for (let i = 0; i < 20000 && otRounds < 30; i++) {
    const f = M.fight(a, b, meta, M.rng(5000 + i), { nudge: true });
    const reg = f.rounds.filter((x) => !x.ot), ot = f.rounds.filter((x) => x.ot);
    const total = reg.reduce((s, x) => s + x.shift, 0);
    assert.ok(Math.abs(total) <= M.CFG.MAX_SHIFT + 1e-9, `regulation shift ${total}`);
    if (reg.some((x) => x.shift !== 0)) regShifted++;
    for (const x of ot) { assert.strictEqual(x.shift, 0, 'overtime round carried a nudge'); otRounds++; }
  }
  assert.ok(regShifted > 0, 'test never saw a nudged regulation round');
  assert.ok(otRounds > 0, 'test never saw an overtime round');
});

test('a fight that stays tied after 20 overtimes still ends with a winner and a 100/0 health bar', () => {
  const twin = Object.assign({}, T('Michigan'));
  const fixed = () => 0.5;  // same random draw every time, so the twins tie every round
  const f = M.fight(T('Michigan'), twin, meta, fixed);
  const last = f.rounds[f.rounds.length - 1];
  assert.strictEqual(f.ot, 20);
  assert.notStrictEqual(f.scoreA, f.scoreB);
  assert.strictEqual(last.scoreA, f.scoreA);
  assert.strictEqual(last.scoreB, f.scoreB);
  assert.strictEqual(last.hpA, f.scoreA > f.scoreB ? 1 : 0);
});

test('injuries from the owner list lower a team: Duke with its injury wins less often than a healthy Duke', () => {
  const duke = T('Duke'), opp = T('Houston');
  assert.strictEqual(duke.injury_delta, -3.5);
  const healthy = Object.assign({}, duke, { injury_delta: 0 });
  const hurt = M.expected(duke, opp, meta).winProb, fine = M.expected(healthy, opp, meta).winProb;
  assert.ok(hurt < fine - 0.05, `hurt ${hurt} vs healthy ${fine}`);
  assert.strictEqual(M.offense(duke) - M.defense(duke), duke.adjoe - duke.adjde - 3.5);
});

test('bracket order: regions run semi1 then semi2, first round pairs 1v16 then 8v9, Final Four pairs the right regions', () => {
  const list = M.bracketOrder(data.teams, meta.bracket);
  const regs = [meta.bracket.semi1[0], meta.bracket.semi1[1], meta.bracket.semi2[0], meta.bracket.semi2[1]];
  regs.forEach((reg, r) => { for (let i = 0; i < 16; i++) assert.strictEqual(list[r * 16 + i].region, reg); });
  assert.deepStrictEqual([list[0].seed, list[1].seed, list[2].seed, list[3].seed], [1, 16, 8, 9]);
  const tour = M.tournament(data.teams, meta, 99);
  const ff = tour.rounds[4].games;
  assert.deepStrictEqual([ff[0].a.region, ff[0].b.region].sort(), [...meta.bracket.semi1].sort());
  assert.deepStrictEqual([ff[1].a.region, ff[1].b.region].sort(), [...meta.bracket.semi2].sort());
});

test('pathOf: the champion plays 6 games, one per round, and wins each', () => {
  const tour = M.tournament(data.teams, meta, 99);
  const p = M.pathOf(tour, tour.champion);
  assert.deepStrictEqual(p.map((x) => x.round), [0, 1, 2, 3, 4, 5]);
  for (const x of p) assert.strictEqual(x.game.winner, tour.champion);
});

test('expected(): hand-checked numbers for league-average teams and a known edge', () => {
  const avg = { adjoe: meta.avg_oe, adjde: meta.avg_oe, tempo: meta.avg_tempo };
  const e = M.expected(avg, avg, meta);
  assert.ok(Math.abs(e.poss - meta.avg_tempo) < 1e-9);
  assert.ok(Math.abs(e.pa - meta.avg_oe * meta.avg_tempo / 100) < 1e-9);
  assert.strictEqual(e.margin, 0);
  assert.ok(Math.abs(e.winProb - 0.5) < 1e-6);
  // 11 points better on offense at average pace = 11% more points: margin = avg_tempo * 11 / 100.
  const good = Object.assign({}, avg, { adjoe: meta.avg_oe + 11 });
  const g = M.expected(good, avg, meta);
  assert.ok(Math.abs(g.margin - meta.avg_tempo * 11 / 100) < 1e-9);
  // Faster teams play more trips.
  const fast = Object.assign({}, avg, { tempo: meta.avg_tempo + 6 });
  assert.ok(Math.abs(M.expected(fast, avg, meta).poss - (meta.avg_tempo + 6)) < 1e-9);
});

test('live health mid-game: a lead helps, time left matters, a tie at the end is 50/50', () => {
  assert.ok(M.liveWinProb(6, 0, 5) > 0.5);
  assert.ok(M.liveWinProb(6, 0, 9) > M.liveWinProb(6, 0, 5), 'same lead is worth more with less time left');
  // Favored by 10, tied at the half: half the expected edge is still to come.
  assert.ok(Math.abs(M.liveWinProb(0, 10, 5) - M.phi(5 / (11 * Math.sqrt(0.5)))) < 1e-9);
  assert.strictEqual(M.liveWinProb(0, 10, 10), 0.5);
  assert.strictEqual(M.liveWinProb(1, -10, 10), 1);
});

test('moves point the right way: a better shooter has a positive edge, and better moves win more rounds', () => {
  const hi = { pct: { p2: 0.9, p2_d: 0.9, p3: 0.5, p3_d: 0.5, or: 0.5, dr: 0.5, to: 0.5, to_d: 0.5, efg: 0.5, efg_d: 0.5 }, stats: data.teams[0].stats };
  const lo = { pct: { p2: 0.1, p2_d: 0.1, p3: 0.5, p3_d: 0.5, or: 0.5, dr: 0.5, to: 0.5, to_d: 0.5, efg: 0.5, efg_d: 0.5 }, stats: data.teams[0].stats };
  const edge = (a, b, id) => M.moveEdges(a, b).find((m) => m.id === id).edge;
  assert.ok(Math.abs(edge(hi, lo, 'paint') - 0.8) < 1e-9);
  assert.ok(Math.abs(edge(lo, hi, 'paint') + 0.8) < 1e-9);
  // Same ratings, different move strength: the team with better moves wins more with nudges on.
  const base = { adjoe: meta.avg_oe, adjde: meta.avg_oe, tempo: meta.avg_tempo };
  const A = Object.assign({}, base, hi), B = Object.assign({}, base, lo);
  const r = M.rng(77); let w = 0; const N = 20000;
  for (let i = 0; i < N; i++) if (M.fight(A, B, meta, r).winner === A) w++;
  assert.ok(w / N > 0.51, `better moves won ${w / N}`);
  // And the most likely move is the best one (softmax prefers higher edges).
  const picks = { paint: 0 }; const r2 = M.rng(3);
  const eds = M.moveEdges(hi, lo);
  for (let i = 0; i < 5000; i++) if (M.pickMove(eds, r2).id === 'paint') picks.paint++;
  assert.ok(picks.paint / 5000 > 1 / 6 + 0.1, `paint picked ${picks.paint / 5000}`);
});

test('rebounding direction: Michigan St (fewest offensive boards allowed) is the toughest Glass crash matchup', () => {
  const msu = T('Michigan St');
  assert.strictEqual(msu.rank.dr, 1);
  assert.ok(msu.pct.dr > 0.95, `pct ${msu.pct.dr}`);
});

test('advanceOdds: first-round odds equal the matchup win chance, and injuries count', () => {
  const odds = M.advanceOdds(data.teams, meta);
  const list = M.bracketOrder(data.teams, meta.bracket);
  const [a, b] = [list[0], list[1]];
  assert.ok(Math.abs(odds.get(a)[0] - M.expected(a, b, meta).winProb) < 1e-12);
  const duke = T('Duke');
  const healed = data.teams.map((t) => (t === duke ? Object.assign({}, t, { injury_delta: 0 }) : t));
  const healedDuke = healed.find((t) => t.name === 'Duke');
  const o2 = M.advanceOdds(healed, meta);
  assert.ok(o2.get(healedDuke)[5] > odds.get(duke)[5] + 0.01, 'a healthy Duke should win the title more often');
});

test('live health every round matches the formula from the score so far', () => {
  for (const [x, y] of [['Duke', 'Siena'], ['Siena', 'Duke']]) {
    const f = M.fight(T(x), T(y), meta, M.rng(11));
    for (let k = 0; k < M.CFG.ROUNDS - 1; k++) {
      const r = f.rounds[k];
      assert.ok(Math.abs(r.hpA - M.liveWinProb(r.scoreA - r.scoreB, f.exp.margin, k + 1)) < 1e-12, `round ${k + 1}`);
    }
  }
});

test('every move points the right way: attacker strong vs defender weak gives a positive edge', () => {
  const keys = ['p2', 'p2_d', 'p3', 'p3_d', 'or', 'dr', 'to', 'to_d', 'efg', 'efg_d'];
  const expectCounter = { paint: 'p2_d', deep: 'p3_d', glass: 'dr', hawk: 'to', hands: 'to_d', lock: 'efg' };
  for (const m of M.MOVES) {
    assert.strictEqual(m.counter, expectCounter[m.id], m.id);
    const att = { pct: {}, stats: data.teams[0].stats }, def = { pct: {} };
    keys.forEach((k) => { att.pct[k] = 0.5; def.pct[k] = 0.5; });
    att.pct[m.stat] = 0.9; def.pct[m.counter] = 0.2;
    assert.ok(Math.abs(M.moveEdges(att, def).find((e) => e.id === m.id).edge - 0.7) < 1e-9, m.id);
  }
});

test('lopsided fight: Duke vs Siena simulated share and average margin match the formula', () => {
  const a = T('Duke'), b = T('Siena'); const ex = M.expected(a, b, meta);
  const r = M.rng(4242); let w = 0, sum = 0; const N = 10000;
  for (let i = 0; i < N; i++) { const f = M.fight(a, b, meta, r, { nudge: false }); if (f.winner === a) w++; if (!f.ot) sum += f.scoreA - f.scoreB; }
  assert.ok(Math.abs(w / N - ex.winProb) < 0.015, `share ${w / N} vs ${ex.winProb}`);
  // Spread of margins is about MARGIN_SD: check the share of fights won by 20+ against the formula.
  let big = 0; const r2 = M.rng(99);
  for (let i = 0; i < N; i++) { const f = M.fight(a, b, meta, r2, { nudge: false }); if (f.scoreA - f.scoreB >= 20) big++; }
  const want = 1 - M.phi((19.5 - ex.margin) / M.CFG.MARGIN_SD);
  assert.ok(Math.abs(big / N - want) < 0.03, `20+ wins ${big / N} vs ${want}`);
});
