"""Fetch, build, or verify the annual NAR dirt-grade overlay."""

import argparse
from hashlib import sha256
from pathlib import Path
import subprocess
import sys
from urllib.parse import urlparse

from catalog_io import atomic_json, update_lock
from jra.sources import fetch_sources, read_json
from nar.catalog import assemble
from route_audit import route_diff
from route_catalog import known


ROOT = Path(__file__).resolve().parent.parent
OFFICIAL_HOSTS = {"www.keiba.go.jp", "www.jra.go.jp", "www.tokyocitykeiba.com", "www.nankankeiba.com"}


def official(url):
    host = urlparse(url)
    return host.scheme == "https" and host.netloc in OFFICIAL_HOSTS


def changed(before, after, year, ids):
    def index(catalog, key):
        if key == "races":
            return {race["id"]: race for race in catalog[key] if race["id"] in ids}
        return {edition["raceId"]: edition for edition in catalog[key] if edition["year"] == year and edition["raceId"] in ids}

    report = {}
    for key in ("races", "editions"):
        old, new = index(before, key), index(after, key)
        report[key] = {
            "added": sorted(new.keys() - old.keys()),
            "removed": sorted(old.keys() - new.keys()),
            "changed": {race_id: {"before": old[race_id], "after": new[race_id]}
                        for race_id in sorted(old.keys() & new.keys()) if old[race_id] != new[race_id]},
        }
    report.update(route_diff(before, after, year))
    return report


def losses(diff):
    removals = [section for section, change in diff.items() if change.get("removed")]
    for entry in diff["editions"]["changed"].values():
        for field, data in entry["before"].items():
            if isinstance(data, dict) and data.get("state") == "known" and known(entry["after"], field) is None:
                return True
    return bool(removals)


def run(args):
    directory = ROOT / "data" / "nar"
    inputs = directory / str(args.year)
    manifest = read_json(inputs / "sources.json")
    urls = {source["id"]: source["url"] for source in manifest["sources"]}
    if (manifest["year"] != args.year or len(urls) != len(manifest["sources"])
            or any(not official(url) for url in urls.values())):
        raise ValueError("Invalid NAR source manifest")
    cache = args.cache / str(args.year)
    if args.action == "fetch":
        cache.mkdir(parents=True, exist_ok=True)
        with update_lock(cache / "fetch"):
            snapshot = fetch_sources(manifest, cache, args.refresh, args.only, official)
        request = set(args.only or [source["id"] for source in manifest["sources"]])
        return int(any(snapshot.get(key, {}).get("status") != 200
                       for key in request if key not in manifest.get("optional", ())))
    snapshot = read_json(args.snapshot or cache / "snapshot.json")
    output = args.output / str(args.year)
    output.mkdir(parents=True, exist_ok=True)
    before_bytes = args.catalog.read_bytes()
    before = read_json(args.catalog)
    catalog_ids = read_json(directory / "race-ids.json")
    reviewed = read_json(inputs / "reviewed.json")
    if reviewed["year"] != args.year:
        raise ValueError("Relationship review belongs to a different year")
    rules = read_json(ROOT / "data" / "routes" / "rules.json")
    with update_lock(output / "nar"):
        proposed, report = assemble(before, args.year, cache, snapshot, manifest, catalog_ids, reviewed, rules)
        atomic_json(output / "report.json", report)
        if proposed is None or any(report["errors"].values()):
            print(f"Coverage failed. See {output / 'report.json'}", file=sys.stderr)
            return 1
        diff = changed(before, proposed, args.year, set(catalog_ids))
        atomic_json(output / "diff.json", diff)
        candidate = output / "catalog.candidate.json"
        atomic_json(candidate, proposed)
        schema = subprocess.run(["node", str(ROOT / "scripts" / "validate-data.ts"), str(candidate)], check=False)
        if schema.returncode:
            return schema.returncode
        if args.action == "verify" and any(any(section.values()) for section in diff.values()):
            print(f"Catalog differs from official reconstruction. See {output / 'diff.json'}", file=sys.stderr)
            return 1
        if args.apply:
            if losses(diff) and not args.allow_loss:
                raise ValueError(f"Review removals and known-field losses in {output / 'diff.json'} before applying")
            with update_lock(args.catalog):
                if sha256(args.catalog.read_bytes()).digest() != sha256(before_bytes).digest():
                    raise ValueError("Catalog changed during NAR generation")
                atomic_json(args.catalog, proposed)
    print(f"{args.year}: {report['localRaceCount']} local races, {len(report['centralMatches'])} JRA matches. {output}")
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("fetch", "build", "verify"))
    parser.add_argument("--year", type=int, default=2027)
    parser.add_argument("--cache", type=Path, default=ROOT / ".jra-work" / "nar")
    parser.add_argument("--output", type=Path, default=ROOT / ".jra-work" / "nar-reports")
    parser.add_argument("--catalog", type=Path, default=ROOT / "data" / "catalog.json")
    parser.add_argument("--snapshot", type=Path, help="Replay a saved index using the cached source blobs")
    parser.add_argument("--only", action="append", help="Fetch only the specified source ID; repeat for multiple sources")
    parser.add_argument("--refresh", action="store_true")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--allow-loss", action="store_true", help="Permit reviewed removals or known-field losses")
    args = parser.parse_args()
    if args.apply and args.action != "build":
        parser.error("--apply requires build")
    if args.allow_loss and not args.apply:
        parser.error("--allow-loss requires --apply")
    try:
        return run(args)
    except (KeyError, OSError, ValueError) as error:
        print(f"NAR generation failed: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())

