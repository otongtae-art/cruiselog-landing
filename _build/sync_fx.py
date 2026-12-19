"""원화 환산용 달러 환율을 키 없는 공개 소스에서 받아 data/fx.json 에 둔다(2026-12-19 대표: 값은 자동 최신화).
1순위 frankfurter.app(유럽중앙은행 기준환율, 영업일마다), 2순위 open.er-api.com. 둘 다 실패하면 직전 값을 그대로 둔다.
감시(watch.sh)가 3분마다 부르지만 실제 요청은 3시간에 한 번만 한다(러너 임시 파일로 간격 확인)."""
import json
import os
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data" / "fx.json"
MARK = Path(tempfile.gettempdir()) / "cruise-allimi-fx.last"
EVERY = 3 * 3600


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "site-build"}), timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def fetch():
    try:
        d = get("https://api.frankfurter.app/latest?from=USD&to=KRW")
        return float(d["rates"]["KRW"]), str(d["date"]), "유럽중앙은행 기준환율"
    except Exception as error:
        print(f"[fx] frankfurter 실패: {error}")
    try:
        d = get("https://open.er-api.com/v6/latest/USD")
        day = time.strftime("%Y-%m-%d", time.gmtime(int(d["time_last_update_unix"])))
        return float(d["rates"]["KRW"]), day, "exchangerate-api"
    except Exception as error:
        print(f"[fx] er-api 실패: {error}")
    return None


def main():
    force = "--force" in sys.argv
    if not force and MARK.exists() and time.time() - MARK.stat().st_mtime < EVERY:
        return 0
    MARK.write_text(str(time.time()))
    got = fetch()
    if not got:
        print("[fx] 직전 값 유지")
        return 1
    rate, day, by = got
    if not (500 < rate < 5000):
        print(f"[fx] 이상한 값 {rate} — 직전 값 유지")
        return 1
    text = json.dumps({"usd_krw": round(rate, 2), "date": day, "by": by}, ensure_ascii=False) + "\n"
    if OUT.exists() and OUT.read_text(encoding="utf-8") == text:
        return 0
    OUT.write_text(text, encoding="utf-8", newline="\n")
    print(f"[fx] 갱신 1달러 {rate:.2f}원 ({day})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
