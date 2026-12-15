"""Resolve race identity, reconcile official observations and build catalog records."""

from collections import defaultdict

from jra.extract import (
    calendar_zip, graded_details, graded_html, graded_pdf, listed_pdf, name_key, spring_program,
)
from jra.sources import read_json, source_bytes


FIELDS = ("date", "venue", "grade", "surface", "distanceMeters", "age", "sexes", "weight", "eligibility")
CATEGORIES = ("flatGraded", "jumpGraded", "listed", "importantOp")


class Registry:
    def __init__(self, records):
        self.records = records
        self.names = defaultdict(set)
        for race_id, race in sorted(records.items()):
            for name in (race["name"], race["shortName"], *race["aliases"], *race["formerNames"]):
                self.names[name_key(name)].add(race_id)

    def resolve(self, name):
        candidates = self.names.get(name_key(name), set())
        return next(iter(candidates)) if len(candidates) == 1 else None


def official_observations(manifest, snapshot, cache):
    year = manifest["year"]
    configured = {source["id"]: source["url"] for source in manifest["sources"]}
    documents = {}
    for source_id, parser in (
        ("graded-html", graded_html), ("graded-reference", graded_pdf),
        ("graded-calendar", calendar_zip), ("listed-reference", listed_pdf),
    ):
        documents[source_id] = parser(source_bytes(cache, snapshot, source_id), year)
    difficulties = []
    for source_id in configured:
        if source_id in {"graded-east", "graded-west"}:
            try:
                documents[source_id] = graded_details(source_bytes(cache, snapshot, source_id))
            except (OSError, ValueError) as error:
                difficulties.append({"source": source_id, "error": str(error)})
        elif source_id.startswith("spring-") and "/pdf/bangumi/" in configured[source_id] and source_id != "spring-g1-eligibility":
            try:
                documents[source_id] = spring_program(source_bytes(cache, snapshot, source_id), year)
            except (OSError, ValueError, KeyError, StopIteration) as error:
                difficulties.append({"source": source_id, "error": str(error)})
    return documents, difficulties


def resolve_documents(documents, registry):
    unresolved = []
    duplicate_rows = []
    resolved = {}
    for source, rows in documents.items():
        by_race = {}
        core = source in {"graded-html", "graded-reference", "listed-reference", "graded-calendar"}
        for row in rows:
            race_id = registry.resolve(row["name"])
            if race_id is None:
                if core or row["fields"].get("grade") in {"L", "GI", "GII", "GIII", "JGI", "JGII", "JGIII"}:
                    unresolved.append({"source": source, "name": row["name"], "location": row["location"],
                                       "candidates": sorted(registry.names.get(name_key(row["name"]), ())),
                                       "required": core})
                continue
            if race_id in by_race:
                duplicate_rows.append({"source": source, "raceId": race_id, "required": core,
                                       "locations": [by_race[race_id]["location"], row["location"]]})
                continue
            by_race[race_id] = row
        resolved[source] = by_race
    return resolved, unresolved, duplicate_rows


def apply_name_reviews(documents, reviews, snapshot):
    for entry in reviews.get("names", []):
        source = entry["source"]
        if snapshot.get(source, {}).get("sha256") != entry["sha256"]:
            raise ValueError(f"Name review source changed: {source}")
        rows = [row for row in documents[source]
                if row["location"] == entry["location"] and row["name"] == entry["extractedName"]]
        if len(rows) != 1:
            raise ValueError(f"Cannot apply reviewed name: {source} {entry['location']}")
        rows[0]["name"] = entry["name"]


def grade_category(grade):
    if grade.startswith("J"):
        return "jumpGraded"
    if grade == "L":
        return "listed"
    if grade == "OP":
        return "importantOp"
    return "flatGraded"


def eligibility_value(values, reviewed=None):
    badges = ("国際", "混合", "指定", "特指")
    categories, clauses = set(), set()
    for value in values:
        tokens = set(value.split("・"))
        if tokens <= set(badges):
            categories.update(tokens)
        else:
            clauses.add(value)
    if {"指定", "特指"} <= categories:
        reviewed_tokens = set((reviewed or "").split("・"))
        designation = reviewed_tokens & {"指定", "特指"}
        if len(designation) != 1:
            return None
        categories = (categories - {"指定", "特指"}) | designation
    return " / ".join(filter(None, ("・".join(badge for badge in badges if badge in categories), *sorted(clauses))))


def build_records(registry, resolved, reviews, snapshot, urls, year):
    lists = defaultdict(dict)
    for source in ("graded-html", "graded-reference", "graded-calendar"):
        for race_id, row in resolved[source].items():
            lists[source][race_id] = grade_category(row["fields"]["grade"])
    for race_id, row in resolved["listed-reference"].items():
        if row["category"] != "listedApplication":
            lists["listed-reference"][race_id] = "listed"

    included = {**lists["graded-html"], **lists["listed-reference"]}
    for race_id in reviews["importantOp"]:
        included.setdefault(race_id, "importantOp")

    conflicts = []
    missing_season_names = []
    used_corrections = set()
    editions = []
    races = []
    provenance = {}
    for race_id, category in sorted(included.items()):
        record = registry.records[race_id]
        evidence = defaultdict(list)
        locations = {}
        panel = resolved["listed-reference"].get(race_id)
        application = reviews["importantOp"].get(race_id, {})
        spring = {key: rows[race_id] for key, rows in resolved.items()
                  if key.startswith("spring-") and race_id in rows}

        def observe(source, location, fields):
            locations[source] = location
            for key, value in fields.items():
                evidence[key].append({"source": source, "location": location, "value": value})

        for source in ("graded-html", "graded-reference", "graded-calendar", "graded-east", "graded-west"):
            row = resolved.get(source, {}).get(race_id)
            if row:
                observe(source, row["location"], row["fields"])
        if panel:
            observe("listed-reference", panel["location"], panel["fields"])
        if application and category == "importantOp":
            for source in application["sources"]:
                if source not in snapshot or not snapshot[source].get("sha256"):
                    raise ValueError(f"Selection source unavailable: {source}")
            observe(application["sources"][0], application["evidence"], {"grade": "OP"})

        for source, row in spring.items():
            observe(source, row["location"], row["fields"])
        if panel and spring:
            # The annual listed sheet gives season-dependent historical examples.
            # Use the row only when an actual seasonal program confirms its date and venue.
            match = any(all(row["fields"].get(key) == panel["scheduleHint"][key] for key in ("date", "venue"))
                        for row in spring.values())
            if match:
                observe("listed-reference", panel["location"], {**panel["fields"], **panel["scheduleHint"]})
            else:
                missing_season_names.append({"raceId": race_id, "note": "Seasonal date or venue differs from annual listed sheet"})

        reference = resolved["graded-reference"].get(race_id)
        marker = reference.get("reviewMarker") if reference else None
        review_grade = {1: "GII", 2: "GIII"}.get(marker)
        if panel and panel["category"] == "listedApplication":
            review_grade = "L"
        if review_grade:
            locations["program-news"] = "grading applications"
            if marker:
                locations["graded-changes"] = "grading applications"

        corrections = reviews["corrections"].get(race_id, {})
        for field, correction in corrections.items():
            source = correction["source"]
            if snapshot.get(source, {}).get("sha256") != correction["sha256"]:
                raise ValueError(f"Review source changed for {race_id}/{field}")
            if field not in FIELDS or not correction["reason"] or not correction["location"]:
                raise ValueError(f"Invalid reviewed field: {race_id}/{field}")
            observe(source, correction["location"], {field: correction["value"]})
            used_corrections.add(race_id)

        published = race_id in lists["graded-html"] or bool(spring)
        edition = {"raceId": race_id, "year": year, "officialName": record["name"]}
        edition["publicationStatus"] = "confirmed" if published else "provisional"
        if review_grade:
            edition["gradeReview"] = {"requestedGrade": review_grade, "status": "pending"}
        for field in FIELDS:
            observations = evidence.get(field, [])
            values = list({repr(observation["value"]): observation["value"] for observation in observations}.values())
            if field == "eligibility" and values:
                reviewed = corrections.get(field, {}).get("value")
                value = eligibility_value(values, reviewed)
                edition[field] = {"state": "known", "value": value} if value else {"state": "unknown"}
                if not value:
                    conflicts.append({"raceId": race_id, "field": field, "observations": observations})
            elif field in corrections:
                edition[field] = {"state": "known", "value": corrections[field]["value"]}
                if len(values) > 1:
                    conflicts.append({"raceId": race_id, "field": field, "observations": observations,
                                      "resolution": corrections[field]["reason"]})
            elif field == "weight" and len(values) == 2 and "別定" in values and any(v in {"別定A", "別定B"} for v in values):
                edition[field] = {"state": "known", "value": next(v for v in values if v != "別定")}
            elif len(values) == 1:
                edition[field] = {"state": "known", "value": values[0]}
            else:
                edition[field] = {"state": "unknown" if published or values else "pending"}
                if len(values) > 1:
                    conflicts.append({"raceId": race_id, "field": field, "observations": observations})
        if application:
            locations.update({source: application["evidence"] for source in application["sources"]
                              if source not in locations})
        edition["sourceUrls"] = sorted(urls[source] for source in locations)
        editions.append(edition)
        races.append({**{key: record[key] for key in ("name", "shortName", "aliases", "formerNames")},
                      "id": race_id, "organizer": "jra", "country": "JP"})
        provenance[race_id] = {"category": category, "sources": locations, "fields": dict(evidence)}

    if used_corrections != reviews["corrections"].keys():
        raise ValueError("Unused correction IDs")
    return races, editions, lists, included, conflicts, provenance, missing_season_names


def merge_year(catalog, races, editions, year):
    old = {race["id"]: race for race in catalog["races"]}
    updated = {race["id"]: race for race in races}
    if any(old[race_id]["organizer"] != "jra" for race_id in old.keys() & updated.keys()):
        raise ValueError("A JRA race ID collides with a different organizer")
    def is_target(edition):
        return edition["year"] == year and old[edition["raceId"]]["organizer"] == "jra"

    retained = [edition for edition in catalog["editions"] if not is_target(edition)]
    stale_ids = {edition["raceId"] for edition in catalog["editions"] if is_target(edition)}
    live = {edition["raceId"] for edition in (*retained, *editions)}
    combined = {**{key: race for key, race in old.items() if key not in stale_ids or key in live}, **updated}
    return {**catalog, "races": sorted(combined.values(), key=lambda race: race["id"]),
            "editions": sorted((*retained, *editions), key=lambda entry: (entry["year"], entry["raceId"]))}


def read_inputs(folder):
    registry = Registry(read_json(folder.parent / "race-ids.json"))
    reviews = read_json(folder / "reviewed.json")
    if not set(reviews["importantOp"]) <= registry.records.keys():
        raise ValueError("Selection references an unregistered race")
    return registry, reviews
