"""올리기 전 짧은 화면 시험(2026-12-23 대장 지시, 토론 11번). 만든 사이트를 이 컴퓨터 안에서만 열어 본다. 실제 사이트는 부르지 않는다.

    python _build/screen_check.py [폴더]      # 기본: 저장소 맨 위(반영한 결과)

주요 화면을 휴대폰 폭(375)과 컴퓨터 폭(1280)으로 열어 네 가지만 본다: 화면이 열리나, 내용이 있나, 옆으로 넘치지 않나, 단추·제목이 겹치거나 잘리지 않나.
돌려주는 값: 0 통과, 1 화면이 잘못됨(올리지 않는다), 0 + 경고 = 크롬이 없거나 시험 자체를 못 함(시험 탓에 자료 갱신이 멈추지 않게).
크롬만 쓴다. 따로 까는 것과 비밀값이 없다."""
import functools
import http.server
import json
import re
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from urllib.parse import urlsplit, unquote

ROOT = Path(__file__).resolve().parent.parent
WIDTHS = (375, 1280)
HARNESS = """<!doctype html><meta charset="utf-8"><title>시험</title><body style="margin:0"><pre id="out"></pre><script>
var JOBS=%s, OUT=[], errs={};
function look(w, must, W){
  var d=w.document, bad=[], R=function(e){return e.getBoundingClientRect()}, seen=function(e){var r=R(e),s=w.getComputedStyle(e);return r.width>1&&r.height>1&&s.visibility!=='hidden'&&+s.opacity>.05};
  if((d.body.innerText||'').trim().length<80) return ['내용이 비어 있음'];
  if(!d.querySelector(must)) bad.push('있어야 할 것이 없음: '+must);
  var over=d.documentElement.scrollWidth-d.documentElement.clientWidth; if(over>1) bad.push('옆으로 넘침 '+over+'px');
  var name=function(e){return (e.innerText||e.className||e.tagName).trim().replace(/\\s+/g,' ').slice(0,24)};
  // 잘림: 제목과 단추 글자가 자기 칸보다 넓다
  [].forEach.call(d.querySelectorAll('main h1,main h2,.ep-btn-t,.sq-go,.tp-cta,.cmpb'),function(e){if(seen(e)&&e.scrollWidth>e.clientWidth+2&&w.getComputedStyle(e).display!=='inline') bad.push('글자 잘림: '+name(e))});
  // 겹침: 한 묶음 안의 이웃한 칸끼리 6px 넘게 겹친다
  [].forEach.call(d.querySelectorAll('main section,.rw-l,.rc-grid,.qp,.rs-list,.sq,.fd-bar'),function(b){var k=[].filter.call(b.children,function(e){var p=w.getComputedStyle(e).position;return seen(e)&&p!=='absolute'&&p!=='fixed'&&p!=='sticky'});
    for(var i=1;i<k.length;i++){var a=R(k[i-1]),c=R(k[i]),x=Math.min(a.right,c.right)-Math.max(a.left,c.left),y=Math.min(a.bottom,c.bottom)-Math.max(a.top,c.top);if(x>6&&y>6){bad.push('겹침: '+name(k[i-1])+' / '+name(k[i]));break}}});
  return bad;
}
function run(i){
  if(i>=JOBS.length){document.getElementById('out').textContent='RESULT'+JSON.stringify(OUT)+'END';fetch('/__done',{method:'POST',body:JSON.stringify(OUT)});return}
  var j=JOBS[i],f=document.createElement('iframe'),er=[],t0=Date.now(),done=false;f.style.cssText='border:0;display:block;width:'+j.w+'px;height:'+(j.w<700?812:900)+'px';
  var end=function(bad){if(done)return;done=true;OUT.push({u:j.u,w:j.w,bad:bad.concat(er.slice(0,2))});f.remove();run(i+1)};
  f.onload=function(){try{f.contentWindow.addEventListener('error',function(e){if(e.message)er.push('화면 오류: '+e.message)})}catch(e){}
    (function wait(){var w=f.contentWindow,ok=false;try{ok=w.document.querySelector(j.must)&&!w.document.documentElement.classList.contains('fd-wait')}catch(e){}
      if(ok||Date.now()-t0>15000)setTimeout(function(){try{end(look(w,j.must,j.w))}catch(e){end(['열리지 않음: '+e.message])}},500);else setTimeout(wait,150)})()};
  f.src=j.u;document.body.appendChild(f);
}
run(0);
</script>"""


class Site(http.server.SimpleHTTPRequestHandler):
    """Vercel 처럼 /find → find/index.html 또는 find.html 로 연다."""
    harness, done = "", None

    def translate_path(self, path):
        p = unquote(urlsplit(path).path).strip("/")
        base = Path(self.directory)
        for c in (base / p, base / p / "index.html", base / (p + ".html")):
            if c.is_file():
                return str(c)
        return str(base / p)

    def do_GET(self):
        if urlsplit(self.path).path == "/__check":
            body = self.harness.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def do_POST(self):
        type(self).done = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode("utf-8"))
        self.send_response(204)
        self.end_headers()

    def log_message(self, *a):
        pass


def pages(root):
    """시험할 주소. 일정 번호와 편 이름은 그날 자료에서 고른다."""
    out = [("/", ".sq-go"), ("/find", ".rw"), ("/find?korea=1", ".rw, .fd-none:not([hidden])"), ("/find/anywhere", ".rc"), ("/v", "main a"), ("/find/saved", "h1"), ("/guide", "main a")]
    data = json.loads((root / "find" / "data.json").read_text(encoding="utf-8"))
    ids = [r["id"] for r in data["rows"]]
    out += [(f"/find/trip?id={ids[i]}", ".tp-cta") for i in sorted({0, len(ids) // 2, len(ids) - 1})]
    # 날짜와 요금 글(articles.py)은 모두 본다. 출발지·여행지가 늘면 글도 저절로 늘어난다
    out += [(f"/guide/{p.parent.name}", "h1") for p in sorted((root / "guide").glob("*/index.html"))]
    eps = sorted((p for p in (root / "v").glob("*/index.html") if not p.parent.name.isdigit()), key=lambda p: p.parent.name)
    return out + [(f"/v/{eps[i].parent.name}", "h1") for i in sorted({0, len(eps) // 3, 2 * len(eps) // 3, len(eps) - 1} if eps else ())]


def check(root):
    """[(주소, 폭, [문제])]. 시험 자체를 못 하면 None."""
    from build import find_chrome
    chrome = find_chrome()
    if not chrome:
        print("::warning::크롬이 없어 화면 시험을 건너뜀")
        return None
    jobs = [{"u": u, "w": w, "must": m} for w in WIDTHS for u, m in pages(root)]

    class Here(Site):
        harness, done = HARNESS % json.dumps(jobs, ensure_ascii=False).replace("</", "<\\/"), None
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Here, directory=str(root)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        args = [chrome, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--window-size=1400,1000",
                "--remote-debugging-port=0", f"--user-data-dir={tmp}"] + (["--no-sandbox"] if sys.platform.startswith("linux") else [])
        proc = subprocess.Popen(args + [f"http://127.0.0.1:{server.server_port}/__check"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        end = time.time() + 240
        while Here.done is None and time.time() < end and proc.poll() is None:
            time.sleep(.3)
        proc.terminate()
        try:
            proc.wait(15)
        except subprocess.TimeoutExpired:
            proc.kill()
    server.shutdown()
    return Here.done


def main():
    root = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT
    try:
        got = check(root)
    except (OSError, ValueError, KeyError) as error:
        if not (root / "find" / "data.json").is_file() or isinstance(error, (ValueError, KeyError)):
            print(f"::warning::화면 시험: 일정 자료를 읽을 수 없음 {error}")
            return 1
        print(f"::warning::화면 시험을 못 함: {error}")
        return 0
    if got is None:
        print("::warning::화면 시험이 끝나지 않아 건너뜀")
        return 0
    bad = [x for x in got if x["bad"]]
    for x in bad:
        print(f"::warning::화면 {x['w']} {x['u']}: " + " / ".join(x["bad"][:4]))
    print(f"[화면 시험] {len(got)}개 화면 중 {len(bad)}개 문제")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
