"""alerts.json: 새로 들어온 일정과 요금이 내린 일정 가운데 앞으로 떠나는 것. 화면에는 나오지 않고,
스레드 자동 글(영상 저장소 cloud/threads.mjs)이 하루 한 번 읽어 그날 알릴 것을 고른다.
요금 글자는 결과 카드·글과 같은 함수로 만들어 홈페이지와 늘 같다. 파일이 날마다 괜히 바뀌지 않게 만든 시각은 적지 않는다."""
import json
from datetime import timedelta

import articles as AR
import episodes as EP

DAYS = 7          # 며칠 안에 새로 들어왔거나 내린 것까지
SOON = 10         # 이만큼은 남아야 준비할 수 있다
MOST = 60
PATH = "alerts.json"


def _item(r, kind):
    x = r["sel"][0]
    won, cond = AR.price(r)
    stops = [p for p in dict.fromkeys(r["route"]) if p and p not in (r["port"], r["end"]) and p != "바다 위"]
    return {"id": r["id"], "kind": kind, "ship": r["ship"], "line": r["line"], "date": r["date"], "nights": r["nights"], "port": r["port"], "end": r["end"],
            "region": r["region"], "korea": bool(r["korea"]), "stops": stops[:6], "price": won.replace("\u00a0", " "), "won": round(x["krw"]), "cond": cond, "two": r["fares"][0].get("occ") == "2인 1실", "at": str(x.get("at") or r["checked"])[:10]}


def pick(site):
    first, news = str(site.today + timedelta(days=SOON)), str(site.today - timedelta(days=DAYS))
    # 요금이 갑자기 뛴 일정·육지 관광이 섞인 상품·여럿이 쓰는 방만 있는 값·지역이 안 맞는 일정은 빼고, 배만 타는 요금이 있는 것만
    rows = [r for r in getattr(site, "all_rows", []) if r["date"] >= first and r["sel"] and r["sel"][0].get("krw") and not (r["sel"][0].get("pkg") or r["sel"][0].get("rm"))
            and not (r.get("hd") or r.get("ct") or r.get("rx")) and r["nights"] > 0 and r["port"]]
    out = []
    for r in rows:
        x = r["sel"][0]
        if r.get("dr") and str(x.get("at") or r["checked"])[:10] >= news:
            day, was = r["dr"]
            out.append({**_item(r, "drop"), "was": round(was), "since": day, "cut": round(was - x["krw"])})
        elif (r.get("nw") or "") >= news:
            out.append({**_item(r, "new"), "since": r["nw"]})
    # 한국·가까운 바다가 먼저, 그다음 많이 내린 것·값이 싼 것. 같으면 이름 순(파일이 괜히 바뀌지 않게)
    near = lambda i: 0 if i["korea"] else 1 if EP.port_group(i["port"]) in NEAR else 2
    out.sort(key=lambda i: (near(i), -(i.get("cut", 0) / i.get("was", 1)), i["won"] / i["nights"], i["date"], i["id"]))
    return [{**i, "near": near(i) < 2} for i in out[:MOST]]


NEAR = tuple(name for name, _ in EP.PORT_GROUPS if any(k in name for k in ("일본", "남아", "중국")))  # 고정 허용: 출발지 묶음 이름


def render(site):
    items = pick(site)
    site.pages[PATH] = '{"items":[\n' + ",\n".join(json.dumps(i, ensure_ascii=False, separators=(",", ":")) for i in items) + "\n]}\n"


def check(site, log):
    try:
        items = json.loads(site.pages.get(PATH, ""))["items"]
    except (ValueError, KeyError):
        return log.fail("alerts.json 을 읽을 수 없음")
    for i in items:
        if not (i["ship"] and i["port"] and i["price"] and i["won"] > 0 and i["date"] > str(site.today)) or (i["kind"] == "drop" and not 0 < i["cut"] < i["was"]):
            return log.fail(f"alerts.json 값이 이상함: {i['id']} {i['ship']} {i['date']}")
