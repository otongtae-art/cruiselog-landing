"""그 지역에 안 가는 일정 가리기(2026-12-23): 일정 목록의 지역 이름과 실제 항로가 맞는지 만들 때마다 본다.
예: 로스앤젤레스 → 밴쿠버 3박이 '알래스카'로 들어와 알래스카 최저가가 되던 것.

- 항로의 항구 가운데 하나라도 그 지역 안에 있으면 그대로 둔다. 하나도 없으면 그 지역의 최저가·개수·찾기에서 뺀다(rx).
  일정은 지우지 않고 다른 지역으로 옮기지도 않는다. 항구·날짜·배로는 그대로 찾아진다.
- 위치를 모르는 항구(바라보기만 하는 곳은 빼고)가 하나라도 있으면 판단하지 않고 그대로 둔다.
- 뺀 일정은 data/sailings/region_out.json 에 적는다. 한 지역에서 갑자기 많이 빠지면(위치 장부가 깨진 경우) 직전에 뺀 것만 뺀다."""
import json
from pathlib import Path

LEDGER = Path(__file__).resolve().parent.parent / "data" / "sailings" / "region_out.json"
JUMP, FEW = .10, 10            # 직전보다 10%p 넘게, 그리고 10개 넘게 늘면 믿지 않는다
# 고정 허용 시작: 지역의 위치(남, 북, 서, 동). 변하지 않는 지리
AREA = {
    "알래스카": [(54.5, 72, -180, -129)],
    "하와이": [(18, 23, -161, -154)],
    "일본": [(24, 46, 122.5, 146)],
    "멕시코": [(14, 33, -118, -86)],
    "카리브": [(8, 28, -98, -59), (32, 33, -65.5, -64)],
    "남미": [(-90, 13, -92, -25)],
    "지중해": [(30, 46.5, -10, 37)],
    "북유럽": [(43, 82, -60, 32)],
    "동남아·아시아": [(-12, 47, 68, 150)],
    "중국·대만·홍콩": [(17, 41, 108, 125)],
    "호주·뉴질랜드": [(-50, 0, 105, 180), (-50, 0, -180, -130)],
    "캐나다·뉴잉글랜드": [(32, 55, -75, -52)],
}
# 고정 허용 끝


def goes(region, route, geo, scenic):
    """항로가 그 지역에 닿는지. 모르면 True."""
    area = AREA.get(region)
    if not area or not route:
        return True
    for p in route:
        g = geo.get(p)
        if not g:
            if not scenic.search(p):
                return True
            continue
        la, lo = g["ll"]
        if any(a <= la <= b and c <= lo <= d for a, b, c, d in area):
            return True
    return False


def load():
    try:
        return json.loads(LEDGER.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def mark(rows, geo, scenic, old=None):
    """rows 에 rx 를 달고, 장부에 적을 {지역: {n, out: [일정 id]}} 를 돌려준다."""
    old = load() if old is None else old
    by = {}
    for r in rows:
        by.setdefault(r["region"], []).append(r)
    led = {}
    for region, rs in sorted(by.items()):
        out = [r for r in rs if not goes(region, r["route"], geo, scenic)]
        was = old.get(region) or {}
        base = len(was.get("out") or []) / was["n"] if was.get("n") else JUMP
        if len(out) > FEW and len(out) / len(rs) > base + JUMP:
            keep = set(was.get("out") or [])
            print(f"  ! {region}: 지역에 안 가는 일정이 갑자기 {len(out)}/{len(rs)}개라 직전 목록({len(keep)}개)을 씁니다")
            out = [r for r in rs if r["id"] in keep]
        for r in out:
            r["rx"] = 1
        if out:
            led[region] = {"n": len(rs), "out": sorted(r["id"] for r in out)}
    return led
