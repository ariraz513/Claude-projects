#!/bin/bash
# Turns TradingView footprint exports into compressed daily training files.
# Put TradingView CSV exports in exports/, then double-click this file
# (first time: right-click > Open, or run:  bash process_exports.command).
cd "$(dirname "$0")" || exit 1
mkdir -p exports/processed data
shopt -s nullglob
files=(exports/*.csv)
if [ ${#files[@]} -eq 0 ]; then
  echo "No CSV exports found in exports/"
else
  if python3 unpack_export.py "${files[@]}" --out data --symbol NQ --tf 1m; then
    for f in "${files[@]}"; do gzip -9 "$f" && mv "$f.gz" exports/processed/; done
    echo "Done. Daily files are in data/, raw exports were zipped into exports/processed/."
  else
    echo "Conversion failed; your exports were left untouched in exports/."
  fi
fi
read -n 1 -s -r -p "Press any key to close"
echo
