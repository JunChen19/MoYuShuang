"""Deterministic and fail-closed game-review rules for OCR output."""
import csv
import io
import re
import unicodedata
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime

RULE_VERSION = 1
MIN_WORD_CONFIDENCE = 80
APP_NAMES = {
    "王者荣耀": "honor-of-kings",
    "honor of kings": "honor-of-kings",
    "原神": "genshin",
    "genshin impact": "genshin",
    "和平精英": "game-for-peace",
    "英雄联盟手游": "wild-rift",
    "league of legends: wild rift": "wild-rift",
    "minecraft": "minecraft",
    "我的世界": "minecraft",
}
HEADINGS = {
    "screen time": {"most used"},
    "屏幕使用时间": {"使用最多", "使用最多的app"},
    "屏幕时间": {"使用最多", "使用最多的app"},
    "数字健康": {"应用使用时长", "应用使用时间"},
    "digital wellbeing": {"app usage"},
}
NUMBER_DATE = re.compile(r"([0-9]{4})([-/])([0-9]{1,2})\2([0-9]{1,2})")
CHINESE_DATE = re.compile(r"([0-9]{4})年([0-9]{1,2})月([0-9]{1,2})日")
ENGLISH_DATE = re.compile(
    r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|"
    r"sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?) [0-9]{1,2}, [0-9]{4}"
)
DURATION = re.compile(
    r"(?:(?P<hours>[0-9]{1,2}) ?(?:小时|hours?|hrs?|h)(?: ?(?P<extra>[0-9]{1,2}) ?(?:分钟|minutes?|mins?|m))?"
    r"|(?P<minutes>[0-9]{1,4}) ?(?:分钟|minutes?|mins?|m))"
)
ROW = re.compile(r"(?P<name>.+?)(?: |: ?)(?P<duration>[0-9].*)")


@dataclass(frozen=True)
class Line:
    text: str
    confidence: float


class ManualReview(Exception):
    """The reason code can be shared without disclosing recognized text."""


def normalize(text):
    text = unicodedata.normalize("NFKC", text).casefold().strip()
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r"(?<=[\u3400-\u9fff]) (?=[\u3400-\u9fff])", "", text)
    text = re.sub(r"(?<=\w) (?=[年月日])|(?<=[年月]) (?=[0-9])", "", text)
    return text


def lines_from_tsv(raw):
    groups = defaultdict(list)
    for row in csv.DictReader(io.StringIO(raw), delimiter="\t", quoting=csv.QUOTE_NONE):
        if row.get("level") != "5" or not row.get("text", "").strip():
            continue
        key = tuple(row[field] for field in ("block_num", "par_num", "line_num"))
        groups[key].append((int(row["left"]), row["text"], float(row["conf"])))
    return [
        Line(normalize(" ".join(text for _, text, _ in words)), min(conf for _, _, conf in words))
        for group in groups.values() if (words := sorted(group))
    ]


def parse_date(text):
    try:
        if match := NUMBER_DATE.fullmatch(text):
            return date(*(int(match[index]) for index in (1, 3, 4)))
        if match := CHINESE_DATE.fullmatch(text):
            return date(*(int(value) for value in match.groups()))
        if ENGLISH_DATE.fullmatch(text):
            for fmt in ("%B %d, %Y", "%b %d, %Y"):
                try:
                    return datetime.strptime(text, fmt).date()
                except ValueError:
                    continue
    except ValueError:
        return None
    return None


def parse_minutes(text):
    match = DURATION.fullmatch(text)
    if not match:
        raise ManualReview("ambiguous_duration")
    hours, extra, minutes = (int(match[field] or 0) for field in ("hours", "extra", "minutes"))
    total = hours * 60 + extra + minutes
    if extra >= 60 or not 1 <= total <= 1440:
        raise ManualReview("ambiguous_duration")
    return total


def extract_apps(lines, usage_day):
    titles = [index for index, line in enumerate(lines) if line.text in HEADINGS]
    if len(titles) != 1:
        raise ManualReview("unsupported_layout")
    start = titles[0]
    title = lines[start]
    sections = [
        index for index, line in enumerate(lines[start + 1:], start + 1)
        if line.text in HEADINGS[title.text]
    ]
    if len(sections) != 1 or sections[0] == len(lines) - 1:
        raise ManualReview("unsupported_layout")
    end = sections[0]
    dates = [(line, parsed) for line in lines[start + 1:end] if (parsed := parse_date(line.text))]
    if len(dates) != 1:
        raise ManualReview("ambiguous_date")
    date_line, shown_date = dates[0]
    key_lines = [title, date_line, *lines[end:]]
    if any(line.confidence < MIN_WORD_CONFIDENCE for line in key_lines):
        raise ManualReview("low_confidence")
    if shown_date != usage_day:
        raise ManualReview("wrong_date")

    apps = {}
    for line in lines[end + 1:]:
        if match := ROW.fullmatch(line.text):
            name, duration = match["name"].strip().removesuffix(":"), match["duration"]
        else:
            # OCR without a detected gap between a Chinese name and a duration.
            match = re.fullmatch(r"([^0-9]+?)([0-9].*)", line.text)
            if not match:
                raise ManualReview("ambiguous_duration")
            name, duration = match.groups()
        app = APP_NAMES.get(name)
        if not app:
            raise ManualReview("unknown_app")
        if app in apps:
            raise ManualReview("duplicate_evidence")
        apps[app] = parse_minutes(duration)
    return apps


def review(images, usage_day, claimed_minutes):
    """Each image must describe distinct app totals for the same calendar day."""
    apps = {}
    for lines in images:
        recognized = extract_apps(lines, usage_day)
        if apps.keys() & recognized.keys():
            raise ManualReview("duplicate_evidence")
        apps.update(recognized)
    total = sum(apps.values())
    if not apps or total != claimed_minutes:
        raise ManualReview("minutes_mismatch")
    return total
