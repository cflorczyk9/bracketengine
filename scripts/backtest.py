"""Back-test the fight formula on every 2025-26 D1 game, using only ratings from before each game.

argv[1] = folder holding torvik/daily/2026_team_results_daily.csv and torvik/2026_super_sked.json
Prints a calibration table (predicted win chance vs how often that side really won)
and the real spread of margins around the prediction (the model assumes 11 points).
"""
import csv, json, math, sys, bisect, statistics
from collections import defaultdict

SRC = sys.argv[1]
SD, HOME = 11.0, 3.0   # margin spread; home-court points (neutral sites get 0)
phi = lambda z: 0.5 * (1 + math.erf(z / math.sqrt(2)))

by_date = defaultdict(dict)
with open(f"{SRC}/torvik/daily/2026_team_results_daily.csv") as f:
    for r in csv.DictReader(f):
        by_date[r["date"]][r["team"]] = (float(r["adjoe"]), float(r["adjde"]), float(r["adjt"]))
dates = sorted(by_date)
avg = {d: (statistics.mean(v[0] for v in by_date[d].values()), statistics.mean(v[2] for v in by_date[d].values())) for d in dates}

def day_before(mdy):
    m, d, y = mdy.split("/")
    key = f"20{y}{int(m):02d}{int(d):02d}"
    i = bisect.bisect_left(dates, key) - 1
    return dates[i] if i >= 0 else None

rows, tourney = [], []
for g in json.load(open(f"{SRC}/torvik/2026_super_sked.json")):
    try:
        a, b, res, desc = g[8], g[14], g[24], g[3]
        win, score = res.rsplit(", ", 1)
        hi, lo = map(int, score.split("-"))
    except Exception:
        continue
    d = day_before(g[1])
    if not d or d < "20251201":            # skip November, when ratings are mostly preseason guesses
        continue
    R = by_date[d]
    if a not in R or b not in R:
        continue
    (oa, da, ta), (ob, db, tb) = R[a], R[b]
    aoe, at = avg[d]
    poss = ta * tb / at
    margin = (oa * db - ob * da) / aoe * poss / 100   # a minus b
    if " at " in desc:
        margin -= HOME                                  # b (listed second) is at home
    actual = (hi - lo) if win == a else (lo - hi)
    p = phi(margin / SD)
    rows.append((p, actual > 0, actual - margin))
    m, dd, y = g[1].split("/")
    if (int(m) == 3 and int(dd) >= 19) or int(m) == 4:
        tourney.append((p, actual > 0))

print(f"Games tested: {len(rows)} (Dec 1 to April, ratings from the day before each game)")
print(f"Real spread of margins around the prediction: {statistics.pstdev(r[2] for r in rows):.1f} points (model uses {SD:.0f})")
print("\nPredicted chance (favorite)   Games   Favorite really won")
bins = [(0.5, 0.6), (0.6, 0.7), (0.7, 0.8), (0.8, 0.9), (0.9, 0.97), (0.97, 1.01)]
for lo, hi in bins:
    sel = [(max(p, 1 - p), won if p >= 0.5 else not won) for p, won, _ in rows if lo <= max(p, 1 - p) < hi]
    if sel:
        print(f"  {lo*100:3.0f} to {min(hi,1)*100:3.0f}%            {len(sel):6d}   {100*sum(w for _, w in sel)/len(sel):5.1f}%   (predicted avg {100*statistics.mean(p for p, _ in sel):.1f}%)")
brier = statistics.mean((p - won) ** 2 for p, won, _ in rows)
print(f"\nBrier score {brier:.3f} (lower is better; always guessing 50% scores 0.250)")
if tourney:
    fav = sum((won if p >= .5 else not won) for p, won in tourney)
    print(f"Postseason games, March 19 on (NCAA, NIT and others): favorite won {fav} of {len(tourney)}, model expected {sum(max(p,1-p) for p,_ in tourney):.1f}")
