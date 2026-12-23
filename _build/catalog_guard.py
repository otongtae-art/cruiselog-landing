"""새 일정 목록을 받을 때 직전 목록과 견준다(2026-12-23 대장 지시, 토론 10번). sync_catalog.py 가 부른다. 장부는 data/sailings/guard.json.

1) 목록이 갑자기 크게 줄거나(전체 20% 넘게, 또는 30개 넘던 판매처가 절반 아래로) 요금이 한꺼번에 뛰면(열에 하나 넘게)
   새 목록을 바로 쓰지 않고 직전 목록을 그대로 둔다. 반나절 뒤 다음 수집에서도 같으면 진짜로 보고 받아들인다.
2) 요금 하나가 절반 아래나 두 배 위로 뛰면 목록에는 그대로 두고 'hd' 표시만 붙인다. 화면은 이 일정을 최저가·추천 자리에서만 뺀다.
   다음 날 다시 확인한 요금도 같으면(10% 안) 표시를 뗀다. 제자리로 돌아와도 뗀다.
이미 떠난 배는 세지 않는다(날이 가면 줄어드는 것이 정상). 늘어나는 것은 막지 않는다. 사람 손과 비밀값이 필요 없다.
기준은 12-19~12-23 실제 목록 22번에서 정했다: 정상일 때 하루에 1% 넘게 준 적이 없고, 뛴 요금은 많아야 하루 13개였다."""
import json
from datetime import datetime
from pathlib import Path

import price_log
from first_seen import kst_day

PATH = Path(__file__).resolve().parent.parent / "data" / "sailings" / "guard.json"
KEEP_ALL, KEEP_SELLER, SELLER_MIN = .8, .5, 30
JUMP_LOW, JUMP_HIGH, SAME = .5, 2, .1
MASS_SHARE, MASS_MIN = .1, 50
WAIT_HOURS, GIVE_UP_DAYS = 12, 7


def load():
    try:
        d = json.loads(PATH.read_text(encoding="utf-8"))
        return {"jump": dict(d.get("jump") or {}), "hold": d.get("hold") or None}
    except (OSError, ValueError):
        return {"jump": {}, "hold": None}


def save(led):
    text = json.dumps(led, ensure_ascii=False, indent=0, sort_keys=True) + "\n"
    if (PATH.read_text(encoding="utf-8") if PATH.exists() else "") == text or (not PATH.exists() and not led["jump"] and not led["hold"]):
        return False
    PATH.write_text(text, encoding="utf-8", newline="\n")
    return True


def _sid(s):
    return price_log.sid(s.get("ship"), str(s.get("depart_date"))[:10], s.get("embark_port") or "", s.get("nights"))


def _is_pkg(x):
    return bool(x.get("package") or x.get("kind") == "package")


def prices(catalog, today):
    """'일정|판매처|통화|패키지|방|세금' → (가장 싼 요금, 확인한 날). 조건이 다르면 다른 요금이다."""
    out = {}
    for s in catalog.get("sailings") or []:
        if str(s.get("depart_date"))[:10] < today:
            continue
        for x in s.get("sellers") or []:
            if isinstance(x, dict) and isinstance(x.get("amount"), (int, float)) and x["amount"] > 0:
                k = "|".join(str(v) for v in (_sid(s), x.get("name"), x.get("currency"), int(_is_pkg(x)), x.get("cabin") or "", x.get("tax_included")))
                at = str(x.get("checked_at") or s.get("checked_at") or "")[:10]
                if k not in out or x["amount"] < out[k][0]:
                    out[k] = (x["amount"], at)
    return out


def counts(catalog, today):
    n, by = 0, {}
    for s in catalog.get("sailings") or []:
        if str(s.get("depart_date"))[:10] < today:
            continue
        n += 1
        for name in {x.get("name") for x in s.get("sellers") or [] if isinstance(x, dict) and x.get("name")}:
            by[name] = by.get(name, 0) + 1
    return n, by


def _far(a, b):
    return not JUMP_LOW <= a / b <= JUMP_HIGH


def _hours(a, b):
    try:
        t = [datetime.fromisoformat(str(v).replace("Z", "+00:00")) for v in (a, b)]
        return (t[1] - t[0]).total_seconds() / 3600
    except (ValueError, TypeError):
        return 0


def _shrunk(old, new, today):
    """[(무엇, 직전 수, 새 수)]: 크게 준 것만."""
    (n0, by0), (n1, by1) = counts(old, today), counts(new, today)
    out = [("전체", n0, n1)] if n1 < n0 * KEEP_ALL else []
    return out + [(k, v, by1.get(k, 0)) for k, v in sorted(by0.items()) if v >= SELLER_MIN and by1.get(k, 0) < v * KEEP_SELLER]


def check(old, new, led):
    """(새 목록을 써도 되나, 까닭들). 장부 led 를 고친다. 같은 목록으로 여러 번 불러도 결과가 같다."""
    stamp = str(new.get("generated_at") or "")
    today = kst_day(stamp)
    now, was, jump = prices(new, today), prices(old, today) if old else {}, {}
    fresh = 0
    for k, (amt, at) in now.items():
        prev = led["jump"].get(k)
        base = prev[0] if prev else was[k][0] if k in was else None
        if base is None or not _far(amt, base):
            continue
        if prev:
            again = at > prev[2]                                  # 다른 날 다시 확인한 요금인가
            if again and abs(amt / prev[1] - 1) <= SAME:
                continue
            if not again and amt == prev[1]:
                if (datetime.fromisoformat(today) - datetime.fromisoformat(prev[2] or today)).days < GIVE_UP_DAYS:
                    jump[k] = prev
                continue
        else:
            fresh += 1
        jump[k] = [base, amt, at]
    why = _shrunk(old, new, today) if old else []
    if fresh >= MASS_MIN and fresh > len(now.keys() & was.keys()) * MASS_SHARE:
        why.append(("뛴 요금", 0, fresh))
    hold = led["hold"]
    if why:
        same = hold and all(any(h[0] == w[0] and (w[2] >= h[2] * (1 - SAME) if w[0] != "뛴 요금" else True) for h in hold["why"]) for w in why)
        if not same:
            led["hold"] = {"at": stamp, "why": [list(w) for w in why]}
            return False, why
        if _hours(hold["at"], stamp) < WAIT_HOURS:
            return False, why
        if any(w[0] == "뛴 요금" for w in why):
            jump = {}                                              # 모두 함께 바뀐 것이 두 번 이어졌다: 새 기준으로 삼는다
    led["hold"], led["jump"] = None, jump
    return True, why


def held(s, led):
    """이 일정에서 갑자기 뛴 판매처들. [(이름, 패키지인가)]"""
    key = _sid(s) + "|"
    return [(k.split("|")[1], k.split("|")[3] == "1") for k in led["jump"] if k.startswith(key)]
