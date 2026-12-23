"""정보수집 세션의 일정 목록(otongtae-art/cruise-allimi-video data/catalog/sailings.json, 매일 09:10 KST 갱신)을
data/sailings/catalog.json 으로 가져온다. 바뀌었으면 watch.sh 가 사이트를 다시 만들어 push → Vercel 자동 배포.
비밀값 없음(공개 저장소 raw 주소). 받은 파일이 깨졌거나 비었으면 기존 파일을 그대로 둔다."""
import json
import sys
sys.path.insert(0, str(__import__('pathlib').Path(__file__).resolve().parent))
import urllib.request
from pathlib import Path

URL = "https://raw.githubusercontent.com/otongtae-art/cruise-allimi-video/main/data/catalog/sailings.json"
OUT = Path(__file__).resolve().parent.parent / "data" / "sailings" / "catalog.json"


def main():
    try:
        with urllib.request.urlopen(urllib.request.Request(URL, headers={"User-Agent": "site-build"}), timeout=60) as r:
            raw = r.read()
        data = json.loads(raw.decode("utf-8"))
    except Exception as error:  # 네트워크·형식 오류: 다음 차례에 다시
        print(f"[catalog] 못 받음: {error}")
        return 1
    items = data.get("sailings") if isinstance(data, dict) else None
    if not isinstance(items, list) or not items:
        print("[catalog] 일정이 비어 있어 그대로 둠")
        return 1
    # 직전 목록과 견줘 갑자기 크게 줄었으면 이번에는 쓰지 않는다. 아래 장부들도 받아들인 목록으로만 적는다
    try:
        import catalog_guard
        guard = catalog_guard.load()
        before = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else None
        good, why = catalog_guard.check(before, data, guard)
        if catalog_guard.save(guard):
            print(f"[catalog] 견주기 장부 갱신(뛴 요금 {len(guard['jump'])}개)")
        if not good:
            print("::warning::새 일정 목록이 갑자기 달라져 직전 목록을 그대로 씀: " + ", ".join(f"{k} {a}→{b}" for k, a, b in why))
            return 0
    except Exception as error:   # 견주기가 안 돼도 목록 갱신은 한다
        print(f"[catalog] 직전 목록과 견주지 못함: {error}")
    # 처음 들어온 날 장부(첫 화면 '새로 들어온 크루즈'): 목록이 그대로여도 부르면 아무것도 안 바뀐다
    try:
        import first_seen
        led = first_seen.load()
        n = first_seen.update(led, data)
        if first_seen.save(led):
            print(f"[catalog] 처음 들어온 일정 장부 갱신(처음 본 일정 {n}개)")
    except Exception as error:   # 장부가 안 돼도 목록 갱신은 한다
        print(f"[catalog] 처음 들어온 일정 장부를 못 고침: {error}")
    # 요금 장부(가격 추이·요금 내린 크루즈)
    try:
        import price_log
        log = price_log.load()
        price_log.update(log, data)
        if price_log.save(log):
            print("[catalog] 요금 장부 갱신")
    except Exception as error:
        print(f"[catalog] 요금 장부를 못 고침: {error}")
    text = json.dumps(data, ensure_ascii=False, indent=0, sort_keys=True) + "\n"
    if OUT.exists() and OUT.read_text(encoding="utf-8") == text:
        print(f"[catalog] 그대로 ({len(items)}편)")
        return 0
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text, encoding="utf-8", newline="\n")
    print(f"[catalog] 갱신 ({len(items)}편, {data.get('generated_at', '')})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
