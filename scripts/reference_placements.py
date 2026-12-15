"""Apply reviewed previous-season placements and separately confirmed meeting information."""

import argparse
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from catalog_io import atomic_json, update_lock
from jra.sources import read_json


ROOT = Path(__file__).resolve().parents[1]


def apply_placements(catalog, year, organizer=None, *, strict=False):
    path = ROOT / "data" / "reference-placements" / f"{year}.json"
    if not path.is_file():
        return catalog
    return apply_review(catalog, year, read_json(path), organizer, strict=strict)


def apply_review(catalog, year, review, organizer=None, *, strict=False):
    races = {race["id"]: race for race in catalog["races"]}
    editions = {edition["raceId"]: edition for edition in catalog["editions"] if edition["year"] == year}
    for identifier, record in review.items():
        edition = editions.get(identifier)
        if edition is None:
            if strict:
                raise ValueError(f"Unknown race edition: {identifier}")
            continue
        if organizer and races[identifier]["organizer"] != organizer:
            continue
        if races[identifier]["name"] != record["name"]:
            raise ValueError(f"Review race identity: {identifier}")
        if reference := record.get("reference"):
            current = edition.get("historicalReference", {})
            if current.get("year", 0) <= reference["year"]:
                earlier = current if current.get("year") == reference["year"] else {}
                edition["historicalReference"] = {**earlier, **reference, "sourceUrls": list(dict.fromkeys(
                    [*earlier.get("sourceUrls", []), *reference["sourceUrls"]]))}
        if confirmed := record.get("confirmed"):
            venue = edition["venue"]
            if venue["state"] != "known":
                edition["venue"] = {"state": "known", "value": confirmed["venue"]}
            if edition["venue"]["value"] != confirmed["venue"]:
                continue
            date = edition["date"].get("value")
            if confirmed.get("date") and date is None and "meetingDates" not in edition:
                date = confirmed["date"]
                edition["date"] = {"state": "known", "value": date}
                edition["scheduledMonth"] = int(date[5:7])
            if meeting := confirmed.get("meetingDates"):
                month = int(meeting["start"][5:7])
                if (date is None or meeting["start"] <= date <= meeting["end"]) and edition.get("scheduledMonth", month) == month:
                    edition.setdefault("meetingDates", meeting)
                    edition.setdefault("scheduledMonth", month)
            if edition["publicationStatus"] == "pending":
                edition["publicationStatus"] = "provisional"
            edition["sourceUrls"] = list(dict.fromkeys([*edition["sourceUrls"], *confirmed["sourceUrls"]]))
    return catalog


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--year", type=int, default=2027)
    parser.add_argument("--catalog", type=Path, default=ROOT / "data" / "catalog.json")
    parser.add_argument("--apply", action="store_true", help="Write the validated catalog in place")
    args = parser.parse_args()
    with update_lock(args.catalog):
        original = read_json(args.catalog)
        candidate = apply_placements(read_json(args.catalog), args.year, strict=True)
        with TemporaryDirectory() as directory:
            path = Path(directory) / "catalog.json"
            atomic_json(path, candidate)
            subprocess.run(["node", str(ROOT / "scripts" / "validate-data.ts"), str(path)], check=True)
        updates = sum(a != b for a, b in zip(original["editions"], candidate["editions"], strict=True))
        if args.apply and updates:
            atomic_json(args.catalog, candidate)
        print(f"Reference placement changes: {updates}; {'applied' if args.apply else 'verification only'}")


if __name__ == "__main__":
    main()
