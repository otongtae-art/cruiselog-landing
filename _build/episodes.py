"""게시된 편(릴스)마다 '크루즈 일정 정리' 페이지 /v/<slug> 와 주제 목록 /topic/<주제> 를 만든다.

서비스 흐름(2026-12-14 대표 지시): 릴스 → 댓글 '크루즈' → DM 링크(/v/<slug>) → 이 페이지
  → 같은 주제 다른 편·비슷한 일정·주제 목록 → 선사 공식 페이지(예약 문의).

- 입력: data/episodes/<slug>.json — 제작 저장소(otongtae-art/cruise-allimi-video)의 그 편 정보 파일에서
  화면에 쓰는 칸만 옮긴 것. 옮기는 일은 sync_episodes.py 가 한다(게시 장부 ledger/posts.json 기준).
- 포맷(정보 파일의 format 칸)마다 틀이 다르다: TOP3 → 순위 카드, 비교 → 표, 꿀팁 → 체크리스트, 한 일정 → 일정표.
- 콘텐츠_기준.md: 없는 칸은 줄을 빼고, "확인해 주세요" 같은 떠넘기는 문장은 쓰지 않는다.
- 주소 규칙(제작 저장소 comment-dm.mjs slugOf 와 같다): /v/ + slug_of(data, data_file).
"""
import html
import json
import re
from datetime import date, timedelta
from pathlib import Path

# 화면에 옮겨 오는 칸. 영상 장면(video)·게시 문구(posts)·기획(brief)은 옮기지 않는다.
KEEP = ["id", "kind", "format", "slug", "title", "summary", "status", "checked_at", "scope_note", "sources",
        "line", "ship", "depart_date", "nights", "embark_port", "disembark_port", "sailings", "itinerary",
        "fares", "facts", "allimi", "tip_items", "tip_nights", "krw_basis", "compare", "ship_facts"]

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
     "formats": ["cheap-top3", "price-drop", "per-day", "same-money", "one-number"]},
    {"key": "pick", "name": "추천 일정·새 배", "tag": "추천",
     "desc": "배 이름·출발 항구·날짜·요금을 하나씩 짚은 일정이에요",
     "formats": ["pick-alert", "new-ship", "port-map"]},
    {"key": "ship", "name": "배 비교", "tag": "배",
     "desc": "배 크기·승객 수를 숫자로 나란히 놓았어요",
     "formats": ["ship-size"]},
    {"key": "tip", "name": "꿀팁", "tag": "꿀팁",
     "desc": "팁·짐·입국처럼 타기 전에 알아 둘 숫자를 선사 공식 안내에서 모았어요",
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
             "피레우스", "산토리니", "미코노스", "두브로브니크", "리보르노", "라굴레트", "팔마", "이스탄불"],
    "북유럽": ["도버", "사우샘프턴", "코펜하겐", "스톡홀름", "뉘네스함", "헬싱키", "탈린", "오슬로", "베르겐",
             "암스테르담", "로테르담", "킬", "바르네뮌데", "예테보리", "레이캬비크"],
    "알래스카": ["시애틀", "밴쿠버", "주노", "케치칸", "스캐그웨이", "시워드", "앵커리지"],
    "카리브": ["마이애미", "포트로더데일", "갤버스턴", "올랜도", "케이프커내버럴", "나소", "코수멜", "산후안", "탐파"],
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


def plain(text):
    return str(text).replace("[", "").replace("]", "")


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


# ── 편 하나의 분류 ────────────────────────────────────────────────────
def topic_of(data):
    fmt_id = data.get("format") or ""
    for t in TOPICS:
        if fmt_id in t["formats"]:
            return t
    if data.get("kind") == "tip" or fmt_id.startswith("tip-"):
        return TOPIC_BY_KEY["tip"]
    return TOPIC_BY_KEY["pick"]


def sailings_of(data):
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
    if fmt_id in RANK_FORMATS or len(sailings_of(data)) >= 2:
        return "rank"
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
        if not (sailings_of(data) or (data.get("allimi") or {}).get("rows") or data.get("tip_items")):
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
def card(data):
    sails = sailings_of(data)
    top = [f'<span class="dday">{e(data["_topic"]["tag"])}</span>']
    if sails:
        first = d(sails[0].get("depart_date"))
        if first:
            top.append(f"<span>{first.strftime('%Y.%m.%d')}" + (f" 외 {len(sails) - 1}개" if len(sails) > 1 else "") + "</span>")
        nights = sorted({s.get("nights") for s in sails if s.get("nights")})
        if nights:
            top.append(f"<span>{nights[0]}박</span>" if len(nights) == 1 else f"<span>{nights[0]}~{nights[-1]}박</span>")
    if data["_region"]:
        top.append(f"<span>{e(data['_region'])}</span>")
    ships = " · ".join(ship_names(data)) or " · ".join(data["_lines"])
    fare = cheapest(data)
    fare_html = ""
    if fare:
        tags = [fare.get("occupancy") and f"{fare['occupancy']} 기준", "세금 포함" if fare.get("tax_included") else "세금 별도"]
        fare_html = (f'<p class="sched-card-fare">{e(fare.get("per") or "1인")} {usd(fare["amount"], fare.get("currency", "USD"))}'
                     f'{"부터" if fare.get("price_kind") == "from" else ""}<small>{e(" · ".join(t for t in tags if t))}</small></p>')
    else:
        rows = (data.get("allimi") or {}).get("rows") or []
        if rows:
            r = rows[0]
            fare_html = f'<p class="sched-card-fare">{e(plain(r.get("k", "")))} {e(plain(r.get("v", "")))}</p>'
    attrs = (f' data-topic="{e(data["_topic"]["key"])}" data-region="{e(data["_region"])}"'
             f' data-line="{e("|".join(data["_lines"]))}" data-month="{e("|".join(data["_months"]))}"')
    return (f'<li class="sched-card ep-card"{attrs}><a href="{data["_url"]}">'
            f'<div class="sched-card-top">{"".join(top)}</div>'
            f'<p class="sched-card-route">{e(plain(data["title"]))}</p>'
            + (f'<p class="sched-card-ship">{e(ships)}</p>' if ships else "")
            + fare_html
            + f'<p class="sched-card-check">확인일 {fmt(data["checked_at"])}</p></a></li>')


def cards(items):
    return '<ul class="sched-cards">' + "".join(card(x) for x in items) + "</ul>"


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
class Page:
    def __init__(self, site, data):
        self.site, self.data = site, data
        self.src = {s.get("id"): s for s in data.get("sources") or []}
        self.template = template_of(data)

    def short(self, sid):
        s = self.src.get(sid) or {}
        return s.get("short") or s.get("name") or ""

    def fare_for(self, s, count):
        for f in priced(self.data):
            if f.get("source") == s.get("src") and (not f.get("valid_for") or f["valid_for"] == s.get("depart_date")):
                return f
        fares = priced(self.data)
        return fares[0] if count == 1 and fares else None

    def fare_text(self, f):
        return (f"{f.get('per') or '1인'} {usd(f['amount'], f.get('currency', 'USD'))}"
                f"{'부터' if f.get('price_kind') == 'from' else ''}")

    def fare_lines(self, f):
        if not f:
            return []
        tags = [f.get("occupancy") and f"{f['occupancy']} 기준", f.get("cabin"),
                "세금 포함" if f.get("tax_included") else "세금 별도",
                "팁 포함" if f.get("tip_included") else "팁 별도",
                f.get("checked_at") and f"{fmt(f['checked_at'])} 확인"]
        out = [f"요금: {self.fare_text(f)} ({' · '.join(t for t in tags if t)})"]
        krw = f.get("krw_approx") or {}
        if krw.get("amount") and krw.get("rate"):
            who = self.short(krw.get("src"))
            out.append(f"원화: {won(krw['amount'])} (1달러 {rate(krw['rate'])}원, "
                       f"{fmt(krw.get('rate_date'))}{' ' + who if who else ''} 기준)")
        if f.get("promo"):
            out.append(f"공식 페이지 혜택 표시: {f['promo']}")
        return out

    def book_link(self, s, line):
        url = (self.src.get(s.get("src")) or {}).get("url")
        if not url:
            return ""
        return (f'<p><a class="button button-primary ep-book-btn" href="{e(url)}" target="_blank" rel="noopener noreferrer" '
                f'data-track="ep_book_click">예약 문의: {e(self.short(s.get("src")) or line)} 페이지 ↗</a></p>')

    def sailing_block(self, i, s, count):
        start = d(s.get("depart_date"))
        nights = s.get("nights")
        end = d(s.get("arrive_date")) or (start + timedelta(days=int(nights)) if start and nights else None)
        when = fmt(start) + (f" → {end.strftime('%m.%d')}" if end else "") + (f" · {nights}박" if nights else "")
        a, b = s.get("embark_port") or "", s.get("disembark_port") or ""
        where = f"{a} 왕복" if a and a == b else " → ".join(x for x in (a, b) if x)
        ship = s.get("ship") or ""
        line = s.get("line") or self.data.get("line") or ""
        meta = [("배", ship + (f" · {line}" if line and line not in ship else "")), ("일정", when),
                ("타는 곳 → 내리는 곳", where)]
        rows = []
        if s.get("route"):
            rows.append("들르는 곳: " + " → ".join(s["route"]))
        rows += self.fare_lines(self.fare_for(s, count))
        name = f"{ship} · {fmt(start)} {a} 출발"
        if self.template == "rank" and count > 1:
            head = f'<span class="ep-rank">{i}위</span>{e(name)}'
        elif count > 1:
            head = f"{i}. {e(name)}"
        else:
            head = e(name)
        html_rows = "".join(f"<li>{e(r)}</li>" for r in rows)
        return (
            f'        <section class="ep-sailing">\n          <h2>{head}</h2>\n'
            '          <dl class="record-meta">'
            + "".join(f"<div><dt>{e(k)}</dt><dd>{e(v)}</dd></div>" for k, v in meta if v)
            + "</dl>\n"
            + (f"          <ul>{html_rows}</ul>\n" if html_rows else "")
            + "          " + self.book_link(s, line) + "\n        </section>"
        )

    def compare_table(self):
        """비교 틀: 일정마다 한 줄(배·출발·박·1인 요금·원화)."""
        sails = sailings_of(self.data)
        if len(sails) < 2:
            return ""
        rows = []
        for s in sails:
            f = self.fare_for(s, len(sails))
            krw = (f or {}).get("krw_approx") or {}
            rows.append([s.get("ship", ""), f"{fmt(s.get('depart_date'))} {s.get('embark_port', '')}",
                         f"{s['nights']}박" if s.get("nights") else "—", self.fare_text(f) if f else "—",
                         won(krw["amount"]) if krw.get("amount") else "—"])
        return self.site.section("한 표로 비교", self.site.table(["배", "출발", "박", "1인 요금", "원화"], rows, "일정 비교표"))

    def itinerary(self):
        rows = []
        for r in self.data.get("itinerary") or []:
            times = " · ".join(x for x in (r.get("arrive") and f"{r['arrive']} 도착", r.get("depart") and f"{r['depart']} 떠남") if x)
            x = d(r.get("date"))
            rows.append([x.strftime("%m/%d") if x else "", r.get("port", ""), times or "—"])
        if not rows:
            return ""
        return self.site.section("날짜별 일정", self.site.table(["날짜", "들르는 곳", "도착·떠나는 시각"], rows, "날짜별 일정"))

    def krw_note(self):
        basis = self.data.get("krw_basis") or {}
        if not basis.get("rate"):
            return ""
        who = self.short(basis.get("src"))
        return (f'\n          <p class="list-empty">원화는 1달러 {rate(basis["rate"])}원'
                f'({fmt(basis.get("rate_date"))}{" " + e(who) if who else ""}) 기준으로 계산했어요</p>')

    def tips(self):
        """꿀팁 틀: 체크리스트(누르면 줄이 그어진다, 저장하지 않음). 비교 포맷이면 항목표."""
        a = self.data.get("allimi") or {}
        rows = a.get("rows") or []
        if not rows:
            return ""
        if self.template == "compare" and a.get("columns"):
            cols = [plain(c) for c in a["columns"]]
            body = []
            for r in rows:
                sub = r.get("s") or []
                sub = sub if isinstance(sub, list) else [sub]
                row = [plain(r.get("k", "")), plain(r.get("v", ""))] + [plain(x) for x in sub][: len(cols) - 2]
                body.append(row + ["—"] * (len(cols) - len(row)))
            return self.site.section("한 표로 비교", self.site.table(cols, body, "꿀팁 비교표") + self.krw_note())
        items = []
        for i, r in enumerate(rows, 1):
            sub = r.get("s") or []
            sub = " · ".join(plain(x) for x in sub) if isinstance(sub, list) else plain(sub)
            items.append(f'<li><label><input type="checkbox" name="c{i}"><strong>{e(plain(r.get("k", "")))}</strong>'
                         f'<span class="ep-val">{e(plain(r.get("v", "")))}</span>'
                         + (f"<small>{e(sub)}</small>" if sub else "") + "</label></li>")
        return self.site.section("체크리스트", '<ul class="ep-check">' + "".join(items) + "</ul>" + self.krw_note())

    def summary_table(self):
        """한 일정 틀의 '한눈에'(알리미 카드와 같은 칸)."""
        a = self.data.get("allimi") or {}
        rows = a.get("rows") or []
        if not rows or a.get("columns"):
            return ""
        body = []
        for r in rows:
            v = r.get("v")
            v = " ".join(v) if isinstance(v, list) else v
            s = r.get("s")
            s = " · ".join(s) if isinstance(s, list) else s
            body.append([plain(r.get("k", "")), plain(v or "") + (f" ({plain(s)})" if s else "")])
        return self.site.section("한눈에", self.site.table(["항목", "내용"], body, "한눈에 보기"))

    def facts(self):
        rows = [[plain(f.get("label", "")), plain(f.get("text", "")), self.short(f.get("src"))]
                for f in self.data.get("facts") or [] if f.get("label") and f.get("text")
                # 배 이름·출발일만 되풀이하는 줄은 위 일정 칸에 이미 있다
                and plain(f["label"]) not in ("배", "출발")]
        if not rows:
            return ""
        return self.site.section("숫자로 보기", self.site.table(["항목", "내용", "출처"], rows, "숫자로 보기"))

    def sources(self):
        rows = []
        for s in self.data.get("sources") or []:
            if not s.get("url"):
                continue
            kind = KIND_WORD.get(s.get("official_kind"), "")
            rows.append(f'<li><a href="{e(s["url"])}" target="_blank" rel="noopener noreferrer">{e(s.get("name") or s["url"])} ↗</a>'
                        f'<span>{e(kind + " · " if kind else "")}확인일 {fmt(s.get("checked_at"))}</span></li>')
        return self.site.section("출처와 확인일", '<ul class="source-list">\n            ' + "\n            ".join(rows) + "\n          </ul>")

    def related(self):
        """같은 주제 다른 편 → 비슷한 일정(같은 지역·선사·출발 월·항구가 겹치는 편과 일정 정보)."""
        me = self.data
        others = [x for x in self.site.episodes if x is not me]
        same = [x for x in others if x["_topic"]["key"] == me["_topic"]["key"]][:3]

        def score(x):
            return (int(bool(x["_region"]) and x["_region"] == me["_region"]) * 3 +len(set(x["_lines"]) & set(me["_lines"])) * 2
                    + len(set(x["_months"]) & set(me["_months"])) * 2 + len(set(x["_ports"]) & set(me["_ports"])))
        similar = sorted((x for x in others if x not in same and score(x) > 0), key=score, reverse=True)[:3]
        out = []
        if same:
            out.append(self.site.section(f"같은 주제 다른 편 · {me['_topic']['name']}", cards(same)))
        rows = [self.site.link_row(x["_url"], x["_topic"]["tag"], plain(x["title"]), " · ".join(ship_names(x))) for x in similar]
        # 사이트의 일정 정보(공식 원문을 확인한 일정) 중 항구가 겹치는 것
        for r in self.site.by_kind.get("schedule", []):
            ports = set()
            for s in r.get("sailings") or [r]:
                ports |= {s.get("embark_port"), s.get("disembark_port"), *(s.get("route") or [])}
            common = [p for p in me["_ports"] if p in ports]
            if common and len(rows) < 5:
                rows.append(self.site.link_row(r["_url"], "일정", r.get("title", ""), f"{common[0]}에 들르는 일정"))
        if rows:
            out.append(self.site.section("비슷한 일정", '<ul class="link-rows">' + "".join(rows) + "</ul>"))
        topic = me["_topic"]
        out.append('        <section>\n          <ul class="link-rows">'
                   + self.site.link_row(f"/topic/{topic['key']}", topic["tag"], f"{topic['name']} 전체 보기")
                   + self.site.link_row("/v", "전체", "크루즈 일정 정리 전체 보기") + "</ul>\n        </section>")
        return out

    def html(self):
        data = self.data
        kind = plain((data.get("allimi") or {}).get("kind") or data["_topic"]["name"])
        scope = f'\n          <p class="scope-note">{e(data["scope_note"])}</p>' if data.get("scope_note") else ""
        topic = data["_topic"]
        hero = (
            '    <section class="page-hero info-hero">\n      <div class="narrow">\n'
            f'          <p class="eyebrow"><a href="/topic/{topic["key"]}">{e(topic["name"])}</a> · {e(kind)}</p>\n'
            f'          <h1 class="display">{e(plain(data["title"]))}</h1>\n'
            + (f'          <p class="page-hero-copy">{e(plain(data["summary"]))}</p>' if data.get("summary") else "")
            + scope + "\n"
            '          <div class="check-line"><span class="status-badge status-ok" data-status>확인했어요</span>'
            f'<span>확인일 {fmt(data["checked_at"])}</span></div>\n'
            "      </div>\n    </section>"
        )
        sails = sailings_of(data)
        if self.template == "tips" or (self.template == "compare" and not sails):
            blocks = [self.tips(), self.facts()]
        elif self.template == "compare":
            blocks = [self.compare_table()] + [self.sailing_block(i + 1, s, len(sails)) for i, s in enumerate(sails)] + [self.facts()]
        elif self.template == "rank":
            blocks = [self.sailing_block(i + 1, s, len(sails)) for i, s in enumerate(sails)] + [self.facts()]
        else:   # single
            blocks = [self.summary_table()] + [self.sailing_block(1, s, 1) for s in sails] + [self.itinerary(), self.facts()]
        blocks += [self.sources()] + self.related()
        body = "\n".join(b for b in blocks if b)
        return (f"{hero}\n"
                '    <section class="section section-paper info-section">\n      <div class="info-body">\n'
                f"{body}\n      </div>\n    </section>")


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
        site.page(data["_url"].lstrip("/"), main, f"{title} — 크루즈 일정 정리", plain(data.get("summary") or title)[:150],
                  lastmod=str(data["checked_at"])[:10])
    for t in TOPICS:
        items = [x for x in site.episodes if x["_topic"]["key"] == t["key"]]
        if not items:
            continue
        main = (
            '    <section class="page-hero">\n      <div class="narrow">\n'
            f'          <p class="eyebrow">크루즈 일정 정리 · 주제</p>\n          <h1 class="display">{e(t["name"])}</h1>\n'
            f'          <p class="page-hero-copy">{e(t["desc"])}</p>\n'
            "      </div>\n    </section>\n"
            '    <section class="section section-paper info-section">\n      <div class="info-body">\n'
            f"        <section>{chips(site, '/topic/' + t['key'])}{filter_box(items)}{cards(items)}</section>\n"
            "      </div>\n    </section>"
        )
        site.page(f"topic/{t['key']}", main, f"{t['name']} — 크루즈 일정 정리", t["desc"],
                  lastmod=max(str(x["checked_at"])[:10] for x in items))


def list_main(site, old_rows):
    """/v: 크루즈 일정 정리 전체(주제·지역·선사·출발 월로 거르기) + 예전 영상 자료(#번호)."""
    parts = []
    if site.episodes:
        parts.append(f"        <section>{chips(site, '/v')}{filter_box(site.episodes, with_topic=True)}{cards(site.episodes)}</section>")
    if old_rows:
        parts.append('        <section>\n          <h2>영상 자료 한 장 요약</h2>\n          <ul class="link-rows">'
                     + "".join(old_rows) + "</ul>\n        </section>")
    return (
        '    <section class="page-hero">\n      <div class="narrow">\n'
        '          <p class="eyebrow">릴스에서 소개한 크루즈</p>\n          <h1 class="display">크루즈 일정 정리</h1>\n'
        '          <p class="page-hero-copy">릴스에서 말한 배·날짜·항구·요금을 출처, 확인일과 함께 한곳에 모았어요</p>\n'
        '          <p class="recheck-banner" id="v-missing" hidden>찾는 주소의 페이지가 없어 전체 목록을 보여 드려요</p>\n'
        "      </div>\n    </section>\n"
        '    <section class="section section-paper info-section">\n      <div class="info-body">\n'
        + "\n".join(parts) + "\n      </div>\n    </section>\n"
        "    <script>if(location.pathname.replace(/\\/+$/,'')!=='/v'){document.getElementById('v-missing').hidden=false}</script>"
    )


def home_blocks(site, hub_block):
    """첫 화면: 최신 편 3개 + 주제마다 최근 2개."""
    if not site.episodes:
        return []
    out = [hub_block("새로 올린 크루즈", chips(site) + cards(site.episodes[:3]), "/v", "전체 보기")]
    for t in TOPICS:
        items = [x for x in site.episodes if x["_topic"]["key"] == t["key"]]
        if items and len(site.episodes) > 3:
            out.append(hub_block(t["name"], cards(items[:2]), f"/topic/{t['key']}", "더 보기"))
    return out


def check_episodes(site, log):
    for data in site.episodes:
        text = site.pages.get(data["_url"].lstrip("/") + "/index.html", "")
        if "출처와 확인일" not in text or fmt(data["checked_at"]) not in text:
            log.fail(f"{data['_url']}: 출처·확인일이 빠짐")
        if f'href="/topic/{data["_topic"]["key"]}"' not in text:
            log.fail(f"{data['_url']}: 주제 목록 링크가 빠짐")
