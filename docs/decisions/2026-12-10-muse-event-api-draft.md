# Muse 연결 · 범용 이벤트 API 설계 초안 (2026-12-10)

상태: **초안 — 코드 변경 없음. 방향 결정됨: C(Model API) 우선, 막히면 A로 후퇴(§1-1). 나머지 결정은 §7.** 이 문서는 설계 확인용이다. 검증(과거 데이터 비교)이 좋게 나오기 전에는 실전 연결을 만들지 않는다.

## 0. 먼저 알아 둘 사실

조사로 확인한 것과 못 한 것을 나눠 적는다.

| 항목 | 상태 | 근거 |
|---|---|---|
| Meta Model API(`api.meta.ai/v1`, 모델 `muse-spark-*`)로 서버가 직접 호출, 함수 호출 지원 | **공식 확인** | dev.meta.ai 블로그(2026-07-08) |
| 가격: 입력 100만 토큰 $1.25 / 출력 $4.25부터, 추론 토큰은 출력으로 과금 | **공식 확인** | 같은 글 |
| Model API 대상 | **미국 개발자 대상 공개 프리뷰.** 한국 사용 가능 여부는 **확인 불가** | 같은 글 |
| 일반 Muse 앱(개인 비서)에 내 서버를 커넥터·MCP로 붙이기 | **공식 확인 못 함.** 제3자 글만 "가능"이라 하고 서로 엇갈림 | Meta 도움말 페이지 본문이 비어 읽지 못함 |
| 외부에서 Muse 앱을 깨우는 웹훅·푸시 | **확인 못 함** (공식 자료에 없음) | 요청하신 대로 "있다고 가정하지 않음" |
| Muse 앱의 예약 작업(cron) | 제3자 주장만 있음 | 검증 불가 |

중요: **Model API(서버가 부르는 모델)와 개인 비서 Muse 앱은 다른 제품**이다. 이벤트 기반으로 "깨우는" 구조는 공식 확인된 Model API로만 만들 수 있다. 개인 비서의 기억·대화 문맥은 쓰지 못한다.

### 0-1. Muse 앱 답변 (2026-12-10, 미검증)

Muse 앱에 §0의 세 질문을 직접 물어 받은 답이다. **Muse 자신의 주장이며 공식 문서로 확인하지 않았다.** 설계 근거로 쓰기 전에 표의 "확인 방법"으로 검증한다.

| 질문 | Muse의 답 | Muse 스스로 모른다고 한 것 | 확인 방법 |
|---|---|---|---|
| 1. 커스텀 MCP 커넥터 | 가능. Streamable HTTP + Bearer 키, 공개 HTTPS URL 필수(`localhost`·LAN·stdio 불가). 한 번 호출이 45초 동안 응답이 없으면 재시도 없이 실패. 연결 뒤 `list-tools`로 도구 목록을 확인하고 허용한 도구만 씀 | 한국 계정에서 되는지 | Muse에서 실제로 커넥터 연결을 시도 |
| 2. 외부 이벤트·예약 | 외부 웹훅·푸시로 Muse를 직접 깨우는 입구는 확인 못 함. 크론 예약 실행은 가능(03:50~04:30에 5~10분 간격, 또는 04:30에 한 번). "새 주문이 있을 때만 실행" 같은 조건은 걸 수 없고 작업 본문 안에 넣어야 함. 앱이 꺼져 있어도 백그라운드로 돌고 결과는 메시지·푸시로 옴 | 1회 실행당 사용량 한도(주간 허용량만 확인됨) | Muse에서 예약 작업을 만들어 사용량 관찰 |
| 3. Model API | 공식 있음. `https://api.meta.ai/v1`, 모델 `muse-spark-1.3`, OpenAI SDK 호환, 키는 dev.meta.ai 대시보드에서 발급(`LLM_` 접두사, Bearer). Meta가 "전 세계 일반 제공"이라 했고 2026-12-08 지역 정책의 접근 금지 목록에 한국이 없음. Model API는 Muse 앱을 조종하는 API가 아니며 Muse 앱의 주간 허용량과 별개로 종량제 | 한국 계정으로 가입·결제·키 발급이 실제로 되는지 | dev.meta.ai에서 한국 계정으로 직접 시도 |

**§0 조사와 엇갈리는 점**: §0은 Model API를 "미국 개발자 대상 공개 프리뷰"로 읽었고(2026-07 게시글), Muse는 "일반 제공, 한국은 금지 목록에 없음"이라고 한다. 어느 쪽이 최신인지 확인되지 않았다. 두 주장 모두 한국 가입·결제 가능 여부는 보장하지 않는다.

**설계에 미치는 영향**
- 웹훅으로 Muse 앱을 깨울 수 없다는 §0 결론은 Muse의 답과 일치한다.
- Muse 앱의 예약 실행은 "신호가 있을 때만 깬다"가 아니라 "정해진 간격으로 깬다"이므로 폴링과 같다. 실행마다 주간 허용량을 쓴다. 이 방식(§1의 A/B에 해당)은 요구사항과 맞지 않는다.
- Muse도 새벽에 서버가 직접 추천을 받으려면 Model API가 맞는 길이라고 답했다. 결과를 packing-log에 보여 주려면 웹앱이 Model API 결과를 저장하고 화면에 표시하는 구현이 따로 필요하다(§2.8, §4).
- 따라서 §1의 권장(D 기본 + 감시자 E)은 바뀌지 않는다. 남은 관문은 **한국 계정으로 dev.meta.ai 가입·결제·키 발급**이다.

## 1. 연결 방식 비교

토큰은 추정이다(주문 1건 입력 1.5~2.5k·출력 0.3~0.8k 토큰 가정, 묶음은 선형 증가). 실측은 검증 단계에서 한다.

| 방식 | 깨우는 주체 | 토큰 사용 | 공식 확인 | 장점 | 단점·위험 |
|---|---|---|---|---|---|
| **A. Muse가 주기적으로 API 폴링** | Muse(예약 작업) | 신호 없어도 매번 호출 비용. 5분 주기면 40분에 8회 | 예약 작업 미확인 | 만들기 쉬움 | 요청에서 이미 제외. 예약 작업 기능 자체가 불확실 |
| **B. 개인 Muse 앱에 커스텀 MCP 커넥터** | 사람이 대화창에서 "새 주문 봐줘" | 요청할 때만 | **미확인**(한국 포함) | 대화 문맥 활용, 코드 적음 | 자동이 아님(형이 새벽에 매번 말해야 함). 가능 여부 자체가 불확실 |
| **C. 허브(Zapier 등)** | 허브 | 허브 요금 + 호출당 | Zapier 커넥터는 "Muse가 허브 도구를 호출" 방향. 허브가 Muse를 깨우는 방향은 못 찾음 | 노코드 | 깨우는 주체가 없어 문제를 못 풀고 비용만 추가 |
| **D. 앱 서버가 Model API 직접 호출 (이벤트 기반)** | 우리 서버의 가벼운 감시자 | 변경분만. 신호 없으면 0 | **공식 확인**(미국 프리뷰) | 요청한 "신호 있을 때만 깨움"을 그대로 구현. 토큰 예측 가능 | 한국 사용 가능 여부 불확실. 개인 비서 Muse가 아님 |
| **E. D + Supabase Realtime 감시자** | Realtime 구독(웹소켓, 토큰 0) | 신호 대기 중 0 | `order_items`·`daily_businesses`가 이미 realtime publication에 등록(0041) | 폴링 없이 변경 즉시 감지, 묶음 지연(debounce) 쉬움 | 03:50~04:30 동안 살아 있는 프로세스가 필요(서버리스 불가) — 실행 위치 결정 필요 |

### 권장: **D 기본 + 감시자는 E**, B는 나중에 어댑터로

- D/E만이 "저장 신호가 있을 때만, 묶어서, 시간 제한 안에서" 요구를 공식 확인된 기능만으로 충족한다.
- 같은 API를 MCP 어댑터(도구 2개)로도 노출할 수 있게 설계해 두면(§2.6), 나중에 B가 가능한 것으로 확인될 때 새 API 없이 붙인다.
- **결정이 필요함**: 한국에서 Model API를 쓸 수 있는지(키 발급 가능 여부), 감시자를 어디서 돌릴지(§3.3).

### 1-1. 결정 변경 (2026-12-10, 사용자 결정): C(Model API)는 쓰지 않는다. 무료 범위인 Muse 앱 방식(A 계열)으로 간다

> 경위: 처음에는 "C 우선, 안 되면 A로 후퇴"로 정했으나, dev.meta.ai는 유료이고 결제 수단 등록 직후 ₩33,300의 임시 승인 보류(Temporary authorization hold)가 걸렸다. 사용자가 유료 방식을 쓰지 않기로 했다. 아래 표와 증명 사다리는 C를 검토했던 기록으로 남기고, 실제 진행은 Muse 앱의 무료 허용량 안에서 하는 방식(수동 호출 / 예약 3회 / 예약 9회 중 선택, 미정)이다. §2~§6의 이벤트 API 설계는 서버가 Muse에 일을 시키는 구조가 아니라 **Muse(앱)가 MCP로 대기 이벤트를 가져가고 결과를 제출하는 구조**로 쓰므로 그대로 유효하다.

#### (이전 결정) C(서버가 Model API 직접 호출) 우선, 안 되면 A로 후퇴

Muse 앱에 물어 받은 세 가지 안(미검증, Muse의 제안)과 이 문서의 방식은 이렇게 대응한다.

| Muse의 안 | 내용 | 이 문서의 방식 | 비고 |
|---|---|---|---|
| **C** 서버가 Model API 직접 호출 | 주문 저장 신호 → 서버가 `api.meta.ai`의 `muse-spark-1.3` 호출 → 결과를 DB 저장. Muse 앱은 새벽에 안 깸 | **D (+ 감시자 E)** | 종량제 과금, Muse 앱 허용량과 무관. **이번 결정: 먼저 시도** |
| **A** 크론 5분 간격 | 03:50~04:30에 5분마다 9번 `pending` 확인. 신호 없어도 9번 깸 | (폴링과 같음, §1 A/B) | **후퇴안**: Model API가 막힐 때만. 허용량을 신호와 무관하게 씀 |
| **B** 훅 + 크론 | 가벼운 훅이 신호 개수만 보고 있을 때만 Muse를 깨움 | E와 비슷 | 훅이 Muse를 깨우는 방법이 불분명(앞서 Muse는 조건부 실행·외부 깨우기 불가라고 답함). 검증 전에는 채택하지 않음 |

**C가 "막혔다"고 판단하는 기준** (증명 방법은 아래 "C 검증 사다리"):
- 한국 계정으로 가입·결제 수단 등록·API 키 발급 중 하나가 **서비스 쪽 사유로** 거절된다(지역·국가 제한 문구, 정책상 거절).
- 키는 발급됐지만 호출이 **지역 제한 응답**(예: 403/451, 지역 제한 메시지)으로 거절된다. 키·결제·요청 형식 오류(401/402/400)는 "막힘"이 아니라 우리 쪽 문제로 보고 고친다.
- (품질) 과거 데이터 검증(§5)에서 정한 합격선에 못 미친다. 이 경우는 A로 후퇴해도 해결되지 않으므로 별도 판단한다.

**C 검증 사다리** (위에서부터, 첫 실패에서 멈추고 증거를 남긴다. 증거 = 화면 캡처 또는 응답 상태 코드·본문, 키·결제 정보는 가린다)
1. 한국 계정으로 dev.meta.ai 가입
2. 결제 수단 등록
3. API 키 발급(대시보드 API keys → Create API key)
4. 최소 호출 1회: `https://api.meta.ai/v1`에 `muse-spark-1.3`으로 짧은 요청(키는 환경변수로만, 문서·로그에 쓰지 않음)
5. 함수 호출 1회(도구 정의 + `function_call_output` 되돌리기)로 박스 추천 형식 출력이 되는지
6. 같은 호출을 연속으로 여러 번 보내 한도(rate limit)·지연 시간 확인

가입·결제·키 발급은 사용자가 직접 한다(결제 정보·약관 동의는 대신 입력하지 않는다). VPN 등으로 지역 제한을 우회해 통과시키지 않는다. 한국에서 쓸 수 없다는 사실 자체가 판단 근거이기 때문이다.

**Muse 앱이 제안한 저장 형식**(참고, 미채택 부분 표시)
- 표 이름 제안: `muse_events`(신호), `muse_box_recommendations`(결과). 이 문서의 `muse_events`·`muse_recommendations`(§2.8)와 구조가 거의 같다. 결과 표 컬럼에 `model`(검증용)을 추가하는 것은 채택.
- 이벤트에 `customer_name`을 넣는 제안은 **채택하지 않는다**(§6, 업체명 비전송).
- "신호 개수 엔드포인트를 인증 없이"는 **채택하지 않는다**. 키로 보호한다.
- 이벤트는 저장 시점 훅으로 만들자는 제안은 채택하지 않는다. 주문 저장 코드를 건드리지 않는 §3.1 방식을 쓴다.

## 2. 범용 이벤트 API 명세 (초안)

### 2.1 원칙

- 엔드포인트 **하나**: `/api/muse/v1/events`. 목적은 본문의 `purpose`로 구분한다.
- 새 목적 = `purpose` 값 하나 + 처리기(handler) 하나 등록. 새 엔드포인트·새 인증을 만들지 않는다.
- 주고받는 것은 변경분뿐. 박스 종류 전체·과거 데이터는 이벤트에 싣지 않는다(§2.5).
- 앱은 **추천만 받는다.** 박스 제출·라벨 출력은 이 API로 할 수 없다.

### 2.2 공통 봉투 (envelope)

```jsonc
{
  "event_id": "ev_9f2c…",          // 멱등 키. 같은 값이 다시 오면 저장·처리하지 않고 200(이미 처리) 반환
  "event_type": "order.changed",   // 무슨 일이 있었나: order.changed | recommendation.submitted | ack …
  "purpose": "box_recommendation", // 무엇을 할지(라우팅 키). 모르는 값이면 422 unsupported_purpose + 로그
  "version": 1,                    // 해당 purpose 페이로드 스키마 버전
  "occurred_at": "2026-12-11T03:58:12+09:00",
  "date": "2026-12-11",            // 영업일(order_date)
  "actor": { "kind": "user|system|muse", "id": "…" },
  "entity_type": "daily_business",
  "entity_id": "uuid",
  "payload": { /* purpose별 */ },
  "context": { "catalog_version": "b-7c41", "season": "winter", "window": "03:50-04:30", "late": false }
}
```

### 2.3 메서드

| 메서드 | 쓰임 | 비고 |
|---|---|---|
| `GET /api/muse/v1/events?summary=1` | 가벼운 신호 확인: `{pending, by_purpose, seconds_since_last_change, window_open}` | 감시자가 쓰는 유일한 호출. 모델 호출 없음 |
| `GET /api/muse/v1/events?status=pending&purpose=…&limit=…` | 대기 이벤트 묶음 가져오기(다건을 한 번에) | 커서(`next_cursor`)로 변경분만 |
| `POST /api/muse/v1/events` | 결과·확인 응답 제출(`recommendation.submitted`, `ack`) | 멱등. 검증 실패 시 422 + 사유 |

인증: `Authorization: Bearer <키>`. 키는 환경변수 `MUSE_API_KEY`(서버)와 Muse 쪽 비밀 저장소에만 둔다. 서버에는 해시만 저장하는 방식(라벨 에이전트 `label_agent_keys` 선례)을 따른다. 응답 코드: 200 처리됨/이미 처리됨, 401 키 없음·틀림, 422 `unsupported_purpose`·스키마 불일치, 429 한도.

### 2.4 처리기 등록 (새 purpose 추가 방법)

`src/lib/muse/purposes/<purpose>.ts`가 `{ buildPayload, validateResult, applyResult }`를 내보내고 `registry.ts`에 한 줄 등록한다. 모르는 purpose는 `muse_event_log`에 남기고 "미지원 목적"으로 응답한다. (구현 단계에서 확정)

### 2.5 변경분 원칙과 박스 규칙 전달

- 이벤트에는 **바뀐 주문 한 건**과 `catalog_version`(박스 목록 해시)만 싣는다.
- 박스 10종과 물봉 분리 규칙 같은 변하지 않는 규칙은 Muse 쪽 지시문(시스템 프롬프트)에 둔다. 앱은 결과를 받을 때 자기 `boxes` 표와 이름을 대조해 모르는 박스·물봉 규칙 위반을 거절한다(422).
- 박스 표가 바뀌면 `catalog_version`이 바뀌고, 감시자가 지시문 갱신 필요를 알린다.

### 2.6 MCP 어댑터 (선택, 나중)

같은 서비스 함수를 도구 2개(`get_pending_events`, `submit_result`)로 감싼 원격 MCP 서버. 새 데이터 경로가 아니라 같은 API의 포장지다. 개인 Muse 앱이 커스텀 커넥터를 받는다고 **확인된 뒤에만** 만든다.

### 2.7 페이로드 예시

**① box_recommendation (첫 목적) — 이벤트**

```json
{
  "event_id": "ev_bx_20261211_17_3a9f",
  "event_type": "order.changed",
  "purpose": "box_recommendation",
  "version": 1,
  "occurred_at": "2026-12-11T03:58:12+09:00",
  "date": "2026-12-11",
  "actor": { "kind": "user", "id": "operator" },
  "entity_type": "daily_business",
  "entity_id": "7d0e…",
  "payload": {
    "business_alias": "17번",
    "terminal": "남부",
    "delivery_kind": "default",
    "items": [
      { "item_id": "…", "name": "광어", "qty": 3, "unit": "미", "weight_kg": null, "size_request": "2.5kg내외", "is_mulbong": true, "has_aerator": false, "from_stock": false },
      { "item_id": "…", "name": "도미", "qty": 2, "unit": "미", "weight_kg": null, "size_request": null, "is_mulbong": false, "has_aerator": false, "from_stock": false }
    ],
    "change": null,
    "app_recommendation": {
      "confidence": "high",
      "candidates": [
        { "rank": 1, "boxes": [{ "box": "20K", "items": [0] }, { "box": "15K", "items": [1] }] },
        { "rank": 2, "boxes": [{ "box": "물봉(소)", "items": [0] }, { "box": "10K", "items": [1] }] }
      ]
    }
  },
  "context": { "catalog_version": "b-7c41", "season": "winter", "window": "03:50-04:30", "late": false }
}
```

**① 결과 제출 (`POST`)**

```json
{
  "event_id": "ev_bx_res_20261211_17_3a9f",
  "event_type": "recommendation.submitted",
  "purpose": "box_recommendation",
  "version": 1,
  "occurred_at": "2026-12-11T04:01:40+09:00",
  "date": "2026-12-11",
  "actor": { "kind": "muse", "id": "muse-spark" },
  "entity_type": "daily_business",
  "entity_id": "7d0e…",
  "payload": {
    "source_event_id": "ev_bx_20261211_17_3a9f",
    "boxes": [
      { "box": "20K", "items": [{ "index": 0, "qty": 3 }] },
      { "box": "15K", "items": [{ "index": 1, "qty": 2 }] }
    ],
    "reason": "물봉 광어는 20K에 단독, 도미는 15K로 분리해 물봉 규칙을 지켰습니다.",
    "confidence": "보통",
    "differs_from_app": false,
    "diff_reason": null
  },
  "context": { "catalog_version": "b-7c41" }
}
```

**② packing_change (늦은 추가 주문)**

```json
{
  "event_id": "ev_pc_20261211_17_b27e",
  "event_type": "order.changed",
  "purpose": "packing_change",
  "version": 1,
  "occurred_at": "2026-12-11T05:12:03+09:00",
  "date": "2026-12-11",
  "actor": { "kind": "user", "id": "operator" },
  "entity_type": "daily_business",
  "entity_id": "7d0e…",
  "payload": {
    "business_alias": "17번",
    "already_submitted": true,
    "labels_printed": 2,
    "change": { "added": [{ "name": "우럭", "qty": 2, "unit": "미" }], "removed": [], "modified": [] },
    "current_boxes": [{ "no": 1, "box": "20K" }, { "no": 2, "box": "15K" }]
  },
  "context": { "late": true, "window": "03:50-04:30" }
}
```

**③ inventory_shortage (매입 부족 — 예시, 아직 구현 대상 아님)**

```json
{
  "event_id": "ev_inv_20261211_gwangeo_55aa",
  "event_type": "stock.shortage_detected",
  "purpose": "inventory_shortage",
  "version": 1,
  "occurred_at": "2026-12-11T04:20:00+09:00",
  "date": "2026-12-11",
  "actor": { "kind": "system", "id": "settlement" },
  "entity_type": "product",
  "entity_id": "…",
  "payload": { "product": "광어", "ordered_total": 114, "unit": "미", "purchased_total": 100, "short": 14 },
  "context": { "window": "03:50-04:30", "late": false }
}
```

### 2.8 저장(앱 쪽) — 새 표 2개

기존 `packing_recommendations`와 같은 모양을 따른다. 둘 다 새 마이그레이션(0084~)이고 `rowsOrMissing` + `MIGRATION_OF_TABLE` 등록, 민감 표 규칙(`has_perm` RLS), PR 본문 "머지 전 SQL"·`sql-applied` 라벨이 필요하다.

- `muse_events`(이벤트 기록·멱등): `event_id unique`, `purpose`, `date`, `entity_id`, `status(pending|delivered|done|failed|unsupported)`, `payload jsonb`, `created_at`.
- `muse_recommendations`(결과, append-only): `daily_business_id`, `muse_signature`, `source_event_id unique`, `boxes jsonb`(박스별 상품 나눔), `reason`, `confidence(낮음|보통|높음)`, `differs_from_app`, `diff_reason`, `created_at`. `unique(daily_business_id, muse_signature)`.

## 3. 트리거 설계

### 3.1 주문 저장 코드를 건드리지 않는다 — "파생 이벤트" 방식

현재 주문 저장 지점은 한 곳이 아니다(`commitOrderLinesInto` 외에 주문 목록 직접 편집 액션 10여 개). 전부에 훅을 넣으면 주문 입력 흐름을 바꾸게 되고 누락 위험도 크다. 대신:

- 이벤트는 **"그날 각 카드의 현재 주문 지문"과 "이미 보낸 지문"의 차이**로 만든다(기존 `ensureRecommendations`가 `(daily_business_id, order_signature)` 단위로 한 번만 만드는 것과 같은 방식).
- 지문은 새 함수 `museSignature`로 만든다. 기존 `orderSignature`(이름|단위|수량)는 **물봉·기포기·크기 요청이 빠져 있어** 이번 용도에 부족하므로 쓰지 않고, 건드리지도 않는다(제출 변경 감지에 쓰이는 기존 동작 보존).
- 결과: 같은 주문을 여러 번 저장해도 지문이 같으면 이벤트가 없다. 상품이 실제로 바뀌면(또는 물봉 플래그·크기 요청이 바뀌면) 새 이벤트가 생긴다. 이름만 바뀐 경우는 기존 `isRenameOnly`로 거른다.

### 3.2 깨우기·묶음·시간 제한

1. 감시자는 `GET …?summary=1`만 부르거나 Realtime 변경을 받는다(토큰 0).
2. `pending > 0` 이고 `seconds_since_last_change ≥ 60`(형이 한 업체를 입력하는 동안은 대기)일 때만 Muse를 깨운다. 창 종료(04:30) 시점에 남은 것도 한 번에 처리한다.
3. 깨울 때 `status=pending` 전부를 **한 번의 호출에 묶어** 보낸다(건별 호출 없음).
4. 감시 시간 03:50~04:30은 앱 설정값(`museWindow`)으로 두고, 창 밖이면 감시자가 멈춘다.
5. **늦은 추가**: 창 밖의 변경은 `context.late=true`인 `packing_change` 이벤트로 만들어 두고, 자동으로 깨우지 않는다. 형이 별도 신호(버튼·명령)를 줄 때만, 또는 어머니가 박스 할당 화면에서 "다시 추천 받기"를 눌렀을 때만 처리한다.

### 3.3 감시자 실행 위치 (결정 필요)

03:50~04:30 동안 살아 있어야 하고, 현재 Vercel cron·상시 서버가 없다(`vercel.json`은 지역 설정뿐).

| 위치 | 장점 | 단점 |
|---|---|---|
| 라벨 프린터 PC(이미 에이전트가 도는 Windows PC) | 이미 상시 가동 | 새벽에 켜져 있는지 미확인, 사업 장비에 일 추가 |
| 사용자 본인 Mac/PC | 간단 | 새벽에 켜 둬야 함 |
| GitHub Actions 예약 실행 | 별도 서버 불필요 | 시작 시각이 수 분~수십 분 흔들림. 새벽 40분 창에 부적합할 수 있음 |
| 작은 클라우드 프로세스(Fly·Railway 등) | 안정적 | 새 비용·새 운영 대상 |

## 4. UI (구현은 설계 승인 후)

`packing-log-client.tsx`의 기존 추천 영역(`.pk-rec`, 읽기 전용) 옆에 "Muse 의견" 줄을 추가한다. 박스 구성 1줄 + 이유 1줄 + 신뢰도 + 앱 추천과 다를 때 다른 이유. 읽기 전용이며 `submitPacking`·`makeDraft` 등 제출 흐름은 건드리지 않는다. 추천이 아직 없으면 아무것도 보여주지 않는다.

## 5. 과거 데이터 검증 계획

- 대상: 2026-12-08, 09, 10(하루 40~60곳).
- **재료 위치**: 당시 앱 추천은 `packing_recommendations`(+ `packing_submit_events`의 `recommended_rank`·`accepted_as_is`)에 **저장돼 있다**. 최종 박스는 `packing_records/boxes/box_items`. 기존 백테스트 CSV(`.local-data/packing_export.csv`)는 **현재 없다**(운영 데이터라 삭제됨). 운영 DB에서 새로 내보내야 하고 업체명은 내보내기 단계에서 번호로 바꾼다.
- **추천 시점 주문 복원의 한계**: 주문 변경 전 값은 붙여넣기 입력(`order_input_batches`)만 남고 주문 목록 직접 편집은 기록이 없다. 그래서 "추천 시점의 주문"은 근사(최종 주문 기준)이거나 `order_signature`가 같은 이벤트로 제한해야 한다. 결과 해석에 반영한다.
- 가림: Muse에게는 주문(별칭·터미널·상품)만 준다. 최종 박스·앱 추천은 가린다.
- 지표: 최종 박스 정확 일치율, 박스 개수 차이, 물봉 분리 규칙 위반 수, 어머니가 앱 추천을 바꾼 사례에서 누가 최종 선택에 가까웠는지.
- **합격선 (2026-12-10, 사용자 결정): Muse의 "어머니 최종 박스와 정확히 일치한 비율"이 같은 주문들에 대한 기존 앱 추천(1순위)의 일치율 이상이어야 한다.**
  - 비교 대상은 같은 주문 집합이다. 앱 추천이 없던 업체는 양쪽에서 뺀다. 앱 추천은 `packing_recommendations`에 저장된 당시 1순위를 쓴다(재현 값이 아님).
  - **일치의 정의(확정):** 주 지표 = 박스 **종류·개수**가 어머니 최종 제출과 같으면 일치(박스 순서는 무시, 종류별 개수의 다중집합 비교). 보조 지표 = 박스별 **상품 나눔**까지 같으면 일치(함께 보고, 합격선 아님). 두 추천에 같은 정의를 적용한다. 합격선 판정은 주 지표만 쓴다.
  - 표본이 약 150건이라 몇 %p 차이는 우연일 수 있다. 결과에는 건수와 차이를 함께 적고, 합격선 판정은 "이상"인지 여부로만 한다(통계적 유의성 판정은 하지 않음).
  - 합격선은 이 한 가지다. 박스 개수 차이, 물봉 분리 규칙 위반 수, 앱 추천을 바꾼 사례의 근접도는 **참고 지표로 보고만** 한다(합격선 아님).
  - 미달이면 실전 연결을 만들지 않는다(§1-1의 품질 기준, A로 후퇴해도 같은 모델이므로 해결되지 않음).
- **별도 주문 처리**: 코드상 별도 주문도 박스 N개로 제출·기록된다(별도 전용 분기 없음). "박스 1로 고정"은 박스 할당 기록이 없을 때 화면·정산의 기본값이다. 학습·검증 데이터에 별도가 어떻게 섞여 있는지는 **아직 확인하지 못했다.** 검증에서는 별도를 따로 집계하고, 별도의 "1박스"를 정답으로 취급하지 않는다.
- 비용 추정(Model API, 3일 약 150건): 입력 약 30만 토큰·출력 약 7.5만 토큰 → 약 $0.7, 추론 토큰이 더해지면 몇 배(예: $1~3). 가격은 공식 확인, 토큰 수는 추정.
- 이 검증 자체가 Model API 접근이 있어야 하므로 §0의 한국 사용 가능 여부가 첫 관문이다.

## 6. 개인정보·보안

- 이벤트 페이로드에 **업체명을 넣지 않는다**(카드 번호 별칭만). 업체명은 모델이 추천하는 데 필요 없다. 사업자번호·연락처·금액도 넣지 않는다.
- 카톡 원문·업체명 목록이 이미 Anthropic API로 나가는 선례(`kakao-ai-repair.ts`)가 있지만, 새 외부 서비스(Meta)로 같은 수준을 허용할지는 사용자가 정한다. 이 초안은 더 엄격한 쪽(업체명 비전송)을 기본으로 한다.
- 이 엔드포인트는 서버 액션이 아니라 route handler이므로 `src/proxy.ts`(모든 경로를 Supabase 세션으로 보호)의 matcher에서 `/api/muse/*`를 제외하고, API 키 검사를 새로 한다. 서비스 롤 키 사용은 AGENTS.md가 `admin.ts`로 제한하므로, 키 해시 대조 + `security definer` RPC(라벨 에이전트 선례)로 쓰기를 처리하는 방안을 우선한다.
- 키·비밀값은 환경변수와 Muse 쪽 비밀 저장소에만 두고 코드·문서·로그에 쓰지 않는다.

## 7. 결정 필요 목록

1. **Muse의 의미**: 개인 비서 Muse 앱이 아니라 Model API(서버 호출)로 진행해도 되는지. 개인 앱 커넥터는 공식 확인이 안 됐다.
2. **한국에서 Model API 키 발급 가능 여부**(사용자가 직접 확인 필요, 방법은 §0-1). 안 되면 이 연동 자체가 막힌다. Muse 답변은 "한국이 금지 목록에 없다"까지만 말했고 가입·결제는 보장하지 않았다.
3. **감시자 실행 위치**(§3.3).
4. **업체명 비전송**(§6) 동의.
5. **"화물" 배송 구분**: 앱에는 `terminals.is_separate`/`is_parcel`만 있고 화물 구분 필드가 없다. 무엇을 기준으로 할지.
6. 늦은 추가 주문의 처리 방식(§3.2-5).

## 8. 1단계 구현: 연결 시험용 MCP 서버 (`/api/mcp`)

범위: 도구 `ping` 하나. 주문 데이터·DB 접근·마이그레이션 없음. 목적은 **Muse가 한국 계정에서 커스텀 커넥터로 이 서버에 연결되고 도구를 호출하는지** 확인하는 것이다.

- 라이브러리: `mcp-handler` 2.5.0 + `@modelcontextprotocol/server` 2.5.0 + `zod` 4.6.7(정확한 버전 고정). Streamable HTTP, 2026-07-28 규격과 2025년대 클라이언트 모두 같은 핸들러로 처리.
- 인증: `Authorization: Bearer <MUSE_API_KEY>`. 키가 없거나 32자 미만으로 설정되면 모든 요청을 거절(fail closed). 비교는 해시 후 상수 시간(`src/lib/muse-auth.ts`, 단위 테스트 4개).
- `src/proxy.ts`의 로그인 확인 matcher에서 `/api/mcp`만 제외(다른 경로는 그대로 로그인으로 보냄).
- 로컬 확인(2026-12-10): 키 없음·틀린 키 → 401, 올바른 키로 `initialize`·`tools/list`·`tools/call ping` → 200, `/dashboard`와 `/api/perf`는 세션 없이 307 → `/login`. `npx tsc --noEmit`·린트·테스트 790개·빌드 통과.

### 연결 방법 (머지·배포 뒤)
1. 키를 만든다: 터미널에서 `openssl rand -hex 32` (출력된 값을 채팅·문서·커밋에 붙이지 않는다).
2. Vercel 프로젝트 환경변수 `MUSE_API_KEY`(Production)에 그 값을 넣고, 값이 반영되도록 재배포한다(환경변수는 새 배포부터 적용).
3. Muse 채팅에서 "이 MCP 서버로 커스텀 커넥터 만들어줘"라고 요청하고 URL `https://age-dashboard-one.vercel.app/api/mcp`를 알려 준다. 키는 Muse의 보안 입력 화면에서만 입력한다.
4. 연결되면 Muse에게 `ping` 도구를 호출해 보라고 요청해 `{"ok":true,"server_time":…}`가 오는지 본다. 한국 계정 차단이면 연결 시도에서 거부 메시지가 나온다(Muse의 설명, 미확인).

### 제약(Muse의 설명, 미확인)
- URL은 공개 HTTPS(443)여야 한다. 한 번 호출이 45초 동안 응답이 없으면 실패한다.
- 서버가 보호 리소스 메타데이터 안내(RFC 9728)를 `WWW-Authenticate` 헤더로 보낸다. Muse가 Bearer 키만으로 연결하는지, OAuth 안내를 요구하는지는 해 봐야 안다.
