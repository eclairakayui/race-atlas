"""Validate and analyze consecutive starts from a normalized offline snapshot."""

from collections import Counter, defaultdict
from datetime import date, datetime
from statistics import median
from urllib.parse import urlparse


STARTED = {"finished", "didNotFinish", "disqualifiedAfterStart"}
NOT_STARTED = {"cancelled", "excluded"}
VERIFICATION = {"verified", "unverified"}
KINDS = {"realPilot", "synthetic"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def nonempty(value):
    return isinstance(value, str) and bool(value.strip())


def namespaced(value):
    return nonempty(value) and ":" in value and all(value.split(":", 1))


def day(value):
    parsed = date.fromisoformat(value)
    require(parsed.isoformat() == value, f"Noncanonical date: {value}")
    return parsed


def index(rows, key):
    result = {}
    for row in rows:
        identifier = row[key]
        require(nonempty(identifier) and identifier not in result, f"Invalid or duplicate {key}: {identifier}")
        result[identifier] = row
    return result


def valid_source(source, cutoff):
    url = urlparse(source["url"])
    require(url.scheme in {"https", "http"} and url.hostname, f"Invalid source URL: {source['id']}")
    if source.get("precision") == "date":
        require(day(source["retrievedAt"]) <= cutoff, f"Invalid reference access date: {source['id']}")
    else:
        retrieved = datetime.fromisoformat(source["retrievedAt"])
        require(retrieved.tzinfo and retrieved.date() <= cutoff, f"Invalid source retrieval date: {source['id']}")
    digest = source.get("sha256")
    if digest is not None:
        require(isinstance(digest, str) and len(digest) == 64 and set(digest) <= set("0123456789abcdef"),
                f"Invalid source SHA-256: {source['id']}")


def normalize(data, catalog):
    require(data["schemaVersion"] == 1 and data["kind"] in KINDS, "Unsupported snapshot version or kind")
    cutoff = day(data["asOf"])
    sources = index(data["sources"], "id")
    for source in sources.values():
        valid_source(source, cutoff)

    def check_source(row):
        require(row["sourceId"] in sources, f"Unknown source: {row['sourceId']}")

    aliases = index(data.get("horseAliases", []), "sourceHorseId")
    for alias in aliases.values():
        check_source(alias)
        source_id, horse_id = alias["sourceHorseId"], alias["horseId"]
        require(namespaced(source_id) and namespaced(horse_id) and horse_id not in aliases,
                f"Invalid or chained horse identity: {source_id}")

    races = {row["id"] for row in catalog["races"]}
    events = index(data["events"], "id")
    for event in events.values():
        check_source(event)
        country = event["country"]
        distance = event["distanceMeters"]
        require(namespaced(event["id"]) and nonempty(event["name"]) and
                (event["venue"] is None or nonempty(event["venue"])), f"Invalid event: {event['id']}")
        require(isinstance(country, str) and len(country) == 2 and country.isascii() and
                country.isalpha() and country.isupper(), f"Invalid country: {country}")
        require(event["surface"] in {"turf", "dirt", "jump", "synthetic", None} and
                (distance is None or type(distance) is int and distance > 0), f"Invalid track conditions: {event['id']}")
        require(day(event["date"]) <= cutoff and event["status"] in {"final", "unconfirmed"},
                f"Invalid event date or status: {event['id']}")
        if mapping := event.get("catalogMatch"):
            check_source(mapping)
            require(mapping["raceId"] in races and nonempty(mapping["basis"]), f"Invalid catalog match: {event['id']}")
        elif "catalogMatch" in event:
            require(event["catalogMatch"] is None, f"Invalid catalog match: {event['id']}")

    starts = {}
    for row in data["starts"]:
        check_source(row)
        raw_id = row["horseId"]
        horse = aliases[raw_id]["horseId"] if raw_id in aliases else raw_id
        event = events.get(row["eventId"])
        status, finish = row["status"], row["finish"]
        require(namespaced(raw_id) and nonempty(row["horseName"]) and event and
                row["affiliation"] in {"jra", "local", "overseas", None} and row["verification"] in VERIFICATION,
                f"Invalid start: {raw_id}, {row['eventId']}")
        require(status in STARTED | NOT_STARTED | {"unknown"} and
                (type(finish) is int and finish > 0 if status == "finished" else finish is None), f"Invalid result: {status}, {finish}")
        key = horse, row["eventId"]
        fingerprint = (status, finish, row["affiliation"], row["verification"])
        previous = starts.get(key)
        if previous is not None:
            require(previous == fingerprint, f"Conflicting duplicate start: {key}")
        starts[key] = fingerprint

    # Unknown and unverified rows interrupt an otherwise ordered sequence.
    timelines = defaultdict(list)
    actual = set()
    for (horse, event_id), (status, _, _, verification) in starts.items():
        if status in NOT_STARTED and verification == "verified":
            continue
        timelines[horse].append(event_id)
        if status in STARTED and verification == "verified" and events[event_id]["status"] == "final":
            actual.add((horse, event_id))
    adjacent = set()
    for horse, timeline in timelines.items():
        dates = Counter(events[event]["date"] for event in timeline)
        timeline.sort(key=lambda event: (events[event]["date"], event))
        adjacent.update((horse, a, b) for a, b in zip(timeline, timeline[1:])
                        if dates[events[a]["date"]] == dates[events[b]["date"]] == 1)

    previous, following = {}, {}
    for proof in data.get("adjacencies", []):
        check_source(proof)
        horse, a, b = proof["horseId"], proof["fromEventId"], proof["toEventId"]
        require(nonempty(proof["basis"]), "Adjacency requires a documented basis")
        require((horse, a, b) in adjacent and (horse, a) in actual and (horse, b) in actual,
                f"Adjacency contradicts the observed timeline or uses an unverified start: {horse}, {a}, {b}")
        following[horse, a] = b
        previous[horse, b] = a

    for proof in data.get("boundaries", []):
        check_source(proof)
        horse, event_id, kind = proof["horseId"], proof["eventId"], proof["kind"]
        require(kind in {"debut", "careerEnd"} and nonempty(proof["basis"]) and (horse, event_id) in actual,
                f"Unverified career boundary: {horse}, {event_id}")
        timeline = timelines[horse]
        targets = previous if kind == "debut" else following
        require(event_id == timeline[0 if kind == "debut" else -1] and (horse, event_id) not in targets and
                sum(events[item]["date"] == events[event_id]["date"] for item in timeline) == 1,
                f"Career boundary contradicts the timeline: {horse}, {event_id}")
        targets[horse, event_id] = None
    return cutoff, events, starts, actual, previous, following


def ratio(numerator, denominator):
    return round(numerator / denominator, 6) if denominator else None


def directional(counts, numerator=None):
    total, linked, terminal = counts["total"], counts["adjacent"], counts["noAdjacent"]
    confirmed = linked + terminal
    result = {"observedStarts": total, "confirmedAdjacent": linked, "confirmedNoAdjacent": terminal,
              "unknown": total - confirmed, "confirmationRate": ratio(confirmed, total)}
    if numerator is not None:
        result.update(numerator=numerator, denominator=confirmed, share=ratio(numerator, confirmed))
    return result


def analyze(data, catalog, from_year=2022, to_year=2026):
    cutoff, events, starts, actual, previous, following = normalize(data, catalog)
    require(1 <= from_year <= to_year <= 9999, "Invalid analysis years")
    first, last = date(from_year, 1, 1), min(date(to_year, 12, 31), cutoff)
    require(first <= last, "Analysis window is beyond the snapshot date")
    event_dates = {identifier: day(row["date"]) for identifier, row in events.items()}
    race_ids = {identifier: row["catalogMatch"]["raceId"] for identifier, row in events.items() if row.get("catalogMatch")}
    in_window = {event for event, when in event_dates.items() if first <= when <= last}
    counts = defaultdict(lambda: {"previous": Counter(), "next": Counter()})
    for horse, event in actual:
        if event not in in_window or event not in race_ids:
            continue
        for direction, neighbors in (("previous", previous), ("next", following)):
            bucket = counts[race_ids[event]][direction]
            bucket["total"] += 1
            if (horse, event) in neighbors:
                bucket["adjacent" if neighbors[horse, event] is not None else "noAdjacent"] += 1

    instances = defaultdict(list)
    for (horse, a), b in following.items():
        if a in race_ids and b in race_ids and (a in in_window or b in in_window):
            instances[race_ids[a], race_ids[b]].append((horse, a, b))

    connections = []
    for (a, b), pairs in sorted(instances.items()):
        years = sorted({event_dates[end].year for _, _, end in pairs})
        intervals = [(event_dates[end] - event_dates[start]).days for _, start, end in pairs]
        connections.append({
            "fromRaceId": a, "toRaceId": b, "instances": len(pairs), "uniqueHorses": len({horse for horse, _, _ in pairs}),
            "yearCount": len(years), "years": years,
            "previous": directional(counts[b]["previous"], sum(end in in_window for _, _, end in pairs)),
            "next": directional(counts[a]["next"], sum(start in in_window for _, start, _ in pairs)),
            "meanDays": round(sum(intervals) / len(intervals), 6), "medianDays": median(intervals),
        })

    return {
        "schemaVersion": 1, "kind": data["kind"], "asOf": data["asOf"],
        "period": {"fromYear": from_year, "toYear": to_year, "firstDate": str(first), "lastDate": str(last)},
        "input": {"events": len(events), "rows": len(data["starts"]), "uniqueRows": len(starts),
                  "verifiedActualStarts": len(actual), "observedMappedStarts": sum(event in race_ids and event in in_window for _, event in actual),
                  "confirmedAdjacencies": sum(event is not None for event in following.values()),
                  "sources": sorted(data["sources"], key=lambda source: source["id"])},
        "coverage": {direction: directional(sum((item[direction] for item in counts.values()), Counter()))
                     for direction in ("previous", "next")},
        "races": [{"raceId": race, **{direction: directional(bucket) for direction, bucket in by_direction.items()}}
                  for race, by_direction in sorted(counts.items())],
        "connections": connections,
    }


def threshold_scenarios(connections, scenarios):
    """Count matches to user-supplied exploratory filters, including a confidence floor."""
    results = []
    for scenario in scenarios:
        require(nonempty(scenario["name"]) and all(type(scenario[key]) is int and scenario[key] >= 1
                for key in ("minInstances", "minYears")) and all(type(scenario[key]) in {int, float} and 0 <= scenario[key] <= 1
                for key in ("minPreviousShare", "minNextShare", "minConfirmation")), "Invalid threshold scenario")
        count = 0
        for edge in connections:
            if edge["instances"] < scenario["minInstances"] or edge["yearCount"] < scenario["minYears"]:
                continue
            if any(edge[direction]["share"] is None or edge[direction]["share"] < scenario[f"min{direction.title()}Share"]
                   or edge[direction]["confirmationRate"] < scenario["minConfirmation"]
                   for direction in ("previous", "next")):
                continue
            count += 1
        results.append({**scenario, "matchingConnections": count})
    return results
