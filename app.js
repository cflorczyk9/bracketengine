/* Bracket Arena page code. All math lives in arena-math.js (window.ArenaMath). */
(function () {
  'use strict';
  const M = window.ArenaMath;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = (p) => Math.round(p * 100);

  const TYPES = {
    paint: { name: 'Bruiser', color: '#9A3412' }, deep: { name: 'Sharpshooter', color: '#1D4ED8' },
    glass: { name: 'Rebounder', color: '#047857' }, hawk: { name: 'Thief', color: '#7C3AED' },
    hands: { name: 'Ball handler', color: '#0F766E' }, lock: { name: 'Wall', color: '#374151' },
  };
  const SHORT_ROUNDS = ['Round 1', 'Round 2', 'Sweet 16', 'Elite 8', 'Final Four', 'Title'];
  const ROUND_MS = 900;

  const S = {
    teams: [], meta: null, odds: null, picked: null,
    tour: null, path: [], step: 0, revealed: -1, speed: 1,
    timers: [], view: 'pick', playing: null,
  };

  // ── helpers ────────────────────────────────────────────────────────────
  function later(fn, ms) { const t = setTimeout(fn, ms); S.timers.push(t); return t; }
  function clearTimers() { S.timers.forEach(clearTimeout); S.timers = []; }
  function seedColor(t) { return t.color; }
  // Round names as they read inside a sentence ("lost in the second round").
  const SENTENCE_ROUNDS = ['first round', 'second round', 'Sweet 16', 'Elite 8', 'Final Four', 'title game'];
  function inRound(k) { return SENTENCE_ROUNDS[k]; }
  function timesIn100(p) { const n = pct(p); return n < 1 ? 'fewer than 1 time in 100' : n === 1 ? '1 time in 100' : n >= 100 ? 'more than 99 times in 100' : `${n} times in 100`; }
  function announce(msg) { const el = $('sr'); if (el) { el.textContent = ''; setTimeout(() => { el.textContent = msg; }, 50); } }
  function focusScreen(view) {
    const a = document.activeElement;
    if (a && a !== document.body && a.offsetParent !== null && document.contains(a)) return;
    const h = document.querySelector(`#${view} [data-focus]`);
    if (h) h.focus({ preventScroll: true });
  }
  function ordinal(n) { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function typeOf(t) {
    let best = M.MOVES[0];
    M.MOVES.forEach((m) => { if (t.pct[m.stat] > t.pct[best.stat]) best = m; });
    return TYPES[best.id];
  }
  // True when white text on this color would fail the 4.5:1 contrast rule.
  function light(hex) {
    const n = parseInt(hex.slice(1), 16);
    const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    const L = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
    return 1.05 / (L + 0.05) < 4.5;
  }
  // True only for very pale colors (white, cream) that vanish on the court.
  function pale(hex) {
    const n = parseInt(hex.slice(1), 16);
    return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) > 215;
  }
  // Bar fill: team color, unless it is near black and the second color is a real color.
  function barColor(t) {
    const dark = (h) => { const n = parseInt(h.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) < 60; };
    return dark(t.color) && !pale(t.alt) && !dark(t.alt) ? t.alt : t.color;
  }
  function limbColor(t) { return pale(t.color) ? '#14203A' : t.color; }
  function gloveColor(t) { return t.alt.toLowerCase() === t.color.toLowerCase() ? '#FFFFFF' : t.alt; }
  function toast(msg, ms = 2200) {
    const el = document.createElement('div'); el.className = 'toast'; el.textContent = msg; el.setAttribute('role', 'status');
    document.body.appendChild(el); setTimeout(() => el.remove(), ms);
  }

  // A fighter: the school's real logo is the body, with eyes, arms and legs in team colors.
  function mascot(t, side) {
    const flip = side === 'right' ? ' transform="translate(340,0) scale(-1,1)"' : '';
    const limb = limbColor(t), glove = gloveColor(t);
    return `<div class="mascot ${side}">
      <svg class="body" viewBox="0 0 340 330" aria-hidden="true"><g${flip}>
        <ellipse cx="160" cy="314" rx="120" ry="14" fill="#14203A" opacity="0.22"/>
        <rect x="100" y="205" width="36" height="92" rx="18" fill="${limb}"/>
        <rect x="176" y="205" width="36" height="92" rx="18" fill="${limb}"/>
        <ellipse cx="126" cy="300" rx="36" ry="16" fill="#FFFFFF" stroke="#14203A" stroke-width="5"/>
        <ellipse cx="202" cy="300" rx="36" ry="16" fill="#FFFFFF" stroke="#14203A" stroke-width="5"/>
        <path d="M52 150 Q22 170 26 200" fill="none" stroke="${limb}" stroke-width="22" stroke-linecap="round"/>
        <circle cx="26" cy="206" r="25" fill="${glove}" stroke="#14203A" stroke-width="5"/>
        <path d="M262 140 Q290 132 300 108" fill="none" stroke="${limb}" stroke-width="22" stroke-linecap="round"/>
        <circle cx="304" cy="98" r="30" fill="${glove}" stroke="#14203A" stroke-width="5"/>
      </g></svg>
      <img class="logo" src="${esc(t.logo)}" alt="${esc(t.name)} fighter">
      <svg class="eyes" viewBox="0 0 236 236" aria-hidden="true">
        <ellipse cx="88" cy="92" rx="17" ry="20" fill="#FFFFFF" stroke="#14203A" stroke-width="5"/>
        <ellipse cx="148" cy="92" rx="17" ry="20" fill="#FFFFFF" stroke="#14203A" stroke-width="5"/>
        <circle cx="${side === 'left' ? 94 : 82}" cy="95" r="8" fill="#14203A"/>
        <circle cx="${side === 'left' ? 154 : 142}" cy="95" r="8" fill="#14203A"/>
        <path d="M66 66 L106 74 M170 66 L130 74" stroke="#14203A" stroke-width="7" stroke-linecap="round"/>
      </svg>
    </div>`;
  }
  function standsStyle(t) {
    const dot = pale(t.color) ? '#14203A' : (t.alt.toLowerCase() === t.color.toLowerCase() ? '#FFFFFF' : t.alt);
    return `background-color:${t.color};background-image:radial-gradient(${dot} 5px, transparent 6px)`;
  }

  // ── screens ────────────────────────────────────────────────────────────
  function show(view) {
    S.view = view;
    ['pick', 'fight', 'bracket', 'result'].forEach((v) => { $(v).hidden = v !== view; });
    const inRun = view === 'fight' || view === 'bracket';
    $('tabs').hidden = !inRun;
    document.querySelectorAll('.tab').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
    window.scrollTo(0, 0);
    focusScreen(view);
  }

  // ── pick screen ────────────────────────────────────────────────────────
  function renderPick() {
    const b = S.meta.bracket;
    const order = [b.semi1[0], b.semi1[1], b.semi2[0], b.semi2[1]];
    $('regions').innerHTML = order.map((reg) => {
      const list = S.teams.filter((t) => t.region === reg).sort((x, y) => x.seed - y.seed || x.slot - y.slot);
      return `<div class="region"><h2>${esc(reg[0] + reg.slice(1).toLowerCase())}</h2><ol>${list.map((t) => {
        const title = S.odds.get(t)[5];
        const o = title >= 0.005 ? `${Math.max(1, pct(title))}%` : 'under 1%';
        return `<li><button type="button" class="team-btn" data-team="${esc(t.name)}" aria-pressed="${S.picked === t}">
          <span class="seed" style="background:${seedColor(t)};color:${light(t.color) ? '#14203A' : '#FFFFFF'}">${t.seed}</span>
          <img src="${esc(t.logo)}" alt="" loading="lazy" decoding="async">
          <span class="nm" title="${esc(t.name)}">${esc(t.name)}</span>
          <span class="odds" title="Chance to win the title">${o}</span></button></li>`;
      }).join('')}</ol></div>`;
    }).join('');
    renderPanel();
  }

  function renderPanel() {
    const t = S.picked;
    if (!t) {
      $('pickPanel').innerHTML = `<p class="empty">Pick a school on the left. You will see its fighter, its best moves and its real odds here.</p>
        <button class="btn primary" type="button" disabled>Start the run</button>`;
      return;
    }
    const odds = S.odds.get(t);
    const tp = typeOf(t);
    const top = M.MOVES.map((m) => ({ m, p: t.pct[m.stat], r: t.rank[m.stat] })).sort((a, b) => b.p - a.p).slice(0, 2);
    const ff = (t.first_four ? `<p class="src">Won its First Four game: ${esc(t.first_four)}.</p>` : '')
      + (t.injury_delta ? `<p class="src"><b>Injury:</b> ${esc(t.injury_note)} Rating lowered by ${Math.abs(t.injury_delta)} points.</p>` : '');
    $('pickPanel').innerHTML = `
      <div class="panel-stage"><div class="stands" style="${standsStyle(t)};position:absolute;left:0;top:0;width:100%;height:120px;background-size:34px 30px"></div>${mascot(t, 'left')}</div>
      <div class="panel-title"><h2>${esc(t.name)}</h2><span>${t.seed} seed, ${esc(t.record)}</span></div>
      <span class="type-badge" style="background:${tp.color}">${tp.name} type</span>
      <button class="btn primary" type="button" data-action="start">Start the run for ${esc(t.name)}</button>
      <div class="facts">
        <div class="fact"><b>${ordinal(t.torvik_rank)}</b><span>in the country by rating</span></div>
        <div class="fact"><b>${M.offense(t).toFixed(1)}</b><span>points per 100 trips${t.injury_delta ? ', after injuries' : ''} (average team ${S.meta.avg_oe.toFixed(1)})</span></div>
      </div>
      <div class="best"><span class="panel-sub">Best moves</span>${top.map((x) => `<p><b>${esc(x.m.name)}:</b> ${esc(x.m.line(t))}, ${ordinal(x.r)} of 365</p>`).join('')}</div>
      <div class="panel-sub">Chance to reach each round</div>
      <div>
        <div class="odds-val">${odds.map((p) => `<span>${pct(p)}%</span>`).join('')}</div>
        <div class="odds-row" aria-hidden="true">${odds.map((p) => `<div style="height:${Math.max(2, p * 100)}%;background:${t.color}"></div>`).join('')}</div>
        <div class="odds-lbl">${['Round 2', 'Sweet 16', 'Elite 8', 'Final Four', 'Title game', 'Win it all'].map((x) => `<span>${x}</span>`).join('')}</div>
      </div>
      ${ff}`;
  }

  // ── run flow ───────────────────────────────────────────────────────────
  function startRun(team, seed) {
    document.querySelectorAll('.toast').forEach((el) => el.remove());
    clearTimers();
    S.picked = team;
    S.tour = M.tournament(S.teams, S.meta, seed);
    S.path = M.pathOf(S.tour, team);
    S.step = 0; S.revealed = -1;
    location.hash = `team=${encodeURIComponent(team.name)}&seed=${seed}`;
    $('runMeta').textContent = `Run #${seed}`;
    show('fight');
    playFight(0);
  }

  function youSide(g) { return g.a === S.picked ? 'a' : 'b'; }
  function view(g, r) {  // a round seen from your side
    const me = youSide(g) === 'a';
    return {
      you: me ? g.a : g.b, opp: me ? g.b : g.a,
      ys: r ? (me ? r.scoreA : r.scoreB) : 0, os: r ? (me ? r.scoreB : r.scoreA) : 0,
      yp: r ? (me ? r.ptsA : r.ptsB) : 0, op: r ? (me ? r.ptsB : r.ptsA) : 0,
      ym: r ? (me ? r.moveA : r.moveB) : null, om: r ? (me ? r.moveB : r.moveA) : null,
      hp: r ? (me ? r.hpA : 1 - r.hpA) : (me ? g.exp.winProb : 1 - g.exp.winProb),
    };
  }

  function renderPath() {
    return `<div class="path" aria-label="Your run"><h2 class="sr-only" tabindex="-1" data-focus>Fight</h2>${SHORT_ROUNDS.map((nm, k) => {
      const p = S.path[k];
      const shown = p && (k < S.step || (k === S.step && S.view === 'fight'));
      let cls = '', inner = '<span class="ph"></span>';
      if (shown) {
        const v = view(p.game);
        inner = `<img src="${esc(v.opp.logo)}" alt="">`;
        if (k < S.step || S.revealed >= k) cls = p.game.winner === S.picked ? 'won' : 'lost';
        if (k === S.step && S.revealed < k) cls = 'now';
        return `<div class="step ${cls}" title="${nm}: ${esc(v.opp.name)}">${inner}<span>${nm}</span></div>`;
      }
      return `<div class="step">${inner}<span>${nm}</span></div>`;
    }).join('')}
      <div class="controls">
        <span class="lbl" id="speedLbl">Speed</span>
        <div class="speed" role="group" aria-labelledby="speedLbl">${[1, 2, 4].map((sp) => `<button type="button" data-speed="${sp}" aria-pressed="${S.speed === sp}">${sp}x</button>`).join('')}</div>
        <button type="button" class="btn small" data-action="skip-fight">Skip fight</button>
        <button type="button" class="btn small" data-action="skip-run">Skip to the end</button>
      </div></div>`;
  }

  // Range wide enough to show the whole curve even for a heavy favorite.
  function distRange(margin) { return Math.max(30, Math.ceil((Math.abs(margin) + 24) / 6) * 6); }
  function distBars(margin) {
    const R = distRange(margin), step = R / 10, bins = [];
    for (let i = -10; i <= 10; i++) {
      const c = i * step;
      const p = M.phi((c + step / 2 - margin) / M.CFG.MARGIN_SD) - M.phi((c - step / 2 - margin) / M.CFG.MARGIN_SD);
      bins.push({ c, p });
    }
    const mx = Math.max(...bins.map((b) => b.p));
    return bins.map((b) => `<div style="height:${Math.max(1, b.p / mx * 100)}%;background:${b.c > 0 ? 'var(--you)' : b.c < 0 ? 'var(--opp)' : '#8B93A3'}"></div>`).join('');
  }

  function edgeTag(e) {
    if (e >= 0.3) return '<span class="me strong">Strong edge</span>';
    if (e <= -0.3) return '<span class="me weak">Tough matchup</span>';
    return '<span class="me">Even matchup</span>';
  }

  function playFight(k) {
    clearTimers();
    S.step = k;
    const p = S.path[k], g = p.game, v = view(g);
    const you = v.you, opp = v.opp;
    const myExp = youSide(g) === 'a' ? g.exp : { pa: g.exp.pb, pb: g.exp.pa, margin: -g.exp.margin, winProb: 1 - g.exp.winProb };
    const moves = M.moveEdges(you, opp).sort((a, b) => b.edge - a.edge).slice(0, 4);
    const pWin = myExp.winProb;
    const close = M.phi((5.5 - myExp.margin) / M.CFG.MARGIN_SD) - M.phi((-5.5 - myExp.margin) / M.CFG.MARGIN_SD);
    const fight = $('fight');
    fight.style.setProperty('--you', you.color);
    fight.style.setProperty('--opp', opp.color);
    fight.innerHTML = `${renderPath()}
      <div class="arena">
        <div class="stands l" style="${standsStyle(you)}"></div><div class="stands r" style="${standsStyle(opp)}"></div>
        <div class="rail"></div><div class="floor"></div>
        <div class="board"><div class="rd" id="fRound">${esc(p.name)}, bout 1 of 10</div><div class="sc" id="fScore">0 : 0</div></div>
        ${plate(you, 'l', pWin)}${plate(opp, 'r', 1 - pWin)}
        <div class="fighter l" id="fYou">${mascot(you, 'left')}</div>
        <div class="fighter r" id="fOpp">${mascot(opp, 'right')}</div>
      </div>
      <div class="deck">
        <div class="deck-left">
          <div class="log"><p id="fLog">${esc(you.name)} vs ${esc(opp.name)}. ${esc(you.name)} wins this fight ${timesIn100(pWin)}.</p></div>
          <div class="moves">${moves.map((m) => `<div class="move${m.edge >= 0.3 ? ' tint' : ''}" data-move="${m.id}" style="${m.edge >= 0.3 ? `background:${light(you.color) ? you.color : '#FFF0B3'}` : ''}">
              <span class="mn">${esc(m.name)}</span><span class="mv">${esc(m.line)}</span>
              <span class="mr">${ordinal(m.rank)} of 365 teams</span>${edgeTag(m.edge)}</div>`).join('')}</div>
          <p class="src">Each fight is 10 bouts of 4 minutes. Every bout, the game picks a move from real stat edges. A strong move adds a little, never more than 5 points of win chance over a whole fight.</p>
        </div>
        <div class="dist">
          <h2>Every way this fight can end</h2>
          <div class="sub">Taller bar = more likely final score gap</div>
          <div class="bars" aria-hidden="true">${distBars(myExp.margin)}</div>
          <div class="axis"><span>${esc(opp.name)} by ${distRange(myExp.margin)}</span><span>Tie</span><span>${esc(you.name)} by ${distRange(myExp.margin)}</span></div>
          <div class="callouts">
            <div><b>${pct(pWin)} of 100</b><span>fights ${esc(you.name)} wins</span></div>
            <div><b>${pct(close)} of 100</b><span>decided by 5 points or less</span></div>
            <div><b>${Math.round(myExp.pa)} to ${Math.round(myExp.pb)}</b><span>average final score</span></div>
          </div>
        </div>
      </div>`;
    S.playing = { k, i: 0 };
    if (S.view === 'fight') focusScreen('fight');
    later(() => playRound(k, 0), 700 / S.speed);
  }

  function plate(t, side, p) {
    return `<div class="plate ${side}">
      <div class="plate-head"><img src="${esc(t.logo)}" alt="" loading="lazy" decoding="async"><span class="nm">${esc(t.name)}</span><span class="sd">${t.seed} seed, ${esc(t.record)}</span></div>
      <div class="hp"><div id="hp${side}" style="width:${pct(p)}%;background:${barColor(t)}"></div></div>
      <div class="hp-lbl"><span>Health = chance to win</span><b id="hpv${side}">${pct(p)}%</b></div></div>`;
  }

  function setHP(p) {
    const a = $('hpl'), b = $('hpr');
    if (!a) return;
    a.style.width = pct(p) + '%'; b.style.width = (100 - pct(p)) + '%';
    $('hpvl').textContent = pct(p) + '%'; $('hpvr').textContent = (100 - pct(p)) + '%';
  }

  function popNum(side, n) {
    const el = document.createElement('div');
    el.className = `pop ${side}`; el.textContent = '+' + n; el.setAttribute('aria-hidden', 'true');
    document.querySelector('#fight .arena').appendChild(el);
    setTimeout(() => el.remove(), 1000);
  }

  function animate(id, cls) {
    const el = $(id); if (!el) return;
    el.classList.remove('atk', 'hurt'); void el.offsetWidth; el.classList.add(cls);
  }

  function playRound(k, i) {
    const g = S.path[k].game, r = g.rounds[i], v = view(g, r);
    const label = r.ot ? `${S.path[k].name}, overtime` : `${S.path[k].name}, bout ${r.n} of 10`;
    $('fRound').textContent = label;
    $('fScore').textContent = `${v.ys} : ${v.os}`;
    setHP(v.hp);
    document.querySelectorAll('#fight .move').forEach((el) => el.classList.toggle('used', el.dataset.move === v.ym.id));
    const strong = v.ym.edge >= 0.3 ? ' Strong move.' : v.ym.edge <= -0.3 ? ' Their defense was ready.' : '';
    $('fLog').textContent = `${v.you.name} used ${v.ym.name} for ${v.yp}.${strong} ${v.opp.name} answered with ${v.om.name} for ${v.op}.`;
    if (v.yp >= v.op) { animate('fYou', 'atk'); animate('fOpp', 'hurt'); } else { animate('fOpp', 'atk'); animate('fYou', 'hurt'); }
    popNum('l', v.yp); popNum('r', v.op);
    S.playing.i = i + 1;
    if (i + 1 < g.rounds.length) later(() => playRound(k, i + 1), ROUND_MS / S.speed);
    else later(() => endFight(k), ROUND_MS / S.speed);
  }

  function endFight(k) {
    clearTimers();
    S.playing = null;
    const g = S.path[k].game, last = g.rounds[g.rounds.length - 1], v = view(g, last);
    $('fScore').textContent = `${v.ys} : ${v.os}`;
    setHP(v.hp);
    S.revealed = Math.max(S.revealed, k);
    const won = g.winner === S.picked;
    $(won ? 'fOpp' : 'fYou').classList.add('down');
    const ot = g.ot ? (g.ot === 1 ? ' in overtime' : ` in ${g.ot} overtimes`) : '';
    $('fLog').textContent = won ? `${v.you.name} wins ${v.ys} to ${v.os}${ot}.` : `${v.opp.name} wins ${v.os} to ${v.ys}${ot}.`;
    announce($('fLog').textContent);
    const isFinal = k === 5;
    if (won && isFinal) { later(() => finishRun(), 1400 / S.speed); return; }
    later(() => won ? overlayWin(k, v, ot) : overlayLoss(k, v, ot), 900 / S.speed);
  }

  function overlayWin(k, v, ot) {
    const next = S.path[k + 1];
    const nv = view(next.game);
    const nExp = youSide(next.game) === 'a' ? next.game.exp.winProb : 1 - next.game.exp.winProb;
    openOverlay(`<img src="${esc(v.you.logo)}" alt="">
      <h2 id="ovTitle">${esc(v.you.name)} wins ${v.ys} to ${v.os}${esc(ot)}</h2>
      <p>Next, in the ${inRound(k + 1)}: ${esc(nv.opp.name)} (${nv.opp.seed} seed). ${esc(v.you.name)} wins that fight ${timesIn100(nExp)}.</p>
      <div class="row"><button class="btn primary" type="button" data-action="next">Next fight</button>
      <button class="btn" type="button" data-action="see-bracket">See the bracket</button></div>
      <p class="countdown" id="cd">Next fight starts in 4 seconds</p>`);
    countdown(4, (n) => `Next fight starts in ${n} second${n === 1 ? '' : 's'}`, nextFight);
  }

  function overlayLoss(k, v, ot) {
    openOverlay(`<img src="${esc(v.opp.logo)}" alt="">
      <h2 id="ovTitle">${esc(v.you.name)} is out in the ${inRound(k)}</h2>
      <p>${esc(v.opp.name)} won ${v.os} to ${v.ys}${esc(ot)}. The rest of the bracket still plays out, so you can see who wins it all.</p>
      <div class="row"><button class="btn primary" type="button" data-action="watch-rest">Watch the rest</button>
      <button class="btn" type="button" data-action="result">Skip to the champion</button></div>
      <p class="countdown" id="cd">The rest plays out in 5 seconds</p>`);
    countdown(5, (n) => `The rest plays out in ${n} second${n === 1 ? '' : 's'}`, watchRest);
  }

  // Auto-advance, unless the player is reading another screen or starts using the dialog.
  function countdown(n, text, done) {
    const el = $('cd');
    if (S.view !== 'fight') { if (el) el.textContent = 'Choose an option to continue.'; return; }
    const tick = () => {
      n -= 1; const c = $('cd'); if (!c || c.dataset.paused) return;
      if (n <= 0) { done(); return; }
      c.textContent = text(n); later(tick, 1000);
    };
    later(tick, 1000);
  }
  function pauseCountdown() {
    const c = $('cd'); if (!c || c.dataset.paused || $('overlay').hidden) return;
    c.dataset.paused = '1'; c.textContent = 'Paused. Choose an option to continue.'; announce(c.textContent);
  }

  function nextFight() { closeOverlay(); show('fight'); playFight(S.step + 1); }

  function watchRest() {
    clearTimers(); closeOverlay(); renderBracket(); show('bracket');
    const go = () => {
      if (S.revealed >= 5) { later(finishRun, 1200); return; }
      const hadFocus = $('bracket').contains(document.activeElement);
      S.revealed += 1; renderBracket();
      if (hadFocus) focusScreen('bracket');
      later(go, 1300);
    };
    later(go, 600);
  }

  function finishRun() { clearTimers(); closeOverlay(); S.playing = null; S.revealed = 5; renderResult(); show('result'); }

  // ── overlay ────────────────────────────────────────────────────────────
  let lastFocus = null;
  function openOverlay(html) {
    lastFocus = document.activeElement;
    $('overlayCard').innerHTML = html; $('overlay').hidden = false;
    const b = $('overlayCard').querySelector('button'); if (b) b.focus();
  }
  function closeOverlay() { $('overlay').hidden = true; if (lastFocus && document.contains(lastFocus)) lastFocus.focus(); }

  // ── bracket ────────────────────────────────────────────────────────────
  function teamRow(t, score, state) {
    if (!t) return '<div class="t tbd"><span class="s"></span><span></span><span class="n">To be decided</span><span class="p"></span></div>';
    const me = t === S.picked ? ' me' : '';
    return `<div class="t ${state}${me}"><span class="s">${t.seed}</span><img src="${esc(t.logo)}" alt="" loading="lazy" decoding="async"><span class="n">${esc(t.name)}</span><span class="p">${score === null ? '' : score}</span></div>`;
  }
  function gameBox(rk, gi) {
    const g = S.tour.rounds[rk].games[gi];
    const known = rk === 0 || S.revealed >= rk - 1;
    const done = S.revealed >= rk;
    const a = known ? g.a : null, b = known ? g.b : null;
    const you = known && (g.a === S.picked || g.b === S.picked) ? ' you' : '';
    const st = (t) => !done ? '' : g.winner === t ? 'w' : 'l';
    return `<div class="g${you}">${teamRow(a, done ? g.scoreA : null, st(g.a))}${teamRow(b, done ? g.scoreB : null, st(g.b))}</div>`;
  }
  function renderBracket() {
    if (!S.tour) return;
    const b = S.meta.bracket;
    const regs = [b.semi1[0], b.semi1[1], b.semi2[0], b.semi2[1]];
    const layout = [b.topLeft, b.topRight, b.bottomLeft, b.bottomRight];
    const regionHtml = (reg) => {
      const ri = regs.indexOf(reg);
      const cols = [0, 1, 2, 3].map((rk) => {
        const per = 8 >> rk;
        const items = []; for (let j = 0; j < per; j++) items.push(gameBox(rk, ri * per + j));
        return `<div class="bk-col">${items.join('')}</div>`;
      }).join('');
      return `<div class="bk-region"><h2>${esc(reg[0] + reg.slice(1).toLowerCase())}</h2><div class="bk-cols">${cols}</div></div>`;
    };
    const champ = S.revealed >= 5 ? S.tour.champion : null;
    $('bracket').innerHTML = `<div class="bk-wrap">
      <div class="bk-head"><h1 tabindex="-1" data-focus>The bracket</h1><p>${S.revealed < 0 ? 'Results fill in as each round finishes.' : `Results through the ${inRound(Math.min(S.revealed, 5))}.`} Your school is marked in yellow.</p></div>
      <div class="bk-grid">${layout.map(regionHtml).join('')}</div>
      <div class="bk-final">
        <div><h3>Final Four: ${esc(b.semi1.map((x) => x[0] + x.slice(1).toLowerCase()).join(' vs '))}</h3>${gameBox(4, 0)}</div>
        <div class="champ-box">${champ ? `<img src="${esc(champ.logo)}" alt=""><b>${esc(champ.name)}</b><span>Champion. Beat ${esc(S.tour.rounds[5].games[0].loser.name)} ${Math.max(S.tour.rounds[5].games[0].scoreA, S.tour.rounds[5].games[0].scoreB)} to ${Math.min(S.tour.rounds[5].games[0].scoreA, S.tour.rounds[5].games[0].scoreB)} in the title game.</span>` : `<h3>Title game</h3>${gameBox(5, 0)}`}</div>
        <div><h3>Final Four: ${esc(b.semi2.map((x) => x[0] + x.slice(1).toLowerCase()).join(' vs '))}</h3>${gameBox(4, 1)}</div>
      </div>
      ${S.view === 'bracket' && S.playing === null && $('overlay').hidden && S.revealed < 5 && S.path[S.step] && S.path[S.step].game.winner === S.picked && S.revealed >= S.step
        ? '<div><button class="btn primary" type="button" data-action="next">Next fight</button></div>' : ''}
    </div>`;
  }

  // ── result ─────────────────────────────────────────────────────────────
  function renderResult() {
    const t = S.picked, champ = S.tour.champion;
    const lastStep = S.path[S.path.length - 1];
    const wonIt = champ === t;
    const out = wonIt ? null : lastStep;
    const lead = wonIt
      ? `${esc(t.name)} won all six fights. The numbers gave that ${(S.odds.get(t)[5] * 100).toFixed(1)}% before the run started.`
      : `${esc(t.name)} lost in the ${inRound(out.round)} to ${esc(view(out.game).opp.name)}. Before the run, the numbers gave ${esc(champ.name)} a ${(S.odds.get(champ)[5] * 100).toFixed(1)}% chance to win the title.`;
    const title = wonIt ? `${esc(t.name)} wins the title` : `${esc(champ.name)} wins the title`;
    $('result').innerHTML = `<div class="res">
      <div class="res-stage"><div class="stands" style="${standsStyle(champ)};position:absolute;left:0;top:0;background-size:34px 30px"></div>
        <svg class="crown" viewBox="0 0 100 60" aria-hidden="true"><path d="M8 52 L4 12 L28 32 L50 4 L72 32 L96 12 L92 52 Z" fill="#FFCB05" stroke="#14203A" stroke-width="5" stroke-linejoin="round"/></svg>
        ${mascot(champ, 'left')}</div>
      <div>
        <h1 tabindex="-1" data-focus>${title}</h1>
        <p class="lead">${lead}</p>
        <ol class="runlist">${S.path.map((p) => {
          const v = view(p.game, p.game.rounds[p.game.rounds.length - 1]);
          const w = p.game.winner === t;
          return `<li><span class="rn">${esc(p.name)}</span><img src="${esc(v.opp.logo)}" alt=""><span>vs ${esc(v.opp.name)} (${v.opp.seed})</span><span class="sc ${w ? 'w' : 'l'}">${w ? 'Won' : 'Lost'} ${v.ys}-${v.os}</span></li>`;
        }).join('')}</ol>
        <div class="row">
          <button class="btn primary" type="button" data-action="again">Run ${esc(t.name)} again</button>
          <button class="btn" type="button" data-action="home">Pick another school</button>
          <button class="btn" type="button" data-action="see-bracket">See the full bracket</button>
          <button class="btn" type="button" data-action="copy">Copy link to this run</button>
        </div>
      </div></div>`;
  }

  // ── events ─────────────────────────────────────────────────────────────
  function newSeed() { return (Math.random() * 0xFFFFFFFF) >>> 0; }

  document.addEventListener('click', (e) => {
    const tb = e.target.closest('.team-btn');
    if (tb) {
      const t = S.teams.find((x) => x.name === tb.dataset.team);
      if (t !== S.picked) S.pendingSeed = null;
      S.picked = t; renderPick();
      const again = [...document.querySelectorAll('.team-btn')].find((b) => b.dataset.team === t.name);
      if (again) again.focus();
      announce(`${t.name} picked. ${t.seed} seed. Start button is in the panel on the right.`);
      return;
    }
    const sp = e.target.closest('[data-speed]');
    if (sp) { S.speed = Number(sp.dataset.speed); document.querySelectorAll('[data-speed]').forEach((b) => b.setAttribute('aria-pressed', String(b === sp))); return; }
    const tab = e.target.closest('.tab');
    if (tab) {
      if (tab.dataset.view === 'bracket') { renderBracket(); show('bracket'); }
      else if (S.revealed >= 5) { renderResult(); show('result'); }  // run is over: no frozen fight
      else if (!S.playing && S.path[S.step] && S.path[S.step].game.winner !== S.picked && S.revealed >= S.step) {
        toast('Your school is out. The rest of the bracket is playing out.', 3000); renderBracket(); show('bracket');
      }
      else {
        show('fight');
        const cur = S.path[S.step];
        if (!S.playing && S.revealed < S.step) playFight(S.step);
        else if (!S.playing && cur && cur.game.winner === S.picked && S.step < 5 && S.revealed < 5) nextFight();
      }
      return;
    }
    const act = e.target.closest('[data-action]');
    if (!act) return;
    switch (act.dataset.action) {
      case 'start': startRun(S.picked, S.pendingSeed || newSeed()); S.pendingSeed = null; break;
      case 'again': startRun(S.picked, newSeed()); break;
      case 'home': clearTimers(); closeOverlay(); S.tour = null; S.pendingSeed = null; $('runMeta').textContent = ''; history.replaceState(null, '', location.pathname); renderPick(); show('pick'); break;
      case 'next': nextFight(); break;
      case 'see-bracket': clearTimers(); closeOverlay(); renderBracket(); show('bracket'); break;
      case 'watch-rest': watchRest(); break;
      case 'result': finishRun(); break;
      case 'skip-fight': if (S.playing) { endFight(S.step); } break;
      case 'skip-run': finishRun(); break;
      case 'copy':
        (navigator.clipboard ? navigator.clipboard.writeText(location.href) : Promise.reject())
          .then(() => toast('Link copied. It replays this exact run.'), () => toast('Copy failed. The link is in the address bar.'));
        break;
    }
  });
  document.addEventListener('keydown', (e) => {
    if (!$('overlay').hidden && e.key === 'Tab') {
      const items = [...$('overlayCard').querySelectorAll('button')];
      if (items.length) {
        const i = items.indexOf(document.activeElement);
        e.preventDefault();
        items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus();
      }
      pauseCountdown();
      return;
    }
    if (!$('overlay').hidden && e.key !== 'Escape') pauseCountdown();
    if (e.key === 'Escape' && !$('overlay').hidden) {
      const b = $('overlayCard').querySelector('[data-action="see-bracket"], [data-action="watch-rest"]');
      if (b) b.click();
    }
  });

  $('overlayCard').addEventListener('pointerdown', pauseCountdown);

  // ── boot ───────────────────────────────────────────────────────────────
  fetch('data/arena.json').then((r) => r.json()).then((data) => {
    S.teams = data.teams; S.meta = data._meta;
    S.odds = M.advanceOdds(S.teams, S.meta);
    const h = new URLSearchParams(location.hash.slice(1));
    const t = h.get('team') && S.teams.find((x) => x.name === h.get('team'));
    if (t) { S.picked = t; const sd = Number(h.get('seed')); if (Number.isFinite(sd) && sd > 0) S.pendingSeed = sd >>> 0; }
    renderPick();
    show('pick');
    if (!t && h.get('seed')) toast('Old bracket links no longer replay. Pick a school to start a new run.', 6000);
  }).catch(() => {
    $('pickPanel').innerHTML = '<p class="empty">The team data did not load. Refresh the page to try again.</p>';
  });

  window.__arena = S;  // for browser checks
})();
