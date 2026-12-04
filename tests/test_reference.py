import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch


MODULE_PATH = Path(__file__).resolve().parents[1] / "tools" / "reference.py"
SPEC = importlib.util.spec_from_file_location("pegscope_reference", MODULE_PATH)
reference = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(reference)


class FakeResponse:
    headers = {"Date": "Fri, 04 Dec 2026 06:13:59 GMT"}

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def read(self, _):
        return b'{"prices":[[1796194800000,0.9995],[1796198400000,1.0001]]}'


class ReferenceTests(unittest.TestCase):
    def test_collect_keeps_provider_timestamps_and_http_date(self):
        with patch.object(reference, "urlopen", return_value=FakeResponse()):
            result = reference.collect()
        self.assertEqual(result["provider"], "CoinGecko")
        self.assertEqual(result["sourceUrl"], reference.SOURCE_URL)
        self.assertEqual(result["capturedAt"], "2026-12-04T06:13:59Z")
        self.assertEqual(result["points"], [
            {"t": 1796194800, "p": 0.9995},
            {"t": 1796198400, "p": 1.0001},
        ])

    def test_no_lookahead_from_truncating_subseconds(self):
        self.assertEqual(reference.parse_prices({"prices": [[1001, 1.0]]})[0]["t"], 1.001)
        with self.assertRaises(reference.ReferenceError):
            reference.parse_prices({"prices": [[1000, 1.0], [1000, 1.0]]})

    def test_rejects_invalid_price(self):
        with self.assertRaises(reference.ReferenceError):
            reference.parse_prices({"prices": [[1000, float("nan")]]})


if __name__ == "__main__":
    unittest.main()
