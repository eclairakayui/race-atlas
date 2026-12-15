"""Race Atlas JRA data commands. Run from any directory with Python 3.12+."""

import argparse
from hashlib import sha256
import logging
from pathlib import Path
import subprocess
import sys

from jra.audit import audit, difference, hard_failures
from jra.catalog import apply_name_reviews, build_records, merge_year, official_observations, read_inputs, resolve_documents
from reference_placements import apply_placements
from jra.sources import fetch_sources, read_json
from catalog_io import atomic_json, update_lock


ROOT = Path(__file__).resolve().parent.parent


def run(args):
    folder = ROOT / "data" / "jra" / str(args.year)
    manifest = read_json(folder / "sources.json")
    if manifest["year"] != args.year:
        raise ValueError("Source manifest year differs from requested year")
    urls = {source["id"]: source["url"] for source in manifest["sources"]}
    if len(urls) != len(manifest["sources"]):
        raise ValueError("Duplicate official source IDs")
    cache = args.cache / str(args.year)
    if args.action == "fetch":
        cache.parent.mkdir(parents=True, exist_ok=True)
        with update_lock(cache):
            snapshot = fetch_sources(manifest, cache, refresh=args.refresh, only=args.only)
        selected = args.only or list(urls)
        return 0 if all(snapshot.get(key, {}).get("sha256") for key in selected) else 1

    snapshot = read_json(args.snapshot or cache / "snapshot.json")
    for key, entry in snapshot.items():
        if key in urls and entry["url"] != urls[key]:
            raise ValueError(f"Snapshot URL differs from the source manifest for {key}")
    output = args.output / str(args.year)
    output.mkdir(exist_ok=True, parents=True)
    with update_lock(output / "build"):
        return compile_year(args, manifest, urls, snapshot, cache, folder, output)


def compile_year(args, manifest, urls, snapshot, cache, folder, output):
    old_bytes = args.catalog.read_bytes()
    baseline_hash = sha256(old_bytes).hexdigest()
    baseline = read_json(args.catalog)
    registry, reviews = read_inputs(folder)
    documents, difficulties = official_observations(manifest, snapshot, cache)
    apply_name_reviews(documents, reviews, snapshot)
    resolved, unmapped, duplicate_rows = resolve_documents(documents, registry)
    races, editions, lists, included, conflicts, provenance, hint_differences = build_records(
        registry, resolved, reviews, snapshot, urls, args.year,
    )
    proposed = apply_placements(merge_year(baseline, races, editions, args.year), args.year, "jra")
    target = baseline if args.action == "verify" else proposed
    report = audit(target, args.year, lists, resolved, included, reviews["importantOp"])
    diff = difference(baseline, proposed, args.year)
    lock_path = folder / "source-snapshot.json"
    prior_snapshot = read_json(lock_path) if lock_path.exists() else {}
    report.update(
        year=args.year,
        baselineSha256=baseline_hash,
        countsBySource={key: len(rows) for key, rows in documents.items()},
        sourceChanges={key: {"previous": prior_snapshot.get(key, {}).get("sha256"),
                             "current": snapshot.get(key, {}).get("sha256")}
                       for key in sorted(urls)
                       if prior_snapshot.get(key, {}).get("sha256") != snapshot.get(key, {}).get("sha256")},
        unavailableSources=[key for key in urls if not snapshot.get(key, {}).get("sha256")],
        unresolvedNames=unmapped,
        duplicateSourceRows=duplicate_rows,
        sourceConflicts=conflicts,
        sourceExtractionNotes=difficulties,
        failedSeasonalSources=[item for item in difficulties if item["source"].startswith("spring-")],
        seasonalHintDifferences=hint_differences,
        importantOp=reviews["importantOp"],
        reviewedNames=reviews.get("names", []),
    )
    atomic_json(output / "report.json", report)
    atomic_json(output / "diff.json", diff)
    atomic_json(output / "provenance.json", provenance)
    candidate = output / "catalog.candidate.json"
    atomic_json(candidate, target)
    result = subprocess.run(["node", str(ROOT / "scripts" / "validate-data.ts"), str(candidate)], check=False)
    blocking_conflicts = [item for item in conflicts if "resolution" not in item and
                          item["field"] in {"grade", "date", "venue", "distanceMeters", "surface"}]
    resolved_fields = {(item["raceId"], item["field"]) for item in conflicts if "resolution" in item}
    mismatches = any((item["raceId"], item["field"]) not in resolved_fields for item in report["fieldMismatches"])
    regression = any(
        isinstance(change["before"], dict) and change["before"].get("state") == "known"
        and isinstance(change["after"], dict) and change["after"].get("state") in {"unknown", "pending"}
        for fields in diff["editions"]["changed"].values() for change in fields.values()
    )
    deleted = any(entry["removed"] for entry in diff.values())
    if not editions or result.returncode or hard_failures(report) or blocking_conflicts or mismatches:
        print(f"Validation blocked publication. See {output / 'report.json'}", file=sys.stderr)
        return 1
    if args.apply:
        if regression or deleted and not args.allow_removals:
            print(f"Review deletions or loss of known values in {output / 'diff.json'}", file=sys.stderr)
            return 1
        with update_lock(args.catalog):
            if sha256(args.catalog.read_bytes()).hexdigest() != baseline_hash:
                raise ValueError("Catalog changed during compilation. Re-run to compute a fresh diff.")
            atomic_json(args.catalog, proposed)
    print(f"{args.year}: {len(editions)} JRA editions. Report: {output / 'report.json'}")
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["fetch", "build", "verify"])
    parser.add_argument("--year", type=int, default=2027)
    parser.add_argument("--cache", type=Path, default=ROOT / ".jra-work")
    parser.add_argument("--output", type=Path, default=ROOT / ".jra-work" / "reports")
    parser.add_argument("--catalog", type=Path, default=ROOT / "data" / "catalog.json")
    parser.add_argument("--snapshot", type=Path, help="Replay a saved source snapshot using its cached bytes")
    parser.add_argument("--refresh", action="store_true", help="Fetch a fresh copy of selected documents")
    parser.add_argument("--only", action="append", metavar="SOURCE", help="Limit fetch to these source IDs")
    parser.add_argument("--apply", action="store_true", help="Publish a validated build to the catalog")
    parser.add_argument("--allow-removals", action="store_true", help="Apply deletions shown in a reviewed diff")
    args = parser.parse_args()
    if args.apply and args.action != "build" or (args.refresh or args.only) and args.action != "fetch":
        parser.error("Use --apply with build and --refresh or --only with fetch")
    logging.getLogger("pdfminer.pdffont").setLevel(logging.ERROR)
    try:
        return run(args)
    except (OSError, ValueError, KeyError) as error:
        print(f"JRA collection failed: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
