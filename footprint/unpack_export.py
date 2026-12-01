#!/usr/bin/env python3
"""Turn TradingView "Export chart data" CSVs (chart with the Footprint Recorder
indicator) into compressed daily footprint files for training.

For each trading day (US/Eastern calendar date of the candle) it writes:
  <SYMBOL>_<YYYY-MM-DD>_<TF>_bars.csv.gz  one row per candle:
      time_utc, time_et, open, high, low, close, volume, buy, sell, delta,
      poc, vah, val, rows, rows_dropped, buy_imb_rows, sell_imb_rows
  <SYMBOL>_<YYYY-MM-DD>_<TF>_rows.csv.gz  one row per candle per price level:
      time_utc, price (bottom of the row), row_size, buy, sell, delta

Re-running with overlapping exports is safe: candles are merged by timestamp and
the newest export wins, so weekly exports can overlap.

Usage:
  python3 unpack_export.py EXPORT.csv [EXPORT2.csv ...] --out DIR [--symbol NQ] [--tf 1m]
"""
import argparse
import csv
import datetime as dt
import gzip
import io
import sys
from pathlib import Path

try:
    from zoneinfo import ZoneInfo
    ET = ZoneInfo("America/New_York")
except Exception:  # no tz database: fall back to a fixed -5h offset
    ET = dt.timezone(dt.timedelta(hours=-5))

PACK = 100000
BAR_COLS = ["time_utc", "time_et", "open", "high", "low", "close", "volume", "buy", "sell", "delta",
            "poc", "vah", "val", "rows", "rows_dropped", "buy_imb_rows", "sell_imb_rows"]
ROW_COLS = ["time_utc", "price", "row_size", "buy", "sell", "delta"]   # row_size > base size = merged rows (tall candle)
SRC = {"volume": "fp_volume", "buy": "fp_buy", "sell": "fp_sell", "delta": "fp_delta", "poc": "fp_poc",
       "vah": "fp_vah", "val": "fp_val", "rows": "fp_rows", "rows_dropped": "fp_rows_dropped",
       "buy_imb_rows": "fp_buy_imb_rows", "sell_imb_rows": "fp_sell_imb_rows"}


def num(s):
    s = (s or "").strip()
    if s == "" or s.lower() in ("nan", "na", "null"):
        return None
    return float(s)


def parse_time(s):
    s = s.strip()
    try:
        return dt.datetime.fromtimestamp(float(s), dt.timezone.utc)      # UNIX seconds export
    except ValueError:
        t = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))           # ISO export
        return t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)


def snap(x, step):
    return round(round(x / step) * step, 6)


def read_export(path):
    """Yield (time_utc, bar_dict, rows_list) for every candle that has footprint data."""
    with open(path, newline="", encoding="utf-8-sig") as f:
        rd = csv.reader(f)
        header = [h.strip() for h in next(rd)]
        idx = {}
        for i, h in enumerate(header):
            idx.setdefault(h, i)          # first occurrence wins if a title repeats
        need = ["time", "fp_base", "fp_row_size", "fp_buy", "r00"]
        missing = [n for n in need if n not in idx]
        if missing:
            raise SystemExit(f"{path}: missing columns {missing}. Is the Footprint Recorder on the chart you exported?")
        rcols = sorted((h for h in idx if len(h) == 3 and h[0] == "r" and h[1:].isdigit()), key=lambda h: int(h[1:]))
        for rec in rd:
            if not rec:
                continue
            g = lambda name: num(rec[idx[name]]) if name in idx and idx[name] < len(rec) else None
            base, step = g("fp_base"), g("fp_row_size")
            merge = g("fp_row_merge") or 1.0
            if base is None or step is None:
                continue                      # candle without footprint data
            t = parse_time(rec[idx["time"]])
            bar = {k: g(v) for k, v in SRC.items()}
            for k in ("open", "high", "low", "close"):
                bar[k] = g(k)
            for k in ("poc", "vah", "val"):
                if bar[k] is not None:
                    bar[k] = snap(bar[k], step / 4 if step >= 1 else step)
            rows = []
            for h in rcols:
                v = g(h)
                if v is None:
                    continue
                v = int(round(v))
                buy, sell = divmod(v, PACK)
                price = snap(base + int(h[1:]) * step, step / merge)   # base sits on the unmerged row grid
                rows.append((price, step, buy, sell, buy - sell))
            yield t, bar, rows


def fmt(v):
    if v is None:
        return ""
    return str(int(v)) if float(v).is_integer() else f"{v:g}"


def load_gz(path):
    if not path.exists():
        return []
    with gzip.open(path, "rt", newline="") as f:
        return list(csv.reader(f))[1:]


def write_gz(path, header, rows):
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(header)
    w.writerows(rows)
    path.write_bytes(gzip.compress(buf.getvalue().encode(), compresslevel=9, mtime=0))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("exports", nargs="+")
    ap.add_argument("--out", required=True)
    ap.add_argument("--symbol", default="NQ")
    ap.add_argument("--tf", default="1m")
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)

    days = {}   # date -> {time_iso: (bar_row, [row_rows])}
    for p in a.exports:
        n = 0
        for t, bar, rows in read_export(p):
            key = t.strftime("%Y-%m-%dT%H:%M:%SZ")
            et = t.astimezone(ET)
            bar_row = [key, et.strftime("%Y-%m-%d %H:%M")] + [fmt(bar[c]) for c in BAR_COLS[2:]]
            row_rows = [[key] + [fmt(x) for x in r] for r in rows]
            days.setdefault(et.date().isoformat(), {})[key] = (bar_row, row_rows)
            n += 1
        print(f"{p}: {n} candles with footprint data", file=sys.stderr)

    for day, candles in sorted(days.items()):
        stem = f"{a.symbol}_{day}_{a.tf}"
        bars_path, rows_path = out / f"{stem}_bars.csv.gz", out / f"{stem}_rows.csv.gz"
        merged = {r[0]: (r, []) for r in load_gz(bars_path)}
        for r in load_gz(rows_path):
            if r[0] in merged:
                merged[r[0]][1].append(r)
        before = len(merged)
        merged.update(candles)            # newest export wins for overlapping candles
        keys = sorted(merged)
        write_gz(bars_path, BAR_COLS, [merged[k][0] for k in keys])
        write_gz(rows_path, ROW_COLS, [r for k in keys for r in merged[k][1]])
        print(f"{day}: {len(keys)} candles ({len(keys) - before} new) -> {bars_path.name}, {rows_path.name}")


if __name__ == "__main__":
    main()
