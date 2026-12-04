#!/usr/bin/env python3
"""Package the static dashboard and its real, dated snapshot as a portable HTML file."""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    out = parser.parse_args().output
    template = (ROOT / "index.html").read_text()
    bundle = {name: json.loads((ROOT / "data" / (name + ".json")).read_text()) for name in ("snapshot", "reference", "provenance")}
    json_text = json.dumps(bundle, separators=(",", ":"), ensure_ascii=True).replace("<", r"\u003c").replace(">", r"\u003e")
    template = template.replace('<link rel="stylesheet" href="styles.css">', '<style>' + (ROOT / 'styles.css').read_text() + '</style>')
    scripts = '<script type="application/json" id="embedded-data">' + json_text + '</script>'
    for file in ["metrics.js", "app.js"]:
        template = template.replace('<script defer src="' + file + '"></script>', '')
        src = (ROOT / file).read_text()
        if '</script' in src.lower():
            raise ValueError("Unexpected inline script terminator in " + file)
        scripts += '<script>' + src + '</script>'
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(template.replace('</body>', scripts+'</body>'))
    print(f"Wrote {out.name} ({out.stat().st_size:,} bytes)")

if __name__ == "__main__":
    main()
