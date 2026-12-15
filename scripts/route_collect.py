"""Build and verify the catalog's course-of-races taxonomy."""

import argparse
from hashlib import sha256
from pathlib import Path
import subprocess
import sys

from catalog_io import atomic_json, update_lock
from jra.sources import read_json
from route_audit import audit_routes, markdown_report, route_diff
from route_catalog import build_routes


ROOT = Path(__file__).resolve().parent.parent


def run(args):
    folder = ROOT / "data" / "routes"
    yearly = folder / str(args.year)
    baseline_hash = sha256(args.catalog.read_bytes()).hexdigest()
    baseline = read_json(args.catalog)
    config = read_json(yearly / "reviewed.json")
    official = read_json(yearly / "official.json")
    snapshot_path = ROOT / "data" / "jra" / str(args.year) / "source-snapshot.json"
    if config["provisional"]:
        snapshot = read_json(snapshot_path)
        for entry in config["provisional"]:
            origin = snapshot["listed-reference"]
            if (entry["sourceSha256"] != origin["sha256"] or entry["sourceUrl"] != origin["url"]
                    or entry["sourceYear"] >= args.year):
                raise ValueError(f"Recheck the historical classification: {entry['raceId']}")
    proposal = build_routes(baseline, args.year, read_json(folder / "definitions.json"),
                            read_json(folder / "rules.json"), config, official,
                            read_json(yearly / "history.json"))
    diff = route_diff(baseline, proposal, args.year)
    target = baseline if args.action == "verify" else proposal
    output = args.output / str(args.year)
    output.mkdir(exist_ok=True, parents=True)
    with update_lock(output / "routes"):
        atomic_json(output / "diff.json", diff)
        target_file = output / "catalog.candidate.json"
        atomic_json(target_file, target)
        result = subprocess.run(["node", str(ROOT / "scripts" / "validate-data.ts"), str(target_file)], check=False)
        if result.returncode:
            return 1
        report = audit_routes(target, args.year, official, config["candidates"])
        atomic_json(output / "report.json", report)
        changed = any(any(item.values()) for item in diff.values())
        if any(report["errors"].values()) or (args.action == "verify" and changed):
            print(f"Route audit failed. See {output / 'report.json'} and diff.json", file=sys.stderr)
            return 1
        if args.apply:
            with update_lock(args.catalog):
                if baseline_hash != sha256(args.catalog.read_bytes()).hexdigest():
                    raise ValueError("Catalog changed during route generation")
                atomic_json(args.catalog, proposal)
        markdown = markdown_report(target, args.year, report, config["candidates"])
        (args.report or output / "review.md").write_text(markdown, encoding="utf-8", newline="\n")
    print(f"{args.year}: {report['basicCoverage']}/{report['raceCount']} classified. Report: {output / 'report.json'}")
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("build", "verify"))
    parser.add_argument("--year", type=int, default=2027)
    parser.add_argument("--catalog", type=Path, default=ROOT / "data" / "catalog.json")
    parser.add_argument("--output", type=Path, default=ROOT / ".jra-work" / "routes")
    parser.add_argument("--report", type=Path)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if args.apply and args.action != "build":
        parser.error("--apply requires build")
    try:
        return run(args)
    except (KeyError, OSError, ValueError) as error:
        print(f"Route generation failed: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
