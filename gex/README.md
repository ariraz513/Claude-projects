# Naive GEX Levels (NQ / NDX)

- `gex_levels.py`: pulls CBOE's free delayed NDX options chain and computes naive GEX
  (dealers long calls / short puts). It writes `levels/NDX.json` and rewrites the
  `DATA_NDX` line in `gex_levels.pine`. Standard library only, no installs.
- `gex_levels.pine`: TradingView indicator ("Naive GEX Levels"). Draws the call wall, put wall,
  gamma flip zones and +/- GEX nodes with explanatory labels (hover a label for the full text).
  On NQ/MNQ it converts index strikes to futures prices using the live NQ/NDX ratio.
  You can change every color in the indicator settings.
- TradingView script ID: `USER;f48be75451dd4d4eaf6b4f4b06b957d4`

## Daily push
1. `python3 gex/gex_levels.py NDX` (needs network access to `cdn-api.cboe.com`)
2. Push the updated `gex/gex_levels.pine` to the script ID above with the TradingView MCP
   `update-pine-script` tool.

Test offline: `python3 tests/make_mock_chain.py mock.json && python3 gex_levels.py NDX --file mock.json --no-pine`
