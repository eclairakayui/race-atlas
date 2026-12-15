"""Read official local stakes calendars and reconcile them by race identity."""

from collections import Counter
from datetime import date
from io import BytesIO
import re

from bs4 import BeautifulSoup
import pdfplumber

from jra.extract import compact, normalized


VENUES = {
    "門別": "hokkaido", "盛岡": "iwate", "水沢": "iwate", "浦和": "nankan", "船橋": "nankan",
    "大井": "nankan", "川崎": "nankan", "金沢": "kanazawa", "笠松": "tokai", "名古屋": "tokai",
    "園田": "hyogo", "姫路": "hyogo", "高知": "kochi", "佐賀": "saga",
}
EXCHANGE_GRADE = re.compile(r"(?:Jpn|G)(?:III|II|I)")
LOCAL_GRADE = re.compile(r"(?:S|SP|重賞)(?:III|II|I)|[HM][123]")
HEADER = ("競馬場", "実施日", "曜日", "レース名", "格", "シリーズ", "距離(m)", "出走資格", "交流区分")
SERIES = {"GDJ": "グランダム・ジャパン", "3SS": "3歳スプリントシリーズ", "DS": "ダービーシリーズ",
          "SSS": "スーパースプリントシリーズ", "3YO": "3歳秋のチャンピオンシップ", "未来": "未来優駿"}


def name_key(name):
    base = compact(name)
    base = re.sub(r"^第\d+回\s*", "", base)
    return base.replace("ヶ", "ケ")


def key(row):
    region = row["region"]
    name = name_key(row["name"])
    if name.startswith("ネクストスター") or name == "西日本3歳優駿":
        region = "national"
    return f"{region}:{name}"


def documented_date(year, text):
    match = re.fullmatch(r"(\d{1,2})[月/](\d{1,2})日?", compact(text))
    if not match:
        raise ValueError(f"Unrecognized calendar date: {text}")
    return date(year, *map(int, match.groups())).isoformat()


def condition_fields(text):
    match = re.search(r"([2345])歳(以上)?", compact(text))
    if not match:
        raise ValueError(f"Unrecognized age condition: {text}")
    minimum = int(match[1])
    age = {"min": minimum} if match[2] else {"min": minimum, "max": minimum}
    if re.search(r"牡(?:馬)?(?:[・、/]|\s)*牝", text):
        sexes = ["female", "male", *(["gelding"] if "せん" in text or "騸" in text else [])]
    elif "牝" in text:
        sexes = ["female"]
    elif "牡" in text:
        sexes = ["male"]
    else:
        sexes = None
    return {"age": age, "sexes": sexes}


def distance_fields(venue, text):
    tidy = compact(text)
    metres = re.search(r"[0-9][\d,]*", tidy)
    # NAR explicitly marks the turf distances in its national calendars.
    surface = "turf" if "芝" in tidy else "dirt" if metres else None
    return {"distanceMeters": int(metres[0].replace(",", "")) if metres else None, "surface": surface}


def make_row(year, venue, day, name, grade, distance, source):
    venue = compact(venue)
    grade = compact(grade)
    day = compact(day)
    if not grade and "JRAオープン交流" in name:
        grade = "OP"
    if venue == "帯広":
        return None
    if venue not in VENUES:
        raise ValueError(f"Unknown official venue: {venue} ({name})")
    when = documented_date(year, day) if re.fullmatch(r"\d{1,2}[月/]\d{1,2}日?", day) else None
    if not grade:
        grade = "重賞"
    if not (grade in {"重賞", "OP", "L"} or EXCHANGE_GRADE.fullmatch(grade) or LOCAL_GRADE.fullmatch(grade)):
        raise ValueError(f"Unknown official grade {grade}: {name}")
    return {
        "name": re.sub(r"^第\d+回\s*", "", normalized(name)), "region": VENUES[venue], "venue": venue,
        "date": when, "grade": grade, "sources": [source], **distance_fields(venue, distance),
    }


def national_html(body, year, source):
    soup = BeautifulSoup(body, "html.parser")
    heading = soup.select_one(".scheduleArea_title h3")
    if not heading or compact(heading.get_text()) != f"重賞競走一覧({year}年)":
        raise ValueError(f"Unexpected NAR calendar year: {year}")
    result = []
    for column in soup.select(".chartBody .cellCol[id^=month_]"):
        month = int(column["id"].split("_")[1])
        for item in column.select("ul.race > li"):
            name = item.select_one(".name")
            if not name:
                continue
            grade = item.select_one(".class > .icon.--grade, .class > .icon.--other")
            row = make_row(year, item.select_one(".area").get_text(), item.select_one(".date").get_text(),
                           name.get_text(), grade.get_text() if grade else "", item.select_one(".course").get_text(), source)
            if row is None:
                continue
            row["month"] = month
            if row["date"] and int(row["date"][5:7]) != month:
                raise ValueError(f"NAR calendar entry is outside its month: {row}")
            row["cohort"] = next((cohort for css, cohort in (("age_2", "u2"), ("age_3", "u3"), ("over3", "adult"))
                                  if css in item["class"]), None)
            row["sexes"] = ["female"] if item.select_one(".mare .icon") else None
            row["series"] = sorted(SERIES[code] for code in item["class"] if code in SERIES)
            result.append(row)
    if not result:
        raise ValueError(f"No entries in national calendar {year}")
    return result


def monthly_pdf(body, year, month, source):
    with pdfplumber.open(BytesIO(body)) as document:
        tables = [table for page in document.pages for table in page.extract_tables()
                  if len(table) >= 3 and tuple(compact(cell or "") for cell in table[1]) == HEADER]
    if not tables:
        raise ValueError(f"Unrecognized monthly table: {source}")
    result = []
    for title, _, *rows in tables:
        if compact(title[0]) != f"{year}年{month}月重賞日程":
            raise ValueError(f"Unexpected monthly heading: {title[0]}")
        for venue, day, _, name, grade, series, distance, eligibility, exchange in rows:
            if not name or not venue or venue.startswith("※"):
                continue
            row = make_row(year, venue, day, name, grade or "", distance or "", source)
            if row is None:
                continue
            row.update(month=month, eligibility=normalized(eligibility or ""), exchange=normalized(exchange or ""),
                       series=[SERIES.get(code, code) for code in compact(series or "").split("・") if code])
            if eligibility:
                row.update(condition_fields(eligibility))
            result.append(row)
    if not result:
        raise ValueError(f"Empty monthly table: {source}")
    return result


def nankan_html(body, year, source):
    soup = BeautifulSoup(body, "html.parser")
    header = next((item for item in soup.find_all(["h1", "h2", "h3", "caption", "span"])
                   if compact(item.get_text()) in (f"{year}年", f"{year}年重賞競走日程")), None)
    if not header and not soup.find("option", value=str(year), selected=True):
        raise ValueError(f"Unexpected Nankan calendar year: {year}")
    result = []
    for tr in soup.select("table.nk23_c-table01__table tr"):
        cells = tr.find_all("td", recursive=False)
        if not cells:
            continue
        _, name, grade, venue, day, distance, prize, eligibility, _, winners = cells
        row = make_row(year, venue.get_text(), day.get_text(), name.get_text(), grade.get_text(), distance.get_text(), source)
        row["month"] = int(row["date"][5:7]) if row["date"] else None
        row["eligibility"] = normalized(eligibility.get_text())
        if row["eligibility"]:
            row.update(condition_fields(row["eligibility"]))
        amount = re.fullmatch(r"([\d,]+)万円", compact(prize.get_text()))
        if amount:
            row["firstPrizeYen"] = int(amount[1].replace(",", "")) * 10_000
        history = winners.select_one('a[href^="/win_uma/"]')
        if history:
            row["organizerKey"] = history["href"].split("/")[-1].removesuffix(".do")
        result.append(row)
    if not result or any(row["region"] != "nankan" for row in result):
        raise ValueError(f"Missing or mismatched Nankan calendar: {year}")
    return result


def independent(row):
    return not (EXCHANGE_GRADE.fullmatch(row["grade"]) or row["grade"] in {"L", "OP"})


def reconcile(primary, supplemental, label, require_match):
    """Fill missing fields without silently choosing between official values."""
    errors = []
    for race_key, row in supplemental.items():
        base = primary.get(race_key)
        if base is None:
            if require_match:
                errors.append({"race": race_key, "source": label, "field": "missing"})
            else:
                primary[race_key] = row
            continue
        for field in ("date", "venue", "grade", "distanceMeters", "surface", "age", "sexes", "firstPrizeYen"):
            value = row.get(field)
            if value is None:
                continue
            if base.get(field) is not None and base[field] != value:
                errors.append({"race": race_key, "source": label, "field": field, "expected": base[field], "observed": value})
            else:
                base[field] = value
        for field in ("eligibility", "exchange", "organizerKey"):
            if not base.get(field) and row.get(field):
                base[field] = row[field]
        for field in ("series", "sources"):
            base[field] = sorted(set(base.get(field, []) + row.get(field, [])))
    return errors


def load_calendars(assets, year, manifest):
    past = year - 1
    archive = index_rows(national_html(assets(f"national-{past}"), past, f"national-{past}"), "archive")
    current = index_rows(national_html(assets(f"national-{year}"), year, f"national-{year}"), "current")
    errors = []
    covered = {}
    for calendar_year, main in ((past, archive), (year, current)):
        required = set(manifest["nationalMonths"][str(calendar_year)])
        published_months = {row["month"] for row in main.values()}
        if required != published_months:
            raise ValueError(f"Monthly source coverage differs for {calendar_year}: {sorted(published_months)}")
        covered[calendar_year] = published_months
        for race_key in [race_key for race_key, row in main.items() if not independent(row)]:
            del main[race_key]
        for month in sorted(required):
            source = f"pdf-{calendar_year}-{month:02}"
            rows = index_rows((row for row in monthly_pdf(assets(source), calendar_year, month, source) if independent(row)), source)
            errors.extend(reconcile(main, rows, source, True))
            missing = [race_key for race_key, row in main.items() if row["month"] == month and race_key not in rows]
            errors.extend({"race": race_key, "source": source, "field": "missingFromPDF"} for race_key in missing)
        source = f"nankan-{calendar_year}"
        nankan = index_rows((row for row in nankan_html(assets(source), calendar_year, source) if independent(row)), source)
        errors.extend(reconcile(main, nankan, source, calendar_year == past))
    return archive, current, covered, errors


def index_rows(rows, label):
    rows = list(rows)
    counts = Counter(key(row) for row in rows)
    if duplicates := [name for name, count in counts.items() if count > 1]:
        raise ValueError(f"Duplicate official identities in {label}: {duplicates}")
    return {key(row): row for row in rows}


def jbc_references(body, year):
    soup = BeautifulSoup(body, "html.parser")
    if not soup.title or str(year) not in soup.title.get_text():
        raise ValueError("Unexpected JBC reference year")
    result = []
    for item in soup.select(".p-detail-about__race__item"):
        label = item.select_one(".p-detail-about__race__header__link")
        detail = item.select_one(".p-detail-about__race__content__text")
        text = compact(detail.get_text()) if detail else ""
        if not label or "選定参考:" not in text:
            continue
        race = name_key(label.get_text())
        match = re.search(r"\)(%s)\d" % "|".join(VENUES), text)
        if not match:
            raise ValueError(f"Missing venue in JBC reference: {text}")
        for target in text.split("選定参考:", 1)[1].split("・"):
            result.append((f"{VENUES[match[1]]}:{race}", target))
    if not result:
        raise ValueError("Empty JBC selection reference table")
    return result


def regional_details(assets, year):
    """Read published prize and eligibility where the district provides separate columns."""
    details = {}
    for source, venue, selector in (("saga", "佐賀", "table.__schedule"), ("kanazawa", "金沢", "table.forfan"),
                                    ("tokai", "名古屋", "table")):
        table = BeautifulSoup(assets(source), "html.parser").select_one(selector)
        for tr in table.select("tr"):
            cells = tr.find_all("td", recursive=False)
            if not cells:
                continue
            values = [normalized(c.get_text(" ", strip=True)) for c in cells]
            if source == "saga" and len(values) == 6:
                timing, name, exchange, _, _, prize = values
                prize_unit = 10_000
            elif source == "kanazawa" and len(values) == 6:
                _, timing, name, exchange, _, prize = values
                prize_unit = 1_000
            elif source == "tokai" and len(values) == 7:
                timing, _, name, _, _, _, exchange = values
                prize, prize_unit = "", 0
            else:
                continue
            match = re.search(r"(\d{1,2})[月/](\d{1,2})", timing)
            if not match:
                continue
            month, day = map(int, match.groups())
            key_date = date(year + (month <= 3), month, day).isoformat()
            raw_prize = re.match(r"([\d,]+)", prize)
            names = [name_key(part.get_text()) for part in cells[2 if source != "saga" else 1].find_all(["a", "strong", "b"])]
            names.append(name_key(name))
            detail = {"date": key_date, "names": names, "source": source, "exchange": exchange}
            if raw_prize and prize_unit:
                detail["firstPrizeYen"] = int(raw_prize[1].replace(",", "")) * prize_unit
            details.setdefault((venue, key_date), []).append(detail)

    table = BeautifulSoup(assets("iwate"), "html.parser").select_one("table.t-Rw")
    season, venue = None, None
    for tr in table.select("tr"):
        cells = tr.find_all("td", recursive=False)
        if len(cells) == 1:
            heading = compact(cells[0].get_text())
            if match := re.search(r"(盛岡|水沢)/(\d{4})年", heading):
                venue, season = match[1], int(match[2])
            continue
        if len(cells) != 2 or venue is None or season is None:
            continue
        timing, facts = cells
        title = facts.find("b")
        if not title or not compact(title.get_text()).startswith("重"):
            continue
        if match := re.search(r"(\d{1,2})/(\d{1,2})", compact(timing.get_text())):
            month, day = map(int, match.groups())
        else:
            continue
        prize = re.search(r"1着賞金([\d,]+)万円", compact(facts.get_text()))
        if prize:
            key_date = date(year if season < year else season, month, day).isoformat()
            name = re.sub(r"^重(?:第\d+回)?", "", compact(title.get_text()))
            details.setdefault((venue, key_date), []).append(
                {"date": key_date, "names": [name_key(name)], "source": "iwate",
                 "firstPrizeYen": int(prize[1].replace(",", "")) * 10_000}
            )
    return details


def kochi_program(body):
    """Read the graded-race weight and first-prize tables from the fiscal program."""
    weights, prizes = {}, {}
    with pdfplumber.open(BytesIO(body)) as pdf:
        for page in pdf.pages:
            content = normalized(page.extract_text() or "")
            if "高知競馬重賞競走等一覧" in content:
                graded = content.split("準重賞競走", 1)[0]
                for name, weight in re.findall(r"^(.+?)\s+[二三四五]歳[^\n]*\d+\s*(?:m|ｍ)\s+((?:定量|別定|ハンデ)\d*)$", graded, re.M):
                    weights[name_key(name)] = weight
            if "高知競馬賞金諸手当支給要項" in content and "競走名称" in content:
                graded = content.split("準重賞競走", 1)[0]
                for name, prize in re.findall(r"^(.+?)\s+([\d,]+)(?:\s+[\d,]+){5}$", graded, re.M):
                    prizes[name_key(name)] = int(prize.replace(",", "")) * 1_000
    if not weights or not prizes:
        raise ValueError("Missing Kochi weight or first-prize table")
    return weights, prizes
