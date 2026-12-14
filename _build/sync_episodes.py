"""게시 장부를 읽어 게시된 편의 정보 파일을 data/episodes/ 로 옮긴다(2026-12-14).

제작 저장소 otongtae-art/cruise-allimi-video 는 공개 저장소라 비밀값 없이 읽는다.
  - 장부: cruise-queue 브랜치 ledger/posts.json (실제 게시만: practice 가 아니고 ig_media_id 가 있는 줄)
  - 정보 파일: main 에 있으면 main, 없으면 cruise-queue (run.mjs publish 와 같은 순서)
사람 정보는 읽지도 쓰지도 않는다(장부에는 게시물 id 만 있다).

  python _build/sync_episodes.py            # 원격에서 읽기
  python _build/sync_episodes.py --local C:/path/to/video-repo --queue C:/path/to/queue  # 시험용
"""
import argparse
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from episodes import slug_of, trim  # noqa: E402

REPO = "otongtae-art/cruise-allimi-video"
RAW = "https://raw.githubusercontent.com/{repo}/{branch}/{path}"
SITE = "https://cruise-allimi.vercel.app"     # 제작 저장소 dm-pack.mjs 의 SITE 와 같다
OUT = Path(__file__).resolve().parent.parent / "data" / "episodes"


def fetch(branch, path):
    url = RAW.format(repo=REPO, branch=branch, path=path)
    try:
        with urllib.request.urlopen(url, timeout=30) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        if error.code == 404:
            return None
        raise


def read_local(root, path):
    p = Path(root) / path
    return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--local", help="제작 저장소 main 폴더(시험용)")
    ap.add_argument("--queue", help="cruise-queue 폴더(시험용)")
    args = ap.parse_args()
    get_main = (lambda p: read_local(args.local, p)) if args.local else (lambda p: fetch("main", p))
    get_queue = (lambda p: read_local(args.queue, p)) if args.queue else (lambda p: fetch("cruise-queue", p))

    ledger = get_queue("ledger/posts.json") or []
    OUT.mkdir(parents=True, exist_ok=True)
    wrote, kept = [], set()
    for row in ledger:
        if row.get("practice") or not row.get("ig_media_id") or not row.get("data_file"):
            continue
        data_file = row["data_file"]
        data = get_main(data_file) or get_queue(data_file)
        if not isinstance(data, dict):
            print(f"[sync] 정보 파일을 못 찾음: {data_file}")
            continue
        slug = slug_of(data, data_file)
        page_url = f"{SITE}/v/{slug}"
        if row.get("page_url") and row["page_url"] != page_url:
            print(f"[sync] 경고: 장부의 page_url({row['page_url']})과 계산한 주소({page_url})가 다름")
        item = trim(data, data_file, page_url)
        item["_from"]["posted_at"] = row.get("posted_at", "")
        target = OUT / f"{slug}.json"
        text = json.dumps(item, ensure_ascii=False, indent=1) + "\n"
        if not target.is_file() or target.read_text(encoding="utf-8") != text:
            target.write_text(text, encoding="utf-8", newline="\n")
            wrote.append(slug)
        kept.add(target.name)
    # 장부에서 빠진 편의 파일은 남겨 둔다(이미 보낸 DM 링크가 깨지지 않게).
    print(f"[sync] 게시된 편 {len(kept)}개 · 새로 쓰거나 바뀐 파일 {len(wrote)}개 {wrote}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
