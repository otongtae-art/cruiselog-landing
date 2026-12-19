# 홈페이지가 받는 일정 데이터 모양 (크루즈 찾기 /find, 2026-12-19)

홈페이지 빌드는 `landing/data/sailings/*.json` 을 모두 읽어 `/find/data.json` 하나로 묶습니다. 화면(검색·달 카드·날짜 색 달력·정렬 탭·필터·어디든지)은 그 JSON에서 저절로 채워집니다. 일정이 수천 개가 되어도 화면 코드는 바꿀 필요가 없습니다(20개씩 그리고 '더 보기').

## 파일 모양
한 파일에 `{"sailings": [...]}`, 또는 목록 그대로 둡니다. 파일을 여러 개로 나눠도 됩니다(선사별·날짜별).

```json
{
  "sailings": [
    {
      "ship": "MSC 벨리시마",              // 화면 표기 그대로(배 사진은 이 이름으로 찾음)
      "line": "MSC 크루즈",
      "depart_date": "2027-01-26",
      "nights": 4,
      "embark_port": "부산",
      "disembark_port": "부산",
      "route": ["부산", "상하이", "제주", "부산"],   // 바다 위 날은 "바다 위" 또는 생략
      "region": "중국·대만·홍콩",          // 선택. 없으면 들르는 항구로 정함(REGION_PORTS)
      "tip_per_day": 18,                  // 선택. 1인 하루 USD
      "checked_at": "2026-12-19",
      "page_url": "",                     // 선택. 사이트 안 정리 페이지가 있으면 /v/...
      "book_url": "https://…",            // page_url 이 없을 때 '예약 페이지'로 연결
      "fares": [
        {"cabin": "인테리어", "amount": 369, "currency": "USD", "per": "1인", "occupancy": "2인 1실",
         "tax_included": false, "price_kind": "from", "seller": "msc",           // seller: 판매처 id(화면엔 'N곳 중 최저'로만)
         "krw_approx": {"rate": 1341.55, "rate_date": "2026-12-15"}},
        {"cabin": "발코니", "amount": 529, "currency": "USD", "seller": "msc"},
        {"cabin": "인테리어", "amount": 355, "currency": "USD", "seller": "여행사A"}
      ],
      "source_url": "…"                   // 내부 기록만(화면에 안 씀)
    }
  ]
}
```

## 규칙
- 오늘 이후 출발이고 USD 요금이 하나라도 있는 일정만 화면에 나옵니다. 다른 통화는 지금 건너뜁니다(원화 요금을 넣으려면 알려 주세요).
- 같은 일정(배 + 출발일 + 출발 항구)은 한 줄로 합치고, 판매처 요금을 모두 모아 가장 싼 것을 보입니다. 판매처가 2곳 이상이면 "판매처 N곳 중 최저"가 붙습니다.
- 방 종류는 cabin 글자로 나눕니다: 인테리어·안쪽·창 없는 → 안쪽 방 / 오션뷰·창 있는 → 창 있는 방 / 발코니 / 스위트.
- 출처 URL은 화면에 쓰지 않습니다.
- 배 사진은 `_build/episodes.py` SHIP_PHOTOS 에 이름이 맞는 배만 씁니다. 없는 배는 선 그림입니다.
- 가격 알림 카드는 `_build/config.json` 의 `price_alert_url`(없으면 channels.instagram → ig.me DM 링크)이 있을 때만 나옵니다. 지금은 둘 다 비어 있어서 숨겨져 있습니다.
