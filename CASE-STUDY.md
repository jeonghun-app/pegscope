# Case study: one USDC, different market closes

PegScope asks a practical question before anyone calls a pool price a stablecoin depeg: **did three Solana venues close on the same side of $1?** The included capture covers 48 complete, aligned UTC hours, from **2 December 2026, 07:00** through **4 December 2026, 06:00** (hour-end timestamps). It compares the USDC side of USDC/SOL pools on Orca, Raydium, and PumpSwap. The snapshot was captured on 4 December 2026 at 06:17:39 UTC.

| Band around $1 | Mixed directions | Isolated move | Shared same-side move | All in-band |
| --- | ---: | ---: | ---: | ---: |
| ±5 bp | 34 | 2 | 12 | 0 |
| ±10 bp | 28 | 8 | 12 | 0 |
| ±25 bp | 11 | 26 | 4 | 7 |

Each row sums to 48. A close is outside the band only when its deviation is *strictly* beyond the selected threshold. “Mixed” means at least one venue beyond each boundary; “isolated” means only one outside; “shared” means at least two outside on the same side and none beyond the opposite boundary. The calculations use the app's six-decimal basis-point rounding and classification logic. [Download the 48-hour CSV (±5 bp)](data/pegscope-48h-2026-12-04.csv) for all 144 venue observations.

The sharpest example was the **3 December, 07:00 UTC** close. The highest and lowest venue closes were **80.19 bp apart**: Orca was **+30.21 bp**, Raydium **−49.98 bp**, and PumpSwap **−33.52 bp** relative to $1. CoinGecko's global USDC observation timestamped at that same hour was **−8.22 bp** ($0.999178); the three-pool median was **−33.52 bp**, **25.30 bp below** that reference. One global price would obscure the venue disagreement, while one pool close would overstate what the wider market established.

**What this supports:** within these selected pools and this dated 48-hour capture, opposite-direction venue closes were more common than shared moves at the tighter bands. Threshold choice materially changes the narrative: mixed observations fell from 34 at ±5 bp to 11 at ±25 bp. These are hourly aggregate closes in three selected Solana pools, not an exhaustive market sample, a continuous duration measure, an executable trading quote, or proof of redemption stress. The global series may share market inputs with the pool series and is a comparison reference, not an independent oracle. Pool liquidity and 24-hour volume in the snapshot were observed at capture time, not reconstructed historical depth.

**Sources and attribution:** [CoinGecko USDC market chart](https://api.coingecko.com/api/v3/coins/usd-coin/market_chart?vs_currency=usd&days=2) for the global observation; [GeckoTerminal / CoinGecko Onchain pool OHLCV](https://api.geckoterminal.com/docs/index.html) for the venue closes. Exact endpoints and capture times are recorded in [`data/provenance.json`](data/provenance.json); the observed values are in [`data/snapshot.json`](data/snapshot.json) and [`data/reference.json`](data/reference.json).

Reproduce the counts and example from the project root, offline, with Node.js:

```sh
node tools/case-study.cjs
```
