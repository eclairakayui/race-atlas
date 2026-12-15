"""Fetch, generate, or verify overseas races and records of Japanese-trained starters."""

import argparse
from hashlib import sha256
from pathlib import Path
import subprocess
import sys
from urllib.parse import urlparse

from catalog_io import atomic_json, update_lock
from jra.sources import fetch_sources, read_json
from nar_collect import changed, losses
from overseas.catalog import assemble
from reference_placements import apply_placements


ROOT = Path(__file__).resolve().parent.parent


def run(args):
    directory = ROOT / "data" / "overseas"
    directory_year = directory / str(args.year)
    manifest = read_json(directory_year / "sources.json")
    if manifest["year"] != args.year or len(manifest["sources"]) != len({s["id"] for s in manifest["sources"]}):
        raise ValueError("Invalid overseas source manifest")
    cache = args.cache / str(args.year)
    if args.action == "fetch":
        hosts = {urlparse(s["url"]).netloc for s in manifest["sources"]}
        allowed = lambda url: urlparse(url).scheme == "https" and urlparse(url).netloc in hosts
        cache.mkdir(parents=True, exist_ok=True)
        with update_lock(cache / "fetch"):
            snapshot = fetch_sources(manifest, cache, args.refresh, args.only, allowed)
        if args.only:
            return int(any(not snapshot.get(key, {}).get("sha256") for key in args.only))
        return int(any(not snapshot.get(f"history-{year}", {}).get("sha256") for year in range(args.year - 5, args.year)))
    snapshot = read_json(args.snapshot or cache / "snapshot.json")
    before = args.catalog.read_bytes()
    baseline = read_json(args.catalog)
    review = read_json(directory_year / "reviewed.json")
    historical_path = directory_year / "historical.json"
    if historical_path.exists():
        historical = read_json(historical_path)
        if historical["year"] != args.year:
            raise ValueError("Historical placements belong to another year")
        review["historical"] = historical["races"]
        review["themes"] += historical["themes"]
        for section in ("sourceHashes", "manualSources", "candidateNotes"):
            review.setdefault(section, {}).update(historical.get(section, {}))
    registry = read_json(directory / "race-ids.json")
    rules = read_json(ROOT / "data" / "routes" / "rules.json")
    if review["year"] != args.year:
        raise ValueError("Reviewed schedule belongs to another year")
    output = args.output / str(args.year)
    output.mkdir(parents=True, exist_ok=True)
    with update_lock(output / "overseas"):
        proposal, history, candidates, report = assemble(baseline, args.year, registry, review, manifest, snapshot, cache, rules)
        apply_placements(proposal, args.year, "overseas")
        diff = changed(baseline, proposal, args.year, {r["id"] for r in registry})
        for name, contents in (("report", report), ("diff", diff), ("history", history), ("candidates", candidates)):
            atomic_json(output / f"{name}.json", contents)
        candidate = output / "catalog.candidate.json"
        atomic_json(candidate, proposal)
        result = subprocess.run(["node", str(ROOT / "scripts" / "validate-data.ts"), str(candidate)], check=False)
        if result.returncode:
            return result.returncode
        if args.action == "verify":
            if (proposal != baseline or history != read_json(directory / "history.json")
                    or candidates != read_json(directory_year / "candidates.json")):
                raise ValueError(f"Published catalogue or history differs from source reconstruction: {output}")
        if args.apply:
            if losses(diff) and not args.allow_loss:
                raise ValueError(f"Review removed records and lost fields before applying: {output}")
            with update_lock(args.catalog):
                if sha256(args.catalog.read_bytes()).digest() != sha256(before).digest():
                    raise ValueError("Catalogue changed during generation")
                atomic_json(args.catalog, proposal)
                if args.catalog.resolve() == (ROOT / "data" / "catalog.json").resolve():
                    atomic_json(directory / "history.json", history)
                    atomic_json(directory_year / "candidates.json", candidates)
                    atomic_json(directory_year / "coverage.json", report)
    print(f"{args.year}: {report['overseasRaces']} overseas races; "
          f"{report['gradedCandidatesIncluded']}/{report['gradedCandidates']} observed international graded candidates. {output}")
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("fetch", "build", "verify"))
    parser.add_argument("--year", type=int, default=2027)
    parser.add_argument("--cache", type=Path, default=ROOT / ".jra-work" / "overseas")
    parser.add_argument("--output", type=Path, default=ROOT / ".jra-work" / "overseas-reports")
    parser.add_argument("--catalog", type=Path, default=ROOT / "data" / "catalog.json")
    parser.add_argument("--snapshot", type=Path)
    parser.add_argument("--only", action="append")
    parser.add_argument("--refresh", action="store_true")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--allow-loss", action="store_true")
    args = parser.parse_args()
    if args.apply and args.action != "build":
        parser.error("--apply requires build")
    if args.allow_loss and not args.apply:
        parser.error("--allow-loss requires --apply")
    try:
        return run(args)
    except (KeyError, OSError, ValueError) as error:
        print(f"Overseas generation failed: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())

