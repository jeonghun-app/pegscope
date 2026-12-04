import datetime as dt
import importlib.util
from pathlib import Path
import tempfile
import unittest

MODULE = Path(__file__).resolve().parents[1] / "tools" / "collect.py"
spec = importlib.util.spec_from_file_location("peg_collect", MODULE)
collect = importlib.util.module_from_spec(spec)
spec.loader.exec_module(collect)


def pool(address, dex, liquidity, quote_mint=collect.USDC):
    return {"id": f"solana_{address}", "attributes": {"address": address,
            "reserve_in_usd": str(liquidity), "volume_usd": {"h24": "1234"}},
            "relationships": {"base_token": {"data": {"id": f"solana_{collect.SOL}"}},
                "quote_token": {"data": {"id": f"solana_{quote_mint}"}},
                "dex": {"data": {"id": dex}}}}


class FakeClient(collect.Client):
    def __init__(self, pools, hours=60):
        super().__init__(collect.GT_HOST)
        self.pools = pools
        self.hours = hours
        self.observed = dt.datetime(2026, 12, 4, 6, 30, tzinfo=dt.timezone.utc)
        self.candle_tokens = []

    def get(self, path, params=None):
        url = self.host + path + ("?" + "&".join(f"{k}={v}" for k, v in (params or {}).items()) if params else "")
        self.requests.append({"url": url, "sampledAt": collect.iso_utc(self.observed)})
        if "/tokens/" in path:
            page = params["page"]
            return {"data": self.pools if page == 1 else []}, self.observed, url
        self.candle_tokens.append(params["token"])
        cutoff = int(self.observed.timestamp()) // 3600 * 3600
        rows = [[cutoff - i * 3600, 1, 1, 1, 0.999 + i / 1_000_000, 100]
                for i in range(self.hours)]
        return {"data": {"attributes": {"ohlcv_list": rows}}}, self.observed, url


class CollectorTests(unittest.TestCase):
    def setUp(self):
        self.records = [
            pool("Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE", "orca", 17_000_000),
            pool("58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2", "raydium", 10_000_000),
            pool("3ucNos4NbumPLZNWztqGHNFFgkHeRMBQAVemeeomsUxv", "raydium-clmm", 5_000_000),
            pool("BGm1tav58oGcsQJehL9WXBFXF7D27vZsKefj4xJKD5Y", "meteora", 2_000_000),
            pool("DJNtGuBGEQiUCWE8F981M2C3ZghZt2XLD8f2sQdZ6rsZ", "pancakeswap-v3-solana", 1_000_000),
            pool("5rCf1DM8LjKTw4YqhnoLcngyZYeNnQqztScTogYHAS6", "meteora", 9_000_000, quote_mint=collect.SOL),
        ]

    def test_exact_mints_distinct_venues_deepest_pool_and_closed_candles(self):
        client = FakeClient(self.records)
        snapshot, provenance = collect.collect(client)
        self.assertEqual([p["dex"] for p in snapshot["pools"]], ["Orca", "Raydium", "Meteora"])
        self.assertEqual(snapshot["pools"][1]["id"], "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2")
        self.assertEqual(len(snapshot["pools"]), 3)
        self.assertTrue(all(c["t"] <= int(client.observed.timestamp()) // 3600 * 3600
                            for p in snapshot["pools"] for c in p["candles"]))
        cutoff = int(client.observed.timestamp()) // 3600 * 3600
        for p in snapshot["pools"]:
            self.assertEqual(p["candles"][-1]["t"], cutoff)
            self.assertAlmostEqual(p["candles"][-1]["p"], 0.999001)
        self.assertTrue(all(p["candles"] == sorted(p["candles"], key=lambda c: c["t"])
                            for p in snapshot["pools"]))
        self.assertEqual(client.candle_tokens, ["quote"] * 4)
        self.assertEqual(len(provenance["selectedDexIds"]), 3)

    def test_usdc_base_side_uses_base_candles(self):
        record = pool("Gf7sXMoP8iRw4iiXmJ1nq4vxcRycbGXy5RL8a8LnTd3v", "pumpswap", 5_000_000)
        record["relationships"]["base_token"]["data"]["id"] = f"solana_{collect.USDC}"
        record["relationships"]["quote_token"]["data"]["id"] = f"solana_{collect.SOL}"
        client = FakeClient(self.records[:2] + [record, self.records[3]])
        snapshot, _ = collect.collect(client)
        self.assertEqual([p["dex"] for p in snapshot["pools"]], ["Orca", "Raydium", "PumpSwap"])
        self.assertIn("base", client.candle_tokens)

    def test_insufficient_closed_history_fails_closed(self):
        client = FakeClient(self.records[:4], hours=48)
        with self.assertRaisesRegex(collect.CollectionError, "Only 0 DEX venues"):
            collect.collect(client)

    def test_atomic_json_and_no_nan(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / "snapshot.json"
            collect.atomic_json(target, {"version": 1})
            self.assertEqual(target.read_text().strip(), '{\n  "version": 1\n}')
            with self.assertRaises(ValueError):
                collect.atomic_json(target, {"bad": float("nan")})
            self.assertEqual(target.read_text().strip(), '{\n  "version": 1\n}')


if __name__ == "__main__":
    unittest.main()
