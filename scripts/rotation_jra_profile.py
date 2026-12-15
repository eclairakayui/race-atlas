"""Normalize only locally saved and reviewed JRA horse profiles for the pilot."""

import argparse
from datetime import date
from hashlib import sha256
from itertools import pairwise
from pathlib import Path
import re
import sys
from urllib.parse import parse_qs, urlparse

from bs4 import BeautifulSoup

from catalog_io import atomic_json
from jra.extract import normalized
from jra.sources import read_json
from rotation_analysis import NOT_STARTED, STARTED, require


SURFACES = {"芝": "turf", "ダ": "dirt", "障": "jump"}
RESULTS = {"取消": "cancelled", "除外": "excluded", "中止": "didNotFinish"}


def profile_rows(body):
    soup = BeautifulSoup(body.decode("cp932"), "html.parser")
    tables = [table for table in soup.select("table") if table.caption and table.caption.get_text(strip=True) == "出走レース"]
    require(len(tables) == 1, "Expected one JRA race-history table")
    table = tables[0]
    header = [cell.get_text(strip=True) for cell in table.select("thead th")]
    require(header[:8] == ["年月日", "場", "レース名", "距離", "馬場", "頭数", "人気", "着順"], "JRA race-history columns changed")
    rows = []
    for row in table.select("tbody tr"):
        cells = row.find_all("td", recursive=False)
        require(len(cells) == len(header), "Unexpected JRA race-history row")
        timing, place, grade_name, distance, _, _, _, result = (normalized(cell.get_text(strip=True)) for cell in cells[:8])
        timing_match = re.fullmatch(r"(\d{4})年(\d{1,2})月(\d{1,2})日", timing)
        require(timing_match, f"Unknown JRA race date: {timing}")
        when = date(*map(int, timing_match.groups())).isoformat()
        conditions = re.fullmatch(r"([芝ダ障])\s*(\d+)", distance)
        require(conditions, f"Unknown JRA surface or distance: {distance}")
        link = cells[2].find("a", href=True)
        token = parse_qs(urlparse(link["href"]).query).get("CNAME", [""])[0].split("/")[0] if link else ""
        token = token if re.fullmatch(r"pw\d{2}sde\d+", token) else ""
        finish = int(result) if re.fullmatch(r"[0-9]+", result) else None
        # An unexplained disqualification or status could include a non-starter.
        status = "finished" if finish else RESULTS.get(result, "unknown")
        rows.append((when, place, grade_name, SURFACES[conditions[1]], int(conditions[2]), token, status, finish))
    require(rows and all(left[0] > right[0] for left, right in pairwise(rows)), "JRA pilot rows must have distinct, descending dates")
    heading = next((tag for tag in soup.select("h1") if "競走馬情報" in tag.get_text()), None)
    require(heading, "Missing JRA horse heading")
    return normalized(heading.get_text(" ", strip=True)), rows


def normalize_pilot(manifest, cache):
    events, starts, adjacencies, boundaries = {}, [], [], []
    sources = [*manifest.get("referenceSources", [])]
    venues = manifest["venues"]
    mappings = {(item["date"], item["place"], item["label"]): item for item in manifest["matches"]}
    require(len(mappings) == len(manifest["matches"]), "Duplicate reviewed pilot event")
    seen_matches = set()
    for profile in manifest["profiles"]:
        source = profile["source"]
        url = urlparse(source["url"])
        token = parse_qs(url.query).get("CNAME", [""])[0]
        identity = re.fullmatch(r"pw\d{2}dud\d{2}(\d{10})/[0-9A-F]+", token)
        require(url.hostname == "www.jra.go.jp" and identity, "Expected a JRA horse-profile URL")
        horse = f"jra:{identity[1]}"
        body = (cache / f"{source['id']}.html").read_bytes()
        require(sha256(body).hexdigest() == source["sha256"], f"Review the changed profile: {source['id']}")
        heading, rows = profile_rows(body)
        require(profile["name"] in heading, f"Unexpected horse profile: {source['id']}")
        sources.append(source)
        history = []
        for when, place, name, surface, distance, token, status, finish in reversed(rows):
            country, venue = venues[place]
            key = when, place, name
            mapping = mappings.get(key)
            # Without an official race code or a reviewed match, this is only a horse-level observation.
            event_id = (mapping.get("eventId") if mapping else None) or (
                f"jra:{token}" if token else f"reviewed:{when}:{mapping['raceId']}" if mapping
                else f"profile:{horse}:{when}")
            event = {"id": event_id, "name": name, "date": when, "venue": venue, "country": country,
                     "surface": surface, "distanceMeters": distance, "status": "final", "sourceId": source["id"]}
            if mapping:
                seen_matches.add(key)
                event["catalogMatch"] = {"raceId": mapping["raceId"], "basis": mapping["basis"], "sourceId": mapping["sourceId"]}
            if event_id in events:
                require({k: v for k, v in events[event_id].items() if k != "sourceId"} ==
                        {k: v for k, v in event.items() if k != "sourceId"}, f"Conflicting event identity: {event_id}")
            else:
                events[event_id] = event
            starts.append({"eventId": event_id, "horseId": horse, "horseName": profile["name"],
                           "affiliation": profile.get("affiliation"), "status": status, "finish": finish,
                           "verification": "unverified" if status == "unknown" else "verified", "sourceId": source["id"]})
            if status not in NOT_STARTED:
                history.append((when, event_id, status))
        for left, right in pairwise(history):
            if left[2] in STARTED and right[2] in STARTED:
                for window in profile.get("reviewedWindows", []):
                    if window["from"] <= left[0] and right[0] <= window["through"]:
                        adjacencies.append({"horseId": horse, "fromEventId": left[1], "toEventId": right[1],
                                            "sourceId": source["id"], "basis": window["basis"]})
                        break
        if profile.get("careerEnd") and history and history[-1][2] in STARTED:
            boundaries.append({"horseId": horse, "eventId": history[-1][1], "kind": "careerEnd", **profile["careerEnd"]})
    require(seen_matches == mappings.keys(), "Some reviewed races no longer occur in the pinned profiles")
    return {"schemaVersion": 1, "kind": "realPilot", "asOf": manifest["asOf"], "sources": sources,
            "events": list(events.values()), "starts": starts, "adjacencies": adjacencies, "boundaries": boundaries}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        if args.output.resolve() == args.manifest.resolve() or args.output.resolve().is_relative_to(Path(__file__).resolve().parents[1] / "data"):
            raise ValueError("Write the private pilot snapshot outside the public data directory")
        result = normalize_pilot(read_json(args.manifest), args.cache)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        atomic_json(args.output, result)
        print(f"{len(result['starts'])} rows. Output: {args.output}")
    except (KeyError, OSError, TypeError, ValueError) as error:
        print(f"JRA pilot normalization failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
