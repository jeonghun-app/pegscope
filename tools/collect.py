#!/usr/bin/env python3
"""Collect audited, public Solana USDC/SOL pool data for PegScope."""

from __future__ import annotations

import argparse
import datetime as dt
import email.utils
import json
import math
import os
from pathlib import Path
import re
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
SOL = "So11111111111111111111111111111111111111112"
NETWORK = "solana"
GT_PATH = "/api/v2/networks/solana"
CG_PATH = "/api/v3/onchain/networks/solana"
GT_HOST = "https://api.geckoterminal.com"
CG_HOST = "https://api.coingecko.com"
PRO_HOST = "https://pro-api.coingecko.com"
HOUR = 3600
MAX_PAGES = 10
MIN_CANDLES = 48
BASE58 = re.compile(r"^[1-9A-HJ-NP-Za-km-z]{32,44}$")


class CollectionError(RuntimeError):
    pass


def iso_utc(value: dt.datetime) -> str:
    return value.astimezone(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def positive_number(value: object, label: str, allow_zero: bool = False) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise CollectionError(f"Invalid {label}") from exc
    if not math.isfinite(number) or (number < 0 if allow_zero else number <= 0):
        raise CollectionError(f"Invalid {label}")
    return number


class Client:
    def __init__(self, host: str, key: str | None = None, pro: bool = False):
        self.host = host
        self.key = key
        self.pro = pro
        self.requests: list[dict] = []

    @property
    def provider(self) -> str:
        return "CoinGecko Onchain API" if self.host != GT_HOST else "GeckoTerminal (CoinGecko Onchain public API)"

    @property
    def api_path(self) -> str:
        return GT_PATH if self.host == GT_HOST else CG_PATH

    def get(self, path: str, params: dict[str, object] | None = None) -> tuple[dict, dt.datetime, str]:
        # Only non-secret query parameters are accepted. API credentials stay in headers.
        url = self.host + path + ("?" + urlencode(params) if params else "")
        headers = {"Accept": "application/json", "User-Agent": "PegScope/1.0 (+public onchain research)"}
        if self.key:
            headers["x-cg-pro-api-key" if self.pro else "x-cg-demo-api-key"] = self.key
        for attempt in range(4):
            try:
                with urlopen(Request(url, headers=headers), timeout=25) as response:
                    raw = response.read(3_000_001)
                    if len(raw) > 3_000_000:
                        raise CollectionError("Oversized API response")
                    server_date = response.headers.get("Date")
                    if not server_date:
                        raise CollectionError("API omitted server Date header")
                    observed = email.utils.parsedate_to_datetime(server_date).astimezone(dt.timezone.utc)
                    now = dt.datetime.now(dt.timezone.utc)
                    if abs((observed - now).total_seconds()) > 300:
                        raise CollectionError("API/server clock skew exceeds five minutes")
                    body = json.loads(raw)
                    if not isinstance(body, dict) or "data" not in body:
                        raise CollectionError("Unexpected API response")
                    self.requests.append({"url": url, "sampledAt": iso_utc(observed)})
                    return body, observed, url
            except HTTPError as exc:
                if exc.code == 429 and attempt < 3:
                    # Public GeckoTerminal can throttle well below its published ceiling.
                    delay = min(45, max(8, 8 * (2**attempt)))
                    time.sleep(delay)
                    continue
                raise CollectionError(f"API HTTP {exc.code}: {url}") from exc
            except (URLError, TimeoutError, json.JSONDecodeError) as exc:
                if attempt < 2:
                    time.sleep(2 * (attempt + 1))
                    continue
                raise CollectionError(f"API request failed: {url}") from exc
        raise CollectionError(f"API rate limit persisted: {url}")


def client_for_environment() -> Client:
    # Explicit opt-in keys only; never inspect or serialize unrelated environment values.
    pro_key = os.environ.get("COINGECKO_PRO_API_KEY")
    demo_key = os.environ.get("COINGECKO_DEMO_API_KEY")
    if pro_key:
        return Client(PRO_HOST, pro_key, pro=True)
    if demo_key:
        return Client(CG_HOST, demo_key)
    return Client(CG_HOST)


def valid_pool(item: dict) -> dict | None:
    try:
        rel = item["relationships"]
        base = rel["base_token"]["data"]["id"]
        quote = rel["quote_token"]["data"]["id"]
        if {base, quote} != {f"{NETWORK}_{USDC}", f"{NETWORK}_{SOL}"}:
            return None
        attr = item["attributes"]
        address = attr["address"]
        dex_id = rel["dex"]["data"]["id"]
        if not BASE58.fullmatch(address) or item["id"] != f"{NETWORK}_{address}" or not re.fullmatch(r"[a-z0-9-]+", dex_id):
            return None
        # Pool types on one exchange are one DEX venue, not independent venues.
        dex = {"orca": "Orca", "raydium": "Raydium", "raydium-clmm": "Raydium",
               "meteora": "Meteora", "pancakeswap-v3-solana": "PancakeSwap",
               "pumpswap": "PumpSwap"}.get(dex_id, dex_id)
        liquidity = positive_number(attr["reserve_in_usd"], "liquidity")
        volume = positive_number(attr["volume_usd"]["h24"], "24-hour volume", allow_zero=True)
        # USDC can be base or quote; the OHLCV token selector must follow its actual side.
        return {"id": address, "dex": dex, "dexId": dex_id, "name": "USDC / SOL", "liquidityUsd": liquidity,
                "volume24hUsd": volume, "usdcSide": "base" if base.endswith(USDC) else "quote"}
    except (KeyError, TypeError, CollectionError):
        return None


def select_candidates(client: Client) -> tuple[dict[str, list[dict]], dict[str, str]]:
    by_dex: dict[str, list[dict]] = {}
    source_urls: dict[str, str] = {}
    for page in range(1, MAX_PAGES + 1):
        # Wrapped SOL's token-pools listing includes more verified USDC pairs
        # than USDC's listing, which is dominated by unrelated tokens.
        payload, _, url = client.get(f"{client.api_path}/tokens/{SOL}/pools", {"page": page})
        records = payload["data"]
        if not isinstance(records, list):
            raise CollectionError("Pool listing is not an array")
        if not records:
            break
        for item in records:
            pool = valid_pool(item)
            if pool:
                by_dex.setdefault(pool["dex"], []).append(pool)
                source_urls[pool["id"]] = url
        # Do not stop at three: later pages may contain a deeper eligible pool.
        if len(records) < 20:
            break
    for candidates in by_dex.values():
        candidates.sort(key=lambda p: p["liquidityUsd"], reverse=True)
    if len(by_dex) < 3:
        raise CollectionError(f"Found only {len(by_dex)} verified USDC/wrapped SOL DEX venues in fetched pages")
    return by_dex, source_urls


def fetch_candles(client: Client, pool: dict) -> tuple[list[dict], str]:
    params = {"aggregate": 1, "limit": 100, "currency": "usd", "token": pool["usdcSide"]}
    payload, observed, url = client.get(f"{client.api_path}/pools/{pool['id']}/ohlcv/hour", params)
    try:
        raw = payload["data"]["attributes"]["ohlcv_list"]
    except (KeyError, TypeError) as exc:
        raise CollectionError(f"Missing OHLCV list for {pool['id']}") from exc
    if not isinstance(raw, list):
        raise CollectionError(f"Invalid OHLCV list for {pool['id']}")
    cutoff = int(observed.timestamp()) // HOUR * HOUR
    candles: list[dict] = []
    seen: set[int] = set()
    for row in raw:
        if not isinstance(row, list) or len(row) < 6:
            raise CollectionError(f"Invalid OHLCV row for {pool['id']}")
        timestamp = row[0]
        if not isinstance(timestamp, int) or timestamp % HOUR or timestamp in seen:
            raise CollectionError(f"Invalid/duplicate OHLCV timestamp for {pool['id']}")
        seen.add(timestamp)
        if timestamp >= cutoff:
            continue  # The current hourly bucket is still open.
        close = positive_number(row[4], "USDC USD close")
        volume = None if row[5] is None else positive_number(row[5], "OHLCV volume", allow_zero=True)
        # Provider timestamp is the bucket START. The observed close only
        # becomes available at the END; use that instant for all joins.
        candles.append({"t": timestamp + HOUR, "p": close, "v": volume})
    candles.sort(key=lambda c: c["t"])
    if len(candles) < MIN_CANDLES:
        raise CollectionError(f"Only {len(candles)} closed candles for {pool['id']}; need {MIN_CANDLES}")
    if candles[-1]["t"] < cutoff - HOUR:
        raise CollectionError(f"Stale candles for {pool['id']}")
    return candles, url


def collect(client: Client) -> tuple[dict, dict]:
    candidates, source_urls = select_candidates(client)
    selected: list[dict] = []
    rejected: list[dict] = []
    # Highest-liquidity eligible pool per venue. A pool without usable candles is ineligible.
    for dex, pools in candidates.items():
        for candidate in pools:
            try:
                candles, candle_url = fetch_candles(client, candidate)
                pool = {k: candidate[k] for k in ("id", "dex", "name", "liquidityUsd", "volume24hUsd")}
                pool["poolUrl"] = f"https://www.geckoterminal.com/solana/pools/{candidate['id']}"
                pool["sourceUrl"] = source_urls[candidate["id"]]
                pool["candles"] = candles
                selected.append(pool)
                break
            except CollectionError as exc:
                rejected.append({"id": candidate["id"], "dex": dex, "reason": str(exc)})
    selected.sort(key=lambda p: p["liquidityUsd"], reverse=True)
    if len(selected) < 3:
        raise CollectionError(f"Only {len(selected)} DEX venues have verified pools and usable candles")
    selected = selected[:3]
    sampled = [dt.datetime.fromisoformat(r["sampledAt"].replace("Z", "+00:00")) for r in client.requests]
    capture = max(sampled)
    snapshot = {"version": 1, "capturedAt": iso_utc(capture), "candleTime": "close", "provider": client.provider,
                "asset": "USDC", "mint": USDC, "quote": "SOL", "intervalMinutes": 60, "pools": selected}
    provenance = {"version": 1, "capturedAt": snapshot["capturedAt"], "provider": client.provider,
                  "network": NETWORK, "usdcMint": USDC, "wrappedSolMint": SOL,
                  "candleTime": "UTC hour end; provider OHLCV bucket start + 3600 seconds. Prices and volume are unchanged.",
                  "selection": "Exact token mints; deepest pool per DEX with >=48 closed hourly USDC-side USD candles; top three DEX pools by liquidity",
                  "requests": client.requests, "selectedDexIds": {p["id"]: next(c["dexId"] for c in candidates[p["dex"]] if c["id"] == p["id"]) for p in selected}, "candleSources": {
                      p["id"]: next(r["url"] for r in client.requests if f"/pools/{p['id']}/ohlcv/" in r["url"])
                      for p in selected}, "rejectedCandidates": rejected}
    return snapshot, provenance


def atomic_json(path: Path, value: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, prefix=f".{path.name}.", delete=False) as handle:
        temporary = Path(handle.name)
        try:
            json.dump(value, handle, ensure_ascii=False, indent=2, allow_nan=False)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        except BaseException:
            temporary.unlink(missing_ok=True)
            raise
    os.replace(temporary, path)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parents[1] / "data")
    args = parser.parse_args()
    try:
        client = client_for_environment()
        if client.host == CG_HOST and not client.key:
            try:
                # Prefer the official no-key endpoint if it becomes available.
                client.get(f"{client.api_path}/tokens/{SOL}/pools", {"page": 1})
            except CollectionError as exc:
                if "API HTTP 401:" not in str(exc) and "API HTTP 403:" not in str(exc):
                    raise
                client = Client(GT_HOST)
        try:
            snapshot, provenance = collect(client)
        except CollectionError as exc:
            if client.host != CG_HOST or client.key or ("API HTTP 401:" not in str(exc) and "API HTTP 403:" not in str(exc)):
                raise
            # Public official endpoints can authorize one cached page and reject
            # the next. Restart collection with a single consistent provider.
            client = Client(GT_HOST)
            snapshot, provenance = collect(client)
        atomic_json(args.output / "snapshot.json", snapshot)
        atomic_json(args.output / "provenance.json", provenance)
    except CollectionError as exc:
        parser.exit(1, f"Collection failed: {exc}\n")
    print(f"Collected {len(snapshot['pools'])} DEX pools at {snapshot['capturedAt']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
