#!/usr/bin/env python3
"""Naive GEX levels from CBOE's free delayed options chain.

Naive assumption: dealers are long calls and short puts, so
  call GEX = +gamma * OI * 100 * S^2 * 0.01
  put  GEX = -gamma * OI * 100 * S^2 * 0.01
(dollars of delta dealers must hedge per 1% move in the underlying).

Outputs, in index terms (the Pine indicator converts to futures prices):
  Call Wall  - strike with the largest positive net GEX
  Put Wall   - strike with the largest negative net GEX
  Gamma Flip - zone(s) where the total GEX profile changes sign
  +/- nodes  - next-largest positive / negative strikes

Usage:
  python3 gex_levels.py NDX                 # fetch from CBOE, write levels/NDX.json + update the .pine file
  python3 gex_levels.py NDX --file chain.json
"""
import argparse
import datetime as dt
import json
import math
import re
import sys
import urllib.request
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
PINE_FILES = [HERE / "gex_levels.pine", HERE / "order_flow.pine"]
try:
    from zoneinfo import ZoneInfo
    ET = ZoneInfo("America/New_York")
except Exception:  # no tz database
    ET = None


def now_et():
    """Naive datetime in New York time (expiries and the Pine side both use ET)."""
    return dt.datetime.now(ET).replace(tzinfo=None) if ET else dt.datetime.utcnow() - dt.timedelta(hours=5)

# underlying -> CBOE feed symbol (indices are prefixed with "_")
CBOE_SYMBOL = {"NDX": "_NDX", "SPX": "_SPX", "QQQ": "QQQ", "SPY": "SPY", "RUT": "_RUT"}
OPT_RE = re.compile(r"^([A-Z]+)(\d{6})([CP])(\d{8})$")


def fetch_chain(underlying):
    sym = CBOE_SYMBOL.get(underlying, underlying)
    url = f"https://cdn-api.cboe.com/api/global/delayed_quotes/options/{sym}.json"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (gex-levels)"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def _alpaca_get(url, params):
    """GET one Alpaca endpoint, following next_page_token. Yields each page.
    Key ID comes from ALPACA_KEY_ID; the secret header (APCA-API-SECRET-KEY) is
    read from ALPACA_SECRET_KEY if set, otherwise it is injected by the cloud proxy."""
    import os
    import urllib.parse
    headers = {"APCA-API-KEY-ID": os.environ["ALPACA_KEY_ID"], "Accept": "application/json"}
    if os.environ.get("ALPACA_SECRET_KEY"):
        headers["APCA-API-SECRET-KEY"] = os.environ["ALPACA_SECRET_KEY"]
    params = dict(params)
    while True:
        req = urllib.request.Request(url + "?" + urllib.parse.urlencode(params), headers=headers)
        with urllib.request.urlopen(req, timeout=60) as r:
            page = json.load(r)
        yield page
        if not page.get("next_page_token"):
            return
        params["page_token"] = page["next_page_token"]


def fetch_alpaca_chain(underlying, max_dte=90, range_pct=0.12):
    """Build a CBOE-shaped chain from Alpaca: open interest from the contracts
    endpoint, gamma + IV from the (free, indicative) options snapshots."""
    now = now_et().date()
    snap = next(_alpaca_get(f"https://data.alpaca.markets/v2/stocks/{underlying}/snapshot", {"feed": "iex"}))
    spot = float((snap.get("latestTrade") or {}).get("p") or snap["dailyBar"]["c"])
    window = {
        "expiration_date_gte": now.isoformat(),
        "expiration_date_lte": (now + dt.timedelta(days=max_dte)).isoformat(),
        "strike_price_gte": f"{spot * (1 - range_pct):.2f}",
        "strike_price_lte": f"{spot * (1 + range_pct):.2f}",
    }
    oi, oi_date = {}, None
    for page in _alpaca_get("https://paper-api.alpaca.markets/v2/options/contracts",
                            {"underlying_symbols": underlying, "status": "active", "limit": 10000, **window}):
        for c in page.get("option_contracts", []):
            if c.get("open_interest"):
                oi[c["symbol"]] = float(c["open_interest"])
                oi_date = max(oi_date or "", c.get("open_interest_date") or "")
    options = []
    for page in _alpaca_get(f"https://data.alpaca.markets/v1beta1/options/snapshots/{underlying}",
                            {"feed": "indicative", "limit": 1000, **window}):
        for sym, s in (page.get("snapshots") or {}).items():
            g = s.get("greeks") or {}
            if sym in oi and g.get("gamma") is not None:
                options.append({"option": sym, "open_interest": oi[sym],
                                "gamma": g["gamma"], "iv": s.get("impliedVolatility") or 0})
    stamp = now_et().strftime("%Y-%m-%d %H:%M") + (f" (OI {oi_date})" if oi_date else "")
    return {"timestamp": stamp, "data": {"current_price": spot, "options": options}}


def parse_contracts(chain, now, max_dte):
    data = chain["data"]
    spot = float(data.get("current_price") or data.get("close"))
    out = []
    for o in data["options"]:
        m = OPT_RE.match(o.get("option", ""))
        if not m:
            continue
        _, ymd, cp, k = m.groups()
        expiry = dt.datetime.strptime(ymd, "%y%m%d").replace(hour=16)  # 4pm ET close
        t_years = (expiry - now).total_seconds() / (365 * 86400)
        if t_years < 0 or t_years * 365 > max_dte:
            continue
        oi = float(o.get("open_interest") or 0)
        if oi <= 0:
            continue
        out.append({
            "strike": int(k) / 1000.0,
            "sign": 1.0 if cp == "C" else -1.0,
            "oi": oi,
            "gamma": float(o.get("gamma") or 0),
            "iv": float(o.get("iv") or 0),
            "t": max(t_years, 1.0 / (365 * 24)),  # floor at 1 hour for 0DTE
        })
    return spot, out


def bs_gamma(s, k, t, iv):
    if iv <= 0 or s <= 0:
        return 0.0
    d1 = (math.log(s / k) + 0.5 * iv * iv * t) / (iv * math.sqrt(t))
    return math.exp(-0.5 * d1 * d1) / (math.sqrt(2 * math.pi) * s * iv * math.sqrt(t))


def gex_by_strike(spot, contracts):
    by = defaultdict(float)
    for c in contracts:
        by[c["strike"]] += c["sign"] * c["gamma"] * c["oi"] * 100 * spot * spot * 0.01
    return by


def gex_profile(spot, contracts, pct, steps):
    """Total naive GEX re-computed (Black-Scholes gamma) at hypothetical spot prices."""
    usable = [c for c in contracts if c["iv"] > 0]
    lo, hi = spot * (1 - pct), spot * (1 + pct)
    grid = [lo + (hi - lo) * i / steps for i in range(steps + 1)]
    return [(x, sum(c["sign"] * bs_gamma(x, c["strike"], c["t"], c["iv"]) * c["oi"] * 100 * x * x * 0.01
                    for c in usable)) for x in grid]


def flip_zones(profile):
    zones = []
    for (x0, g0), (x1, g1) in zip(profile, profile[1:]):
        if g0 == 0 or (g0 < 0) == (g1 < 0):
            continue
        x = x0 + (x1 - x0) * (-g0) / (g1 - g0)  # linear interpolation of the zero
        zones.append({"level": round(x, 2), "lo": round(x0, 2), "hi": round(x1, 2),
                      "positive_above": g1 > 0})
    return zones


def compute(underlying, chain, now=None, max_dte=90, range_pct=0.08, nodes=5, steps=160):
    now = now or now_et()
    spot, contracts = parse_contracts(chain, now, max_dte)
    if not contracts:
        raise SystemExit("no usable contracts in chain")
    by = gex_by_strike(spot, contracts)
    near = {k: v for k, v in by.items() if abs(k - spot) <= spot * range_pct}
    pos = sorted(((k, v) for k, v in near.items() if v > 0), key=lambda kv: -kv[1])
    neg = sorted(((k, v) for k, v in near.items() if v < 0), key=lambda kv: kv[1])
    profile = gex_profile(spot, contracts, range_pct, steps)
    return {
        "underlying": underlying,
        "spot": round(spot, 2),
        "asof": chain.get("timestamp") or now.strftime("%Y-%m-%d %H:%M:%S"),
        "generated": now.strftime("%Y-%m-%d %H:%M"),
        "net_gex_bn": round(sum(by.values()) / 1e9, 3),
        "call_wall": {"strike": pos[0][0], "gex_bn": round(pos[0][1] / 1e9, 3)} if pos else None,
        "put_wall": {"strike": neg[0][0], "gex_bn": round(neg[0][1] / 1e9, 3)} if neg else None,
        "pos_nodes": [{"strike": k, "gex_bn": round(v / 1e9, 3)} for k, v in pos[1:nodes + 1]],
        "neg_nodes": [{"strike": k, "gex_bn": round(v / 1e9, 3)} for k, v in neg[1:nodes + 1]],
        "flips": flip_zones(profile),
    }


def to_pine_string(lv):
    """Compact '|'-separated string the Pine indicator parses."""
    f = lambda x: f"{x:g}"
    parts = [f"asof={lv['asof']}", f"spot={f(lv['spot'])}", f"net={f(lv['net_gex_bn'])}"]
    if lv["call_wall"]:
        parts.append(f"CW,{f(lv['call_wall']['strike'])},{f(lv['call_wall']['gex_bn'])}")
    if lv["put_wall"]:
        parts.append(f"PW,{f(lv['put_wall']['strike'])},{f(lv['put_wall']['gex_bn'])}")
    for z in lv["flips"]:
        parts.append(f"FLIP,{f(z['level'])},{f(z['lo'])},{f(z['hi'])},{'up' if z['positive_above'] else 'down'}")
    for n in lv["pos_nodes"]:
        parts.append(f"POS,{f(n['strike'])},{f(n['gex_bn'])}")
    for n in lv["neg_nodes"]:
        parts.append(f"NEG,{f(n['strike'])},{f(n['gex_bn'])}")
    return "|".join(parts)


HIST_RE = r'^var array<string> HIST_{u} = array\.from\((.*)\)$'


def read_history(underlying, text):
    """Entries ('asof=...|...') stored in a Pine file's HIST_<U> line, keyed by asof date."""
    m = re.search(HIST_RE.format(u=underlying), text, re.M)
    if not m:
        return None
    chunks = json.loads("[" + m.group(1) + "]")
    out = {}
    for chunk in chunks:
        for e in chunk.split("#"):
            if e.startswith("asof="):
                out[e[5:15]] = e
    return out


def history_line(underlying, entries):
    """One string per month keeps each literal well under Pine's string limits."""
    months = {}
    for day in sorted(entries):
        months.setdefault(day[:7], []).append(entries[day])
    chunks = ["#".join(v) for _, v in sorted(months.items())] or [""]
    return f"var array<string> HIST_{underlying} = array.from(" + ", ".join(json.dumps(c) for c in chunks) + ")"


def update_pine(underlying, data_string, pine_files=PINE_FILES, history_from=None):
    """Merge history from every source (never drops a day), add today's entry
    (one per date, latest run wins) and rewrite HIST_<U> in every Pine file."""
    entries = {}
    sources = [Path(history_from)] if history_from else []
    for src in sources + list(pine_files):
        h = read_history(underlying, src.read_text())
        if h is None:
            if src in sources:
                raise SystemExit(f"HIST_{underlying} not found in {src}; refusing to overwrite history")
            raise SystemExit(f"HIST_{underlying} line not found in {src}")
        for day, e in h.items():
            if day not in entries or e > entries[day]:
                entries[day] = e
    entries[data_string[5:15]] = data_string
    line = history_line(underlying, entries)
    pattern = re.compile(HIST_RE.format(u=underlying), re.M)
    for pine_file in pine_files:
        pine_file.write_text(pattern.sub(lambda m: line, pine_file.read_text()))
    hist_dir = HERE / "levels"
    hist_dir.mkdir(exist_ok=True)
    (hist_dir / f"history_{underlying}.txt").write_text("\n".join(entries[d] for d in sorted(entries)) + "\n")
    return len(entries)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("underlyings", nargs="*", default=["NDX"], help="one or more, e.g. QQQ SPY IWM DIA GLD")
    ap.add_argument("--file", help="read chain JSON from a file instead of fetching (single underlying)")
    ap.add_argument("--source", choices=["cboe", "alpaca"], default="cboe",
                    help="cboe (free, blocked from cloud IPs) or alpaca (needs ALPACA_KEY_ID)")
    ap.add_argument("--max-dte", type=int, default=90)
    ap.add_argument("--range", type=float, default=0.08, help="strike/profile range around spot (fraction)")
    ap.add_argument("--nodes", type=int, default=5)
    ap.add_argument("--no-pine", action="store_true", help="don't rewrite the .pine files")
    ap.add_argument("--history-from", help="a Pine file (e.g. the live TradingView source) whose HIST_* history is merged in first")
    a = ap.parse_args()

    failed = []
    for u in [x.upper() for x in a.underlyings]:
        try:
            if a.file:
                chain = json.loads(Path(a.file).read_text())
            elif a.source == "alpaca":
                chain = fetch_alpaca_chain(u, max_dte=a.max_dte, range_pct=a.range * 1.5)
            else:
                chain = fetch_chain(u)
            lv = compute(u, chain, max_dte=a.max_dte, range_pct=a.range, nodes=a.nodes)
        except Exception as e:  # one bad underlying must not block the others
            print(f"{u}: FAILED {type(e).__name__}: {e}", file=sys.stderr)
            failed.append(u)
            continue
        s = to_pine_string(lv)
        (HERE / "levels").mkdir(exist_ok=True)
        (HERE / "levels" / f"{u}.json").write_text(json.dumps(lv, indent=2) + "\n")
        n = None if a.no_pine else update_pine(u, s, history_from=a.history_from)
        cw = lv["call_wall"]["strike"] if lv["call_wall"] else None
        pw = lv["put_wall"]["strike"] if lv["put_wall"] else None
        fl = lv["flips"][0]["level"] if lv["flips"] else None
        print(f"{u}: spot {lv['spot']} net {lv['net_gex_bn']}B CW {cw} PW {pw} flip {fl} | history {n} day(s)")
    if failed:
        sys.exit(f"failed: {' '.join(failed)}")


if __name__ == "__main__":
    main()
