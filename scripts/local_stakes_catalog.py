"""Construct the independently owned local-stakes overlay."""

from collections import Counter
from copy import deepcopy

from jra.catalog import FIELDS
from local_stakes import independent, jbc_references, key, kochi_program, load_calendars, name_key, regional_details
from nar.extract import organizers_html
from route_catalog import classify, cohort_for, key_for_edge, unique_by


REGIONS = {"hokkaido": "北海道", "iwate": "岩手", "nankan": "南関東", "kanazawa": "金沢",
           "tokai": "東海", "hyogo": "兵庫", "kochi": "高知", "saga": "佐賀"}
ORIGIN = "地方独自重賞の公式日程・番組"


def collect_rows(assets, year, manifest, reviewed):
    archive, current, covered, errors = load_calendars(assets, year, manifest)
    details = regional_details(assets, year - 1)
    kochi = reviewed.get("kochiProgram")
    weights, prizes = kochi_program(assets(kochi["source"])) if kochi else ({}, {})
    for calendar in (archive, current):
        for row in calendar.values():
            for supplement in details.get((row["venue"], row["date"]), []):
                # A sponsor is permissible only with a unique race name on the same card.
                race = name_key(row["name"])
                matches = [name for name in supplement["names"] if race == name or race in name]
                if not matches:
                    continue
                if supplement.get("firstPrizeYen"):
                    row.setdefault("firstPrizeYen", supplement["firstPrizeYen"])
                if supplement.get("exchange") and not row.get("exchange"):
                    row["exchange"] = supplement["exchange"]
                row["sources"] = sorted(set(row["sources"] + [supplement["source"]]))
            if kochi and row["region"] == "kochi" and row["date"] and kochi["from"] <= row["date"] <= kochi["through"]:
                race = name_key(row["name"])
                for field, table in (("weight", weights), ("firstPrizeYen", prizes)):
                    values = [value for name, value in table.items() if name == race or name.endswith(race)]
                    if len(values) == 1:
                        row.setdefault(field, values[0])
                        row["sources"] = sorted(set(row["sources"] + [kochi["source"]]))
    for race_key, correction in reviewed.get("eligibilityDetails", {}).items():
        for calendar in (archive, current):
            row = calendar.get(race_key)
            if row and row["date"] == correction["date"]:
                row.update(correction["fields"])
                row["sources"] = sorted(set(row["sources"] + [correction["source"]]))
    return archive, current, covered, errors


def reconcile_ids(archive, current, reviewed):
    def canonicalize(calendar):
        canonical = {}
        for race_key, row in calendar.items():
            if not independent(row):
                continue
            original = reviewed.get("aliases", {}).get(race_key, race_key)
            if original in canonical:
                raise ValueError(f"Two entries resolve to the same race: {original}")
            canonical[original] = row
        return canonical

    archive, current = canonicalize(archive), canonicalize(current)
    selected = {}
    for race_key in sorted(archive.keys() | current.keys()):
        if race_key in current:
            selected[race_key] = (current[race_key], archive.get(race_key), True)
        elif race_key not in reviewed.get("excluded", {}):
            selected[race_key] = (archive[race_key], archive[race_key], False)
    return selected


def registry_proposal(existing, selected):
    occupied = {entry["key"] for entry in existing}
    number = max([int(entry["id"].removeprefix("local-")) for entry in existing] or [0])
    proposed = list(existing)
    for race_key, (row, _, _) in selected.items():
        if race_key not in occupied:
            number += 1
            proposed.append({"id": f"local-{number:04d}", "key": race_key, "name": row["name"]})
    return proposed


def assemble(catalog, year, assets, manifest, registry, reviewed, urls, rules):
    archive, current, covered, discrepancies = collect_rows(assets, year, manifest, reviewed)
    unique_by(registry, "id")
    selected = reconcile_ids(archive, current, reviewed)
    proposal = registry_proposal(registry, selected)
    if discrepancies or len(proposal) != len(registry):
        return None, {"sourceDiscrepancies": discrepancies, "unresolvedIds": sorted(
            row["key"] for row in proposal[len(registry):])}, proposal
    identities = unique_by(registry, "key")
    existing = {name_key(name) for race in catalog["races"] if race["organizer"] == "local"
                and not race["id"].startswith("local-")
                for name in [race["name"], *race.get("aliases", []), *race.get("formerNames", [])]}
    overlap = [race_key for race_key, (row, _, _) in selected.items() if name_key(row["name"]) in existing]
    if overlap:
        raise ValueError(f"Independent stakes overlap the dirt-grade catalogue: {overlap}")
    organizers = organizers_html(assets("nar-organizers"))
    # These venues share a merged organizer cell with their district's other course.
    organizers.update(水沢=organizers["盛岡"], 姫路=organizers["園田"])
    reports = {"year": year, "nationalMonths": {str(y): sorted(months) for y, months in covered.items()},
               "sourceDiscrepancies": discrepancies, "dirtGradeDuplicates": overlap, "unresolvedIds": [],
               "regions": {}, "unclassified": [], "excluded": reviewed.get("excluded", {}),
               "candidates": reviewed.get("candidates", []), "themes": {}, "connections": {}}
    result = deepcopy(catalog)
    owned = {entry["id"] for entry in registry}
    collections, edges = build_themes(year, selected, identities, result, reviewed, assets, urls)
    races, editions, memberships = {}, {}, {}

    def links(row):
        return list(dict.fromkeys([*(urls[source] for source in row["sources"]), urls["track-morioka"], urls["nar-organizers"]]))

    for race_key, (row, prior, published) in selected.items():
        identifier = identities[race_key]["id"]
        race = {
            "id": identifier, "name": identities[race_key]["name"], "shortName": row["name"], "organizer": "local",
            "country": "JP", "aliases": sorted(set(identities[race_key].get("aliases", []))),
        }
        races[identifier] = race
        metadata = {"region": row["region"]}
        if published:
            metadata.update(optional(row, "exchange", "firstPrizeYen", "series"))
        edition = {
            "year": year, "raceId": identifier, "localStakes": metadata,
            **{field: {"state": "known", "value": row[field]} if published and row.get(field) is not None else {"state": "pending"}
               for field in FIELDS},
            "publicationStatus": "pending", "sourceUrls": links(row) if published else [],
        }
        if published:
            edition["officialName"] = row["name"]
            edition["organizerName"] = organizers[row["venue"]]
            if row.get("month") and not row["date"]:
                edition["scheduledMonth"] = row["month"]
            edition["publicationStatus"] = ("confirmed" if all(row.get(field) is not None for field in FIELDS) else "provisional")
        if prior:
            edition["historicalReference"] = {
                "year": year - 1, "sourceUrls": links(prior),
                "organizerName": organizers[prior["venue"]],
                **optional(prior, "date", "month", "venue", "grade", "surface", "distanceMeters", "age", "sexes",
                           "eligibility", "exchange", "weight", "firstPrizeYen", "series"),
            }
        editions[identifier] = edition
        source_year = year if published else year - 1
        cohort = row.get("cohort") or cohort_for(row.get("age"))
        female = row.get("sexes") == ["female"]
        date_for_route = row.get("date")
        route, _ = classify(identifier, cohort, row["surface"], row["distanceMeters"], female, date_for_route, row["grade"],
                            rules, {}, "9999" if female and cohort == "u3" and row["surface"] == "turf" else None)
        if not route:
            reports["unclassified"].append({"raceId": identifier, "name": row["name"], "reason": "基本路線に必要な条件が不足"})
        else:
            memberships[identifier] = (route, make_member(identifier, year, source_year, links(row), "primary"))
        district = reports["regions"].setdefault(row["region"], {"current": [], "reference": [], "gradeCounts": {}})
        district["current" if published else "reference"].append(row["name"])
        grade = row["grade"]
        district["gradeCounts"][grade] = district["gradeCounts"].get(grade, 0) + 1

    replace_owned(result, catalog, owned, races, editions, memberships, collections, edges, year)
    reports["themes"] = {route["name"]: len([row for row in route["memberships"] if row["year"] == year]) for route in collections}
    reports["connections"] = dict(Counter(edge["kind"] for edge in edges))
    reports["newRaces"] = len(races)
    reports["totalRaces"] = len(result["races"])
    return result, reports, proposal


def optional(row, *fields):
    return {field: row[field] for field in fields if row.get(field) not in (None, "", [])}


def make_member(identifier, year, source_year, urls, standing="secondary", role="participant"):
    return {"raceId": identifier, "year": year, "classification": {
        "standing": standing, "method": "manual" if standing == "secondary" else "automatic",
        "status": "confirmed" if source_year == year else "provisional",
        "role": role, "reason": ORIGIN + "に基づく所属。", "sourceUrls": urls, "sourceYear": source_year,
    }}


def replace_owned(result, catalog, owned, races, editions, memberships, collections, edges, year):
    previous_races = unique_by(result["races"], "id")
    if any(previous_races[race_id]["organizer"] != "local" for race_id in owned & previous_races.keys()):
        raise ValueError("Local registry collides with another organizer")
    result["editions"] = sorted([*(e for e in result["editions"] if e["year"] != year or e["raceId"] not in owned),
                                 *editions.values()], key=lambda e: (e["year"], e["raceId"]))
    active = {e["raceId"] for e in result["editions"]}
    result["races"] = sorted({**{i: race for i, race in previous_races.items() if i not in owned or i in active},
                              **races}.values(), key=lambda r: r["id"])
    routes = unique_by(result["routes"], "id")
    theme_ids = {route["id"] for route in collections}
    old_theme_ids = {route_id for route_id in routes if route_id.startswith("theme-local-")}
    for route in routes.values():
        route["memberships"] = [m for m in route["memberships"] if (
            m["year"] != year or not m.get("classification", {}).get("reason", "").startswith(ORIGIN))]
    for route_id, member in memberships.values():
        routes[route_id]["memberships"].append(member)
    for route in collections:
        existing = routes.get(route["id"], {}).get("memberships", [])
        routes[route["id"]] = {**route, "memberships": [*existing, *route["memberships"]]}
    for route_id in old_theme_ids - theme_ids:
        if not routes[route_id]["memberships"]:
            del routes[route_id]
    for route in routes.values():
        route["memberships"].sort(key=lambda m: (m["year"], m["raceId"]))
    result["routes"] = list(routes.values())
    result["connections"] = sorted([*(edge for edge in catalog["connections"] if edge["year"] != year or edge["routeId"] not in old_theme_ids | theme_ids),
                                     *edges], key=lambda edge: (edge["year"], key_for_edge(edge)))


def build_themes(year, selected, registry, catalog, reviewed, assets, urls):
    themes, edges = {}, []
    catalog_editions = {row["raceId"]: row for row in catalog["editions"] if row["year"] == year}
    held = {race["id"]: race for race in catalog["races"] if race["id"] in catalog_editions}
    local_by_key = {key: registry[key]["id"] for key in selected}

    def theme(slug, name, description):
        return themes.setdefault(f"theme-local-{slug}", {"id": f"theme-local-{slug}", "name": name, "kind": "thematic",
            "parentId": None, "criteria": {"age": None, "sexes": None, "surface": None, "distanceCategory": None},
            "description": description, "memberships": {}})

    def admit(route, identifier, source_year, source_urls, role="participant"):
        existing = route["memberships"].get(identifier)
        if existing:
            prior = existing["classification"]
            source_urls = sorted(set(source_urls + prior["sourceUrls"]))
            source_year = min(source_year, prior["sourceYear"])
            if prior["role"] == "target":
                role = "target"
        route["memberships"][identifier] = make_member(identifier, year, source_year, source_urls, role=role)

    def target_id(label):
        matches = [race["id"] for race in held.values() if name_key(race["name"]) == name_key(label)]
        if len(matches) != 1:
            raise ValueError(f"Missing or ambiguous destination: {label}")
        return matches[0]

    def relation(route, source_key, destination, kind, description, source_year, source, finish=None):
        if source_key not in local_by_key:
            raise ValueError(f"Missing source of reviewed relationship: {source_key}")
        start = local_by_key[source_key]
        dest = local_by_key[destination] if destination in local_by_key else target_id(destination)
        admit(route, start, source_year, [urls[source]], "prep")
        admit(route, dest, source_year, [urls[source]], "target")
        edge = {"year": year, "routeId": route["id"], "fromRaceId": start, "toRaceId": dest, "kind": kind,
                "sourceYears": [source_year], "sourceUrls": [urls[source]], "verificationStatus": "verified", "evidence": description}
        if finish:
            edge["entryConditions"] = [{"scope": "local", "maxFinish": finish, "details": description}]
        edges.append(edge)

    for race_key, (row, prior, published) in selected.items():
        identifier = local_by_key[race_key]
        source_year = year if published else year - 1
        source_urls = [urls[source] for source in row["sources"]]
        district = REGIONS[row["region"]]
        admit(theme(row["region"], district + "の地方重賞", "当年公表分と過年度の参考競走で地区の重賞体系をたどる。"),
              identifier, source_year, source_urls)
        if row.get("cohort") == "u2" or cohort_for(row.get("age")) == "u2":
            admit(theme("juvenile", "地方2歳重賞", "全国8地区の2歳限定重賞。"), identifier, source_year, source_urls)
        if row["region"] == "nankan" and (row.get("cohort") or cohort_for(row.get("age"))) == "adult":
            meters = row.get("distanceMeters")
            if meters:
                slug, name = ("sprint", "短距離") if meters < 1500 else ("mile", "マイル") if meters < 1800 else ("middle", "中距離・長距離")
                admit(theme(f"nankan-{slug}", "南関東" + name + "重賞", "南関東の古馬競走を距離別に見る。"),
                      identifier, source_year, source_urls)
        series_rows = {label: (source_year, row["sources"]) for label in row.get("series", [])}
        if prior:
            for label in prior.get("series", []):
                series_rows.setdefault(label, (year - 1, prior["sources"]))
        for label, (series_year, series_sources) in series_rows.items():
            slug = {"グランダム・ジャパン": "gdj", "3歳スプリントシリーズ": "3ss", "未来優駿": "mirai",
                    "ダービーシリーズ": "derby", "スーパースプリントシリーズ": "super-sprint",
                    "3歳秋のチャンピオンシップ": "autumn-three"}[label]
            admit(theme(slug, label, "NARの年度別公表資料でシリーズ所属を確認。"), identifier, series_year,
                  [urls[source] for source in series_sources])

    for row in reviewed["themes"]:
        route = theme(row["slug"], row["name"], row["description"])
        for race_key in row["races"]:
            identifier = local_by_key.get(race_key) or target_id(race_key)
            admit(route, identifier, row["sourceYear"], [urls[row["source"]]], "target")
    for row in reviewed["relationships"]:
        route = themes.get(f"theme-local-{row['route']}") or theme(row["route"], "地方重賞から交流重賞へ", "公式資料で確認した前哨戦・優先出走条件。")
        relation(route, row["from"], row["to"], row["kind"], row["evidence"], row["sourceYear"], row["source"], row.get("maxFinish"))
    jbc = theme("jbc", "JBC指定競走", "過年度に出走馬選定の参考となった地方重賞と目標競走。")
    targets = {"C": "JBCクラシック", "S": "JBCスプリント", "LC": "JBCレディスクラシック", "2": "JBC2歳優駿"}
    for race_key, code in jbc_references(assets("nar-jbc"), year - 1):
        relation(jbc, race_key, targets[code], "selectionReference",
                 f"{year - 1}年のJBC指定競走。成績を選定の参考に使用。優先出走権とは別の選定条件。",
                 year - 1, "nar-jbc")
    if len({key_for_edge(edge) for edge in edges}) != len(edges):
        raise ValueError("Duplicate relationship in official material")
    return [{**route, "memberships": list(route["memberships"].values())} for route in themes.values()], edges
