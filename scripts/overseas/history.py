"""Extract the JRA's annual record of starts by Japanese-trained horses."""

from collections import defaultdict
from datetime import date
import re

from bs4 import BeautifulSoup

from jra.extract import compact, normalized


COUNTRIES = {
    "UAE": "AE", "アイルランド": "IE", "アメリカ": "US", "イギリス": "GB", "オーストラリア": "AU",
    "カタール": "QA", "サウジアラビア": "SA", "バーレーン": "BH", "フランス": "FR", "韓国": "KR",
    "香港": "HK", "ドイツ": "DE", "シンガポール": "SG", "カナダ": "CA",
}


def parse_history(body, year, url):
    soup = BeautifulSoup(body, "html.parser")
    if not soup.title or f"{year}年" not in compact(soup.title.get_text()):
        raise ValueError(f"JRA history title does not identify {year}")
    tables = soup.select("table.historia_list")
    if len(tables) != 1:
        raise ValueError(f"Missing or ambiguous JRA history table: {year}")
    entries = []
    for row in tables[0].select("tr"):
        cells = [normalized(td.get_text(" ", strip=True)) for td in row.find_all("td", recursive=False)]
        if not cells:
            continue
        day, horse, _, country, race, _, trainer, result = cells
        if result in {"取消", "除外", "出走取消", "競走除外", "出走取消し", "-"}:
            continue
        match = re.fullmatch(r"(\d{1,2})月\s*(\d{1,2})日", day)
        if not match or not horse or not race or country not in COUNTRIES:
            raise ValueError(f"Unrecognized JRA race history row: {cells}")
        race, grade = race_identity(race)
        entries.append({
            "year": year, "date": date(year, *map(int, match.groups())).isoformat(),
            "country": COUNTRIES[country], "race": race, "grade": grade,
            "horse": horse, "trainer": trainer, "affiliation": "jra", "sourceUrl": url,
        })
    if not entries:
        raise ValueError(f"No race history rows for {year}")
    return entries


def race_identity(raw):
    text = compact(raw)
    match = re.search(r"\((G[123]|L)\)$", text)
    return (text[:match.start()], match[1]) if match else (text, None)


def race_key(country, name, grade=None):
    # The Australian homonyms are two independent races, at Randwick and Flemington.
    if country == "AU" and name == "クイーンエリザベスステークス":
        return f"{country}:{name}:{grade}"
    return f"{country}:{name}"


def grouped_starts(rows, aliases, ids):
    entries = defaultdict(dict)
    for row in rows:
        key = race_key(row["country"], row["race"], row.get("grade"))
        key = aliases.get(key, key)
        start = (row["date"], compact(row["horse"]))
        prior = entries[key].get(start)
        if prior and (prior["affiliation"] != row["affiliation"] or prior["grade"] != row["grade"]):
            raise ValueError(f"Conflicting duplicate start: {key} {start}")
        entries[key].setdefault(start, row)
    groups = []
    for key, by_start in sorted(entries.items()):
        starts = sorted(by_start.values(), key=lambda row: (row["date"], row["horse"]))
        years = sorted({row["year"] for row in starts})
        groups.append({
            "key": key, "raceId": ids.get(key), "starts": starts,
            "startCount": len(starts), "years": years, "lastYear": years[-1],
            "internationalGradeObserved": any(row["grade"] in {"G1", "G2", "G3"} for row in starts),
        })
    return groups

