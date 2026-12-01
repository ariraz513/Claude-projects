# NQ 1-minute footprint recorder (free, from TradingView)

1. TradingView indicator **Footprint Recorder** (`footprint_recorder.pine`, script `USER;bcc0daeb4fb442a9a1a63e24a600b91d`)
   writes every candle's full footprint into its plot values: totals (volume, buy, sell, delta, POC, VAH, VAL,
   imbalance counts) plus rows `r00..r49` upward from `fp_base`, each packed as
   `buy * 100000 + sell`. Candles taller than 50 points use merged rows (`fp_row_merge` = 2, 3, ...; `fp_row_size` grows) so no volume is lost.
2. Weekly: NQ 1-minute chart with the indicator → chart menu → **Export chart data** → save the CSV into
   Google Drive `NQ Footprint/exports/`.
3. On the Mac, double-click `process_exports.command` (in the same Drive folder) → daily files in `data/`:
   `NQ_<date>_1m_bars.csv.gz` (one row per candle) and `NQ_<date>_1m_rows.csv.gz` (one row per candle per price).
   Overlapping exports are merged by timestamp; raw exports are gzipped into `exports/processed/`.

`unpack_export.py` is pure Python 3 (no installs). Tested on mock exports built from real NQ candles:
row sums match the candle buy/sell totals exactly.
