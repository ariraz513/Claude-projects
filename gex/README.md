# Naive GEX Levels (NQ, ES, RTY, YM, GC)

- `gex_levels.py`: pulls CBOE's free delayed NDX options chain and computes naive GEX
  (dealers long calls / short puts). It writes `levels/NDX.json` and rewrites the
  `DATA_NDX` line in `gex_levels.pine`. Standard library only, no installs.
- `gex_levels.pine`: TradingView indicator ("Naive GEX Levels"). Draws the call wall, put wall,
  gamma flip zones and +/- GEX nodes with explanatory labels (hover a label for the full text).
  On NQ/MNQ it converts index strikes to futures prices using the live NQ/NDX ratio.
  You can change every color in the indicator settings.
- TradingView script ID: `USER;f48be75451dd4d4eaf6b4f4b06b957d4`
- `order_flow.pine`: "Order Flow Suite" (`USER;4a9f980b479747b599434b31129a9484`). Uses TradingView footprint data
  (`request.footprint`, Premium plan) for bar delta / cumulative delta (pane), per-candle volume and delta
  profiles, session volume profile (POC/VAH/VAL), stacked imbalance zones, absorption, delta divergence,
  and order-flow reactions at the GEX call wall / put wall / flip. Gets the same DATA_* lines as the GEX script.

## Daily push
1. QQQ (cloud): `ALPACA_KEY_ID=... python3 gex/gex_levels.py QQQ --source alpaca` (Alpaca secret is injected by the proxy).
   NDX: `python3 gex/gex_levels.py NDX` (CBOE blocks cloud IPs; run it from a home connection).
2. Push both updated `.pine` files to their script IDs with the TradingView MCP `update-pine-script` tool.
   The scheduled task "Daily NQ GEX levels push" does this every weekday at 8:43 ET.

Test offline: `python3 tests/make_mock_chain.py mock.json && python3 gex_levels.py NDX --file mock.json --no-pine`

## History (for scrolling back and Bar Replay)
Every run appends that morning's levels, stamped with the time they were calculated (ET), to the
`HIST_<U>` line in both Pine files (one string per month). On each bar the indicators use the latest
entry calculated before that bar opened, so past days and Bar Replay show what was known at the time
(no lookahead). The live TradingView script is the source of truth: the daily job saves its source and
passes it with `--history-from` so days are merged, never dropped. `levels/history_<U>.txt` is a local copy.
Recording started 2026-11-29; there is no data before that.

## Instruments
| Chart | Levels from | Conversion |
|---|---|---|
| NQ / MNQ | NDX if recorded, else QQQ | NQ / QQQ ratio |
| ES / MES | SPX if recorded, else SPY | ES / SPY ratio |
| RTY / M2K | IWM | RTY / IWM ratio |
| YM / MYM | DIA | YM / DIA ratio |
| GC / MGC | GLD | GC / GLD ratio |
ETF/index charts (QQQ, SPY, IWM, DIA, GLD, NDX, SPX) show their own levels. Daily run:
`ALPACA_KEY_ID=... python3 gex/gex_levels.py QQQ SPY IWM DIA GLD --source alpaca --history-from <live source>`
