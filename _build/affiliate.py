"""제휴 링크 스위치(2026-12-26). 지금은 꺼져 있다.

config.json 의 affiliate_enabled 가 true 이고 affiliate_sellers 에 그 판매처가 있을 때만, 그 판매처로 나가는 주소가 제휴 주소로 바뀐다.
    "affiliate_sellers": {"판매처 이름": {"add": "주소 뒤에 붙일 값"}}                     # 예: "aid=1&sid=2"
    "affiliate_sellers": {"판매처 이름": {"wrap": "https://제휴사/이동?u={url}"}}          # 원래 주소를 감싸는 곳
함께 바뀌는 것은 '광고' 표시, 수수료 안내 한 줄, 개인정보처리방침뿐이다. 요금·순서·다른 판매처 주소는 그대로다(selfcheck 가 만들 때마다 확인한다).
켜기 전에 끝나 있어야 하는 것: 제휴사 승인, 상업용으로 써도 되는 호스팅, affiliate_since(켜는 날)."""
from urllib.parse import quote, urlsplit

LABEL = "광고"
NOTE = "에서 예약하면 크루즈알리미가 수수료를 받아요. 요금 순서는 수수료와 상관없어요."      # 앞에 판매처 이름. find.js 의 adNote 와 같은 문장
ACTIVE = {}


def setup(config):
    """켜져 있으면 판매처별 규칙을 ACTIVE 에 넣는다. 돌려주는 값은 설정이 잘못된 까닭들(비어 있으면 정상)."""
    ACTIVE.clear()
    if not config.get("affiliate_enabled"):
        return []
    bad = []
    for name, x in (config.get("affiliate_sellers") or {}).items():
        add, wrap = (x or {}).get("add") or "", (x or {}).get("wrap") or ""
        if bool(add) == bool(wrap):
            bad.append(f"{name}: add 와 wrap 가운데 하나만 적어야 함")
        elif add and (add[0] in "?&" or "=" not in add or " " in add):
            bad.append(f"{name}: add 는 '이름=값&이름=값' 모양이어야 함")
        elif wrap and (not wrap.startswith("https://") or wrap.count("{url}") != 1):
            bad.append(f"{name}: wrap 은 https 주소이고 {{url}} 이 한 번 들어가야 함")
        else:
            ACTIVE[name] = {"add": add, "wrap": wrap}
    return bad


def link(url, name):
    """(나갈 주소, 제휴 링크인지)."""
    rule = ACTIVE.get(name)
    if not url or not rule:
        return url, False
    if rule["wrap"]:
        return rule["wrap"].replace("{url}", quote(url, safe="")), True
    head, _, tail = url.partition("#")
    return head + ("&" if "?" in head else "?") + rule["add"] + ("#" + tail if tail else ""), True


def note(names, tag="p"):
    """수수료 안내 한 줄(정적 페이지용). 화면을 자바스크립트로 그리는 곳은 find.js 의 adNote."""
    names = list(dict.fromkeys(n for n in names if n))
    return f'<{tag} class="affiliate-note ad-note"><b>{LABEL}</b> {"·".join(names)}{NOTE}</{tag}>' if names else ""


def selfcheck(seller, today):
    """만들 때마다: 켜고 끄는 것이 그 판매처의 주소와 표시 말고는 아무것도 바꾸지 않는지. seller = episodes._seller."""
    keep, bad = dict(ACTIVE), []
    day = f"{today:%Y-%m-%d}"
    rows = [{"name": n, "amount": a, "currency": "KRW", "kind": "cruise_only", "url": f"https://{h}.example/p?id={a}#x", "checked_at": day}
            for n, a, h in (("가", 300000, "a"), ("나", 200000, "b"), ("다", 250000, "c"))]
    try:
        ACTIVE.clear()
        off = [seller(dict(r), 1.0) for r in rows]
        if any("af" in x for x in off):
            bad.append("꺼져 있는데 제휴 표시가 붙음")
        for rule in ({"add": "aid=1", "wrap": ""}, {"add": "", "wrap": "https://go.example/?u={url}"}):
            ACTIVE.clear()
            ACTIVE["가"] = rule
            on = [seller(dict(r), 1.0) for r in rows]
            for a, b in zip(off, on):
                same = {k: v for k, v in b.items() if k not in ("u", "af")} == {k: v for k, v in a.items() if k != "u"}
                if not same or (b["n"] != "가" and (b["u"] != a["u"] or "af" in b)):
                    bad.append(f"제휴와 상관없는 값이 바뀜: {b['n']}")
                if b["n"] == "가" and (b["u"] == a["u"] or b.get("af") != 1 or not urlsplit(b["u"]).hostname):
                    bad.append("제휴 주소나 표시가 붙지 않음")
            if [x["n"] for x in sorted(off, key=lambda x: x["krw"])] != [x["n"] for x in sorted(on, key=lambda x: x["krw"])]:
                bad.append("제휴를 켜면 요금 순서가 바뀜")
    finally:
        ACTIVE.clear()
        ACTIVE.update(keep)
    return bad
