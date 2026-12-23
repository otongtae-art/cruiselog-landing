"""배·항구·여행지 사진의 작은 사본을 assets/photos/ 에 둔다(2026-12-23 대장: 위키미디어 1280px 원본을 200px 칸에 불러와 늦게 뜸).

- 대상: 일정 목록 photo 칸과 data/place_photos.json 의 사진 가운데, 줄여서 다시 올려도 되는 라이선스만(ALLOW).
  CC BY·BY-SA 는 작가·라이선스·바꾼 점을 /credits 에 적고, BY-SA 사본은 같은 조건으로 둔다. ND·NC·모르는 조건은 옮기지 않는다.
- 사본이 없는 사진은 위키미디어의 작은 주소(small_url)를 그대로 부른다. 그래서 이 파일을 돌리지 않아도 화면은 깨지지 않는다.
- 클라우드(watch.sh)가 새 사진이 생기면 스스로 만든다. 한 번에 LIMIT 장까지, 막히면(429) 멈추고 다음에 이어서.

    python _build/photo_copies.py          # 없는 사본 만들기(Pillow 필요)
    python _build/photo_copies.py --list   # 받지 않고 목록만
"""
import hashlib
import io
import json
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "photos"
ALLOW = re.compile(r"^(CC0( 1\.0)?|Public domain|KOGL Type 1|CC BY(-SA)? \d\.\d( [a-z]{2})?)$", re.I)
SMALL, BIG, LIMIT = 480, 960, 40


def small_url(url, width=500):
    """위키미디어 1280px 주소 → 작은 주소. 위키미디어가 미리 만들어 두는 폭(500·960)만 쓴다."""
    return re.sub(r"/1280px-(?=[^/]+$)", f"/{width}px-", str(url or ""))


def name_of(url):
    return hashlib.sha1(str(url).encode()).hexdigest()[:12]


def allowed(ph):
    return bool(ALLOW.match(str((ph or {}).get("license") or "").strip()))


def pick(ph):
    """화면에 쓸 작은 사진 주소. 우리 사본이 있으면 그것, 없으면 위키미디어의 작은 주소."""
    n = name_of(ph["url"])
    if allowed(ph) and (OUT / f"{n}-s.webp").is_file() and (OUT / f"{n}.webp").is_file():
        return f"/assets/photos/{n}-s.webp"
    return small_url(ph["url"])


def places():
    try:
        return json.loads((ROOT / "data" / "place_photos.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def wanted():
    out = {}
    raw = json.loads((ROOT / "data" / "sailings" / "catalog.json").read_text(encoding="utf-8"))
    every = [s.get("photo") for s in raw.get("sailings") or []] + [p for v in places().values() for p in v]
    for ph in every:
        if isinstance(ph, dict) and str(ph.get("url") or "").startswith("https://upload.wikimedia.org/") and allowed(ph):
            out[ph["url"]] = ph
    return out


def make(url):
    from PIL import Image
    req = urllib.request.Request(small_url(url, BIG), headers={"User-Agent": "photo-resize/1.0"})
    im = Image.open(io.BytesIO(urllib.request.urlopen(req, timeout=30).read())).convert("RGB")
    save(im, name_of(url))


def save(im, name):
    OUT.mkdir(parents=True, exist_ok=True)
    for w, tail, q in ((BIG, "", 74), (SMALL, "-s", 72)):
        one = im if im.width <= w else im.resize((w, round(im.height * w / im.width)))
        one.save(OUT / f"{name}{tail}.webp", "WEBP", quality=q, method=6)


def main():
    want = wanted()
    miss = [u for u in want if not (OUT / f"{name_of(u)}-s.webp").is_file()]
    print(f"옮겨도 되는 사진 {len(want)}장, 아직 사본이 없는 것 {len(miss)}장")
    if "--list" in sys.argv:
        for u in miss:
            print(want[u].get("license"), u)
        return
    for u in miss[:LIMIT]:
        try:
            make(u)
        except urllib.error.HTTPError as err:
            print("받지 못함", err.code, u)
            if err.code == 429:
                return
        except (OSError, ValueError) as err:
            print("받지 못함", type(err).__name__, u)
        time.sleep(3)


if __name__ == "__main__":
    main()
