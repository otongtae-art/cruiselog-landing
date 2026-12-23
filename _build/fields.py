# -*- coding: utf-8 -*-
"""데이터 파일의 칸 이름을 한 곳에 모아 둔 파일.

기준: 크루즈봇/cruise-influencer-bot/DATA_FORMAT.md (schema_version 1, 2026-12-02 확정)
칸 이름이 바뀌면 이 파일의 오른쪽 글자만 고친다.
build.py는 왼쪽의 대문자 이름만 쓴다.
"""

# ── 종류 ────────────────────────────────────────────────────────────────
KIND_SCHEDULE = "schedule"   # ① 일정
KIND_SHIP = "ship"           # ② 배
KIND_LINE = "line"           # ③ 선사·종류
KIND_GUIDE = "guide"         # ④ 기초 설명
KIND_PREP = "prep"           # ⑤ 준비·절차
KINDS = [KIND_SCHEDULE, KIND_SHIP, KIND_LINE, KIND_GUIDE, KIND_PREP]

# 종류별 화면 이름(메뉴·목록 제목)
KIND_LABEL = {
    KIND_SCHEDULE: "일정",
    KIND_SHIP: "배",
    KIND_LINE: "회사·종류",
    KIND_GUIDE: "가이드",
    KIND_PREP: "준비",
}
KIND_LIST_TITLE = {
    KIND_SCHEDULE: "크루즈 일정",
    KIND_SHIP: "배 안내",
    KIND_LINE: "크루즈 회사와 종류",
    KIND_GUIDE: "처음 타는 크루즈 가이드",
    KIND_PREP: "예약하고 타기까지",
}
KIND_LIST_COPY = {
    KIND_SCHEDULE: "어디서 언제 떠나고 어느 항구에 들르는지, 공식 자료와 확인한 날짜를 같이 적었어요",
    KIND_SHIP: "배 크기와 객실, 한국에 오는 날짜를 크루즈 회사 공식 자료로 정리했어요",
    KIND_LINE: "크루즈 회사와 종류가 어떻게 다른지 같은 기준의 표로 비교했어요",
    KIND_GUIDE: "질문 하나에 표 하나로 답해요",
    KIND_PREP: "예약부터 배에 타기까지 순서대로 적었어요",
}

# 요약(summary)에 남은 업계 말을 화면에서만 쉬운 말로 바꾼다. 데이터 사실은 그대로다.
# 제작 세션이 데이터 문장을 고치면 이 목록은 비워도 된다.
PLAIN_WORDS = {
    "부산항 크루즈 입항 추세": "부산항에 들어오는 크루즈 수",  # 고정 허용: 자료 칸 이름을 쉬운 말로 바꾸는 사전
}

# ── 상태 ────────────────────────────────────────────────────────────────
STATUS_OK = "확인됨"
STATUS_RECHECK = "재확인 필요"
STATUS_ENDED = "종료"
STATUSES = [STATUS_OK, STATUS_RECHECK, STATUS_ENDED]
# 화면에 보이는 상태 글자. 데이터 값(왼쪽)은 그대로 두고 표시만 해요체로 바꾼다(2026-12-03 대장 세션 지시).
STATUS_SHOW = {
    STATUS_OK: "확인했어요",
    STATUS_RECHECK: "다시 확인하고 있어요",
    STATUS_ENDED: "끝났어요",
}

# ── 공통 칸 ─────────────────────────────────────────────────────────────
SCHEMA_VERSION = "schema_version"
SUPPORTED_SCHEMA = {1}
ID = "id"
KIND = "kind"
SLUG = "slug"
TITLE = "title"
SUMMARY = "summary"
STATUS = "status"
SOURCES = "sources"
SRC_ID = "id"
SRC_NAME = "name"
SRC_SHORT = "short"
SRC_URL = "url"
SRC_CHECKED = "checked_at"
SRC_OFFICIAL_KIND = "official_kind"
SRC_QUOTE = "quote"
# 출처 구분 값 → 화면 표시. 값 이름은 DATA_FORMAT.md(유튜브·제작 세션)가 정한다.
# "cruise_line_kr_agent"는 2026-12-02 대표 결정(ICK 운영 msccruises.co.kr·cruisebooking.co.kr 인정)에 맞춘
# 홈페이지 쪽 제안 이름이다. 형식 문서에 다른 이름으로 정해지면 왼쪽 글자만 바꾼다.
OFFICIAL_KINDS = {
    "cruise_line": "크루즈 회사 공식",
    "cruise_line_kr_agent": "크루즈 회사가 정한 한국 판매사",
    "port": "항구",
    "government": "정부·공공기관",
}
# 이 구분의 출처가 붙은 페이지에는 아래 안내를 함께 싣는다.
OFFICIAL_KIND_NOTES = {
    "cruise_line_kr_agent": "크루즈 회사가 정한 한국 판매사의 안내예요",
}
ITEM_SRC = "src"          # 목록 항목마다 붙는 출처 id
ITEM_TEXT = "text"        # 목록 항목이 {text, src} 형태일 때
FACTS = "facts"
FACT_ID = "id"
FACT_LABEL = "label"
FACT_TEXT = "text"
FACT_VALUE = "value"
FACT_UNIT = "unit"
# 사이트에 표시하지 않는 칸(영상·카드·게시 글)
SITE_IGNORED = ["video", "card", "posts"]
CHECKED_AT = "checked_at"
RECHECK_DUE = "recheck_due"
SCOPE_NOTE = "scope_note"
VIDEOS = "videos"
RELATED = "related"
AFFILIATE = "affiliate"
AFF_PARTNER = "partner"
AFF_URL = "url"
AFF_DISCLOSURE = "disclosure"
APPROVED_AT = "approved_at"
UPDATED_AT = "updated_at"

# ── ① 일정 ──────────────────────────────────────────────────────────────
OFFICIAL_NAME = "official_name"
LINE = "line"
SHIP = "ship"
DEPART_DATE = "depart_date"
RETURN_DATE = "return_date"
NIGHTS = "nights"
EMBARK_PORT = "embark_port"
DISEMBARK_PORT = "disembark_port"
KOREA_DEPARTURE = "korea_departure"
CRUISE_TYPE = "cruise_type"
ITINERARY = "itinerary"
IT_DATE = "date"
IT_DATE_END = "date_end"
IT_PORT = "port"
IT_MAP_NAME = "map_name"
IT_ARRIVE = "arrive"
IT_DEPART = "depart"
IT_NOTE = "note"
FARES = "fares"
FARE_AMOUNT = "amount"
FARE_CURRENCY = "currency"
FARE_PER = "per"
FARE_OCCUPANCY = "occupancy"
FARE_CABIN = "cabin"
FARE_TAX = "tax_included"
FARE_TIP = "tip_included"
FARE_CHECKED = "checked_at"
FARE_SOURCE = "source"          # 출처 id (초안의 source_url에서 바뀜)
FARE_PRICE_KIND = "price_kind"   # from(최저 시작가) / exact(정해진 금액)
FARE_VALID_FOR = "valid_for"     # 어느 출항일 기준인지
INCLUDED = "included"
NOT_INCLUDED = "not_included"
SAILINGS = "sailings"            # 일정 여러 건을 묶은 경우
SAIL_ARRIVE = "arrive_date"      # 견본 파일에서 쓰는 이름(문서의 return_date와 같은 뜻으로 받는다)
SAIL_ROUTE = "route"
SAIL_NOTE = "note"

# ── ② 배 ────────────────────────────────────────────────────────────────
NAME_KO = "name_ko"
NAME_EN = "name_en"
BUILT_YEAR = "built_year"
REFIT_YEAR = "refit_year"
GROSS_TONNAGE = "gross_tonnage"
PASSENGERS = "passengers"
DECKS = "decks"
CABIN_TYPES = "cabin_types"
HIGHLIGHTS = "highlights"
KOREA_CALLS = "korea_calls"
CALL_TEXT = "text"
CALL_DATE = "date"
LENGTH_M = "length_m"
CREW = "crew"
CABIN_TABLE = "cabin_table"
SIZE_COMPARE = "size_compare"
SIZE_LABEL = "label"
SIZE_VALUE = "value"
SIZE_TEXT = "text"
SIZE_ME = "me"

# ── ③ 선사·종류 ─────────────────────────────────────────────────────────
SUBJECT = "subject"
COMPARE_TABLE = "compare_table"
TABLE_COLUMNS = "columns"
TABLE_ROWS = "rows"
FITS = "fits"
FIT_WHO = "who"
FIT_PICK = "pick"
SHIPS = "ships"

# ── ④ 기초 설명 ─────────────────────────────────────────────────────────
QUESTION = "question"
ANSWER_SHORT = "answer_short"
TABLE = "table"
EXCEPTIONS = "exceptions"
BODY = "body"

# ── ⑤ 준비·절차 ─────────────────────────────────────────────────────────
STEPS = "steps"
STEP_TITLE = "title"
STEP_DETAIL = "detail"
STEP_WHEN = "when"
EASY_TO_MISS = "easy_to_miss"
OFFICIAL_LINKS = "official_links"
LINK_NAME = "name"
LINK_URL = "url"
RULE_CHANGE_NOTE = "rule_change_note"

# ── 영상(videos.json) ───────────────────────────────────────────────────
V_NO = "no"
V_TITLE = "title"
V_INFO_ID = "info_id"
V_PUBLISHED = "published_at"
V_KEY_POINTS = "key_points"
V_YOUTUBE = "youtube_url"
V_INSTAGRAM = "instagram_url"
V_THREADS = "threads_url"
V_CHECKED = "checked_at"

# 짧은 주소 끝 글자 → 플랫폼
PLATFORM_SUFFIX = {"y": "유튜브", "i": "인스타그램", "t": "스레드"}
V_DM_KIND = "dm_kind"            # 정리본 모양(제작 쪽 card.dm_kind와 같은 값). 없으면 정보 종류로 정한다
V_SHEET_TITLE = "sheet_title"    # 정리본 제목. 없으면 영상 제목

# ── 정리본(/v/번호) ─────────────────────────────────────────────────────
# 값 → 정리본 위에 붙는 이름. DM 둘째 줄과 같은 이름을 쓴다(정리본_페이지_요구사항.md 4장).
DM_KINDS = {
    "itinerary": "일정표",
    "checklist": "준비물 체크리스트",
    "cost": "비용 정리",
    "compare": "비교표",
    "guide": "이용 안내",
    "faq": "자주 묻는 질문",
}
STEP_NEED = "need"               # 체크리스트 묶음: must(꼭 챙길 것) / nice(있으면 좋은 것)
FAQ = "faq"                      # 자주 묻는 질문 목록 [{q, a}]
FAQ_Q = "q"
FAQ_A = "a"
# 정리본에서 표로 쓸 칸(앞에 있는 것부터 찾는다)
SHEET_TABLE_KEYS = ["compare_table", "cabin_table_short", "table", "cabin_table"]
# 제휴 링크가 있는 정리본의 맨 위와 링크 바로 앞에 두는 문장(DM 첫 줄과 같다)
AD_LINE = "[광고] 아래 링크로 예약하면 크루즈알리미가 수수료를 받습니다."

# ── 검사 규칙 ───────────────────────────────────────────────────────────
# 모든 종류에 꼭 있어야 하는 칸
REQUIRED_COMMON = [SCHEMA_VERSION, ID, KIND, SLUG, TITLE, SUMMARY, STATUS, SOURCES, CHECKED_AT, SCOPE_NOTE, FACTS]
# 종류별로 꼭 있어야 하는 칸
REQUIRED_BY_KIND = {
    KIND_SCHEDULE: [LINE, SHIP, DEPART_DATE, RETURN_DATE, EMBARK_PORT, DISEMBARK_PORT, ITINERARY],  # sailings가 있으면 대신 아래
    KIND_SHIP: [LINE, NAME_KO],
    KIND_LINE: [SUBJECT],
    KIND_GUIDE: [QUESTION, ANSWER_SHORT],
    KIND_PREP: [STEPS],
}
REQUIRED_SAILING = [LINE, SHIP, DEPART_DATE, EMBARK_PORT, DISEMBARK_PORT]
# 가격이 있으면 함께 있어야 하는 조건(DATA_FORMAT.md 8장). 하나라도 비면 그 파일을 거부한다.
REQUIRED_FARE = [FARE_AMOUNT, FARE_CURRENCY, FARE_PER, FARE_OCCUPANCY, FARE_CABIN, FARE_TAX, FARE_CHECKED, FARE_SOURCE]
# 금지 문구(14-4의 3번, DATA_FORMAT.md 8장).
# "마감"은 단독으로는 막지 않는다: 준비 안내의 "온라인 체크인 마감" 같은 정상 문장이 걸리기 때문이다.
BANNED_PHRASES = ["마감 임박", "마감임박", "곧 마감", "최저가", "무조건", "남은 객실", "전부 무료", "공짜",
                  "DM으로 보내드려요", "DM으로 보내 드려요"]
# 정리본·영상 제목에 쓰지 않는 약속형 문구(결과를 장담하는 말)
PROMISE_PHRASES = ["보장", "100%", "확실히", "절대", "책임지고", "후회 없"]
