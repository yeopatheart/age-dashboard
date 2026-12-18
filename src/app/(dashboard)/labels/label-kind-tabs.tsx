import { Segmented } from '@/components/segmented';

export type LabelKind = 'box' | 'fish';

// "라벨 설정" 위쪽 종류 전환: 박스 송장 라벨(기존 편집기) / 생선 라벨(계량대 패드, 간단 설정). 주소로 전환해서 서버가 해당 화면만 읽는다.
export function LabelKindTabs({ current }: { current: LabelKind }) {
  return (
    <div style={{ margin: '0.25rem 0 0.75rem' }}>
      <Segmented
        label="라벨 종류"
        value={current}
        items={[
          { key: 'box', label: '박스 송장 라벨', href: '/labels' },
          { key: 'fish', label: '생선 라벨 (계량대)', href: '/labels?kind=fish' },
        ]}
      />
    </div>
  );
}
