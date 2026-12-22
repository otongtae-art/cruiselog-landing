"""게시된 편(릴스)마다 '크루즈 일정 정리' 페이지 /v/<slug> 와 주제 목록 /topic/<주제> 를 만든다.

서비스 흐름(2026-12-14 대표 지시): 릴스 → 댓글 '크루즈' → DM 링크(/v/<slug>) → 이 페이지
  → 같은 주제 다른 편·비슷한 일정·주제 목록 → 선사 공식 페이지(예약 문의).

- 입력: data/episodes/<slug>.json — 제작 저장소(otongtae-art/cruise-allimi-video)의 그 편 정보 파일에서
  화면에 쓰는 칸만 옮긴 것. 옮기는 일은 sync_episodes.py 가 한다(게시 장부 ledger/posts.json 기준).
- 포맷(정보 파일의 format 칸)마다 틀이 다르다: TOP3 → 순위 카드, 비교 → 표, 꿀팁 → 체크리스트, 한 일정 → 일정표.
- 콘텐츠_기준.md: 없는 칸은 줄을 빼고, "확인해 주세요" 같은 떠넘기는 문장은 쓰지 않는다.
- 주소 규칙(제작 저장소 comment-dm.mjs slugOf 와 같다): /v/ + slug_of(data, data_file).
"""
import hashlib
import html
import json
import math
from urllib.parse import quote
import re
from datetime import date, timedelta
from pathlib import Path

# 화면에 옮겨 오는 칸. 영상 장면(video)·게시 문구(posts)·기획(brief)은 옮기지 않는다.
KEEP = ["id", "kind", "format", "slug", "title", "summary", "status", "checked_at", "scope_note", "sources",
        "line", "ship", "depart_date", "nights", "embark_port", "disembark_port", "sailings", "itinerary",
        "fares", "facts", "allimi", "tip_items", "tip_nights", "krw_basis", "compare", "ship_facts",
        # 안내(guide)·배(ship) 편: 질문·짧은 답·표·배 숫자
        "question", "answer_short", "table", "name_ko", "name_en", "gross_tonnage", "passengers", "length_m", "crew",
        # 이야기 편(2026-12-22): 맨 위 ship 칸 대신 '이 편이 가리키는 배'. 페이지가 그 배의 앞으로 떠나는 일정을 매일 자동으로 붙인다.
        # {"ship": "MSC 벨리시마", "ship_en": "MSC Bellissima", "port": "부산", "date": "2027-02-13", "nights": 4} — port·date·ship_en·nights 는 없어도 된다
        "sail_ref",
        # 2026-12-23 대장: 정보 파일이 딱지를 정하면 사이트·게시글·DM 이 같은 딱지를 쓴다("가격"·"출발"·"처음")
        "alert_kind"]

# 제작 쪽 콘텐츠 기준(콘텐츠_기준.md 4장)과 같은 금지 문장. 하나라도 있으면 그 편 페이지를 만들지 않는다.
BANNED = ["뺐어요", "확인이 안 돼서", "안 적혀 있어서", "예약할 때 확인", "한 번 더 확인", "직접 확인",
          "이것만 확인", "이것도 확인", "다를 수 있어요", "상황에 따라", "참고하세요", "확인해 주세요"]

KIND_WORD = {"cruise_line": "크루즈 회사 공식", "cruise_line_kr_agent": "크루즈 회사가 정한 한국 판매사",
             "port": "항구", "government": "정부 기관"}

# ── 주제(포맷 묶음) ── 제작 저장소 formats/*.json 의 id 기준. 새 포맷이 생기면 여기 한 줄을 더한다
# (모르는 포맷은 kind 가 tip 이면 꿀팁, 아니면 추천 일정으로 들어간다).
TOPICS = [
    {"key": "month", "name": "출발 월별 TOP3", "tag": "TOP3",
     "desc": "같은 달에 떠나는 크루즈 3개를 배·날짜·항구·1인 요금과 함께 골랐어요",
     "formats": ["month-top3"]},
    {"key": "deal", "name": "싼 일정·가격 알림", "tag": "가격",
     "desc": "요금이 내린 일정, 1인 요금이 낮은 순 TOP3, 1박 값이 낮은 일정을 모았어요",
     "formats": ["cheap-top3", "price-drop", "per-day", "same-money", "one-number", "ref-korea-deal"]},
    {"key": "pick", "name": "추천 일정·새 배", "tag": "추천",
     "desc": "배 이름·출발 항구·날짜·요금을 하나씩 짚은 일정이에요",
     "formats": ["pick-alert", "new-ship", "port-map"]},
    {"key": "ship", "name": "배 비교", "tag": "배",
     "desc": "배 크기·승객 수를 숫자로 나란히 놓았어요",
     "formats": ["ship-size"]},
    {"key": "guide", "name": "처음 타는 분께", "tag": "안내",
     "desc": "방 종류, 요금에 들어 있는 것처럼 처음 탈 때 궁금한 것을 쉽게 풀었어요",
     "formats": []},
    {"key": "tip", "name": "꿀팁", "tag": "꿀팁",
     "desc": "팁·짐·입국처럼 타기 전에 알아 둘 숫자를 모았어요",
     "formats": ["tip-cost", "tip-compare", "tip-entry", "tip-checklist", "tip-question", "tip-table",
                 "tip-warning", "first-timer-qa"]},
]
TOPIC_BY_KEY = {t["key"]: t for t in TOPICS}
RANK_FORMATS = {"month-top3", "cheap-top3"}
COMPARE_FORMATS = {"same-money", "ship-size", "tip-compare", "tip-table"}

# 지역: 쓰기 엔진이 정한 auto.region 이 먼저. 없으면 항구 이름으로 정한다.
REGION_PORTS = {
    "한국": ["부산", "인천", "제주", "속초", "여수"],
    "일본": ["요코하마", "도쿄", "고베", "오사카", "나가사키", "가고시마", "하코다테", "니가타", "후쿠오카", "하카타",
             "오키나와", "나하", "히로시마", "고치", "아오모리", "가나자와", "시미즈", "오타루", "삿포로", "기륭"],
    "중국·대만·홍콩": ["상하이", "톈진", "홍콩", "지룽", "타이베이", "가오슝", "샤먼", "칭다오"],
    "동남아": ["싱가포르", "푸껫", "페낭", "랑카위", "호찌민", "하롱", "나트랑", "마닐라", "코타키나발루", "발리"],
    "지중해": ["바르셀로나", "로마", "치비타베키아", "나폴리", "마르세유", "제노바", "베네치아", "몰타", "아테네",
             "피레우스", "산토리니", "미코노스", "두브로브니크", "리보르노", "라굴레트", "팔마", "이스탄불", "말라가", "알리칸테"],
    "북유럽": ["도버", "사우샘프턴", "코펜하겐", "스톡홀름", "뉘네스함", "헬싱키", "탈린", "오슬로", "베르겐",
             "암스테르담", "로테르담", "킬", "바르네뮌데", "예테보리", "레이캬비크"],
    "알래스카": ["시애틀", "밴쿠버", "주노", "케치칸", "스캐그웨이", "시워드", "앵커리지"],
    "카리브": ["마이애미", "포트로더데일", "갤버스턴", "올랜도", "케이프커내버럴", "나소", "코수멜", "산후안", "탐파",
             "카르타헤나", "산타마르타", "그랜드터크", "아루바", "퀴라소", "보네르", "세인트토머스", "세인트마틴", "바베이도스"],
    "멕시코": ["엔세나다", "카보산루카스", "푸에르토바야르타", "마사틀란", "라파스", "아카풀코", "카탈리나섬"],
    "캐나다·뉴잉글랜드": ["핼리팩스", "세인트존", "시드니(캐나다", "퀘벡", "샬럿타운", "바하버", "포틀랜드", "보스턴", "버뮤다"],
    "대서양 유럽": ["라코루냐", "비고", "르아브르", "레이숑이스", "빌바오", "리스본", "푼샬", "폰타델가다", "Tenerife", "테네리페",
                "르베르동", "제브뤼허", "글래스고", "벨파스트", "링애스키디", "카디스"],
}
LINE_NAME = {"carnival": "카니발 크루즈", "msc": "MSC 크루즈", "princess": "프린세스 크루즈",
             "royal": "로얄캐리비안", "royal-caribbean": "로얄캐리비안", "silversea": "실버시", "costa": "코스타 크루즈",
             "ncl": "노르웨이지안 크루즈", "celebrity": "셀러브리티 크루즈", "holland": "홀랜드 아메리카"}


def slug_of(data, data_file=""):
    """페이지 주소 꼬리. 숫자만이면 /v/번호(예전 영상 자료 번호)와 겹치므로 앞에 e- 를 붙인다."""
    raw = str(data.get("slug") or Path(str(data_file)).stem or data.get("id") or "")
    slug = re.sub(r"[^a-z0-9-]+", "-", raw.lower()).strip("-")
    return ("e-" + slug) if slug.isdigit() else slug


def trim(data, data_file, page_url):
    out = {k: data[k] for k in KEEP if k in data}
    auto = data.get("auto") or {}
    out["_auto"] = {k: auto[k] for k in ("region", "line") if auto.get(k)}
    out["_from"] = {"data_file": data_file, "page_url": page_url}
    return out


def e(text):
    return html.escape(str(text), quote=True)


# 방 종류는 영상과 같은 쉬운 말로(2026-12-17 대장: interior 를 '인테리어'로 옮기지 않는다. 인사이드=안쪽 방)
ROOM_WORDS = [("인테리어(창 없는 방)", "창 없는 방"), ("인테리어", "안쪽 방")]


def plain(text):
    text = str(text).replace("[", "").replace("]", "")
    for a, b in ROOM_WORDS:
        text = text.replace(a, b)
    return text


def wrap(text):
    """keep-all 줄바꿈에서 '·' 가 줄 맨 앞으로 내려가지 않게, '·' 뒤에서만 끊기도록 표시한다."""
    return e(plain(text)).replace("·", "\u2060·<wbr>").replace(":", ":<wbr>")


def d(value):
    try:
        y, m, dd = (int(x) for x in str(value)[:10].split("-"))
        return date(y, m, dd)
    except (ValueError, TypeError):
        return None


def fmt(value):
    x = d(value)
    return x.strftime("%Y.%m.%d") if x else ""


def usd(amount, currency):
    n = float(amount)
    text = f"{n:,.0f}" if n == int(n) else f"{n:,.2f}"
    return f"US${text}" if currency == "USD" else f"{text} {currency}"


def rate(x):
    return f"{float(x):,.2f}".rstrip("0").rstrip(".")


def won(amount):
    return f"약 {round(float(amount) / 10000):,}만 원"


def won_fine(amount):
    """'약 12만 5천 원'(천 원 단위). 하룻밤 환산처럼 작은 돈에 쓴다."""
    x = int(round(float(amount) / 1000.0)) * 1000
    man, cheon = x // 10000, (x % 10000) // 1000
    if not man:
        return f"약 {cheon}천 원"
    return f"약 {man:,}만" + (f" {cheon}천" if cheon else "") + " 원"


def usd_rate(f):
    krw = (f or {}).get("krw_approx") or {}
    return float(krw["rate"]) if krw.get("rate") and (f.get("currency") or "USD") == "USD" else None


def tip_per_day(data):
    """facts 에서 '1인 1일(하루·1박) US$N' 팁을 찾는다. 없으면 None."""
    for f in data.get("facts") or []:
        label, text = plain(f.get("label", "")), plain(f.get("text", ""))
        if "팁" not in label + (f.get("id") or ""):
            continue
        m = re.search(r"US\$\s?(\d+(?:\.\d+)?)", text)
        if m and re.search(r"1일|하루|1박", text + label) and not re.search(r"\d+박\s*\(?1인|둘|차이", label):
            return float(m.group(1))
    return None


# ── 편 하나의 분류 ────────────────────────────────────────────────────
def topic_of(data):
    fmt_id = data.get("format") or ""
    for t in TOPICS:
        if fmt_id in t["formats"]:
            return t
    kind = data.get("kind")
    if kind == "tip" or fmt_id.startswith("tip-"):
        return TOPIC_BY_KEY["tip"]
    if kind in ("guide", "line"):
        return TOPIC_BY_KEY["guide"]
    if kind == "ship":
        return TOPIC_BY_KEY["ship"]
    return TOPIC_BY_KEY["pick"]


def sailings_of(data):
    # 이야기 편(sail_ref 있음)의 sailings 는 제작 쪽 캡션 카드용 출발일 하나다. 사이트는 그 칸을 일정으로 쓰지 않고
    # sail_ref 로 그 배의 일정 전체를 붙인다(편 페이지 모양·알림 딱지·일정 목록이 '이야기 편'으로 같게 나오도록).
    if data.get("sail_ref") and not priced(data):
        return []
    if data.get("sailings"):
        return data["sailings"]
    if data.get("ship") and data.get("depart_date"):
        base = {k: data.get(k) for k in ("line", "ship", "depart_date", "nights", "embark_port", "disembark_port")}
        base["src"] = (data.get("fares") or [{}])[0].get("source")
        return [base]
    return []


def template_of(data):
    fmt_id = data.get("format") or ""
    if fmt_id in COMPARE_FORMATS:
        return "compare"
    if topic_of(data)["key"] == "tip":
        return "tips"
    if fmt_id in RANK_FORMATS:
        return "rank"
    if len(sailings_of(data)) >= 2:
        return "multi"
    if not sailings_of(data):
        return "info"      # 안내·배 편: 짧은 답·표·숫자
    return "single"


def ports_of(data):
    out = []
    for s in sailings_of(data):
        for p in [s.get("embark_port"), s.get("disembark_port"), *(s.get("route") or [])]:
            if p and p not in out and p != "바다 위":
                out.append(p)
    return out


def region_of(data):
    auto = (data.get("_auto") or {}).get("region")
    if auto and auto != "꿀팁":
        return auto
    ports = " ".join(ports_of(data))
    best, hits = "", 0
    for region, names in REGION_PORTS.items():
        n = sum(1 for x in names if x in ports)
        if n > hits:
            best, hits = region, n
    return best


def lines_of(data):
    out = []
    for s in sailings_of(data):
        x = s.get("line") or data.get("line")
        if x and x not in out:
            out.append(x)
    if not out:
        x = data.get("line") or (data.get("_auto") or {}).get("line")
        if x:
            out.append(LINE_NAME.get(str(x).lower(), x))
    return out


def months_of(data):
    out = []
    for s in sailings_of(data):
        x = d(s.get("depart_date"))
        if x and x.strftime("%Y-%m") not in out:
            out.append(x.strftime("%Y-%m"))
    return sorted(out)


def month_label(ym):
    y, m = ym.split("-")
    return f"{y}년 {int(m)}월"


def priced(data):
    return [f for f in data.get("fares") or [] if f.get("amount") not in (None, "")]


def cheapest(data):
    fares = priced(data)
    return min(fares, key=lambda f: float(f["amount"])) if fares else None


def ship_names(data):
    out = []
    for s in sailings_of(data):
        if s.get("ship") and s["ship"] not in out:
            out.append(s["ship"])
    return out


def load_episodes(folder, log):
    items = []
    for path in sorted(Path(folder).glob("*.json")):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (ValueError, OSError) as error:
            log.skip(f"episodes/{path.name}", [f"파일을 읽을 수 없음: {error}"])
            continue
        problems = []
        if not data.get("title"):
            problems.append("제목 없음")
        if not data.get("sources"):
            problems.append("출처 없음")
        if not d(data.get("checked_at")):
            problems.append("확인일 없음")
        if not (sailings_of(data) or (data.get("allimi") or {}).get("rows") or data.get("tip_items")
                or data.get("facts") or (data.get("table") or {}).get("rows")):
            problems.append("배·일정·항목이 하나도 없음")
        if problems:
            log.skip(f"episodes/{path.name}", problems)
            continue
        data["_slug"] = path.stem
        data["_url"] = f"/v/{path.stem}"
        data["_topic"] = topic_of(data)
        data["_region"] = region_of(data)
        data["_lines"] = lines_of(data)
        data["_months"] = months_of(data)
        data["_ports"] = ports_of(data)
        items.append(data)
    # 최근 게시가 위로
    items.sort(key=lambda x: ((x.get("_from") or {}).get("posted_at") or x.get("checked_at") or ""), reverse=True)
    return items


# ── 목록 카드(첫 화면·주제 목록·편 아래 '같은 주제 다른 편') ──────────
ARROW_OUT = ('<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8" '
             'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>')
CHEVRON = ('<svg class="eb-go" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">'
           '<path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>')


ALERT_KINDS = {"price": "가격", "go": "출발", "new": "처음"}


# 정보 파일의 alert_kind 값 → 사이트 딱지(한국어 그대로 오거나 영어 키로 와도 받는다). 그 밖의 값은 무시하고 자료 규칙으로.
ALERT_FIXED = {"가격": "price", "출발": "go", "처음": "new", "price": "price", "go": "go", "new": "new"}


def alert_kind(data):
    """알림 종류는 자료로 정한다: 가격 주제(요금 내림·싼 순 등) → 가격, 배·출발일이 있는 편 → 출발, 나머지(방 종류·팁·배 숫자) → 처음."""
    fixed = ALERT_FIXED.get(str(data.get("alert_kind") or "").strip())
    if fixed:
        return fixed
    if data["_topic"]["key"] == "deal":
        return "price"
    return "go" if sailings_of(data) else "new"


def alert_counts(items):
    """머리 한 줄: 종류별 알림 수(자료로 셈). 예: 가격 6 · 출발 3 · 처음 7"""
    n = {k: 0 for k in ALERT_KINDS}
    for x in items:
        n[alert_kind(x)] += 1
    return "".join(f'<span class="ak k-{k}">{v} {n[k]}</span>' for k, v in ALERT_KINDS.items() if n[k]) or ""


def posted_day(data):
    return d(str((data.get("_from") or {}).get("posted_at") or data.get("checked_at") or "")[:10])


def ago(day, today):
    if not day or not today:
        return ""
    n = (today - day).days
    return "오늘" if n <= 0 else "어제" if n == 1 else f"{n}일 전" if n < 7 else f"{day.month}월 {day.day}일"


def card(data, today=None, fx=None):
    """목록 한 줄(출발 안내판, 2026-12-19): 왼쪽 출발일 → 가운데 제목·배·조건 → 오른쪽 1인 요금.
    같은 카드를 줄세우지 않고, 공항 출발 안내판처럼 날짜 기준선에 맞춰 읽게 한다."""
    sails = sailings_of(data)
    days = sorted(z for z in (d(s.get("depart_date")) for s in sails) if z)
    first = days[0] if days else None
    nights = sorted({s.get("nights") for s in sails if s.get("nights")})
    night_txt = (f"{nights[0]}박" if len(nights) == 1 else f"{nights[0]}~{nights[-1]}박") if nights else ""
    if first:
        tail = f" · 외 {len(days) - 1}개" if len(days) > 1 else (f" · {night_txt}" if night_txt else "")
        when = f'<span class="eb-when"><b>{first.month}.{first.day}</b><small>{first.year}{tail}</small></span>'
    else:
        when = f'<span class="eb-when eb-when-tag"><b>{e(data["_topic"]["tag"])}</b></span>'
    ships = " · ".join(ship_names(data)) or " · ".join(data["_lines"])
    meta = [ships] if ships else []
    if len(sails) > 1:
        meta.append(f"일정 {len(sails)}개")
    if data["_region"]:
        meta.append(data["_region"])
    fare = cheapest(data)
    if fare:
        right = f'<span class="eb-price"><span class="eb-amt">{money_krw(fare, fx) if fx else money_short(fare)}</span><small>{e(fare.get("per") or "1인")}{" · 가장 싼 일정" if len(sails) > 1 else ""}</small></span>'
        cond = f'<small class="eb-cond">{cond_html(fare_cond(fare, False))}</small>'
    else:
        rows = (data.get("allimi") or {}).get("rows") or []
        r = rows[0] if rows else None
        right = (f'<span class="eb-fact">{e(plain(r.get("v", "")))}<small>{e(plain(r.get("k", "")))}</small></span>' if r else "")
        cond = ""
    attrs = (f' data-topic="{e(data["_topic"]["key"])}" data-region="{e(data["_region"])}"'
             f' data-line="{e("|".join(data["_lines"]))}" data-month="{e("|".join(data["_months"]))}"')
    ph = next((ship_img(n, small=True) for n in ship_names(data) if ship_photo(n)), "")
    photo = f'<span class="eb-ph">{ph}</span>' if ph else f'<span class="eb-ph eb-ph-none" aria-hidden="true">{SHIP_ICON}</span>'
    cls = ""
    if today and not ph:
        # 알림함: 사진이 없으면 빈 상자를 두지 않는다. 출발일이 없으면 주제 꼬리표도 빼고(딱지와 겹침) 글과 큰 숫자만.
        photo, cls = "", " no-ph"
        if not first:
            when, cls = "", " no-ph no-when"
            right = right.replace('class="eb-fact"', f'class="eb-fact k-t-{alert_kind(data)}"')
    return (f'<li class="ep-card{cls}"{attrs}><a href="{data["_url"]}">{photo}{when}'
            f'<span class="eb-main">'
            + (f'<span class="eb-k"><i class="k-{alert_kind(data)}">{ALERT_KINDS[alert_kind(data)]}</i>'
               f'<time datetime="{posted_day(data)}">{ago(posted_day(data), today)}</time></span>' if today else "")
            + f'<b class="eb-title">{wrap(data["title"])}</b>'
            + (f'<small class="eb-meta">{e(" · ".join(meta))}</small>' if meta else "")
            + cond + f"</span>{right}{CHEVRON}</a></li>")


def cards(items, today=None, fx=None):
    return f'<ul class="ep-cards ep-board{" ep-inbox" if today else ""}">' + "".join(card(x, today, fx) for x in items) + "</ul>"


def chips(site, current=""):
    used = {x["_topic"]["key"] for x in site.episodes}
    links = [("/v", "전체")] + [(f"/topic/{t['key']}", t["name"]) for t in TOPICS if t["key"] in used]
    mark = ' aria-current="page"'
    return ('<ul class="ep-chips">' + "".join(
        f'<li><a href="{h}"{mark if h == current else ""}>{e(n)}</a></li>' for h, n in links) + "</ul>")


FILTER_JS = (
    "<script>document.addEventListener('DOMContentLoaded',function(){var f=document.querySelector('[data-ep-filter]');if(!f)return;"
    "var cards=[].slice.call(document.querySelectorAll('.ep-card')),out=f.querySelector('[data-ep-count]');"
    "function go(){var v={};[].forEach.call(f.querySelectorAll('select'),function(s){v[s.name]=s.value});var n=0;"
    "cards.forEach(function(c){var ok=Object.keys(v).every(function(k){return !v[k]||(c.getAttribute('data-'+k)||'').split('|').indexOf(v[k])>-1});"
    "c.hidden=!ok;if(ok)n++});out.textContent=n+'개'}"
    "f.addEventListener('change',go);go()})</script>"
)


def filter_box(items, with_topic=False):
    def options(name, label, values, show=lambda x: x):
        if len(values) < 2:
            return ""
        opts = "".join(f'<option value="{e(v)}">{e(show(v))}</option>' for v in values)
        return f'<label>{label}<select name="{name}"><option value="">전체</option>{opts}</select></label>'
    topics = [t["key"] for t in TOPICS if any(x["_topic"]["key"] == t["key"] for x in items)]
    regions = sorted({x["_region"] for x in items if x["_region"]})
    lines_ = sorted({ln for x in items for ln in x["_lines"]})
    months = sorted({m for x in items for m in x["_months"]})
    parts = (options("topic", "주제", topics, lambda k: TOPIC_BY_KEY[k]["name"]) if with_topic else "")
    parts += options("region", "지역", regions) + options("line", "선사", lines_) + options("month", "출발 월", months, month_label)
    if not parts:
        return ""
    return (f'<div class="ep-filter" data-ep-filter>{parts}<p class="ep-count">보이는 편 <b data-ep-count>{len(items)}개</b></p></div>'
            + FILTER_JS)


# ── 편 페이지 ─────────────────────────────────────────────────────────
def kspan(a, b):
    """'12월 21일' / '12월 21~22일' / '12월 30일~1월 2일'."""
    x, y = d(a), d(b)
    if not x or not y or x == y:
        return kdate(a)
    return f"{x.month}월 {x.day}~{y.day}일" if (x.year, x.month) == (y.year, y.month) else f"{kdate(a)}~{kdate(b)}"


def kdate(value):
    """'12월 16일' (확인일 표시용, 근거 이름 없이 날짜만)."""
    x = d(value)
    return f"{x.month}월 {x.day}일" if x else ""


def money_krw(f, fx):
    """알림함 가격: 원화 만원 단위(환율은 빌드 때 받은 값). 달러가 아니면 원래 모양."""
    cur = f.get("currency", "USD")
    if cur == "KRW":
        n = float(f["amount"])
    elif cur == "USD" and fx:
        n = float(f["amount"]) * fx
    else:
        return money_short(f)
    m = n / 10000
    s = f"{round(m):,}" if m >= 100 else f"{round(m, 1):g}"
    return f"{s}만원" + ("<i>~</i>" if f.get("price_kind") == "from" else "")


def money_short(f):
    """탑승권 가격: $369~ (영상과 같은 모양)."""
    n = float(f["amount"])
    text = f"{n:,.0f}" if n == int(n) else f"{n:,.2f}"
    cur = f.get("currency", "USD")
    head = "$" if cur == "USD" else ""
    tail = "" if cur == "USD" else f" {cur}"
    return f"{head}{text}{tail}" + ("<i>~</i>" if f.get("price_kind") == "from" else "")


def fare_cond(f, cabin=True):
    """요금 조건(광고 규정상 필요한 조건만): 2인 1실 · 객실 · 세금·팁 포함/별도."""
    tax, tip = bool(f.get("tax_included")), bool(f.get("tip_included"))
    if tax == tip:
        money = "세금·팁 포함" if tax else "세금·팁 별도"
    else:
        money = ("세금 포함" if tax else "세금 별도") + " · " + ("팁 포함" if tip else "팁 별도")
    bits = [f.get("occupancy") and f"{f['occupancy']} 기준", cabin and cabin_ko(f.get("cabin")), money]
    return " · ".join(plain(b) for b in bits if b)


def cabin_ko(c):
    """'최저가 선실(등급 미표기)'처럼 과장으로 읽히는 객실 표기를 쉬운 말로."""
    if not c:
        return c
    if "최저가" in c or "등급 미표기" in c:
        return "가장 싼 방 기준"
    c = plain(c)
    return c if c.endswith("기준") or c.endswith(")") else c + " 기준" if c == "창 없는 방" else c


def cond_html(text):
    """조건 묶음(' · ' 단위)마다 줄이 안 끊기게 감싼다: '세금·' / '팁 별도'로 갈라지지 않게."""
    return " · ".join(f'<span class="nw">{e(x)}</span>' for x in text.split(" · "))


def promo_line(f):
    """혜택은 확인한 날짜를 같이 낸다. 날짜가 없으면 혜택 줄을 내지 않는다(끝났을 수 있으니)."""
    when = kdate(f.get("promo_checked_at") or "")
    if not (f.get("promo") and when):
        return ""
    return f'<p class="ps-promo">혜택 · {e(plain(f["promo"]))} <span class="nw">({e(when)} 확인)</span></p>'


def won_text(f):
    krw = (f or {}).get("krw_approx") or {}
    if not (krw.get("amount") and krw.get("rate")):
        return ""
    return (f'{e(won(krw["amount"]))}<small class="ps-rate">1달러 {e(rate(krw["rate"]))}원 · '
            f'{e(kdate(krw.get("rate_date")))} 환율</small>')


def no_basis(text):
    """'로얄캐리비안 공식 안내 기준 ' 같은 근거 표기를 문장에서 뗀다."""
    return re.sub(r"\S+\s+공식\s+(안내|홈페이지|페이지)\s*(기준|에서|은|는)?\s*", "", plain(text)).strip()


def strip_src(text):
    """꿀팁 줄의 '2026.12.10 카니발 공식' 같은 근거 꼬리를 뗀다(사이트는 스스로 정리한 정보처럼 보인다)."""
    text = no_basis(text)
    if re.match(r"^\d{4}[.-]\d{1,2}[.-]\d{1,2}", text.strip()):
        return ""
    text = re.sub(r"\s*\(?(\d{4}[.-]\d{1,2}[.-]\d{1,2})[^()]*(공식|기준|은행|확인)[^()]*\)?\s*$", "", text)
    return text.strip(" ·,")


class Page:
    """편 페이지(2026-12-16 대표 "출처 적지 말고, 더 예쁘게"): 영상과 같은 탑승권·알림 카드.
    남청 띠 위에 알림 카드(제목) → 크림색 탑승권(어떤 배·언제·어디서·얼마) → 일정 → 예약 문의 → 숫자 → 다른 편.
    출처·근거 이름은 화면에 내지 않는다(데이터에는 남아 있다). 확인일은 'N월 N일 확인'만."""

    def __init__(self, site, data):
        self.site, self.data = site, data
        self.src = {s.get("id"): s for s in data.get("sources") or []}
        self.template = template_of(data)
        self.sails = sailings_of(data)

    def fare_for(self, s, count):
        for f in priced(self.data):
            if f.get("source") == s.get("src") and (not f.get("valid_for") or f["valid_for"] == s.get("depart_date")):
                return f
        fares = priced(self.data)
        return fares[0] if count == 1 and fares else None

    @staticmethod
    def when(s):
        start = d(s.get("depart_date"))
        nights = s.get("nights")
        end = d(s.get("arrive_date")) or (start + timedelta(days=int(nights)) if start and nights else None)
        if not start:
            return ""
        return f"{start.year}.{start.month}.{start.day}" + (f" → {end.month}.{end.day}" if end else "")

    @staticmethod
    def day1(s):
        x = d(s.get("depart_date"))
        return f"{x.year}.{x.month}.{x.day}" if x else ""

    @staticmethod
    def stops(s):
        ends = {s.get("embark_port"), s.get("disembark_port")}
        out = []
        for p in s.get("route") or []:
            if p not in ends and p not in out and p != "바다 위":
                out.append(p)
        return out

    def book_url(self, s):
        return (self.src.get(s.get("src")) or {}).get("url")

    def book_btn(self, s, ghost=False):
        url = self.book_url(s)
        if not url:
            return ""
        return (f'<a class="ep-btn{" ghost" if ghost else ""}" href="{e(url)}" target="_blank" rel="noopener noreferrer" '
                f'data-track="ep_book_click"><span class="ep-btn-t">예약 문의하기{ARROW_OUT}</span><small>크루즈 회사 예약 페이지로 이동해요</small></a>')

    # ── 맨 위: 알림 카드 + 탑승권 ──
    def notice(self):
        data = self.data
        sub = f'<p class="nt-s">{wrap(no_basis(data["summary"]))}</p>' if data.get("summary") else ""
        return ('<div class="nt"><span class="nt-ic" aria-hidden="true">알</span><div class="nt-b">'
                f'<p class="nt-app">크루즈알리미<span>{kdate(data["checked_at"])} 확인</span></p>'
                f'<h1 class="nt-t">{wrap(data["title"])}</h1>{sub}</div></div>')

    def pass_single(self, s):
        f = self.fare_for(s, 1)
        stops = self.stops(s)
        a, b = s.get("embark_port") or "", s.get("disembark_port") or ""
        route = [("출발", a)] + [("들름", p) for p in stops[:2]]
        if b and b != a:
            route.append(("도착", b))
        more = f'<span class="ps-more">+{len(stops) - 2}곳</span>' if len(stops) > 2 else ""
        # 화살표는 다음 칸 안에 넣어 줄이 바뀌어도 줄 끝에 화살표만 남지 않게 한다
        legs = "".join(
            f'<div><small>{k}</small><b>{"" if i == 0 else "<span class=ar aria-hidden=true>→</span>"}{wrap(v)}</b></div>'
            for i, (k, v) in enumerate(x for x in route if x[1])) + more
        back = f"{b} 도착" if b else ""
        row = [("출발일", self.day1(s)), ("박", f"{s['nights']}박" if s.get("nights") else ""),
               ("돌아오는 곳" if a == b else "내리는 곳", back)]
        dl = "".join(f"<div><dt>{k}</dt><dd>{e(v)}</dd></div>" for k, v in row if v)
        stub = ""
        if f:
            wt = won_text(f)
            stub = (f'<div class="ps-stub"><p class="ps-lb">{e(f.get("per") or "1인")} 요금</p>'
                    f'<p class="ps-price">{money_short(f)}</p>'
                    + (f'<p class="ps-won">{wt}</p>' if wt else "")
                    + self.night_line(f, s)
                    + f'<p class="ps-cond">{cond_html(fare_cond(f))}</p>'
                    + promo_line(f) + "</div>")
        return ('<article class="ps" aria-label="탑승권 요약">'
                f'<p class="ps-head"><span>SHIP</span><b>{e(s.get("ship", ""))}</b><em>BOARDING PASS</em></p>'
                f'<div class="ps-route">{legs}</div><dl class="ps-row">{dl}</dl>'
                + ('<div class="ps-cut" aria-hidden="true"></div>' + stub if stub else "") + "</article>")

    @staticmethod
    def night_line(f, s):
        rate, n = usd_rate(f), s.get("nights")
        if not (rate and n):
            return ""
        return f'<p class="ps-night">하룻밤 {won_fine(float(f["amount"]) * rate / int(n))}<small>1인 요금 ÷ {int(n)}박</small></p>'

    def extra_money(self, s):
        """붙는 돈: 팁(하루·1인)과 세금·항구 이용료 포함 여부, 합계 예상. 데이터에 있을 때만."""
        f = self.fare_for(s, 1)
        if not f:
            return ""
        rate, n, tip = usd_rate(f), s.get("nights"), tip_per_day(self.data)
        rows = []
        if tip and not f.get("tip_included"):
            tip_sum = tip * int(n) if n else None
            rows.append(("팁", f"1인 하루 US${tip:g}" + (f" × {int(n)}박 = US${tip_sum:,.0f}" if tip_sum else ""),
                         won(tip_sum * rate) if (tip_sum and rate) else ""))
        elif f.get("tip_included"):
            rows.append(("팁", "요금에 포함", ""))
        if "tax_included" in f:
            rows.append(("세금·항구 이용료", "요금에 포함" if f.get("tax_included") else "요금과 따로", ""))
        if not rows:
            return ""
        total = ""
        if tip and not f.get("tip_included") and n and rate:
            usd = float(f["amount"]) + tip * int(n)
            note = "요금 + 팁" + ("" if f.get("tax_included") else ", 세금·항구 이용료 빼고")
            total = (f'<div class="xm-total"><span>1인 합계 예상</span><b>{won(usd * rate)}</b>'
                     f'<small>US${usd:,.0f} · {note}</small></div>')
        li = "".join(f'<li><span>{k}</span><b>{e(v)}</b>' + (f"<small>{e(w)}</small>" if w else "") + "</li>"
                     for k, v, w in rows)
        return f'<section class="ep-sec xm"><h2>붙는 돈</h2><ul>{li}</ul>{total}</section>'

    def ref_sailings(self, limit=6, story=False):
        """sail_ref 가 가리키는 배의 앞으로 떠나는 일정(사이트가 매일 갱신하는 일정 자료에서). 지난 날짜·요금 없는 줄은 없다.
        대본의 날짜(sail_ref.date)가 있으면 그 일정을 맨 위에. 일정이 하나도 없으면 칸을 통째로 뺀다."""
        ref = self.data.get("sail_ref") or {}
        names = {str(ref.get(k) or "").strip().lower() for k in ("ship", "ship_en")} - {""}
        if not names:
            return ""
        # 영어 이름으로 적혀 와도 찾도록: 일정 목록의 ship_en → 한국어 이름(대소문자 무시)
        alias = getattr(self.site, "_ship_alias", None)
        if alias is None:
            alias = self.site._ship_alias = {str(s.get("ship_en")).strip().lower(): str(s.get("ship")).strip().lower()
                                             for s in getattr(self.site, "extra_sailings", []) if s.get("ship_en") and s.get("ship")}
        names |= {alias[n] for n in list(names) if n in alias}
        port = str(ref.get("port") or "").strip()
        port = PORT_ALIAS.get(port, port)     # 대본·정보 파일이 도시 이름으로 적어도 일정 자료의 항구 이름으로
        rows = getattr(self.site, "_rows", None)
        if rows is None:
            rows = self.site._rows = all_sailings(self.site)
        mine = [r for r in rows if str(r["ship"]).strip().lower() in names and (not port or port in r["port"])
                and r["date"] >= f"{self.site.today:%Y-%m-%d}" and r.get("fares")]
        if not mine:
            return ""
        pin = str(ref.get("date") or "")[:10]
        # 같은 날 같은 배가 여러 개면(크루즈투어 등) 하나만 맨 위에: sail_ref.nights 가 있으면 그 박수, 없으면 가장 짧은 것(순수 크루즈)
        same = [r["nights"] for r in mine if r["date"] == pin]
        try:
            pin_n = int(ref.get("nights")) if ref.get("nights") not in (None, "") else (min(same) if same else None)
        except (TypeError, ValueError):
            pin_n = min(same) if same else None
        if pin_n not in same:
            pin_n = min(same) if same else None
        is_pin = lambda r: r["date"] == pin and r["nights"] == pin_n
        mine.sort(key=lambda r: (not is_pin(r), r["date"], r["nights"], r["fares"][0]["amt"]))
        ship = mine[0]["ship"]
        shown_port = mine[0]["port"] if port else ""
        items, checked = [], set()
        for r in mine[:limit]:
            day = d(r["date"])
            sel = [x for x in r.get("sel") or [] if x.get("krw") and not x.get("pkg")]
            best = min(sel, key=lambda x: x["krw"]) if sel else None
            href = (best or {}).get("u") or r.get("url") or f"/find?ship={quote(ship)}&sort=date"
            ext = href.startswith("http") and "cruise-allimi" not in href
            # 요금은 원화 크게, 달러는 작게(첫 화면과 같은 규칙), 확인일은 아래 한 줄
            amount, cond, at = row_price(r)
            checked.add(at)
            price = f'<span class="rs-p"><b>{amount}</b><small>{e(cond.split(" · ")[0])}</small></span>'
            pin_cls = ' class="is-pin"' if is_pin(r) else ""
            items.append(
                f'<li{pin_cls}><a href="{e(href)}"'
                + (' target="_blank" rel="noopener noreferrer"' if ext else "") + ">"
                f'<span class="rs-d"><b>{day.month}.{day.day}</b><small>{WEEK[day.weekday()]}</small></span>'
                f'<span class="rs-m"><b>{e(r["port"])} 출발 · {r["nights"]}박</b>'
                f'<small>{e(" · ".join(dict.fromkeys(r.get("route") or []))[:60])}</small></span>{price}{CHEVRON}</a></li>')
        more = (f'<a class="ep-btn ghost" href="/find?ship={quote(ship)}' + (f'&port={quote(port)}' if port else "")
                + f'&sort=date">{len(mine)}개 일정 모두 보기</a>' if len(mine) > limit else "")
        head = f'{e(shown_port) + " 출발 " if shown_port else ""}{e(ship)} 일정'
        days = sorted(c for c in checked if c)
        note = f'<p class="rs-note">요금 {kspan(days[0], days[-1])} 확인 · 1인 최저가</p>' if days else ""
        head = f"출발 알림: {head}" if story else head
        return f'<section class="ep-sec rs"><h2>{head}</h2><ol class="rs-list">{"".join(items)}</ol>{note}{more}</section>'

    def other_sailings(self, s):
        """같은 달·같은 항구에서 떠나는 다른 일정(다른 편)을 2~3개. 없으면 비운다."""
        me = self.data
        start = d(s.get("depart_date"))
        port = s.get("embark_port")
        key = (s.get("ship"), s.get("depart_date"))
        picks = []
        for x in self.site.episodes:
            if x is me or not priced(x):
                continue
            for o in sailings_of(x):
                od = d(o.get("depart_date"))
                if (o.get("ship"), o.get("depart_date")) == key or not od:
                    continue
                if (start and (od.year, od.month) == (start.year, start.month)) or (port and o.get("embark_port") == port):
                    picks.append(x)
                    break
        if not picks:
            return ""
        return f'<section class="ep-sec"><h2>같은 달·같은 항구 다른 일정</h2>{cards(picks[:3])}</section>'

    def pass_list(self):
        sails, rank = self.sails, self.template == "rank"
        items = []
        for i, s in enumerate(sails, 1):
            f = self.fare_for(s, len(sails))
            items.append(
                f'<li><a href="#s{i}"><span class="ps-no">{f"{i}위" if rank else i}</span>'
                f'<span class="ps-li"><b>{e(s.get("ship", ""))}</b>'
                f'<span>{e(self.day1(s))} · {e(s.get("embark_port", ""))} 출발 · {e(s.get("nights", ""))}박</span></span>'
                + (f'<span class="ps-lp">{money_short(f)}</span>' if f else "") + "</a></li>")
        f0 = self.fare_for(sails[0], len(sails))
        cond = f'<div class="ps-cut" aria-hidden="true"></div><p class="ps-cond">1인 요금 · {cond_html(fare_cond(f0, False))}</p>' if f0 else ""
        head = "TOP3" if rank else f"일정 {len(sails)}개"
        return (f'<article class="ps" aria-label="탑승권 요약"><p class="ps-head"><span>{head}</span>'
                f'<b>{e(self.data["_topic"]["name"])}</b><em>BOARDING PASS</em></p>'
                f'<ol class="ps-list">{"".join(items)}</ol>{cond}</article>')

    def info_rows(self):
        tb = self.data.get("table") or {}
        if tb.get("rows"):
            return [(plain(r[0]), " · ".join(plain(x) for x in r[1:] if x)) for r in tb["rows"] if r]
        rows = (self.data.get("allimi") or {}).get("rows") or []
        if rows:
            return [(plain(r.get("k", "")), plain(r.get("v", ""))) for r in rows]
        return [(plain(f.get("label", "")), plain(f.get("text", ""))) for f in [f for f in self.data.get("facts") or []
                 # 이야기 편의 끝 출발 알림은 다른 배일 수 있다: 이야기 사실에 섞지 않고 아래 "출발 알림" 칸에만
                 if not (self.data.get("sail_ref") and plain(f.get("label", "")) == "출발")][:5]
                if f.get("label") and f.get("text")]

    def pass_info(self):
        data = self.data
        top = ""
        if data.get("answer_short"):
            q = f'<p class="ps-q">{wrap(data["question"])}</p>' if data.get("question") else ""
            top = f'{q}<p class="ps-answer">{wrap(data["answer_short"])}</p><div class="ps-cut" aria-hidden="true"></div>'
        rows = "".join(f"<li><span>{wrap(k)}</span><b>{wrap(v)}</b></li>" for k, v in self.info_rows())
        kicker = data.get("name_en") or data["_topic"]["name"]
        return (f'<article class="ps" aria-label="요약"><p class="ps-head"><span>{e(data["_topic"]["tag"])}</span>'
                f'<b>{e(kicker)}</b><em>CRUISE ALLIMI</em></p>{top}<ul class="ps-kv">{rows}</ul></article>')

    METRICS = (("길이", "길이"), ("크기", "톤수"), ("승객", "승객"))

    def ship_pair(self):
        """비교 편: facts 의 'A 길이 / A 승객 / A 크기'와 '길이(두 배 같음)'로 두 배를 나란히 놓을 표를 만든다."""
        per, shared = {}, {}
        for f in self.data.get("facts") or []:
            label, text = plain(f.get("label", "")), plain(f.get("text", ""))
            for key, name in self.METRICS:
                m = re.match(rf"^(.+?) {key}$", label)
                if m and "줄" not in label:
                    per.setdefault(m.group(1), {})[name] = text
                elif re.match(rf"^(배 )?{key}\(두 배 같음\)$", label):
                    shared[name] = text
        title = plain(self.data.get("title", ""))
        ships = sorted(per, key=lambda s: (title.find(s) if s in title else 999))
        if len(ships) != 2:
            return None
        rows = []
        for _, name in self.METRICS:
            vals = [per[s].get(name) or shared.get(name) for s in ships]
            if all(vals):
                rows.append((name, vals, name in shared and not any(per[s].get(name) for s in ships)))
        return (ships, rows) if len(rows) >= 2 else None

    def pass_compare(self, pair):
        ships, rows = pair
        sails = {s.get("ship"): s for s in self.sails}
        head = "".join(f'<th scope="col">{wrap(s)}</th>' for s in ships)
        body = []
        for name, vals, same in rows:
            if same:
                body.append(f'<tr><th scope="row">{name}</th><td colspan="2" class="pc-same">{e(vals[0])}<small>두 배 같음</small></td></tr>')
            else:
                body.append(f'<tr><th scope="row">{name}</th>' + "".join(f"<td>{e(v)}</td>" for v in vals) + "</tr>")
        if all(s in sails for s in ships):
            body.append('<tr><th scope="row">출발</th>' + "".join(
                f'<td class="pc-sm">{e(self.day1(sails[s]))}<br>{e(sails[s].get("embark_port", ""))} · {e(sails[s].get("nights", ""))}박</td>'
                for s in ships) + "</tr>")
            fares = [self.fare_for(sails[s], len(self.sails)) for s in ships]
            if all(fares):
                body.append('<tr class="pc-price"><th scope="row">1인</th>' + "".join(f"<td>{money_short(f)}</td>" for f in fares) + "</tr>")
        cond = ""
        f0 = self.fare_for(sails[ships[0]], len(self.sails)) if ships[0] in sails else None
        if f0:
            cond = f'<p class="ps-cond">1인 요금 · {cond_html(fare_cond(f0, False))}</p>'
        ans = ""
        if self.data.get("answer_short"):
            ans = f'<p class="ps-answer">{wrap(self.data["answer_short"])}</p>'
        return ('<article class="ps" aria-label="두 배 비교"><p class="ps-head"><span>VS</span>'
                f'<b>{e(self.data["_topic"]["name"])}</b><em>BOARDING PASS</em></p>'
                f'<table class="pc"><thead><tr><td></td>{head}</tr></thead><tbody>{"".join(body)}</tbody></table>'
                + ('<div class="ps-cut" aria-hidden="true"></div>' + ans + cond if (ans or cond) else "") + "</article>")

    def top(self):
        data = self.data
        pair = self.ship_pair() if (data.get("format") or "").endswith("compare") else None
        if pair:
            card = self.pass_compare(pair)
        elif self.template in ("rank", "multi"):
            card = self.pass_list()
        elif self.template == "single" and self.sails:
            card = self.pass_single(self.sails[0])
        else:
            card = self.pass_info()
        crumb = (f'<a class="ep-crumb" href="/topic/{data["_topic"]["key"]}"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">'
                 f'<path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
                 f'{e(data["_topic"]["name"])}</a>')
        all_names = pair[0] if pair else ship_names(data)
        if not all_names and data.get("ship"):
            all_names = [data["ship"]]
        names = [n for n in all_names if ship_photo(n)]
        if pair or len(all_names) == 2:
            shots = names[:2] if len(names) == 2 else []
        else:
            shots = names[:1] if len(all_names) == 1 else []
        photo = ""
        if shots:
            photo = (f'<div class="ep-photo{" ep-photo-2" if len(shots) == 2 else ""}">'
                     + "".join(f'<figure>{ship_img(n, lazy=False)}<figcaption>{e(n)}</figcaption></figure>' for n in shots) + "</div>")
        return f'<section class="ep-top"><div class="ep-wrap">{crumb}{self.notice()}{photo}{card}</div></section>'

    # ── 아래 ──
    def days(self):
        rows = []
        for r in self.data.get("itinerary") or []:
            x = d(r.get("date"))
            port = r.get("port", "")
            times = " · ".join(t for t in (r.get("arrive") and f"{r['arrive']} 도착", r.get("depart") and f"{r['depart']} 떠남") if t)
            sea = port == "바다 위"
            rows.append(f'<li{" class=sea" if sea else ""}><span class="d">{x.month}.{x.day}</span>' if x else "<li><span class=d></span>")
            rows[-1] += f'<span class="p">{e(port)}</span>' + (f'<span class="t">{e(times)}</span>' if times else "") + "</li>"
        if rows:
            return f'<section class="ep-sec"><h2>날짜별 일정</h2><ol class="ep-days">{"".join(rows)}</ol></section>'
        s = self.sails[0] if self.sails else {}
        if s.get("route"):
            items = "".join(f'<li><span class="p">{e(p)}</span></li>' for p in s["route"])
            return f'<section class="ep-sec"><h2>들르는 곳</h2><ol class="ep-days nodate">{items}</ol></section>'
        return ""

    def sailing_card(self, i, s, count):
        f = self.fare_for(s, count)
        rank = f'<span class="ps-no">{i}위</span>' if self.template == "rank" else f'<span class="ps-no">{i}</span>'
        stops = self.stops(s)
        a, b = s.get("embark_port") or "", s.get("disembark_port") or ""
        rows = [("언제", self.when(s) + (f" · {s['nights']}박" if s.get("nights") else "")),
                ("어디서", f"{a} 왕복" if a and a == b else " → ".join(x for x in (a, b) if x))]
        if stops:
            rows.append(("들르는 곳", " · ".join(stops)))
        if s.get("note"):
            rows.append(("함께 볼 것", strip_src(s["note"])))
        dl = "".join(f"<div><dt>{k}</dt><dd>{wrap(v)}</dd></div>" for k, v in rows if v)
        price = ""
        if f:
            wt = won_text(f)
            price = (f'<div class="sc-price"><p class="ps-price">{money_short(f)}</p>'
                     f'<p class="ps-cond">{e(f.get("per") or "1인")} · {cond_html(fare_cond(f))}</p>'
                     + (f'<p class="ps-won">{wt}</p>' if wt else "") + "</div>")
        return (f'<article class="sc" id="s{i}"><h3>{rank}<span>{e(s.get("ship", ""))}</span></h3>'
                f'<dl>{dl}</dl>{price}{self.book_btn(s, ghost=True)}</article>')

    def tips_cards(self):
        rows = (self.data.get("allimi") or {}).get("rows") or []
        items = []
        for i, r in enumerate(rows, 1):
            sub = r.get("s") or []
            sub = [strip_src(x) for x in (sub if isinstance(sub, list) else [sub])]
            sub = " · ".join(x for x in sub if x)
            items.append(f'<li><label><input type="checkbox" name="c{i}"><strong>{e(plain(r.get("k", "")))}</strong>'
                         f'<span class="ep-val">{e(plain(r.get("v", "")))}</span>'
                         + (f"<small>{e(sub)}</small>" if sub else "") + "</label></li>")
        if not items:
            return ""
        basis = self.data.get("krw_basis") or {}
        note = (f'<p class="ep-note">원화는 1달러 {rate(basis["rate"])}원({kdate(basis.get("rate_date"))} 환율)으로 계산했어요</p>'
                if basis.get("rate") else "")
        return f'<section class="ep-sec"><h2>체크리스트</h2><ul class="ep-check">{"".join(items)}</ul>{note}</section>'

    def facts(self, open_=False):
        seen = {"배", "출발"}
        items = []
        for f in self.data.get("facts") or []:
            label, text = plain(f.get("label", "")), strip_src(f.get("text", ""))
            if not label or not text or label in seen:
                continue
            items.append(f"<li><b>{wrap(text)}</b><span>{wrap(label)}</span></li>")
        if not items:
            return ""
        if open_:
            return f'<section class="ep-sec"><h2>숫자로 보기</h2><ul class="ep-facts">{"".join(items)}</ul></section>'
        return (f'<section class="ep-sec"><details class="ep-more"><summary>숫자로 더 보기 <span>{len(items)}</span></summary>'
                f'<ul class="ep-facts">{"".join(items)}</ul></details></section>')

    def record_link(self):
        slug = self.data.get("slug")
        for rows in self.site.by_kind.values():
            for r in rows:
                if r.get("slug") == slug and r.get("_url"):
                    return (f'<nav class="ep-sec"><a class="ep-btn ghost" href="{r["_url"]}">'
                            f'더 자세히 보기<small>{e(r.get("title", ""))}</small></a></nav>')
        return ""

    def related(self):
        me = self.data
        others = [x for x in self.site.episodes if x is not me]
        same = [x for x in others if x["_topic"]["key"] == me["_topic"]["key"]][:3]

        def score(x):
            return (int(bool(x["_region"]) and x["_region"] == me["_region"]) * 3 + len(set(x["_lines"]) & set(me["_lines"])) * 2
                    + len(set(x["_months"]) & set(me["_months"])) * 2 + len(set(x["_ports"]) & set(me["_ports"])))
        similar = sorted((x for x in others if x not in same and score(x) > 0), key=score, reverse=True)[:3]
        out = []
        if same:
            out.append(f'<section class="ep-sec"><h2>같은 주제 다른 편</h2>{cards(same)}</section>')
        if similar:
            out.append(f'<section class="ep-sec"><h2>비슷한 일정</h2>{cards(similar)}</section>')
        topic = me["_topic"]
        out.append(f'<nav class="ep-sec ep-nav"><a class="ep-btn ghost" href="/topic/{topic["key"]}">{e(topic["name"])} 더 보기</a>'
                   '<a class="ep-btn ghost" href="/v">크루즈 알림 전체</a></nav>')
        return out

    def html(self):
        sails = self.sails
        parts = []
        if self.template == "tips" or (self.template == "compare" and not sails):
            parts.append(self.tips_cards())
            parts.append(self.facts())
        elif len(sails) > 1:
            parts.append('<section class="ep-sec"><h2>일정 하나씩 보기</h2>'
                         + "".join(self.sailing_card(i + 1, s, len(sails)) for i, s in enumerate(sails)) + "</section>")
            parts.append(self.facts())
        elif sails:
            # 2026-12-18 릴스 기획안 v2: DM 뒤 짧은 시간에 결정하도록 탑승권 → 붙는 돈·합계 → 다른 일정 → 버튼 하나
            s0 = sails[0]
            parts.append(self.extra_money(s0))
            # sail_ref 가 있는 요금 편(12-27·12-28 편 등): 다른 편 카드 대신 그 배의 앞으로 떠나는 일정 전체(대본 날짜 맨 위)
            parts.append(self.ref_sailings() if self.data.get("sail_ref") else self.other_sailings(s0))
            btn = self.book_btn(s0)
            if btn:
                parts.append(f'<div class="ep-sec ep-book">{btn}</div>')
            parts.append(self.days())
            parts.append(self.facts())
            parts.append(f'<p class="ep-checked">{kdate(self.data["checked_at"])} 확인한 내용이에요</p>')
            body = "\n".join(x for x in parts if x)
            return f'    <div class="ep">\n{self.top()}\n<div class="ep-wrap ep-body">\n{body}\n</div>\n    </div>'
        elif self.data.get("sail_ref"):
            # 이야기 편: 위 카드에 이야기의 핵심 사실, 바로 아래 출발 알림(이야기의 배와 다를 수 있어 따로 이름을 단다)
            parts.append(self.ref_sailings(story=True))
            if len([f for f in self.data.get("facts") or [] if f.get("text")]) > 5:
                parts.append(self.facts())
        else:
            parts.append(self.facts(open_=bool((self.data.get("table") or {}).get("rows"))))
            parts.append(self.record_link())
        parts += self.related()
        parts.append(f'<p class="ep-checked">{kdate(self.data["checked_at"])} 확인한 내용이에요</p>')
        body = "\n".join(p for p in parts if p)
        return f'    <div class="ep">\n{self.top()}\n<div class="ep-wrap ep-body">\n{body}\n</div>\n    </div>'


def css_link():
    """편 페이지 전용 스타일(assets/ep.css). 내용이 바뀌면 주소 꼬리표가 바뀌어 바로 새로 받는다."""
    path = Path(__file__).resolve().parent.parent / "assets" / "ep.css"
    tag = hashlib.sha1(path.read_bytes()).hexdigest()[:8] if path.is_file() else "0"
    return f'  <link rel="stylesheet" href="/assets/ep.css?v={tag}">'


def render_episodes(site):
    """편 페이지 /v/<slug>, 주제 목록 /topic/<key>. 금지 문장이 섞인 편은 만들지 않는다."""
    made = []
    for data in site.episodes:
        main = Page(site, data).html()
        hit = [p for p in BANNED if p in re.sub(r"<[^>]+>", " ", main)]
        if hit:
            site.log.warn(f"{data['_url']}: 금지 문장({', '.join(hit)})이 있어 페이지를 만들지 않음")
            continue
        made.append((data, main))
    site.episodes = [x for x, _ in made]
    # 관련 편은 만든 편끼리만 잇도록 한 번 더 그린다
    for data, _ in made:
        main = Page(site, data).html()
        title = plain(data["title"])
        site.page(data["_url"].lstrip("/"), main, f"{title} — 크루즈 알림", no_basis(data.get("summary") or title)[:150],
                  lastmod=str(data["checked_at"])[:10], body_class="ep-page", head_extra=css_link())
    for t in TOPICS:
        items = [x for x in site.episodes if x["_topic"]["key"] == t["key"]]
        if not items:
            continue
        main = (
            '    <section class="page-hero">\n      <div class="narrow">\n'
            f'          <h1 class="display">{e(t["name"])}</h1>\n'
            f'          <p class="page-hero-copy">{e(t["desc"])}</p>\n'
            "      </div>\n    </section>\n"
            '    <section class="section section-paper info-section">\n      <div class="info-body">\n'
            f"        <section>{chips(site, '/topic/' + t['key'])}{filter_box(items)}{cards(items)}</section>\n"
            "      </div>\n    </section>"
        )
        site.page(f"topic/{t['key']}", main, f"{t['name']} — 크루즈 알림", t["desc"],
                  lastmod=max(str(x["checked_at"])[:10] for x in items), body_class="ep-list", head_extra=css_link())


def list_main(site, old_rows):
    """/v: 크루즈 일정 정리 전체(주제·지역·선사·출발 월로 거르기) + 예전 영상 자료(#번호)."""
    parts = []
    if site.episodes:
        parts.append(f"        <section>{chips(site, '/v')}{filter_box(site.episodes, with_topic=True)}{cards(site.episodes, site.today, (getattr(site, 'fx', None) or (None,))[0])}</section>")
    if old_rows:
        parts.append('        <section>\n          <h2>영상 자료 한 장 요약</h2>\n          <ul class="link-rows">'
                     + "".join(old_rows) + "</ul>\n        </section>")
    return (
        '    <section class="page-hero">\n      <div class="narrow">\n'
        '          <h1 class="display">크루즈 알림</h1>\n'
        f'          <p class="ak-row">{alert_counts(site.episodes)}</p>\n'
        '          <p class="recheck-banner" id="v-missing" hidden>찾는 주소의 페이지가 없어 전체 목록을 보여 드려요</p>\n'
        "      </div>\n    </section>\n"
        '    <section class="section section-paper info-section">\n      <div class="info-body">\n'
        + "\n".join(parts) + "\n      </div>\n    </section>\n"
        "    <script>if(location.pathname.replace(/\\/+$/,'')!=='/v'){document.getElementById('v-missing').hidden=false}</script>"
    )


def mixed_upcoming(site, shown=frozenset(), limit=6):
    """다가오는 출발(첫 화면): 같은 배나 같은 출발 항구가 되풀이되지 않게. 첫 화면 위 표에 이미 나온 배·항구 짝도 뺀다.
    배가 없는 편(순위·비교)은 그대로 둔다. 자리가 남으면 빠졌던 편으로 채우지 않는다(되풀이가 더 나쁘다)."""
    ships, ports, out = set(), set(), []
    for x in upcoming(site):
        s = min((s for s in sailings_of(x) if d(s.get("depart_date")) and d(s["depart_date"]) >= site.today),
                key=lambda s: s["depart_date"], default=None)
        ship, port = (s or {}).get("ship"), (s or {}).get("embark_port")
        if len(sailings_of(x)) == 1 and ship:
            if ship in ships or (port and port in ports) or (ship, port) in shown:
                continue
            ships.add(ship)
            if port:
                ports.add(port)
        out.append(x)
        if len(out) >= limit:
            break
    return out


def upcoming(site):
    """앞으로 떠나는 요금 있는 편을 가장 가까운 출발일 순서로."""
    rows = []
    for x in site.episodes:
        if not priced(x):
            continue
        days = [d(s.get("depart_date")) for s in sailings_of(x)]
        days = [z for z in days if z and z >= site.today]
        if days:
            rows.append((min(days), x))
    return [x for _, x in sorted(rows, key=lambda r: r[0])]


KOREA_PORTS = ("부산", "인천", "제주", "속초", "포항", "여수", "서귀포")


def fare_of_sailing(x, s):
    sails = sailings_of(x)
    for f in priced(x):
        if f.get("valid_for") == s.get("depart_date") or (s.get("src") and f.get("source") == s.get("src")
                                                           and (not f.get("valid_for") or f["valid_for"] == s.get("depart_date"))):
            return f
    return cheapest(x) if len(sails) == 1 else None


def next_sailing(site):
    """첫 화면 표: 한국 항구에서 떠나는 가장 가까운 일정(없으면 어디든 가장 가까운 일정). 요금이 그 일정의 것일 때만."""
    found = []
    for x in site.episodes:
        for s in sailings_of(x):
            day = d(s.get("depart_date"))
            f = fare_of_sailing(x, s) if day and day >= site.today else None
            if f:
                korea = any(k in (s.get("embark_port") or "") for k in KOREA_PORTS)
                found.append((not korea, day, x, s, f, korea))
    if not found:
        return None
    found.sort(key=lambda r: (r[0], r[1]))
    _, _, x, s, f, korea = found[0]
    return x, s, f, korea



# ── 첫 화면: 지역마다 다음 출발 · 새로 들어온 크루즈 (2026-12-23 대표 "왜 부산 출발만 나오냐") ─────────────
# 지역은 '가는 곳'이다(홍콩에서 떠나 일본을 도는 배는 일본). 겹치지 않게 고른 배라 '다음 배'처럼 순서를 말하지 않는다(12-23 대장)
HERO_SLOTS = [("한국", "한국", "한국 출발 크루즈"), ("일본", "일본", "일본 가는 크루즈"),
              ("동남아·아시아", "동남아", "동남아 가는 크루즈"), ("알래스카", "알래스카", "알래스카 가는 크루즈"),
              ("지중해", "지중해", "지중해 가는 크루즈"), ("카리브", "카리브", "카리브 가는 크루즈")]
HERO_LEAD_DAYS = 7
PORT_ALIAS = {"타이베이": "지룽", "기륭": "지룽", "서울": "인천", "Singapore": "싱가포르", "Keelung": "지룽", "Vancouver": "밴쿠버",
              "Incheon": "인천", "Tokyo": "도쿄", "Busan": "부산"}      # 오늘·내일 떠나는 배는 예약할 수 없어 '다음 출발'로 보이지 않는다


def row_price(r):
    """일정 줄의 1인 최저 요금(패키지 빼고 크루즈만): (원화 크게, 조건, 확인일). 원화로 파는 요금은 그대로,
    달러 요금은 환율로 바꿔 '약'을 붙이고 원래 달러를 조건 앞에 작게 적는다(한 화면에 원·달러가 섞이지 않게, 12-23 대장)."""
    sel = [x for x in r.get("sel") or [] if not x.get("pkg") and x.get("amt") not in (None, "")]
    if sel:
        x = min(sel, key=lambda x: x["krw"] if x.get("krw") is not None else 9e12)
        cur, amt, krw, frm = x.get("cur") or "USD", x["amt"], x.get("krw"), x.get("from")
        tax = "세금 포함" if "tax" in (x.get("inc") or []) or (x.get("tx") and cur == "KRW") else "세금 별도"
        at = str(x.get("at") or r.get("checked") or "")[:10]
    else:
        f0 = r["fares"][0]
        cur, amt, frm = "USD", f0["amt"], f0.get("from")
        krw = float(amt) * r["rate"] if r.get("rate") else None
        tax, at = "세금 포함" if f0.get("tax") else "세금 별도", str(r.get("checked") or "")[:10]
    kind = "from" if frm else ""
    if cur == "KRW":
        return money_krw({"amount": amt, "currency": "KRW", "price_kind": kind}, None), f"1인 · {tax}", at
    own = money_short({"amount": math.ceil(float(amt)), "currency": cur})      # 센트는 올림: 실제보다 싸게 보이지 않게
    if not krw:
        return own + ("<i>~</i>" if frm else ""), f"1인 · {tax}", at
    return "약 " + money_krw({"amount": krw, "currency": "KRW", "price_kind": kind}, None), f"1인 {own} · {tax}", at


def find_link(r):
    return f'/find?ship={quote(r["ship"])}&port={quote(r["port"])}&sort=date'


def hero_picks(site, rows):
    """지역마다 가장 가까운(오늘+7일 이후) 출발 하나. 같은 배·같은 항구는 첫 화면에 한 번만:
    아래 '새로 들어온 크루즈'에 나온 배·항구도 피하고, 그 지역에 다른 게 없을 때만 항구는 겹쳐도 된다(배는 안 겹친다)."""
    if getattr(site, "_picks", None) is not None:
        return site._picks
    soon = site.today + timedelta(days=HERO_LEAD_DAYS)
    items, _ = new_cached(site, rows)
    new_ships, new_ports = {z[1]["ship"] for z in items}, {z[1]["port"] for z in items}
    ships, ports, out = set(), set(), []
    for reg, short, label in HERO_SLOTS:
        cand = [r for r in rows if d(r["date"]) and d(r["date"]) >= soon and r["ship"] and r["port"]
                and (r["korea"] if reg == "한국" else (r["region"] == reg and not r["korea"]))]
        cand.sort(key=lambda r: (r["date"], r["fares"][0]["amt"]))
        pick = (next((r for r in cand if r["ship"] not in ships | new_ships and r["port"] not in ports | new_ports), None)
                or next((r for r in cand if r["ship"] not in ships | new_ships and r["port"] not in ports), None))
        if pick:
            ships.add(pick["ship"]); ports.add(pick["port"])
            out.append((short, label, pick))
    site._picks = out
    return out


def hero_ticket(label, r):
    day = d(r["date"])
    price, cond, at = row_price(r)
    href = r["url"] if str(r.get("url") or "").startswith("/v/") else find_link(r)
    return (f'<a class="hh-ticket" href="{e(href)}"><span class="hh-t-k">{e(label)}</span>'
            f'<span class="hh-t-ship">{e(r["ship"])}</span>'
            f'<span class="hh-t-row"><b>{day.month}.{day.day}</b><span>{e(r["port"])} 출발 · {r["nights"]}박</span></span>'
            '<span class="hh-t-cut" aria-hidden="true"></span>'
            f'<span class="hh-t-price"><span>{price}</span><small>{e(cond)}' + (f' · {e(kdate(at))} 확인' if at else "") + '</small></span></a>')


def hero_rail(site, rows):
    picks = hero_picks(site, rows)
    if not picks:
        return ""
    regs = "".join(f'<button type="button" data-rail="{i}"' + (' aria-current="true"' if i == 0 else "") + f'>{e(sh)}</button>'
                   for i, (sh, _, _) in enumerate(picks))
    return (f'<div class="hh-rail" data-rail-box><div class="hh-rail-k" role="group" aria-label="지역">{regs}</div>'
            '<div class="hh-rail-in">' + "".join(hero_ticket(lb, r) for _, lb, r in picks) + "</div></div>")


NEW_MAX = 6
NEW_LEAD_DAYS = 14      # 들어온 날로부터 2주 안에 떠나는 일정은 막판 재고가 잠깐 보인 것이라 '새 크루즈'로 치지 않는다


def new_arrivals(site, rows):
    """새로 들어온 크루즈: 장부(first_seen.json)에서 처음 본 날이 최근인 일정. 오늘·어제 것이 적으면 최근 7일까지.
    같은 배·같은 항구는 한 줄로 묶고 일정 수를 적는다. 들어온 날은 장부의 날짜 그대로."""
    try:
        import first_seen as FS
    except ImportError:
        return [], None
    led = FS.load()["new"]
    if not led:
        return [], None
    by_row = {(r["ship"], r["date"], r["port"], r["nights"]): r for r in rows}
    hits = []
    for s in getattr(site, "extra_sailings", []):
        k = FS.key_of(s)
        seen = led.get(k) if k else None
        if not seen:
            continue
        r = by_row.get((s.get("ship"), str(s.get("depart_date"))[:10], s.get("embark_port") or (_route(s)[0] if _route(s) else ""), int(s.get("nights") or 0)))
        if r and d(r["date"]) >= d(seen) + timedelta(days=NEW_LEAD_DAYS) and d(r["date"]) >= site.today:
            hits.append((seen, r))
    since = site.today - timedelta(days=7)      # 최근 7일. 가장 최근에 들어온 것이 위로 와서 오늘·어제 것이 먼저 보인다
    groups = {}
    for sn, r in hits:
        if d(sn) >= since:
            groups.setdefault(r["port"], []).append((sn, r))   # 출발 항구마다 한 줄(같은 항구가 되풀이되지 않게)
    out = []
    for port, xs in groups.items():
        newest = max(sn for sn, _ in xs)
        # 그 항구에서 가장 최근에 들어온 것 가운데 가장 가까운 출발을 대표로(배 이름·날짜·요금은 그 일정 것)
        lead = sorted((z for z in xs if z[0] == newest), key=lambda z: z[1]["date"])[0][1]
        out.append((newest, lead, len(xs), min(sn for sn, _ in xs), len({z[1]["ship"] for z in xs})))
    out.sort(key=lambda z: (-int(z[0].replace("-", "")), -z[2], z[1]["date"]))
    out = out[:NEW_MAX]
    return out, (min(z[3] for z in out), max(z[0] for z in out)) if out else None


def new_cached(site, rows):
    if getattr(site, "_new", None) is None:
        site._new = new_arrivals(site, rows)
    return site._new


def new_block(site, rows):
    items, span = new_cached(site, rows)
    if not items:
        return ""
    lis = []
    for seen, r, n, first, ships in items:
        day = d(r["date"])
        price, cond, at = row_price(r)
        sn, s0 = d(seen), d(first)
        more = f" 외 일정 {n - 1}개" if n > 1 else ""
        came = kspan(first, seen)
        href = find_link(r) if ships == 1 else f'/find?port={quote(r["port"])}&sort=date'
        lis.append(
            f'<li><a href="{e(href)}"><span class="rs-d"><b>{day.month}.{day.day}</b><small>{day.year}</small></span>'
            f'<span class="rs-m"><b>{e(r["ship"])}</b><small>{e(r["port"])} 출발 · {r["nights"]}박{more}</small><em class="nw-in">{came} 들어옴</em></span>'
            f'<span class="rs-p"><b>{price}</b><small>{e(cond.split(" · ")[0])}</small></span>{CHEVRON}</a></li>')
    return (f'<ul class="rs-list nw-list">{"".join(lis)}</ul>')


def home_hero(site, tagline, kakao=""):
    """첫 화면(2026-12-19 homepage-build): 바다 사진 위에 한 줄 소개 + 다음에 떠나는 배 한 장(사실 하나) + 단추 하나."""
    rows = all_sailings(site)
    ticket = hero_rail(site, rows)
    pick = None if ticket else next_sailing(site)
    if pick:
        x, s, f, korea = pick
        day = d(s["depart_date"])
        label = "한국에서 다음에 떠나는 배" if korea else "다음에 떠나는 배"
        ticket = (f'<a class="hh-ticket" data-live-ticket href="{x["_url"]}"><span class="hh-t-k">{label}</span>'
                  f'<span class="hh-t-ship">{e(s.get("ship", ""))}</span>'
                  f'<span class="hh-t-row"><b>{day.month}.{day.day}</b><span>{e(s.get("embark_port", ""))} 출발 · {e(s.get("nights", ""))}박</span></span>'
                  '<span class="hh-t-cut" aria-hidden="true"></span>'
                  f'<span class="hh-t-price"><span>{money_short(f)}</span><small>1인 · {cond_html(fare_cond(f, False))}</small></span></a>')
    return (
        '      <section class="home-hero">\n'
        '        <picture class="hh-bg"><img src="/assets/media/hero-cruise-poster.webp" alt="" width="1600" height="900" fetchpriority="high"></picture>\n'
        '        <div class="hh-in container">\n'
        f'          <div class="hh-copy"><h1>{tagline}</h1>\n'

        f'          {search_box(rows)}'
        f'<nav class="qk" data-qk aria-label="바로 찾기"></nav>{kakao}<p class="hh-upd" data-fd-updated></p></div>\n'
        f'          {ticket}\n'
        '        </div>\n'
        '      </section>'
    )


def home_blocks(site, hub_block):
    """첫 화면 아래: 다가오는 출발(안내판) → 주제로 찾기(목록)."""
    if not site.episodes:
        return []
    out = []
    rows = all_sailings(site)
    nb = new_block(site, rows) if rows else ""
    if nb:
        out.append(hub_block("새로 들어온 크루즈", nb, "/find?sort=date", "모든 일정"))
    db = drop_block(site, rows) if rows else ""
    if db:
        out.append(hub_block("요금 내린 크루즈", db, "/find?drop=1", "모두 보기"))
    if rows:
        out.append(hub_block("출발 달", f'<div class="fd-months" data-live-months>{month_cards(rows, link=True)}</div>', "/find", "크루즈 찾기"))
        if package_rows(site):
            out.append(hub_block("한국 출발 패키지", package_block(True, 4, more=False), "/find#pk", "패키지 모두 보기"))
        out.append(hub_block("어디든지 크루즈", f'<ul class="rc-grid" data-live-rc>{region_cards(rows)}</ul>', "/find/anywhere", "지역 모두 보기"))
    nxt = mixed_upcoming(site, {(r["ship"], r["port"]) for _, _, r in hero_picks(site, rows)} if rows else set())
    if nxt:
        out.append(hub_block("다가오는 출발", cards(nxt[:6]), "/v", "전체 보기"))
    used = [tp for tp in TOPICS if any(x["_topic"]["key"] == tp["key"] for x in site.episodes)]
    rows = "".join(
        f'<li><a href="/topic/{tp["key"]}" title="{e(tp["desc"])}"><b>{e(tp["name"])}</b>'
        f'<em>{sum(1 for x in site.episodes if x["_topic"]["key"] == tp["key"])}편</em>{CHEVRON}</a></li>' for tp in used)
    out.append(hub_block("주제로 찾기", f'<ul class="topic-index">{rows}</ul>'))
    return out


def check_episodes(site, log):
    for data in site.episodes:
        text = site.pages.get(data["_url"].lstrip("/") + "/index.html", "")
        if f"{kdate(data['checked_at'])} 확인" not in text:
            log.fail(f"{data['_url']}: 확인일이 빠짐")
        if f'href="/topic/{data["_topic"]["key"]}"' not in text:
            log.fail(f"{data['_url']}: 주제 목록 링크가 빠짐")
        for word in ("출처", "공식 파트너", "ICK"):
            if word in re.sub(r"<[^>]+>", " ", text.split("<main", 1)[-1].split("</main>", 1)[0]):
                log.fail(f"{data['_url']}: 화면에 근거 표기('{word}')가 남음")


# ── 배 사진(2026-12-19 대표 승인: 영상용 위키미디어 사진, 라이선스는 /credits 에만) ──
# 파일 제목에 배 이름이 있고 눈으로 같은 배인지 확인한 한 장씩만 쓴다. 없는 배는 사진 없이 둔다.
SHIP_PHOTOS = {
    "MSC 벨리시마": "msc-bellissima-06",
    "다이아몬드 프린세스": "diamond-princess-04",
    "사파이어 프린세스": "sapphire-princess-02",
    "카니발 레전드": "carnival-legend-02",
    "카니발 스피릿": "carnival-spirit-02",
    "카니발 루미노사": "carnival-luminosa-01",
    "카니발 피렌체": "carnival-firenze-01",
}


SHIP_ICON = ('<svg viewBox="0 0 48 32" width="40" height="27"><path d="M6 20h36l-5 8H11z M12 20v-6h22v6 M17 14v-4h12v4 M22 10V6" '
             'fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>')


def ship_photo(name, small=False):
    key = SHIP_PHOTOS.get((name or "").strip())
    if not key:
        return ""
    return f"/assets/ships/{key}{'-s' if small else ''}.webp"


def cat_photo(s, small=True):
    """사진 하나 고르기: 우리 배 사진 사전 먼저, 없으면 카탈로그 photo(글자 주소 또는 {url, license, author, kind, subject}).
    카탈로그 사진은 사진 밑에 라이선스 한 줄(출처 금지 규칙의 예외)을 단다. 돌려주는 값: (주소, 라이선스 줄, 항구 사진이면 항구 이름)."""
    own = ship_photo(s.get("ship"), small)
    if own:
        return own, "", ""
    ph = s.get("photo")
    if isinstance(ph, str) and ph.startswith("http"):
        return ph, "", ""
    if isinstance(ph, dict) and str(ph.get("url") or "").startswith("http"):
        who = " ".join(str(ph.get("author") or "").split())[:40]
        lic = str(ph.get("license") or "").strip()
        credit = "사진: " + " · ".join(x for x in (who, lic) if x) if (who or lic) else ""
        subj = str(ph.get("subject") or "") if ph.get("kind") == "port" else ""
        return ph["url"], credit, subj
    return "", "", ""


def ship_img(name, small=False, cls="", lazy=True):
    src = ship_photo(name, small)
    if not src:
        return ""
    w, h = (480, 320) if small else (1200, 800)
    return (f'<img{f" class={chr(34)}{cls}{chr(34)}" if cls else ""} src="{src}" alt="{e(name)}" width="{w}" height="{h}"'
            + (' loading="lazy" decoding="async"' if lazy else "") + ">")


# ── 크루즈 찾기(2026-12-19 대표 지시: 스카이스캐너 분석 문서 1~3번 구조) ──
# 검색 상자 하나 → 모든 선택지 옆에 가격(달 카드·날짜 색 달력·정렬 탭·필터) → 하룻밤 요금이 큰 결과 카드 → 어디든지 크루즈.
# 데이터: 편(data/episodes) 일정 + 정보수집 세션이 넣을 data/sailings/*.json(같은 모양). 빌드가 find/data.json 하나로 묶고,
# 화면은 그 JSON 을 브라우저에서 거른다(수천 편이 되어도 HTML 이 무거워지지 않게 20개씩 그린다).
import json as _json
import check_links
import price_log

KOREA = ("부산", "인천", "제주", "속초", "포항", "여수", "서귀포")
PORT_GROUPS = [
    ("한국 출발", KOREA),
    ("일본 출발", ("도쿄", "요코하마", "고베", "오사카", "후쿠오카", "하카타", "나가사키", "오키나와", "나하", "시미즈")),
    ("중국·대만·홍콩 출발", ("상하이", "톈진", "홍콩", "지룽", "기륭", "타이베이", "가오슝", "샤먼", "칭다오")),
    ("동남아 출발", ("싱가포르", "푸껫", "페낭", "호찌민", "마닐라")),
    ("미국·캐나다 출발", ("마이애미", "포트커내버럴", "케이프커내버럴", "올랜도", "갤버스턴", "노퍽", "탬파", "뉴욕", "모빌",
                     "롱비치", "뉴올리언스", "볼티모어", "시애틀", "샌프란시스코", "잭슨빌", "샌디에이고", "포트로더데일",
                     "밴쿠버", "보스턴", "찰스턴", "호놀룰루", "시워드", "휘티어", "케이프 리버티", "베이온", "로스앤젤레스")),
    ("유럽 출발", ("도버", "사우샘프턴", "바르셀로나", "로마", "치비타베키아", "리스본", "베네치아", "코펜하겐", "암스테르담",
                "피레우스", "아테네", "제노바", "마르세유", "킬", "함부르크", "스톡홀름", "이스탄불", "라벤나", "트리에스테")),
]
NIGHT_BANDS = [("short", "5박 이하", 0, 5), ("mid", "6~9박", 6, 9), ("long", "10박 이상", 10, 999)]
PRICE_BANDS = [("p1", "$500 아래", 0, 499.99), ("p2", "$500~$999", 500, 999.99), ("p3", "$1,000~$1,999", 1000, 1999.99), ("p4", "$2,000 이상", 2000, 1e9)]
CABIN_KEYS = [("inside", "안쪽 방(창 없음)", ("인테리어", "안쪽", "창 없는", "interior", "inside")),
              ("ocean", "창 있는 방", ("오션뷰", "창 있는", "oceanview", "ocean view", "outside")),
              ("balcony", "발코니", ("발코니", "balcony", "veranda")),
              ("suite", "스위트", ("스위트", "suite"))]
WEEK = "월화수목금토일"


def port_group(p):
    for name, ports in PORT_GROUPS:
        if any(k in (p or "") for k in ports):
            return name
    return "그 밖의 출발"


def dest_region(route, embark, disembark):
    """가는 지역: 출발·도착 항구를 뺀 들르는 항구로 정한다. 한국은 한국만 들를 때만."""
    stops = [p for p in route if p not in (embark, disembark)] or list(route)
    score = {}
    for i, p in enumerate(stops):
        for region, names in REGION_PORTS.items():
            if any(n in p for n in names):
                s = score.setdefault(region, [0, i])
                s[0] += 1
    if not score:
        return "그 밖의 지역"
    if len(score) > 1:
        score.pop("한국", None)
    return min(score.items(), key=lambda kv: (-kv[1][0], kv[1][1]))[0]


def cabin_key(text):
    low = (text or "").lower()
    for k, _, words in CABIN_KEYS:
        if any(w.lower() in low for w in words):
            return k
    return "any"


def _route(s):
    ports = [p for p in (s.get("route") or []) if p and p != "바다 위"]
    if not ports:
        ports = [p for p in (s.get("embark_port"), s.get("disembark_port")) if p]
    out = []
    for p in ports:
        if not out or out[-1] != p:
            out.append(p)
    return out


def _fare_json(f, seller=""):
    """요금 한 줄. 조건이 적혀 있지 않은 요금(tax_included·per 가 null)은 tax=None 으로 두고 화면에 '세금·조건 미표기'."""
    tax = f.get("tax_included")
    unknown = tax is None and f.get("per") is None and "occupancy" in f
    return {"cabin": cabin_key(f.get("cabin")), "cabin_ko": cabin_ko(f.get("cabin") or "") or "",
            "amt": round(float(f["amount"]), 2), "from": (f.get("price_kind") or f.get("kind")) == "from",
            "tax": None if unknown else bool(tax), "occ": "" if unknown else (f.get("occupancy") or "2인 1실"),
            "tipin": bool(f.get("tip_included")),
            "seller": seller or f.get("seller") or f.get("source") or ""}


LINE_KO = {"MSC": "MSC 크루즈", "PONANT": "포낭", "로열캐리비안": "로얄캐리비안", "셀러브리티": "셀러브리티 크루즈"}


def _tip(v):
    """1인 하루 팁(USD). 정보수집 목록은 {amount, currency}, 0 이면 요금에 포함."""
    if isinstance(v, dict):
        return v.get("amount") if (v.get("currency") or "USD") == "USD" else None
    return v


def _region(s, route, port, end):
    """가는 지역. 목록의 region 이 '한국 출발'·'기타'면 들르는 항구로 다시 정한다."""
    given = s.get("region") or ""
    if given and given not in ("한국 출발", "기타"):
        return given
    got = dest_region(route, port, end)
    return got if got != "그 밖의 지역" or not given or given in ("한국 출발", "기타") else given


INC_WORDS = [("flight", "항공", ("flight", "air", "항공")), ("hotel", "숙박", ("hotel", "stay", "숙박", "호텔")),
             ("tip", "팁", ("tip", "gratuit", "팁")), ("guide", "가이드", ("guide", "가이드", "인솔")),
             ("tax", "세금", ("tax", "port", "세금", "항만")), ("tour", "기항지 관광", ("tour", "excursion", "관광")),
             ("visa", "비자", ("visa", "비자")), ("insurance", "보험", ("insur", "보험"))]


def _inc(v):
    """포함 내역을 키 목록으로. {flight: true} · ["항공", "숙박"] · "항공·숙박 포함" 모두 받는다."""
    if isinstance(v, dict):
        words = [k for k, on in v.items() if on]
    elif isinstance(v, (list, tuple)):
        words = [str(x) for x in v]
    else:
        words = [v] if v else []
    out = []
    for key, _, keys in INC_WORDS:
        if any(any(k in str(w).lower() for k in keys) for w in words) and key not in out:
            out.append(key)
    return out


def _track(url):
    """판매처로 보내는 주소에 우리 추적 값만 붙인다(개인정보 없음)."""
    if not url or not url.startswith("http"):
        return ""
    if "utm_source=" in url:
        return url
    return url + ("&" if "?" in url else "?") + "utm_source=cruise_allimi"


DEAD_LINKS = check_links.dead()


def _seller(x, fx, fallback_url=""):
    """판매처 한 줄. 원화 가격은 원 그대로, 달러는 환율로 원화 약값(환율 기준일은 data.fx)."""
    try:
        amt = float(x.get("amount"))
    except (TypeError, ValueError):
        return None
    cur = (x.get("currency") or "USD").upper()
    ka = x.get("krw_approx")
    krw = x.get("krw") or (ka.get("amount") if isinstance(ka, dict) else ka if isinstance(ka, (int, float)) else None)
    if cur == "KRW":
        krw = amt
    if not krw:
        krw = amt if cur == "KRW" else (amt * fx if cur == "USD" and fx else None)
    inc = _inc(x.get("includes") or x.get("included") or x.get("inclusions"))
    if x.get("tax_included") and "tax" not in inc:
        inc.append("tax")
    if x.get("tip_included") and "tip" not in inc:
        inc.append("tip")
    # 2026-12-19 정보수집: kind 는 cruise_only(배만)/package(항공·숙박 포함), 판매처 종류는 seller_type.
    # 옛 목록은 kind 에 판매처 종류가 들어 있으니 둘 다 받는다.
    kind = x.get("kind") or ""
    stype = x.get("seller_type") or ("" if kind in ("cruise_only", "package") else kind)
    url = x.get("url") or x.get("product_url") or (fallback_url if stype.startswith("cruise_line") else "")
    if url and check_links.key(url) in DEAD_LINKS:      # 끊긴 판매 주소는 단추를 달지 않는다(4-4)
        url = ""
    if kind in ("cruise_only", "package"):
        pkg = kind == "package"
    else:
        pkg = x.get("package") if isinstance(x.get("package"), bool) else ("flight" in inc or "hotel" in inc)
    return {"n": x.get("name") or x.get("seller") or "", "k": stype,
            "st": x.get("status") or "", "tx": x.get("tax_included") is True, "ad": str(x.get("agency_depart_date") or "")[:10], "amt": round(amt, 2), "cur": cur,
            "krw": round(float(krw)) if krw else None, "inc": inc, "pkg": pkg,
            "from": (x.get("price_kind") or x.get("kind_price") or "") == "from",
            "prod": x.get("product") or x.get("product_name") or x.get("title") or "",
            "per": x.get("per") or "", "at": str(x.get("checked_at") or "")[:16],
            "u": _track(url)}


def _row(site, s, fares, url, tip, checked, rate, sellers=None):
    day = d(s.get("depart_date"))
    route = _route(s)
    port = s.get("embark_port") or (route[0] if route else "")
    end = s.get("disembark_port") or (route[-1] if route else "")
    # 내리는 항구를 모르는 일정(항로에 출발 항구만 있음)은 비워 둔다. 화면의 '돌아옴 / 다른 항구' 어느 쪽에도 넣지 않는다
    known_end = s.get("disembark_port") or (route[-1] if len(route) > 1 else "")
    n = int(s.get("nights") or 0)
    names = [x.get("name") for x in (s.get("sellers") or []) if isinstance(x, dict) and x.get("name")]
    fj = sorted((_fare_json(f, names[0] if len(names) == 1 else "") for f in fares), key=lambda f: f["amt"])
    return {
        "ship": s.get("ship") or "", "line": LINE_KO.get(s.get("line") or "", s.get("line") or ""), "date": f"{day:%Y-%m-%d}", "nights": n,
        "port": port, "end": known_end, "route": route, "group": port_group(port), "se": s.get("ship_en") or "",
        "cty": sorted({g["country"] for g in map(ports_geo().get, route_places(route, n)) if g.get("country")}),
        "region": _region(s, route, port, end),
        "korea": any(k in port for k in KOREA), "url": url, "photo": cat_photo(s)[0], "pc": cat_photo(s)[1], "ps": cat_photo(s)[2],
        "fares": fj, "tip": _tip(tip), "checked": checked, "rate": getattr(site, "fx", (None, ""))[0] or rate,
        "sellers": s.get("seller_count") or (len(names) if names else len({f["seller"] for f in fj if f["seller"]})),
        "sel": sorted((x for x in (_seller(v, getattr(site, "fx", (None, ""))[0], s.get("src_url") or s.get("book_url") or "")
                                   for v in (s.get("sellers") or [])
                                   if isinstance(v, dict)) if x and x["n"]),
                      key=lambda x: (x["pkg"], x["krw"] if x["krw"] is not None else 9e12)),
    }


_GEO = None
NEAR_KM = 250


def ports_geo():
    """항구 위치 장부(sync_ports.py). 위치를 확인하지 못한 항구는 빠진다."""
    global _GEO
    if _GEO is None:
        try:
            raw = _json.loads((Path(__file__).resolve().parent.parent / "data" / "ports_geo.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            raw = {}
        _GEO = {k: v for k, v in raw.items() if v}
    return _GEO


def route_places(route, nights):
    """항로에서 위치가 맞는 항구만. 이름이 같은 다른 항구(시드니: 호주·캐나다)가 섞이면 그 박수에 못 가는 거리(24노트)가 되므로,
    빼면 가장 많이 짧아지는 항구부터 뺀다."""
    from sync_ports import km
    geo = ports_geo()
    ps = [p for p in route if p in geo]

    def length(xs):
        return sum(km(geo[a]["ll"], geo[b]["ll"]) for a, b in zip(xs, xs[1:]))
    while len(ps) > 1 and length(ps) > max(1, nights) * 24 * 44.448:
        out = min(set(ps), key=lambda q: length([p for p in ps if p != q]))
        ps = [p for p in ps if p != out]
    return ps


def near_ports(rows):
    """출발 항구마다 직선 250km 안의 다른 출발 항구 [이름, km] (가까운 순)."""
    from sync_ports import km
    geo = ports_geo()
    ps = sorted({r["port"] for r in rows if r["port"] in geo})
    out = {}
    for a in ps:
        xs = sorted((round(km(geo[a]["ll"], geo[b]["ll"])), b) for b in ps if b != a)
        xs = [[b, k] for k, b in xs if k <= NEAR_KM]
        if xs:
            out[a] = xs
    return out


def site_fx(site):
    """원화 환산용 달러 환율과 기준일. data/fx.json(감시가 공개 환율을 자동으로 받아 둠)이 먼저,
    없으면 편 요금의 krw_approx 중 기준일이 가장 늦은 것."""
    try:
        fx = _json.loads((Path(__file__).resolve().parent.parent / "data" / "fx.json").read_text(encoding="utf-8"))
        if fx.get("usd_krw"):
            return (float(fx["usd_krw"]), str(fx.get("date") or ""))
    except (OSError, ValueError):
        pass
    best = (None, "")
    for x in site.episodes:
        for f in (x.get("fares") or []):
            k = (f or {}).get("krw_approx") or {}
            if k.get("rate") and (f.get("currency") or "USD") == "USD" and str(k.get("rate_date") or "") >= best[1]:
                best = (float(k["rate"]), str(k.get("rate_date") or ""))
    return best


def _krw_cruise_fares(s, fx):
    """달러 요금이 없고 원화 '배만'(cruise_only) 판매처만 있는 일정(한국 출발 트립닷컴 등): 원화를 환율로 나눈 값을 비교용 요금으로.
    화면에는 원화로 다시 보이고, 판매처 줄에는 원래 원화 값이 그대로 나간다. 패키지(항공·숙박 포함) 값은 섞지 않는다."""
    out = []
    for x in s.get("sellers") or []:
        if not isinstance(x, dict) or x.get("kind") == "package" or x.get("package"):
            continue
        if (x.get("currency") or "").upper() != "KRW":
            continue
        try:
            amt = float(x.get("amount"))
        except (TypeError, ValueError):
            continue
        out.append({"cabin": x.get("cabin"), "amount": round(amt / fx, 2), "currency": "USD", "per": x.get("per") or "1인",
                    "occupancy": x.get("occupancy"), "tax_included": x.get("tax_included"), "tip_included": x.get("tip_included"),
                    "kind": x.get("price_kind") or "from", "price_kind": x.get("price_kind") or "from", "checked_at": x.get("checked_at")})
    return sorted(out, key=lambda f: f["amount"])[:1]


def all_sailings(site):
    """화면에 쓸 일정 줄. 오늘 이후 출발 + 그 일정의 USD 요금이 있는 것만. 같은 일정은 한 줄(정리 페이지 하나짜리 편을 먼저)."""
    seen = {}
    site.fx = site_fx(site)
    for x in site.episodes:
        sails = sailings_of(x)
        for s in sails:
            day = d(s.get("depart_date"))
            if not day or day < site.today:
                continue
            f = fare_of_sailing(x, s)
            if not f or (f.get("currency") or "USD") != "USD":
                continue
            key = (s.get("ship"), s.get("depart_date"), s.get("embark_port"), int(s.get("nights") or 0))  # 같은 날 같은 항구라도 박수가 다르면 다른 일정(12-23: 앤섬 5.14 밴쿠버 7~13박 11개가 한 줄로 뭉쳐 요금이 섞였음)
            old = seen.get(key)
            if old and not (len(sails) == 1 and old["_n"] > 1):
                continue
            row = _row(site, s, [f], x["_url"], tip_per_day(x), str(f.get("checked_at") or x.get("checked_at"))[:10], usd_rate(f))
            row["_n"] = len(sails)
            seen[key] = row
    fx = site.fx[0] if site.fx else None
    for s in getattr(site, "extra_sailings", []):
        day = d(s.get("depart_date"))
        if not s.get("ship"):
            continue                      # 배 이름 없는 여행사 상품은 패키지 칸에만
        fares = [f for f in s.get("fares") or [] if f.get("amount") not in (None, "") and (f.get("currency") or "USD") == "USD"]
        if not fares and fx:
            fares = _krw_cruise_fares(s, fx)
        if not day or day < site.today or not fares:
            continue
        key = (s.get("ship"), s.get("depart_date"), s.get("embark_port"), int(s.get("nights") or 0))  # 같은 날 같은 항구라도 박수가 다르면 다른 일정(12-23: 앤섬 5.14 밴쿠버 7~13박 11개가 한 줄로 뭉쳐 요금이 섞였음)
        if key in seen and seen[key].get("_cat"):
            # 같은 배·날·항구·박수인 목록 줄이 또 있으면(크루즈투어 육상 일정만 다른 상품) 더 싼 것 하나만 남긴다
            have = seen[key]
            new = _row(site, s, fares, s.get("page_url") or s.get("book_url") or "", s.get("tip_per_day"),
                       str(s.get("checked_at") or "")[:10], next((usd_rate(f) for f in fares if usd_rate(f)), None))
            if new["fares"][0]["amt"] < have["fares"][0]["amt"]:
                new.update({"_n": 1, "_cat": True, "out": not s.get("page_url")})
                seen[key] = new
            continue
        if key in seen:      # 편 페이지가 있는 일정: 주소는 편 페이지, 요금·판매처는 매일 갱신되는 목록 것을 쓴다
            have = seen[key]
            new = _row(site, s, fares, have["url"], s.get("tip_per_day") if s.get("tip_per_day") is not None else have["tip"],
                       str(s.get("checked_at") or have["checked"])[:10], have["rate"])
            for k in ("fares", "tip", "checked", "sellers", "sel"):
                have[k] = new[k]
            continue
        rate = next((usd_rate(f) for f in fares if usd_rate(f)), None)
        row = _row(site, s, fares, s.get("page_url") or s.get("book_url") or "", s.get("tip_per_day"),
                   str(s.get("checked_at") or "")[:10], rate)
        row["_n"] = 1
        row["_cat"] = True
        row["out"] = not s.get("page_url")
        seen[key] = row
    rows = sorted(seen.values(), key=lambda r: (r["date"], r["fares"][0]["amt"]))
    if not hasattr(site, "price_log"):
        site.price_log = price_log.load()
    log, site.hist = site.price_log, {}
    for r in rows:
        r.pop("_n", None)
        r.pop("_cat", None)
        r["id"] = price_log.sid(r["ship"], r["date"], r["port"], r["nights"])     # 일정 주소(/find/trip?id=)
        x = r["sel"][0] if r["sel"] else None
        h = price_log.history(log, r["id"], {**x, "raw": x["n"]}) if x else None
        site.hist[r["id"]] = h
        fell = price_log.dropped(log, r["id"], h, x, site.fx[0] or 0) if h else None
        if fell:
            r["dr"] = fell
    return rows


def drop_block(site, rows):
    """'요금 내린 크루즈': 그동안 본 모든 판매처 요금보다 3% 이상 싸진 일정. 많이 내린 순, 배마다 하나."""
    lead = site.today + timedelta(days=7)
    xs = [r for r in rows if r.get("dr") and d(r["date"]) >= lead]
    xs.sort(key=lambda r: r["sel"][0]["krw"] / r["dr"][1])
    used, lis = set(), []
    for r in xs:
        if r["ship"] in used:
            continue
        used.add(r["ship"])
        day, x = d(r["date"]), r["sel"][0]
        cut = money_krw({"currency": "KRW", "amount": r["dr"][1] - x["krw"]}, 0)
        price, _, _ = row_price(r)
        lis.append(
            f'<li><a href="/find/trip?id={r["id"]}"><span class="rs-d"><b>{day.month}.{day.day}</b><small>{day.year}</small></span>'
            f'<span class="rs-m"><b>{e(r["ship"])}</b><small>{e(r["port"])} 출발 · {r["nights"]}박</small>'
            f'<em class="nw-in">지난 최저보다 {cut} 내림</em></span>'
            f'<span class="rs-p"><b>{price}</b><small>1인 · {e(x["n"])}</small></span>{CHEVRON}</a></li>')
        if len(lis) == 6:
            break
    return f'<ul class="rs-list nw-list dr-list">{"".join(lis)}</ul>' if len(lis) > 1 else ""


def _pkg_name(s):
    """배 이름이 없는 여행사 상품: 상품 이름에서 [부산출발] 같은 머리표를 떼고 짧게."""
    import re
    for v in s.get("sellers") or []:
        n = isinstance(v, dict) and (v.get("product_name") or "")
        if n:
            n = re.sub(r"^\s*(\[[^\]]*\]\s*)+", "", n).strip()
            n = re.sub(r"\s*\([^)]*\)\s*$", "", n).strip()
            return n[:40]
    return ""


def package_rows(site):
    """한국 출발 패키지(원화). 여행사 단독 일정과 선사 일정에 붙은 여행사 줄 모두. 같은 배·같은 날은 한 줄,
    그 안에서 원화 최저 여행사를 맨 앞에. 달러 선사 요금과는 섞지 않는다."""
    fx = getattr(site, "fx", (None, ""))[0]
    out = {}
    for s in getattr(site, "extra_sailings", []):
        day = d(s.get("depart_date"))
        if not day or day < site.today:
            continue
        route = _route(s)
        port = s.get("embark_port") or (route[0] if route else "")
        if not (s.get("korea_departure") or any(k in port for k in KOREA)):
            continue
        sel = [x for x in (_seller(v, fx) for v in (s.get("sellers") or []) if isinstance(v, dict))
               if x and x["n"] and x["pkg"] and x["cur"] == "KRW" and x["krw"] and x["u"]]
        if not sel:
            continue
        name = s.get("ship") or _pkg_name(s)
        if not name:
            continue
        key = (name, f"{day:%Y-%m-%d}")
        row = out.setdefault(key, {"ship": name, "line": LINE_KO.get(s.get("line") or "", s.get("line") or ""),
                                   "date": key[1], "nights": int(s.get("nights") or 0), "port": port,
                                   "region": _region(s, route, port, s.get("disembark_port") or (route[-1] if route else "")),
                                   "photo": cat_photo(s)[0], "pc": cat_photo(s)[1], "sel": []})
        have = {(x["n"], x["u"]) for x in row["sel"]}
        row["sel"] += [x for x in sel if (x["n"], x["u"]) not in have]
    rows = list(out.values())
    for r in rows:
        best = {}
        for x in sorted(r["sel"], key=lambda x: x["krw"]):
            best.setdefault(x["n"], x)          # 여행사마다 가장 싼 상품 하나
        r["sel"] = sorted(best.values(), key=lambda x: x["krw"])
    return sorted(rows, key=lambda r: (r["sel"][0]["krw"], r["date"]))


def package_block(pk, limit=6, more=True):
    """한국 출발 패키지 칸(빈 틀만 두고 find.js 가 data.json 의 pk 로 채운다)."""
    return ('<div data-pk-wrap' + ('' if pk else ' hidden') + f'><ol class="fd-list pk-list" data-pk="{limit}"></ol>'
            + ('<button type="button" class="ep-btn ghost fd-more" data-pk-more hidden><span class="ep-btn-t">패키지 더 보기</span></button>' if more else '')
            + '</div>')


def load_extra_sailings(folder, log):
    """정보수집 세션이 넣는 일정 파일(data/sailings/*.json). 한 파일에 {"sailings": [...]} 또는 목록."""
    out = []
    for path in sorted(Path(folder).glob("*.json")):
        if path.name in ("first_seen.json", "price_log.json"):      # 장부는 일정 목록이 아니다
            continue
        try:
            raw = _json.loads(path.read_text(encoding="utf-8"))
        except (ValueError, OSError) as error:
            log.skip(f"sailings/{path.name}", [f"파일을 읽을 수 없음: {error}"])
            continue
        items = raw.get("sailings") if isinstance(raw, dict) else raw
        n = 0
        for s in items or []:
            if isinstance(s, dict) and s.get("depart_date") and (s.get("fares") or s.get("sellers")) and (
                    s.get("ship") or any(isinstance(v, dict) and (v.get("kind") == "package" or v.get("package")) for v in s.get("sellers") or [])):
                out.append(s)
                n += 1
        print(f"  일정 목록 {path.name}: {n}편")
    return out


def _usd(a):
    return f"${a:,.0f}" if a == int(a) else f"${a:,.2f}"


def _low(rows, pred=lambda r: True):
    xs = [r["fares"][0]["amt"] for r in rows if pred(r)]
    return min(xs) if xs else None


def _field(name, label, options, any_label, value=""):
    opts = "".join(f'<option value="{e(v)}"{" selected" if v == value else ""}>{e(lb)}</option>' for v, lb in options)
    return (f'<label class="sb-f sb-{name}"><span>{label}</span><select name="{name}" data-fd="{name}">'
            f'<option value="">{any_label}</option>{opts}</select></label>')


def search_box(rows, action="/find"):
    """첫 화면·찾기 화면 공통 검색 상자: 출발 항구 · 가는 지역 · 출발 달 · 박수 · 인원·방."""
    groups = {}
    for r in rows:
        groups.setdefault(r["group"], [])
        if r["port"] not in groups[r["group"]]:
            groups[r["group"]].append(r["port"])
    order = [g for g, _ in PORT_GROUPS] + ["그 밖의 출발"]
    port_html = "".join(
        f'<optgroup label="{e(g)}">' + "".join(f'<option value="{e(p)}">{e(p)}</option>' for p in groups[g]) + "</optgroup>"
        for g in order if g in groups)
    regions = sorted({r["region"] for r in rows}, key=lambda x: (_low(rows, lambda r: r["region"] == x) or 0))
    months = sorted({r["date"][:7] for r in rows})
    cabins = [(k, lb) for k, lb, _ in CABIN_KEYS if any(f["cabin"] == k for r in rows for f in r["fares"])]
    return (
        f'<form class="sb" action="{action}" method="get" role="search" aria-label="크루즈 찾기">'
        f'<label class="sb-f sb-port"><span>출발 항구</span><select name="port" data-fd="port"><option value="">어디서든</option>{port_html}</select></label>'
        + _field("region", "가는 지역", [(x, x) for x in regions], "어디든")
        + _field("month", "출발 달", [(m, month_label(m)) for m in months], "언제든")
        + _field("nb", "박수", [(k, lb) for k, lb, _, _ in NIGHT_BANDS], "몇 박이든")
        + '<label class="sb-f sb-pax"><span>인원·방</span><select name="pax" data-fd-pax>'
          + "".join(f'<option value="{n}"{" selected" if n == 2 else ""}>{n}명</option>' for n in (1, 2, 3, 4)) + "</select>"
          + '<select name="cabin" data-fd="cabin" aria-label="방 종류"><option value="">방 아무거나</option>'
          + "".join(f'<option value="{k}">{e(lb)}</option>' for k, lb in cabins) + "</select></label>"
        + '<label class="sb-chk"><input type="checkbox" name="korea" value="1" data-fd-korea> 비행기 없이 한국에서 타기</label>'
        '<button class="sb-go" type="submit"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">'
        '<circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/>'
        '<path d="M16 16l4.5 4.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>크루즈 찾기</button></form>')


def month_cards(rows, link=False):
    """출발 달 = 가격 막대 띠. 달·개수는 자료에서, 원화 가격·막대 높이·색은 find.js 가 환율로 매번 칠한다."""
    months = sorted({r["date"][:7] for r in rows})
    out, prev = [], ""
    for m in months:
        n = sum(1 for r in rows if r["date"][:7] == m)
        y = f"{m[:4]}년" if m[:4] != prev else ""
        prev = m[:4]
        inner = (f'<span class="mc-y">{y}</span><b></b><i class="mc-bar lv0" style="height:64px"></i>'
                 f'<span class="mc-m">{int(m[5:])}월</span><small>일정 {n}개</small>')
        out.append(f'<a class="mc" data-m="{m}" href="/find?month={m}">{inner}</a>' if link else
                   f'<button type="button" class="mc" data-m="{m}" aria-pressed="false">{inner}</button>')
    return "".join(out)


def region_cards(rows):
    """어디든지 크루즈: 가는 지역마다 사진 + 최저가 + 일정 수. 사진은 그 지역 최저가 일정의 배 사진(배 이름을 같이 적는다)."""
    out, used = [], set()
    regions = {}
    for r in rows:
        regions.setdefault(r["region"], []).append(r)
    for reg, rs in sorted(regions.items(), key=lambda kv: (kv[0] == "그 밖의 지역", min(x["fares"][0]["amt"] for x in kv[1]))):
        rs.sort(key=lambda x: x["fares"][0]["amt"])
        # 같은 사진이 이웃 카드에 되풀이되지 않게, 아직 안 쓴 배 사진을 먼저 고른다(모두 그 지역 실제 일정의 배)
        shot = next((x for x in rs if x["photo"] and x["photo"] not in used), None) or next((x for x in rs if x["photo"]), None)
        if shot:
            used.add(shot["photo"])
        img = (f'<img src="{shot["photo"].replace("-s.webp", ".webp")}" alt="" width="1200" height="800" loading="eager" decoding="async">'
               if shot else f'<span class="rc-none" aria-hidden="true">{SHIP_ICON}</span>')
        styles = sorted({st for x in rs for st in row_styles(x)})
        out.append(
            f'<li class="rc" data-styles="{" ".join(styles)}"><a href="/find?region={e(reg)}">'
            f'<span class="rc-ph">{img}' + (f'<small>{e(shot["ship"])}</small>' if shot else "") + '</span>'
            f'<span class="rc-t"><b>{e(reg)}</b><span>일정 {len(rs)}개 · {", ".join(e(p) for p in sorted({x["port"] for x in rs})[:3])} 출발</span></span>'
            f'<span class="rc-p"><small>최저</small><b>{_usd(rs[0]["fares"][0]["amt"])}부터</b></span></a></li>')
    return "".join(out)


STYLES = [("noflight", "비행기 없이(한국 출발)"), ("short", "짧게 5박 이하"), ("japan", "일본 들르는"),
          ("long", "길게 10박 이상"), ("cheapnight", "하룻밤 $120 아래")]


def row_styles(r):
    out = []
    if r["korea"]:
        out.append("noflight")
    if r["nights"] and r["nights"] <= 5:
        out.append("short")
    if r["nights"] >= 10:
        out.append("long")
    if any(any(n in p for n in REGION_PORTS["일본"]) for p in r["route"]):
        out.append("japan")
    if r["nights"] and r["fares"][0]["amt"] / r["nights"] < 120:
        out.append("cheapnight")
    return out


def render_find(site):
    rows = all_sailings(site)
    if not rows:
        return
    for r in rows:
        r["styles"] = row_styles(r)
    alert = site.config.get("price_alert_url") or ""
    insta = (site.config.get("channels") or {}).get("instagram") or ""
    if not alert and insta:
        handle = insta.rstrip("/").split("/")[-1].lstrip("@")
        alert = f"https://ig.me/m/{handle}"
    checked = max(r["checked"] for r in rows if r["checked"])
    from datetime import datetime, timezone, timedelta as _td
    built = datetime.now(timezone(_td(hours=9))).strftime("%Y-%m-%dT%H:%M")
    def _pack(rs, fx):
        """0-3(2026-12-23): 되풀이되는 글자(배·항구·지역·사진 주소·판매처 이름·확인일 등)를 표 하나에 한 번만 적고
        줄에는 번호만 둔다. 모든 줄에 같은 환율(rate)은 빼고 fx 로 채운다. find.js 의 unpack() 이 받자마자 원래 모양으로 되돌린다."""
        table, idx = [], {}
        def ref(v):
            if not isinstance(v, str):
                return v
            if v not in idx:
                idx[v] = len(table)
                table.append(v)
            return idx[v]
        top = ("ship", "line", "port", "end", "group", "region", "photo", "pc", "ps", "checked", "se")
        sub = {"sel": ("n", "k", "cur", "at", "prod", "per", "st"), "fares": ("cabin", "seller", "occ", "cabin_ko")}
        out = []
        for r in rs:
            r = dict(r)
            if fx and r.get("rate") == fx:
                r.pop("rate")
            for k in top:
                if k in r:
                    r[k] = ref(r[k])
            for k in ("route", "styles", "cty"):
                if isinstance(r.get(k), list):
                    r[k] = [ref(x) for x in r[k]]
            for k, keys in sub.items():
                if isinstance(r.get(k), list):
                    r[k] = [{kk: (ref(vv) if kk in keys else vv) for kk, vv in x.items()} if isinstance(x, dict) else x for x in r[k]]
            out.append(r)
        return {"packed": 1, "T": table, "rows": out}

    def _slim(o):
        """data.json 가볍게(3천 편 대비): 빈 글자·null 칸은 빼고 보낸다. find.js 는 빈 값을 없는 값으로 읽는다(목록·참거짓은 그대로)."""
        if isinstance(o, dict):
            return {k: _slim(v) for k, v in o.items() if v is not None and v != ""}
        if isinstance(o, list):
            return [_slim(v) for v in o]
        return o
    site.pages["find/data.json"] = _json.dumps({**_pack(_slim(rows), site.fx[0]), "alert": alert, "checked": checked, "built": built,
                                              "fx": {"usd": site.fx[0], "date": site.fx[1]},
                                              "sellerLinks": site.config.get("seller_links", True) is not False,
                                              "pk": package_rows(site),
                                              "near": near_ports(rows),
                                              "places": {p: [x for x in (g.get("state"), g.get("country")) if x]
                                                         for p, g in ports_geo().items() if p in {q for r in rows for q in r["route"]}},
                                                 "regions": [k for k in REGION_PORTS] + ["그 밖의 지역"]},
                                                ensure_ascii=False, separators=(",", ":"))
    first = sorted(rows, key=lambda r: r["fares"][0]["amt"])[:20]
    main = (
        '    <section class="fd-top"><div class="container">\n'
        '      <div class="fd-h"><h1>크루즈 찾기</h1><a class="fd-keep" href="/find/saved" hidden>찜 <b data-keep-n>0</b></a></div>\n'
        f'      {search_box(rows)}\n'
        '    </div></section>\n'
        '    <section class="fd-body"><div class="container">\n'
        '      <div class="fd-dates"><div class="fd-dh"><h2>출발 달</h2></div>'
        f'<div class="fd-months" role="group" aria-label="출발 달">{month_cards(rows)}</div>'
        '<div class="fd-cal" data-fd-cal hidden></div></div>\n'
      f'      <section class="fd-pk" id="pk"{"" if package_rows(site) else " hidden"} data-pk-wrap><div class="fd-dh"><h2>한국 출발 패키지</h2></div>{package_block(True, 4)}</section>\n'
        '      <div class="fd-layout"><aside class="fd-filter" id="fd-filter" aria-label="필터"></aside><div class="fd-res">\n'
        f'        <p class="fd-sum" aria-live="polite"><b data-fd-count>{len(rows)}개</b> <span data-fd-min>{_usd(first[0]["fares"][0]["amt"])}부터</span></p>\n'
        '        <div class="fd-bar"><div class="fd-sort" role="tablist" aria-label="정렬"></div>'
        '<button type="button" class="fd-open" data-fd-open aria-controls="fd-filter"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">'
        '<path d="M4 7h16M7 12h10M10 17h4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>필터<em data-fd-n></em></button></div>\n'
        f'        <ol class="fd-list" data-fd-list>{"".join(find_row(r) for r in first)}</ol>\n'
        '        <button type="button" class="ep-btn ghost fd-more" data-fd-more hidden><span class="ep-btn-t">일정 더 보기</span></button>\n'
        '        <div class="fd-none" hidden><p>고른 조건에 맞는 일정이 없어요.</p><button type="button" class="ep-btn" data-fd-reset><span class="ep-btn-t">조건 지우고 모두 보기</span></button></div>\n'
        f'        <p class="fd-note"><b class="fd-upd" data-fd-updated>마지막 갱신 {kdate(checked)}</b></p>\n'
        '      </div></div>\n'
        '      <section class="fd-any"><div class="fd-dh"><h2>어디든지 크루즈</h2><a href="/find/anywhere">지역 모두 보기</a></div>'
        f'<ul class="rc-grid" data-live-rc>{region_cards(rows)}</ul></section>\n'
        '    </div></section>\n'
        '    <div class="fd-scrim" data-fd-close hidden></div>\n'
        '    <script src="/assets/find.js" defer></script>'
    )
    site.page("find", main, "크루즈 찾기 — 출발 항구·지역·달·박수로 요금 비교",
              "한국·일본·동남아·알래스카·지중해·카리브까지 크루즈를 가는 지역, 출발 항구, 출발 달, 박수로 골라 1인 요금과 하룻밤 요금으로 비교해요",
              body_class="fd-page", head_extra=css_link())
    pills = "".join(f'<button type="button" class="st" data-style="{k}" aria-pressed="false">{lb}</button>' for k, lb in STYLES
                    if any(k in r["styles"] for r in rows))
    any_main = (
        '    <section class="fd-top"><div class="container">\n'
        '      <h1>어디든지 크루즈</h1>\n'

        '    </div></section>\n'
        '    <section class="fd-body"><div class="container">\n'
        '      <form class="any-f" data-any onsubmit="return false" aria-label="어디든지 조건">'
        '<label><span>출발 달</span><select name="month"><option value="">언제든지</option></select></label>'
        '<label><span>1인 예산</span><select name="kmax"><option value="">얼마든지</option>'
        + "".join(f'<option value="{k}">{k}만원까지</option>' for k in (30, 50, 70, 100, 150, 200, 300)) + '</select></label>'
        '<label><span>박수</span><select name="nights"><option value="">며칠이든</option><option value="a">1~3박</option><option value="b">4~6박</option>'
        '<option value="c">7~9박</option><option value="d">10박 이상</option></select></label></form>\n'
        f'      <div class="st-row" role="group" aria-label="여행 스타일">{pills}</div>\n'
        '      <p class="any-n" data-any-n aria-live="polite"></p>\n'
        f'      <ul class="rc-grid rc-grid-lg" data-rc data-live-rc>{region_cards(rows)}</ul>\n'
        '      <div class="fd-dh"><h2>출발 달</h2></div>'
        f'<div class="fd-months" data-live-months>{month_cards(rows, link=True)}</div>\n'
        f'      <p class="fd-note"><b class="fd-upd" data-fd-updated>마지막 갱신 {kdate(max(r["checked"] for r in rows if r["checked"]))}</b></p>\n'
        '    </div></section>\n'
        '    <script src="/assets/find.js" defer></script>\n'
    )
    # 일정 하나의 화면(4-1): 주소는 /find/trip?id=…, 내용은 find.js + trip.js 가 data.json 에서 그린다
    keep = {r["id"] for r in rows}
    site.pages["find/hist.json"] = _json.dumps(
        {k: {"p": h["p"], "d": h["d"], "l": h["l"]} for k, h in site.hist.items() if k in keep and h and h["d"] >= price_log.MIN_DAYS and price_log.steady(h)},
        ensure_ascii=False, separators=(",", ":"))
    site.pages["find/geo.json"] = _json.dumps({p: g["ll"] for p, g in ports_geo().items()}, ensure_ascii=False, separators=(",", ":"))
    site.page("find/trip",
              '    <div class="tp" data-tp><div class="container"><p class="tp-wait" role="status">일정을 불러오고 있어요</p></div></div>\n'
              '    <script src="/assets/find.js" defer></script>\n    <script src="/assets/trip.js" defer></script>',
              "크루즈 일정 — 요금·항로·판매처", "배와 출발일, 들르는 항구, 판매처별 1인 요금을 한 화면에서 보여 드려요",
              robots="noindex, follow", in_sitemap=False, body_class="fd-page", head_extra=css_link())
    for path, title, desc in (("find/saved", "찜한 크루즈", "찜한 크루즈의 지금 요금과 저장한 뒤 달라진 금액을 보여 드려요"),
                              ("find/compare", "크루즈 나란히 비교", "고른 크루즈의 요금, 박수, 들르는 곳, 판매처를 나란히 보여 드려요")):
        site.page(path, f'    <div class="tp sv" data-sv="{path.split("/")[1]}"><div class="container"><p class="tp-wait" role="status">일정을 불러오고 있어요</p></div></div>\n'
                  '    <script src="/assets/find.js" defer></script>\n    <script src="/assets/saved.js" defer></script>',
                  title, desc, robots="noindex, follow", in_sitemap=False, body_class="fd-page", head_extra=css_link())
    site.page("find/anywhere", any_main, "어디든지 크루즈 — 지역마다 가장 싼 요금",
              "일본·중국·알래스카·지중해·북유럽 크루즈를 지역마다 가장 싼 1인 요금부터 보여 드려요",
              body_class="fd-page", head_extra=css_link())


def find_row(r):
    """서버에서 먼저 그리는 결과 카드(자바스크립트가 켜지면 같은 모양으로 다시 그린다)."""
    day = d(r["date"])
    f = r["fares"][0]
    per_night = f["amt"] / r["nights"] if r["nights"] else f["amt"]
    ph = ship_img(r["ship"], small=True)
    photo = (f'<span class="fd-ph">{ph}</span>' if ph else f'<span class="fd-ph fd-ph-none" aria-hidden="true">{SHIP_ICON}</span>')
    route = '<span class="fd-ar" aria-hidden="true"> → </span>'.join(e(p) for p in r["route"])
    total = f["amt"] + (r["tip"] or 0) * r["nights"]
    return (f'<li class="fd-row"><a href="/find/trip?id={r["id"]}">{photo}'
            f'<span class="fd-m"><b class="fd-ship">{e(r["ship"])}</b><small class="fd-line">{e(r["line"])}</small>'
            f'<span class="fd-when"><b>{day.month}.{day.day} ({WEEK[day.weekday()]})</b> {e(r["port"])} 출발 · {r["nights"]}박</span>'
            f'<span class="fd-route">{route}</span></span>'
            f'<span class="fd-p"><span class="fd-pn"><b>{_usd(round(per_night))}</b><small>하룻밤</small></span>'
            f'<span class="fd-pt">1인 {_usd(f["amt"])}{"~" if f["from"] else ""} · {r["nights"]}박</span>'
            + (f'<span class="fd-pt">팁 포함 약 {_usd(round(total))}</span>' if r["tip"] else "")
            + f'<span class="fd-go">자세히{CHEVRON}</span></span></a></li>')
