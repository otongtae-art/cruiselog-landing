# 사이트 생성기 사용법

| 파일 | 하는 일 |
|---|---|
| `config.json` | 사이트 주소(`site_url`), 카카오 채널 주소, 검색 인증 코드, 측정 도구, 배포 모드. 도메인이 바뀌면 `site_url` 한 줄만 고친다 |
| `fields.py` | 데이터 칸 이름을 모아 둔 곳. 기준은 `../DATA_FORMAT.md`(schema_version 1). 칸 이름이 바뀌면 여기만 고친다 |
| `build.py` | `data/`의 정보 파일 → 사이트 전체 생성 → 검사 |
| `deploy.ps1` | 작업 스케줄러가 부르는 무인 배포. 연습 모드에서는 생성·검사만 한다 |
| `templates/base.html` | 모든 페이지의 공통 머리말·꼬리말 |
| `pages/` | 손으로 쓴 소개·개인정보처리방침 본문 |
| `sample_data/` | 미리보기용 견본. 실제 반영에는 절대 쓰지 않는다 |

## 자주 쓰는 명령 (landing 폴더에서)

```powershell
python _build/build.py --samples                          # 견본으로 미리보기 생성 → _build/_out/site
python _build/build.py --samples --today 2027-01-05       # 날짜를 바꿔 종료 처리 시험
python -m http.server 4173 --bind 127.0.0.1 --directory _build/_out/site   # 열어 보기
powershell -NoProfile -ExecutionPolicy Bypass -File _build\deploy.ps1 -Practice
```

## 안전장치
- 검사에 떨어진 정보 파일은 그 파일만 건너뛰고 기록한다.
- 결과 검사(필수 파일, 사이트 안 링크, 사이트맵, 파트너 페이지 검색 차단, 출처·확인일 표시, 페이지 수 급감)에 하나라도 걸리면 반영하지 않는다.
- 공개할 정보가 `min_records_to_apply`건 미만이면 반영하지 않는다(지금 사이트를 빈 화면으로 덮지 않기 위해).
- 견본이 섞인 생성은 반영하지 않는다.
- `deploy.mode`가 `live`가 아니면 반영·커밋·push를 하지 않는다. `deploy.paused`가 정지 스위치다.
- 3회 연속 실패하면 `logs/STOPPED` 파일을 만들고 멈춘다.

## 실제 정보 파일로 시험하기(반영하지 않음)
```powershell
python _build/build.py --from <폴더> --out _build/_out/site-real   # 폴더 안에 schedule/ ship/ line/ guide/ prep/
```

## 정리본(/v/번호)
- `data/videos.json`의 한 줄 = 정리본 한 장. 칸: `no`(번호), `info_id`(연결할 정보 id), `title`(정리본 제목, `[ ]`는 강조), `dm_kind`(모양).
  지금 1~5번은 **임시 번호**(`"provisional": true`)다. 장부 번호가 정해지면 `no`만 바꾼다.
- `dm_kind`: itinerary 일정표 · checklist 체크리스트 · cost 비용 정리 · compare 비교표 · guide 이용 안내 · faq 자주 묻는 질문.
  비우면 정보 종류로 정한다(일정 → 일정표, 준비 → 이용 안내, 포함·별도가 있으면 비용 정리, 표가 있으면 비교표, 그 밖은 자주 묻는 질문).
- 한 번호로 `/v/N`(검색에 보임), `/v/N/i`·`/v/N/t`·`/v/N/y`(같은 화면, 검색 차단, 방문 수를 따로 세기 위한 주소)를 만든다.
  없는 번호는 `vercel.json`의 rewrites로 정리본 목록 `/v`가 열린다.
- 정리본 한 장 이미지(PNG 1080×1350, 길면 1080×1920)는 크롬을 화면 없이 띄워 만든다. 크롬은 `CHROME` 환경 변수 →
  `google-chrome`/`chromium` → 윈도우 기본 위치 순서로 찾고, 없으면 이미지 없이 만든다(저장 버튼이 빠지고 미리보기는 기본 이미지).
  이름에 내용 꼬리표가 붙어(`sheet-xxxxxxxxxx.png`) 내용이 같으면 다시 찍지 않는다. 찍어 둔 것은 `_build/_cache/`(커밋 안 함).
- 클라우드에서 돌리는 초안: `cloud/site-build.yml.draft`(아직 켜지 않음).
