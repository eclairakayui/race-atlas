"""Generate route membership and edges from the catalog and separately reviewed inputs."""

from collections import defaultdict
from copy import deepcopy


CONNECTION_KINDS = (
    "officialTrial", "priorityEntry", "majorRotation", "otherRotation", "routeSwitch", "overseasCampaign", "selectionReference",
)


def known(edition, field):
    value = edition.get(field, {})
    return value.get("value") if value.get("state") == "known" else None


def distance_band(surface, distance, rules):
    for band, upper in rules["distanceUpperMeters"][surface].items():
        if distance <= upper:
            return band
    return "long" if surface == "turf" else "middle"


def cohort_for(age):
    if not age:
        return None
    if age["min"] == age.get("max") and age["min"] in {2, 3}:
        return f"u{age['min']}"
    return "adult" if age["min"] >= 3 and age.get("max") is None else None


def classify(race_id, cohort, surface, distance, female_only, day, grade, rules, classic, cutoff):
    if surface == "jump":
        return ("basic-jump-graded", []) if grade and grade.startswith("J") else (None, [])
    if not all((cohort, surface, distance)):
        return None, []
    band = distance_band(surface, distance, rules)
    if cohort == "u2":
        if surface == "dirt":
            return "basic-u2-dirt", []
        distance_route = f"basic-u2-turf-{'middle' if band == 'long' else band}"
        return ("basic-u2-turf-fillies", [distance_route]) if female_only else (distance_route, [])
    if cohort == "u3":
        if surface == "dirt":
            distance_route = "basic-u3-dirt-middle" if band == "middle" else "basic-u3-dirt-short"
            return ("basic-u3-dirt-fillies", [distance_route]) if female_only else (distance_route, [])
        if race_id in classic:
            return classic[race_id], []
        if not day and (band in {"middle", "long"} or female_only and band == "mile"):
            return None, []
        if day and cutoff and day < cutoff and (band in {"middle", "long"} or female_only and band == "mile"):
            return "basic-u3-turf-fillies-classic" if female_only else "basic-u3-turf-classic", []
        return f"basic-u3-turf-{'middle' if band == 'long' else band}", []
    if surface == "dirt":
        return "basic-adult-dirt-fillies" if female_only else f"basic-adult-dirt-{band}", []
    if female_only:
        return f"basic-adult-turf-female-{'middle' if band == 'long' else band}", []
    return f"basic-adult-turf-{band}", []


def key_for_edge(item):
    return item["routeId"], item["fromRaceId"], item["toRaceId"], item["kind"]


def build_edges(year, official, history):
    edges = []
    authority = official["authorities"]
    for trial in official["trials"]:
        edges.append({"year": year, "fromRaceId": trial["fromRaceId"], "toRaceId": trial["toRaceId"],
                      "routeId": trial["routeId"], "kind": "officialTrial",
                      "evidence": "2027年度の競走番組で、接続先のトライアルとして明記された競走。",
                      "sourceUrls": [trial["sourceUrl"]], "sourceYears": [year], "verificationStatus": "verified"})

    by_pair = {}
    for category in ("priority", "local"):
        seen = set()
        for row in official[category]:
            pair = row["fromRaceId"], row["toRaceId"], row["routeId"]
            if pair in seen:
                raise ValueError(f"Duplicate source row: {category} {pair}")
            seen.add(pair)
            entry = by_pair.setdefault(pair, {"conditions": [], "sources": []})
            if category == "local":
                entry["conditions"].append({"scope": "local", "maxFinish": row["maxFinish"],
                                            "details": "地方競馬所属馬。公式ステップ一覧の対象馬と登録・選定要件による。"})
                entry["sources"].append(authority["local"])
                continue
            entry["conditions"].append({"scope": "eligible", "maxFinish": row["maxFinish"],
                                        "details": "一般事項 V 2(4)イ（一）。未出走馬・未勝利馬を除き、接続先の出走条件による。"})
            if "unwonMaxFinish" in row:
                entry["conditions"].append({"scope": "eligible", "maxFinish": row["unwonMaxFinish"],
                                            "details": "一般事項 V 2(4)イ（二）。未出走馬・未勝利馬について別表に定める条件。"})
            entry["sources"].append(authority["general"])
    for (source, target, route), entry in by_pair.items():
        edges.append({"year": year, "fromRaceId": source, "toRaceId": target, "routeId": route,
                      "kind": "priorityEntry", "verificationStatus": "verified", "sourceYears": [year],
                      "evidence": "2027年度公式資料で、特定競走の着順による優先出走を規定。",
                      "sourceUrls": entry["sources"], "entryConditions": entry["conditions"]})
    for item in history:
        edges.append({"year": year, "fromRaceId": item["fromRaceId"], "toRaceId": item["toRaceId"],
                      "routeId": item["routeId"], "kind": "majorRotation", "verificationStatus": "verified",
                      "evidence": f"{item['sourceYear']}年のJRA『GⅠへの道』で、接続先の主要なステップレースとして掲載。",
                      "sourceYears": [item["sourceYear"]], "sourceUrls": [item["sourceUrl"]]})
    return sorted(edges, key=key_for_edge)


def unique_by(items, field):
    values = {item[field]: item for item in items}
    if len(items) != len(values):
        raise ValueError(f"Duplicate input key: {field}")
    return values


def build_routes(catalog, year, definitions, rules, review, official, history):
    if official["year"] != year:
        raise ValueError("Official rule year does not match the requested year")
    routes = unique_by(deepcopy(definitions), "id")
    for route in routes.values():
        route["memberships"] = []
    names = {race["id"]: race for race in catalog["races"]}
    editions = unique_by([entry for entry in catalog["editions"] if entry["year"] == year
                          and names[entry["raceId"]]["organizer"] == "jra"], "raceId")
    if not editions:
        raise ValueError(f"No JRA editions for {year}")
    override = unique_by(review["basicOverrides"], "raceId")
    prior = unique_by(review["provisional"], "raceId")
    if (set(override) | set(prior)) - editions.keys():
        raise ValueError("Reviewed basic data references a missing edition")
    cutoff = known(editions.get(rules["springClassicCutoffRaceId"], {}), "date")
    classic_theme = {"theme-classic": "basic-u3-turf-classic", "theme-fillies": "basic-u3-turf-fillies-classic"}
    classic = {race: basic for theme, basic in classic_theme.items() for race in review["targets"].get(theme, ())}
    classic.update({x["fromRaceId"]: classic_theme[x["routeId"]] for x in official["trials"]
                    if x["routeId"] in classic_theme})
    holds = []
    memberships = defaultdict(dict)

    def assign(route_id, race_id, standing, method, status, reason, source_urls, role="participant", source_year=None):
        if route_id not in routes or race_id not in editions:
            raise ValueError(f"Undeclared assignment {route_id}/{race_id}")
        if not source_urls or not reason:
            raise ValueError(f"Assignment has no evidence {route_id}/{race_id}")
        values = {
            "standing": standing, "method": method, "status": status, "reason": reason,
            "sourceUrls": sorted(set(source_urls)), "role": role,
        }
        day = known(editions[race_id], "date")
        if day:
            month = int(day[5:7])
            values["season"] = next(season for season, months in rules["seasons"].items() if month in months)
        if source_year is not None:
            values["sourceYear"] = source_year
        if race_id in memberships[route_id]:
            raise ValueError(f"Repeated assignment {route_id}/{race_id}")
        memberships[route_id][race_id] = {"raceId": race_id, "year": year, "classification": values}

    for race_id, edition in sorted(editions.items()):
        age = cohort_for(known(edition, "age"))
        surface, distance = (known(edition, field) for field in ("surface", "distanceMeters"))
        sexes, grade, day = (known(edition, field) for field in ("sexes", "grade", "date"))
        method, status = "automatic", "confirmed"
        sources = edition["sourceUrls"]
        cohort, female_only = age, sexes == ["female"]
        reason = f"{year}年の年齢・性別・馬場・距離と編成上の位置付けによる分類。"
        source_year = None
        if (not all((age, surface, distance, sexes)) and surface != "jump") and race_id in prior:
            old = prior[race_id]
            compatible = ((surface is None or surface == old["surface"])
                          and (distance is None or distance == old["distanceMeters"])
                          and (age is None or age == old["cohort"])
                          and (sexes is None or female_only == old["femaleOnly"]))
            if compatible:
                method, status = "manual", "provisional"
                sources, source_year = [old["sourceUrl"]], old["sourceYear"]
                cohort, surface, distance, female_only = (old[key] for key in
                                                         ("cohort", "surface", "distanceMeters", "femaleOnly"))
                reason = f"JRA一覧に併記された{source_year}年の開催例（{old['location']}、{distance}m）による暫定分類。"
        incomplete = surface != "jump" and status == "confirmed" and not all((age, surface, distance, sexes))
        primary, secondary = classify(race_id, cohort, surface, distance, female_only, day, grade, rules, classic, cutoff)
        if incomplete:
            primary = None
        if primary is None:
            holds.append({"year": year, "raceId": race_id, "reason": "分類に必要な公表条件または適用可能な過年度資料が不足。"})
            continue
        change = override.get(race_id)
        if change:
            primary = change.get("primary", primary)
            secondary += change.get("secondary", [])
        if race_id in classic and status == "confirmed":
            sources = [*sources, official["authorities"]["graded"]]
        for route_id in dict.fromkeys([primary, *secondary]):
            manual = change and (route_id == change.get("primary") or route_id in change.get("secondary", ()))
            role = "target" if grade in {"GI", "JGI"} else "participant"
            assign(route_id, race_id, "primary" if route_id == primary else "secondary",
                   "manual" if manual else method, status, change["reason"] if manual else reason,
                   [*sources, *change["sourceUrls"]] if manual else sources, role, source_year)

    edges = build_edges(year, official, history)
    theme_members = defaultdict(dict)
    for route_id, race_ids in review["targets"].items():
        if len(race_ids) != len(set(race_ids)):
            raise ValueError(f"Duplicate theme target: {route_id}")
        for race_id in race_ids:
            theme_members[route_id][race_id] = ("target", "主題の目標競走。", editions[race_id]["sourceUrls"])
    for edge in edges:
        route_id = edge["routeId"]
        for race_id, role in ((edge["fromRaceId"], "prep"), (edge["toRaceId"], "target")):
            old_role, _, old_urls = theme_members[route_id].get(race_id, (role, "", []))
            chosen = "target" if "target" in {role, old_role} else "prep"
            reason = "主題の目標競走。" if chosen == "target" else "公式関係または公式の主要ステップに基づく所属。"
            theme_members[route_id][race_id] = (chosen, reason, [*old_urls, *edge["sourceUrls"]])
    for item in review["extras"]:
        route_id, race_id = item["routeId"], item["raceId"]
        if race_id in theme_members[route_id]:
            raise ValueError(f"Duplicate reviewed thematic membership {route_id}/{race_id}")
        theme_members[route_id][race_id] = ("participant", item["reason"], item["sourceUrls"])
    for route_id, members in theme_members.items():
        for race_id, (role, reason, sources) in members.items():
            status = "confirmed" if all(known(editions[race_id], x) for x in ("date", "surface")) else "provisional"
            if status == "provisional":
                raise ValueError(f"Thematic membership requires verified edition conditions: {route_id}/{race_id}")
            assign(route_id, race_id, "secondary", "manual", status, reason, sources, role)
    for race_id, edition in editions.items():
        day, venue, grade = (known(edition, field) for field in ("date", "venue", "grade"))
        if grade not in {"GI", "GII", "GIII"}:
            continue
        if day and cohort_for(known(edition, "age")) == "u2":
            meeting = next((entry for entry in review.get("summerJuvenileMeetings", ())
                            if entry["venue"] == venue and entry["start"] <= day <= entry["end"]), None)
            if meeting:
                assign("theme-summer-juvenile", race_id, "secondary", "automatic", "confirmed",
                       meeting["reason"], [*edition["sourceUrls"], *meeting["sourceUrls"]])
            elif int(day[5:7]) in rules["summerJuvenileMonths"]:
                assign("theme-summer-juvenile", race_id, "secondary", "automatic", "confirmed",
                       "夏の基本期間である6〜8月に実施される2歳平地重賞。", edition["sourceUrls"])
        if venue in rules["regionalVenues"]:
            assign("theme-regional", race_id, "secondary", "automatic", "confirmed",
                   "対象6場で実施されるJRA平地重賞。", edition["sourceUrls"])
    for series in official["summer"]:
        route_id = series["routeId"]
        routes[route_id]["seriesStatus"] = [{"year": year, **{key: series[key] for key in ("status", "reason", "sourceUrls")}}]
        for member in series["members"]:
            assign(route_id, member["raceId"], "secondary", "manual", "confirmed",
                   f"{year}年のJRA個別競走詳細に、シリーズ名の明記あり。", [member["sourceUrl"]])
    for route_id, members in memberships.items():
        routes[route_id]["memberships"] = list(members.values())

    def owned(race_id):
        race = names.get(race_id)
        return race is None or race["organizer"] == "jra"

    preserved = []
    for route in catalog["routes"]:
        if route["id"] not in routes:
            preserved.append(route)
            continue
        generated = routes[route["id"]]
        generated["memberships"].extend(member for member in route["memberships"]
                                        if member["year"] != year or not owned(member["raceId"]))
        other_status = [entry for entry in route.get("seriesStatus", ()) if entry["year"] != year]
        if other_status:
            generated["seriesStatus"] = sorted(other_status + generated.get("seriesStatus", []), key=lambda x: x["year"])
    for route in routes.values():
        route["memberships"].sort(key=lambda row: (row["year"], row["raceId"]))
    other_edges = [edge for edge in catalog["connections"]
                   if edge["year"] != year or edge["routeId"] not in routes
                   or not all(owned(edge[key]) for key in ("fromRaceId", "toRaceId"))]
    other_holds = [hold for hold in catalog.get("routeClassificationHolds", ())
                   if hold["year"] != year or not owned(hold["raceId"])]
    return {
        **catalog, "routes": [*routes.values(), *preserved],
        "connections": sorted([*edges, *other_edges], key=lambda x: (x["year"], key_for_edge(x))),
        "routeClassificationHolds": sorted([*holds, *other_holds], key=lambda x: (x["year"], x["raceId"])),
    }
