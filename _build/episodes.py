"""게시된 편(릴스)의 정리본 페이지 /v/<slug> 를 만든다(2026-12-14, 대장 지시 "전부 자동화").

- 입력: data/episodes/<slug>.json — 제작 저장소(otongtae-art/cruise-allimi-video)의 그 편 정보 파일에서
  화면에 쓰는 칸만 옮긴 것. 옮기는 일은 sync_episodes.py 가 한다(게시 장부 ledger/posts.json 기준).
- 화면: 배·날짜·항구·기항지·가격(조건 꼬리표)·환율 기준일·숫자·꿀팁 표·출처·예약 문의 링크.
- 콘텐츠_기준.md: 없는 칸은 줄을 빼고, "확인해 주세요" 같은 떠넘기는 문장은 쓰지 않는다.
- 주소 규칙(제작 저장소 run.mjs 의 page_url 과 같아야 한다): /v/ + slug_of(data, data_file).
"""
import html
import json
import re
from datetime import date, timedelta
from pathlib import Path

# 화면에 옮겨 오는 칸. 영상 장면(video)·게시 문구(posts)·기획(brief)은 옮기지 않는다.
KEEP = ["id", "kind", "format", "slug", "title", "summary", "status", "checked_at", "scope_note", "sources",
        "line", "ship", "depart_date", "nights", "embark_port", "disembark_port", "sailings", "itinerary",
        "fares", "facts", "allimi", "tip_items", "tip_nights", "krw_basis"]

# 제작 쪽 콘텐츠 기준(콘텐츠_기준.md 4장)과 같은 금지 문장. 하나라도 있으면 그 편 페이지를 만들지 않는다.
BANNED = ["뺐어요", "확인이 안 돼서", "안 적혀 있어서", "예약할 때 확인", "한 번 더 확인", "직접 확인",
          "이것만 확인", "이것도 확인", "다를 수 있어요", "상황에 따라", "참고하세요", "확인해 주세요"]

KIND_WORD = {"cruise_line": "크루즈 회사 공식", "cruise_line_kr_agent": "크루즈 회사가 정한 한국 판매사",
             "port": "항구", "government": "정부 기관"}


def slug_of(data, data_file=""):
    """페이지 주소 꼬리. 숫자만이면 /v/번호(정리본 번호)와 겹치므로 앞에 e- 를 붙인다."""
    raw = str(data.get("slug") or Path(str(data_file)).stem or data.get("id") or "")
    slug = re.sub(r"[^a-z0-9-]+", "-", raw.lower()).strip("-")
    return ("e-" + slug) if slug.isdigit() else slug


def trim(data, data_file, page_url):
    out = {k: data[k] for k in KEEP if k in data}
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
    man = round(float(amount) / 10000)
    return f"약 {man:,}만 원"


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
        if not (data.get("sailings") or data.get("ship") or (data.get("allimi") or {}).get("rows")):
            problems.append("배·일정·항목이 하나도 없음")
        if problems:
            log.skip(f"episodes/{path.name}", problems)
            continue
        data["_slug"] = path.stem
        data["_url"] = f"/v/{path.stem}"
        items.append(data)
    # 최근 게시가 위로
    items.sort(key=lambda x: ((x.get("_from") or {}).get("posted_at") or x.get("checked_at") or ""), reverse=True)
    return items


class Page:
    def __init__(self, site, data):
        self.site, self.data = site, data
        self.src = {s.get("id"): s for s in data.get("sources") or []}

    def short(self, sid):
        s = self.src.get(sid) or {}
        return s.get("short") or s.get("name") or ""

    # ── 일정 ──
    def sailings(self):
        data = self.data
        if data.get("sailings"):
            return data["sailings"]
        if data.get("ship") and data.get("depart_date"):
            return [{k: data.get(k) for k in ("line", "ship", "depart_date", "nights", "embark_port", "disembark_port")}
                    | {"src": (data.get("fares") or [{}])[0].get("source")}]
        return []

    def fare_for(self, s, count):
        fares = [f for f in self.data.get("fares") or [] if f.get("amount") not in (None, "")]
        for f in fares:
            if f.get("source") == s.get("src") and (not f.get("valid_for") or f["valid_for"] == s.get("depart_date")):
                return f
        return fares[0] if count == 1 and fares else None

    def fare_lines(self, f):
        if not f:
            return []
        tags = [f.get("occupancy") and f"{f['occupancy']} 기준", f.get("cabin"),
                "세금 포함" if f.get("tax_included") else "세금 별도",
                "팁 포함" if f.get("tip_included") else "팁 별도",
                f.get("checked_at") and f"{fmt(f['checked_at'])} 확인"]
        out = [f"요금: {f.get('per') or '1인'} {usd(f['amount'], f.get('currency', 'USD'))}"
               f"{'부터' if f.get('price_kind') == 'from' else ''} ({' · '.join(t for t in tags if t)})"]
        krw = f.get("krw_approx") or {}
        if krw.get("amount") and krw.get("rate"):
            who = self.short(krw.get("src"))
            out.append(f"원화: {won(krw['amount'])} (1달러 {rate(krw['rate'])}원, "
                       f"{fmt(krw.get('rate_date'))}{' ' + who if who else ''} 기준)")
        if f.get("promo"):
            out.append(f"공식 페이지 혜택 표시: {f['promo']}")
        return out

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
        url = (self.src.get(s.get("src")) or {}).get("url")
        head = f"{i}. {ship} · {fmt(start)} {a} 출발" if count > 1 else f"{ship} · {fmt(start)} {a} 출발"
        html_rows = "".join(f"<li>{e(r)}</li>" for r in rows)
        book = ""
        if url:
            book = (f'\n          <p><a class="button button-primary" href="{e(url)}" target="_blank" rel="noopener noreferrer" '
                    f'data-track="ep_book_click">예약 문의: {e(self.short(s.get("src")) or line)} 페이지 ↗</a></p>')
        return (
            f"        <section>\n          <h2>{e(head)}</h2>\n"
            '          <dl class="record-meta">'
            + "".join(f"<div><dt>{e(k)}</dt><dd>{e(v)}</dd></div>" for k, v in meta if v)
            + "</dl>\n"
            + (f"          <ul>{html_rows}</ul>" if html_rows else "")
            + book + "\n        </section>"
        )

    def itinerary(self):
        rows = []
        for r in self.data.get("itinerary") or []:
            times = " · ".join(x for x in (r.get("arrive") and f"{r['arrive']} 도착", r.get("depart") and f"{r['depart']} 떠남") if x)
            x = d(r.get("date"))
            rows.append([x.strftime("%m/%d") if x else "", r.get("port", ""), times or "—"])
        if not rows:
            return ""
        return self.site.section("날짜별 일정", self.site.table(["날짜", "들르는 곳", "도착·떠나는 시각"], rows, "날짜별 일정"))

    # ── 한눈에(알리미 카드) / 꿀팁 표 ──
    def allimi(self):
        a = self.data.get("allimi") or {}
        rows = a.get("rows") or []
        if not rows:
            return ""
        if a.get("columns"):     # 꿀팁 편: 항목표
            cols = [plain(c) for c in a["columns"]]
            body = []
            for r in rows:
                sub = r.get("s") or []
                sub = sub if isinstance(sub, list) else [sub]
                body.append([plain(r.get("k", "")), plain(r.get("v", ""))] + [plain(x) for x in sub][: len(cols) - 2])
            body = [row + ["—"] * (len(cols) - len(row)) for row in body]
            note = ""
            basis = self.data.get("krw_basis") or {}
            if basis.get("rate"):
                note = (f'\n          <p class="list-empty">원화는 1달러 {rate(basis["rate"])}원'
                        f'({fmt(basis.get("rate_date"))}{" " + e(self.short(basis.get("src"))) if self.short(basis.get("src")) else ""}) 기준으로 계산했어요</p>')
            return self.site.section("꿀팁 한눈에", self.site.table(cols, body, "꿀팁 항목표") + note)
        if len(self.sailings()) > 1:   # 여러 일정 편은 아래 일정마다 따로 보여 준다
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

    def html(self):
        data = self.data
        kind = plain((data.get("allimi") or {}).get("kind") or "정리본")
        scope = f'\n          <p class="scope-note">{e(data["scope_note"])}</p>' if data.get("scope_note") else ""
        hero = (
            '    <section class="page-hero info-hero">\n      <div class="narrow">\n'
            f'          <p class="eyebrow">{e(kind)} · 정리본</p>\n'
            f'          <h1 class="display">{e(plain(data["title"]))}</h1>\n'
            + (f'          <p class="page-hero-copy">{e(plain(data["summary"]))}</p>' if data.get("summary") else "")
            + scope + "\n"
            '          <div class="check-line"><span class="status-badge status-ok" data-status>확인했어요</span>'
            f'<span>확인일 {fmt(data["checked_at"])}</span></div>\n'
            "      </div>\n    </section>"
        )
        sails = self.sailings()
        blocks = [self.allimi()] + [self.sailing_block(i + 1, s, len(sails)) for i, s in enumerate(sails)]
        blocks += [self.itinerary() if len(sails) <= 1 else "", self.facts(), self.sources()]
        more = ('        <section>\n          <ul class="link-rows">'
                + self.site.link_row("/schedule", "일정", "다른 출발 일정 보기")
                + self.site.link_row("/v", "정리본", "정리본 전체 보기") + "</ul>\n        </section>")
        body = "\n".join(b for b in blocks + [more] if b)
        return (f"{hero}\n"
                '    <section class="section section-paper info-section">\n      <div class="info-body">\n'
                f"{body}\n      </div>\n    </section>")


def render_episodes(site):
    """site.episodes 마다 /v/<slug> 한 장. 금지 문장이 섞이면 그 편은 만들지 않는다."""
    made = []
    for data in site.episodes:
        main = Page(site, data).html()
        text = re.sub(r"<[^>]+>", " ", main)
        hit = [p for p in BANNED if p in text]
        if hit:
            site.log.warn(f"정리본 {data['_url']}: 금지 문장({', '.join(hit)})이 있어 페이지를 만들지 않음")
            continue
        title = plain(data["title"])
        desc = plain(data.get("summary") or title)[:150]
        site.page(data["_url"].lstrip("/"), main, f"{title} — 정리본", desc, lastmod=str(data["checked_at"])[:10])
        made.append(data)
    site.episodes = made


def check_episodes(site, log):
    for data in site.episodes:
        text = site.pages.get(data["_url"].lstrip("/") + "/index.html", "")
        if "출처와 확인일" not in text or fmt(data["checked_at"]) not in text:
            log.fail(f"정리본 {data['_url']}: 출처·확인일이 빠짐")
