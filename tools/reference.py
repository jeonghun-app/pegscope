#!/usr/bin/env python3
"""Capture CoinGecko's public, global USDC/USD observations without resampling.

`capturedAt` is the HTTP response Date, which may describe a cached response.
Each point's `t` is the provider's observation timestamp, not the fetch time.
"""

from __future__ import annotations

import argparse
import datetime as dt
import email.utils
import json
import math
import os
from pathlib import Path
import tempfile
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

SOURCE_URL = "https://api.coingecko.com/api/v3/coins/usd-coin/market_chart?vs_currency=usd&days=2"
DEFAULT_OUTPUT = Path(__file__).resolve().parents[1] / "data" / "reference.json"


class ReferenceError(RuntimeError):
    pass


def parse_prices(payload: object) -> list[dict]:
    if not isinstance(payload, dict) or not isinstance(payload.get("prices"), list):
        raise ReferenceError("CoinGecko response has no prices array")
    points: list[dict] = []
    previous = -1
    for row in payload["prices"]:
        if not isinstance(row, list) or len(row) != 2:
            raise ReferenceError("Invalid CoinGecko price row")
        milliseconds, price = row
        if isinstance(milliseconds, bool) or not isinstance(milliseconds, int) or milliseconds < 0:
            raise ReferenceError("Invalid epoch millisecond timestamp")
        timestamp = milliseconds / 1000 if milliseconds % 1000 else milliseconds // 1000
        if timestamp <= previous:
            raise ReferenceError("Price timestamps are not strictly ascending")
        if isinstance(price, bool) or not isinstance(price, (int, float)) or not math.isfinite(price) or price <= 0:
            raise ReferenceError("Invalid USDC/USD price")
        points.append({"t": timestamp, "p": price})
        previous = timestamp
    if not points:
        raise ReferenceError("CoinGecko returned no prices")
    return points


def collect() -> dict:
    request = Request(SOURCE_URL, headers={"Accept": "application/json", "User-Agent": "PegScope/1.0"})
    try:
        with urlopen(request, timeout=25) as response:
            raw = response.read(1_000_001)
            if len(raw) > 1_000_000:
                raise ReferenceError("CoinGecko response exceeds 1 MB")
            response_date = response.headers.get("Date")
            if not response_date:
                raise ReferenceError("CoinGecko response has no HTTP Date")
            captured = email.utils.parsedate_to_datetime(response_date)
            if captured.tzinfo is None:
                raise ReferenceError("CoinGecko HTTP Date has no timezone")
            payload = json.loads(raw)
    except HTTPError as exc:
        raise ReferenceError(f"CoinGecko HTTP {exc.code}") from exc
    except (URLError, TimeoutError, json.JSONDecodeError, ValueError, TypeError) as exc:
        raise ReferenceError(f"CoinGecko request or response failed: {exc}") from exc
    return {
        "provider": "CoinGecko",
        "sourceUrl": SOURCE_URL,
        "asset": "USDC",
        "capturedAt": captured.astimezone(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "points": parse_prices(payload),
    }


def write_json(path: Path, value: dict) -> None:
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
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    try:
        result = collect()
        write_json(args.output, result)
    except ReferenceError as exc:
        parser.exit(1, f"Reference capture failed: {exc}\n")
    print(f"Captured {len(result['points'])} CoinGecko USDC/USD observations at {result['capturedAt']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
