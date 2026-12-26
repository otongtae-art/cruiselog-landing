"""항구 위치 장부 data/ports_geo.json: 일정 목록에 처음 나온 항구 이름의 위도·경도·나라·지방 이름을 찾아 둔다.
쓰는 곳: /find 의 '가까운 항구도 함께', 이름으로 찾기(오키나와 → 나하), 일정 상세의 지도.

- 찾기: OpenStreetMap Nominatim(무료, 계정 없음, 1초 한 번). 영어 이름은 제작 저장소 collect/lib 의 항구 이름표에서.
- 고르기: 같은 이름의 도시가 여럿이면(산후안 = 푸에르토리코·아르헨티나) 같이 가는 항구들과 가까운 쪽.
- 확인: 그 위치로 항로를 그렸을 때 배가 박수 안에 갈 수 있는 거리(24노트)여야 한다. 못 지나가면 null 로 두고 화면에 쓰지 않는다.
감시(watch.sh)가 일정 목록이 바뀔 때 부른다. 새 이름만 찾고, 찾아 둔 것은 다시 찾지 않는다. 비밀값 없음."""
import json
import math
import re
import statistics
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "ports_geo.json"
CATALOG = ROOT / "data" / "sailings" / "catalog.json"
VIDEO = "https://raw.githubusercontent.com/otongtae-art/cruise-allimi-video/main/collect/lib/"
UA = {"User-Agent": "cruise-site-builder/1.0"}
SCENIC = re.compile(r"해상 관광|경관 구간|통과\)|빙하|[ (]피오르|해협|사운드$|인사이드 패시지|엔디콧 암|^바다 위$")
KM_PER_NIGHT = 24 * 1.852 * 24          # 24노트로 하루
MAX_NEW = 25                            # 한 번에 찾는 새 이름 수(한 이름에 1~6초, 감시가 5분에서 끊는다)


def km(a, b):
    la, lo, lb, lp = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lb - la) / 2) ** 2 + math.cos(la) * math.cos(lb) * math.sin((lp - lo) / 2) ** 2
    return 12742 * math.asin(min(1, math.sqrt(h)))


def routes(catalog):
    """(항구 줄, 박수). 바라보기만 하는 곳은 뺀다."""
    out = {}
    for s in catalog["sailings"]:
        r = [p for p in (s.get("route") or [s.get("embark_port"), s.get("disembark_port")]) if p and not SCENIC.search(p)]
        if r:
            key = tuple(r)
            out[key] = max(out.get(key, 0), int(s.get("nights") or 0))
    return out


def english():
    table = {}
    for name in ("ports_ko.mjs", "names.mjs"):
        try:
            with urllib.request.urlopen(urllib.request.Request(VIDEO + name, headers=UA), timeout=20) as r:
                src = r.read().decode("utf-8")
        except Exception as error:
            print(f"[ports] {name} 못 받음({error.__class__.__name__})")
            continue
        body = src.split("export const PORT_KO = {", 1)[-1].split("\n};", 1)[0]
        for m in re.finditer(r"""(?:'([^']+)'|"([^"]+)"|([A-Za-z]+))\s*:\s*(?:'([^']+)'|"([^"]+)")""", body):
            en, ko = m[1] or m[2] or m[3], m[4] or m[5]
            table.setdefault(ko, [])
            if en not in table[ko]:
                table[ko].append(en)
    return table


def search(text):
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
        {"q": text, "format": "jsonv2", "limit": 6, "accept-language": "ko", "addressdetails": 1})
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
        hits = json.load(r)
    time.sleep(1.2)
    out = []
    for h in hits:
        a = h.get("address") or {}
        out.append({"lat": float(h["lat"]), "lon": float(h["lon"]), "cls": h.get("category"), "type": h.get("type"), "imp": h.get("importance"),
                    "name": h.get("name"), "country": a.get("country"), "state": a.get("state") or a.get("province")})
    return out


def lookup(name, en):
    queries = []
    for x in en.get(name, []):
        m = re.match(r"^(.*?)\s*\((.*?)\)$", x)
        queries += [m[2], m[1]] if m else [x]
    m = re.match(r"^(.*?)\((.*?)\)$", name)
    queries.append(m[1] if m else name)
    hits = []
    for q in list(dict.fromkeys(queries))[:3]:
        hits += search(q)
    return hits


def usable(h):
    """건물·역·가게 이름이 우연히 같은 것은 뺀다. 도시·섬·행정 구역·항구만."""
    return h["cls"] in ("place", "boundary") or h["type"] in ("harbour", "port", "ferry_terminal", "pier", "island", "bay")


def fit(name, h):
    """이름이 얼마나 맞나: 괄호 안 지명(세인트키츠)이 나라·지방에 있으면 2, 도시 이름이 그대로면 1."""
    m = re.match(r"^(.*?)\((.*?)\)$", name)
    base, hint = (m[1].strip(), m[2].strip()) if m else (name, "")
    flat = lambda s: re.sub(r"\s", "", s or "")
    where = flat(h["country"]) + "/" + flat(h["state"])
    return (2 if hint and flat(hint) in where else 0) + (1 if flat(h["name"]).startswith(flat(base)) else 0)


def choose(cands, known, rts):
    """이름마다 후보 하나. known 은 이미 정해진 위치. 이웃 항구와의 거리로 고르고, 갈 수 있는 항로인지로 확인한다."""
    cands = {n: [h for h in hs if usable(h)] for n, hs in cands.items()}
    pos = dict(known)
    near = {}
    by = {}
    for r, nights in rts.items():
        for a, b in zip(r, r[1:]):
            if a != b:
                near.setdefault(a, []).append(b)
                near.setdefault(b, []).append(a)
        for p in set(r):
            by.setdefault(p, []).append((r, nights))
    pick = {n: max(hs, key=lambda h: (fit(n, h), h["imp"] or 0)) for n, hs in cands.items() if hs}
    for n, h in pick.items():
        pos[n] = (h["lat"], h["lon"])
    for _ in range(12):
        moved = 0
        for n, hs in cands.items():
            if not hs:
                continue
            around = [pos[x] for x in near.get(n, []) if x in pos]
            if not around:
                continue
            cost = lambda h: statistics.median(km((h["lat"], h["lon"]), q) for q in around)
            low = min(map(cost, hs))
            best = max((h for h in hs if cost(h) <= low + 300), key=lambda h: (fit(n, h), h["imp"] or 0))
            if best is not pick[n]:
                pick[n], pos[n], moved = best, (best["lat"], best["lon"]), moved + 1
        if not moved:
            break
    # 확인: 그 항구가 든 항로의 90% 이상이 갈 수 있는 거리여야 한다. 못 지나간 것부터 하나씩 빼고 다시 본다
    def rate(n):
        ok = tot = 0
        for r, nights in by.get(n, []):
            pts = [pos[p] for p in r if p in pos]
            if len(pts) < 2 or not nights:
                continue
            tot += 1
            ok += sum(km(a, b) for a, b in zip(pts, pts[1:])) <= KM_PER_NIGHT * nights
        return ok / tot if tot else None
    bad = {}
    while True:
        rates = {n: rate(n) for n in pick if n in pos}
        worst = min((n for n in rates if rates[n] is not None and rates[n] < .9), key=lambda n: rates[n], default=None)
        if worst is None:
            break
        bad[worst] = rates[worst]
        del pos[worst]
    # 다른 항구가 없어 확인할 수 없는 곳(항로에 혼자)은 쓰지 않는다. 싱가포르→싱가포르처럼 다른 항로에서 확인되면 된다
    out = {}
    for n in cands:
        good = n in pick and n in pos and rates.get(n) is not None and any(x in pos for x in near.get(n, []))
        h = pick.get(n)
        out[n] = {"ll": [round(h["lat"], 4), round(h["lon"], 4)], "country": h["country"], "state": h["state"]} if good else None
    return out, bad


def main():
    catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
    have = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    rts = routes(catalog)
    new = [n for n in dict.fromkeys(p for r in rts for p in r) if n not in have][:MAX_NEW]
    if not new:
        print("[ports] 새 항구 없음")
        return 0
    en, cands = english(), {}
    for n in new:
        try:
            cands[n] = lookup(n, en)
        except Exception as error:      # 막히면 여기까지만. 남은 이름은 다음 차례에
            print(f"[ports] {n}: 못 찾음({error.__class__.__name__}), 다음 차례에 다시")
            break
    known = {n: tuple(v["ll"]) for n, v in have.items() if v}
    got, bad = choose(cands, known, rts)
    have.update(got)
    OUT.write_text(json.dumps(have, ensure_ascii=False, indent=0, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
    print(f"[ports] 새 이름 {len(cands)}개 중 {sum(1 for v in got.values() if v)}개 위치 확인", list(bad)[:10])
    return 0


if __name__ == "__main__":
    sys.exit(main())
