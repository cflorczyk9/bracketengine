/* Bracket Arena math. Pure functions, no page code, so tests can run it in Node.

   The model, in order:
   1. Possessions = teamA tempo x teamB tempo / national average tempo.
   (Injured teams: half the injury points come off offense, half go onto defense.)
   2. Points per 100 possessions = own offense x opponent defense / national average.
   3. Expected margin = A's expected points - B's expected points.
   4. Real game margins scatter around that with a standard deviation of MARGIN_SD points,
      so the win chance is the normal curve's area above zero: Phi(margin / MARGIN_SD).
   5. A fight is ROUNDS rounds (4 minutes each). Each team's round score is drawn from a
      normal curve whose mean is 1/ROUNDS of its expected points; the spreads add up to
      MARGIN_SD over the whole game.
   6. Moves: each round each team uses a move built from a real stat edge (its percentile
      against the opponent's matching percentile). A better move shifts that round's
      expected margin a little. The total shift is capped so a fight's win chance can move
      by at most MAX_NUDGE_PROB (5 points of win chance). */
(function (root) {
  'use strict';

  const CFG = {
    MARGIN_SD: 11,            // points; standard spread of college game margins
    ROUNDS: 10,               // 10 rounds of 4 minutes = 40 minutes
    NUDGE_PER_ROUND: 0.065,   // points of margin per unit of move edge, each round
    MAX_NUDGE_PROB: 0.05,     // cap on how far moves can move a fight's win chance
    MOVE_TEMPERATURE: 3,      // how strongly teams prefer their best moves
  };
  // Largest margin shift the moves can add up to over a fight (edges are within -1..1 per team).
  CFG.MAX_SHIFT = CFG.ROUNDS * 2 * CFG.NUDGE_PER_ROUND;

  // Moves. stat = attacker's percentile key, counter = defender's percentile key (both 0..1, 1 = best).
  const MOVES = [
    { id: 'paint', name: 'Paint attack', stat: 'p2', counter: 'p2_d', line: (t) => `${fmt(t.stats.p2)}% of two-point shots go in` },
    { id: 'deep', name: 'Deep shot', stat: 'p3', counter: 'p3_d', line: (t) => `${fmt(t.stats.p3)}% of three-point shots go in` },
    { id: 'glass', name: 'Glass crash', stat: 'or', counter: 'dr', line: (t) => `grabs ${fmt(t.stats.or)}% of its own misses` },
    { id: 'hawk', name: 'Ball hawk', stat: 'to_d', counter: 'to', line: (t) => `forces a turnover on ${fmt(t.stats.to_d)}% of trips` },
    { id: 'hands', name: 'Sure hands', stat: 'to', counter: 'to_d', line: (t) => `turns it over on only ${fmt(t.stats.to)}% of trips` },
    { id: 'lock', name: 'Lockdown', stat: 'efg_d', counter: 'efg', line: (t) => `holds opponents to ${fmt(t.stats.efg_d)}% shooting` },
  ];

  function fmt(x) { return (Math.round(x * 10) / 10).toFixed(1); }

  // mulberry32: small seeded random number generator, so a seed replays the same run.
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function gauss(r) {
    const u = 1 - r(), v = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  // Normal curve area below z (Abramowitz-Stegun 7.1.26, error < 1.5e-7).
  function phi(z) {
    const x = Math.abs(z) / Math.SQRT2;
    const t = 1 / (1 + 0.3275911 * x);
    const e = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return z >= 0 ? 0.5 * (1 + e) : 0.5 * (1 - e);
  }

  // Injury adjustment (owner's March list) is in points of efficiency margin per 100 trips.
  // Half comes off the offense and half is added to the defense.
  function offense(t) { return t.adjoe + (t.injury_delta || 0) / 2; }
  function defense(t) { return t.adjde - (t.injury_delta || 0) / 2; }

  function expected(a, b, meta) {
    const poss = a.tempo * b.tempo / meta.avg_tempo;
    const pa = offense(a) * defense(b) / meta.avg_oe * poss / 100;
    const pb = offense(b) * defense(a) / meta.avg_oe * poss / 100;
    const margin = pa - pb;
    return { poss, pa, pb, margin, winProb: phi(margin / CFG.MARGIN_SD) };
  }

  function moveEdges(att, def) {
    return MOVES.map((m) => ({ id: m.id, name: m.name, line: m.line(att), stat: m.stat,
      rank: att.rank ? att.rank[m.stat] : null,
      edge: Math.max(-1, Math.min(1, att.pct[m.stat] - def.pct[m.counter])) }));
  }

  function pickMove(edges, r) {
    const w = edges.map((e) => Math.exp(CFG.MOVE_TEMPERATURE * e.edge));
    const total = w.reduce((s, x) => s + x, 0);
    let x = r() * total;
    for (let i = 0; i < edges.length; i++) { x -= w[i]; if (x <= 0) return edges[i]; }
    return edges[edges.length - 1];
  }

  // Live chance that A wins, given the score after `played` regulation rounds.
  function liveWinProb(lead, expMargin, played) {
    const left = 1 - played / CFG.ROUNDS;
    if (left <= 0) return lead > 0 ? 1 : lead < 0 ? 0 : 0.5;
    return phi((lead + expMargin * left) / (CFG.MARGIN_SD * Math.sqrt(left)));
  }

  // One fight between a and b. opts.nudge=false turns moves into flavor only (used by tests).
  function fight(a, b, meta, r, opts) {
    const useNudge = !opts || opts.nudge !== false;
    const ex = expected(a, b, meta);
    const edA = moveEdges(a, b), edB = moveEdges(b, a);
    const sdTeam = CFG.MARGIN_SD / Math.sqrt(2 * CFG.ROUNDS);
    const rounds = [];
    let sa = 0, sb = 0, n = 0, ot = 0;
    const play = (scale) => {
      const mA = pickMove(edA, r), mB = pickMove(edB, r);
      // Moves only nudge the 10 regulation rounds, so overtime cannot push past the cap.
      const shift = useNudge && scale === 1 ? (mA.edge - mB.edge) * CFG.NUDGE_PER_ROUND : 0;
      const ga = gauss(r), gb = gauss(r);
      const pa = Math.max(0, Math.round(scale * (ex.pa / CFG.ROUNDS + shift / 2) + Math.sqrt(scale) * sdTeam * ga));
      const pb = Math.max(0, Math.round(scale * (ex.pb / CFG.ROUNDS - shift / 2) + Math.sqrt(scale) * sdTeam * gb));
      sa += pa; sb += pb; n += 1;
      const regPlayed = Math.min(n, CFG.ROUNDS);
      const hp = n < CFG.ROUNDS ? liveWinProb(sa - sb, ex.margin, regPlayed) : (sa > sb ? 1 : sa < sb ? 0 : 0.5);
      rounds.push({ n, ot: n > CFG.ROUNDS, moveA: mA, moveB: mB, shift, ptsA: pa, ptsB: pb, scoreA: sa, scoreB: sb, hpA: hp });
    };
    for (let i = 0; i < CFG.ROUNDS; i++) play(1);
    while (sa === sb && ot < 20) { ot += 1; play(1.25); }
    if (sa === sb) {  // practically unreachable: settle by the pre-game win chance
      const last = rounds[rounds.length - 1];
      if (r() < ex.winProb) sa += 1; else sb += 1;
      last.scoreA = sa; last.scoreB = sb; last.hpA = sa > sb ? 1 : 0;
    }
    return { a, b, exp: ex, rounds, scoreA: sa, scoreB: sb, ot, winner: sa > sb ? a : b, loser: sa > sb ? b : a };
  }

  const ROUND_NAMES = ['First round', 'Second round', 'Sweet 16', 'Elite 8', 'Final Four', 'Title game'];

  // Teams in one 64-slot list: semi1 regions, then semi2 regions, each in bracket order.
  function bracketOrder(teams, bracket) {
    const order = [bracket.semi1[0], bracket.semi1[1], bracket.semi2[0], bracket.semi2[1]];
    const out = [];
    order.forEach((reg) => {
      teams.filter((t) => t.region === reg).sort((x, y) => x.slot - y.slot).forEach((t) => out.push(t));
    });
    if (out.length !== 64) throw new Error('need 64 teams, got ' + out.length);
    return out;
  }

  // Plays all 63 games with one seed. Same seed and same teams give the same run.
  function tournament(teams, meta, seed) {
    const r = rng(seed);
    let alive = bracketOrder(teams, meta.bracket);
    const rounds = [];
    for (let k = 0; k < 6; k++) {
      const games = [];
      for (let i = 0; i < alive.length; i += 2) games.push(fight(alive[i], alive[i + 1], meta, r));
      rounds.push({ name: ROUND_NAMES[k], games });
      alive = games.map((g) => g.winner);
    }
    return { seed, rounds, champion: alive[0] };
  }

  function pathOf(tour, team) {
    const out = [];
    tour.rounds.forEach((rd, k) => rd.games.forEach((g) => {
      if (g.a === team || g.b === team) out.push({ round: k, name: rd.name, game: g });
    }));
    return out;
  }

  // Exact chance of reaching each round, from the formula's win chances (moves ignored).
  function advanceOdds(teams, meta) {
    const list = bracketOrder(teams, meta.bracket);
    const n = list.length;
    let prev = list.map(() => 1);
    const byRound = [];
    for (let k = 0, size = 2; k < 6; k++, size *= 2) {
      const cur = list.map((t, i) => {
        const blk = Math.floor(i / size), half = Math.floor((i % size) / (size / 2));
        let s = 0;
        for (let j = blk * size; j < (blk + 1) * size; j++) {
          if (Math.floor((j % size) / (size / 2)) === half) continue;
          s += prev[j] * expected(t, list[j], meta).winProb;
        }
        return prev[i] * s;
      });
      byRound.push(cur);
      prev = cur;
    }
    const out = new Map();
    list.forEach((t, i) => out.set(t, byRound.map((rd) => rd[i])));
    return out;
  }

  const api = { offense, defense, CFG, MOVES, ROUND_NAMES, rng, gauss, phi, expected, moveEdges, pickMove, liveWinProb, fight, tournament, pathOf, advanceOdds, bracketOrder };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ArenaMath = api;
})(typeof window !== 'undefined' ? window : globalThis);
