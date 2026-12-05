// 박스 주문 글(업체에 문자·카카오톡으로 보낼 글). 순수 함수. 앱이 보내지 않고 사람이 복사·공유해서 보낸다.
export interface OrderLine {
  boxName: string;
  bundles: number;
  bundleSize: number;
}

export function buildStockOrderMessage(companyName: string, lines: OrderLine[]): string {
  if (lines.length === 0) return '';
  const rows = lines.map((l) => `- ${l.boxName} ${l.bundles}묶음 (${l.bundles * l.bundleSize}장)`);
  return [`안녕하세요, ${companyName}입니다.`, '아래 박스 주문 부탁드립니다.', '', ...rows, '', '감사합니다.'].join('\n');
}
