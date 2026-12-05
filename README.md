# Bracket Arena

Pick one of the 64 schools in the 2026 bracket. Its logo becomes a fighter, and the game plays its run to the title. Real team stats decide every fight.

## How a fight is decided

1. Possessions = both teams' tempo multiplied, divided by the national average tempo.
2. Each team's expected points = its offense x the opponent's defense / national average, per 100 possessions.
3. Win chance = the normal curve's area above zero for that expected margin, with an 11-point spread.
4. A fight is 10 rounds of 4 minutes. Each round's points are drawn from that model.
5. Each round, each team uses a move built from a real stat edge. Moves can move a fight's win chance by 5 points at most.

Ratings are Bart Torvik's as of Selection Sunday (March 15, 2026), so the game never sees tournament results.

Injuries: 12 teams carry the March 16, 2026 injury list from `data/teams.json` (for example Duke -3.5). Half of each team's injury points come off its offense and half go onto its defense. The pick screen shows the note.

`data/teams.json` also sets the bracket: seeds, regions and slot order.

## Run it

- `python3 -m http.server` in this folder, then open http://localhost:8000
- Tests: `node --test tests/*.test.js`
- Rebuild the team data: `python3 scripts/build_arena_data.py <folder with the Torvik and ESPN downloads>` (sources are listed at the top of the script)
- Back-test on last season's games: `python3 scripts/backtest.py <same folder>`
