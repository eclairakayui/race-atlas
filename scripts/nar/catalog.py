"""Reconcile official observations, retain stable IDs, and merge the NAR season."""

from collections import Counter
from copy import deepcopy

from jra.catalog import FIELDS, Registry
from jra.extract import race_name
from jra.sources import source_bytes
from nar.extract import CENTRAL_VENUES, annual_html, exchange_pdf, first_quarter_pdf, organizers_html
from route_catalog import classify, cohort_for, key_for_edge, known, unique_by


def by_name(rows):
    result = {race_name(row["name"]): row for row in rows}
    if len(result) != len(rows):
        raise ValueError("Duplicate normalized race names in an official source")
    return result


def compare(row, reference, keys):
    return [{"race": row["name"], "field": key, "annual": row[key], "reference": reference[key]}
            for key in keys if row[key] is not None and row[key] != reference[key]]


def match_registry(races, organizer):
    return Registry({race["id"]: {**race, "formerNames": race.get("formerNames", [])}
                     for race in races if race["organizer"] == organizer})


def assemble(catalog, year, cache, snapshot, manifest, ids, reviewed, rules):
    urls = {source["id"]: source["url"] for source in manifest["sources"]}

    def load(key):
        if snapshot.get(key, {}).get("url") != urls[key]:
            raise ValueError(f"Snapshot URL differs from manifest: {key}")
        return source_bytes(cache, snapshot, key)

    annual = by_name(annual_html(load("nar-annual"), year))
    local_ref = by_name(exchange_pdf(load("jra-exchange"), year))
    quarter = by_name(first_quarter_pdf(load("nar-jan-mar"), year))
    hosts = organizers_html(load("nar-organizers"))
    # Reviewed relationships refer to the actual bytes of each authority, including historical diagrams.
    for item in (*reviewed["connections"], *reviewed["candidates"]):
        if snapshot.get(item["source"], {}).get("sha256") != item["sourceSha256"]:
            raise ValueError(f"Review source changed: {item['source']}")
        load(item["source"])

    all_races = unique_by(catalog["races"], "id")
    stored = unique_by([row for row in catalog["editions"] if row["year"] == year], "raceId")
    jra_registry = match_registry(all_races.values(), "jra")
    existing_local = match_registry(all_races.values(), "local")
    nar_registry = Registry(ids)
    central = {key for key, row in annual.items() if row["venue"] in CENTRAL_VENUES
               or row["venue"] is None and jra_registry.resolve(row["name"])}
    conflicting_hosts = central & local_ref.keys()
    if conflicting_hosts:
        raise ValueError(f"Rows conflict on central/local venue: {sorted(conflicting_hosts)}")
    local = annual.keys() - central
    phase_four_ids = set(ids)
    if any(not race_id.startswith("nar-") for race_id in phase_four_ids):
        raise ValueError("The NAR registry must use nar- IDs")
    if any(all_races[race_id]["organizer"] != "local" for race_id in phase_four_ids & all_races.keys()):
        raise ValueError("An NAR race ID collides with another organizer")

    errors = {
        "missingFromAnnualList": sorted(local_ref.keys() - local),
        "missingFromReference": sorted(local - local_ref.keys()),
        "firstQuarterCoverage": sorted((local & {key for key, row in annual.items() if row["month"] <= 3}) ^ quarter.keys()),
        "mismatches": [],
        "unresolvedIds": [],
        "duplicateIds": [],
        "unexpectedJraGrades": [],
        "basicClassification": [],
    }
    mismatches = errors["mismatches"]
    central_ids, local_ids = {}, {}
    races, editions, exclusions = [], [], []
    for key, row in annual.items():
        if key in central:
            identifier = jra_registry.resolve(row["name"])
            edition = stored.get(identifier)
            if not edition:
                errors["unresolvedIds"].append(row["name"])
                continue
            if identifier in central_ids:
                errors["duplicateIds"].append(identifier)
            central_ids[identifier] = row
            reference = {field: known(edition, field) for field in ("date", "venue", "distanceMeters", "grade", "surface")}
            reference["review"] = edition.get("gradeReview", {}).get("requestedGrade")
            mismatches.extend(compare({**row, "surface": "dirt"}, reference, tuple(reference)))
            if bool(row["review"]) != bool(reference["review"]):
                mismatches.append({"race": row["name"], "field": "gradeReview", "annual": row["review"], "catalog": reference["review"]})
            continue

        reference = local_ref.get(key)
        if not reference:
            continue
        mismatches.extend(compare(row, reference, ("date", "venue", "distanceMeters")))
        grade = row["grade"]
        if grade:
            if re_suffix(grade) != reference["tier"]:
                mismatches.append({"race": row["name"], "field": "gradeTier", "annual": grade, "reference": reference["tier"]})
        elif reference["tier"] is not None:
            mismatches.append({"race": row["name"], "field": "gradeTier", "annual": None, "reference": reference["tier"]})
        if row["femaleOnly"] != (reference["sexes"] == ["female"]):
            mismatches.append({"race": row["name"], "field": "sexes", "annualFemaleOnly": row["femaleOnly"], "reference": reference["sexes"]})
        expected_age_group = {2: "age_2", 3: "age_3"}.get(reference["age"].get("max"))
        if expected_age_group != (row["ageGroup"] if row["ageGroup"].startswith("age_") else None):
            mismatches.append({"race": row["name"], "field": "age", "annual": row["ageGroup"], "reference": reference["age"]})
        if not grade:
            exclusions.append({"name": row["name"], "reason": "JRAオープン交流競走。両公式一覧に格付けの記載なし。"})
            continue
        identifier = nar_registry.resolve(row["name"])
        if not identifier or reference["venue"] not in hosts:
            errors["unresolvedIds"].append(row["name"])
            continue
        stored_names = existing_local.names.get(race_name(row["name"]), set())
        if identifier in local_ids or jra_registry.resolve(row["name"]) or stored_names - {identifier}:
            errors["duplicateIds"].append(identifier)
        local_ids[identifier] = row
        first = quarter.get(key)
        if first:
            mismatches.extend(compare(row, first, ("date", "venue", "distanceMeters", "grade")))
            mismatches.extend(compare(reference, first, ("age", "sexes")))
        sources = [urls[key] for key in ("nar-annual", "jra-exchange", "nar-organizers")]
        if first:
            sources.append(urls["nar-jan-mar"])
        values = {**reference, "grade": grade, "surface": "dirt", "weight": first["weight"] if first else None}
        edition = {
            "raceId": identifier, "year": year, "officialName": row["name"], "organizerName": hosts[reference["venue"]],
            **{field: {"state": "known", "value": values[field]} if values.get(field) is not None else {"state": "pending"}
               for field in FIELDS},
            "publicationStatus": "provisional", "sourceUrls": sources,
        }
        if first:
            edition["gradeProvisional"] = True
        if row["review"]:
            edition["gradeReview"] = {"requestedGrade": row["review"], "status": "pending"}
        races.append({"id": identifier, **ids[identifier], "organizer": "local", "country": "JP"})
        editions.append(edition)

    jra_dirt_grades = {race_id for race_id, edition in stored.items()
                       if all_races[race_id]["organizer"] == "jra" and known(edition, "surface") == "dirt"
                       and known(edition, "grade") in {"GI", "GII", "GIII"}}
    errors["unexpectedJraGrades"] = sorted(jra_dirt_grades - central_ids.keys())
    report = {
        "year": year, "errors": errors, "annualRows": len(annual), "referenceLocalRows": len(local_ref),
        "centralMatches": sorted(central_ids), "withoutGrade": exclusions,
        "reviewedCandidates": reviewed["candidates"],
        "gradeCounts": {
            "central": dict(sorted(Counter(row["grade"] for row in central_ids.values()).items())),
            "local": dict(sorted(Counter(row["grade"] for row in local_ids.values()).items())),
        },
        "missingConditions": {entry["raceId"]: [field for field in FIELDS if known(entry, field) is None] for entry in editions},
        "provisionalGrades": sorted(entry["raceId"] for entry in editions if entry.get("gradeProvisional")),
        "gradeReviews": {race_id: row["review"] for race_id, row in central_ids.items() if row["review"]},
    }
    if any(errors.values()):
        return None, report
    proposal = merge(catalog, year, races, editions, ids, reviewed, urls, central_ids, rules)
    report.update(coverage(proposal, year, editions, errors))
    return proposal, report


def re_suffix(grade):
    return grade.removeprefix("Jpn") if grade.startswith("Jpn") else grade.removeprefix("G")


def membership(edition, standing, method, reason, role, sources):
    return {
        "raceId": edition["raceId"], "year": edition["year"],
        "classification": {
            "standing": standing, "method": method, "status": "confirmed", "role": role,
            "reason": reason, "sourceUrls": sources,
        },
    }


THEMES = (
    ("theme-dg-juvenile", "2歳ダート主要路線", "全日本2歳優駿など、2歳ダートの交流重賞。", 2, 2),
    ("theme-dg-classic", "3歳ダート三冠", "羽田盃・東京ダービー・ジャパンダートクラシックと公式資料に掲載された前哨戦。", 3, 3),
    ("theme-dg-u3-sprint", "3歳ダート短距離路線", "3歳の短距離ダートで施行される交流重賞。", 3, 3),
    ("theme-dg-spring-mile", "春のダートマイル路線", "フェブラリーステークスとかしわ記念を含む上半期のダートマイル重賞。", 3, None),
    ("theme-dg-spring-middle", "春・夏のダート中距離路線", "川崎記念・帝王賞を含む1〜8月の中距離ダート重賞。", 3, None),
    ("theme-dg-autumn-middle", "秋・冬のダート中距離路線", "JBCクラシック・チャンピオンズカップ・東京大賞典を含む9〜12月の中距離ダート重賞。", 3, None),
    ("theme-dg-sprint", "ダートスプリント路線", "JBCスプリント・さきたま杯を含む古馬の短距離ダート重賞。", 3, None),
    ("theme-dg-fillies", "ダート牝馬路線", "関東オークス、JBCレディスクラシックなど牝馬限定のダート交流重賞。", None, None),
)


def thematic_ids(edition):
    cohort = cohort_for(known(edition, "age"))
    distance = known(edition, "distanceMeters")
    date = known(edition, "date")
    female = known(edition, "sexes") == ["female"]
    if cohort == "u2":
        yield "theme-dg-juvenile"
    if female:
        yield "theme-dg-fillies"
    if distance is None or date is None:
        return
    month = int(date[5:7])
    if cohort == "u3" and distance < 1500:
        yield "theme-dg-u3-sprint"
    if cohort == "adult" and not female:
        if distance < 1500:
            yield "theme-dg-sprint"
        elif distance < 1800 and month <= 6:
            yield "theme-dg-spring-mile"
        elif distance >= 1800:
            yield "theme-dg-spring-middle" if month <= 8 else "theme-dg-autumn-middle"


def build_connections(year, reviewed, urls):
    edges = []
    for row in reviewed["connections"]:
        kind = row["kind"]
        source = urls[row["source"]] + row.get("fragment", "")
        edge = {
            "year": year, "routeId": row["routeId"], "fromRaceId": row["fromRaceId"], "toRaceId": row["toRaceId"],
            "kind": kind, "evidence": row["evidence"], "sourceUrls": [source], "sourceYears": [row["sourceYear"]],
            "verificationStatus": "verified",
        }
        if row.get("entryConditions"):
            edge["entryConditions"] = row["entryConditions"]
        edges.append(edge)
    if len({key_for_edge(edge) for edge in edges}) != len(edges):
        raise ValueError("Duplicate reviewed NAR relationship")
    return edges


def merge(catalog, year, local_races, local_editions, ids, reviewed, urls, central, rules):
    result = deepcopy(catalog)
    local_ids = set(ids)
    new_races = {race["id"]: race for race in local_races}
    result["editions"] = sorted([
        *[edition for edition in result["editions"] if edition["year"] != year or edition["raceId"] not in local_ids],
        *local_editions,
    ], key=lambda row: (row["year"], row["raceId"]))
    live = {edition["raceId"] for edition in result["editions"]}
    all_races = {race["id"]: race for race in result["races"] if race["id"] not in local_ids or race["id"] in live}
    result["races"] = sorted({**all_races, **new_races}.values(), key=lambda row: row["id"])
    editions = {edition["raceId"]: edition for edition in result["editions"] if edition["year"] == year}
    routes = unique_by(result["routes"], "id")
    theme_ids = {row[0] for row in THEMES}
    for route_id, name, description, lower, higher in THEMES:
        definition = {
            "id": route_id, "name": name, "parentId": None, "kind": "thematic",
            "criteria": {"age": ({"min": lower, **({"max": higher} if higher else {})} if lower else None),
                         "sexes": ["female"] if route_id == "theme-dg-fillies" else None,
                         "surface": "dirt", "distanceCategory": None},
            "description": description,
        }
        routes[route_id] = {**routes.get(route_id, {"memberships": []}), **definition}
    for route in routes.values():
        if route["id"] in theme_ids or route.get("kind") == "basic":
            route["memberships"] = [m for m in route["memberships"]
                                    if m["year"] != year or not (
                                        m.get("classification", {}).get("reason", "").startswith("NAR資料で確認した")
                                        or route["id"] in theme_ids and m.get("classification", {}).get("reason", "").startswith("ダートグレード資料")
                                    )]
    for edition in local_editions:
        race_id = edition["raceId"]
        primary, secondary = classify(race_id, cohort_for(known(edition, "age")), "dirt", known(edition, "distanceMeters"),
                                      known(edition, "sexes") == ["female"], known(edition, "date"), known(edition, "grade"),
                                      rules, {}, None)
        if not primary:
            raise ValueError(f"No basic category for {race_id}")
        role = "target" if known(edition, "grade") in {"GI", "JpnI"} else "participant"
        for route_id in [primary, *secondary]:
            routes[route_id]["memberships"].append(membership(
                edition, "primary" if route_id == primary else "secondary", "automatic",
                "NAR資料で確認した開催条件と、既存の基本路線分類規則による所属。", role, edition["sourceUrls"],
            ))
    placements = {}
    for race_id in [*central, *(edition["raceId"] for edition in local_editions)]:
        edition = editions[race_id]
        for route_id in thematic_ids(edition):
            role = "target" if known(edition, "grade") in {"GI", "JpnI"} else "participant"
            placements[(route_id, race_id)] = (role, edition["sourceUrls"])
    for race_id in reviewed["classicTargets"]:
        placements[("theme-dg-classic", race_id)] = ("target", [urls["nar-structure"]])
    edges = build_connections(year, reviewed, urls)
    for edge in edges:
        for endpoint, role in (("fromRaceId", "prep"), ("toRaceId", "target")):
            race_id = edge[endpoint]
            key = (edge["routeId"], race_id)
            prior, sources = placements.get(key, (role, []))
            placements[key] = ("target" if "target" in {prior, role} else "prep", sorted(set(sources + edge["sourceUrls"])))
    for route_id, race_id in reviewed["additionalMembers"]:
        placements[(route_id, race_id)] = ("participant", editions[race_id]["sourceUrls"])
    for (route_id, race_id), (role, sources) in sorted(placements.items()):
        route = routes[route_id]
        if any(m["year"] == year and m["raceId"] == race_id for m in route["memberships"]):
            continue
        route["memberships"].append(membership(
            editions[race_id], "secondary", "manual",
            "ダートグレード資料の競走体系、開催条件または公式ステップ資料に基づく表示上の所属。", role, sources,
        ))
    for route in routes.values():
        route["memberships"].sort(key=lambda row: (row["year"], row["raceId"]))
    result["routes"] = list(routes.values())
    # Route IDs above are reserved for this importer; all previous Phase 2 connections use other routes.
    kept_edges = [edge for edge in result["connections"] if edge["year"] != year or edge["routeId"] not in theme_ids]
    result["connections"] = sorted([*kept_edges, *edges], key=lambda entry: (entry["year"], key_for_edge(entry)))
    return result


def coverage(catalog, year, local_editions, errors):
    local = {edition["raceId"]: edition for edition in local_editions}
    memberships = {race_id: [] for race_id in local}
    themes = {row[0]: row[1] for row in THEMES}
    themes_count = {}
    for route in catalog["routes"]:
        members = [member for member in route["memberships"] if member["year"] == year]
        if route["id"] in themes:
            themes_count[route["id"]] = {"name": themes[route["id"]], "members": len(members)}
        if route.get("kind") == "basic":
            for member in members:
                if member["raceId"] in local and member["classification"]["standing"] == "primary":
                    memberships[member["raceId"]].append(route)
    for race_id, routes in memberships.items():
        female = known(local[race_id], "sexes") == ["female"]
        if len(routes) != 1 or (cohort_for(known(local[race_id], "age")) != "u2"
                               and (routes[0]["criteria"].get("sexes") == ["female"]) != female):
            errors["basicClassification"].append(race_id)
    new_edges = [edge for edge in catalog["connections"] if edge["year"] == year and edge["routeId"] in themes]
    return {
        "localRaceCount": len(local), "catalogRaceCount": len(catalog["races"]), "themes": themes_count,
        "connectionCounts": dict(sorted(Counter(edge["kind"] for edge in new_edges).items())),
        "currentYearOfficialConditions": sum(edge["sourceYears"] == [year] for edge in new_edges),
    }

