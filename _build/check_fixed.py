"""코드에 박힌 고정값 찾기(2026-12-23 대표 "고정값은 없어야해 날짜 체크해서 항상 변화하도록").
화면을 그리는 코드(assets/*.js, 생성기, 손으로 쓴 페이지)의 글자 안에 지금 자료에 있는 여행지·항구·나라·배·선사 이름이나
날짜·금액이 적혀 있으면 빌드를 실패시킨다. 주석과 설명 글은 보지 않는다.
변하지 않는 사실(분류표, 영어 이름 사전, 배 사진 파일 등)은 그 줄에 '고정 허용: 이유'를,
여러 줄이면 '고정 허용 시작: 이유' ~ '고정 허용 끝' 을 주석으로 적는다. 이유 없는 허용은 실패로 친다.

    python _build/check_fixed.py          # 찾은 것
    python _build/check_fixed.py --allow  # 허용한 곳과 이유
"""
import ast
import json
import re
import sys
from pathlib import Path

JS = ("find.js", "trip.js", "saved.js", "site.js", "live.js", "sheet.js", "from.js", "mine.js", "count.js")
PY = ("episodes.py", "articles.py", "affiliate.py", "port_names.py", "build.py", "fields.py")
PATTERNS = (("날짜", re.compile(r"\b20[2-9]\d[-./년]\s?\d{1,2}|\d{1,2}월 ?\d{1,2}일")),
            ("금액", re.compile(r"\d[\d,.]*만 ?\d*천? ?원|(?:US)?\$\d|₩\d|1달러 \d")))
# 항구 이름과 글자가 같은 흔한 말, 그리고 여행지가 아니라 분류 이름인 것
COMMON = {"기타", "바다 위", "하기", "이든", "고치", "리가", "한국 출발"}
MARK = re.compile(r"고정 허용( 시작)?(:?)\s*(.*)")


def names(root):
    """지금 자료에 있는 이름들. 자료가 바뀌면 찾는 말도 바뀐다."""
    out = set()
    try:
        raw = json.loads((root / "data/sailings/catalog.json").read_text(encoding="utf-8"))
        for s in raw.get("sailings") if isinstance(raw, dict) else raw:
            out |= {s.get("ship"), s.get("line"), s.get("region"), s.get("embark_port"), s.get("disembark_port"), *(s.get("route") or [])}
        geo = json.loads((root / "data/ports_geo.json").read_text(encoding="utf-8"))
        out |= set(geo) | {(g or {}).get("country") for g in geo.values()}
    except (OSError, ValueError):
        pass
    out = {re.sub(r"\(.*?\)", "", x).strip() for x in out if x}
    return {x for x in out if len(x) >= 2 and re.search(r"[가-힣]", x) and x not in COMMON}


def js_strings(text):
    """(줄 번호, 글자) — 주석을 뺀 따옴표 안과 정규식 줄."""
    text = re.sub(r"/\*.*?\*/", lambda m: "\n" * m[0].count("\n"), text, flags=re.S)
    for n, line in enumerate(text.split("\n"), 1):
        code = re.sub(r"(^|[\s;{}(),])//.*$", r"\1", line)
        for m in re.finditer(r"'((?:[^'\\]|\\.)*)'|\"((?:[^\"\\]|\\.)*)\"|/((?:[^/\\\s]|\\.)*[가-힣](?:[^/\\]|\\.)*)/", code):
            yield n, next(x for x in m.groups() if x is not None)


def py_strings(text):
    tree = ast.parse(text)
    docs = {id(n.body[0].value) for n in ast.walk(tree) if isinstance(n, (ast.Module, ast.FunctionDef, ast.ClassDef))
            and n.body and isinstance(n.body[0], ast.Expr) and isinstance(n.body[0].value, ast.Constant)}
    for n in ast.walk(tree):
        if isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in docs:
            yield n.lineno, n.value


def html_strings(text):
    for n, line in enumerate(text.split("\n"), 1):
        yield n, re.sub(r"<[^>]+>", " ", line)


def allowed(text):
    """줄 번호 → 이유. 이유를 안 적으면 빈 글."""
    out, block = {}, None
    for n, line in enumerate(text.split("\n"), 1):
        if "고정 허용 끝" in line:
            block = None
            continue
        m = MARK.search(line)
        if m and m[1]:
            block = m[3].strip(" */->")
        if block is not None:
            out[n] = block
        elif m:
            out[n] = m[3].strip(" */->")
    return out


def files(root):
    here = root / "_build"
    return ([(root / "assets" / f, js_strings) for f in JS] + [(here / f, py_strings) for f in PY]
            + [(p, html_strings) for p in sorted((here / "pages").glob("about*.html")) + sorted((here / "templates").glob("*.html"))])


def scan(root):
    words = names(root)
    word_re = re.compile("|".join(re.escape(x) for x in sorted(words, key=len, reverse=True))) if words else None
    for path, reader in files(root):
        if not path.is_file():
            continue
        text = path.read_text(encoding="utf-8")
        ok = allowed(text)
        for n, s in reader(text):
            hit = [m[0] for m in word_re.finditer(s)] if word_re else []
            hit += [m[0] for _, p in PATTERNS for m in p.finditer(s)]
            if hit:
                yield f"{path.parent.name}/{path.name}:{n}", sorted(set(hit)), ok.get(n)


def find_fixed(root):
    return [f"고정값이 코드에 적혀 있음: {at} → {', '.join(hit[:6])}" for at, hit, why in scan(Path(root)) if not why]


if __name__ == "__main__":
    base = Path(__file__).resolve().parent.parent
    if "--allow" in sys.argv:
        for at, hit, why in scan(base):
            if why:
                print(f"{at} | {why} | {', '.join(hit[:5])}")
    else:
        found = find_fixed(base)
        print("\n".join(found) or "고정값 없음")
        sys.exit(1 if found else 0)
