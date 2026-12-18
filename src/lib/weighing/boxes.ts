// 박스 번호 풀이(순수 함수): 박스 할당 결과에서 "이 주문 줄은 몇 번 박스에 들어가는가"를 뽑는다.
// 박스 번호는 저장돼 있지 않고 화면에 보이는 순서(물봉 박스는 뒤로)의 1부터 센 자리다(박스 할당 화면·라벨 순번과 같은 규칙).

export interface BoxContent {
  itemIds: string[]; // 이 박스에 들어가는 주문 줄 id
}

// 물봉 박스를 뒤로 보낸다. src/lib/packing/box-rules.ts의 mulbongLast와 같은 규칙이다(테스트가 순수 함수만
// 불러올 수 있게 여기에 따로 둔다).
export function mulbongBoxesLast<T>(boxes: readonly T[], isMulbong: (box: T) => boolean): T[] {
  return [...boxes.filter((b) => !isMulbong(b)), ...boxes.filter(isMulbong)];
}

// boxes는 화면 순서대로다(앞이 1번). 주문 줄마다 들어가는 박스 번호를 작은 순으로 돌려준다.
export function boxOrdinalsByItem(boxes: readonly BoxContent[]): Map<string, number[]> {
  const out = new Map<string, number[]>();
  boxes.forEach((box, index) => {
    for (const id of new Set(box.itemIds)) {
      const list = out.get(id);
      if (list) list.push(index + 1);
      else out.set(id, [index + 1]);
    }
  });
  return out;
}
