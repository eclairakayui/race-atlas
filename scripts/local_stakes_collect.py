"""Fetch, preview, publish, or verify the regional local-stakes catalogue."""

import argparse
from hashlib import sha256
from pathlib import Path
import subprocess
import sys
from urllib.parse import urlparse

from catalog_io import atomic_json, update_lock
from jra.sources import fetch_sources, read_json, source_bytes
from local_stakes_catalog import assemble
from nar_collect import changed, losses


ROOT = Path(__file__).resolve().parents[1]


def run(args):
    directory = ROOT / "data" / "local"
    annual = directory / str(args.year)
    manifest = read_json(annual / "sources.json")
    urls = {row["id"]: row["url"] for row in manifest["sources"]}
    if manifest["year"] != args.year or len(urls) != len(manifest["sources"]):
        raise ValueError("Invalid source manifest")
    cache = args.cache / str(args.year)
    if args.action == "fetch":
        hosts = {urlparse(url).netloc for url in urls.values()}
        allowed = lambda url: urlparse(url).scheme == "https" and urlparse(url).netloc in hosts
        cache.mkdir(parents=True, exist_ok=True)
        with update_lock(cache / "fetch"):
            snapshot = fetch_sources(manifest, cache, args.refresh, args.only, allowed)
        return int(any(not snapshot.get(key, {}).get("sha256") for key in args.only or urls))

    snapshot = read_json(args.snapshot or cache / "snapshot.json")
    registry = read_json(directory / "race-ids.json")
    reviewed = read_json(annual / "reviewed.json")
    if reviewed["year"] != args.year:
        raise ValueError("Wrong review year")
    for key, digest in reviewed["sourceHashes"].items():
        if digest != snapshot.get(key, {}).get("sha256"):
            raise ValueError(f"Reviewed official evidence changed: {key}")

    def load(key):
        if snapshot.get(key, {}).get("url") != urls[key]:
            raise ValueError(f"Source URL missing or changed: {key}")
        return source_bytes(cache, snapshot, key)

    before = args.catalog.read_bytes()
    catalog = read_json(args.catalog)
    out = args.output / str(args.year)
    out.mkdir(parents=True, exist_ok=True)
    with update_lock(out / "local-stakes"):
        result, report, registry_proposal = assemble(
            catalog, args.year, load, manifest, registry, reviewed, urls, read_json(ROOT / "data/routes/rules.json"),
        )
        atomic_json(out / "coverage.json", report)
        if result is None:
            atomic_json(out / "race-ids.candidate.json", registry_proposal)
            raise ValueError(f"Review coverage or unidentified races in {out}")
        if report["unclassified"]:
            raise ValueError(f"Review races without a basic route in {out}")
        diff = changed(catalog, result, args.year, {entry["id"] for entry in registry})
        atomic_json(out / "diff.json", diff)
        candidate = out / "catalog.candidate.json"
        atomic_json(candidate, result)
        check = subprocess.run(["node", str(ROOT / "scripts/validate-data.ts"), str(candidate)], check=False)
        if check.returncode:
            return check.returncode
        if args.action == "verify" and (catalog != result or report != read_json(annual / "coverage.json")):
            raise ValueError(f"Published catalogue or coverage differs from source reconstruction: {out}")
        if args.apply:
            if losses(diff) and not args.allow_loss:
                raise ValueError(f"Review removals and known-field losses: {out}")
            with update_lock(args.catalog):
                if sha256(args.catalog.read_bytes()).digest() != sha256(before).digest():
                    raise ValueError("Catalogue changed during generation")
                atomic_json(args.catalog, result)
                if args.catalog.resolve() == (ROOT / "data/catalog.json").resolve():
                    atomic_json(annual / "coverage.json", report)
    print(f"{args.year}: {report['newRaces']} independent local stakes, {report['totalRaces']} races overall. {out}")
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("fetch", "build", "verify"))
    parser.add_argument("--year", type=int, default=2027)
    parser.add_argument("--cache", type=Path, default=ROOT / ".jra-work/local")
    parser.add_argument("--output", type=Path, default=ROOT / ".jra-work/local-reports")
    parser.add_argument("--catalog", type=Path, default=ROOT / "data/catalog.json")
    parser.add_argument("--snapshot", type=Path)
    parser.add_argument("--only", action="append")
    parser.add_argument("--refresh", action="store_true")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--allow-loss", action="store_true")
    args = parser.parse_args()
    if args.apply and args.action != "build" or args.allow_loss and not args.apply:
        parser.error("--apply requires build, and --allow-loss requires --apply")
    try:
        return run(args)
    except (KeyError, OSError, ValueError) as error:
        print(f"Local stakes generation failed: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
