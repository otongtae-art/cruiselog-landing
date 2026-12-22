"""/credits 에 싣는 목록 두 개를 제작 저장소(cruise-allimi-video main)에서 받아 data/ 에 둔다.
- 배 사진: kit/photos.mjs 의 PHOTOS → data/photos.json
- 영상 클립(2026-12-23, CC BY 등 저작자 표시 조건): data/credits/video-clips.json → data/video-clips.json
감시(watch.sh)가 3분마다 부른다. 내용이 바뀌었을 때만 파일을 고쳐 쓰므로, 바뀌면 감시가 사이트를 다시 만든다.
받지 못하거나(없음·네트워크) 형식이 깨졌으면 받아 둔 파일을 그대로 둔다. 비밀값 없음."""
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

BASE = "https://raw.githubusercontent.com/otongtae-art/cruise-allimi-video/main/"
DATA = Path(__file__).resolve().parent.parent / "data"


def get(path):
    req = urllib.request.Request(BASE + path, headers={"User-Agent": "site-build", "Cache-Control": "no-cache"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read().decode("utf-8")


def save(name, value):
    out = DATA / name
    new = json.dumps(value, ensure_ascii=False, indent=1) + "\n"
    if out.exists() and out.read_text(encoding="utf-8") == new:
        return False
    out.write_text(new, encoding="utf-8", newline="\n")
    return True


def photos():
    src = get("kit/photos.mjs")
    body = src.split("export const PHOTOS = [", 1)[1].split("\n];", 1)[0]
    # 한 줄에 객체 하나. 줄 끝의 '// 메모'는 읽지 않는다(12-19 부터 메모 달린 줄 때문에 목록 전체를 못 받던 문제)
    items = [json.JSONDecoder().raw_decode(line.strip())[0] for line in body.splitlines() if line.strip().startswith("{")]
    if not items:
        raise ValueError("사진 0장")
    return items


def clips():
    value = json.loads(get("data/credits/video-clips.json"))
    if not isinstance(value, (list, dict)):
        raise ValueError("목록 형식이 아님")
    return value


def main():
    for name, fn in (("photos.json", photos), ("video-clips.json", clips)):
        try:
            changed = save(name, fn())
            print(f"[credits] {name}: {'바뀜' if changed else '그대로'}")
        except urllib.error.HTTPError as error:
            print(f"[credits] {name}: 아직 없음({error.code}) — 받아 둔 파일 유지")
        except Exception as error:
            print(f"[credits] {name}: 받지 못함({error.__class__.__name__}) — 받아 둔 파일 유지")
    return 0


if __name__ == "__main__":
    sys.exit(main())
