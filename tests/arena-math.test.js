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

test('overtime rounds carry no move nudge, so the 5-point cap holds in long games', () => {
  const a = T('Michigan'), b = T('Houston');
  const r = M.rng(77);
  let seen = 0;
  for (let i = 0; i < 4000 && seen < 20; i++) {
    const on = M.fight(a, b, meta, M.rng(1000 + i), { nudge: true });
    if (!on.ot) continue;
    seen++;
    const off = M.fight(a, b, meta, M.rng(1000 + i), { nudge: false });
    // Same random draws: regulation scores may differ by the nudge, but overtime scoring adds nothing extra.
    const otOn = on.rounds.filter((x) => x.ot), otOff = off.rounds.filter((x) => x.ot);
    if (otOn.length && otOff.length && on.rounds[9].scoreA === off.rounds[9].scoreA && on.rounds[9].scoreB === off.rounds[9].scoreB) {
      assert.strictEqual(otOn[0].ptsA, otOff[0].ptsA);
      assert.strictEqual(otOn[0].ptsB, otOff[0].ptsB);
    }
    assert.notStrictEqual(on.scoreA, on.scoreB);
  }
  assert.ok(seen > 0, 'no overtime games found');
});
