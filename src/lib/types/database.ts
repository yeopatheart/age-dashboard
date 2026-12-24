// supabase/migrations/*.sql 스키마를 손으로 옮긴 타입.
// Supabase 프로젝트 연결 후 아래 명령으로 자동 생성본으로 교체한다:
//   npx supabase gen types typescript --linked > src/lib/types/database.ts

import type { SizeSpec } from "@/lib/size-spec";

type Profile = {
  id: string;
  display_name: string;
  created_at: string;
};

type UserPermissions = {
  user_id: string;
  permissions: string[];
  updated_at: string;
};

type AccessLog = {
  id: string;
  user_id: string | null;
  event: string;
  created_at: string;
};

type CreatedVia = "order" | "manual";

// 상품 칸에 붙은 스티커(0075). 이름·색은 붙일 당시 값이고 preset_id는 참고용이다.
type OrderItemSticker = {
  id: string;
  order_item_id: string;
  daily_business_id: string;
  preset_id: string | null;
  label: string;
  fill_color: string;
  border_color: string;
  quantity: number | null;
  created_at: string;
};

// 고객사 카드(고객명 칸)에 붙은 스티커(0076). 수량이 없다. 이름·색은 붙일 당시 값이다.
type BusinessSticker = {
  id: string;
  daily_business_id: string;
  preset_id: string | null;
  label: string;
  fill_color: string;
  border_color: string;
  created_at: string;
};

// 칠판에 붙이는 스티커의 종류(0074). 색은 color-palette의 key. scope(0076): 붙이는 곳(item = 상품 칸, business = 고객사).
type StickerPreset = {
  id: string;
  label: string;
  fill_color: string;
  border_color: string;
  uses_quantity: boolean;
  scope: string;
  sort_order: number;
  created_at: string;
};

type Terminal = {
  id: string;
  name: string;
  created_at: string;
  created_via: CreatedVia;
  fill_color: string | null;
  border_color: string | null;
  // true면 대시보드 기본 주문표에서 빼고 "별도 주문"으로 따로 본다(택배, 직배송 등).
  is_separate: boolean;
  // true면 택배사 송장을 붙이는 택배 터미널(박스 라벨을 출력·스캔하지 않는다). 별도 주문 중에서만 지정한다.
  is_parcel: boolean;
  // false면 이 터미널은 퀵이 안 된다(0062). 정산에서 퀵 배송비를 제안하지 않는다.
  quick_allowed: boolean;
  // 정산 배송비 기본 금액(0063): 수단별 박스당 원. null이면 그 수단을 제안하지 않는다(버스=택배 아닌 터미널, 퀵=퀵 가능 터미널, 택배=택배 터미널)
  bus_rate: number | null;
  quick_rate: number | null;
  parcel_rate: number | null;
};

type Business = {
  id: string;
  name: string;
  terminal_id: string | null;
  notes: string | null;
  created_at: string;
  created_via: CreatedVia;
  // 선택 입력(0024). 사업자등록번호는 000-00-00000 형식.
  business_registration_no: string | null;
  representative_name: string | null;
  // 사업자명(실제 법인·회사명), 공급자로 쓰는 우리 사업자(seller_businesses), 퀵 이용 여부(0063)
  legal_name: string | null;
  seller_id: string | null;
  uses_quick: boolean;
};

type Product = {
  id: string;
  name: string;
  category: string | null;
  default_unit: string | null;
  notes: string | null;
  created_at: string;
  // 색상은 src/lib/color-palette.ts의 key. null이면 기본 모양.
  fill_color: string | null;
  border_color: string | null;
  created_via: CreatedVia;
  // 물봉(산소) 포장이 필요한 상품 — 포장 추천 때 물봉용 박스에 담는다.
  needs_mulbong: boolean;
  // 계량 화면에서 중량을 재는 상품. 끄면 계량 화면에 나오지 않는다.
  needs_weighing: boolean;
};

type OrderDayCounter = {
  order_date: string;
  next_business_number: number;
  // 별도 주문 번호 카운터(0056). 일반 주문은 1~500, 별도 주문은 501부터.
  next_separate_number: number;
};

// 하루 안에서 업체 하나가 갖는 "카드". business_number는 append-only로
// assign_business_number() RPC를 통해서만 발급한다.
type DailyBusiness = {
  id: string;
  order_date: string;
  business_id: string;
  business_number: number;
  // 1차/2차 (0025) — 같은 날 같은 고객사도 차수가 다르면 별개 카드
  round: 1 | 2;
  // 표시 순서 (0025) — 드래그로 바꾼다. business_number는 발급 번호라 바뀌지 않는다.
  sort_order: number;
  next_product_sequence: number;
  // Figma 매트릭스의 "박스" 열 — 상품별 박스 추천과 별개로 사람이 직접 세서 적는 값
  total_boxes: number;
  // 주문 입력의 줄 끝 "#메모" — 포장 담당에게 전하는 자유 메모
  memo: string | null;
  // 그날 카드에서만 쓰는 고객명(0036). null이면 고객사 이름(businesses.name)을 쓴다.
  display_name: string | null;
  // 그날 카드의 터미널(0029). 고객사의 터미널(businesses.terminal_id)은 기본값일 뿐이고, 표시·집계는 이 값을 쓴다.
  terminal_id: string | null;
  // 합포장 묶음(0039): 박스 순번 묶음의 배열. 예) [[1,2],[4,5]] — src/lib/box-merge.ts
  merge_groups: unknown;
  // 고객사 간 합포장의 짝 카드(0072). 양쪽 카드가 서로를 가리킨다 — src/lib/box-link.ts
  box_link_id: string | null;
  created_at: string;
};

type ChangeStatus = "new" | "modified" | "cancelled" | "none";

// 화면의 "12-2" 코드는 daily_businesses.business_number + '-' + order_items.product_sequence를
// 조회 시점에 조합한 것으로, 이 테이블 자체엔 저장하지 않는다.
type OrderItem = {
  id: string;
  daily_business_id: string;
  product_sequence: number;
  product_id: string | null;
  product_name_raw: string;
  quantity: number;
  unit: string;
  secondary_weight_kg: number | null;
  size_request: string | null;
  is_mulbong: boolean;
  // 기포기(0040): 물봉에 기포기를 부착해서 나간다. true면 is_mulbong도 true다.
  has_aerator: boolean;
  mulbong_box_count: number | null;
  has_ice_pack: boolean;
  from_stock: boolean;
  change_status: ChangeStatus;
  measured_weight_kg: number | null;
  is_packed: boolean;
  packed_at: string | null;
  // 미출고(0021): 주문은 유효하지만 출고하지 못한 수량. 0이면 정상. 주문취소(change_status)와 별개.
  unshipped_quantity: number;
  unshipped_reason: string | null;
  // 사이즈/종류 요구사항을 해석한 구조화 값(0022). 원문은 size_request.
  size_spec: SizeSpec | null;
  needs_review: boolean;
  review_reason: string | null;
  ai_repaired: boolean; // AI가 형식을 벗어난 줄을 재구성한 줄(0055). needs_review와 달리 AI 보정만 가리킨다
  // 처음 입력한 수량·단위(0060). 수량을 고친 변경분(quantity − base_quantity)을 칩에 보이는 데 쓴다. 처음 값을 모르는 옛 줄은 null
  base_quantity: number | null;
  base_unit: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

// 박스 기록(0020) — 제출 시점에 저장하는 "어느 박스에 어떤 상품이 담겼는지". 이름·크기는 그 시점 값의 복사본.
// 박스 할당 제출 이력(0055). 제출할 때마다 한 줄이 쌓인다(packing_records는 재제출하면 지우고 다시 만든다).
type PackingSubmitEvent = {
  id: string;
  daily_business_id: string | null;
  order_date: string;
  business_name: string;
  terminal_name: string | null;
  submitted_by: string | null;
  submitted_at: string;
  box_count: number;
  items_verified: boolean | null;
  order_signature: string | null;
  recommendation_id: string | null;
  recommended_rank: number | null;
  accepted_as_is: boolean | null;
};

type PackingRecord = {
  id: string;
  daily_business_id: string;
  order_date: string;
  business_name: string;
  terminal_name: string | null;
  submitted_by: string | null;
  submitted_at: string;
  // 추천 shadow test(0027): 제출 시점의 추천과 현장 결과의 비교
  recommendation_id: string | null;
  recommended_rank: number | null;
  accepted_as_is: boolean | null;
  order_signature: string | null;
  // 상품 배치를 사람이 확인했는지(0028). null = 이전 기록
  items_verified: boolean | null;
};

// 박스 추천 모델 버전(0027). model은 src/lib/packing/model.ts의 PackingModel을 JSON으로 저장한 것.
type PackingModelVersion = {
  version: string;
  trained_at: string;
  record_count: number;
  single_box_count: number;
  model: unknown;
};

// 업체·일자별 박스 추천 스냅샷(0027). candidates의 모양은 src/lib/packing/server.ts의 StoredPlan[].
type PackingRecommendation = {
  id: string;
  daily_business_id: string;
  model_version: string;
  order_signature: string;
  confidence: "high" | "medium" | "low";
  confidence_score: number;
  candidates: unknown;
  created_at: string;
};

// 송장 라벨(0030): 라벨 디자인, 박스별 바코드, 출력·스캔 이력. elements의 모양은 src/lib/labels/template.ts의 LabelElement[].
type LabelDesignRow = {
  id: string;
  name: string;
  width_mm: number;
  height_mm: number;
  elements: unknown;
  created_at: string;
  updated_at: string;
};
type BoxLabel = {
  id: string;
  daily_business_id: string;
  seq: number;
  barcode: string;
  loaded_at: string | null;
  loaded_by: string | null;
  printed_box_type: string | null; // 마지막 출력 때 라벨에 찍힌 박스 종류(0051). null = 박스 종류를 찍지 않은 라벨
  created_at: string;
};
type BoxLabelEvent = {
  id: string;
  label_id: string;
  event: "print" | "scan" | "undo";
  label_kind: "label" | "top" | "side" | null;
  created_at: string;
  created_by: string | null;
};

// 라벨 출력 작업(0061). 스풀러 방식에서 인쇄 완료를 기다리는 동안의 기록. 상태는 confirm_label_print 함수만 바꾼다.
type LabelPrintJob = {
  id: string;
  items: { daily_business_id: string; seq: number; barcode: string; printed_box_type: string | null }[];
  label_kind: string | null;
  created_by: string | null;
  created_at: string;
  status: "pending" | "printed" | "partial";
  confirmed_at: string | null;
  printed_count: number | null;
};

// 라벨 일괄 출력 한 번(0091). kind가 resume이면 멈춘 출력(resumed_from)을 이어서 뽑은 것이고, 곧 멈춤 기록이다.
type LabelPrintBatch = {
  id: string;
  order_date: string;
  kind: "new" | "all" | "resume";
  items: { daily_business_id: string; seq: number; business: string; terminal: string }[];
  label_count: number;
  resumed_from: string | null;
  stalled_after: number | null;
  stall_light: string | null;
  stall_fixes: string[] | null;
  created_by: string | null;
  created_at: string;
};

type PackingBox = {
  id: string;
  record_id: string;
  box_id: string | null;
  position: number;
  box_name: string;
  inner_width_cm: number | null;
  inner_depth_cm: number | null;
  inner_height_cm: number | null;
  is_mulbong_box: boolean;
};

type PackingBoxItem = {
  id: string;
  packing_box_id: string;
  order_item_id: string | null;
  product_name: string;
  unit: string;
  quantity: number;
  secondary_weight_kg: number | null;
  size_request: string | null;
  is_mulbong: boolean;
  needs_mulbong: boolean;
};

type OrderInputBatch = {
  id: string;
  order_date: string;
  round: number;
  raw_text: string | null;
  effects: unknown; // src/lib/order-input-undo.ts의 InputEffects (0066)
  created_by: string | null;
  created_at: string;
  undone_at: string | null;
  undone_by: string | null;
};

type KakaoMessageLog = {
  id: string;
  order_date: string;
  raw_text: string;
  // 입력 당시 선택한 차수 (0026)
  round: 1 | 2;
  created_by: string | null;
  created_at: string;
};

// 박스 포장 추천 알고리즘은 아직 없다 — 우선 실측 치수를 등록하는 참조 테이블(0011)
type Box = {
  id: string;
  name: string;
  notes: string | null;
  inner_width_cm: number | null;
  inner_depth_cm: number | null;
  inner_height_cm: number | null;
  is_mulbong_box: boolean;
  is_active: boolean;
  bundle_size: number | null;
  created_at: string;
};

// 대시보드에서 날짜별로 강조하는 상품(0023)
type DailyProductHighlight = {
  order_date: string;
  product_name: string;
  position: number;
  created_at: string;
};

type ProductHighlightColor = {
  product_name: string;
  slot: number;
  updated_at: string;
};

// 우리 쪽 사업자등록(0042). 사업자등록번호는 숫자 10자리로 저장한다.
type SellerBusiness = {
  id: string;
  name: string;
  representative_name: string | null;
  registration_no: string;
  opened_on: string | null;
  address: string | null;
  business_type: string | null;
  business_item: string | null;
  memo: string | null;
  // 직인(도장) PNG의 data URL(0047). 용량이 커서 목록 조회는 이 열을 빼고, 영수증을 만들 때만 읽는다.
  seal_image: string | null;
  created_at: string;
};

// 매입처(0042)와 상품 ↔ 매입처 연결
type Supplier = {
  id: string;
  name: string;
  phone: string | null;
  memo: string | null;
  created_at: string;
};

type ProductSupplier = {
  product_id: string;
  supplier_id: string;
  created_at: string;
};

// 판매내역의 사용자 입력값(0043). 행은 주문 줄(order_items) 하나당 최대 하나다.
type SettlementSale = {
  order_item_id: string;
  seller_id: string | null;
  price: number | null;
  unit_price: number | null; // 영수증의 단가 칸(0047). 비어 있으면 빈칸
  product_override: string | null; // 정산에서 고친 품목명·수량·단위(0048). null이면 주문 목록 값을 쓴다
  quantity_override: number | null;
  unit_override: string | null;
  paid: boolean;
  memo: string | null;
  // 줄 단위 매입 열(0065의 supplier_id·purchase_unit_price·purchase_price)은 0082부터 매입 장부로 옮겨서 코드가 읽지 않는다.
  updated_at: string;
};

// 날짜별 품목 단가표(0065): 줄에 값이 없으면 이 표를 따른다. 키는 (출고일, 품목명).
type SettlementPrice = {
  order_date: string;
  product_name: string;
  sale_unit_price: number | null;
  // 기본 매입처·매입 단가 열(0065)은 0082부터 매입 장부로 옮겨서 코드가 읽지 않는다.
  updated_at: string;
};

// 정산 매입 장부(0082): 한 줄 = 한 번의 매입(출고일 × 품목 × 매입처). 판매 줄과 연결하지 않는다.
type SettlementPurchaseEntry = {
  id: string;
  order_date: string;
  product_name: string;
  supplier_id: string | null;
  quantity: number;
  unit_price: number | null;
  amount: number | null; // 매입 금액(원). null = 아직 금액을 모름
  memo: string | null;
  created_at: string;
  updated_at: string;
};

// 매입처별 지급 체크(0065): 그날 그 매입처에 지급했는지
type SettlementSupplierPayment = {
  order_date: string;
  supplier_id: string;
  paid: boolean;
  updated_at: string;
};

// 정산의 고객 카드 단위 값(0064): 사업자구분과 입금 여부. 행은 그날 고객 카드(daily_businesses) 하나당 최대 하나다.
type SettlementCard = {
  daily_business_id: string;
  seller_id: string | null;
  paid: boolean;
  updated_at: string;
};

// 정산 배송비(0062). 행은 출고 완료된 그날 고객 카드(daily_businesses) × 수단(bus/quick/parcel) 하나다.
type SettlementShipping = {
  id: string;
  daily_business_id: string;
  method: string;
  boxes: number;
  amount: number;
  seller_id: string | null;
  paid: boolean;
  memo: string | null;
  updated_at: string;
};

// 발행한 영수증 이력(0047). snapshot의 모양은 src/lib/settlement/receipt.ts의 ReceiptSnapshot이다.
type SettlementReceipt = {
  id: string;
  receipt_no: number;
  order_date: string;
  customer_name: string;
  seller_id: string | null;
  total: number;
  snapshot: unknown;
  created_by: string | null;
  created_at: string;
};

// 보내기 기록(0052). 기사 글·영수증 카드를 공유/복사한 순간. 같은 항목을 여러 번 보낼 수 있어 행이 여러 개다.
type DispatchLog = {
  id: string;
  order_date: string;
  kind: "driver" | "receipt" | "customer";
  key: string;
  method: "share" | "copy";
  content_hash: string | null;
  sent_by: string | null;
  sent_at: string;
};

// 매입내역의 사용자 입력값(0044). 행은 (출고일, 상품명) 하나다.
type SettlementPurchase = {
  order_date: string;
  product_name: string;
  seller_id: string | null;
  supplier_id: string | null;
  price: number | null;
  paid: boolean;
  memo: string | null;
  updated_at: string;
};

type TableDef<Row, Insert, Update = Partial<Insert>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      profiles: TableDef<Profile, Pick<Profile, "id" | "display_name">>;
      user_permissions: TableDef<UserPermissions, Pick<UserPermissions, "user_id"> & { permissions?: string[]; updated_at?: string }>;
      access_log: TableDef<
        AccessLog,
        Pick<AccessLog, "user_id"> & { id?: string; event?: string; created_at?: string }
      >;
      order_item_stickers: TableDef<
        OrderItemSticker,
        Pick<OrderItemSticker, "order_item_id" | "daily_business_id" | "label" | "fill_color" | "border_color"> & { id?: string; preset_id?: string | null; quantity?: number | null; created_at?: string }
      >;
      business_stickers: TableDef<
        BusinessSticker,
        Pick<BusinessSticker, "daily_business_id" | "label" | "fill_color" | "border_color"> & { id?: string; preset_id?: string | null; created_at?: string }
      >;
      sticker_presets: TableDef<
        StickerPreset,
        Pick<StickerPreset, "label"> & { id?: string; fill_color?: string; border_color?: string; uses_quantity?: boolean; scope?: string; sort_order?: number; created_at?: string }
      >;
      terminals: TableDef<
        Terminal,
        Pick<Terminal, "name"> & { id?: string; created_at?: string; created_via?: CreatedVia; fill_color?: string | null; border_color?: string | null; is_separate?: boolean; is_parcel?: boolean; quick_allowed?: boolean; bus_rate?: number | null; quick_rate?: number | null; parcel_rate?: number | null }
      >;
      businesses: TableDef<
        Business,
        Pick<Business, "name"> & {
          id?: string;
          terminal_id?: string | null;
          notes?: string | null;
          created_at?: string;
          created_via?: CreatedVia;
          business_registration_no?: string | null;
          representative_name?: string | null;
          legal_name?: string | null;
          seller_id?: string | null;
          uses_quick?: boolean;
        }
      >;
      products: TableDef<
        Product,
        Pick<Product, "name"> & {
          id?: string;
          category?: string | null;
          default_unit?: string | null;
          notes?: string | null;
          created_at?: string;
          fill_color?: string | null;
          border_color?: string | null;
          created_via?: CreatedVia;
          needs_mulbong?: boolean;
          needs_weighing?: boolean;
        }
      >;
      order_day_counters: TableDef<
        OrderDayCounter,
        Pick<OrderDayCounter, "order_date"> & { next_business_number?: number; next_separate_number?: number }
      >;
      daily_businesses: TableDef<
        DailyBusiness,
        Pick<DailyBusiness, "order_date" | "business_id" | "business_number"> & {
          id?: string;
          next_product_sequence?: number;
          round?: 1 | 2;
          sort_order?: number;
          total_boxes?: number;
          memo?: string | null;
          display_name?: string | null;
          terminal_id?: string | null;
          merge_groups?: unknown;
          box_link_id?: string | null;
          created_at?: string;
        }
      >;
      order_items: TableDef<
        OrderItem,
        Pick<OrderItem, "daily_business_id" | "product_sequence" | "product_name_raw" | "quantity" | "unit"> & {
          id?: string;
          product_id?: string | null;
          secondary_weight_kg?: number | null;
          size_request?: string | null;
          is_mulbong?: boolean;
          has_aerator?: boolean;
          mulbong_box_count?: number | null;
          has_ice_pack?: boolean;
          from_stock?: boolean;
          change_status?: ChangeStatus;
          measured_weight_kg?: number | null;
          is_packed?: boolean;
          packed_at?: string | null;
          unshipped_quantity?: number;
          unshipped_reason?: string | null;
          size_spec?: SizeSpec | null;
          needs_review?: boolean;
          review_reason?: string | null;
          ai_repaired?: boolean;
          base_quantity?: number | null;
          base_unit?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        }
      >;
      order_input_batches: TableDef<
        OrderInputBatch,
        Pick<OrderInputBatch, "order_date" | "effects"> & {
          id?: string;
          round?: number;
          raw_text?: string | null;
          created_by?: string | null;
          created_at?: string;
          undone_at?: string | null;
          undone_by?: string | null;
        }
      >;
      kakao_message_log: TableDef<
        KakaoMessageLog,
        Pick<KakaoMessageLog, "order_date" | "raw_text"> & {
          id?: string;
          round?: 1 | 2;
          created_by?: string | null;
          created_at?: string;
        }
      >;
      boxes: TableDef<
        Box,
        Pick<Box, "name"> & {
          id?: string;
          notes?: string | null;
          inner_width_cm?: number | null;
          inner_depth_cm?: number | null;
          inner_height_cm?: number | null;
          is_mulbong_box?: boolean;
          is_active?: boolean;
          bundle_size?: number | null;
          created_at?: string;
        }
      >;
      seller_businesses: TableDef<
        SellerBusiness,
        Pick<SellerBusiness, "name" | "registration_no"> & {
          id?: string;
          representative_name?: string | null;
          opened_on?: string | null;
          address?: string | null;
          business_type?: string | null;
          business_item?: string | null;
          memo?: string | null;
          seal_image?: string | null;
          created_at?: string;
        }
      >;
      settlement_sales: TableDef<
        SettlementSale,
        Pick<SettlementSale, "order_item_id"> & { seller_id?: string | null; price?: number | null; unit_price?: number | null; product_override?: string | null; quantity_override?: number | null; unit_override?: string | null; paid?: boolean; memo?: string | null; updated_at?: string }
      >;
      settlement_prices: TableDef<SettlementPrice, Pick<SettlementPrice, "order_date" | "product_name"> & { sale_unit_price?: number | null; updated_at?: string }>;
      settlement_purchase_entries: TableDef<SettlementPurchaseEntry, Pick<SettlementPurchaseEntry, "order_date" | "product_name" | "quantity"> & { id?: string; supplier_id?: string | null; unit_price?: number | null; amount?: number | null; memo?: string | null; updated_at?: string }>;
      settlement_supplier_payments: TableDef<SettlementSupplierPayment, Pick<SettlementSupplierPayment, "order_date" | "supplier_id"> & { paid?: boolean; updated_at?: string }>;
      settlement_cards: TableDef<SettlementCard, Pick<SettlementCard, "daily_business_id"> & { seller_id?: string | null; paid?: boolean; updated_at?: string }>;
      settlement_shipping: TableDef<
        SettlementShipping,
        Pick<SettlementShipping, "daily_business_id" | "method" | "amount"> & { id?: string; boxes?: number; seller_id?: string | null; paid?: boolean; memo?: string | null; updated_at?: string }
      >;
      settlement_receipts: TableDef<
        SettlementReceipt,
        Pick<SettlementReceipt, "receipt_no" | "order_date" | "customer_name" | "total" | "snapshot"> & {
          id?: string;
          seller_id?: string | null;
          created_by?: string | null;
          created_at?: string;
        }
      >;
      board_ink: TableDef<
        { order_date: string; monitor: string; strokes: unknown; updated_at: string; updated_by: string | null },
        { order_date: string; monitor: string; strokes: unknown; updated_at?: string; updated_by?: string | null }
      >;
      dispatch_log: TableDef<
        DispatchLog,
        Pick<DispatchLog, "order_date" | "kind" | "key" | "method"> & { id?: string; content_hash?: string | null; sent_by?: string | null; sent_at?: string }
      >;
      settlement_purchases: TableDef<
        SettlementPurchase,
        Pick<SettlementPurchase, "order_date" | "product_name"> & { seller_id?: string | null; supplier_id?: string | null; price?: number | null; paid?: boolean; memo?: string | null; updated_at?: string }
      >;
      suppliers: TableDef<Supplier, Pick<Supplier, "name"> & { id?: string; phone?: string | null; memo?: string | null; created_at?: string }>;
      product_suppliers: TableDef<ProductSupplier, Pick<ProductSupplier, "product_id" | "supplier_id"> & { created_at?: string }>;
      perf_events: TableDef<
        { id: number; created_at: string; metric: string; value_ms: number; extra_ms: number | null; page: string; monitor: string | null; pointer: string | null; platform: string | null; viewport: string | null; build: string | null; api: string | null },
        { metric: string; value_ms: number; page: string; extra_ms?: number | null; monitor?: string | null; pointer?: string | null; platform?: string | null; viewport?: string | null; build?: string | null; api?: string | null }
      >;
      app_settings: TableDef<
        { key: string; value: unknown; updated_at: string },
        { key: string; value: unknown; updated_at?: string }
      >;
      daily_product_highlights: TableDef<
        DailyProductHighlight,
        Pick<DailyProductHighlight, "order_date" | "product_name" | "position"> & { created_at?: string }
      >;
      product_highlight_colors: TableDef<
        ProductHighlightColor,
        Pick<ProductHighlightColor, "product_name" | "slot"> & { updated_at?: string }
      >;
      packing_records: TableDef<
        PackingRecord,
        Pick<PackingRecord, "daily_business_id" | "order_date" | "business_name"> & {
          id?: string;
          terminal_name?: string | null;
          submitted_by?: string | null;
          submitted_at?: string;
          recommendation_id?: string | null;
          recommended_rank?: number | null;
          accepted_as_is?: boolean | null;
          order_signature?: string | null;
          items_verified?: boolean | null;
        }
      >;
      packing_submit_events: TableDef<
        PackingSubmitEvent,
        Pick<PackingSubmitEvent, "order_date" | "business_name" | "box_count"> & {
          id?: string;
          daily_business_id?: string | null;
          terminal_name?: string | null;
          submitted_by?: string | null;
          submitted_at?: string;
          items_verified?: boolean | null;
          order_signature?: string | null;
          recommendation_id?: string | null;
          recommended_rank?: number | null;
          accepted_as_is?: boolean | null;
        }
      >;
      packing_model_versions: TableDef<
        PackingModelVersion,
        Pick<PackingModelVersion, "version" | "record_count" | "single_box_count" | "model"> & { trained_at?: string }
      >;
      label_designs: TableDef<
        LabelDesignRow,
        Pick<LabelDesignRow, "name" | "width_mm" | "height_mm" | "elements"> & { id?: string; created_at?: string; updated_at?: string }
      >;
      box_labels: TableDef<
        BoxLabel,
        Pick<BoxLabel, "daily_business_id" | "seq" | "barcode"> & { id?: string; loaded_at?: string | null; loaded_by?: string | null; printed_box_type?: string | null; created_at?: string }
      >;
      box_label_events: TableDef<
        BoxLabelEvent,
        Pick<BoxLabelEvent, "label_id" | "event"> & { id?: string; label_kind?: "label" | "top" | "side" | null; created_at?: string; created_by?: string | null }
      >;
      label_print_jobs: TableDef<LabelPrintJob, Pick<LabelPrintJob, "items"> & { id?: string; label_kind?: string | null; created_by?: string | null; created_at?: string }>;
      label_print_batches: TableDef<LabelPrintBatch, Pick<LabelPrintBatch, "order_date" | "kind" | "items"> & Partial<Pick<LabelPrintBatch, "resumed_from" | "stalled_after" | "stall_light" | "stall_fixes" | "created_by">>>;
      packing_recommendations: TableDef<
        PackingRecommendation,
        Pick<
          PackingRecommendation,
          "daily_business_id" | "model_version" | "order_signature" | "confidence" | "confidence_score" | "candidates"
        > & { id?: string; created_at?: string }
      >;
      packing_boxes: TableDef<
        PackingBox,
        Pick<PackingBox, "record_id" | "position" | "box_name"> & {
          id?: string;
          box_id?: string | null;
          inner_width_cm?: number | null;
          inner_depth_cm?: number | null;
          inner_height_cm?: number | null;
          is_mulbong_box?: boolean;
        }
      >;
      packing_box_items: TableDef<
        PackingBoxItem,
        Pick<PackingBoxItem, "packing_box_id" | "product_name" | "unit" | "quantity"> & {
          id?: string;
          order_item_id?: string | null;
          secondary_weight_kg?: number | null;
          size_request?: string | null;
          is_mulbong?: boolean;
          needs_mulbong?: boolean;
        }
      >;
    };
    Views: Record<string, never>;
    Functions: {
      assign_business_number: {
        Args: { p_order_date: string };
        Returns: number;
      };
      assign_separate_business_number: {
        Args: { p_order_date: string };
        Returns: number;
      };
      reorder_daily_businesses: {
        Args: { p_ids: string[] };
        Returns: undefined;
      };
      assign_product_sequence: {
        Args: { p_daily_business_id: string };
        Returns: number;
      };
      // 고객사 간 합포장 연결·해제(0072). 조건 위반은 한국어 메시지의 예외로 돌려준다.
      link_box_pair: {
        Args: { p_a: string; p_b: string };
        Returns: undefined;
      };
      // 성능 계측 기록 중 14일이 지난 것을 지운다(0073). 저장 API가 시간당 한 번 부른다.
      purge_perf_events: {
        Args: Record<string, never>;
        Returns: number;
      };
      unlink_box_pair: {
        Args: { p_id: string };
        Returns: undefined;
      };
      // 상품명 변경 시 정산 매입내역의 이전 이름을 함께 바꾼다(0045, products:edit 권한을 함수 안에서 확인).
      rename_purchase_product: {
        Args: { p_old: string; p_new: string };
        Returns: undefined;
      };
      // 기간 리포트 집계(0017). 반환 JSON의 모양은 src/lib/report.ts의 ReportSummary.
      report_summary: {
        Args: { p_from: string; p_to: string };
        Returns: unknown;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
