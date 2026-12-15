"""Extract the NAR annual HTML and independent official programme tables."""

from io import BytesIO
import re

from bs4 import BeautifulSoup
import pdfplumber

from jra.extract import OPEN_SEXES, compact, normalized, race_date


CENTRAL_VENUES = {"札幌", "函館", "福島", "新潟", "東京", "中山", "中京", "京都", "阪神", "小倉"}
GRADES = {
    "g1": "GI", "g2": "GII", "g3": "GIII", "g3_01": "GIII",
    "jpn1": "JpnI", "jpn2": "JpnII", "jpn3": "JpnIII",
    "j_n_kouryu": None,
}


def annual_html(body, year):
    soup = BeautifulSoup(body, "html.parser")
    months, rows = set(), []
    for section in soup.select("#list > .month"):
        title = section.select_one("h3")
        period = re.fullmatch(r"(\d{4})年(\d{1,2})月", compact(title.get_text()))
        if not period or int(period[1]) != year or int(period[2]) in months:
            raise ValueError(f"Unexpected NAR annual heading: {title.get_text()}")
        month = int(period[2])
        months.add(month)
        cards = section.select("li.js-item")
        if not cards:
            raise ValueError(f"Empty NAR calendar month: {month}")
        for card in cards:
            label = card.select_one("h4")
            grade_keys = set(label.get("class", ())) & GRADES.keys()
            timings = card.find_all("p", limit=2)
            if len(grade_keys) != 1 or len(timings) != 2:
                raise ValueError(f"Unrecognized NAR row: {card.get_text(' ', strip=True)}")
            name = compact(label.get_text())
            code = next(iter(grade_keys))
            timing = normalized(timings[0].get_text())
            day = None if timing in {"未定", "未発表"} else race_date(year, timing)
            if day and int(day[5:7]) != month:
                raise ValueError(f"Date outside heading: {name}")
            course = re.fullmatch(r"(\S+)\s+[左右直]\s*([\d,]+|未定)m?(?:\s+.*)?", normalized(timings[1].get_text(" ")))
            if not course:
                raise ValueError(f"Unrecognized NAR course: {name}")
            venue = None if course[1] == "未定" else course[1]
            meters = None if course[2] == "未定" else int(course[2].replace(",", ""))
            classification = card.get("data-cate")
            if classification not in {"age_2", "age_3", "under_1500", "over_1600"}:
                raise ValueError(f"Unrecognized NAR age group: {name}")
            rows.append({
                "name": name, "month": month, "date": day, "venue": venue, "distanceMeters": meters,
                "grade": GRADES[code], "review": "GII" if code == "g3_01" else None,
                "ageGroup": classification, "femaleOnly": "mare" in re.findall(r"[a-z]+", card.get("data-subcate", "")),
            })
    if months != set(range(1, 13)) or len({row["name"] for row in rows}) != len(rows):
        raise ValueError("NAR annual list is incomplete or has duplicate names")
    return rows


def pdf_rows(body, year, header):
    with pdfplumber.open(BytesIO(body)) as pdf:
        if not any(str(year) in compact(page.extract_text() or "") for page in pdf.pages):
            raise ValueError(f"Unrecognized PDF programme year: {year}")
        tables = [table for page in pdf.pages for table in page.extract_tables()
                  if tuple(compact(cell or "") for cell in table[0]) == header]
    if not tables:
        raise ValueError("No verified table format found in official PDF")
    return [row for table in tables for row in table[1:]]


def age(text):
    match = re.fullmatch(r"([234])歳(以上)?", text)
    if not match:
        raise ValueError(f"Unrecognized PDF age: {text}")
    minimum = int(match[1])
    return {"min": minimum} if match[2] else {"min": minimum, "max": minimum}


def race_sexes(restriction):
    choices = {"": OPEN_SEXES, "牝": ["female"], "牡・牝": ["female", "male"]}
    if restriction not in choices:
        raise ValueError(f"Unrecognized PDF sex condition: {restriction}")
    return choices[restriction]


def exchange_pdf(body, year):
    rows = pdf_rows(body, year, ("実施日", "競走名", "競走条件", "", "格", "競走距離", "実施場"))
    result = []
    previous_age = None
    for day, name, condition, sex, tier, distance, venue in rows:
        if condition:
            previous_age = age(compact(condition))
        # A vertically merged cell repeats the age group visually but not in extracted rows.
        if previous_age is None:
            raise ValueError(f"Missing age group in JRA exchange table: {name}")
        result.append({
            "name": re.sub(r"\(JRAオープン交流競走\)$", "", compact(name)),
            "date": race_date(year, compact(day)), "venue": compact(venue),
            "distanceMeters": int(compact(distance).removesuffix("m").replace(",", "")),
            "tier": None if compact(tier) == "-" else compact(tier),
            "age": previous_age, "sexes": race_sexes(compact(sex)),
        })
    return result


def first_quarter_pdf(body, year):
    rows = pdf_rows(body, year, ("実施日", "曜日", "回次", "競走名", "格付け", "実施場", "距離", "競走条件", "負担重量", "備考"))
    result = []
    for day, _, _, name, grade, venue, distance, condition, weight, _ in rows:
        if not compact(day).startswith(f"{year}年"):
            raise ValueError(f"Unexpected year in NAR first-quarter table: {day}")
        condition = compact(condition)
        female = condition.endswith("牝馬")
        result.append({
            "name": compact(name), "date": race_date(year, day), "venue": compact(venue),
            "grade": compact(grade), "distanceMeters": int(compact(distance).replace(",", "")),
            "age": age(condition.removesuffix("牝馬")), "sexes": race_sexes("牝" if female else ""),
            "weight": compact(weight),
        })
    return result


def organizers_html(body):
    soup = BeautifulSoup(body, "html.parser")
    venues = {}
    for row in soup.select("tr"):
        cells = row.find_all("td", recursive=False)
        if len(cells) != 2:
            continue
        organizer, course = (compact(cell.get_text(" ", strip=True)) for cell in cells)
        if course.endswith("競馬場"):
            for venue in course.split("、"):
                venues[venue.removesuffix("競馬場")] = organizer
    return venues

