"""글 칸 /guide/<이름> (2026-12-26 대표 "시스템 개발 끌어올수 있는대로 끌어와 끝까지 전부다 진행해").

출발지·여행지마다 일정과 가격을 한 장으로 정리한 글. 사람이 쓰지 않는다. 어떤 글을 만들지, 연도, 횟수, 배, 들르는 곳,
요금, 묻고 답하기까지 모두 그날 일정 목록과 오늘 날짜로 계산한다. 목록이 바뀌면 글도 바뀌고 지난 일정은 저절로 빠진다.
주소만 그대로다: 한 번 만든 글은 일정이 하나라도 남아 있으면 계속 둔다(검색에서 온 손님이 빈 화면을 보지 않게).

요금은 찾기 화면과 같은 함수(EP.low_amt·low_cond·low_tax)로 고른다. 두 화면의 값이 어긋나지 않는다.
"""
import hashlib
import json
import re
from collections import Counter
from pathlib import Path
from urllib.parse import quote

import affiliate as AF
import episodes as EP
import fields as F
from sync_ports import SCENIC, km

e = EP.e
HERE = Path(__file__).resolve().parent
KOREA_MIN, PORT_MIN, REGION_MIN, SHORT = 5, 150, 60, 3      # 글을 새로 만드는 최소 일정 수, 짧은 크루즈의 박수
NEAR = 5000                                                  # 외국 항구는 한국 항구에서 이 거리(km) 안만
GUIDES = ("/guide/whats-included", "/guide/cabin-types")       # 글 끝에서 잇는 기초 설명(있을 때만)
OFTEN = 20                                                   # 이보다 많이 떠나는 배는 날짜를 다 적지 않고 요일로 묶는다

# 고정 허용 시작: 주소에 쓰는 영어 이름 사전(변하지 않는 사실). 여기 없는 곳은 글을 만들지 않고 로그에 남긴다
PORT_SLUG = {"부산": "busan", "인천": "incheon", "제주": "jeju", "서귀포": "seogwipo", "여수": "yeosu", "속초": "sokcho", "포항": "pohang",
             "싱가포르": "singapore", "도쿄": "tokyo", "요코하마": "yokohama", "고베": "kobe", "오사카": "osaka", "후쿠오카": "fukuoka", "나하": "naha",
             "상하이": "shanghai", "홍콩": "hong-kong", "지룽(타이베이)": "keelung", "톈진(베이징)": "tianjin", "광저우": "guangzhou", "마닐라": "manila", "방콕": "bangkok"}
REGION_SLUG = {"일본": "japan", "동남아·아시아": "asia", "중국·대만·홍콩": "china-taiwan-hong-kong", "카리브": "caribbean", "지중해": "mediterranean",
               "알래스카": "alaska", "북유럽": "northern-europe", "대서양 유럽": "atlantic-europe", "호주·뉴질랜드": "australia-new-zealand",
               "멕시코": "mexico", "하와이": "hawaii", "남미": "south-america", "캐나다·뉴잉글랜드": "canada-new-england", "중동": "middle-east"}
CALL = {"카리브": "카리브해"}          # 사람들이 부르는 이름
HOME_LAND = "대한민국"
# 고정 허용 끝


DOT = "\u00a0· "          # 가운뎃점이 줄 맨 앞으로 내려가지 않게


# ── 글자 도우미 ─────────────────────────────────────────────────────────
def cut(p):
    return re.sub(r"\(.*?\)", "", p or "").strip()


def josa(word, a, b):
    """받침이 있으면 a, 없으면 b를 붙인다. 괄호 안은 읽지 않는다."""
    ch = re.sub(r"[^가-힣0-9A-Za-z]", "", cut(word))[-1:]
    if "가" <= ch <= "힣":
        has = (ord(ch) - 0xAC00) % 28 > 0
    else:
        has = ch in "013678" if ch.isdigit() else ch.lower() in "lmnr"
    return f"{word}{a if has else b}"


def be(word):
    """'제주예요', '지룽이에요'."""
    return josa(word, "이에요", "예요")


def krw(won):
    return EP.money_krw({"amount": won, "currency": "KRW"}, None)


def ro(word):
    """'부산으로', '도쿄로', '서울로'."""
    ch = re.sub(r"[^가-힣]", "", cut(word))[-1:]
    end = (ord(ch) - 0xAC00) % 28 if ch else 0
    return f"{word}{'로' if end in (0, 8) else '으로'}"


def names(xs, most=3):
    """'가, 나, 다' / 많으면 앞의 몇 개만."""
    return ", ".join(xs[:most])


def day_word(value, year=False):
    x = EP.d(value)
    return (f"{x.year}년 " if year else "") + f"{x.month}월 {x.day}일 {EP.WEEK[x.weekday()]}요일"


def month_word(ym, year=True):
    return (f"{ym[:4]}년\u00a0" if year else "") + f"{int(ym[5:7])}월"


def month_list(ms):
    """'2027년 1월, 2월, 4월'. 같은 해는 한 번만 적는다."""
    return ", ".join(month_word(m, i == 0 or ms[i - 1][:4] != m[:4]) for i, m in enumerate(ms))


# ── 일정 묶음에서 읽는 것 ───────────────────────────────────────────────
def low(rows):
    return min(EP.steady_rows(rows), key=EP.low_amt)


def price(r):
    """(1인 최저 요금, 조건). 결과 카드와 같은 값. 달러를 오늘 환율로 바꾼 값이면 '약'."""
    f = r["fares"][0]
    won = EP.low_amt(r) < f["amt"] or f.get("won")
    return ("약\u00a0" if r.get("rate") and not won else "") + EP.krw_from(r), EP.low_cond(r) or EP.low_tax(r)


def group(rows, key):
    """많은 순으로 묶는다."""
    g = {}
    for r in rows:
        g.setdefault(key(r), []).append(r)
    return sorted(g.items(), key=lambda kv: (-len(kv[1]), str(kv[0])))


def nights(rows):
    """'1박·2박', '7~14박'. 육지 관광이 붙은 상품은 박수가 섞이지 않게 배만 타는 일정부터 본다."""
    ns = sorted({r["nights"] for r in rows if not r.get("ct")} or {r["nights"] for r in rows})
    return "·".join(f"{n}박" for n in ns) if len(ns) <= 3 else f"{ns[0]}~{ns[-1]}박"


def stops_of(r):
    """그 일정이 들르는 곳을 순서대로(타는 곳, 바라보기만 하는 곳, 우리말 이름이 아직 없는 곳은 뺀다)."""
    ps = [p for p in dict.fromkeys([*r["route"][1:], r["end"]]) if p and p != r["port"] and not SCENIC.search(p) and re.search("[가-힣]", p)]
    return list(dict.fromkeys(cut(p) for p in ps))


def visits(rows):
    """들르는 곳 → 일정 수."""
    c = Counter()
    for r in rows:
        c.update(stops_of(r))
    return c


def span(rows):
    ms = sorted({r["date"][:7] for r in rows})
    return month_word(ms[0]) if len(ms) == 1 else f"{month_word(ms[0])}~{month_word(ms[-1], ms[0][:4] != ms[-1][:4])}"


def season(rows):
    """떠나는 철: '5월부터 9월까지' / '일 년 내내'. 띄엄띄엄이면 빈 글."""
    ms = {int(r["date"][5:7]) for r in rows}
    if len(ms) >= 11:
        return "일 년 내내"
    start = [m for m in ms if (m - 2) % 12 + 1 not in ms]
    if len(start) != 1:
        return ""
    end = (start[0] + len(ms) - 2) % 12 + 1
    return f"{start[0]}월부터 {end}월까지" if len(ms) > 1 else f"{start[0]}월에"


def tax_count(rows):
    c = Counter(EP.low_tax(r) for r in rows)
    return c.get("세금 포함", 0), c.get("세금 별도", 0)


# ── 어떤 글을 만들까 ────────────────────────────────────────────────────
def plan(site, rows, was=()):
    """오늘 자료로 만들 글: 한국 항구 → 짧은 크루즈 → 여행지(많은 순) → 한국에서 가까운 외국 항구(많은 순)."""
    if not rows:
        return []
    year = site.today.year + (site.today.month >= 10)      # 10월부터는 내년 글. 사람들이 이듬해 일정을 찾기 시작하는 때다
    if not any(int(r["date"][:4]) <= year for r in rows):
        year = int(rows[0]["date"][:4])
    now, geo, regions = [r for r in rows if int(r["date"][:4]) <= year], EP.ports_geo(), {r["region"] for r in rows}
    home = [g["ll"] for p, g in geo.items() if g and g.get("ll") and EP.is_korea(p)]
    out, skipped = [], []

    def add(kind, key, name, slug, rs, whole, least, q):
        path = f"guide/{slug}"
        if not rs or not (len(rs) >= least or f"{path}/index.html" in was):
            return
        out.append({"kind": kind, "key": key, "name": name, "path": path, "rows": rs, "all": whole, "year": year, "q": q})

    ports = [p for p, _ in Counter(r["port"] for r in now).most_common()]
    lands = Counter(g for r in now for g in dict.fromkeys(EP.regs(r, regions)))
    by_port = lambda rs, p: [r for r in rs if r["port"] == p]
    for korea in (True, False):
        for p in ports:
            ll = (geo.get(p) or {}).get("ll")
            if EP.is_korea(p) != korea or not (korea or (ll and home and min(km(ll, h) for h in home) <= NEAR)):
                continue
            rs, least = by_port(now, p), KOREA_MIN if korea else PORT_MIN
            if p not in PORT_SLUG:
                skipped += [p] if len(rs) >= least else []
                continue
            add("port", p, f"{cut(p)} 출발 크루즈", f"cruise-from-{PORT_SLUG[p]}", rs, by_port(rows, p), least, f"port={quote(p)}")
        if korea:
            few = lambda rs: [r for r in rs if r["nights"] <= SHORT]
            add("short", "", "짧은 크루즈", "short-cruise", few(now), few(rows), REGION_MIN, f"nmin=1&nmax={SHORT}")
            for g, n in lands.most_common():
                if g not in REGION_SLUG:
                    skipped += [g] if n >= REGION_MIN and g != "그 밖의 지역" and not EP.is_korea(g) else []
                    continue
                of = lambda rs, g=g: [r for r in rs if g in EP.regs(r, regions)]
                add("region", g, f"{CALL.get(g, g)} 크루즈", f"{REGION_SLUG[g]}-cruise", of(now), of(rows), REGION_MIN, f"region={quote(g)}")
    for x in skipped:
        site.log.warn(f"글 칸: {x} 일정이 많은데 주소에 쓸 영어 이름이 없어 글을 만들지 않음(articles.py 이름 사전)")
    for a in out:
        a["url"] = "/" + a["path"]
        a["title"] = f"{a['name']}, {year}년 일정과 가격"
        a["checked"] = max((r["checked"] for r in a["rows"] if r["checked"]), default=site.today.isoformat())
        a["photo"] = photo_of(a, {x["photo"][0] for x in out if x.get("photo")})
    return out


def photo_of(a, used):
    """글 사진: 그 여행지의 사진이 있으면 그것(항구는 사진 설명에 그 항구 이름이 있을 때만), 없으면 가장 싼 일정의 배 사진. 앞의 글이 쓴 사진은 되도록 피한다."""
    shots = EP.photo_copies.places()
    allowed = lambda p: EP.photo_copies.allowed(p)
    if a["kind"] == "region":
        hit = [p for p in shots.get(a["key"], []) if allowed(p)]
    else:
        hit = [p for v in shots.values() for p in v if a["key"] and cut(a["key"]) in str(p.get("subject") or "") and allowed(p)]
    if hit:
        p = next((p for p in hit if EP.photo_copies.pick(p) not in used), hit[0])
        return EP.photo_copies.pick(p), str(p.get("subject") or "")
    ships = [r for r in sorted(EP.steady_rows(a["rows"]), key=EP.low_amt) if r["photo"]]
    r = next((r for r in ships if r["photo"] not in used), ships[0] if ships else None)
    return (r["photo"], r.get("ps") or r["ship"]) if r else ("", "")


# ── 글의 조각 ──────────────────────────────────────────────────────────
def sec(title, inner, lead=""):
    return (f'<section class="ar-s"><h2>{e(title)}</h2>' + (f'<p class="ar-p">{lead}</p>' if lead else "") + f"{inner}</section>") if inner else ""


def group_card(title, when, way, via, rows, href, shot=""):
    """묶음 하나(배·항구·박수)의 카드. 찾기 결과 카드와 같은 모양."""
    won, cond = price(low(rows))
    src = shot or next((r["photo"] for r in sorted(rows, key=EP.low_amt) if r["photo"]), "")
    img = f'<img src="{e(src)}" alt="" width="480" height="320" loading="lazy" decoding="async">' if src else f'<span class="rw-no">{EP.SHIP_ICON}</span>'
    return (f'<li class="rw"><a class="rw-a" href="{e(href)}"><span class="rw-ph">{img}</span><span class="rw-m"><b class="rw-ship">{e(title)}</b>'
            f'<span class="rw-when">{e(when)}</span><span class="rw-way">{e(way)}</span><span class="rw-via">{e(via)}</span></span>'
            f'<span class="rw-p"><b>{won}부터</b><small class="rw-tax">{" · ".join(x for x in ("1인", cond) if x)}</small></span></a></li>')


def ship_cards(a, most=8):
    out = []
    for ship, rs in group(a["rows"], lambda r: r["ship"])[:most]:
        to = [p for p, _ in visits(rs).most_common(4)]
        q = f"/find?ship={quote(ship)}&{a['q']}&sort=date" if a["kind"] == "port" else f"/find?ship={quote(ship)}&sort=date"
        out.append(group_card(ship, f"{nights(rs)} · 일정 {len(rs):,}개", span(rs), DOT.join(to), rs, q))
    return '<ol class="rw-l ar-g">' + "".join(out) + "</ol>"


def port_cards(a, most=6):
    geo, out, used = EP.ports_geo(), [], set()
    for p, rs in group(a["rows"], lambda r: r["port"])[:most]:
        land = (geo.get(p) or {}).get("country") or ""
        ships = [s for s, _ in group(rs, lambda r: r["ship"])]
        shot = next((r["photo"] for r in sorted(rs, key=EP.low_amt) if r["photo"] and r["photo"] not in used), "")
        used.add(shot)
        out.append(group_card(cut(p) + (f" · {land}" if land and land != cut(p) else ""), f"{nights(rs)} · 일정 {len(rs):,}개", span(rs),
                              names(ships, 2) + (f" 등 {len(ships)}척" if len(ships) > 2 else ""), rs, f"/find?port={quote(p)}&{a['q']}", shot))
    return '<ol class="rw-l ar-g">' + "".join(out) + "</ol>"


def night_cards(a):
    out = []
    for n, rs in sorted(group(a["rows"], lambda r: r["nights"])):
        ps = [cut(p) for p, _ in group(rs, lambda r: r["port"])]
        out.append(group_card(f"{n}박 {n + 1}일", f"일정 {len(rs):,}개", span(rs), f"{names(ps, 3)} 출발", rs, f"/find?nmin={n}&nmax={n}"))
    return '<ol class="rw-l ar-g">' + "".join(out) + "</ol>"


def months(a):
    """(달마다 칸, 가장 싼 달 한 줄)."""
    by = sorted(group(a["rows"], lambda r: r["date"][:7]))
    if len(by) < 2:
        return "", ""
    amt = {m: EP.low_amt(low(rs)) for m, rs in by}
    least = min(amt.values())
    best = [m for m in amt if amt[m] <= least + .01]
    if len(best) > 3:
        best = []
    ships = group(a["rows"], lambda r: r["ship"])
    cells = []
    for i, (m, rs) in enumerate(by):
        won, cond = price(low(rs))
        year = i == 0 or m[5:] == "01"
        cells.append(f'<li{" class=is-low" if m in best else ""}><a href="/find?{e(a["q"])}&amp;month={m}"><b>{month_word(m, year)}</b>'
                     f'<span>{won}~</span><small>일정 {len(rs):,}개</small></a></li>')
    if best:
        won, cond = price(low(dict(by)[best[0]]))
        lead = f"가장 싼 달은 {month_list(best)}이에요. 1인 {won}부터예요{f'({cond})' if cond else ''}."
    else:
        lead = ", ".join(f"{josa(s, '은', '는')} {when_months(rs)}" for s, rs in ships) + " 떠나요." if len(ships) <= 5 else ""
    return f'<ol class="ar-m">{"".join(cells)}</ol>', e(lead)


def when_months(rows):
    """배 한 척이 떠나는 달: '12월부터 9월까지', '1월·2월·8월에'."""
    ms = sorted({r["date"][:7] for r in rows})
    at = [int(m[:4]) * 12 + int(m[5:7]) for m in ms]
    if len(ms) >= 4 and at[-1] - at[0] == len(at) - 1:
        return f"{month_word(ms[0], False)}부터 {month_word(ms[-1], False)}까지"
    return "·".join(month_word(m, False) for m in ms) + "에"


def line(r, port=False):
    """날짜 한 줄(첫 화면 '새로 들어온 크루즈'와 같은 모양). port 이면 타는 곳을 먼저 적는다."""
    x, (won, cond), via = EP.d(r["date"]), price(r), stops_of(r)
    head = [f"{cut(r['port'])} 출발"] if port or not via else []
    ways = [DOT.join([*head, EP.nights_word(r)])] + ([DOT.join(via)] if via else [])
    if not head:
        ways = [DOT.join(ways)]
    return (f'<li data-day="{r["date"]}"><a href="/find/trip?id={r["id"]}"><span class="rs-d"><b>{x.month}.{x.day}</b><small>{x.year} {EP.WEEK[x.weekday()]}</small></span>'
            f'<span class="rs-m"><b>{e(r["ship"])}</b>{"".join(f"<small>{e(w)}</small>" for w in ways)}</span>'
            f'<span class="rs-p"><b>{won}</b><small>{" · ".join(z for z in ("1인", cond) if z)}</small></span>{EP.CHEVRON}</a></li>')


def rhythm(rows):
    """자주 떠나는 배의 요일: '2박은 화·목·일요일, 1박은 토요일'."""
    out = []
    for n, rs in group(rows, lambda r: r["nights"]):
        c = Counter(EP.d(r["date"]).weekday() for r in rs)
        ds = [EP.WEEK[w] for w in range(7) if c.get(w, 0) >= len(rs) * .12]
        if ds and len(ds) < 6:
            out.append(f"{n}박은 {'·'.join(ds)}요일")
    return ", ".join(out)


def dates(a):
    """한국 항구: 떠나는 날짜 전부. 자주 떠나는 배는 요일과 가까운 날짜 넷만."""
    often, rare = [], []
    for ship, rs in group(a["rows"], lambda r: r["ship"]):
        (often if len(rs) > OFTEN else rare).append((ship, rs))
    out = ""
    for ship, rs in often:
        when = rhythm(rs)
        out += (f'<div class="ar-o"><h3>{e(ship)}</h3><p class="ar-p">' + (f"{when}에 떠나요. " if when else "") + f"가장 가까운 날짜부터 {min(4, len(rs))}개예요.</p>"
                f'<ul class="rs-list">{"".join(line(r) for r in rs[:4])}</ul>'
                f'<a class="ar-more" href="/find?ship={quote(ship)}&amp;{e(a["q"])}&amp;sort=date">{e(ship)} {len(rs):,}개 모두 보기</a></div>')
    rest = sorted((r for _, rs in rare for r in rs), key=lambda r: r["date"])
    if rest:
        out += (f'<div class="ar-o"><h3>{"다른 배" if often else "날짜별 일정"} {len(rest)}개</h3>' if often else "") + f'<ul class="rs-list">{"".join(line(r) for r in rest[:40])}</ul>' + ("</div>" if often else "")
    return out


def few(rows, most=5):
    """같은 배만 줄줄이 나오지 않게 배마다 하나씩 먼저."""
    seen, first, rest = set(), [], []
    for r in rows:
        (rest if r["ship"] in seen else first).append(r)
        seen.add(r["ship"])
    return (first + rest)[:most]


def picks(a):
    cheap = few(sorted(EP.steady_rows(a["rows"]), key=lambda r: (EP.low_amt(r), r["date"])))
    soon = few(a["rows"])
    draw = lambda rs: f'<ul class="rs-list">{"".join(line(r, a["kind"] != "port") for r in rs)}</ul>'
    return (sec("1인 요금이 싼 일정", draw(cheap), "배마다 하나씩, 싼 것부터예요.") + sec("가장 먼저 떠나는 일정", draw(soon), "배마다 하나씩, 빠른 날짜부터예요."))


def rooms(a):
    """방 하나를 몇 명이 쓰는지에 따라 요금이 갈리는 배(원화로 방마다 파는 배)."""
    r = low(a["rows"])
    fs = [f for f in r["fares"] if f.get("won") and f.get("on")]
    if len(fs) < 3:
        return ""
    rows = "".join(f'<tr><th scope="row">{e(f["cabin_ko"] or "방")}</th><td>{f["on"]}명</td><td><b>{krw(f["won"])}</b></td></tr>'
                   for f in sorted(fs, key=lambda f: f["won"]))
    two = min((f["won"] for f in fs if f["on"] == 2), default=None)
    lead = f"같은 배라도 방 하나를 몇 명이 나눠 쓰는지에 따라 1인 요금이 달라요." + (
        f" 둘이 방 하나를 쓰면 1인 {krw(two)}부터예요." if two else "")
    return sec(f'{r["ship"]} {EP.nights_word(r)}, 방마다 1인 요금',
               f'<table class="ar-t"><thead><tr><th scope="col">방</th><th scope="col">쓰는 사람</th><th scope="col">1인{" · " + EP.low_tax(r) if EP.low_tax(r) else ""}</th></tr></thead><tbody>{rows}</tbody></table>', lead)


INC = {"flight": "항공", "hotel": "숙박", "tip": "팁", "guide": "인솔자", "tax": "세금", "tour": "관광", "visa": "비자", "insurance": "보험"}


def pairs(site, a, most=6):
    """같은 배·같은 날의 배만 타는 요금과 여행사 상품. 여러 명이 한 방을 채우는 요금은 조건이 달라 견주지 않는다."""
    ship = {(r["ship"], r["date"]): r for r in a["rows"] if not EP.low_cond(r)}
    got = [(ship[(p["ship"], p["date"])], p["sel"][0]) for p in packages(site) if p["port"] == a["key"] and not p.get("hd") and (p["ship"], p["date"]) in ship]
    if len(got) < 2:
        return ""
    out = []
    for r, x in sorted(got, key=lambda g: g[0]["date"])[:most]:
        won, cond = price(r)
        inc = "·".join(INC[k] for k in x["inc"] if k in INC)
        day = EP.d(r["date"])
        out.append(f'<li><p><b>{e(r["ship"])}</b> {day.year}년 {day.month}월 {day.day}일 · {EP.nights_word(r)}</p><dl><div><dt>배만</dt><dd><b>{won}</b><small>{e(cond)}</small></dd></div>'
                   f'<div><dt>{e(x["n"])}</dt><dd><b>{krw(x["krw"])}</b><small>{e(inc + " 포함" if inc else "")}</small></dd></div></dl></li>')
    return sec("배만 탈 때와 여행사 상품", f'<ul class="ar-v">{"".join(out)}</ul>', "같은 배, 같은 날의 1인 요금을 나란히 놓았어요.")


def stops(a, most=12):
    v = visits(a["rows"]).most_common(most)
    if len(v) < 4:
        return ""
    return sec("많이 들르는 곳", '<ul class="ar-c">' + "".join(f"<li><b>{e(p)}</b> {n:,}개</li>" for p, n in v) + "</ul>", "숫자는 그곳에 들르는 일정 수예요.")


def for_two(rows):
    """둘이 방 하나를 쓸 때 가장 싼 요금: (1인 원화, 일정, 세금 글)."""
    best = None
    for r in EP.steady_rows(rows):
        for f in r["fares"]:
            won = (f.get("won") or f["amt"] * r["rate"]) if f.get("occ") == "2인 1실" and r.get("rate") else None
            if won and (not best or won < best[0]):
                best = (won, r, {True: "세금 포함", False: "세금 별도"}.get(f.get("tax"), ""), bool(f.get("won")))
    return best


def answers(a):
    """묻고 답하기. 질문은 종류마다 같고 답은 모두 자료에서 나온다. 자료로 답할 수 없는 질문은 싣지 않는다."""
    rows, geo, out = a["rows"], EP.ports_geo(), []
    here = cut(a["key"])
    if a["kind"] == "port":
        home = (geo.get(a["key"]) or {}).get("country") or (HOME_LAND if EP.is_korea(a["key"]) else "")
        lands = Counter(c for r in rows for c in r["cty"] if c != home)
        top = [p for p, _ in visits(rows).most_common(3)]
        if lands and top:
            out.append((f"{here}에서 타면 어느 나라에 가요?", ", ".join(f"{c} {n:,}개" for c, n in lands.most_common(5)) + f" 일정이 있어요. 가장 많이 들르는 곳은 {be(names(top))}."))
    else:
        korea = [r for r in a["all"] if r["korea"]]
        if korea:
            won, cond = price(low(korea))
            out.append(("한국에서 바로 탈 수 있어요?", f"네. {names([cut(p) for p, _ in group(korea, lambda r: r['port'])])}에서 떠나는 일정이 {len(korea):,}개 있어요. 1인 {won}부터예요{f'({cond})' if cond else ''}."))
    two = for_two(rows)
    if two:
        won, r, tax, exact = two
        out.append(("둘이 타면 모두 얼마예요?", f"2명에 {'' if exact else '약\u00a0'}{krw(won * 2)}부터예요{f'({tax})' if tax else ''}. {josa(r['ship'], '을', '를')} {EP.nights_word(r)} 타고 둘이 방 하나를 쓸 때 요금이에요."))
    plain, land = Counter(r["nights"] for r in rows if not r.get("ct")), sum(1 for r in rows if r.get("ct"))
    if len(plain) > 1 and a["kind"] != "short":
        ns = plain.most_common(4)
        out.append(("며칠짜리가 많아요?", ("배만 타는 일정은 " if land else "") + ", ".join(f"{n}박 {c:,}개" for n, c in ns)
                    + ("예요." if len(plain) <= 4 else f" 순이에요. 가장 긴 건 {max(plain)}박이에요.") + (f" 육지 관광까지 묶인 일정도 {land:,}개 있어요." if land else "")))
    if a["kind"] != "short":
        back = sum(1 for r in rows if r["end"] == r["port"])
        away = Counter(cut(r["end"]) for r in rows if r["end"] and r["end"] != r["port"])
        if back and not away:
            out.append(("탄 곳으로 다시 돌아와요?", f"네, 모두 {ro(here) if here else '탄 곳으로'} 돌아와요."))
        elif away:
            where = f"내리는 곳은 {be(names([p for p, _ in away.most_common(3)]))}. " if a["kind"] == "port" else ""
            out.append(("탄 곳으로 다시 돌아와요?", (f"{ro(here) if a['kind'] == 'port' else '탄 곳으로'} 돌아오는 일정이 {back:,}개, " if back else "") + f"다른 항구에서 내리는 일정이 {sum(away.values()):,}개예요. "
                        f"{where}이때는 집에 오는 비행기를 내리는 도시에서 끊어야 해요."))
    inside, extra = tax_count(rows)
    if inside + extra >= len(rows) * .6:
        out.append(("요금에 세금이 들어 있어요?", f"세금까지 든 요금이 {inside:,}개, 세금을 따로 내는 요금이 {extra:,}개예요. 요금 밑에 어느 쪽인지 적어 뒀어요." if inside and extra else
                    "네, 세금까지 든 요금이에요." if inside else "세금은 따로 내는 요금이에요."))
    return out


def others(site, a, most=12):
    xs = [x for x in site.articles if x is not a]
    same = [x for x in xs if x["kind"] == a["kind"]]
    return (same + [x for x in xs if x not in same])[:most]


def link_list(site, xs):
    """글로 가는 줄: 이름과 1인 최저 요금."""
    out = []
    for x in xs:
        won, cond = price(low(x["rows"]))
        out.append(f'<li><a href="{x["url"]}"><b>{e(x["name"])}</b><span>{won}부터{f"<small>{e(cond)}</small>" if cond else ""}</span></a></li>')
    return f'<ul class="ar-l">{"".join(out)}</ul>'


# ── 글 하나 ────────────────────────────────────────────────────────────
def facts(site, a):
    rows, best = a["rows"], low(a["rows"])
    won, cond = price(best)
    first, (won1, _) = rows[0], price(rows[0])
    at = lambda r: "" if a["kind"] == "port" else f"{cut(r['port'])} 출발 · "
    find = "/find?" + a["q"]
    x = cheap_package(site, a)
    cells = [("배만 탈 때 가장 싼 요금" if x else "가장 싼 요금", f"{won}부터", best["ship"], f'{at(best)}{EP.nights_word(best)}{" · " + cond if cond else ""}', f'/find/trip?id={best["id"]}')]
    if x:
        s = x["sel"][0]
        inc = "·".join(INC[k] for k in s["inc"] if k in INC)
        cells.append(("여행사 상품 가운데 가장 싼 요금", f"{krw(s['krw'])}부터", f"{s['n']} · {x['ship']}", f"{x['nights']}박 · {EP.kdate(x['date'])} 출발" + (f" · {inc} 포함" if inc else ""), find))
    cells += [("가장 빠른 출발", EP.kdate(first["date"]), first["ship"], f"{at(first)}{EP.nights_word(first)} · {won1}부터", f'/find/trip?id={first["id"]}'),
              ("지금 나온 일정", f"{len(rows):,}개", f"배 {len({r['ship'] for r in rows})}척", span(rows), find)]
    return f'<ul class="ar-f is-{len(cells)}">' + "".join(
        f'<li><a href="{e(u)}"><span>{e(t)}</span><b>{b}</b><strong>{e(s)}</strong><small>{e(x)}</small></a></li>' for t, b, s, x, u in cells) + "</ul>"


def packages(site):
    if not hasattr(site, "pk"):
        site.pk = EP.package_rows(site)
    return site.pk


def cheap_package(site, a):
    """한국 항구에서 떠나는 여행사 상품 가운데 가장 싼 것."""
    pk = [p for p in packages(site) if a["kind"] == "port" and EP.is_korea(a["key"]) and p["port"] == a["key"] and not p.get("hd") and int(p["date"][:4]) <= a["year"]]
    return min(pk, key=lambda p: p["sel"][0]["krw"]) if pk else None


def lead(site, a):
    rows, y, best = a["rows"], a["year"], low(a["rows"])
    ships = [s for s, _ in group(rows, lambda r: r["ship"])]
    won, cond = price(best)
    fleet = f"배는 {names(ships, 4)} {len(ships)}척이에요." if 1 < len(ships) <= 4 else f"배는 {ships[0]} 한 척이에요." if len(ships) == 1 else f"{names(ships)}처럼 배 {len(ships)}척을 고를 수 있어요."
    cheap = f"가장 싼 건 {best['ship']} {EP.nights_word(best)}으로 1인 {won}부터예요{f'({cond})' if cond else ''}."
    if a["kind"] == "port":
        head = f"{cut(a['key'])}에서 {y}년 말까지 떠나는 크루즈 가운데 날짜와 요금이 나온 일정은 {len(rows):,}개예요."
    elif a["kind"] == "short":
        head = f"{y}년 말까지 떠나는 {nights(rows)} 크루즈는 {len(rows):,}개예요. 크루즈가 처음이라면 짧게 타 보고 정할 수 있어요."
    else:
        when = season(a["all"])
        head = (f"{josa(a['name'], '은', '는')} {when} 떠나요. " if when else "") + f"{y}년 말까지 날짜와 요금이 나온 일정은 {len(rows):,}개예요."
    x = cheap_package(site, a)
    if x:
        cheap = f"배만 타면 {best['ship']} {EP.nights_word(best)} 1인 {won}부터{f'({cond})' if cond else ''}, 여행사 상품은 {x['sel'][0]['n']} {x['ship']} {x['nights']}박이 {krw(x['sel'][0]['krw'])}부터예요."
    return f"{head} {fleet} {cheap}"


def html(site, a):
    rows = a["rows"]
    src, what = a["photo"]
    big = EP.big_photo(src) if src else ""
    ask = answers(a)
    by_month, month_lead = months(a)
    ads = AF.extras([p for p, _ in visits(rows).most_common()])      # 투어·유심(제휴를 켰을 때만)
    parts = [
        AF.extra_note(ads), facts(site, a), f'<p class="ar-lead">{e(lead(site, a))}</p>',
        sec("배마다 이렇게 달라요", ship_cards(a)) if a["kind"] == "port" else sec("며칠을 탈까요", night_cards(a)) if a["kind"] == "short" else sec("어디서 타요", port_cards(a)),
        sec("어디서 타요", port_cards(a)) if a["kind"] == "short" else "",
        sec("달마다 1인 요금", by_month, month_lead),
        sec("떠나는 날짜", dates(a)) if a["kind"] == "port" and EP.is_korea(a["key"]) else picks(a),
        sec("이 바다를 다니는 배", ship_cards(a, 6)) if a["kind"] == "region" else "",
        rooms(a), pairs(site, a) if a["kind"] == "port" and EP.is_korea(a["key"]) else "", stops(a) if a["kind"] != "short" else "",
        sec("항구에 내리는 날 준비할 것", AF.extra_list(ads)),
        sec("많이 묻는 것", '<div class="ar-q">' + "".join(f"<div><h3>{e(q)}</h3><p>{e(t)}</p></div>" for q, t in ask) + "</div>") if ask else "",
    ]
    more = [u for u in GUIDES if u in site.by_url]
    guides = ('<ul class="link-rows">' + "".join(site.link_row(u, "가이드", site.by_url[u]) for u in more) + "</ul>") if more else ""
    return (
        '    <section class="fd-top ar-top"><div class="container">\n'
        f'      <div><p class="ar-cr"><a href="/guide">가이드</a></p><h1>{e(a["name"])}<span>{a["year"]}년 일정과 가격</span></h1>'
        f'<p class="ar-at">{EP.kdate(a["checked"])}까지 모은 일정과 요금이에요</p></div>\n'
        + (f'      <img src="{e(src)}"{EP.photo_set(src)} alt="{e(what)}" width="960" height="640" decoding="async" fetchpriority="high">\n' if big else "")
        + '    </div></section>\n    <section class="fd-body ar-b"><div class="container">\n      '
        + "\n      ".join(p for p in parts if p)
        + f'\n      <p class="ar-go"><a class="ep-btn ep-red" href="/find?{e(a["q"])}"><span class="ep-btn-t">{e(a["name"])} 골라 보기</span></a></p>'
        + (f'\n      {sec("다른 일정과 가격", link_list(site, others(site, a)))}' if len(site.articles) > 1 else "")
        + (f'\n      {sec("타기 전에 보면 좋은 글", guides)}' if guides else "")
        + f'\n      {EP.PHOTO_LINE.replace("#ships", "").replace("배 사진", "사진")}\n    </div></section>'
    )


def data(site, a, text):
    """검색에 알려 주는 표(구조화 데이터)."""
    src = a["photo"][0]
    img = src if src.startswith("http") else site.site_url + src if src else site.site_url + "/og-allimi.png"
    org = {"@type": "Organization", "name": site.config["site_name"], "url": site.site_url + "/"}
    page = site.site_url + a["url"]
    out = [{"@context": "https://schema.org", "@type": "Article", "headline": a["title"], "description": text, "image": [img], "inLanguage": "ko-KR",
            "dateModified": a["checked"], "mainEntityOfPage": page, "author": org, "publisher": org},
           {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
               {"@type": "ListItem", "position": 1, "name": "가이드", "item": site.site_url + "/guide"},
               {"@type": "ListItem", "position": 2, "name": a["name"], "item": page}]}]
    return "".join(f'\n  <script type="application/ld+json">{json.dumps(x, ensure_ascii=False)}</script>' for x in out)


def css():
    path = HERE.parent / "assets" / "article.css"
    return EP.find_css() + f'\n  <link rel="stylesheet" href="/assets/article.css?v={hashlib.sha1(path.read_bytes()).hexdigest()[:8]}">'


def about(a):
    """검색 결과에 나오는 설명 글(110자 안팎)."""
    rows = a["rows"]
    won, cond = price(low(rows))
    ships = [s for s, _ in group(rows, lambda r: r["ship"])]
    return (f"{a['name']} {a['year']}년 일정 {len(rows):,}개를 날짜와 1인 요금으로 정리했어요. {won}부터{f'({cond})' if cond else ''}, "
            f"{nights(rows)}, {names(ships, 2)}{f' 등 배 {len(ships)}척' if len(ships) > 2 else ''}")


def render_articles(site):
    """글을 만들고 목록(site.articles)을 남긴다. 가이드 목록·첫 화면·새 글 알림(feed.xml)이 이 목록을 쓴다."""
    try:
        was = set(json.loads((HERE / "generated.json").read_text(encoding="utf-8")).get("files", []))
    except (OSError, ValueError):
        was = set()
    site.all_rows = EP.all_sailings(site) if site.episodes else []      # 알림감(alerts.py)도 이 줄을 쓴다
    site.articles = plan(site, site.all_rows, was)
    site.by_url = {r["_url"]: r.get(F.QUESTION) or r[F.TITLE] for r in site.records}
    for a in site.articles:
        text = about(a)
        site.page(a["path"], html(site, a), a["title"], text, lastmod=a["checked"], body_class="fd-page ar", head_extra=css() + data(site, a, text))


# ── 목록과 첫 화면 ─────────────────────────────────────────────────────
def short_name(a):
    return f"{SHORT}박 안에 다녀오기" if a["kind"] == "short" else a["name"].removesuffix(" 크루즈")


def cards(xs):
    out = []
    for a in xs:
        won, cond = price(low(a["rows"]))
        src, what = a["photo"]
        img = f'<img src="{e(src)}" alt="" width="1200" height="800" loading="lazy" decoding="async">' if src else f'<span class="rc-none" aria-hidden="true">{EP.SHIP_ICON}</span>'
        out.append(f'<li class="rc"><a href="{a["url"]}"><span class="rc-ph">{img}</span><span class="rc-t"><b>{e(short_name(a))}</b><span>일정 {len(a["rows"]):,}개</span></span>'
                   f'<span class="rc-p"><b>{won}~</b>{f"<small class=cd>{e(cond)}</small>" if cond else ""}</span></a></li>')
    return f'<ul class="rc-grid">{"".join(out)}</ul>'


def index(site, rows_html, title, copy):
    """/guide: 일정과 가격 글이 먼저, 처음 타는 사람을 위한 글이 다음."""
    year = site.articles[0]["year"]
    of = lambda k: [a for a in site.articles if a["kind"] == k]
    first = "\n      ".join(s for s in (
        sec("어디서 탈까요", cards(of("port")) if of("port") else ""),
        sec("어디로 갈까요", cards(of("region")) if of("region") else ""),
        sec(title, f'<div class="ar-new">{cards(of("short")) if of("short") else ""}{rows_html}</div>') if rows_html or of("short") else "") if s)
    main = (
        f'    <section class="fd-top ar-top"><div class="container"><div><h1>크루즈 일정과 가격<span>{year}년, 1인 요금으로 정리했어요</span></h1></div></div></section>\n'
        f'    <section class="fd-body ar-b"><div class="container">\n      {first}\n'
        f'      {EP.PHOTO_LINE.replace("#ships", "").replace("배 사진", "사진")}\n    </div></section>'
    )
    site.page("guide", main, f"크루즈 {year}년 일정과 가격, 출발지와 여행지별 정리", f"{names([a['name'] for a in site.articles], 4)}처럼 출발지와 여행지마다 크루즈 날짜와 1인 요금을 정리했어요. {copy}",
              body_class="fd-page ar ar-i", head_extra=css())


def feed(site, most=30):
    """새 글 알림(RSS). 검색 사이트가 새 글을 빨리 찾게 한다."""
    from datetime import datetime, timedelta, timezone
    from email.utils import format_datetime
    kst = timezone(timedelta(hours=9))
    stamp = lambda v: format_datetime(datetime.combine(EP.d(v), datetime.min.time(), kst))
    items = [(a["title"], a["url"], about(a), a["checked"]) for a in site.articles]
    items += [(EP.plain(x["title"]), x["_url"], EP.no_basis(x.get("summary") or EP.plain(x["title"])), str(x["checked_at"])[:10]) for x in site.episodes]
    items = sorted(items, key=lambda i: i[3], reverse=True)[:most]
    body = "".join(f"\n    <item><title>{e(t)}</title><link>{e(site.site_url + u)}</link><guid>{e(site.site_url + u)}</guid><description>{e(re.sub(r'<[^>]+>', '', EP.krw_html(s, site.fx[0])))}</description><pubDate>{stamp(day)}</pubDate></item>"
                   for t, u, s, day in items if EP.d(day))
    site.pages["feed.xml"] = ('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0">\n  <channel>\n'
                              f"    <title>{e(site.config['site_name'])}</title><link>{e(site.site_url)}/</link><description>{e(site.config['site_tagline'])}</description><language>ko</language>{body}\n  </channel>\n</rss>\n")


# ── 검사 ───────────────────────────────────────────────────────────────
def check(site, log):
    """글이 자료와 어긋나거나 금지 문장이 섞이면 반영하지 않는다."""
    for a in site.articles:
        page = site.pages.get(a["path"] + "/index.html", "")
        main = page.split('<main id="main">')[-1].split("</main>")[0]
        text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", main))
        hit = [p for p in EP.BANNED if p in text]
        if hit:
            log.fail(f"글에 금지 문장: {a['path']} ({', '.join(hit)})")
        if f"{len(a['rows']):,}개" not in text or price(low(a["rows"]))[0].replace("\u00a0", " ") not in text:
            log.fail(f"글의 일정 수나 최저 요금이 자료와 다름: {a['path']}")
        if re.search(r"\b0개|None|nan|부터부터|~부터|\(\)|, ,", text):
            log.fail(f"글에 빈 값이 섞임: {a['path']} … {re.search(r'.{0,20}(0개|None|nan|부터부터|~부터|[(][)]|, ,).{0,20}', text)[0]}")
        if any(r["date"] < site.today.isoformat() for r in a["rows"]):
            log.fail(f"지난 일정이 글에 남음: {a['path']}")
