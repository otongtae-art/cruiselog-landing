"""멈춤 알림(2026-12-23 대장 지시, 토론 11번). .github/workflows/site-health.yml 이 하루 두 번 부른다.
저장소 안의 일정 목록이 30시간 넘게 그대로이거나 감시 반복이 7시간 넘게 돈 적이 없으면 실패로 끝난다.
깃허브는 예약 작업이 실패하면 저장소 주인에게 메일을 보낸다(계정의 기본 알림). 새 계정·비밀값·실제 사이트 방문이 없다."""
import json
import os
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data" / "sailings"
MAX_AGE, MAX_IDLE = 30, 7


def hours(stamp, now):
    return (now - datetime.fromisoformat(str(stamp).replace("Z", "+00:00"))).total_seconds() / 3600


def stale(now, folder=DATA):
    out = []
    age = hours(json.loads((folder / "catalog.json").read_text(encoding="utf-8"))["generated_at"], now)
    print(f"일정 목록: {age:.1f}시간 전 것")
    if age > MAX_AGE:
        hold = None
        if (folder / "guard.json").exists():
            hold = json.loads((folder / "guard.json").read_text(encoding="utf-8")).get("hold")
        why = "새 목록이 갑자기 달라져 직전 목록을 쓰는 중: " + ", ".join(f"{k} {a}→{b}" for k, a, b in hold["why"]) if hold else "새 목록이 들어오지 않음(정보 수집이나 사이트 만들기가 멈췄는지 확인)"
        out.append(f"일정 목록이 {age:.0f}시간째 그대로예요. {why}")
    return out


def idle(now):
    """감시 반복(site-build)이 마지막으로 살아 있던 때. 공개 저장소라 읽기만 한다."""
    repo, token = os.environ.get("GITHUB_REPOSITORY"), os.environ.get("GH_TOKEN")
    if not repo or not token:
        return []
    ask = urllib.request.Request(f"https://api.github.com/repos/{repo}/actions/workflows/site-build.yml/runs?per_page=10",
                                 headers={"Authorization": f"Bearer {token}", "User-Agent": "site-health"})
    with urllib.request.urlopen(ask, timeout=60) as r:
        runs = json.load(r)["workflow_runs"]
    if any(x["status"] == "in_progress" for x in runs):
        return []
    last = min((hours(x["updated_at"], now) for x in runs if x["conclusion"] == "success"), default=999)
    print(f"감시 반복: 지금 안 돎, 마지막 성공 {last:.1f}시간 전")
    return [f"사이트를 만드는 감시 반복이 {last:.0f}시간째 멈춰 있어요"] if last > MAX_IDLE else []


def main():
    now = datetime.now(timezone.utc)
    bad = stale(now)
    try:
        bad += idle(now)
    except (OSError, ValueError, KeyError) as error:
        print(f"::warning::감시 반복 상태를 못 읽음: {error}")
    for line in bad:
        print(f"::error::{line}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
