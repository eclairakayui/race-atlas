"""Compare catalog editions with independent official lists and with the prior catalog."""

from collections import Counter, defaultdict
from difflib import SequenceMatcher
from itertools import combinations

from jra.catalog import CATEGORIES, FIELDS, grade_category
from jra.extract import name_key


def known(edition, field):
    item = edition.get(field) or {}
    return item.get("value") if item.get("state") == "known" else None


def target_editions(catalog, year):
    ids = {race["id"] for race in catalog["races"] if race["organizer"] == "jra"}
    return [edition for edition in catalog["editions"]
            if edition["year"] == year and edition["raceId"] in ids]


def audit(catalog, year, lists, resolved, included, selections):
    races = {race["id"]: race for race in catalog["races"]}
    records = target_editions(catalog, year)
    editions = {edition["raceId"]: edition for edition in records}
    actual = {race_id: grade_category(grade) if (grade := known(edition, "grade")) else "unknown"
              for race_id, edition in editions.items()}
    expected = defaultdict(set)
    for source in ("graded-html", "graded-reference", "graded-calendar"):
        for race_id, category in lists[source].items():
            expected[category].add(race_id)
    expected["listed"].update(lists["listed-reference"])
    expected["importantOp"].update(race_id for race_id in selections if included.get(race_id) == "importantOp")
    audits = {}
    for category in CATEGORIES:
        registered = {race_id for race_id, value in actual.items() if value == category}
        audits[category] = {
            "officialOrSelectedCount": len(expected[category]),
            "registeredCount": len(registered),
            "missingIds": sorted(expected[category] - registered),
            "unexpectedIds": sorted(registered - expected[category]),
        }
    reference_differences = {}
    html_ids = set(lists["graded-html"])
    for source in ("graded-reference", "graded-calendar"):
        source_ids = set(lists[source])
        reference_differences[source] = {
            "missingFromHtml": sorted(source_ids - html_ids),
            "missingFromReference": sorted(html_ids - source_ids),
        }

    comparison = []
    for source in ("graded-html", "graded-reference", "graded-calendar", "listed-reference"):
        for race_id, row in resolved[source].items():
            if race_id not in editions:
                continue
            for field, expected_value in row["fields"].items():
                actual_value = known(editions[race_id], field)
                if field == "weight" and expected_value == "別定" and actual_value in {"別定A", "別定B"}:
                    continue
                if actual_value != expected_value:
                    comparison.append({"raceId": race_id, "source": source, "location": row["location"],
                                       "field": field, "expected": expected_value, "actual": actual_value})

    suspects = []
    for first, second in combinations(sorted(editions), 2):
        first_race, second_race = races[first], races[second]

        def names(race):
            return {name_key(name) for name in (race["name"], race["shortName"], *race["aliases"],
                                                *race.get("formerNames", []))}

        shared = sorted(names(first_race) & names(second_race))
        left, right = editions[first], editions[second]
        day = known(left, "date")
        same_event = bool(day and day == known(right, "date") and known(left, "venue") == known(right, "venue"))
        similar = same_event and SequenceMatcher(None, name_key(first_race["name"]),
                                                  name_key(second_race["name"])).ratio() >= 0.92
        if shared or similar:
            suspects.append({"raceIds": [first, second], "sharedNames": shared, "similarAtSameMeeting": similar})

    return {
        "coverage": audits,
        "referenceDifferences": reference_differences,
        "fieldMismatches": comparison,
        "duplicateRaceIds": sorted(race_id for race_id, count in
                                   Counter(race["id"] for race in catalog["races"]).items() if count > 1),
        "duplicateEditionIds": sorted(race_id for race_id, count in
                                      Counter(entry["raceId"] for entry in records).items() if count > 1),
        "suspectedDuplicateIds": suspects,
        "missingRequiredFields": [{"raceId": race_id, "fields": [key for key in (*FIELDS, "officialName")
                                                                  if not edition.get(key)]}
                                  for race_id, edition in sorted(editions.items())
                                  if any(not edition.get(key) for key in (*FIELDS, "officialName"))],
        "withoutSources": sorted(race_id for race_id, edition in editions.items() if not edition.get("sourceUrls")),
        "unconfirmedFields": {race_id: {field: edition[field]["state"] for field in FIELDS
                                        if field in edition and edition[field]["state"] in {"pending", "unknown"}}
                              for race_id, edition in sorted(editions.items())
                              if any(edition.get(field, {}).get("state") in {"pending", "unknown"} for field in FIELDS)},
        "gradeReviews": {race_id: edition["gradeReview"] for race_id, edition in sorted(editions.items())
                         if "gradeReview" in edition},
        "counts": {
            "grade": dict(sorted(Counter(known(entry, "grade") or "unknown" for entry in records).items())),
            "surface": dict(sorted(Counter(known(entry, "surface") or "unknown" for entry in records).items())),
            "publicationStatus": dict(sorted(Counter(entry["publicationStatus"] for entry in records).items())),
        },
    }


def difference(before, after, year):
    def views(catalog):
        return {
            "races": {race["id"]: race for race in catalog["races"] if race["organizer"] == "jra"},
            "editions": {entry["raceId"]: entry for entry in target_editions(catalog, year)},
        }

    old, new = views(before), views(after)
    changes = {}
    for collection in old:
        left, right = old[collection], new[collection]
        changes[collection] = {
            "added": sorted(right.keys() - left.keys()),
            "removed": sorted(left.keys() - right.keys()),
            "changed": {key: {field: {"before": left[key].get(field), "after": right[key].get(field)}
                              for field in sorted(left[key].keys() | right[key].keys())
                              if left[key].get(field) != right[key].get(field)}
                        for key in sorted(left.keys() & right.keys()) if left[key] != right[key]},
        }
    return changes


def hard_failures(report):
    return any((
        any(item["required"] for item in report["unresolvedNames"]),
        any(item["required"] for item in report["duplicateSourceRows"]),
        any(entry["missingIds"] or entry["unexpectedIds"] for entry in report["coverage"].values()),
        any(any(entry.values()) for entry in report["referenceDifferences"].values()),
        report["duplicateRaceIds"], report["duplicateEditionIds"], report["suspectedDuplicateIds"],
        report["missingRequiredFields"], report["withoutSources"],
        report["failedSeasonalSources"],
    ))
