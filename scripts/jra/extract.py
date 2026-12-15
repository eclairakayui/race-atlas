"""Document-specific extraction. Rows keep their source locations until reconciliation."""

from datetime import date
from io import BytesIO
import re
from unicodedata import normalize
from zipfile import ZipFile

from bs4 import BeautifulSoup
import pdfplumber
from pypdfium2 import PdfDocument


VENUES = "札幌|函館|福島|新潟|中山|東京|中京|京都|阪神|小倉"
SURFACES = {"芝": "turf", "ダ": "dirt", "障": "jump"}
OPEN_SEXES = ["female", "male", "gelding"]


def normalized(text):
    return normalize("NFKC", text).strip()


def compact(text):
    return re.sub(r"\s+", "", normalized(text))


def name_key(text):
    text = compact(text)
    for short, full in (("JCC", "ジョッキークラブカップ"), ("S", "ステークス"), ("C", "カップ"),
                        ("H", "ハンデキャップ")):
        if text.endswith(short):
            return text[:-len(short)] + full
    return text


def race_name(text):
    text = compact(text)
    text = re.sub(r"^第\d+回", "", text)
    text = re.sub(r"\([^()]*(?:トライアル|国際招待)\)$", "", text)
    return name_key(text)


def race_date(year, text):
    match = re.search(r"(\d{1,2})月(\d{1,2})日", normalized(text))
    if not match:
        raise ValueError(f"Unrecognized race date: {text}")
    return date(year, *map(int, match.groups())).isoformat()


def characteristics(text):
    match = re.fullmatch(r"(\d+)歳(以上)?(牝|牡・牝)?", compact(text))
    if not match:
        raise ValueError(f"Unrecognized age and sex conditions: {text}")
    age, older, restriction = match.groups()
    age = int(age)
    sexes = {"牝": ["female"], "牡・牝": ["female", "male"]}
    return {"age": {"min": age} if older else {"min": age, "max": age},
            "sexes": sexes.get(restriction, OPEN_SEXES)}


def html(body):
    encoding = "cp932" if re.search(br"charset\s*=\s*[\"']?shift_jis", body[:4096], re.I) else "utf-8-sig"
    return BeautifulSoup(body.decode(encoding), "html.parser")


def graded_html(body, year):
    parsed = html(body)
    if not any(f"重賞レース一覧{year}年" in compact(node.get_text()) for node in parsed.find_all("h2")):
        raise ValueError("Unexpected graded HTML year or header")
    rows = []
    for index, row in enumerate(parsed.select("tr:has(td.race)"), start=1):
        race = row.select_one(".race")
        grade_label = race.select_one(".grade_icon")
        grade = compact(grade_label.get_text()).replace("・", "")
        if grade not in {"GI", "GII", "GIII", "JGI", "JGII", "JGIII", "L"}:
            raise ValueError(f"Unexpected grade: {grade}")
        grade_label.decompose()
        name = race.get_text(strip=True)
        course = compact(row.select_one(".course").get_text())
        match = re.fullmatch(r"([芝ダ障])([\d,]+)メートル", course)
        if not match:
            raise ValueError(f"Unexpected course: {course}")
        surface, distance = match.groups()
        rows.append({
            "name": name, "location": f"row {index}",
            "fields": {
                "date": race_date(year, row.select_one(".date").get_text()),
                "venue": compact(row.select_one(".place").get_text()),
                "grade": grade, "surface": SURFACES[surface],
                "distanceMeters": int(distance.replace(",", "")),
                **characteristics(row.select_one(".age").get_text()),
            },
        })
    if not rows:
        raise ValueError("Graded HTML has no race rows")
    return rows


def column(line, left, right):
    return compact("".join(char["text"] for char in line["chars"]
                           if left <= (char["x0"] + char["x1"]) / 2 < right))


def graded_pdf(body, year):
    """Read the two independently laid-out columns of the grade reference."""
    rows = []
    with pdfplumber.open(BytesIO(body)) as document:
        for page in document.pages:
            lines = page.extract_text_lines()
            if page.page_number == 1 and not any(
                f"{year}年度重賞競走一覧" in compact(line["text"]) for line in lines[:5]
            ):
                raise ValueError("Unexpected graded PDF year or header")
            for offset in (0, 226.75):
                grade = None
                previous_name = ""
                previous_top = 0
                for line in lines:
                    group = column(line, 71 + offset, 100 + offset)
                    label = re.fullmatch(r"(J?[・･]?GI{1,3}|L)※?", group)
                    if label:
                        grade = label[1].replace("・", "").replace("･", "")
                    name = column(line, 100 + offset, 197 + offset)
                    venue = column(line, 197 + offset, 220 + offset)
                    distance = column(line, 220 + offset, 246 + offset)
                    weight = column(line, 246 + offset, 270 + offset)
                    if not re.fullmatch(VENUES, venue):
                        if name and not name.startswith("("):
                            previous_name, previous_top = name, line["top"]
                        continue
                    if not name and abs(line["top"] - previous_top) < 5:
                        name = previous_name
                    marker = re.match(r"([12])", name) if group.endswith("※") else None
                    if marker:
                        name = name[marker.end():]
                    match = re.fullmatch(r"([\d,]+)(ダ)?", distance)
                    if not match or not grade or not name or weight not in {"定量", "馬齢", "別定", "ハンデ"}:
                        raise ValueError(f"Unexpected grade PDF row: {name} {venue} {distance} {weight} {grade}")
                    fields = {
                        "venue": venue, "distanceMeters": int(match[1].replace(",", "")),
                        "surface": "jump" if grade.startswith("J") else "dirt" if match[2] else "turf",
                        "weight": {"馬齢": "馬齢重量", "ハンデ": "ハンデキャップ"}.get(weight, weight),
                        "grade": grade,
                    }
                    rows.append({
                        "name": race_name(name), "rawName": name, "fields": fields,
                        "location": f"p{page.page_number} y={line['top']:.1f} x={offset}",
                        "reviewMarker": int(marker[1]) if marker else None,
                    })
    if not rows:
        raise ValueError("Graded PDF has no race rows")
    return rows


def listed_pdf(body, year):
    rows = []
    with pdfplumber.open(BytesIO(body)) as document:
        for page in document.pages:
            lines = page.extract_text_lines()
            if page.page_number == 1 and not any(
                f"{year}年度リステッド競走一覧" in compact(line["text"]) for line in lines[:5]
            ):
                raise ValueError("Unexpected listed PDF year or header")
            category = "listed"
            declared = None
            age_counts = None
            listed_index = 0
            for line in lines:
                text = compact(line["text"])
                count = re.search(r"合計競走数(\d+)競走", text)
                if count:
                    declared = int(count[1])
                    ages = re.search(r"2歳:(\d+)競走、3歳:(\d+)競走", text)
                    if ages:
                        age_counts = tuple(map(int, ages.groups()))
                if "リステッド格付申請中の競走" in text:
                    category = "listedApplication"
                if "GIII昇格申請中の競走" in text:
                    category = "gradedApplication"
                venue = column(line, 268, 296)
                if not re.fullmatch(VENUES, venue):
                    continue
                name = column(line, 161, 267)
                day = column(line, 296, 328)
                distance = re.fullmatch(r"([\d,]+)(芝|ダ)(?:・[外直])?", column(line, 344, 394))
                if not name or not distance:
                    raise ValueError(f"Unexpected listed PDF row: {text}")
                fields = {"grade": "L"} if category != "listedApplication" else {}
                if category == "listed" and age_counts:
                    if listed_index < age_counts[0]:
                        fields["age"] = {"min": 2, "max": 2}
                    elif listed_index < sum(age_counts):
                        fields["age"] = {"min": 3, "max": 3}
                    listed_index += 1
                if category == "listedApplication":
                    age = re.fullmatch(r"([23])歳", column(line, 140, 161))
                    if age:
                        fields["age"] = {"min": int(age[1]), "max": int(age[1])}
                rows.append({
                    "name": race_name(name), "location": f"p{page.page_number} y={line['top']:.1f}",
                    "category": category, "fields": fields,
                    "scheduleHint": {
                        "date": race_date(year, day), "venue": venue,
                        "surface": SURFACES[distance[2]], "distanceMeters": int(distance[1].replace(",", "")),
                        "sexes": ["female"] if column(line, 395, 415) == "牝" else OPEN_SEXES,
                    },
                })
            count = sum(row["category"] == "listed" for row in rows)
            if declared is None or count != declared:
                raise ValueError(f"Listed PDF declared {declared} races; extracted {count}")
    return rows


def graded_details(body):
    """Extract only explicit eligibility clauses from the mixed text/outline detail PDFs."""
    rows = []
    heading = re.compile(r"(.+?)\((J?[・･]?GI{1,3}|L)\)$")
    with PdfDocument(body) as document:
        for page_number in range(len(document)):
            page = document[page_number]
            text_page = page.get_textpage()
            lines = text_page.get_text_bounded().splitlines()
            text_page.close()
            page.close()
            heading_row = None
            for line_number, line in enumerate(lines, start=1):
                text = compact(line)
                label = heading.fullmatch(text)
                if label and not re.search(r"[、。/]", label[1]) and "競走" not in label[1]:
                    heading_row = {"name": race_name(label[1]),
                                   "location": f"p{page_number + 1} line {line_number}",
                                   "fields": {}}
                    rows.append(heading_row)
                if heading_row and "除未出走馬および未勝利馬" in text:
                    heading_row["fields"]["eligibility"] = "未出走馬・未勝利馬を除く"
    return [row for row in rows if row["fields"]]


def calendar_zip(body, year):
    with ZipFile(BytesIO(body)) as archive:
        names = [entry for entry in archive.infolist() if entry.filename.endswith(".ics")]
        if len(names) != 1 or names[0].file_size > 2_000_000:
            raise ValueError("Unexpected graded calendar archive")
        calendar = archive.read(names[0]).decode("utf-8-sig")
    lines = re.sub(r"\n[ \t]", "", "\n".join(calendar.splitlines()))
    rows = []
    for event in re.findall(r"BEGIN:VEVENT\n(.*?)\nEND:VEVENT", lines, re.S):
        properties = dict(line.split(":", 1) for line in event.splitlines() if ":" in line)
        date_text = properties["DTSTART;VALUE=DATE"]
        day = date.fromisoformat(date_text)
        if day.year != year:
            raise ValueError(f"Calendar contains a date outside {year}: {day}")
        title = normalized(properties["SUMMARY"])
        match = re.fullmatch(r"(.+?)\((J[・･]?)?(GI{1,3}|L)\)", title)
        if not match:
            raise ValueError(f"Unexpected calendar summary: {title}")
        name, jump, grade = match.groups()
        rows.append({
            "name": race_name(name), "location": properties["UID"],
            "fields": {"date": day.isoformat(), "venue": properties["LOCATION"].removesuffix("競馬場"),
                       "grade": ("J" if jump else "") + grade},
        })
    if not rows:
        raise ValueError("Graded calendar has no events")
    return rows


def spring_program(body, year):
    """Extract season-confirmed named races using the meeting footer and day headers."""
    with pdfplumber.open(BytesIO(body)) as document:
        page = document.pages[0]
        lines = page.extract_text_lines()
        title = next((re.search(rf"{year}年第\d+回({VENUES})競馬番組", compact(line["text"]))
                      for line in lines[:8] if "競馬番組" in compact(line["text"])), None)
        if not title:
            raise ValueError("Unexpected seasonal program year or title")
        venue = title[1]
        day_line = next(line for line in lines if "番号" in compact(line["text"]))
        days = re.findall(r"競走(\d+)", compact(lines[lines.index(day_line) - 1]["text"]))
        dates = re.findall(r"番号(\d+月\d+日)", compact(day_line["text"]))
        if not days or len(days) != len(dates):
            raise ValueError(f"Unmatched program day headers: {days}, {dates}")
        day_map = dict(zip(days, dates, strict=True))
        starts = [char["x0"] for char in day_line["chars"] if char["text"] == "番"]
        if len(starts) != len(dates):
            raise ValueError("Unmatched program day column positions")
        step = starts[1] - starts[0] if len(starts) > 1 else 70
        footer = []
        end = next(line["top"] for line in lines if "本賞金各日計" in compact(line["text"]))
        age_boundaries = sorted(edge["top"] for edge in page.horizontal_edges if edge["x0"] < 57 < edge["x1"])
        ages = [(char["top"], compact(char["text"])) for line in lines for char in line["chars"]
                if 48 < char["x0"] < 63 and compact(char["text"]) in {"2", "3", "4"}]
        international = any(re.search(r"平地オープン全競走を\(?国際\)?とします", compact(line["text"]))
                            for line in lines)
        for line in lines:
            if line["top"] <= end:
                continue
            entry = re.match(r"\((\d+)[−ー－–-](\d+)\)(.+)", column(line, 125, 345))
            if not entry:
                continue
            day, number, label = entry.groups()
            grade = re.search(r"\((J?[・･]?GI{1,3}|L)(?:※\d*)?\)$", label)
            name = race_name(label[:grade.start()] if grade else label)
            fields = {"date": race_date(year, day_map[day]), "venue": venue,
                      "grade": grade[1].replace("・", "").replace("･", "") if grade else "OP"}
            start = starts[days.index(day)]
            grid = [line for line in lines if day_line["bottom"] < line["top"] < end]
            number_lines = [line for line in grid if column(line, start - 3, start + 11) == number]
            if len(number_lines) == 1:
                line_top = number_lines[0]["top"]
                # A named open race is in the same grid cell as its race number.
                # The nearest preceding course line in that day column begins the cell.
                cell = [(line["top"], column(line, start + 12, start + step - 1)) for line in grid]
                course_re = re.compile(r"^(\d[\d,]+)\(([芝ダ障])(?:・[外直])?")
                courses = [(top, course_re.match(value)) for top, value in cell if course_re.match(value)]
                before = [index for index, (top, _) in enumerate(courses) if top <= line_top + 3]
                if before:
                    index = before[-1]
                    top, course = courses[index]
                    bottom = courses[index + 1][0] if index + 1 < len(courses) else end
                    body_text = "".join(value for y, value in cell if top < y < bottom)
                    if name_key(name) in name_key(body_text):
                        surface = "jump" if fields["grade"].startswith("J") else SURFACES[course[2]]
                        fields.update(surface=surface, distanceMeters=int(course[1].replace(",", "")))
                        age_group = [int(age) for y, age in ages if not any(
                            min(y, line_top) < boundary < max(y, line_top) for boundary in age_boundaries
                        )]
                        if len(age_group) == 1:
                            age = age_group[0]
                            fields["age"] = {"min": age, **({"max": age} if age < 4 else {})}
                        weight = re.search(r"ハンデ|定量|別定[AB]?", body_text)
                        if weight:
                            fields["weight"] = "ハンデキャップ" if weight[0] == "ハンデ" else weight[0]
                        elif any("競走は馬齢重量とします" in compact(line["text"]) for line in lines):
                            fields["weight"] = "馬齢重量"
                        if "(牝)" in body_text:
                            fields["sexes"] = ["female"]
                        badges = re.findall(r"特指|指定|混合|国際", body_text)
                        if surface != "jump" and international:
                            badges.insert(0, "国際")
                        if badges:
                            fields["eligibility"] = "・".join(dict.fromkeys(badges))
            footer.append({"name": name, "location": f"day {day} race {number}", "fields": fields})
        if not footer:
            raise ValueError(f"Seasonal program produced no named races: {venue}")
        return footer
