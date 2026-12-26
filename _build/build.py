# -*- coding: utf-8 -*-
"""크루즈알리미 사이트 생성기.

data/ 폴더의 정보 파일(JSON)을 읽어 사이트 전체를 새로 만든다.
설치할 것 없이 파이썬 기본 기능만 쓴다.

    python _build/build.py                 # data/ 만으로 _build/_out/site 에 만든다
    python _build/build.py --samples       # 견본 데이터(_build/sample_data)도 함께 넣어 만든다
    python _build/build.py --today 2027-01-05   # 오늘 날짜를 바꿔서 종료 처리를 시험한다
    python _build/build.py --apply         # 만든 결과를 실제 폴더에 반영한다(설정이 live일 때만)

순서: ① 정보 파일 검사 → ② 임시 폴더에 전체 생성 → ③ 결과 검사 → (④ 반영)
끝날 때 돌려주는 값: 0 = 정상, 2 = 결과 검사 실패(반영하면 안 됨)
"""
import argparse
import base64
import hashlib
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse
from xml.etree import ElementTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fields as F  # noqa: E402
import episodes as EP  # noqa: E402
import affiliate as AF  # noqa: E402
import articles as AR  # noqa: E402
import alerts as AL  # noqa: E402
import check_fixed  # noqa: E402

BUILD_DIR = Path(__file__).resolve().parent
ROOT = BUILD_DIR.parent
DATA_DIR = ROOT / "data"
SAMPLE_DIR = BUILD_DIR / "sample_data"
OUT_DIR = BUILD_DIR / "_out" / "site"
LOG_DIR = BUILD_DIR / "logs"
MANIFEST_PATH = BUILD_DIR / "generated.json"
KST = timezone(timedelta(hours=9))

# 손으로 관리하는 것: 그대로 복사한다(파트너 페이지의 검색 차단 표시 포함).
STATIC_DIRS = ["assets", "partners", "m"]
STATIC_FILES = ["404.html", "favicon.svg", "logo.svg", "logo-light.svg", "og-allimi.png"]
# 생성기로 바꾸면서 없어지는 옛 파일(반영할 때 지운다).
LEGACY_REMOVE = ["verified/index.html"]

_GLUE = re.compile(r"([)\]])(?=[가-힣])")


def e(text, quote=True):
    """글자를 HTML에 안전하게 넣는다. "(타이베이)에서"처럼 닫는 괄호 바로 뒤 한글에서
    줄이 끊기지 않게 보이지 않는 이음 글자(U+2060)를 넣는다."""
    return _GLUE.sub("\\1\u2060", html.escape(str(text), quote))

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass


# ════════════════════════════════════════════════════════════════════════
# 기록
# ════════════════════════════════════════════════════════════════════════
class Log:
    def __init__(self):
        self.lines = []
        self.skipped = []    # 건너뛴 정보 파일
        self.warnings = []
        self.errors = []     # 결과 검사 실패

    def say(self, text):
        self.lines.append(text)
        print(text)

    def warn(self, text):
        self.warnings.append(text)
        self.say("  주의: " + text)

    def skip(self, name, reasons):
        self.skipped.append({"file": name, "reasons": reasons})
        self.say(f"  건너뜀: {name}")
        for reason in reasons:
            self.say(f"     - {reason}")

    def fail(self, text):
        self.errors.append(text)
        self.say("  실패: " + text)


# ════════════════════════════════════════════════════════════════════════
# 날짜와 글자 도우미
# ════════════════════════════════════════════════════════════════════════
def parse_date(value):
    try:
        return date.fromisoformat(str(value)[:10])
    except (TypeError, ValueError):
        return None


def fmt_date(value):
    d = parse_date(value)
    return d.strftime("%Y.%m.%d") if d else "미확인"


def fmt_range(start, end):
    a, b = parse_date(start), parse_date(end)
    if not a:
        return "미확인"
    if not b:
        return a.strftime("%Y.%m.%d")
    if a.year == b.year:
        return f"{a.strftime('%Y.%m.%d')}–{b.strftime('%m.%d')}"
    return f"{a.strftime('%Y.%m.%d')}–{b.strftime('%Y.%m.%d')}"


def fmt_day(start, end=None):
    """일정표의 날짜 칸: 5/1, 5/1–2, 12/31–1/4"""
    a, b = parse_date(start), parse_date(end)
    if not a:
        return e(str(start or "—"))
    if not b or b == a:
        return f"{a.month}/{a.day}"
    if a.month == b.month:
        return f"{a.month}/{a.day}–{b.day}"
    return f"{a.month}/{a.day}–{b.month}/{b.day}"


def dday_text(depart, today):
    d = parse_date(depart)
    if not d:
        return ""
    left = (d - today).days
    if left < 0:
        return F.STATUS_SHOW[F.STATUS_ENDED]
    return "D-DAY" if left == 0 else f"D-{left}"


def yes_no(value, yes="포함", no="별도"):
    if value is True:
        return yes
    if value is False:
        return no
    return "미확인"


def money(amount, currency):
    try:
        number = f"{float(amount):,.0f}"
    except (TypeError, ValueError):
        return "미확인"
    if currency == "KRW":
        return f"{number}원"
    if currency == "USD":
        return f"US${number}"
    return f"{number} {currency or ''}".strip()


def text_of(item):
    """목록 항목은 글자이거나 {text, src}다."""
    if isinstance(item, dict):
        return str(item.get(F.ITEM_TEXT) or "")
    return "" if item is None else str(item)


def glue_dots(markup):
    """좁은 칸에서 "물·커피·차" 같은 묶음이 가운뎃점 앞뒤에서 끊기지 않게 이음 글자를 넣는다."""
    return markup.replace("·", "\u2060·\u2060")


def mark(text):
    """화면 글자를 안전하게 바꾸고, 강조 표시 [인천]을 굵은 글씨로 바꾼다."""
    return re.sub(r"\[([^\[\]]+)\]", r"<strong>\1</strong>", e(str(text)))


def depart_dates(record):
    """일정의 출항일 목록(오름차순). sailings가 있으면 그 날짜들, 없으면 depart_date 하나."""
    dates = [parse_date(x.get(F.DEPART_DATE)) for x in record.get(F.SAILINGS) or [] if isinstance(x, dict)]
    if not dates:
        dates = [parse_date(record.get(F.DEPART_DATE))]
    return sorted(d for d in dates if d)


def next_depart(record, today):
    dates = depart_dates(record)
    upcoming = [d for d in dates if d >= today]
    return upcoming[0] if upcoming else (dates[-1] if dates else None)


_ASSET_VERSIONS = {}


def asset_version(relative):
    if relative not in _ASSET_VERSIONS:
        import hashlib
        _ASSET_VERSIONS[relative] = hashlib.sha1((ROOT / relative).read_bytes()).hexdigest()[:8]
    return _ASSET_VERSIONS[relative]


def lines(items, indent=10):
    pad = " " * indent
    return "\n".join(pad + item for item in items if item)


# ════════════════════════════════════════════════════════════════════════
# ① 정보 파일 읽기와 검사
# ════════════════════════════════════════════════════════════════════════
def load_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def load_records(folders, log):
    records = []
    for folder in folders:
        for kind in F.KINDS:
            for path in sorted((folder / kind).glob("*.json")):
                name = f"{folder.name}/{kind}/{path.name}"
                try:
                    record = load_json(path)
                except (ValueError, OSError) as error:
                    log.skip(name, [f"파일을 읽을 수 없음: {error}"])
                    continue
                if not isinstance(record, dict):
                    log.skip(name, ["내용이 정보 한 건의 형식이 아님"])
                    continue
                record["_file"] = name
                record.setdefault(F.KIND, kind)
                records.append(record)
    return records


def all_strings(value, top=True):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for key, inner in value.items():
            if str(key).startswith("_") or (top and key in F.SITE_IGNORED):
                continue   # 영상·카드·게시 글은 사이트에 나오지 않으므로 여기서는 보지 않는다.
            yield from all_strings(inner, False)
    elif isinstance(value, list):
        for inner in value:
            yield from all_strings(inner, False)


def is_web_url(value):
    parsed = urlparse(str(value or ""))
    return parsed.scheme == "https" and bool(parsed.netloc)


def empty(value):
    return value is None or value == "" or value == [] or value == {}


def check_record(record, config):
    """정보 한 건을 검사해 문제 목록을 돌려준다. 비어 있으면 통과."""
    problems = []
    kind = record.get(F.KIND)
    if kind not in F.KINDS:
        return [f"종류({F.KIND})가 다섯 가지 중 하나가 아님: {kind}"]
    if not empty(record.get(F.SCHEMA_VERSION)) and record.get(F.SCHEMA_VERSION) not in F.SUPPORTED_SCHEMA:
        return [f"생성기가 모르는 형식 판 번호({F.SCHEMA_VERSION}={record.get(F.SCHEMA_VERSION)}). 생성기를 먼저 고쳐야 함"]

    has_sailings = kind == F.KIND_SCHEDULE and not empty(record.get(F.SAILINGS))
    required = F.REQUIRED_COMMON + ([F.SAILINGS] if has_sailings else F.REQUIRED_BY_KIND[kind])
    for key in required:
        value = record.get(key)
        if value is None or value == "" or value == {} or (value == [] and key != F.FACTS):
            problems.append(f"필수 칸이 비어 있음: {key}")

    slug = str(record.get(F.SLUG) or "")
    if slug and not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", slug):
        problems.append(f"주소 이름({F.SLUG})은 영문 소문자·숫자·붙임표만 가능: {slug}")

    if record.get(F.STATUS) not in F.STATUSES and not empty(record.get(F.STATUS)):
        problems.append(f"상태({F.STATUS})가 정해진 값이 아님: {record.get(F.STATUS)}")

    # 출처와 확인일
    if not empty(record.get(F.CHECKED_AT)) and not parse_date(record.get(F.CHECKED_AT)):
        problems.append(f"확인일({F.CHECKED_AT}) 날짜 형식이 아님(예: 2026-12-01)")  # 고정 허용: 화면이 아니라 도움말의 날짜 예시
    allowed = [d.lower() for d in config.get("allowed_source_domains", [])]
    sources = record.get(F.SOURCES) or []
    if not isinstance(sources, list):
        sources = []
        problems.append("출처 칸이 목록 형식이 아님")
    source_ids = set()
    for index, source in enumerate(sources, 1):
        if not isinstance(source, dict):
            problems.append(f"출처 {index}: 형식이 맞지 않음")
            continue
        sid = source.get(F.SRC_ID)
        if empty(sid):
            problems.append(f"출처 {index}: id가 없음")
        elif sid in source_ids:
            problems.append(f"출처 {index}: id가 겹침({sid})")
        source_ids.add(sid)
        if empty(source.get(F.SRC_NAME)):
            problems.append(f"출처 {index}: 이름이 없음")
        if not is_web_url(source.get(F.SRC_URL)):
            problems.append(f"출처 {index}: 주소가 https로 시작하는 웹 주소가 아님")
        elif allowed:
            host = urlparse(source[F.SRC_URL]).netloc.lower()
            if not any(host == d or host.endswith("." + d) for d in allowed):
                problems.append(f"출처 {index}: 허용 목록에 없는 도메인({host})")
        if not parse_date(source.get(F.SRC_CHECKED)):
            problems.append(f"출처 {index}: 확인일이 없거나 날짜 형식이 아님")
        if source.get(F.SRC_OFFICIAL_KIND) not in F.OFFICIAL_KINDS:
            problems.append(f"출처 {index}: 공식 출처 구분({F.SRC_OFFICIAL_KIND})이 정해진 값이 아님(선사·한국 판매사·항만·정부): "
                            f"{source.get(F.SRC_OFFICIAL_KIND)}")

    # 목록 항목마다 붙은 출처 id가 실제로 있는지
    def check_src(items, label):
        for index, item in enumerate(items or [], 1):
            if isinstance(item, dict) and not empty(item.get(F.ITEM_SRC)) and item.get(F.ITEM_SRC) not in source_ids:
                problems.append(f"{label} {index}번째: 없는 출처 id를 가리킴({item.get(F.ITEM_SRC)})")

    for key in (F.FACTS, F.ITINERARY, F.INCLUDED, F.NOT_INCLUDED, F.STEPS, F.KOREA_CALLS, F.SIZE_COMPARE, F.SAILINGS):
        check_src(record.get(key), key)
    for index, fact in enumerate(record.get(F.FACTS) or [], 1):
        if not isinstance(fact, dict) or any(empty(fact.get(k)) for k in (F.FACT_LABEL, F.FACT_TEXT, F.ITEM_SRC)):
            problems.append(f"facts {index}번째: label·text·src 중 빠진 것이 있음")

    # 금지 문구(사이트에 나오는 칸만)
    text = " ".join(all_strings(record))
    for phrase in F.BANNED_PHRASES:
        if phrase in text:
            problems.append(f"금지 문구가 들어 있음: “{phrase}”")

    # 제휴 표시
    affiliate = record.get(F.AFFILIATE) or {}
    if affiliate.get(F.AFF_URL):
        if not is_web_url(affiliate.get(F.AFF_URL)):
            problems.append("추천 링크 주소가 https 웹 주소가 아님")
        if empty(affiliate.get(F.AFF_DISCLOSURE)):
            problems.append("추천 링크가 있는데 제휴 표시 문구가 없음")
        if empty(affiliate.get(F.AFF_PARTNER)):
            problems.append("추천 링크가 있는데 여행사 이름이 없음")

    if kind == F.KIND_SCHEDULE:
        if has_sailings:
            for index, sailing in enumerate(record[F.SAILINGS], 1):
                missing = [k for k in F.REQUIRED_SAILING if empty((sailing or {}).get(k))]
                if missing:
                    problems.append(f"묶음 일정 {index}번째: 빠진 칸 {', '.join(missing)}")
                elif not parse_date(sailing[F.DEPART_DATE]):
                    problems.append(f"묶음 일정 {index}번째: 출항일 날짜 형식이 아님")
        else:
            depart, back = parse_date(record.get(F.DEPART_DATE)), parse_date(record.get(F.RETURN_DATE))
            if not empty(record.get(F.DEPART_DATE)) and not depart:
                problems.append("출항일 날짜 형식이 아님")
            if not empty(record.get(F.RETURN_DATE)) and not back:
                problems.append("귀항일 날짜 형식이 아님")
            if depart and back and back < depart:
                problems.append("귀항일이 출항일보다 앞섬")
        for index, row in enumerate(record.get(F.ITINERARY) or [], 1):
            if not isinstance(row, dict) or empty(row.get(F.IT_PORT)) or empty(row.get(F.IT_DATE)):
                problems.append(f"일정표 {index}번째 줄: 날짜 또는 지역이 없음")
        # 가격이 있으면 조건이 함께 있어야 한다(DATA_FORMAT.md 8장).
        for index, fare in enumerate(record.get(F.FARES) or [], 1):
            if not isinstance(fare, dict):
                problems.append(f"요금 {index}: 형식이 맞지 않음")
                continue
            if empty(fare.get(F.FARE_AMOUNT)):
                continue  # 금액이 없으면 화면에 "미확인"으로 보여 준다.
            for key in F.REQUIRED_FARE:
                if fare.get(key) is None or fare.get(key) == "":
                    problems.append(f"요금 {index}: 금액은 있는데 조건이 빠짐({key})")
            if not empty(fare.get(F.FARE_SOURCE)) and fare.get(F.FARE_SOURCE) not in source_ids:
                problems.append(f"요금 {index}: 없는 출처 id를 가리킴({fare.get(F.FARE_SOURCE)})")

    for key, table in named_tables(record):
        columns, rows = table.get(F.TABLE_COLUMNS) or [], table.get(F.TABLE_ROWS) or []
        if not columns or any(len(row) != len(columns) for row in rows):
            problems.append(f"표({key})의 칸 수가 제목 줄과 맞지 않음")

    if kind == F.KIND_PREP:
        for index, step in enumerate(record.get(F.STEPS) or [], 1):
            if not isinstance(step, dict) or empty(step.get(F.STEP_TITLE)):
                problems.append(f"단계 {index}: 제목이 없음")
        for index, link in enumerate(record.get(F.OFFICIAL_LINKS) or [], 1):
            if not is_web_url((link or {}).get(F.LINK_URL)):
                problems.append(f"공식 링크 {index}: https 웹 주소가 아님")

    return problems


def named_tables(record):
    """표 칸들: table, compare_table, cabin_table 처럼 이름이 table로 끝나는 칸."""
    found = []
    for key, value in record.items():
        if (key == F.TABLE or key.endswith("_table")) and isinstance(value, dict) and F.TABLE_COLUMNS in value:
            found.append((key, value))
    return found


def prepare_records(records, config, today, log):
    """검사를 통과한 것만 남기고, 화면에 쓸 값(주소·상태)을 붙인다."""
    good, seen_urls, seen_ids = [], {}, {}
    for record in records:
        problems = check_record(record, config)
        url = f"/{record.get(F.KIND)}/{record.get(F.SLUG)}"
        if not problems and url in seen_urls:
            problems.append(f"주소가 다른 파일과 겹침: {url} ({seen_urls[url]})")
        if not problems and record[F.ID] in seen_ids:
            problems.append(f"고유 번호가 다른 파일과 겹침: {record[F.ID]} ({seen_ids[record[F.ID]]})")
        if problems:
            log.skip(record["_file"], problems)
            continue
        seen_urls[url] = record["_file"]
        seen_ids[record[F.ID]] = record["_file"]
        record["_url"] = url
        # 화면에 보이는 요약만 쉬운 말로 바꾼다. 데이터 파일은 그대로 둔다(fields.PLAIN_WORDS).
        for old, new in F.PLAIN_WORDS.items():
            if isinstance(record.get(F.SUMMARY), str):
                record[F.SUMMARY] = record[F.SUMMARY].replace(old, new)

        status = record[F.STATUS]
        due = parse_date(record.get(F.RECHECK_DUE))
        if status == F.STATUS_OK and due and due < today:
            status = F.STATUS_RECHECK
            log.warn(f"{record['_file']}: 재확인 예정일({due})이 지나 '재확인 필요'로 표시")
        if record[F.KIND] == F.KIND_SCHEDULE:
            dates = depart_dates(record)
            if dates and dates[-1] < today:   # 묶음이면 마지막 출항일까지 지나야 종료
                status = F.STATUS_ENDED
            record["_next"] = next_depart(record, today)
        record["_status"] = status
        record["_ended"] = status == F.STATUS_ENDED
        good.append(record)
    return good


def load_videos(folders, by_id, log):
    videos, seen = [], set()
    for folder in folders:
        path = folder / "videos.json"
        if not path.exists():
            continue
        name = f"{folder.name}/videos.json"
        try:
            items = load_json(path)
        except (ValueError, OSError) as error:
            log.skip(name, [f"파일을 읽을 수 없음: {error}"])
            continue
        for item in items if isinstance(items, list) else []:
            number = item.get(F.V_NO)
            label = f"{name} #{number}"
            problems = []
            if not isinstance(number, int) or number < 1:
                problems.append("영상 번호가 1 이상의 정수가 아님")
            elif number in seen:
                problems.append("영상 번호가 겹침")
            if empty(item.get(F.V_TITLE)):
                problems.append("영상 제목이 없음")
            if item.get(F.V_INFO_ID) not in by_id:
                problems.append(f"연결된 정보가 없거나 검사에서 떨어짐: {item.get(F.V_INFO_ID)}")
            text = " ".join(all_strings(item))
            problems += [f"금지 문구가 들어 있음: “{p}”" for p in F.BANNED_PHRASES + F.PROMISE_PHRASES if p in text]
            if item.get(F.V_DM_KIND) and item[F.V_DM_KIND] not in F.DM_KINDS:
                problems.append(f"정리본 모양 값이 목록에 없음: {item[F.V_DM_KIND]} (쓸 수 있는 값: {', '.join(F.DM_KINDS)})")
            for key in (F.V_YOUTUBE, F.V_INSTAGRAM, F.V_THREADS):
                if item.get(key) and not is_web_url(item[key]):
                    problems.append(f"{key}: https 웹 주소가 아님")
            if problems:
                log.skip(label, problems)
                continue
            seen.add(number)
            item["_info"] = by_id[item[F.V_INFO_ID]]
            item["_url"] = f"/v/{number}"
            videos.append(item)
    videos.sort(key=lambda v: v[F.V_NO], reverse=True)
    return videos


# ════════════════════════════════════════════════════════════════════════
# ② 화면 조각
# ════════════════════════════════════════════════════════════════════════
PHOTOS_URL = "https://raw.githubusercontent.com/otongtae-art/cruise-allimi-video/main/kit/photos.mjs"
PHOTOS_CACHE = DATA_DIR / "photos.json"


def load_photos(log):
    """제작 저장소 kit/photos.mjs 의 PHOTOS 목록을 읽는다. 받지 못하면 지난번에 받아 둔 data/photos.json 을 쓴다."""
    import urllib.request
    photos = None
    try:
        with urllib.request.urlopen(PHOTOS_URL, timeout=15) as r:
            src = r.read().decode("utf-8")
        body = src.split("export const PHOTOS = [", 1)[1].split("\n];", 1)[0]
        # 한 줄에 객체 하나. 줄 끝의 '// 메모'는 읽지 않는다(12-19 부터 메모 달린 줄 때문에 목록 전체를 못 받던 문제)
        photos = [json.JSONDecoder().raw_decode(line.strip())[0] for line in body.splitlines() if line.strip().startswith("{")]
        if not photos:
            raise ValueError("사진 0장")
        new = json.dumps(photos, ensure_ascii=False, indent=1) + "\n"
        if not PHOTOS_CACHE.exists() or PHOTOS_CACHE.read_text(encoding="utf-8") != new:
            PHOTOS_CACHE.write_text(new, encoding="utf-8", newline="\n")
    except Exception as exc:  # 네트워크가 없거나 형식이 바뀌면 받아 둔 목록으로
        if PHOTOS_CACHE.exists():
            photos = json.loads(PHOTOS_CACHE.read_text(encoding="utf-8"))
        print(f"  사진 목록을 새로 받지 못해 받아 둔 목록을 씀({exc.__class__.__name__})")
    return photos or []


VIDEO_CLIPS = DATA_DIR / "video-clips.json"


def _first(item, *keys):
    for k in keys:
        v = item.get(k)
        if isinstance(v, str) and v.strip():
            return v.strip()
    return ""


def load_video_clips(log):
    """영상 클립 저작자 표시 목록(sync_credits.py 가 받아 둔 data/video-clips.json). 없거나 깨졌으면 빈 목록.
    모양: [{...}] 또는 {"clips": [{...}]}. 칸 이름은 몇 가지를 받는다(제작 쪽과 맞춘 것이 첫째)."""
    if not VIDEO_CLIPS.exists():
        return []
    try:
        raw = json.loads(VIDEO_CLIPS.read_text(encoding="utf-8"))
    except Exception as exc:
        log.warn(f"영상 클립 목록을 읽지 못해 건너뜀({exc.__class__.__name__})")
        return []
    items = raw.get("clips") or raw.get("items") or [] if isinstance(raw, dict) else raw
    out = []
    for it in items if isinstance(items, list) else []:
        if not isinstance(it, dict):
            continue
        used = it.get("used_in") or it.get("episodes") or []
        used = [used] if isinstance(used, str) else [str(u) for u in used if isinstance(u, (str, int))] if isinstance(used, list) else []
        clip = {
            "title": _first(it, "title", "name"),
            "author": _first(it, "author", "creator", "artist"),
            "source_url": _first(it, "source_url", "source", "url", "page"),
            "license": _first(it, "license", "license_name"),
            "license_url": _first(it, "license_url"),
            "changes": _first(it, "changes", "modified", "modifications"),
            "used_in": used,
        }
        if not clip["source_url"].startswith(("https://", "http://")):
            clip["source_url"] = ""
        if not clip["license_url"].startswith(("https://", "http://")):
            clip["license_url"] = ""
        # 저작자 표시 조건을 채울 수 없는 줄(작가·라이선스 없음)은 싣지 않고 기록만 남긴다
        if not (clip["author"] and clip["license"]):
            log.warn(f"영상 클립 한 줄에 작가나 라이선스가 없어 건너뜀: {clip['title'] or clip['source_url'] or '?'}")
            continue
        out.append(clip)
    return out


class Site:
    def __init__(self, config, records, videos, today, log, episodes=()):
        self.config = config
        self.episodes = list(episodes)   # 게시된 편의 정리본 /v/<slug> (episodes.py)
        self.photos = load_photos(log)    # 사진 정보(/credits)
        self.clips = load_video_clips(log)  # 영상 클립 저작자 표시(/credits)
        self.records = records
        self.videos = videos
        self.today = today
        self.log = log
        self.base = (BUILD_DIR / "templates" / "base.html").read_text(encoding="utf-8")
        self.site_url = config["site_url"].rstrip("/")
        self.by_id = {r[F.ID]: r for r in records}
        self.by_kind = {k: [r for r in records if r[F.KIND] == k] for k in F.KINDS}
        self.kakao = (config.get("kakao_channel_url") or "").strip()
        if self.kakao and not is_web_url(self.kakao):
            log.warn("카카오 채널 주소가 https 웹 주소가 아니어서 버튼을 만들지 않음")
            self.kakao = ""
        self.pages = {}       # 상대 경로 → 내용
        self.binary = {}      # 상대 경로 → 만들어 둔 파일(정리본 이미지)
        self.sitemap = []     # (주소, 마지막 수정일)
        self.articles = []    # 출발지·여행지 글(articles.py)

    # ── 공통 ──────────────────────────────────────────────────────────
    def nav(self):
        links = [(f"/{k}", F.KIND_LABEL[k]) for k in F.KINDS if self.by_kind[k]]
        # 인스타 DM·바이오 링크로 들어온 사람이 먼저 찾는 곳(게시된 편 모음)을 맨 앞에 둔다
        first = [("/find", "크루즈 찾기"), ("/v", "크루즈 알림")] if self.episodes else []
        if first:       # 7장: 머리줄은 찾기·찜·알림만. 가이드·배·선사·일정은 맨 아래 메뉴로
            return [("/find", "크루즈 찾기"), ("/find/saved", "찜"), ("/v", "크루즈 알림")]
        return links + [("/about", "소개")]

    def channels(self):
        """config.json 에 주소를 적은 채널만."""
        names = {"youtube": "유튜브", "instagram": "인스타그램", "threads": "스레드"}
        return [(names[k], v) for k, v in (self.config.get("channels") or {}).items() if k in names and is_web_url(v)]

    def kakao_button(self, place, note=True):
        if not self.kakao:
            return ""
        note_html = f'\n          <p class="kakao-note">{e(self.config.get("kakao_note", ""))}</p>' if note else ""
        return (
            f'<a class="button button-kakao" href="{e(self.kakao)}" target="_blank" rel="noopener" '
            f'data-track="kakao_click" data-place="{place}">{e(self.config.get("kakao_button_label", "카카오톡 채널 추가"))}</a>'
            + note_html
        )

    def kakao_inline(self, place):
        if not self.kakao:
            return ""
        return f'    <div class="kakao-inline">\n          {self.kakao_button(place)}\n    </div>'

    def page(self, path, main, title, description, *, robots="index, follow, max-image-preview:large",
             canonical=None, body_class="", body_attrs="", head_extra="", in_sitemap=True, lastmod=None):
        """공통 틀에 본문을 끼워 한 페이지를 만든다. path 예: 'schedule/abc' 또는 ''(첫 화면)."""
        fx = getattr(self, "fx", None) or (None, "")
        main, description = EP.krw_page(main, fx), EP.krw_html(description, fx[0])      # 글로 적힌 달러는 오늘 환율의 원화로
        url_path = "/" + path if path else "/"
        canonical_url = self.site_url + (canonical or url_path)
        verification = []
        if self.config.get("google_site_verification"):
            verification.append(f'  <meta name="google-site-verification" content="{e(self.config["google_site_verification"])}">')
        if self.config.get("naver_site_verification"):
            verification.append(f'  <meta name="naver-site-verification" content="{e(self.config["naver_site_verification"])}">')
        if self.config.get("bing_site_verification"):
            verification.append(f'  <meta name="msvalidate.01" content="{e(self.config["bing_site_verification"])}">')
        head = [head_extra] if head_extra else []
        if self.config.get("analytics_head_html"):
            head.append("  " + self.config["analytics_head_html"])
        nav = self.nav()
        footer = (nav + [(f"/{k}", F.KIND_LABEL[k]) for k in F.KINDS if self.by_kind[k]] if self.episodes else nav[:-1]) + ([("/v", "크루즈 알림")] if self.videos and not self.episodes else []) + [("/about", "소개"), ("/privacy", "개인정보처리방침")]
        if self.photos or self.clips:
            footer.append(("/credits", "사진·영상 정보"))
        current = url_path.rstrip("/") or "/"

        def link(href, label, indent):
            mark = ' aria-current="page"' if current == href or (current.startswith(href + "/") and current != "/find/saved") else ""
            small = ' class="footer-small"' if href == "/credits" else ""
            return f'{" " * indent}<a href="{href}"{mark}{small}>{e(label)}</a>'

        sticky = ""
        if self.kakao:
            sticky = f'  <div class="kakao-sticky">{self.kakao_button("sticky", note=False)}</div>'
            body_class = (body_class + " has-sticky").strip()
        full_title = title if path == "" else f"{title} — {self.config['site_name']}"
        values = {
            "page_title": e(full_title),
            "og_title": e(full_title),
            "description": e(description),
            "robots": robots,
            "canonical": e(canonical_url),
            "verification": "\n".join(verification),
            "site_name": e(self.config["site_name"]),
            "site_url": self.site_url,
            "head_extra": "\n".join(head),
            "count_script": f'\n  <script src="/assets/count.js" data-site="{e(self.config["count_site"])}" defer></script>' if self.config.get("count_site") else "",
            "body_class": body_class,
            "body_attrs": body_attrs,
            "nav_links": "\n".join(link(h, l, 8) for h, l in nav),
            "footer_links": "\n".join([link(h, l, 8) for h, l in footer] + [
                f'        <a href="{e(u)}" target="_blank" rel="noopener" data-track="channel_click" data-place="footer">{e(n)} ↗</a>' for n, u in self.channels()]),
            "main": main,
            "sticky_cta": sticky,
            "year": str(self.today.year),
        }
        out = self.base
        for key, value in values.items():
            out = out.replace("{{" + key + "}}", value)
        # 바뀐 스타일·스크립트를 방문자 브라우저가 바로 받도록 파일 내용으로 만든 꼬리표를 붙인다.
        for asset in ("assets/from.js", "assets/count.js", "assets/site.css", "assets/hub.css", "assets/site.js", "assets/live.js", "assets/sheet.js", "assets/find.js", "assets/trip.js", "assets/saved.js", "assets/mine.js"):
            out = out.replace(f'"/{asset}"', f'"/{asset}?v={asset_version(asset)}"')
        out = re.sub(r"\n{3,}", "\n\n", out)
        self.pages[(path + "/index.html") if path else "index.html"] = out
        if in_sitemap and robots.startswith("index"):
            self.sitemap.append((url_path, lastmod or self.today.isoformat()))

    def status_badge(self, record):
        status = record["_status"]
        css = {F.STATUS_OK: "status-ok", F.STATUS_RECHECK: "status-recheck", F.STATUS_ENDED: "status-ended"}[status]
        return f'<span class="status-badge {css}" data-status>{e(F.STATUS_SHOW[status])}</span>'

    def check_line(self, record, extra=""):
        label = "마지막 확인" if record["_status"] != F.STATUS_OK else "확인일"
        return (
            '<div class="check-line">'
            f'{self.status_badge(record)}<span>{label} {fmt_date(record[F.CHECKED_AT])}</span>{extra}'
            "</div>"
        )

    def source_by_id(self, record, sid):
        for source in record[F.SOURCES]:
            if source.get(F.SRC_ID) == sid:
                return source
        return record[F.SOURCES][0]

    def source_label(self, source):
        return source.get(F.SRC_SHORT) or source[F.SRC_NAME]

    def sources_section(self, record):
        # 2026-12-16 대표 "홈페이지에 출처 적지 말라, 우리 사이트는 자체적인 것": 출처 칸을 화면에 내지 않는다.
        # 출처 데이터는 레코드에 그대로 남겨 검사(허용 도메인·확인일)에 쓴다.
        return ""
        rows = []
        for s in record[F.SOURCES]:
            kind = F.OFFICIAL_KINDS.get(s.get(F.SRC_OFFICIAL_KIND), "")
            rows.append(
                f'<li><a href="{e(s[F.SRC_URL])}" target="_blank" rel="noopener noreferrer">{e(s[F.SRC_NAME])} ↗</a>'
                f'<span>{e(kind)} · 확인일 {fmt_date(s[F.SRC_CHECKED])}</span></li>')
        notes = sorted({F.OFFICIAL_KIND_NOTES[s.get(F.SRC_OFFICIAL_KIND)] for s in record[F.SOURCES]
                        if s.get(F.SRC_OFFICIAL_KIND) in F.OFFICIAL_KIND_NOTES})
        rows += [f"<li><span>{e(n)}</span></li>" for n in notes]
        # "바뀔 수 있어요 / 한 번 더 확인" 같은 떠넘기는 문장은 넣지 않는다(콘텐츠_기준.md 4장).
        return self.section("출처와 확인일", '<ul class="source-list">\n' + lines(rows, 12) + "\n          </ul>")

    def facts_section(self, record):
        """영상과 카드에 나온 숫자·날짜를 출처와 함께 보여 준다(영상이 말한 내용의 근거)."""
        facts = [f for f in record.get(F.FACTS) or [] if isinstance(f, dict)]
        if not facts:
            return ""
        rows = []
        for fact in facts:
            rows.append([fact[F.FACT_LABEL], fact[F.FACT_TEXT]])
        return self.section("숫자로 보기", self.table(["항목", "내용"], rows, "숫자로 보기"))

    def size_section(self, record, title="크기 비교"):
        bars = [b for b in record.get(F.SIZE_COMPARE) or [] if isinstance(b, dict)]
        values = [b.get(F.SIZE_VALUE) for b in bars if isinstance(b.get(F.SIZE_VALUE), (int, float))]
        if not bars or not values:
            return ""
        top = max(values) or 1
        rows = []
        for bar in bars:
            value = bar.get(F.SIZE_VALUE)
            width = max(2, round(100 * value / top)) if isinstance(value, (int, float)) else 0
            rows.append(
                f'<li class="{"is-me" if bar.get(F.SIZE_ME) else ""}"><span class="size-label">{mark(bar.get(F.SIZE_LABEL, ""))}</span>'
                f'<span class="size-track"><span class="size-fill" style="width:{width}%"></span></span>'
                f'<span class="size-text">{mark(bar.get(F.SIZE_TEXT) or value)}</span></li>')
        return self.section(title, '<ul class="size-bars">\n' + lines(rows, 12) + "\n          </ul>")

    def tables_section(self, record, skip=()):
        titles = {F.TABLE: "한눈에 보기", F.COMPARE_TABLE: "한눈에 비교", F.CABIN_TABLE: "객실 종류와 넓이"}
        parts = []
        for key, table in named_tables(record):
            if key in skip:
                continue
            label = titles.get(key, "표")
            parts.append(self.section(label, self.table(table[F.TABLE_COLUMNS], table[F.TABLE_ROWS], record[F.TITLE] + " " + label)))
        return "\n".join(p for p in parts if p)

    def included_section(self, record):
        if not (record.get(F.INCLUDED) or record.get(F.NOT_INCLUDED)):
            return ""
        return self.section("포함과 별도", (
            '<div class="two-lists">\n'
            f'            <div><h3>요금에 포함</h3>{self.bullet_list(record.get(F.INCLUDED)) or "<p class=list-empty>미확인</p>"}</div>\n'
            f'            <div><h3>따로 내는 것</h3>{self.bullet_list(record.get(F.NOT_INCLUDED)) or "<p class=list-empty>미확인</p>"}</div>\n'
            "          </div>"))

    def related_section(self, record):
        rows, seen = [], set()
        for other_id in record.get(F.RELATED) or []:
            other = self.by_id.get(other_id)
            if not other or other_id in seen:
                continue
            seen.add(other_id)
            rows.append(self.link_row(other["_url"], F.KIND_LABEL[other[F.KIND]], other[F.TITLE]))
        if record[F.KIND] == F.KIND_SHIP:   # 배 소개 → 그 배가 나오는 일정으로 보낸다(13-7)
            names = {record.get(F.NAME_EN), record.get(F.NAME_KO)} - {None, ""}
            for other in self.by_kind[F.KIND_SCHEDULE]:
                ships = {other.get(F.SHIP)} | {s.get(F.SHIP) for s in other.get(F.SAILINGS) or []}
                if names & ships and not other["_ended"] and other[F.ID] not in seen:
                    seen.add(other[F.ID])
                    rows.append(self.link_row(other["_url"], "일정", other[F.TITLE], self.period_text(other)))
        if not rows:
            return ""
        return self.section("함께 보기", '<ul class="link-rows">\n' + lines(rows, 12) + "\n          </ul>")

    def videos_section(self, record):
        mine = [v for v in self.videos if v["_info"] is record]
        if not mine:
            return ""
        rows = [self.link_row(v["_url"], f"#{v[F.V_NO]}", self.sheet_title(v).replace("[", "").replace("]", ""),
                              F.DM_KINDS[self.sheet_kind(v)]) for v in mine]
        return self.section("이 내용을 다룬 영상 자료", '<ul class="link-rows">\n' + lines(rows, 12) + "\n          </ul>")

    @staticmethod
    def link_row(href, tag, title, sub=""):
        sub_html = f'<span class="row-sub">{e(sub)}</span>' if sub else ""
        return (f'<li><a href="{e(href)}"><span class="row-tag">{e(tag)}</span>'
                f'<span class="row-title">{e(title)}{sub_html}</span><span class="row-arrow" aria-hidden="true">→</span></a></li>')

    @staticmethod
    def section(title, inner):
        if not inner:
            return ""
        return f"        <section>\n          <h2>{e(title)}</h2>\n          {inner}\n        </section>"

    @staticmethod
    def bullet_list(items, tag="ul"):
        items = [i for i in items or [] if text_of(i)]
        if not items:
            return ""
        return f"<{tag}>\n" + lines([f"<li>{mark(text_of(i))}</li>" for i in items], 12) + f"\n          </{tag}>"

    @staticmethod
    def table(columns, rows, label):
        head = "".join(f"<th>{mark(c)}</th>" for c in columns)
        # 출처·날짜 칸은 짧아서 한 줄로 둔다(줄이 바뀌면 "바이킹 / 공식"처럼 한 낱말만 내려간다)
        keep = {i: ' class="cell-keep"' for i, c in enumerate(columns) if c in ("출처", "날짜", "확인일")}
        body = ["<tr>" + "".join(
            f"<td{keep.get(i, '')}>{mark(c) if not empty(c) else '미확인'}</td>"
            for i, c in enumerate(row)) + "</tr>" for row in rows]
        # 3칸까지는 휴대폰 화면 안에 들어가므로 "좌우로 밀어" 안내를 달지 않는다.
        wide = len(columns) >= 4
        hint = '<p class="record-scroll-hint">표를 옆으로 밀면 나머지 칸이 보여요</p>\n          ' if wide else ""
        return (
            f'{hint}<div class="record-table-wrap" tabindex="0" aria-label="{e(label)}{", 좌우로 스크롤 가능" if wide else ""}">\n'
            f'            <table class="record-table cols-{min(len(columns), 6)}">\n'
            f"              <thead><tr>{head}</tr></thead>\n"
            "              <tbody>\n" + lines(body, 16) + "\n              </tbody>\n"
            "            </table>\n          </div>"
        )

    def hero(self, record, eyebrow, title, copy, tags=(), under_title="", check_extra=""):
        tag_html = ""
        if tags:
            tag_html = '<div class="record-tags">' + "".join(f'<span class="record-tag">{e(t)}</span>' for t in tags if t) + "</div>\n          "
        scope = ""   # '~공식 홈페이지 기준' 같은 근거 표기는 화면에 내지 않는다(2026-12-16)
        return (
            '    <section class="page-hero info-hero">\n'
            '      <div class="narrow">\n'
            f"          {tag_html}<h1 class=\"display\">{e(title)}</h1>{under_title}\n"
            f'          <p class="page-hero-copy">{e(copy)}</p>{scope}\n'
            f"          {self.check_line(record, check_extra)}\n"
            "      </div>\n"
            "    </section>"
        )

    def recheck_banner(self, record):
        if record["_status"] != F.STATUS_RECHECK:
            return ""
        return ('        <p class="recheck-banner">이 내용은 다시 확인하는 중이에요. '
                "공식 페이지의 최신 안내를 먼저 봐 주세요</p>")

    def info_page(self, record, hero, sections, body_attrs=""):
        body = "\n".join(s for s in sections if s)
        main = (
            f"{hero}\n{self.kakao_inline('top')}\n"
            '    <section class="section section-paper info-section">\n'
            '      <div class="info-body">\n'
            f"{body}\n"
            "      </div>\n"
            "    </section>\n"
            f"{self.kakao_inline('bottom')}"
        )
        self.page(record["_url"].lstrip("/"), main, record[F.TITLE], record[F.SUMMARY],
                  lastmod=str(record.get(F.UPDATED_AT) or record[F.CHECKED_AT])[:10], body_attrs=body_attrs)

    # ── ① 일정 ────────────────────────────────────────────────────────
    @staticmethod
    def route_text(record):
        if record.get(F.SAILINGS):
            return f"일정 {len(record[F.SAILINGS])}개"
        a, b = record[F.EMBARK_PORT], record[F.DISEMBARK_PORT]
        return f"{a} 왕복" if a == b else f"{a} → {b}"

    @staticmethod
    def ship_with_line(item):
        """배 이름에 선사 이름이 이미 들어 있으면("MSC 벨리시마") 선사를 다시 붙이지 않는다."""
        ship, line = str(item.get(F.SHIP) or ""), str(item.get(F.LINE) or "")
        return ship if not line or line.lower() in ship.lower() else f"{ship} · {line}"

    @staticmethod
    def ship_text(record):
        if record.get(F.SAILINGS):
            ships = []
            for s in record[F.SAILINGS]:
                if s.get(F.SHIP) not in ships:
                    ships.append(s.get(F.SHIP))
            return " · ".join(ships)
        return Site.ship_with_line(record)

    def period_text(self, record):
        if record.get(F.SAILINGS):
            dates = depart_dates(record)
            return f"{fmt_date(dates[0])}–{fmt_date(dates[-1])} · 일정 {len(record[F.SAILINGS])}개"
        nights = self.nights(record)
        return fmt_range(record[F.DEPART_DATE], record[F.RETURN_DATE]) + (f" · {nights}박" if nights else "")

    @staticmethod
    def depart_attr(record):
        return ",".join(d.isoformat() for d in depart_dates(record))

    @staticmethod
    def nights(record):
        if record.get(F.NIGHTS):
            return record[F.NIGHTS]
        a, b = parse_date(record.get(F.DEPART_DATE)), parse_date(record.get(F.RETURN_DATE))
        return (b - a).days if a and b else None

    @staticmethod
    def priced_fares(record):
        return [f for f in record.get(F.FARES) or [] if not empty(f.get(F.FARE_AMOUNT))]

    def fare_conditions(self, fare, record=None):
        parts = []
        if fare.get(F.FARE_OCCUPANCY):
            parts.append(f"{fare[F.FARE_OCCUPANCY]} 기준")
        parts.append(f"세금·항구 이용료 {yes_no(fare.get(F.FARE_TAX))}")
        parts.append(f"팁 {yes_no(fare.get(F.FARE_TIP))}")
        if fare.get(F.FARE_VALID_FOR):
            parts.append(f"{fare[F.FARE_VALID_FOR]} 출발 기준")
        parts.append(f"확인일 {fmt_date(fare.get(F.FARE_CHECKED))}")
        return " · ".join(parts)

    @staticmethod
    def fare_amount(fare):
        text = money(fare.get(F.FARE_AMOUNT), fare.get(F.FARE_CURRENCY))
        return text + ("부터" if fare.get(F.FARE_PRICE_KIND) == "from" else "")

    @staticmethod
    def sailing_nights(s):
        end = parse_date(s.get(F.RETURN_DATE) or s.get(F.SAIL_ARRIVE))
        start = parse_date(s.get(F.DEPART_DATE))
        return s.get(F.NIGHTS) or ((end - start).days if end and start else None)

    def card_trip_facts(self, record):
        """요금이 없는 일정 카드에 넣는 사실 한 줄: 박 수와 타는 항구."""
        if record.get(F.SAILINGS):
            nights = sorted({n for n in (self.sailing_nights(s) for s in record[F.SAILINGS]) if n})
            ports = []
            for s in record[F.SAILINGS]:
                if s.get(F.EMBARK_PORT) and s[F.EMBARK_PORT] not in ports:
                    ports.append(s[F.EMBARK_PORT])
            bits = []
            if nights:
                bits.append(f"{nights[0]}박" if len(nights) == 1 else f"{nights[0]}~{nights[-1]}박")
            if ports:
                bits.append("·".join(ports) + "에서 출발")
            return f'<p class="sched-card-fare">{e(" · ".join(bits))}</p>' if bits else ""
        # 한 항차 카드는 위 칸에 박 수, 경로 줄에 항구가 이미 있다.
        return ""

    def schedule_card(self, record):
        ended = record["_ended"]
        nights = self.nights(record)
        priced = self.priced_fares(record)
        if priced:
            fare = min(priced, key=lambda f: float(f[F.FARE_AMOUNT]))
            fare_html = (f'<p class="sched-card-fare">{e(fare[F.FARE_CABIN])} {e(fare[F.FARE_PER])} '
                         f'{self.fare_amount(fare)}'
                         f"<small>{e(self.fare_conditions(fare))}</small></p>")
        else:
            # 확인된 금액이 없으면 요금 줄을 빼고 박 수와 항구를 보여 준다(콘텐츠_기준.md: 없는 정보는 장면을 뺀다).
            fare_html = self.card_trip_facts(record)
        if ended:
            fare_html = ""
        label = "마지막 확인" if record["_status"] != F.STATUS_OK else "확인일"
        source = self.source_label(record[F.SOURCES][0])
        sailings = record.get(F.SAILINGS)
        route = record[F.TITLE] if sailings else self.route_text(record)
        top_bits = [f"<span>{fmt_date(record['_next'])}</span>"]
        if sailings:
            # "4번 출발"은 뜻이 바로 안 읽히고, 한 줄에 같은 일정 여러 날이 묶인 경우 실제 출발 수와도 다르다.
            # 그래서 일정표 줄 수를 "일정 N개"로 적는다(2026-12-03 대장 세션 지적).
            top_bits.append(f"<span>일정 {len(sailings)}개</span>")
        elif nights:
            top_bits.append(f"<span>{nights}박</span>")
        if record.get(F.KOREA_DEPARTURE):
            top_bits.append("<span>한국 출발</span>")
        return (
            f'<li class="sched-card{" is-ended" if ended else ""}" data-depart="{self.depart_attr(record)}">'
            f'<a href="{record["_url"]}">'
            '<div class="sched-card-top">'
            f'<span class="dday{" is-ended" if ended else ""}" data-dday>{dday_text(record["_next"].isoformat(), self.today)}</span>'
            + "".join(top_bits) + "</div>"
            f'<p class="sched-card-route">{e(route)}</p>'
            f'<p class="sched-card-ship">{e(self.ship_text(record))}</p>'
            f'<div data-hide-when-ended>{fare_html}</div>'
            f'<p class="sched-card-check">{label} {fmt_date(record[F.CHECKED_AT])}</p>'
            "</a></li>"
        )

    def itinerary_table(self, record):
        third = "주요 일정" if record.get(F.CRUISE_TYPE) == "탐험" else "도착·떠나는 시각"
        rows = []
        for row in record[F.ITINERARY]:
            arrive, depart, note = row.get(F.IT_ARRIVE), row.get(F.IT_DEPART), row.get(F.IT_NOTE)
            if arrive and depart:
                what = f"{arrive}–{depart}"
            elif depart:
                what = f"{depart} 떠남"
            elif arrive:
                what = f"{arrive} 도착"
            else:
                what = ""
            if note:
                what = f"{what} · {note}" if what else note
            rows.append(f"<tr><td class=\"cell-keep\">{fmt_day(row[F.IT_DATE], row.get(F.IT_DATE_END))}</td><td>{e(row[F.IT_PORT])}</td><td>{e(what or '—')}</td></tr>")
        return (
            f'<div class="record-table-wrap" tabindex="0" aria-label="{e(record[F.TITLE])} 일정표">\n'
            '            <table class="record-table cols-3">\n'
            f"              <thead><tr><th>날짜</th><th>들르는 곳</th><th>{third}</th></tr></thead>\n"
            "              <tbody>\n" + lines(rows, 16) + "\n              </tbody>\n"
            "            </table>\n          </div>"
        )

    def sailings_table(self, record):
        rows = []
        for s in record[F.SAILINGS]:
            end = s.get(F.RETURN_DATE) or s.get(F.SAIL_ARRIVE)
            when = fmt_range(s[F.DEPART_DATE], end) if end else fmt_date(s[F.DEPART_DATE])
            nights = s.get(F.NIGHTS) or ((parse_date(end) - parse_date(s[F.DEPART_DATE])).days if parse_date(end) else None)
            route = " → ".join(s.get(F.SAIL_ROUTE) or [s[F.EMBARK_PORT], s[F.DISEMBARK_PORT]])
            note = f" ({s[F.SAIL_NOTE]})" if s.get(F.SAIL_NOTE) else ""
            rows.append([when + (f" · {nights}박" if nights else ""), self.ship_with_line(s),
                         f"{s[F.EMBARK_PORT]} → {s[F.DISEMBARK_PORT]}", route + note])
        return self.table(["날짜", "배", "타는 곳 → 내리는 곳", "들르는 곳"], rows, record[F.TITLE] + " 일정 목록")

    def fares_block(self, record):
        # 금액이 확인된 요금만 싣는다. 없으면 이 블록 자체를 내지 않는다(콘텐츠_기준.md).
        fares = self.priced_fares(record)
        if not fares:
            return ""
        rows = []
        for fare in fares:
            amount = self.fare_amount(fare)
            basis = " · ".join(str(x) for x in (fare.get(F.FARE_PER), fare.get(F.FARE_OCCUPANCY)) if x) or None
            rows.append([fare.get(F.FARE_CABIN), amount, basis, yes_no(fare.get(F.FARE_TAX)),
                         yes_no(fare.get(F.FARE_TIP)), fare.get(F.FARE_VALID_FOR), fmt_date(fare.get(F.FARE_CHECKED))])
        return self.table(["객실", "요금", "기준", "세금·항구 이용료", "팁", "떠나는 날", "확인일"], rows, "요금과 조건")

    def book_box(self, record):
        affiliate = record.get(F.AFFILIATE) or {}
        if not self.config.get("affiliate_enabled") or not affiliate.get(F.AFF_URL) or record["_ended"]:
            return ""
        return (
            '        <section data-hide-when-ended>\n'
            '          <div class="book-box">\n'
            f'            <a class="button button-primary" href="{e(affiliate[F.AFF_URL])}" target="_blank" '
            f'rel="sponsored noopener" data-track="affiliate_click" data-place="{e(record[F.SLUG])}">'
            f'예약은 등록 여행사에서: {e(affiliate[F.AFF_PARTNER])} ↗</a>\n'
            f'            <p class="affiliate-note"><strong>제휴 링크</strong> · {e(affiliate[F.AFF_DISCLOSURE])}</p>\n'
            "          </div>\n"
            "        </section>"
        )

    def render_schedule(self, record):
        ended = record["_ended"]
        sailings = record.get(F.SAILINGS)
        tags = ["한국 출발" if record.get(F.KOREA_DEPARTURE) else "해외 출발", record.get(F.CRUISE_TYPE)]
        official = f'\n          <p class="official-name">{e(record[F.OFFICIAL_NAME])}</p>' if record.get(F.OFFICIAL_NAME) else ""
        dday = f'<span class="dday{" is-ended" if ended else ""}" data-dday>{dday_text(record["_next"].isoformat(), self.today)}</span>'
        hero = self.hero(record, "일정", record[F.TITLE], record[F.SUMMARY], tags, official, dday)
        if sailings:
            meta = self.section("일정 목록", self.sailings_table(record))
        else:
            meta = (
                '        <dl class="record-meta">\n'
                f"          <div><dt>배</dt><dd>{e(record[F.SHIP])}</dd></div>\n"
                f"          <div><dt>일정</dt><dd>{self.period_text(record)}</dd></div>\n"
                f"          <div><dt>타는 곳 → 내리는 곳</dt><dd>{e(self.route_text(record))}</dd></div>\n"
                "        </dl>"
            )
        ended_banner = (f'        <p class="ended-banner" data-show-when-ended{"" if ended else " hidden"}>'
                        "떠나는 날이 지난 일정이에요. 기록으로 남겨 뒀어요</p>")
        days = ""
        if record.get(F.ITINERARY):
            first = parse_date(record[F.ITINERARY][0].get(F.IT_DATE))
            title = f"날짜별 일정 ({fmt_date(first)}에 떠나는 배)" if sailings and first else "날짜별 일정"
            days = self.section(title, self.itinerary_table(record))
        fares = ""
        if not ended and self.priced_fares(record):
            fares = f'        <section data-hide-when-ended>\n          <h2>요금과 조건</h2>\n          {self.fares_block(record)}\n        </section>'
        self.info_page(record, hero, [
            ended_banner, self.recheck_banner(record), meta, days,
            fares, self.included_section(record), self.book_box(record),
            # 묶음 일정의 table은 위 "일정 목록"과 같은 내용이라 다시 싣지 않는다.
            self.tables_section(record, skip=(F.TABLE,) if sailings else ()),
            self.size_section(record, "숫자로 보기"), self.facts_section(record),
            self.videos_section(record), self.related_section(record), self.sources_section(record),
        ], body_attrs=f' data-depart="{self.depart_attr(record)}"')

    # ── ② 배 ──────────────────────────────────────────────────────────
    def render_ship(self, record):
        name_en = f'\n          <p class="official-name">{e(record[F.NAME_EN])}</p>' if record.get(F.NAME_EN) else ""
        hero = self.hero(record, "배 안내", record[F.TITLE], record[F.SUMMARY], [record[F.LINE]], name_en)

        def num(value, unit):
            return f"{value:,}{unit}" if isinstance(value, (int, float)) else value

        spec = [
            ("크루즈 회사", record.get(F.LINE)), ("만든 해", record.get(F.BUILT_YEAR)), ("고친 해", record.get(F.REFIT_YEAR)),
            ("배 크기(총톤수)", num(record.get(F.GROSS_TONNAGE), "톤")), ("길이", num(record.get(F.LENGTH_M), "m")),
            ("탈 수 있는 손님", num(record.get(F.PASSENGERS), "명")), ("일하는 사람", num(record.get(F.CREW), "명")),
            ("층수", record.get(F.DECKS)),
        ]
        spec = [[k, v] for k, v in spec if not empty(v)]
        calls = record.get(F.KOREA_CALLS) or []
        calls_html = ""
        if calls:
            rows = [[fmt_date(c.get(F.CALL_DATE)) if c.get(F.CALL_DATE) else "—", text_of(c)] if isinstance(c, dict)
                    else ["—", c] for c in calls]
            calls_html = self.section("한국과 관련된 일정", self.table(["날짜", "내용"], rows, "한국 관련 일정"))
        self.info_page(record, hero, [
            self.recheck_banner(record),
            self.section("기본 정보", self.table(["항목", "내용"], spec, "기본 정보")) if spec else "",
            self.size_section(record), self.tables_section(record),
            self.section("객실 종류", self.bullet_list(record.get(F.CABIN_TYPES))),
            self.section("눈에 띄는 점", self.bullet_list(record.get(F.HIGHLIGHTS))),
            calls_html, self.facts_section(record), self.videos_section(record), self.related_section(record),
            self.sources_section(record),
        ])

    # ── ③ 선사·종류 ───────────────────────────────────────────────────
    def render_line(self, record):
        hero = self.hero(record, "회사·종류", record[F.TITLE], record[F.SUMMARY], [record[F.SUBJECT]])
        ships = [self.by_id[i] for i in record.get(F.SHIPS) or [] if i in self.by_id]
        ship_rows = [self.link_row(s["_url"], "배", s[F.TITLE]) for s in ships]
        fits = record.get(F.FITS) or []
        fits_html = ""
        if fits and all(isinstance(f, dict) for f in fits):
            fits_html = self.table(["이런 분께", "맞는 쪽"], [[f.get(F.FIT_WHO), f.get(F.FIT_PICK)] for f in fits], "이런 분께 맞습니다")
        elif fits:
            fits_html = self.bullet_list([f"{f.get(F.FIT_WHO)} → {f.get(F.FIT_PICK)}" if isinstance(f, dict) else f for f in fits])
        self.info_page(record, hero, [
            self.recheck_banner(record),
            self.tables_section(record),
            self.section("이런 분께 맞습니다", fits_html),
            self.size_section(record),
            self.section("이 회사의 배", '<ul class="link-rows">\n' + lines(ship_rows, 12) + "\n          </ul>" if ship_rows else ""),
            self.facts_section(record), self.videos_section(record), self.related_section(record), self.sources_section(record),
        ])

    # ── ④ 기초 설명 ───────────────────────────────────────────────────
    def render_guide(self, record):
        hero = self.hero(record, "가이드", record[F.QUESTION], record[F.SUMMARY])
        table = record.get(F.TABLE)
        body = "\n          ".join(f"<p>{mark(text_of(p))}</p>" for p in record.get(F.BODY) or [])
        self.info_page(record, hero, [
            self.recheck_banner(record),
            f'        <section>\n          <p class="answer-short">{mark(record[F.ANSWER_SHORT])}</p>\n        </section>',
            self.section("근거", self.table(table[F.TABLE_COLUMNS], table[F.TABLE_ROWS], record[F.QUESTION]) if table else ""),
            self.included_section(record),
            self.tables_section(record, skip=(F.TABLE,)), self.size_section(record),
            self.section("예외", self.bullet_list(record.get(F.EXCEPTIONS))),
            self.section("조금 더", body),
            self.facts_section(record), self.videos_section(record), self.related_section(record), self.sources_section(record),
        ])

    # ── ⑤ 준비·절차 ───────────────────────────────────────────────────
    def render_prep(self, record):
        hero = self.hero(record, "준비", record[F.TITLE], record[F.SUMMARY])
        steps = []
        for step in record[F.STEPS]:
            when = f'<span class="step-when">{e(step[F.STEP_WHEN])}</span>' if step.get(F.STEP_WHEN) else ""
            detail = f"<p>{mark(step[F.STEP_DETAIL])}</p>" if step.get(F.STEP_DETAIL) else ""
            steps.append(f"<li><div><h3>{mark(step[F.STEP_TITLE])}</h3>{detail}{when}</div></li>")
        miss = ""
        if record.get(F.EASY_TO_MISS):
            miss = f'        <section>\n          <div class="callout"><strong>놓치기 쉬운 것</strong><p>{mark(text_of(record[F.EASY_TO_MISS]))}</p></div>\n        </section>'
        links = [f'<a href="{e(l[F.LINK_URL])}" target="_blank" rel="noopener noreferrer">{e(l[F.LINK_NAME])} ↗</a>'
                 for l in record.get(F.OFFICIAL_LINKS) or []]
        note = f'<p class="list-empty">{e(record[F.RULE_CHANGE_NOTE])}</p>' if record.get(F.RULE_CHANGE_NOTE) else ""
        self.info_page(record, hero, [
            self.recheck_banner(record),
            self.section("순서", '<ol class="steps">\n' + lines(steps, 12) + "\n          </ol>"),
            miss,
            self.section("공식 안내", ('<nav class="official-links" aria-label="공식 안내">' + "".join(links) + "</nav>" if links else "") + note),
            self.tables_section(record), self.facts_section(record),
            self.videos_section(record), self.related_section(record), self.sources_section(record),
        ])

    # ── 목록 ──────────────────────────────────────────────────────────
    def sorted_schedules(self):
        items = self.by_kind[F.KIND_SCHEDULE]
        upcoming = sorted([r for r in items if not r["_ended"]], key=lambda r: r["_next"])
        past = sorted([r for r in items if r["_ended"]], key=lambda r: r["_next"], reverse=True)
        return upcoming, past

    def list_hero(self, kind):
        return (
            '    <section class="page-hero">\n'
            '      <div class="narrow">\n'
            f'          <h1 class="display">{e(F.KIND_LIST_TITLE[kind])}</h1>\n'
            f'          <p class="page-hero-copy">{e(F.KIND_LIST_COPY[kind])}</p>\n'
            "      </div>\n"
            "    </section>"
        )

    def render_lists(self):
        for kind in F.KINDS:
            items = self.by_kind[kind]
            if not items:
                continue   # 정보가 없는 종류는 목록도 메뉴도 만들지 않는다.
            if kind == F.KIND_SCHEDULE:
                upcoming, past = self.sorted_schedules()
                parts = []
                if upcoming:
                    parts.append(self.section("다가오는 일정", '<ul class="sched-cards">\n' + lines([self.schedule_card(r) for r in upcoming], 12) + "\n          </ul>"))
                else:
                    parts.append(self.section("다가오는 일정", '<p class="list-empty">지금 확인된 다가오는 일정이 없어요</p>'))
                if past:
                    parts.append(self.section("지난 일정", '<ul class="sched-cards">\n' + lines([self.schedule_card(r) for r in past], 12) + "\n          </ul>"))
                body = "\n".join(parts)
            else:
                rows = [self.link_row(r["_url"], F.KIND_LABEL[kind], r.get(F.QUESTION) or r[F.TITLE],
                                      f"{F.STATUS_SHOW[r['_status']]} · 확인일 {fmt_date(r[F.CHECKED_AT])}")
                        for r in sorted(items, key=lambda r: r[F.TITLE])]
                body = '        <section>\n          <ul class="link-rows">\n' + lines(rows, 12) + "\n          </ul>\n        </section>"
            if kind == F.KIND_GUIDE and self.articles:      # 일정과 가격 글이 먼저, 기초 설명이 다음
                AR.index(self, '<ul class="link-rows">\n' + lines(rows, 12) + "\n          </ul>", F.KIND_LIST_TITLE[kind], F.KIND_LIST_COPY[kind])
                continue
            main = (f"{self.list_hero(kind)}\n{self.kakao_inline('top')}\n"
                    '    <section class="section section-paper info-section">\n      <div class="info-body">\n'
                    f"{body}\n      </div>\n    </section>")
            self.page(kind, main, F.KIND_LIST_TITLE[kind], F.KIND_LIST_COPY[kind])

    # ── 링크 모음 첫 화면 ─────────────────────────────────────────────
    def hub_block(self, title, inner, more_href="", more_label=""):
        more = f'<a href="{more_href}">{e(more_label)} →</a>' if more_href else ""
        return (
            '      <section class="hub-block">\n'
            f'        <div class="hub-block-head"><h2>{e(title)}</h2>{more}</div>\n'
            f"        {inner}\n"
            "      </section>"
        )

    def render_home(self):
        cfg = self.config
        blocks = []
        kakao = f'\n        <div class="kakao-cta">\n          {self.kakao_button("home_top")}\n        </div>' if self.kakao else ""
        if self.episodes:
            blocks.append(EP.home_hero(self, e(cfg["site_tagline"]), kakao))
        else:
            blocks.append(
                '      <section class="hub-intro">\n'
                f'        <h1>{e(cfg["site_tagline"]).replace(", ", ",<br>", 1)}</h1>\n'
                "        <p>언제 떠나는지, 어떤 배인지, 돈은 얼마나 드는지 찾아서 확인한 날짜와 같이 정리했어요</p>"
                f"{kakao}\n"
                "      </section>"
            )
        # 게시된 편: 새로 올린 크루즈 + 주제 묶음(episodes.py)
        blocks += EP.home_blocks(self, self.hub_block)
        if self.articles:      # 맨 아래: 출발지·여행지마다 정리한 글로 가는 줄
            blocks.append(self.hub_block("날짜와 요금 한눈에", AR.link_list(self, self.articles[:6]), "/guide", "모두 보기"))
        if self.videos and not self.episodes:   # 편 페이지가 있으면 옛 영상 요약은 /v 에만 둔다
            rows = [self.link_row(v["_url"], f"#{v[F.V_NO]}", self.sheet_title(v).replace("[", "").replace("]", ""),
                                  F.DM_KINDS[self.sheet_kind(v)])
                    for v in self.videos[: cfg.get("home_video_count", 5)]]
            blocks.append(self.hub_block("영상 자료 한 장 요약", '<ul class="link-rows">\n' + lines(rows, 10) + "\n        </ul>", "/v", "전체 보기"))
        upcoming, _ = self.sorted_schedules()
        if upcoming and not self.episodes:   # 다가오는 출발(안내판)이 같은 일을 한다
            # 한국 출발을 먼저, 그 안에서는 떠나는 날이 가까운 순서
            ordered = sorted(upcoming, key=lambda r: (not r.get(F.KOREA_DEPARTURE), r["_next"]))
            cards = [self.schedule_card(r) for r in ordered[: cfg.get("home_schedule_count", 3)]]
            title = "한국 출발 일정" if all(r.get(F.KOREA_DEPARTURE) for r in ordered[: len(cards)]) else "다가오는 일정"
            blocks.append(self.hub_block(title, '<ul class="sched-cards">\n' + lines(cards, 10) + "\n        </ul>", "/schedule", "일정 전체 보기"))
        guides = self.by_kind[F.KIND_GUIDE] + self.by_kind[F.KIND_PREP] + self.by_kind[F.KIND_LINE] + self.by_kind[F.KIND_SHIP]
        if guides and not self.episodes:      # 7장: 첫 화면은 찾기만. 가이드는 맨 아래 메뉴에
            rows = [self.link_row(r["_url"], F.KIND_LABEL[r[F.KIND]], r.get(F.QUESTION) or r[F.TITLE])
                    for r in guides[: cfg.get("home_guide_count", 6)]]
            more = "/guide" if self.by_kind[F.KIND_GUIDE] else ""
            blocks.append(self.hub_block("처음이라면", '<ul class="link-rows">\n' + lines(rows, 10) + "\n        </ul>", more, "가이드 전체 보기" if more else ""))
        channels = self.channels()
        if channels and not self.episodes:
            inner = '<div class="channel-links">' + "".join(
                f'<a href="{e(u)}" target="_blank" rel="noopener" data-track="channel_click" data-place="{e(n)}">{e(n)} ↗</a>' for n, u in channels) + "</div>"
            blocks.append(self.hub_block("채널", inner))
        json_ld = json.dumps({
            "@context": "https://schema.org", "@type": "WebSite", "url": self.site_url + "/",
            "name": cfg["site_name"], "alternateName": "cruise-allimi", "inLanguage": "ko-KR",
            "description": cfg["site_tagline"],
            "publisher": {"@type": "Organization", "name": cfg["site_name"],
                          "logo": {"@type": "ImageObject", "url": self.site_url + "/assets/visuals/logo-dark-allimi.png"}},
        }, ensure_ascii=False, indent=2)
        hero = blocks.pop(0) if self.episodes else ""
        if self.episodes:   # 첫 화면 다음 블록도 <main> 바로 아래 섹션으로, 머리줄과 같은 가장자리(.container)에 맞춘다
            main = hero + "\n" + "\n".join(x.replace(' class="hub-block">', ' class="hub-block container">', 1) for x in blocks)
            main += '\n    <script src="/assets/find.js" defer></script>'
        else:
            main = '    <div class="hub">\n' + "\n".join(blocks) + "\n    </div>"
        self.page("", main, f"{cfg['site_name']} — {cfg['site_tagline']}",
                  "한국에서 떠나는 크루즈의 일정과 배, 드는 돈, 준비할 것을 확인한 날짜와 같이 정리했어요",
                  body_class="hub-page", head_extra=(AR.css() if self.articles else EP.find_css() if self.episodes else EP.css_link()) + f'\n  <script type="application/ld+json">\n{json_ld}\n  </script>')

    # ── 영상별 짧은 주소 ──────────────────────────────────────────────
    # ── 정리본(/v/번호) ────────────────────────────────────────────────
    # DM 링크가 가리키는 한 장짜리 자료. 휴대폰 첫 화면 안에 제목·핵심 표·확인일이 들어가야 한다
    # (정리본_페이지_요구사항.md). 공통 틀(머리말·카카오 띠)을 쓰지 않고 따로 가볍게 만든다.
    @staticmethod
    def sheet_kind(video):
        kind = video.get(F.V_DM_KIND)
        if kind in F.DM_KINDS:
            return kind
        info = video["_info"]
        if info[F.KIND] == F.KIND_SCHEDULE:
            return "itinerary"
        if info[F.KIND] == F.KIND_PREP:
            return "guide"
        if info.get(F.INCLUDED) or info.get(F.NOT_INCLUDED):
            return "cost"
        if any(info.get(k) for k in F.SHEET_TABLE_KEYS) or info[F.KIND] == F.KIND_SHIP:
            return "compare"
        return "faq"

    @staticmethod
    def sheet_title(video):
        return video.get(F.V_SHEET_TITLE) or video[F.V_TITLE]

    @staticmethod
    def sh_pairs(pairs, css="sh-pairs"):
        pairs = [(a, b) for a, b in pairs if not empty(a) and not empty(b)]
        if not pairs:
            return ""
        rows = "".join(f"<div><dt>{mark(a)}</dt><dd>{mark(b)}</dd></div>" for a, b in pairs)
        return f'<dl class="{css}">{rows}</dl>'

    def sh_table(self, info):
        for key in F.SHEET_TABLE_KEYS:
            table = info.get(key)
            if isinstance(table, dict) and table.get(F.TABLE_COLUMNS) and table.get(F.TABLE_ROWS):
                return table
        return None

    def sh_itinerary(self, info):
        items = []
        table = info.get(F.TABLE)
        if isinstance(table, dict) and table.get(F.TABLE_ROWS):
            for row in table[F.TABLE_ROWS]:
                cells = [c for c in row if not empty(c)]
                if cells:
                    items.append((cells[0], cells[1] if len(cells) > 1 else "", " · ".join(map(str, cells[2:]))))
        elif info.get(F.SAILINGS):
            for s in info[F.SAILINGS]:
                route = s.get(F.SAIL_ROUTE)
                route = " → ".join(route) if isinstance(route, list) else (
                    route or f"{s.get(F.EMBARK_PORT, '')} → {s.get(F.DISEMBARK_PORT, '')}")
                items.append((fmt_date(s.get(F.DEPART_DATE)), s.get(F.SHIP, ""), route))
        elif info.get(F.ITINERARY):
            for row in info[F.ITINERARY]:
                arrive, depart = row.get(F.IT_ARRIVE), row.get(F.IT_DEPART)
                when = f"{arrive}–{depart}" if arrive and depart else (f"{depart} 떠남" if depart else (f"{arrive} 도착" if arrive else ""))
                note = row.get(F.IT_NOTE)
                items.append((fmt_day(row[F.IT_DATE], row.get(F.IT_DATE_END)), row[F.IT_PORT],
                               " · ".join(x for x in (when, note) if x)))
        if not items:
            return ""
        rows = "".join(
            f'<li><span class="sh-date">{mark(a)}</span><span class="sh-main">{mark(b)}'
            + (f'<small>{mark(c)}</small>' if c else "") + "</span></li>" for a, b, c in items)
        return f'<ol class="sh-list">{rows}</ol>'

    def sh_compare(self, info):
        parts = []
        if info[F.KIND] == F.KIND_SHIP:
            nums = [("배 크기", f"{info[F.GROSS_TONNAGE]:,}톤" if isinstance(info.get(F.GROSS_TONNAGE), int) else ""),
                    ("길이", f"{info[F.LENGTH_M]:,}m" if isinstance(info.get(F.LENGTH_M), (int, float)) else ""),
                    ("손님", f"{info[F.PASSENGERS]:,}명" if isinstance(info.get(F.PASSENGERS), int) else ""),
                    ("일하는 사람", f"{info[F.CREW]:,}명" if isinstance(info.get(F.CREW), int) else "")]
            nums = [(a, b) for a, b in nums if b]
            if nums:
                parts.append('<ul class="sh-nums">' + "".join(
                    f"<li><span>{e(a)}</span><strong>{e(b)}</strong></li>" for a, b in nums) + "</ul>")
        table = self.sh_table(info)
        if table:
            columns, rows = table[F.TABLE_COLUMNS], table[F.TABLE_ROWS]
            if info[F.KIND] == F.KIND_SHIP:
                parts.append(f'<h2 class="sh-h">{mark(columns[0])}별 {mark(columns[-1])}</h2>')
            if len(columns) <= 2:
                parts.append(self.sh_pairs([(r[0], r[1] if len(r) > 1 else "") for r in rows]))
            else:
                cards = []
                for row in rows:
                    dl = "".join(f"<div><dt>{mark(c)}</dt><dd>{mark(v)}</dd></div>"
                                 for c, v in zip(columns[1:], row[1:]) if not empty(v))
                    cards.append(f'<li><p class="sh-card-h">{mark(row[0])}</p><dl>{dl}</dl></li>')
                grid = " is-grid" if len(rows) <= 4 and len(columns) <= 3 else ""
                parts.append(f'<ul class="sh-cards{grid}">' + "".join(cards) + "</ul>")
        elif not parts:
            facts = [f for f in info.get(F.FACTS) or [] if isinstance(f, dict)]
            parts.append(self.sh_pairs([(f.get(F.FACT_LABEL), f.get(F.FACT_TEXT)) for f in facts[:6]]))
        return "".join(p for p in parts if p)

    def sh_cost(self, info):
        parts = []
        yes = [text_of(i) for i in info.get(F.INCLUDED) or [] if text_of(i)]
        no = [text_of(i) for i in info.get(F.NOT_INCLUDED) or [] if text_of(i)]
        if yes or no:
            def group(title, items, css):
                if not items:
                    return ""
                return (f'<section class="sh-group {css}"><h2 class="sh-h">{e(title)}</h2><ul>'
                        + "".join(f"<li>{glue_dots(mark(i))}</li>" for i in items) + "</ul></section>")
            parts.append('<div class="sh-two">' + group("요금에 포함", yes, "is-yes") + group("따로 내는 것", no, "is-no") + "</div>")
        priced = self.priced_fares(info)
        if priced:
            parts.append(self.sh_pairs([(f"{f.get(F.FARE_CABIN, '')} {f.get(F.FARE_PER, '')}".strip(), self.fare_amount(f))
                                        for f in priced], "sh-pairs sh-money"))
            parts.append(f'<p class="sh-cond"><b>가격 조건</b> {e(self.fare_conditions(priced[0]))}</p>')
        money_facts = [f for f in info.get(F.FACTS) or [] if isinstance(f, dict)
                       and (f.get(F.FACT_UNIT) in ("USD", "KRW", "EUR", "JPY") or re.search(r"(US\$|€|¥|\d원)", str(f.get(F.FACT_TEXT, ""))))]
        if money_facts:
            parts.append('<h2 class="sh-h">따로 내는 돈</h2>' + self.sh_pairs(
                [(f[F.FACT_LABEL], f[F.FACT_TEXT]) for f in money_facts], "sh-pairs sh-money"))
        return "".join(parts)

    def sh_checklist(self, info, number):
        steps = [s for s in info.get(F.STEPS) or [] if isinstance(s, dict) and s.get(F.STEP_TITLE)]
        if not steps:
            return ""
        must = [s for s in steps if s.get(F.STEP_NEED) != "nice"]
        nice = [s for s in steps if s.get(F.STEP_NEED) == "nice"]
        out = []
        for title, items, key in (("꼭 챙길 것", must, "m"), ("있으면 좋은 것", nice, "n")):
            if not items:
                continue
            rows = "".join(
                f'<li><label><input type="checkbox" data-check="{key}{i}">'
                f'<span>{mark(s[F.STEP_TITLE])}' + (f"<small>{mark(s[F.STEP_DETAIL])}</small>" if s.get(F.STEP_DETAIL) else "")
                + "</span></label></li>" for i, s in enumerate(items))
            heading = f'<h2 class="sh-h">{title}</h2>' if nice else ""
            out.append(f'{heading}<ul class="sh-checklist" data-checklist="{number}">{rows}</ul>')
        return "".join(out)

    def sh_guide(self, info):
        steps = [s for s in info.get(F.STEPS) or [] if isinstance(s, dict) and s.get(F.STEP_TITLE)]
        if steps:
            rows = "".join(
                f"<li><b>{mark(s[F.STEP_TITLE])}</b>"
                + (f'<span class="sh-when">{e(s[F.STEP_WHEN])}</span>' if s.get(F.STEP_WHEN) else "")
                + (f"<span>{mark(s[F.STEP_DETAIL])}</span>" if s.get(F.STEP_DETAIL) else "") + "</li>" for s in steps)
            return f'<ol class="sh-steps">{rows}</ol>'
        body = [b for b in info.get(F.BODY) or [] if text_of(b)]
        if body:
            return '<ol class="sh-steps">' + "".join(f"<li><span>{mark(text_of(b))}</span></li>" for b in body) + "</ol>"
        return ""

    def sh_faq(self, info):
        items = [(q.get(F.FAQ_Q), q.get(F.FAQ_A)) for q in info.get(F.FAQ) or [] if isinstance(q, dict)]
        if not items and info.get(F.QUESTION) and info.get(F.ANSWER_SHORT):
            items = [(info[F.QUESTION], info[F.ANSWER_SHORT])]
        items = [(q, a) for q, a in items if q and a]
        if not items:
            return ""
        return '<dl class="sh-faq">' + "".join(f"<div><dt>{mark(q)}</dt><dd>{mark(a)}</dd></div>" for q, a in items) + "</dl>"

    def sheet_body(self, video, kind):
        info, number = video["_info"], video[F.V_NO]
        makers = {"itinerary": self.sh_itinerary, "compare": self.sh_compare, "cost": self.sh_cost,
                  "guide": self.sh_guide, "faq": self.sh_faq, "checklist": lambda i: self.sh_checklist(i, number)}
        body = makers[kind](info)
        if not body:
            # 고른 모양에 맞는 자료가 없으면 비교표 → 자주 묻는 질문 → 요약 순서로 채운다.
            self.log.warn(f"정리본 #{number}: {F.DM_KINDS[kind]} 모양에 쓸 자료가 없어 다른 모양으로 채움")
            body = self.sh_compare(info) or self.sh_faq(info) or f"<p>{mark(info[F.SUMMARY])}</p>"
        return body

    def sheet_basis(self, info):
        x = parse_date(info[F.CHECKED_AT])
        return f"{x.month}월 {x.day}일 확인" if x else ""

    def sheet_article(self, video, kind, mark_src):
        info = video["_info"]
        host = urlparse(self.site_url).netloc
        recheck = ""
        if info["_status"] != F.STATUS_OK:
            recheck = f'<p class="sheet-status">{e(F.STATUS_SHOW[info["_status"]])} · 공식 페이지를 먼저 봐 주세요</p>'
        return (
            '<article class="sheet" id="sheet">'
            '<header class="sheet-top">'
            f'<a class="sheet-brand" href="/"><img src="{mark_src}" width="22" height="22" alt="">크루즈알리미</a>'
            f'<p class="sheet-tag">{e(self.config["site_tagline"])}</p>'
            "</header>"
            f'<p class="sheet-kind">{e(F.DM_KINDS[kind])}</p>'
            f'<h1 class="sheet-title">{mark(self.sheet_title(video))}</h1>'
            f'{recheck}<div class="sheet-body">{self.sheet_body(video, kind)}</div>'
            '<footer class="sheet-foot">'
            f'<p class="sheet-basis">{e(self.sheet_basis(info))}</p>'
            f'<p class="sheet-addr">{e(host)}/v/{video[F.V_NO]}</p>'
            "</footer></article>"
        )

    def sheet_extras(self, video):
        """정리본 아래: 출처 → 관련 정리본 → 카카오 채널 → 제휴(있을 때만)."""
        info = video["_info"]
        parts = []
        rows = []
        for s in info[F.SOURCES]:
            kind = F.OFFICIAL_KINDS.get(s.get(F.SRC_OFFICIAL_KIND), "")
            rows.append(f'<li><a href="{e(s[F.SRC_URL])}" target="_blank" rel="noopener noreferrer">{e(s[F.SRC_NAME])} ↗</a>'
                        f'<span>{e(kind)} · 확인일 {fmt_date(s[F.SRC_CHECKED])}</span></li>')
        # 출처 칸은 화면에 내지 않는다(2026-12-16 대표 지시)
        # 관련 정리본 2~3개: 같은 정보·이어진 정보를 먼저, 모자라면 최근 번호로 채운다.
        related_ids = {info[F.ID], *(info.get(F.RELATED) or [])}
        others = [v for v in self.videos if v is not video]
        picked = [v for v in others if v["_info"][F.ID] in related_ids]
        picked += [v for v in others if v not in picked]
        picked = picked[:3]
        if picked:
            rows = [self.link_row(v["_url"], f"#{v[F.V_NO]}", self.sheet_title(v).replace("[", "").replace("]", ""),
                                  F.DM_KINDS[self.sheet_kind(v)]) for v in picked]
            parts.append('<section class="sheet-more"><h2>다른 자료</h2><ul class="link-rows">' + "".join(rows)
                         + '</ul><p class="sh-note"><a href="/v">크루즈 알림 전체 보기 →</a></p></section>')
        if self.kakao:
            parts.append(f'<section class="sheet-more sheet-kakao">{self.kakao_button("sheet")}</section>')
        affiliate = info.get(F.AFFILIATE) or {}
        if affiliate.get(F.AFF_URL):
            parts.append(
                '<section class="sheet-more sheet-aff">'
                f'<p class="affiliate-note">{e(F.AD_LINE)}</p>'
                f'<a class="sh-btn" href="{e(affiliate[F.AFF_URL])}" target="_blank" rel="sponsored noopener" '
                f'data-track="affiliate_click">{e(affiliate[F.AFF_PARTNER])}에서 예약 알아보기 ↗</a>'
                f'<p class="sh-note">{e(affiliate[F.AFF_DISCLOSURE])}</p></section>')
        return "".join(parts)

    def sheet_doc(self, *, title, description, robots, canonical, og_image, body_attrs, main, extra_head=""):
        css = f"/assets/sheet.css?v={asset_version('assets/sheet.css')}"
        js = f"/assets/sheet.js?v={asset_version('assets/sheet.js')}"
        image, width, height = og_image
        head = [extra_head] if extra_head else []
        if self.config.get("analytics_head_html"):
            head.append(self.config["analytics_head_html"])
        return (
            '<!DOCTYPE html>\n<html lang="ko">\n<head>\n'
            '  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n'
            f"  <title>{e(title)}</title>\n"
            f'  <meta name="description" content="{e(description)}">\n'
            '  <meta name="theme-color" content="#0d3b4e">\n'
            f'  <meta name="robots" content="{robots}">\n'
            f'  <link rel="canonical" href="{e(self.site_url + canonical)}">\n'
            '  <meta property="og:type" content="article">\n  <meta property="og:locale" content="ko_KR">\n'
            f'  <meta property="og:site_name" content="{e(self.config["site_name"])}">\n'
            f'  <meta property="og:url" content="{e(self.site_url + canonical)}">\n'
            f'  <meta property="og:title" content="{e(title)}">\n'
            f'  <meta property="og:description" content="{e(description)}">\n'
            f'  <meta property="og:image" content="{e(self.site_url + image)}">\n'
            f'  <meta property="og:image:width" content="{width}">\n  <meta property="og:image:height" content="{height}">\n'
            '  <meta name="twitter:card" content="summary_large_image">\n'
            f'  <script src="/assets/from.js?v={asset_version("assets/from.js")}"></script>\n'
            '  <link rel="icon" type="image/svg+xml" href="/favicon.svg">\n'
            f'  <link rel="stylesheet" href="{css}">\n'
            + "".join(f"  {h}\n" for h in head) +
            "</head>\n"
            f'<body class="sheet-page"{body_attrs}>\n'
            f'<main id="main">\n{main}\n</main>\n'
            f'<script src="{js}" defer></script>\n'
            "</body>\n</html>\n"
        )

    def render_sheets(self):
        if not self.videos and not self.episodes:
            return
        mark_svg = (ROOT / "favicon.svg").read_bytes()
        mark_data = "data:image/svg+xml;base64," + base64.b64encode(mark_svg).decode()
        css_text = (ROOT / "assets" / "sheet.css").read_text(encoding="utf-8")
        chrome = find_chrome()
        if not chrome:
            self.log.warn("크롬을 찾지 못해 정리본 이미지(PNG)를 만들지 않음. 저장 버튼과 미리보기 이미지는 기본 이미지로 대신함")
        for video in self.videos:
            info, number = video["_info"], video[F.V_NO]
            kind = self.sheet_kind(video)
            title = self.sheet_title(video).replace("[", "").replace("]", "")
            # ① 정리본 한 장 이미지(1080×1350, 길면 1080×1920)
            image = None
            if chrome:
                image = make_sheet_png(chrome, self.sheet_article(video, kind, mark_data), css_text, number, self.log)
            if image:
                png_rel = f"v/{number}/{image.name.split('__', 1)[1]}"
                self.binary[png_rel] = image
                og = (f"/{png_rel}", 1080, png_size(image)[1])
                save = (f'<a class="sh-btn sh-save" href="/{png_rel}" download="cruise-allimi-{number}.png" data-save>'
                        "이미지로 저장</a>")
                save_box = ('<div class="save-box" id="save-box" hidden role="dialog" aria-modal="true" aria-label="요약 이미지 저장">'
                            '<div class="save-box-inner"><p>이미지를 길게 눌러 저장해 주세요</p>'
                            f'<img alt="{e(title)} 요약 이미지" width="1080" height="{og[2]}">'
                            '<button type="button" class="sh-btn" data-save-close>닫기</button></div></div>')
            else:
                og = ("/og-allimi.png", 1200, 630)
                save, save_box = "", ""
            # ② 페이지
            ad_top = f'<p class="affiliate-note sheet-ad">{e(F.AD_LINE)}</p>' if (info.get(F.AFFILIATE) or {}).get(F.AFF_URL) else ""
            actions = (f'<div class="sheet-actions">{save}'
                       f'<a class="sh-btn sh-ghost" href="{info["_url"]}" data-track="v_detail_click">자세히 보기 →</a></div>')
            main = ad_top + self.sheet_article(video, kind, "/favicon.svg") + actions + self.sheet_extras(video) + save_box + (
                '<footer class="sheet-site"><a href="/">크루즈알리미</a><a href="/v">크루즈 알림</a><a href="/privacy">개인정보처리방침</a></footer>')
            description = f"{F.DM_KINDS[kind]} · {self.sheet_basis(info)}"
            canonical = f"/v/{number}"
            for suffix in ["", *F.PLATFORM_SUFFIX]:
                path = f"v/{number}" + (f"/{suffix}" if suffix else "")
                robots = "index, follow, max-image-preview:large" if not suffix else "noindex, follow"
                attrs = f' data-no="{number}"' + (f' data-from="{suffix}"' if suffix else "")
                self.pages[path + "/index.html"] = self.sheet_doc(
                    title=f"{title} — 크루즈알리미", description=description, robots=robots, canonical=canonical,
                    og_image=og, body_attrs=attrs, main=EP.krw_page(main, self.fx))
            self.sitemap.append((canonical, str(info.get(F.UPDATED_AT) or info[F.CHECKED_AT])[:10]))

        # ③ 크루즈 일정 정리 /v (없는 주소도 여기로 온다: vercel.json rewrites). 게시된 편 + 예전 영상 자료
        old_rows = [self.link_row(v["_url"], f"#{v[F.V_NO]}", self.sheet_title(v).replace("[", "").replace("]", ""),
                                  F.DM_KINDS[self.sheet_kind(v)]) for v in self.videos]
        main = EP.list_main(self, old_rows)
        self.page("v", main, "크루즈 알림", "가격이 내린 일정, 곧 떠나는 배, 처음 타는 분께 필요한 숫자를 최신순으로 모았어요",
                  body_class="ep-list", head_extra=EP.css_link())

    # ── 손으로 쓴 본문을 공통 틀에 끼우는 페이지 ──────────────────────
    def render_static_pages(self):
        pages = [
            ("about", "소개", "크루즈 궁금한 거, 대신 찾아봤어요. 크루즈알리미가 어디서 어떻게 찾아 정리하는지 적었어요"),
            ("privacy", "개인정보처리방침", "크루즈알리미 웹사이트와 이메일 문의에 적용되는 개인정보 처리 현황을 안내합니다."),
            ("data-deletion", "데이터 삭제 안내", "크루즈알리미 인스타그램 댓글·DM 과정에서 처리된 정보를 지우는 방법을 안내합니다."),
        ]
        for name, title, description in pages:
            main = (BUILD_DIR / "pages" / f"{name}.main.html").read_text(encoding="utf-8").rstrip("\n")
            if not self.by_kind[F.KIND_SCHEDULE]:
                main = main.replace('href="/schedule"', 'href="/"')
            self.page(name, self.switched(main), title, description)

    def switched(self, main):
        """세기(count)·제휴(ads)를 켰는지에 따라 달라지는 글. <!--if:이름--> 켰을 때 <!--else--> 껐을 때 <!--end-->"""
        on = {"count": bool(self.config.get("count_site")), "ads": AF.on()}
        main = re.sub(r"<!--if:(\w+)-->\n?(.*?)(?:<!--else-->\n?(.*?))?<!--end-->\n?", lambda m: (m[2] if on[m[1]] else m[3]) or "", main, flags=re.S)
        none = ["회원가입", "댓글", "문의 폼"] + ([] if on["ads"] else ["광고"]) + ([] if on["count"] else ["방문자 분석 도구"])
        none = f'{", ".join(none[:-1])} 또는 {none[-1]}'
        main = main.replace("{{policy_none}}", AR.josa(none, "이", "가"))
        since = [str(self.config.get(k) or "") for k, name in (("count_since", "count"), ("affiliate_since", "ads")) if on[name]]
        return re.sub(r"\{\{policy_date:([\d-]+)\}\}", lambda m: max([m[1], *since]), main)

    # ── 사진 정보(/credits) ───────────────────────────────────────────
    # 2026-12-17 대표: 영상·표지·사이트 화면에는 사진 출처를 적지 않는다. CC BY·BY-SA 조건(작가·라이선스·원본)은
    # 이 한 페이지에만 모아 밝히고, 맨 아래 푸터의 작은 '사진 정보' 링크로만 잇는다. 목록은 제작 저장소 kit/photos.mjs.
    def render_credits(self):
        catalog = EP.catalog_photos(self)
        if not (self.photos or self.clips or catalog):
            return
        blocks = []
        if self.clips:
            # 영상 클립: 쓴 편은 사이트에 올라간 편이면 그 편 제목으로 잇는다(slug·정보 파일 이름 어느 쪽이 와도)
            eps = {}
            for ep in self.episodes:
                df = str((ep.get("_from") or {}).get("data_file") or "")
                for key in (ep.get("slug"), df, df.rsplit("/", 1)[-1], df.rsplit("/", 1)[-1].removesuffix(".json")):
                    if key:
                        eps[str(key)] = ep
            rows = []
            for c in self.clips:
                lic_html = (f'<a href="{e(c["license_url"])}" rel="license noopener" target="_blank">{e(c["license"])}</a>'
                            if c["license_url"] else e(c["license"]))
                name = e(c["title"] or "원본 영상")
                head = (f'<a class="cr-title" href="{e(c["source_url"])}" rel="noopener" target="_blank">{name}</a>'
                        if c["source_url"] else f'<span class="cr-title">{name}</span>')
                meta = f'<span>영상 {e(c["author"])} · {lic_html}' + (f' · {e(c["changes"])}' if c["changes"] else "") + "</span>"
                used, seen = [], set()
                for u in c["used_in"]:
                    ep = eps.get(u) or eps.get(u.rsplit("/", 1)[-1].removesuffix(".json"))
                    if ep and ep.get("slug") not in seen:
                        seen.add(ep.get("slug"))
                        used.append(f'<a href="/v/{e(ep["slug"])}">{e(ep.get("title") or ep["slug"])}</a>')
                where = f'<span class="cr-used">쓴 편 {", ".join(used)}</span>' if used else ""
                rows.append(f"<li>{head}{meta}{where}</li>")
            blocks.append('<section class="cr-group"><h2>영상</h2><ul>' + "".join(rows) + "</ul></section>")
        if self.photos:
            groups = {}
            for ph in self.photos:
                groups.setdefault(ph.get("ship") or "그 밖의 사진", []).append(ph)
            subs = []
            for ship, items in groups.items():
                rows = []
                for ph in items:
                    lic = "퍼블릭 도메인" if ph.get("license") == "Public domain" else ph.get("license", "")
                    lic_html = f'<a href="{e(ph["license_url"])}" rel="license noopener" target="_blank">{e(lic)}</a>' if ph.get("license_url") else e(lic)
                    cut = "" if ph.get("license") in ("CC0", "Public domain") else " · 잘라서 씀"
                    rows.append(
                        f'<li><span class="cr-file">{e(ph.get("file", ""))}</span>'
                        f'<span>사진 {e(ph.get("author", ""))} · {lic_html}{cut}</span>'
                        f'<a href="{e(ph.get("page", ""))}" rel="noopener" target="_blank">{e(ph.get("title") or "원본")}</a></li>')
                subs.append(f'<h3>{e(ship)}</h3><ul>' + "".join(rows) + "</ul>")
            blocks.append('<section class="cr-group"><h2>사진</h2>' + "".join(subs) + "</section>")
        def shots(items):
            return "".join(
                f'<li><a class="cr-title" href="{e(p["page"])}" rel="noopener" target="_blank">{e(p["ship"])}</a>'
                f'<span>사진 {e(p["author"])} · '
                + (f'<a href="{e(p["lic_url"])}" rel="license noopener" target="_blank">{e(p["lic"])}</a>' if p["lic_url"] else e(p["lic"]))
                + ' · 크기를 줄이고 잘라서 보여 줌' + (' · 줄인 사본도 같은 조건' if p["own"] and "-SA" in p["lic"] else "") + '</span></li>' for p in items)
        places = EP.place_credits()
        if places:
            blocks.append(f'<section class="cr-group" id="places"><h2>여행지 사진</h2><ul>{shots(places)}</ul></section>')
        if catalog:         # 크루즈 찾기 카드의 배 사진: 카드에는 글자를 얹지 않고 여기에 모두 적는다
            blocks.append(f'<section class="cr-group" id="ships"><h2>크루즈 찾기의 배 사진</h2><ul>{shots(catalog)}</ul></section>')
        kinds = "사진과 영상" if (self.photos or catalog) and self.clips else ("영상" if self.clips else "사진")
        main = (
            '    <section class="page-hero"><div class="container">'
            '<h1 class="display">사진·영상 정보</h1>'
            f'<p class="page-hero-copy">크루즈알리미 영상과 페이지에 쓴 {kinds}의 작가와 이용 조건이에요. 제목을 누르면 원본, 라이선스 이름을 누르면 이용 조건이 열려요</p>'
            '</div></section>\n'
            '    <section class="section"><div class="container credits">' + "".join(blocks) + "</div></section>")
        self.page("credits", main, "사진·영상 정보", f"크루즈알리미 영상과 페이지에 쓴 {kinds}의 작가와 이용 조건",
                  robots="noindex, follow", in_sitemap=False)

    # ── 그 밖의 파일 ──────────────────────────────────────────────────
    def render_sitemap(self):
        rows = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
        for path, lastmod in sorted(self.sitemap, key=lambda item: (item[0].count("/"), item[0])):
            loc = self.site_url + (path if path != "/" else "/")
            rows.append(f"  <url><loc>{e(loc)}</loc><lastmod>{lastmod}</lastmod></url>")
        rows.append("</urlset>")
        self.pages["sitemap.xml"] = "\n".join(rows) + "\n"
        self.pages["robots.txt"] = f"User-agent: *\nAllow: /\n\nSitemap: {self.site_url}/sitemap.xml\n"

    def render_manifest(self):
        shortcuts = []
        if self.by_kind[F.KIND_SCHEDULE]:
            shortcuts.append({"name": "크루즈 일정", "short_name": "일정", "url": "/schedule", "icons": [{"src": "/favicon.svg", "sizes": "any"}]})
        shortcuts.append({"name": "크루즈알리미 소개", "short_name": "소개", "url": "/about", "icons": [{"src": "/favicon.svg", "sizes": "any"}]})
        manifest = {
            "name": "크루즈알리미 (cruise-allimi)", "short_name": "크루즈알리미", "description": self.config["site_tagline"],
            "start_url": "/", "scope": "/", "display": "standalone", "background_color": "#F3F0E8",
            "theme_color": "#0D3B4E", "lang": "ko-KR", "dir": "ltr", "categories": ["travel"],
            "icons": [{"src": "/favicon.svg", "sizes": "any", "type": "image/svg+xml", "purpose": "any"}],
            "shortcuts": shortcuts,
        }
        self.pages["manifest.json"] = json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"

    def render_vercel_json(self):
        """손으로 쓴 vercel.json에 꼭 필요한 줄이 있는지만 확인해 덧붙인다. 영상이 늘어도 이 파일은 그대로다."""
        config = load_json(ROOT / "vercel.json")
        redirects = [r for r in config.get("redirects", []) if r.get("source") not in ("/verified", "/verified.html")]
        redirects += [
            {"source": "/verified", "destination": "/schedule", "permanent": True},
            {"source": "/verified.html", "destination": "/schedule", "permanent": True},
        ]
        config["redirects"] = redirects
        # 정리본(/v)은 검색에 보이게 한다(정리본_페이지_요구사항.md). 예전의 검색 차단 줄은 지운다.
        headers = [h for h in config.get("headers", []) if h.get("source") != "/v(.*)"]
        config["headers"] = headers
        for source in ("/m/(.*)",):
            if not any(h.get("source") == source for h in headers):
                headers.insert(2, {"source": source, "headers": [{"key": "X-Robots-Tag", "value": "noindex"}]})
        # 없는 정리본 번호는 404 대신 정리본 목록을 보여 준다(있는 파일이 먼저 열린다).
        rewrites = [r for r in config.get("rewrites", []) if not str(r.get("source", "")).startswith("/v/")]
        rewrites += [{"source": "/v/:no/:from", "destination": "/v"}, {"source": "/v/:no", "destination": "/v"}]
        config["rewrites"] = rewrites
        self.pages["vercel.json"] = json.dumps(config, ensure_ascii=False, indent=2) + "\n"

    def render_all(self):
        renderers = {
            F.KIND_SCHEDULE: self.render_schedule, F.KIND_SHIP: self.render_ship, F.KIND_LINE: self.render_line,
            F.KIND_GUIDE: self.render_guide, F.KIND_PREP: self.render_prep,
        }
        self.fx = EP.site_fx(self)      # 오늘 받은 환율. 모든 페이지가 같은 값을 쓴다
        for record in self.records:
            renderers[record[F.KIND]](record)
        # 일정 목록을 먼저 읽는다: 이야기 편 페이지(sail_ref)가 그 배의 앞으로 떠나는 일정을 붙인다
        self.extra_sailings = EP.load_extra_sailings(ROOT / "data" / "sailings", self.log)
        EP.render_episodes(self)
        EP.render_find(self)
        AR.render_articles(self)        # 출발지·여행지 글. 가이드 목록과 첫 화면이 글 목록(self.articles)을 쓴다
        self.render_lists()
        self.render_sheets()
        self.render_static_pages()
        self.render_credits()
        self.render_home()
        AR.feed(self)
        AL.render(self)                 # 새로 들어온·요금 내린 일정(alerts.json)
        self.render_sitemap()
        self.render_manifest()
        self.render_vercel_json()


# ════════════════════════════════════════════════════════════════════════
# 정리본 이미지(PNG): 크롬 화면 없이 띄워 찍는다. 크롬이 없으면 건너뛴다.
# 윈도우·맥·리눅스(GitHub Actions 러너) 어디서나 같은 방식으로 찾는다.
# ════════════════════════════════════════════════════════════════════════
SHEET_CACHE = BUILD_DIR / "_cache" / "sheets"
SHEET_W = 540                      # CSS 픽셀. 2배로 찍어 1080 폭이 된다
SHEET_H = (675, 960)               # → 1080×1350, 1080×1920
SHEET_CAPTURE_VERSION = "3"        # 찍는 방법을 바꾸면 올린다(이미지 이름이 바뀌어 새로 찍힌다)


def find_chrome():
    candidates = [os.environ.get("CHROME")]
    candidates += [shutil.which(n) for n in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome")]
    candidates += [r"C:\Program Files\Google\Chrome\Application\chrome.exe",
                   r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
                   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
    for candidate in candidates:
        if candidate and Path(candidate).is_file():
            return candidate
    return None


def png_size(path):
    head = Path(path).read_bytes()[:24]
    if head[:8] != b"\x89PNG\r\n\x1a\n":
        return (0, 0)
    return int.from_bytes(head[16:20], "big"), int.from_bytes(head[20:24], "big")


def run_chrome(chrome, args, workdir):
    command = [chrome, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
               "--no-default-browser-check", "--disable-extensions", f"--user-data-dir={workdir / 'profile'}"]
    if sys.platform.startswith("linux"):
        command.append("--no-sandbox")
    return subprocess.run(command + args, capture_output=True, timeout=90, encoding="utf-8", errors="replace")


def sheet_capture_html(article, css_text, height, inner_zoom=1.0):
    # 줄일 때는 줄인 뒤에도 폭·높이가 꽉 차도록 원래 크기를 그만큼 키운다.
    fit = f".sheet{{zoom:{inner_zoom:.4f};width:{SHEET_W / inner_zoom:.2f}px!important}}" if inner_zoom < 1 else ""
    min_h = f"{height / inner_zoom:.2f}px" if height else "0"
    return (
        '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">'
        f"<style>{css_text}</style>"
        f"<style>html,body{{margin:0;padding:0;background:#fff;width:{SHEET_W}px;overflow:hidden}}"
        f".sheet{{width:{SHEET_W}px;min-height:{min_h};margin:0;border:0;border-radius:0;box-shadow:none}}{fit}</style>"
        f'</head><body class="sheet-page is-capture">{article}'
        "<script>document.title='H'+Math.ceil(document.getElementById('sheet').getBoundingClientRect().height)</script>"
        "</body></html>"
    )


def make_sheet_png(chrome, article, css_text, number, log):
    """정리본 한 장을 PNG로 만든다. 내용이 같으면 지난번 파일을 그대로 쓴다(이름에 내용 꼬리표)."""
    digest = hashlib.sha1((SHEET_CAPTURE_VERSION + article + css_text).encode("utf-8")).hexdigest()[:10]
    name = f"sheet-{digest}.png"
    cached = SHEET_CACHE / f"{number}__{name}"
    if cached.is_file():
        return cached
    SHEET_CACHE.mkdir(parents=True, exist_ok=True)
    published = ROOT / "v" / str(number) / name       # 이미 반영된 같은 내용의 이미지
    if published.is_file():
        shutil.copyfile(published, cached)
        return cached
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        page = work / "sheet.html"
        # 1) 높이 재기
        page.write_text(sheet_capture_html(article, css_text, 0), encoding="utf-8")
        result = run_chrome(chrome, ["--window-size=540,2000", "--virtual-time-budget=3000", "--dump-dom", page.as_uri()], work)
        found = re.search(r"<title>H(\d+)</title>", result.stdout or "")
        if not found:
            log.warn(f"정리본 #{number}: 이미지 높이를 재지 못해 이미지를 만들지 않음 ({(result.stderr or '').strip()[:120]})")
            return None
        natural = int(found.group(1))
        # 1350에 조금 넘치면(78%까지) 살짝 줄여 1350에 넣고, 그보다 길면 1920으로 찍는다.
        height = SHEET_H[0] if natural <= SHEET_H[0] / 0.78 else SHEET_H[1]
        zoom = min(1.0, height / natural)
        if natural > SHEET_H[1] / 0.78:
            log.warn(f"정리본 #{number}: 내용이 길어(높이 {natural}) 이미지 안에서 {zoom:.0%}로 줄임")
        # 2) 찍기(2배 해상도)
        page.write_text(sheet_capture_html(article, css_text, height, zoom), encoding="utf-8")
        shot = work / "shot.png"
        run_chrome(chrome, [f"--window-size={SHEET_W},{height}", "--force-device-scale-factor=2",
                            "--virtual-time-budget=3000", f"--screenshot={shot}", page.as_uri()], work)
        if not shot.is_file() or png_size(shot) != (SHEET_W * 2, height * 2):
            log.warn(f"정리본 #{number}: 이미지 크기가 맞지 않아 쓰지 않음 {png_size(shot) if shot.is_file() else '(파일 없음)'}")
            return None
        shutil.copyfile(shot, cached)
    return cached


# ════════════════════════════════════════════════════════════════════════
# ② 임시 폴더에 쓰기
# ════════════════════════════════════════════════════════════════════════
def copy_if_changed(source, target):
    if target.exists() and target.stat().st_size == source.stat().st_size and target.stat().st_mtime >= source.stat().st_mtime:
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, target)


def write_out(site, out_dir):
    # 지난번에 만든 페이지는 지우고 새로 쓴다(영상·사진 같은 큰 파일은 그대로 둔다).
    if out_dir.exists():
        for path in sorted(out_dir.rglob("*"), reverse=True):
            relative = path.relative_to(out_dir)
            if relative.parts and relative.parts[0] in STATIC_DIRS:
                continue
            if path.is_file():
                path.unlink()
            elif not any(path.iterdir()):
                path.rmdir()
    for name in STATIC_DIRS:
        for source in (ROOT / name).rglob("*"):
            if source.is_file():
                copy_if_changed(source, out_dir / source.relative_to(ROOT))
    for name in STATIC_FILES:
        if (ROOT / name).exists():
            copy_if_changed(ROOT / name, out_dir / name)
    for relative, content in site.pages.items():
        target = out_dir / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8", newline="\n")
    for relative, source in site.binary.items():
        target = out_dir / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)


# ════════════════════════════════════════════════════════════════════════
# ③ 결과 검사
# ════════════════════════════════════════════════════════════════════════
def resolve(out_dir, path):
    path = path.split("#")[0].split("?")[0]
    if path in ("", "/"):
        return (out_dir / "index.html").exists()
    clean = path.strip("/")
    return any((out_dir / candidate).is_file() for candidate in (clean, clean + ".html", clean + "/index.html"))


def check_site(site, out_dir, config, log):
    # 0) 코드에 박힌 여행지·배·날짜·금액이 없는지(2026-12-23 대표 "고정값은 없어야해")
    for problem in check_fixed.find_fixed(ROOT):
        # 클라우드에서는 자료(새 항구 이름)만 바뀌므로 알림만 남긴다. 새 이름이 우연히 코드의 낱말과 겹쳐 사이트가 멈추지 않게
        (log.warn if os.environ.get("GITHUB_ACTIONS") else log.fail)(problem)

    # 1) 꼭 있어야 하는 파일
    for required in ["index.html", "about/index.html", "privacy/index.html", "partners/index.html",
                     "partners/en/index.html", "404.html", "sitemap.xml", "robots.txt", "vercel.json",
                     "assets/site.css", "assets/hub.css", "assets/live.js"]:
        if not (out_dir / required).is_file():
            log.fail(f"꼭 있어야 하는 파일이 없음: {required}")

    # 2) 설정 파일과 사이트맵 문법
    redirects = set()
    try:
        vercel = load_json(out_dir / "vercel.json")
        redirects = {r["source"] for r in vercel.get("redirects", [])}
        partner_header = [h for h in vercel.get("headers", []) if h.get("source", "").startswith("/partners")]
        if not any("noindex" in x.get("value", "") for h in partner_header for x in h.get("headers", [])):
            log.fail("vercel.json에 파트너 페이지 검색 차단 설정이 없음")
    except (ValueError, OSError, KeyError) as error:
        log.fail(f"vercel.json 문법 오류: {error}")
    try:
        tree = ElementTree.parse(out_dir / "sitemap.xml")
        locs = [el.text for el in tree.iter("{http://www.sitemaps.org/schemas/sitemap/0.9}loc")]
        for loc in locs:
            path = urlparse(loc).path
            if path.startswith(("/partners", "/m/")) or re.match(r"^/v/[^/]+/", path):
                log.fail(f"사이트맵에 넣으면 안 되는 주소가 있음: {path}")
            if not resolve(out_dir, path):
                log.fail(f"사이트맵의 주소가 실제로 없음: {path}")
    except (ElementTree.ParseError, OSError) as error:
        log.fail(f"sitemap.xml 문법 오류: {error}")

    # 3) 파트너 페이지의 검색 차단 표시
    for name in ("partners/index.html", "partners/en/index.html"):
        path = out_dir / name
        if path.is_file() and not re.search(r'<meta name="robots" content="[^"]*noindex', path.read_text(encoding="utf-8")):
            log.fail(f"파트너 페이지의 검색 차단 표시가 사라짐: {name}")

    # 4) 사이트 안 링크가 전부 열리는지, 페이지 기본 구성이 있는지
    html_files = [p for p in out_dir.rglob("*.html") if "m" != p.relative_to(out_dir).parts[0]]
    for path in html_files:
        text = path.read_text(encoding="utf-8")
        name = str(path.relative_to(out_dir)).replace("\\", "/")
        if "{{" in text:
            log.fail(f"틀의 빈자리가 채워지지 않음: {name}")
        for target in set(re.findall(r'(?:href|src)="(/[^"]*)"', text)):
            clean = target.split("#")[0].split("?")[0]
            if not resolve(out_dir, target) and clean.rstrip("/") not in redirects:
                log.fail(f"열리지 않는 링크: {name} → {target}")
        for block in re.findall(r'<script type="application/ld\+json">(.*?)</script>', text, re.S):
            try:
                json.loads(block)
            except ValueError:
                log.fail(f"구조화 데이터 문법 오류: {name}")
    for relative in site.pages:
        if not relative.endswith(".html"):
            continue
        text = site.pages[relative]
        if "<title>" not in text or 'rel="canonical"' not in text:
            log.fail(f"제목이나 대표 주소가 없음: {relative}")
        if "kakao_click" in text and not site.kakao:
            log.fail(f"카카오 주소가 없는데 버튼이 만들어짐: {relative}")
        if 'rel="sponsored' in text and "affiliate-note" not in text:
            log.fail(f"추천 링크 버튼에 제휴 표시가 없음: {relative}")

    check_switches(site, config, log)

    # 5-1) 정리본: 첫 화면 한 장(제목·확인일), 검색 표시, 제휴 표시
    for video in site.videos:
        number = video[F.V_NO]
        for suffix in ["", *F.PLATFORM_SUFFIX]:
            relative = f"v/{number}" + (f"/{suffix}" if suffix else "") + "/index.html"
            text = site.pages.get(relative, "")
            if 'class="sheet-title"' not in text or "확인</p>" not in text:
                log.fail(f"정리본에 제목이나 확인일이 없음: {relative}")
            if suffix and "noindex" not in text:
                log.fail(f"정리본의 플랫폼 주소가 검색에 보이게 되어 있음: {relative}")
            if (video["_info"].get(F.AFFILIATE) or {}).get(F.AFF_URL) and text.count(F.AD_LINE) < 2:
                log.fail(f"제휴 링크가 있는 정리본에 [광고] 문장이 맨 위·링크 앞 두 곳에 없음: {relative}")

    # 5-2) 게시된 편의 정리본(/v/<slug>)
    EP.check_episodes(site, log)
    AR.check(site, log)
    AL.check(site, log)

    # 5) 정보 페이지마다 출처와 확인일이 화면에 있는지
    for record in site.records:
        text = site.pages.get(record["_url"].lstrip("/") + "/index.html", "")
        if fmt_date(record[F.CHECKED_AT]) not in text:
            log.fail(f"확인일 표시가 빠진 페이지: {record['_url']}")

    # 6) 페이지 수가 갑자기 줄지 않았는지
    count = sum(1 for p in site.pages if p.endswith(".html"))
    if MANIFEST_PATH.exists():
        previous = load_json(MANIFEST_PATH).get("page_count", 0)
        ratio = config.get("deploy", {}).get("min_page_ratio", 0.7)
        if previous and count < previous * ratio:
            log.fail(f"페이지 수가 크게 줄었음: 지난번 {previous}장 → 이번 {count}장")
    return count


# ════════════════════════════════════════════════════════════════════════
# ④ 실제 폴더에 반영
# ════════════════════════════════════════════════════════════════════════
def check_switches(site, config, log):
    """세기와 제휴: 꺼져 있으면 흔적이 없어야 하고, 켜져 있으면 개인정보처리방침과 표시가 함께 있어야 올라간다."""
    policy, day = site.pages.get("privacy/index.html", ""), r"20\d\d-\d\d-\d\d"
    for problem in AF.selfcheck(EP._seller, site.today):
        log.fail(f"제휴 스위치: {problem}")
    if (AF.LABEL + "</b> ") not in (ROOT / "assets/find.js").read_text(encoding="utf-8") or AF.NOTE not in (ROOT / "assets/find.js").read_text(encoding="utf-8"):
        log.fail("제휴 안내 문장이 affiliate.py 와 find.js 에서 서로 다름")
    if "<!--if:" in policy or "{{policy" in policy:
        log.fail("개인정보처리방침에 바뀌지 않은 자리가 남음")
    counted = [k for k, v in site.pages.items() if k.endswith(".html") and "assets/count.js" in v]
    if not config.get("count_site"):
        if counted or "GoatCounter" in policy:
            log.fail(f"세기를 켜지 않았는데 흔적이 있음: {counted[:3]}")
    else:
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,62}", str(config["count_site"])) or not re.fullmatch(day, str(config.get("count_since") or "")):
            log.fail("count_site(영어 소문자·숫자·-)나 count_since(켜는 날)가 잘못됨")
        if "GoatCounter" not in policy or "data-nocount" not in policy or "분석 도구가 없" in policy or not counted:
            log.fail("세기를 켰는데 개인정보처리방침에 도구 이름이나 '세지 않기'가 없음")
    if AF.on() and (not re.fullmatch(day, str(config.get("affiliate_since") or "")) or "제휴 링크입니다" not in policy):
        log.fail("제휴를 켰는데 affiliate_since 나 개인정보처리방침 글이 없음")
    if not AF.on() and any('class="affiliate-note ad-note"' in v for k, v in site.pages.items() if k.endswith(".html")):
        log.fail("제휴를 끈 상태인데 수수료 안내가 있음")
    for k, v in site.pages.items():                                       # 투어·유심 자리: 글 맨 앞 안내가 먼저, 줄마다 '광고'
        for box in re.findall(r'<ul class="ar-l ar-x">.*?</ul>', v, re.S) if k.endswith(".html") else []:
            top = v.find(AF.NOTE_EXTRA)
            if not 0 < top < v.find('rel="sponsored') or box.count("<a ") != box.count(f'class="ad-tag">{AF.LABEL}<'):
                log.fail(f"투어·유심 링크에 광고 표시가 빠짐: {k}")


def apply_to_root(site, out_dir, count, log):
    previous = load_json(MANIFEST_PATH).get("files", []) if MANIFEST_PATH.exists() else []
    current = sorted(set(site.pages) | set(site.binary))
    for relative in current:
        target = ROOT / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(out_dir / relative, target)
    for relative in sorted(set(previous + LEGACY_REMOVE) - set(current)):
        target = ROOT / relative
        if target.is_file():
            target.unlink()
            parent = target.parent
            while parent != ROOT and not any(parent.iterdir()):
                parent.rmdir()
                parent = parent.parent
    MANIFEST_PATH.write_text(json.dumps({"page_count": count, "files": current}, ensure_ascii=False, indent=1) + "\n",
                             encoding="utf-8", newline="\n")
    log.say(f"실제 폴더에 반영: {len(current)}개 파일")


# ════════════════════════════════════════════════════════════════════════
def main():
    parser = argparse.ArgumentParser(description="크루즈알리미 사이트 생성기")
    parser.add_argument("--samples", action="store_true", help="견본 데이터도 함께 넣는다(미리보기용)")
    parser.add_argument("--today", help="오늘 날짜를 바꿔서 시험한다(예: 2027-01-05)")  # 고정 허용: 화면이 아니라 도움말의 날짜 예시
    parser.add_argument("--from", dest="extra", action="append", default=[],
                        help="정보 파일 폴더를 더한다(시험용, 반영하지 않음). 폴더 안에 schedule/ ship/ … 이 있어야 한다")
    parser.add_argument("--config", help="시험용 설정 파일(기본: _build/config.json). --apply 와 함께 쓸 수 없다")
    parser.add_argument("--out", help="결과를 만들 폴더(기본: _build/_out/site)")
    parser.add_argument("--apply", action="store_true", help="검사를 통과하면 실제 폴더에 반영한다")
    args = parser.parse_args()

    log = Log()
    if args.config and args.apply:
        parser.error("시험용 설정으로는 반영하지 않는다")
    config = load_json(Path(args.config) if args.config else BUILD_DIR / "config.json")
    for problem in AF.setup(config):
        log.fail(f"제휴 설정: {problem}")
    today = parse_date(args.today) or datetime.now(KST).date()
    out_dir = Path(args.out).resolve() if args.out else OUT_DIR
    folders = [DATA_DIR] + ([SAMPLE_DIR] if args.samples else []) + [Path(x).resolve() for x in args.extra]

    log.say(f"[{datetime.now(KST):%Y-%m-%d %H:%M}] 사이트 생성 시작 · 기준일 {today}" + (" · 견본 포함" if args.samples else ""))
    log.say("① 정보 파일 검사")
    records = prepare_records(load_records(folders, log), config, today, log)
    videos = load_videos(folders, {r[F.ID]: r for r in records}, log)
    episodes = EP.load_episodes(DATA_DIR / "episodes", log)
    log.say(f"  통과 {len(records)}건, 영상 {len(videos)}건, 건너뜀 {len(log.skipped)}건")

    log.say("② 전체 생성")
    site = Site(config, records, videos, today, log, episodes)
    site.render_all()
    write_out(site, out_dir)

    log.say("③ 결과 검사")
    count = check_site(site, out_dir, config, log)
    ended = [r["_url"] for r in records if r["_ended"]]
    log.say(f"  페이지 {count}장 · 종료된 일정 {len(ended)}건 · 실패 {len(log.errors)}건")

    ok = not log.errors
    applied = False
    if args.apply:
        if args.samples or args.extra:
            log.say("④ 반영하지 않음: 견본·시험 데이터가 섞여 있다")
        elif not ok:
            log.say("④ 반영하지 않음: 결과 검사 실패")
        elif len(records) < config.get("deploy", {}).get("min_records_to_apply", 3):
            log.say(f"④ 반영하지 않음: 공개할 정보가 {len(records)}건뿐이다(최소 {config['deploy'].get('min_records_to_apply', 3)}건). 지금 사이트를 빈 화면으로 덮지 않는다")
        elif config.get("deploy", {}).get("mode") != "live":
            log.say("④ 반영하지 않음: 연습 모드(config.json의 deploy.mode가 live가 아님)")
        else:
            apply_to_root(site, out_dir, count, log)
            applied = True

    report = {
        "at": datetime.now(KST).isoformat(timespec="seconds"), "today": today.isoformat(), "ok": ok,
        "applied": applied, "page_count": count, "records": len(records), "videos": len(videos),
        "ended": ended, "skipped": log.skipped, "warnings": log.warnings, "errors": log.errors,
        "kakao_button": bool(site.kakao), "out": str(out_dir), "episodes": [x["_url"] for x in site.episodes],
    }
    out_dir.parent.mkdir(parents=True, exist_ok=True)
    (out_dir.parent / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    LOG_DIR.mkdir(exist_ok=True)
    with (LOG_DIR / "build.log").open("a", encoding="utf-8") as handle:
        handle.write("\n".join(log.lines) + "\n\n")
    log.say("끝: " + ("정상" if ok else "검사 실패 — 반영하면 안 됨"))
    return 0 if ok else 2


if __name__ == "__main__":
    sys.exit(main())
