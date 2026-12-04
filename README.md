# PegScope — One dollar, three markets

PegScope is a read-only Solana market-data tool for stablecoin researchers and wallet operations teams. When a USDC pool shows a surprising price, it answers a narrow question: **did the other two venues close outside the same band, and what did the global USDC reference show at the time?** It does not require a wallet or move funds.

In **28 of the 48 hours**, at least one venue closed more than 10 bp above $1 and another more than 10 bp below. In the widest hour the three venues were **80.19 bp apart** even as the global USDC price was within 10 bp of $1. [Read the case study and compare thresholds](CASE-STUDY.md) · [Download the 144-row evidence CSV (±5 bp)](data/pegscope-48h-2026-12-04.csv). Data provided by [CoinGecko](https://www.coingecko.com/en/api) and [GeckoTerminal](https://www.geckoterminal.com/solana/pools).

## Run in one minute

Python 3.9+ is sufficient. The checked-in observations are real API data; there is no setup, key, package install or subscription to view the dashboard.

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

Visit <http://127.0.0.1:8765/>. Select **48h**, set **Band** to **±5 bp**, then select **Widest spread**. Use the hour slider or click a plotted observation to compare the actual closes, follow pool links, or download CSV evidence. The header metrics always refer to the latest expected close; the evidence table and field note follow the selected hour. All times are UTC. This is a dated, reproducible snapshot, not a streaming quote.

**An observation you can verify:** In the included 48-hour window, the widest venue spread was **80.19 bp** at the close of **3 Dec 2026, 07:00 UTC**. Orca closed **30.21 bp above** the $1 mark, while Raydium and PumpSwap closed **49.98 bp** and **33.52 bp below**, respectively. CoinGecko's global USDC observation at that time was **8.22 bp below $1**. Calling that a single USDC price would hide the disagreement. Select that hour and export the CSV to check every input. These numbers describe the included capture only; future refreshes will differ.

To create a portable offline copy, run `python3 tools/standalone.py dist/PegScope.html` and open that file. To host the application, serve the repository's static files from the same origin; there is no server-side runtime for visitors. The repo is compatible with GitHub Pages serving the root of a branch. Open data/provenance.json for the actual pool and candle endpoints used for the included capture.

## How CoinGecko API is used

1. The collector requests candidate Solana pools, verifies the mint pair from the pool metadata, and reads hourly USD OHLCV for the **USDC side**. Pool reserves and rolling 24-hour USD volume come from the discovery metadata. Public/demo and keyed options are isolated in `tools/collect.py`; the snapshot names the actual provider used. [CoinGecko Onchain pool OHLCV](https://docs.coingecko.com/reference/pool-ohlcv-contract-address) · [GeckoTerminal public API](https://api.geckoterminal.com/docs/index.html).
2. A second collector reads the direct [CoinGecko USDC market chart](https://api.coingecko.com/api/v3/coins/usd-coin/market_chart?vs_currency=usd&days=2). At the selected close, the app uses the most recent global observation **at or before** that instant and no more than 75 minutes old. The displayed timestamp and median-minus-global difference let readers check the comparison. No future sample or interpolation is used. The global series may share market inputs with the onchain series; it is not an independent oracle.
3. The same data drive the chart, field note and evidence export. Visitors do not need a key. The app shows CoinGecko attribution and links to individual pool pages. API access and redistribution remain subject to the respective providers' terms; this entry is an analytical demonstration, not a data resale product.

## How Solana is used

Every pool is a Solana mainnet liquidity pool. The collector matches the canonical USDC mint `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` and wrapped SOL mint `So11111111111111111111111111111111111111112`, even when token order is reversed. It selects three DEX venues from eligible pools found in the discovery scan; it does not claim exhaustive coverage of the chain. Each venue row links to the pool address on GeckoTerminal. No signing, token transfers, smart-contract deployment or trading are necessary.

## Measurement and limitations

- Deviation in bp = `(USDC close in USD − 1) × 10,000`. Venue spread = `(highest USDC close − lowest USDC close) × 10,000`. Median deviation is the middle of the three observations. USD prices are provider-derived; the pools themselves trade against wrapped SOL.
- The unit of evidence is a **closed UTC hour present at all three venues**. The time label is the end of the hour. Gaps are not filled or joined by chart lines. Missing data in the latest expected hour suppress the headline values even if older evidence exists.
- Outside the user-selected band means strictly greater than +5/10/25 bp or strictly less than its negative. One venue outside = isolated; two or three outside on one side = shared; crossings on opposite sides = mixed. Exactly on a boundary is in-band. The calculation rounds computed bp to six decimals before classification to avoid floating-point boundary noise.
- A single shared close is not proof of a depeg, an executable arbitrage opportunity, or the duration of a price move. OHLCV is aggregate pool data, not a record of all swaps. Volume and liquidity in the table are as observed at capture, not estimates of historical market depth. Wait for independent markets and redemption evidence before drawing broader conclusions.

## Refresh and test

```sh
# Run from the project root. Internet access is needed to refresh, not to view.
python3 tools/collect.py
python3 tools/reference.py
python3 -m unittest discover -s tests -p 'test_*.py'
node --test tests/metrics.test.cjs
```

The optional server-side keys are listed in [.env.example](.env.example); the collectors do not load prospective keys embedded in public HTML. Providers may throttle or cache data; check timestamps and provenance after a refresh. Test fixtures exercise edge cases only and are never used to populate the dashboard.

## Screenshots and video

![Default 24-hour market overview](media/01-overview.png)
![48-hour chart for the same three venues](media/02-48-hour-view.png)
![Venue evidence and selected-hour field note](media/03-venues.png)
![Attribution and methodology in the dashboard](media/04-methodology.png)

The included [English demo](media/pegscope-demo-en.mp4) walks through the same real snapshot. The application, collector, metric definitions and UI were built for the December 2026 Long Tail Analytics, Data & Media track. [Competition listing](https://superteam.fun/earn/listing/long-tail-analytics-data-and-media-with-coingecko-data).
