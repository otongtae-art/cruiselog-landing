#!/usr/bin/env bash
# 게시된 편의 정리본 페이지를 만드는 감시 반복(.github/workflows/site-build.yml 이 부른다).
# 1) 시작할 때 사이트 전체를 한 번 다시 만든다(D-day·지난 일정 처리).
# 2) 그다음 3분마다 제작 저장소의 게시 장부(cruise-queue/ledger/posts.json)를 읽어
#    새로 게시된 편이 있으면 /v/<slug> 를 만들어 커밋·push 한다 → Vercel 이 자동 배포.
# 비밀값 없음. 사람 정보 없음(장부에는 게시물 id 만 있다).
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"
export PYTHONIOENCODING=utf-8
LIMIT_SEC="${WATCH_SECONDS:-19800}"     # 5시간 30분 뒤 끝내고 워크플로가 자기 자신을 다시 부른다
START=$(date +%s)

undo() { git reset -q; git checkout -- . ; git clean -fdq -- v guide data/episodes data/sailings; }
# 만들기·올리기가 실패하면 PENDING 에 까닭을 남겨 다음 차례에 다시 한다. 세 번 이어서 실패하면 30분에 한 번만 다시 한다
PENDING=""; FAILS=0; NEXT_TRY=0
build_and_push() {
  if try_build "$1"; then PENDING=""; FAILS=0; NEXT_TRY=0; return 0; fi
  PENDING="$1"; FAILS=$((FAILS + 1))
  if [ $FAILS -ge 3 ]; then NEXT_TRY=$(( $(date +%s) + 1800 )); else NEXT_TRY=0; fi
  echo "::warning::'$1' 실패 ${FAILS}번째 — 다시 할 예정"; return 1
}

try_build() {
  local why="$1"
  sed -i 's/"mode": "practice"/"mode": "live"/' _build/config.json
  python _build/build.py --apply
  local rc=$?
  git checkout -- _build/config.json
  if [ $rc -ne 0 ]; then echo "::warning::사이트 검사 실패 — 반영하지 않음"; undo; return 1; fi
  # 올리기 전 짧은 화면 시험(안 열림·넘침·잘림·겹침). 문제가 있으면 올리지 않는다 → 지금 사이트가 그대로 남는다
  if ! python _build/screen_check.py; then
    echo "::warning::화면 시험 실패 — 올리지 않음"; undo; return 1
  fi
  # ':!_build/...' 는 git 이 '_' 를 짧은 매직으로 읽어 실패한다(12-15~16 새 편이 안 올라간 원인). 긴 형식으로 쓴다
  if ! git add -A -- . ':(exclude)_build/config.json'; then
    echo "::warning::git add 실패 — 되돌림"; undo; return 1
  fi
  if git diff --cached --quiet; then echo "[watch] 바뀐 것 없음"; return 0; fi
  git commit -q -m "정리본 자동 생성: $why [$(TZ=Asia/Seoul date +%Y-%m-%d\ %H:%M)]"
  for i in 1 2 3; do
    if git push -q; then echo "[watch] push 함: $why"; return 0; fi
    git pull -q --rebase || { git rebase --abort; break; }
    sleep $((i * 5))
  done
  # 못 올린 커밋을 남겨 두면 다음 pull 이 계속 막힌다. 자동으로 만든 커밋이라 버리고 다음 차례에 새로 만든다
  echo "::warning::push 실패"; git fetch -q && git reset -q --hard '@{u}'; return 1
}

git pull -q --rebase || true
python _build/sync_episodes.py || echo "::warning::장부를 못 읽음(다음 차례에 다시)"
python _build/sync_catalog.py || echo "::warning::일정 목록을 못 받음(다음 차례에 다시)"
timeout 300 python _build/sync_ports.py || echo "::warning::새 항구 위치를 못 찾음(다음 차례에 다시)"
timeout 300 python _build/check_links.py || echo "::warning::판매 주소를 확인하지 못함(다음 차례에 다시)"
python _build/sync_fx.py --force || echo "::warning::환율을 못 받음(직전 값 유지)"
python _build/sync_credits.py || echo "::warning::사진·영상 정보 목록을 못 받음(받아 둔 목록 유지)"
# 새 배·여행지 사진의 작은 사본(assets/photos). 못 만들면 위키미디어의 작은 주소를 그대로 쓴다(화면은 안 깨진다)
copies() { timeout 600 python _build/photo_copies.py || echo "::warning::사진 사본을 못 만듦(다음 차례에 다시)"; }
python -m pip install -q Pillow || true
copies
kst_day() { TZ=Asia/Seoul date +%Y-%m-%d; }
BUILT_DAY=""; TODAY="$(kst_day)"
build_and_push "전체 다시 만들기" && BUILT_DAY="$TODAY"

LAST=$(git rev-parse HEAD)
while [ $(( $(date +%s) - START )) -lt "$LIMIT_SEC" ]; do
  sleep 180
  # 반영 못 한 빌드 찌꺼기가 남아 있으면 pull 이 매번 막히므로 먼저 치운다
  git checkout -- . ; git clean -fdq -- v guide data/episodes data/sailings
  git pull -q --rebase || { echo "::warning::pull 실패"; continue; }
  NOW=$(date +%s)
  if [ -n "$PENDING" ]; then
    # 지난번에 실패한 것부터 다시(밀린 자료는 아래에서 새로 받아 함께 만든다)
    [ "$NOW" -ge "$NEXT_TRY" ] || [ "$(git rev-parse HEAD)" != "$LAST" ] || continue
    LAST=$(git rev-parse HEAD)
    python _build/sync_catalog.py || echo "::warning::일정 목록을 못 받음"
    python _build/sync_fx.py || echo "::warning::환율을 못 받음(직전 값 유지)"
    python _build/sync_episodes.py || echo "::warning::장부를 못 읽음"
    TODAY="$(kst_day)"
    build_and_push "$PENDING" || continue
    BUILT_DAY="$TODAY"; LAST=$(git rev-parse HEAD)
  fi
  if [ "$(git rev-parse HEAD)" != "$LAST" ]; then
    # 사람이 코드·정보 파일을 push 했으면 전체를 다시 만든다
    build_and_push "새 커밋 반영"; LAST=$(git rev-parse HEAD)
  fi
  # 한국 날짜가 바뀌었으면 자료가 그대로여도 전체를 다시 만든다(지난 일정·D-day·추천 칸). 실패하면 다음 차례에 다시 한다
  TODAY="$(kst_day)"
  if [ "$TODAY" != "$BUILT_DAY" ]; then
    python _build/sync_fx.py --force || echo "::warning::환율을 못 받음(직전 값 유지)"
    build_and_push "날짜 바뀜 $TODAY" && BUILT_DAY="$TODAY"
    LAST=$(git rev-parse HEAD)
  fi
  # 정보수집 세션의 일정 목록(매일 09:10 갱신)이 바뀌었으면 다시 만든다 — 요금·편수·선택지가 사람 손 없이 바뀐다
  python _build/sync_catalog.py || echo "::warning::일정 목록을 못 받음"
  python _build/sync_fx.py || echo "::warning::환율을 못 받음(직전 값 유지)"
  if [ -n "$(git status --porcelain -- data/sailings data/fx.json)" ]; then
    timeout 300 python _build/sync_ports.py || echo "::warning::새 항구 위치를 못 찾음"
    copies
    build_and_push "일정 목록 갱신"; LAST=$(git rev-parse HEAD)
  fi
  # 사진·영상 저작자 표시 목록(제작 저장소)이 바뀌었으면 /credits 를 다시 만든다
  python _build/sync_credits.py >/dev/null || echo "::warning::사진·영상 정보 목록을 못 받음"
  if [ -n "$(git status --porcelain -- data/photos.json data/video-clips.json)" ]; then
    build_and_push "사진·영상 정보 갱신"; LAST=$(git rev-parse HEAD)
  fi
  if ! python _build/sync_episodes.py; then echo "::warning::장부를 못 읽음"; continue; fi
  if [ -n "$(git status --porcelain -- data/episodes)" ]; then
    build_and_push "$(git status --porcelain -- data/episodes | awk '{print $2}' | xargs -n1 basename | sed 's/\.json$//' | paste -sd, -)"
    LAST=$(git rev-parse HEAD)
  fi
done
echo "[watch] 시간이 다 돼서 끝냄"
