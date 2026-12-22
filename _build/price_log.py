"""요금 장부 data/sailings/price_log.json: 일정마다 '같은 판매처·같은 통화·같은 조건'의 요금이 날마다 얼마였는지.
sync_catalog.py 가 일정 목록을 받을 때마다 부른다(사람 손 없음). 쓰는 곳: 일정 상세의 가격 추이, '요금 내린 크루즈'.

- 날짜는 판매처 요금을 확인한 날(checked_at). 다시 확인하지 않은 날은 세지 않는다.
- 값이 바뀐 날만 적고(p), 확인한 날 수(d)와 마지막 확인일(l)을 따로 둔다.
- 내림 판단(dropped): 그동안 본 모든 판매처의 최저 요금보다 3% 이상, 원화로 1만원 이상 쌀 때만.
  트립닷컴 원화 요금은 달러 요금을 그날 환율로 바꾼 값이라 환율만으로 1% 안팎 움직인다. 그건 '내림'이 아니다."""
import hashlib
import json
from datetime import date, timedelta
from pathlib import Path

PATH = Path(__file__).resolve().parent.parent / "data" / "sailings" / "price_log.json"
MIN_DAYS = 3
DROP_RATE, DROP_KRW = .03, 10000


def sid(ship, day, port, nights):
    """일정 주소에 쓰는 이름. 배·출발일·출발 항구·박수가 같으면 언제나 같다."""
    return hashlib.sha1(f"{ship}|{day}|{port}|{int(nights or 0)}".encode()).hexdigest()[:8]


def load():
    try:
        return json.loads(PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save(log):
    text = "{\n" + ",\n".join(f"{json.dumps(k)}:{json.dumps(log[k], ensure_ascii=False, sort_keys=True, separators=(',', ':'))}" for k in sorted(log)) + "\n}\n"
    if PATH.exists() and PATH.read_text(encoding="utf-8") == text:
        return False
    PATH.write_text(text, encoding="utf-8", newline="\n")
    return True


def update(log, catalog):
    seen = {}
    for s in catalog.get("sailings") or []:
        key = sid(s.get("ship"), str(s.get("depart_date"))[:10], s.get("embark_port") or "", s.get("nights"))
        for x in s.get("sellers") or []:
            at = str(x.get("checked_at") or s.get("checked_at") or "")[:10]
            if not at or not x.get("amount"):
                continue
            pkg = int(bool(x.get("package") or x.get("kind") == "package"))
            k = "|".join(str(v) for v in (x.get("name"), x.get("currency"), pkg, x.get("cabin") or "", x.get("tax_included")))
            old = seen.get((key, k))
            if old is None or (at, -x["amount"]) > (old[0], -old[1]):
                seen[(key, k)] = (at, x["amount"], str(s.get("depart_date"))[:10])
    for (key, k), (at, amt, dep) in seen.items():
        one = log.setdefault(key, {"dep": dep, "s": {}})
        h = one["s"].get(k)
        if h is None:
            one["s"][k] = {"p": [[at, amt]], "d": 1, "l": at}
        elif at > h["l"]:
            if h["p"][-1][1] != amt:
                h["p"].append([at, amt])
            h["d"], h["l"] = h["d"] + 1, at
        elif at == h["l"] and h["p"][-1][1] != amt:      # 같은 날 다시 확인: 그날의 마지막 값
            if h["p"][-1][0] == at:
                h["p"][-1][1] = amt
                if len(h["p"]) > 1 and h["p"][-2][1] == amt:
                    h["p"].pop()
            else:
                h["p"].append([at, amt])
    gone = str(date.today() - timedelta(days=14))
    for key in [k for k, v in log.items() if v["dep"] < gone]:
        del log[key]
    return len(seen)


def history(log, key, x):
    """화면에 크게 나가는 판매처 요금 x(name·cur·pkg·amt)의 기록. 마지막 값이 지금 요금과 같아야 한다."""
    for k, h in ((log.get(key) or {}).get("s") or {}).items():
        name, cur, pkg = k.split("|")[:3]
        if name == x["raw"] and cur == x["cur"] and bool(int(pkg)) == x["pkg"] and abs(h["p"][-1][1] - x["amt"]) < .01:
            return h
    return None


def steady(h):
    """한 번에 절반 넘게 뛰거나 떨어진 기록은 방 종류가 바뀐 것으로 본다(판매처가 방 이름을 안 적음). 추이로 보여 주지 않는다."""
    v = [a for _, a in h["p"]]
    return all(.5 <= b / a <= 2 for a, b in zip(v, v[1:]))


def dropped(log, key, h, x, fx):
    """지금 요금이 '그동안 본 어느 판매처 요금보다도' 쌀 때만 [그 최저 요금을 본 날, 그 요금(원)].
    한 판매처의 처음 값과만 견주면, 그날 다른 곳이 이미 싸게 팔던 것을 '550만원 내림'이라고 하게 된다(12-23 솔스티스 사례)."""
    if not h or not steady(h) or not x["krw"] or x["pkg"]:
        return None
    past = []
    for k, o in ((log.get(key) or {}).get("s") or {}).items():
        name, cur, pkg = k.split("|")[:3]
        rate = 1 if cur == "KRW" else fx if cur == "USD" else 0
        if pkg == "1" or not rate:
            continue
        past += [(a * rate, at) for at, a in (o["p"][:-1] if o is h else o["p"])]
    if len(h["p"]) < 2 or not past:
        return None
    base, at = min(past)
    cut = base - x["krw"]
    return [at, round(base)] if cut >= DROP_KRW and DROP_RATE <= cut / base <= .5 else None
