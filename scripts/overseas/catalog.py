"""Create the overseas overlay from reviewed current programmes and actual Japanese starts."""

from collections import Counter
from copy import deepcopy
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from unicodedata import normalize

from jra.catalog import FIELDS
from jra.sources import source_bytes
from overseas.history import grouped_starts, parse_history
from route_catalog import classify, cohort_for, known, key_for_edge, unique_by


CONVERT = {"m": Decimal("1"), "yd": Decimal("0.9144"), "mi": Decimal("1609.344"), "f": Decimal("201.168")}
ORIGIN = "海外公式番組"
OPEN = ["female", "male", "gelding"]


def distance(raw):
    raw = dict(raw)
    metres = raw.pop("officialMeters", None)
    value = Decimal(str(raw["value"]))
    if value <= 0:
        raise ValueError("Nonpositive official distance")
    if metres is None and raw["unit"] == "m":
        metres = int(value)
    basis = "official" if metres is not None else "converted"
    if metres is None:
        metres = int((value * CONVERT[raw["unit"]]).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    return metres, {**raw, "basis": basis}


def wrap(value):
    return {"state": "known", "value": value} if value is not None else {"state": "pending"}


def make_race(row):
    return {
        "id": row["id"], "name": row["name"], "shortName": row.get("shortName", row["name"]),
        "formerNames": row.get("formerNames", []), "aliases": row.get("aliases", []),
        "country": row["country"], "organizer": "overseas",
        "overseas": {"localName": row["localName"], "selectionReason": row["reason"]},
    }


def make_records(row, year, urls):
    if row.get("date") and date.fromisoformat(row["date"]).year != year:
        raise ValueError(f"Foreign date belongs to another year: {row['id']}")
    if not (row.get("date") or row.get("month")) or not row.get("venue"):
        raise ValueError(f"Confirm the fixture before publishing: {row['id']}")
    if row.get("sexes") == ["female"] and row.get("routeFemale") is False:
        raise ValueError(f"Female-only route mismatch: {row['id']}")
    meters, origin = distance(row["distance"]) if row.get("distance") else (None, None)
    values = {**row, "distanceMeters": meters}
    edition = {
        "raceId": row["id"], "year": year, "officialName": row["name"], "organizerName": row["organizer"],
        **{field: wrap(values.get(field)) for field in FIELDS},
        "publicationStatus": "confirmed" if all(values.get(field) is not None for field in FIELDS) else "provisional",
        "sourceUrls": [urls[key] for key in row["sources"]],
        "gradeJurisdiction": row.get("gradeJurisdiction", "unconfirmed"),
    }
    if origin:
        edition["distanceOrigin"] = origin
    if row.get("month") and not row.get("date"):
        edition["scheduledMonth"] = row["month"]
    return make_race(row), edition


def historical_reference(config, group, year, urls):
    """Use a single reviewed edition, or the most recent official JRA start."""
    start = group["starts"][-1] if group else None
    source_year = config.get("year", start["year"] if start else None)
    if source_year is None or source_year >= year:
        raise ValueError(f"Invalid historical reference year: {config['id']}")
    data = {key: config[key] for key in ("month", "venue", "grade", "surface", "age", "sexes", "note") if key in config}
    sources = [urls[key] for key in config.get("sources", [])]
    if start and not sources:
        if source_year != start["year"]:
            raise ValueError(f"Reference year does not match the archived start: {config['id']}")
        sources.append(start["sourceUrl"])
        if start.get("grade") in ("G1", "G2", "G3"):
            data["grade"] = {"G1": "GI", "G2": "GII", "G3": "GIII"}[start["grade"]]
        months = {date.fromisoformat(row["date"]).month for row in group["starts"]}
        if len(months) == 1:
            data["month"] = next(iter(months))
        else:
            data["note"] = "確認した開催月に変動があるため、参考月を設定していません。"
    if not sources:
        raise ValueError(f"No official archive for {config['id']}")
    if config.get("distance"):
        data["distanceMeters"] = distance(config["distance"])[0]
    return {"year": source_year, **data, "sourceUrls": sorted(set(sources))}


def make_reference_records(identity, reference, year):
    return make_race(identity), {
        "raceId": identity["id"], "year": year, **{field: wrap(None) for field in FIELDS},
        "publicationStatus": "pending", "sourceUrls": [], "historicalReference": reference,
    }


def build_connection(config, year, urls, grouped, id_map):
    start, end = config["fromRaceId"], config["toRaceId"]
    kind = config["kind"]
    sources = [urls[x] for x in config.get("sources", [])]
    source_years = config.get("sourceYears", [])
    evidence = config.get("evidence", "")
    if config.get("fromHistory"):
        first = grouped[id_map[start]]["starts"]
        second = grouped[id_map[end]]["starts"]
        to_map = {(x["year"], x["horse"], x["affiliation"]): x for x in second}
        runs = [(a, to_map[a["year"], a["horse"], a["affiliation"]]) for a in first
                if (a["year"], a["horse"], a["affiliation"]) in to_map
                and a["date"] < to_map[a["year"], a["horse"], a["affiliation"]]["date"]]
        if len({a["horse"] for a, _ in runs}) < 2:
            raise ValueError(f"Insufficient repeated evidence: {start} → {end}")
        evidence = "同じ年にこの順で両競走へ出走した日本調教馬を確認。"
        evidence += "、".join(f"{a['year']}年 {a['horse']}" for a, _ in runs) + "。"
        sources = sorted({entry["sourceUrl"] for pair in runs for entry in pair})
        source_years = sorted({a["year"] for a, _ in runs})
    if not evidence or not source_years or not sources:
        raise ValueError(f"No evidence for {start} → {end}")
    edge = {
        "fromRaceId": start, "toRaceId": end, "year": year, "routeId": config["routeId"], "kind": kind,
        "evidence": evidence, "sourceUrls": sources, "sourceYears": source_years, "verificationStatus": "verified",
    }
    if config.get("entryConditions"):
        edge["entryConditions"] = config["entryConditions"]
    return edge


def assemble(baseline, year, registry, review, manifest, snapshot, cache, rules):
    urls = {source["id"]: source["url"] for source in manifest["sources"]}

    def load(key):
        if snapshot.get(key, {}).get("url") != urls[key]:
            raise ValueError(f"Snapshot URL does not match manifest: {key}")
        return source_bytes(cache, snapshot, key)

    years = list(range(year - 5, year))
    starts = []
    counts = {}
    for history_year in years:
        key = f"history-{history_year}"
        records = parse_history(load(key), history_year, urls[key])
        starts.extend(records)
        counts[history_year] = len(records)
    for item in review["localStarts"]:
        load(item["source"])
        if item["year"] not in years or date.fromisoformat(item["date"]).year != item["year"]:
            raise ValueError(f"Reviewed local start outside selection period: {item['horse']}")
        starts.append({**{key: value for key, value in item.items() if key != "source"},
                       "affiliation": "local", "sourceUrl": urls[item["source"]]})

    ids = unique_by(registry, "id")
    keys = unique_by(registry, "key")
    if any(not race_id.startswith("os-") for race_id in ids):
        raise ValueError("Overseas registry IDs must start with os-")
    editions_config = unique_by(review["editions"], "id")
    references = unique_by(review.get("historical", []), "id")
    reviewed_sources = {source for edition in editions_config.values() for source in edition["sources"]}
    reviewed_sources.update(source for entry in references.values() for source in entry.get("sources", []))
    reviewed_sources.update(source for edge in review["connections"] for source in edge.get("sources", []))
    for key in reviewed_sources:
        if key in review.get("manualSources", {}):
            if review["manualSources"][key]["url"] != urls[key]:
                raise ValueError(f"Reviewed source URL changed: {key}")
            continue
        actual = snapshot.get(key, {}).get("sha256")
        if not actual or actual != review["sourceHashes"].get(key):
            raise ValueError(f"Review the changed official source before build: {key}")
        load(key)
    grouped = grouped_starts(starts, review.get("aliases", {}), {key: entry["id"] for key, entry in keys.items()})
    by_key = {group["key"]: group for group in grouped}
    published = {}
    for identifier, entry in editions_config.items():
        published[identifier] = make_records({**ids[identifier], **entry}, year, urls)
    for identifier, entry in references.items():
        identity = ids[identifier]
        reference = historical_reference(entry, by_key.get(identity["key"]), year, urls)
        if identifier in published:
            published[identifier][1]["historicalReference"] = reference
        else:
            published[identifier] = make_reference_records(identity, reference, year)
    connections = [build_connection(cfg, year, urls, by_key, {key: entry["key"] for key, entry in ids.items()})
                   for cfg in review["connections"]]
    records = list(published.values())
    result = merge(baseline, year, ids, records, review, rules, connections)
    candidate_notes = review.get("candidateNotes", {})
    candidates = []
    for group in grouped:
        included = group["raceId"] in published
        default = "競走の現行体系・同一性の確認待ち。" if group["internationalGradeObserved"] else "国際GⅠ〜GⅢの日本調教馬出走としては確認外。"
        candidates.append({**{k: v for k, v in group.items() if k != "starts"},
                           "placement": ("current" if group["raceId"] in editions_config else "reference") if included else "excluded",
                           "included": included, "reason": ids[group["raceId"]]["reason"] if included else candidate_notes.get(group["key"], default)})
    eligible = [group for group in candidates if group["internationalGradeObserved"]]
    report = {
        "year": year, "historyRows": counts, "historyCoverageNote": "2026年は取得時点でJRAが掲載した分。各年度とも地方所属馬は個別確認分。",
        "actualStarts": sum(group["startCount"] for group in grouped), "candidateCount": len(grouped),
        "gradedCandidates": len(eligible), "gradedCandidatesIncluded": sum(group["included"] for group in eligible),
        "totalRaces": len(result["races"]), "overseasRaces": len(published),
        "observedCandidatesIncluded": sum(group["included"] for group in candidates),
        "currentFixtures": len(editions_config), "referenceFixtures": len(published) - len(editions_config),
        "countryCounts": dict(sorted(Counter(race["country"] for race, _ in records).items())),
        "gradeCounts": dict(sorted(Counter(known(e, "grade") or "pending" for _, e in records).items())),
        "confirmedCore": sum(all(known(e, key) is not None for key in ("date", "venue", "grade", "surface", "distanceMeters"))
                             for _, e in records),
        "fullyPublished": sum(e["publicationStatus"] == "confirmed" for _, e in records),
        "dayUnpublished": sum(known(e, "date") is None for _, e in records if e["publicationStatus"] != "pending"),
        "themes": {r["id"]: len([m for m in r["memberships"] if m["year"] == year])
                   for r in result["routes"] if r["id"].startswith("theme-os-")},
        "connections": dict(sorted(Counter(edge["kind"] for edge in connections).items())),
        "extraCandidates": review.get("extraCandidates", []), "unverifiedConnections": review.get("unverifiedConnections", []),
    }
    return result, {"years": years, "groups": grouped}, candidates, report


def member(edition, role, primary, sources):
    reference = edition.get("historicalReference") if edition["publicationStatus"] == "pending" else None
    classification = {"standing": "primary" if primary else "secondary", "method": "manual",
                      "status": "provisional" if reference else "confirmed", "role": role,
                      "reason": f"{ORIGIN}の過年度実績による参考所属。" if reference else f"{ORIGIN}と遠征テーマに基づく閲覧上の所属。",
                      "sourceUrls": sources}
    if reference:
        classification["sourceYear"] = reference["year"]
    return {"raceId": edition["raceId"], "year": edition["year"], "classification": classification}


def merge(baseline, year, ids, published, review, rules, connections):
    result = deepcopy(baseline)
    races = unique_by(result["races"], "id")
    for race_id in set(ids) & races.keys():
        if races[race_id]["organizer"] != "overseas":
            raise ValueError(f"Overseas ID collides with an existing organizer: {race_id}")
    themes = unique_by(review["themes"], "id")
    if any(not theme.startswith("theme-os-") for theme in themes):
        raise ValueError("Overseas themes must use the theme-os- prefix")
    result["editions"] = sorted([
        *[e for e in result["editions"] if e["year"] != year or e["raceId"] not in ids],
        *(e for _, e in published),
    ], key=lambda e: (e["year"], e["raceId"]))
    live = {e["raceId"] for e in result["editions"]}
    races.update({race["id"]: race for race, _ in published})
    result["races"] = sorted([r for r in races.values() if r["id"] not in ids or r["id"] in live], key=lambda r: r["id"])
    identities = [(r["country"], normalize("NFKC", r["overseas"]["localName"]).casefold())
                  for r in result["races"] if r.get("overseas")]
    if len(set(identities)) != len(identities):
        raise ValueError("Duplicate local race identity in the overseas catalogue")

    editions = unique_by([e for e in result["editions"] if e["year"] == year], "raceId")
    routes = unique_by(result["routes"], "id")
    for route_id, definition in themes.items():
        routes[route_id] = {
            **routes.get(route_id, {"memberships": []}), **{k: v for k, v in definition.items() if k != "domestic"},
            "parentId": None, "kind": "thematic",
            "criteria": {"age": None, "sexes": None, "surface": None, "distanceCategory": None},
        }
    for route in routes.values():
        if route["kind"] == "basic" or route["id"] in themes:
            route["memberships"] = [m for m in route["memberships"] if m["year"] != year or
                                    not m.get("classification", {}).get("reason", "").startswith(ORIGIN)]

    placements = {}
    configs = unique_by(review.get("historical", []), "id")
    for row in review["editions"]:
        archived = configs.get(row["id"], {})
        configs[row["id"]] = {**archived, **row, "themes": list(dict.fromkeys([*archived.get("themes", []), *row["themes"]]))}
    for _, edition in published:
        config = configs[edition["raceId"]]
        reference = edition.get("historicalReference", {}) if edition["publicationStatus"] == "pending" else {}
        cohort = cohort_for(known(edition, "age") or reference.get("age")) or config.get("routeAge")
        surface = known(edition, "surface") or reference.get("surface") or config.get("routeSurface")
        sexes = known(edition, "sexes") or reference.get("sexes")
        female = sexes == ["female"] if sexes else config.get("routeFemale", False)
        metres = known(edition, "distanceMeters") or reference.get("distanceMeters") or config.get("routeDistance")
        # Overseas three-year-old features belong to the ordinary turf distance routes.
        # The Japanese classic calendar cutoff is unrelated to them.
        primary, secondary = classify(edition["raceId"], cohort, surface, metres, female,
                                      known(edition, "date"), known(edition, "grade"), rules,
                                      {edition["raceId"]: "basic-u3-turf-middle"} if reference and cohort == "u3"
                                      and surface == "turf" and metres and metres >= 1800 else {}, "01")
        if not primary and not reference:
            raise ValueError(f"Missing supported route for {edition['raceId']}")
        role = "target" if (known(edition, "grade") or reference.get("grade")) == "GI" else "participant"
        sources = reference.get("sourceUrls", edition["sourceUrls"])
        if primary:
            for route_id in [primary, *secondary]:
                routes[route_id]["memberships"].append(member(edition, role, route_id == primary, sources))
        for route_id in config["themes"]:
            placements[route_id, edition["raceId"]] = (role, sources)
    for route_id, definition in themes.items():
        for domestic in definition.get("domestic", []):
            placements[route_id, domestic] = ("prep", editions[domestic]["sourceUrls"])
    for edge in connections:
        if edge["routeId"] not in themes:
            raise ValueError("Overseas edges require a declared overseas theme")
        for endpoint, role in (("fromRaceId", "prep"), ("toRaceId", "target")):
            pair = edge["routeId"], edge[endpoint]
            earlier_role, earlier = placements.get(pair, (role, []))
            placements[pair] = ("target" if "target" in {earlier_role, role} else "prep", sorted(set(earlier + edge["sourceUrls"])))
    for (route_id, race_id), (role, sources) in sorted(placements.items()):
        routes[route_id]["memberships"].append(member(editions[race_id], role, False, sources))
    for route in routes.values():
        route["memberships"].sort(key=lambda m: (m["year"], m["raceId"]))
    result["routes"] = list(routes.values())
    old_edges = [e for e in result["connections"] if e["year"] != year or e["routeId"] not in themes]
    result["connections"] = sorted([*old_edges, *connections], key=lambda e: (e["year"], key_for_edge(e)))
    return result

