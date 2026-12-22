"""판매 주소가 끊겼는지 조금씩 돌아가며 확인한다(4-4). 장부: data/link_check.json
- 한 번에 MAX 개, 오래 안 본 주소부터. 지난번에 끊겨 보인 주소는 먼저 다시 본다. 같은 사이트는 1.5초 넘게 띄운다.
- 서로 다른 날 두 번 '없는 주소(404·410)'일 때만 끊긴 것으로 본다. 막힘(403)·느림·오류는 끊긴 것으로 치지 않는다.
- 한 사이트에서 본 주소의 5분의 1 넘게 끊겨 보이면 주소 규칙이 바뀐 것일 수 있어 그 사이트는 빼지 않는다."""
import hashlib
import json
import sys
import time
import urllib.error
import urllib.request
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse

DATA = Path(__file__).resolve().parent.parent / "data"
LEDGER = DATA / "link_check.json"
MAX, GAP = 60, 1.5
UA = "Mozilla/5.0 (compatible; link-check/1.0)"


def key(url):
    return hashlib.sha1(url.encode()).hexdigest()[:10]


def load():
    try:
        return json.loads(LEDGER.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def status(url):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=15) as r:
            return r.status
    except urllib.error.HTTPError as error:
        return error.code
    except Exception:       # 느림·연결 실패는 모르는 것
        return 0


def dead():
    """끊긴 주소의 key 모음(build 가 쓴다)."""
    log, seen, bad = load(), defaultdict(int), defaultdict(list)
    for k, v in log.items():
        if v.get("s") in (200, 404, 410):
            seen[v["h"]] += 1
        if len(v.get("bad") or []) >= 2:
            bad[v["h"]].append(k)
    return {k for h, ks in bad.items() if len(ks) <= max(1, seen[h] / 5) for k in ks}


def main(limit=MAX):
    today = datetime.now(timezone(timedelta(hours=9))).date().isoformat()
    cat = json.loads((DATA / "sailings" / "catalog.json").read_text(encoding="utf-8"))
    urls = {x["url"]: s["depart_date"] for s in cat["sailings"] if s["depart_date"] >= today
            for x in s.get("sellers") or [] if str(x.get("url") or "").startswith("https://")}
    old = load()
    log = {key(u): old[key(u)] for u in urls if key(u) in old}
    todo = [u for u in urls if (log.get(key(u)) or {}).get("d") != today]
    todo.sort(key=lambda u: (not (log.get(key(u)) or {}).get("bad"), (log.get(key(u)) or {}).get("d", ""), urls[u]))
    by = defaultdict(list)
    for u in todo:
        by[urlparse(u).netloc].append(u)
    pick = []
    while len(pick) < limit and any(by.values()):       # 사이트를 번갈아
        pick += [xs.pop(0) for xs in by.values() if xs]
    last = {}
    for u in pick[:limit]:
        h = urlparse(u).netloc
        time.sleep(max(0, GAP - (time.time() - last.get(h, 0))))
        code = status(u)
        last[h] = time.time()
        rec = {"h": h, "d": today, "s": code}
        bad = (log.get(key(u)) or {}).get("bad") or []
        if code in (404, 410):
            rec["bad"] = sorted(set(bad) | {today})[-3:]
        elif code != 200 and bad:
            rec["bad"] = bad        # 이번엔 모르겠으니 지난 기록을 둔다
        log[key(u)] = rec
    LEDGER.write_text("{\n" + ",\n".join(f"{json.dumps(k)}: {json.dumps(v)}" for k, v in sorted(log.items())) + "\n}\n", encoding="utf-8", newline="\n")
    count = defaultdict(lambda: defaultdict(int))
    for u in pick[:limit]:
        count[urlparse(u).netloc][log[key(u)]["s"]] += 1
    print("판매 주소 확인", {h: dict(c) for h, c in count.items()}, "· 끊긴 주소", len(dead()))


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else MAX)
