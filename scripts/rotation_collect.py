"""Offline commands for verified race histories and aggregate rotation statistics."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys

from catalog_io import atomic_json, update_lock
from jra.sources import read_json
from rotation_analysis import analyze, threshold_scenarios


ROOT = Path(__file__).resolve().parents[1]


def run(args):
    catalog = args.catalog.resolve()
    output = args.output.resolve()
    if output in {catalog, args.input.resolve(), (ROOT / "data/catalog.json").resolve()}:
        raise ValueError("The output must be independent of the catalog and input")
    raw = args.input.read_bytes()
    catalog_bytes = catalog.read_bytes()
    result = analyze(json.loads(raw), json.loads(catalog_bytes), args.from_year, args.to_year)
    result["input"].update(sha256=sha256(raw).hexdigest(), catalogSha256=sha256(catalog_bytes).hexdigest())
    if args.thresholds:
        result["thresholdScenarios"] = threshold_scenarios(result["connections"], read_json(args.thresholds))
    output.parent.mkdir(parents=True, exist_ok=True)
    with update_lock(output):
        atomic_json(output, result)
    print(f"{len(result['connections'])} observed race pairs. Output: {output}")
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--catalog", type=Path, default=ROOT / "data/catalog.json")
    parser.add_argument("--from-year", type=int, default=2022)
    parser.add_argument("--to-year", type=int, default=2026)
    parser.add_argument("--thresholds", type=Path)
    try:
        return run(parser.parse_args())
    except (KeyError, OSError, TypeError, ValueError) as error:
        print(f"Rotation analysis failed: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
