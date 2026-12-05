"""Build data/arena.json: real stats, colors and logos for every bracket team.

Sources (download first, pass the folder as argv[1]):
  torvik/daily/2026_team_results_daily.csv  Torvik day-by-day ratings (bundle zip)
  torvik/ff.csv                              Torvik four-factor + shooting stats, full season
  torvik/2026_super_sked.json                Torvik game list (First Four results)
  espn/teams.json                            ESPN team list (colors, logo ids)
Ratings are taken from Selection Sunday so the game never sees tournament results.
"""
import csv, json, sys, urllib.request, os

SRC = sys.argv[1]
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RATING_DATE = "20260315"  # Selection Sunday 2026

# bracket name -> (Torvik name, ESPN location)
FIX = {
    "N. Iowa": ("Northern Iowa", "Northern Iowa"), "S. Florida": ("South Florida", "South Florida"),
    "UConn": ("Connecticut", "UConn"), "Long Island": ("LIU", "Long Island University"),
    "Miami": ("Miami FL", "Miami"), "N. Carolina": ("North Carolina", "North Carolina"),
    "Hawai'i": ("Hawaii", "Hawai'i"), "Ohio State": ("Ohio St.", "Ohio State"),
    "CA Baptist": ("Cal Baptist", "California Baptist"), "Michigan St": ("Michigan St.", "Michigan State"),
    "N Dakota St": ("North Dakota St.", "North Dakota State"), "Utah State": ("Utah St.", "Utah State"),
    "Kennesaw St": ("Kennesaw St.", "Kennesaw State"), "Queens": ("Queens", "Queens University"),
    "McNeese": ("McNeese St.", "McNeese"), "Penn": ("Penn", "Pennsylvania"),
    "Wright St": ("Wright St.", "Wright State"), "Iowa State": ("Iowa St.", "Iowa State"),
    "Tennessee St": ("Tennessee St.", "Tennessee State"),
}
# First Four slots -> both teams (Torvik, ESPN, display)
FIRST_FOUR = {
    "TEX/NCSU": [("Texas", "Texas", "Texas"), ("N.C. State", "NC State", "NC State")],
    "PV/LEH": [("Prairie View A&M", "Prairie View A&M", "Prairie View"), ("Lehigh", "Lehigh", "Lehigh")],
    "UMBC/HOW": [("UMBC", "UMBC", "UMBC"), ("Howard", "Howard", "Howard")],
    "M-OH/SMU": [("Miami OH", "Miami (OH)", "Miami (OH)"), ("SMU", "SMU", "SMU")],
}

daily = {}
with open(f"{SRC}/torvik/daily/2026_team_results_daily.csv") as f:
    for r in csv.DictReader(f):
        if r["date"] == RATING_DATE:
            daily[r["team"]] = r
assert len(daily) > 300, f"only {len(daily)} teams on {RATING_DATE}"
avg_oe = sum(float(r["adjoe"]) for r in daily.values()) / len(daily)
avg_t = sum(float(r["adjt"]) for r in daily.values()) / len(daily)

ff = {}
with open(f"{SRC}/torvik/ff.csv") as f:
    rows = list(csv.reader(f))
hdr = rows[0]
def col(name, nth=0):
    idx = [i for i, h in enumerate(hdr) if h == name]
    return idx[nth]
C = {"efg": col("eFG%"), "efg_d": col("eFG% Def"), "to": col("TO%"), "to_d": col("TO% Def."),
     "or": col("OR%"), "dr": col("DR%"), "ftr": col("FTR"), "p2": col("2p%"), "p2_d": col("2p%D"),
     "p3": col("3P%"), "p3_d": col("3pD%"), "ft": col("ft%")}
ff_rank = {}
for r in rows[1:]:
    ff[r[0]] = {k: float(r[i]) for k, i in C.items()}
    ff_rank[r[0]] = {k: int(r[i + 1]) for k, i in C.items()}  # Torvik's own rank column sits right after each stat

def pct_rank(key, higher_better=True):
    vals = sorted(v[key] for v in ff.values())
    n = len(vals)
    def f(x):
        below = sum(1 for v in vals if v < x)
        p = below / (n - 1)
        return round(p if higher_better else 1 - p, 3)
    return f
# dr in this file is the opponent's offensive rebound rate, so lower is better (Torvik ranks 22.4% as 1st).
LOWER_BETTER = {"efg_d", "to", "p2_d", "p3_d", "dr"}
RANKERS = {k: pct_rank(k, k not in LOWER_BETTER) for k in C}
espn = {t["team"]["location"]: t["team"] for t in
        json.load(open(f"{SRC}/espn/teams.json"))["sports"][0]["leagues"][0]["teams"]}

sked = json.load(open(f"{SRC}/torvik/2026_super_sked.json"))
def first_four_winner(a, b):
    games = [g for g in sked if {g[8], g[14]} == {a, b} and g[1].startswith("3/")]
    assert len(games) == 1, (a, b, len(games))
    win = games[0][24].split(",")[0]
    return win, games[0][24]

def team_record(tv_name, es_loc, display, seed, region, slot, extra=None):
    d, s, e = daily[tv_name], ff[tv_name], espn[es_loc]
    logo_path = f"assets/logos/{e['id']}.png"
    full = os.path.join(REPO, logo_path)
    if not os.path.exists(full):
        urllib.request.urlretrieve(f"https://a.espncdn.com/i/teamlogos/ncaa/500/{e['id']}.png", full)
    out = {
        "name": display, "seed": seed, "region": region, "slot": slot,
        "mascot": e.get("name", ""), "logo": logo_path,
        "color": "#" + (e.get("color") or "333333"), "alt": "#" + (e.get("alternateColor") or "ffffff"),
        "record": d["record"], "adjoe": round(float(d["adjoe"]), 2), "adjde": round(float(d["adjde"]), 2),
        "tempo": round(float(d["adjt"]), 2), "torvik_rank": int(d["rank"]),
        "stats": s, "pct": {k: RANKERS[k](s[k]) for k in C}, "rank": ff_rank[tv_name],
    }
    if extra: out.update(extra)
    return out

def with_injury(rec, src_team):
    """Carry the owner's March injury adjustment (points of efficiency margin per 100 trips)."""
    if src_team.get("injury_delta"):
        rec["injury_delta"] = src_team["injury_delta"]
        rec["injury_note"] = src_team.get("injury_note", "")
    return rec

src = json.load(open(os.path.join(REPO, "data/teams.json")))
teams, first_four = [], []
for region, lst in src["regions"].items():
    for slot, t in enumerate(lst):
        n = t["name"]
        if n in FIRST_FOUR:
            (a_tv, a_es, a_disp), (b_tv, b_es, b_disp) = FIRST_FOUR[n]
            win, line = first_four_winner(a_tv, b_tv)
            w = FIRST_FOUR[n][0] if win == a_tv else FIRST_FOUR[n][1]
            first_four.append({"region": region, "seed": t["seed"], "teams": [a_disp, b_disp], "result": line})
            teams.append(with_injury(team_record(w[0], w[1], w[2], t["seed"], region, slot, {"first_four": line}), t))
        else:
            tv, es = FIX.get(n, (n, n))
            teams.append(with_injury(team_record(tv, es, n, t["seed"], region, slot), t))

out = {
    "_meta": {
        "ratings": f"Bart Torvik adjusted efficiency and tempo as of {RATING_DATE} (Selection Sunday)",
        "shooting": "Bart Torvik four factors and shooting splits, full 2025-26 season (move names only)",
        "logos_colors": "ESPN team list",
        "injuries": "Owner's March 16, 2026 injury list (data/teams.json), applied as efficiency-margin points",
        "avg_oe": round(avg_oe, 3), "avg_tempo": round(avg_t, 3),
        "bracket": src["bracket"],
    },
    "first_four": first_four,
    "teams": teams,
}
json.dump(out, open(os.path.join(REPO, "data/arena.json"), "w"), indent=1)
ok = sum(1 for t in teams if os.path.exists(os.path.join(REPO, t["logo"])) and t["adjoe"] and t["stats"])
print(f"{ok} of {len(teams)} teams have a logo and all stats; First Four: {[f['result'] for f in first_four]}")
