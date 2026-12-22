"""일정이 '처음 들어온 날' 장부(data/sailings/first_seen.json). 첫 화면 '새로 들어온 크루즈'가 쓴다(2026-12-23 대장).
- 같은 일정 = 같은 배(영어 이름, 없으면 한국어 이름) + 같은 출발일. 판매처가 바뀌거나 늘어도 같은 일정이다.
- 한 번 적은 날은 지우지 않는다: 수집 중에 잠깐 빠졌다 돌아온 일정은 새것이 아니다.
- 'old' 는 새것으로 치지 않는 일정: 수집을 넓히던 2026-12-19 까지 본 것, 그리고 한 번에 200개 넘게 들어온 날(새 판매처를
  붙인 날)의 것. 그날 정말 새 배가 생긴 게 아니라 우리가 보는 범위가 넓어진 것이어서다.
- 날짜는 일정 목록의 생성 시각(generated_at)을 한국 날짜로 바꾼 것. 사이트를 만든 날이 아니다.
sync_catalog.py 가 목록을 받을 때마다 부른다. 비밀값 없음."""
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

LEDGER = Path(__file__).resolve().parent.parent / "data" / "sailings" / "first_seen.json"
START = "2026-12-19"          # 이날까지 본 일정은 출발점(새것 아님)
BULK = 200                    # 한 번에 이보다 많이 들어오면 범위가 넓어진 것으로 본다
KST = timezone(timedelta(hours=9))


def key_of(s):
    ship = str(s.get("ship_en") or s.get("ship") or "").strip().lower()
    day = str(s.get("depart_date") or "")[:10]
    return f"{ship}|{day}" if ship and day else None


def kst_day(stamp):
    try:
        t = datetime.fromisoformat(str(stamp).replace("Z", "+00:00"))
        return t.astimezone(KST).strftime("%Y-%m-%d")
    except ValueError:
        return datetime.now(KST).strftime("%Y-%m-%d")


def load():
    try:
        d = json.loads(LEDGER.read_text(encoding="utf-8"))
        return {"start": d.get("start") or START, "new": dict(d.get("new") or {}), "old": set(d.get("old") or [])}
    except (OSError, ValueError):
        return {"start": START, "new": {}, "old": set()}


def save(led):
    text = json.dumps({"start": led["start"], "new": dict(sorted(led["new"].items())), "old": sorted(led["old"])},
                      ensure_ascii=False, indent=0) + "\n"
    if LEDGER.exists() and LEDGER.read_text(encoding="utf-8") == text:
        return False
    LEDGER.parent.mkdir(parents=True, exist_ok=True)
    LEDGER.write_text(text, encoding="utf-8", newline="\n")
    return True


def update(led, catalog, utc_day=None):
    """목록 하나를 장부에 더한다. 처음 보는 일정 수를 돌려준다."""
    stamp = catalog.get("generated_at") or ""
    day = kst_day(stamp)
    unseen = {k for k in (key_of(s) for s in catalog.get("sailings") or []) if k and k not in led["new"] and k not in led["old"]}
    base = (utc_day or str(stamp)[:10]) <= led["start"]
    if base or len(unseen) > BULK:
        led["old"] |= unseen
    else:
        for k in unseen:
            led["new"][k] = day
    return len(unseen)
