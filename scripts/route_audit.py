"""Audit memberships and render complete, human-readable review material."""

from collections import Counter, defaultdict

from route_catalog import CONNECTION_KINDS, key_for_edge, known


KIND_NAMES = dict(zip(CONNECTION_KINDS, (
    "公式トライアル", "優先出走権", "主要ローテーション", "その他のローテーション", "別路線への転向", "海外遠征", "選定参考",
), strict=True))
GRADE_ORDER = ("GI", "GII", "GIII", "JGI", "JGII", "JGIII", "L", "OP", "不明")
STATUS_NAMES = {"confirmed": "確定", "provisional": "暫定", "hold": "保留", "partial": "個別確認済み", "pending": "未公表"}
ROLE_NAMES = {"target": "目標", "prep": "前哨", "participant": "所属"}


def audit_routes(catalog, year, official, candidates):
    races = {row["id"]: row for row in catalog["races"]}
    editions = {row["raceId"]: row for row in catalog["editions"] if row["year"] == year}
    race_ids = {race_id for race_id in editions if races[race_id]["organizer"] == "jra"}
    routes = {row["id"]: row for row in catalog["routes"]}
    basic = defaultdict(list)
    all_memberships = defaultdict(list)
    for route in routes.values():
        for member in route["memberships"]:
            if member["year"] != year or member["raceId"] not in race_ids:
                continue
            if route.get("kind") == "basic":
                basic[member["raceId"]].append(member)
            all_memberships[member["raceId"]].append((route, member))
    holds = {row["raceId"]: row["reason"] for row in catalog.get("routeClassificationHolds", ())
             if row["year"] == year and row["raceId"] in race_ids}
    no_basic = sorted(race_ids - basic.keys())
    ambiguous = sorted(race_id for race_id in basic
                       if sum(x.get("classification", {}).get("standing") == "primary" for x in basic[race_id]) != 1)
    statuses = {}
    for race_id in sorted(race_ids):
        if race_id in holds:
            statuses[race_id] = "hold"
        for member in basic[race_id]:
            classification = member.get("classification", {})
            if classification.get("standing") == "primary":
                statuses[race_id] = classification["status"]
    connections = [edge for edge in catalog["connections"] if edge["year"] == year
                   and edge["fromRaceId"] in race_ids and edge["toRaceId"] in race_ids]
    trials = {(edge["routeId"], edge["fromRaceId"], edge["toRaceId"])
              for edge in connections if edge["kind"] == "officialTrial" and edge["verificationStatus"] == "verified"}
    expected = {(edge["routeId"], edge["fromRaceId"], edge["toRaceId"]) for edge in official["trials"]}
    expected_priority = {(edge["routeId"], edge["fromRaceId"], edge["toRaceId"])
                         for group in ("priority", "local") for edge in official[group]}
    actual_priority = {(edge["routeId"], edge["fromRaceId"], edge["toRaceId"]) for edge in connections
                       if edge["kind"] == "priorityEntry" and edge["verificationStatus"] == "verified"}
    unordered = [key_for_edge(edge) for edge in connections
                 if not all(known(editions[edge[endpoint]], "date") for endpoint in ("fromRaceId", "toRaceId"))]
    errors = {
        "unexplainedNoBasicRoute": sorted(set(no_basic) - holds.keys()),
        "invalidPrimaryCount": ambiguous,
        "missingOfficialTrials": sorted(expected - trials),
        "unexpectedOfficialTrials": sorted(trials - expected),
        "missingPriorityEntries": sorted(expected_priority - actual_priority),
        "unexpectedPriorityEntries": sorted(actual_priority - expected_priority),
        "invalidCandidateRefs": [row for row in candidates if row["fromRaceId"] not in race_ids
                                 or row["toRaceId"] not in race_ids or row["routeId"] not in routes],
        "unverifiedPublishedEdges": [key_for_edge(edge) for edge in connections
                                     if edge["verificationStatus"] != "verified" or not edge.get("sourceYears")],
    }
    counts = Counter(statuses.values())
    return {
        "year": year, "raceCount": len(race_ids), "basicCoverage": len(race_ids) - len(no_basic),
        "withoutBasic": no_basic, "classificationCounts": {k: counts[k] for k in ("confirmed", "provisional", "hold")},
        "multipleMembershipRaces": sum(len(x) > 1 for x in all_memberships.values()),
        "connectionCounts": {kind: sum(edge["kind"] == kind for edge in connections) for kind in CONNECTION_KINDS},
        "trialCountExpected": len(expected), "trialCountRegistered": len(trials),
        "priorityCountExpected": len(expected_priority), "priorityCountRegistered": len(actual_priority),
        "chronologyUnavailable": unordered, "candidateCount": len(candidates), "errors": errors,
    }


def route_diff(before, after, year):
    def index(catalog):
        return {
            "routes": {r["id"]: {key: value for key, value in r.items() if key not in {"memberships", "seriesStatus"}}
                       for r in catalog["routes"]},
            "memberships": {(r["id"], m["raceId"]): m for r in catalog["routes"]
                            for m in r["memberships"] if m["year"] == year},
            "series": {(r["id"], year): item for r in catalog["routes"]
                       for item in r.get("seriesStatus", ()) if item["year"] == year},
            "connections": {key_for_edge(x): x for x in catalog["connections"] if x["year"] == year},
            "holds": {x["raceId"]: x for x in catalog.get("routeClassificationHolds", ()) if x["year"] == year},
        }

    current, proposed = index(before), index(after)
    return {
        category: {
            "added": sorted(proposed[category].keys() - current[category].keys()),
            "removed": sorted(current[category].keys() - proposed[category].keys()),
            "changed": [{"key": key, "before": current[category][key], "after": proposed[category][key]}
                        for key in sorted(current[category].keys() & proposed[category].keys())
                        if current[category][key] != proposed[category][key]],
        }
        for category in current
    }


def markdown_report(catalog, year, report, candidates):
    races = {x["id"]: x["name"] for x in catalog["races"]}
    editions = {x["raceId"]: x for x in catalog["editions"] if x["year"] == year}
    belongs = defaultdict(list)
    holds = {x["raceId"]: x["reason"] for x in catalog.get("routeClassificationHolds", ()) if x["year"] == year}
    lines = [f"# {year}年 JRA 路線・接続の全件レビュー", "",
             "生成コマンドは `npm run data:routes:verify -- --report docs/ROUTE_REVIEW.md`。", "",
             "## 路線一覧と格付け別件数", "",
             "| 路線 | 種別 | 計 | 確定 | 暫定 | " + " | ".join(GRADE_ORDER) + " |",
             "| --- | --- | ---: | ---: | ---: | " + " | ".join("---:" for _ in GRADE_ORDER) + " |"]
    routes = {}
    for route in catalog["routes"]:
        members = sorted((x for x in route["memberships"] if x["year"] == year),
                         key=lambda x: (known(editions[x["raceId"]], "date") or "9999", x["raceId"]))
        routes[route["id"]] = (route, members)
        counts = Counter(known(editions[x["raceId"]], "grade") or "不明" for x in members)
        provisional = sum(x.get("classification", {}).get("status") == "provisional" for x in members)
        kind = {"basic": "基本", "thematic": "テーマ"}.get(route.get("kind"), "既存")
        lines.append(f'| [{route["name"]}](#{route["id"]}) | {kind} | {len(members)} | '
                     f'{len(members) - provisional} | {provisional} | '
                     + " | ".join(str(counts[grade]) for grade in GRADE_ORDER) + " |")
    lines.extend(("", "## 路線別所属競走", "", "開催日順。日付未確定の競走は末尾に掲載。", ""))
    for route, members in routes.values():
        lines.extend((f'<a id="{route["id"]}"></a>', "", f'### {route["name"]}', "", route["description"], ""))
        for series in route.get("seriesStatus", ()):
            if series["year"] == year:
                lines.extend((series["reason"], ""))
        if not members:
            lines.extend(("所属競走なし。", ""))
            continue
        lines.extend(("| 開催日 | 競走 | 格付け | 所属 | 確認 | 役割 |",
                      "| --- | --- | --- | --- | --- | --- |"))
        for x in members:
            race_id = x["raceId"]
            info = x.get("classification", {})
            belongs[race_id].append((route["name"], info.get("standing")))
            day = known(editions[race_id], "date") or "未確定"
            grade = known(editions[race_id], "grade") or "不明"
            standing = "主" if info.get("standing") == "primary" else "副"
            status = STATUS_NAMES.get(info.get("status"), "－")
            role = ROLE_NAMES.get(info.get("role"), "－")
            lines.append(f"| {day} | {races[race_id]} | {grade} | {standing} | {status} | {role} |")
        lines.append("")
    lines.extend(("## 競走別の所属路線", "", "| ID | 競走 | 所属路線 |", "| --- | --- | --- |"))
    for race_id in sorted(set(belongs) | set(holds)):
        assignments = sorted(belongs[race_id], key=lambda member: member[1] != "primary")
        summary = "、".join(f"{name}（主）" if standing == "primary" else name for name, standing in assignments)
        lines.append(f"| {race_id} | {races[race_id]} | {summary or '分類保留'} |")
    lines.append("")
    edges = [item for item in catalog["connections"] if item["year"] == year]
    for group, heading in (({"officialTrial"}, "公式トライアル"), ({"priorityEntry"}, "優先出走権"),
                           ({"selectionReference"}, "選定参考"),
                           (set(CONNECTION_KINDS) - {"officialTrial", "priorityEntry", "selectionReference"}, "ローテーション接続")):
        lines.extend((f"## {heading}", "", "| 種類 | 接続元 → 接続先 | 路線 | 対象条件・根拠 |",
                      "| --- | --- | --- | --- |"))
        selected = [edge for edge in edges if edge["kind"] in group]
        for e in sorted(selected, key=lambda x: (known(editions[x["toRaceId"]], "date") or "9999", key_for_edge(x))):
            scope_names = {"eligible": "出走資格を満たす馬", "local": "地方所属", "central": "JRA所属"}
            conditions = "、".join(scope_names[x["scope"]]
                                  + (f' {x["maxFinish"]}着以内' if "maxFinish" in x else "")
                                  + (f' 上位{x["topEligible"]}頭' if "topEligible" in x else "")
                                  + ("（未勝利等）" if "別表" in x["details"] else "")
                                  for x in e.get("entryConditions", ()))
            links = " ".join(f"[資料{i}]({url})" for i, url in enumerate(e["sourceUrls"], 1))
            route_name = routes[e["routeId"]][0]["name"]
            lines.append(f'| {KIND_NAMES[e["kind"]]} | {races[e["fromRaceId"]]} → {races[e["toRaceId"]]} | '
                         f'{route_name} | {conditions or e["evidence"]} {links} |')
        lines.append("")
    lines.extend(("## 暫定分類", "", "| 競走 | 基本路線 | 根拠 |", "| --- | --- | --- |"))
    for route, members in routes.values():
        for member in members:
            value = member.get("classification", {})
            if value.get("status") == "provisional":
                source_url = value["sourceUrls"][0]
                lines.append(f'| {races[member["raceId"]]} | {route["name"]} | {value["reason"]} [資料]({source_url}) |')
    lines.extend(("", "## 分類保留", ""))
    lines.extend([f"- {races[race_id]}。{reason}" for race_id, reason in sorted(holds.items())] or ["0 件。"])
    lines.extend(("", "## 順序未検証", "", f'{len(report["chronologyUnavailable"])} 件。'))
    lines.extend(f"- {races[source]} → {races[target]}（{KIND_NAMES[kind]}）"
                 for _, source, target, kind in report["chronologyUnavailable"])
    lines.extend(("", "## 接続候補・根拠未確認", ""))
    lines.extend(f'- {races[x["fromRaceId"]]} → {races[x["toRaceId"]]}。{x["reason"]}' for x in candidates)
    return "\n".join(lines) + "\n"
