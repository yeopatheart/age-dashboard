'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { deletePurchaseEntry, savePurchaseEntry, saveSupplierPaid } from './actions';
import { Cell } from './sheet-cell';
import { CardTotal, SettlementCard, type LedgerSummary } from './settlement-card';
import { formatWon, parseWon, wonInputError } from '@/lib/money';
import type { SalesRow } from '@/lib/settlement/sales';
import {
  ENTRY_COLS, applyEntryCell, buildPurchaseRows, buildSupplierGroups, entryAmount, parseQuantity, paymentKey, profitOf, purchaseEntryError, totalsOf,
  type EntryCol, type PurchaseEntry, type PurchaseEntryInput,
} from '@/lib/settlement/purchases';

// 매입 장부: 그날 산 것을 한 줄씩(품목 · 매입처 · 수량 · 단가 · 금액) 적는다. 같은 품목을 여러 매입처에서 다른 가격에 사면 줄만 늘린다.
// 판매 줄과 연결하지 않는다. 수익은 품목 단위로 (판매 합계 − 매입 합계)를 계산해서 보여 준다. 결정은 docs/decisions/2026-12-09-settlement-purchase-ledger.md.

type Option = { id: string; name: string };
const SAVE_FAILED = '저장하지 못했습니다. 권한이나 연결을 확인한 뒤 다시 시도해주세요.';
const COL_LABEL: Record<EntryCol, string> = { product: '품목', supplier: '매입처', quantity: '수량(kg)', unitPrice: '매입 단가', amount: '매입 금액', memo: '메모' };
const NUMERIC: ReadonlySet<EntryCol> = new Set(['quantity', 'unitPrice', 'amount']);
const quantityText = (q: number) => String(Number(q.toFixed(2)));
const toInput = (e: PurchaseEntry): PurchaseEntryInput => ({ id: e.id, product: e.product, supplierId: e.supplierId, quantity: e.quantity, unitPrice: e.unitPrice, amount: e.amount, memo: e.memo });
const red = (n: number | null) => (n !== null && n < 0 ? '#b91c1c' : undefined);

export function PurchaseLedger({
  date,
  entries,
  suppliers,
  paidSupplierIds,
  salesLines,
  canEdit,
  onSummary,
}: {
  date: string;
  entries: PurchaseEntry[]; // 이 날짜의 매입 장부(서버 값)
  suppliers: Option[]; // 상품 관리의 매입처(이름으로 고른다)
  paidSupplierIds: string[]; // 오늘 지급 체크한 매입처
  salesLines: SalesRow[]; // 화면에 보이는(고친 값이 반영된) 오늘의 판매 줄 — 품목별 수익 계산용
  canEdit: boolean;
  onSummary: (summary: LedgerSummary) => void; // 합계가 바뀔 때 화면 맨 위 요약 띠로 올려 보낸다
}) {
  const tableRef = useRef<HTMLTableElement>(null);
  // 저장 결과를 기다리지 않고 화면에 바로 보이는 값(실패하면 되돌린다)
  const [edits, setEdits] = useState<Record<string, PurchaseEntry>>({});
  const [added, setAdded] = useState<PurchaseEntry[]>([]);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [paidEdits, setPaidEdits] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState({ product: '', supplier: '', quantity: '', unitPrice: '', amount: '', memo: '' });

  const supplierNameById = useMemo(() => new Map(suppliers.map((x) => [x.id, x.name])), [suppliers]);
  const supplierName = (id: string | null) => (id === null ? '' : (supplierNameById.get(id) ?? ''));
  const list = useMemo(() => {
    const ids = new Set(entries.map((e) => e.id));
    return [...entries, ...added.filter((e) => !ids.has(e.id))].filter((e) => !removed.has(e.id)).map((e) => edits[e.id] ?? e);
  }, [entries, added, removed, edits]);
  const products = useMemo(() => [...new Set(salesLines.map((l) => l.product))].sort((a, b) => a.localeCompare(b, 'ko')), [salesLines]);
  const paidKeys = useMemo(() => {
    const ids = new Set(paidSupplierIds);
    for (const [id, paid] of Object.entries(paidEdits)) {
      if (paid) ids.add(id);
      else ids.delete(id);
    }
    return new Set([...ids].map((id) => paymentKey(date, id)));
  }, [paidSupplierIds, paidEdits, date]);
  const rows = useMemo(() => buildPurchaseRows(salesLines, list, paidKeys), [salesLines, list, paidKeys]);
  const totals = useMemo(() => totalsOf(rows), [rows]);
  const groups = useMemo(
    () => buildSupplierGroups(list, paidKeys).sort((a, b) => (a.supplierId === null ? 1 : b.supplierId === null ? -1 : supplierName(a.supplierId).localeCompare(supplierName(b.supplierId), 'ko'))),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- supplierName은 supplierNameById로만 정해진다
    [list, paidKeys, supplierNameById],
  );

  const run = async <T extends { error: string | null }>(job: Promise<T>): Promise<T | { error: string }> => {
    setSaving((n) => n + 1);
    const result = await job.catch(() => ({ error: SAVE_FAILED }));
    setSaving((n) => n - 1);
    return result;
  };

  const commitCell = async (entry: PurchaseEntry, col: EntryCol, text: string) => {
    const result = applyEntryCell(entry, col, text, suppliers);
    if (result === null) return;
    if ('error' in result) return setError(result.error);
    setError(null);
    setEdits((prev) => ({ ...prev, [entry.id]: result.next }));
    const saved = await run(savePurchaseEntry(date, toInput(result.next)));
    if (saved.error) {
      setEdits((prev) => {
        const next = { ...prev };
        delete next[entry.id];
        return next;
      });
      setError(saved.error);
    }
  };

  const remove = async (entry: PurchaseEntry) => {
    setError(null);
    setRemoved((prev) => new Set(prev).add(entry.id));
    const result = await run(deletePurchaseEntry(date, entry.id));
    if (result.error) {
      setRemoved((prev) => {
        const next = new Set(prev);
        next.delete(entry.id);
        return next;
      });
      setError(result.error);
    }
  };

  const add = async () => {
    const supplier = draft.supplier.trim() === '' ? null : (suppliers.find((x) => x.name === draft.supplier.trim()) ?? suppliers.find((x) => x.name.toLowerCase() === draft.supplier.trim().toLowerCase()));
    if (supplier === undefined) return setError(`상품 관리에 없는 매입처입니다: ${draft.supplier.trim()}`);
    const quantity = parseQuantity(draft.quantity.trim());
    if (quantity === null) return setError('수량을 0보다 큰 숫자로 입력해주세요(소수 둘째 자리까지).');
    for (const [label, text] of [['매입 단가', draft.unitPrice], ['매입 금액', draft.amount]] as const) {
      const problem = wonInputError(text.trim());
      if (problem) return setError(`${label}: ${problem}`);
    }
    const input: PurchaseEntryInput = { id: null, product: draft.product.trim(), supplierId: supplier?.id ?? null, quantity, unitPrice: parseWon(draft.unitPrice), amount: parseWon(draft.amount), memo: draft.memo.trim() };
    const problem = purchaseEntryError(input);
    if (problem) return setError(problem);
    setError(null);
    const result = await run(savePurchaseEntry(date, input));
    if (result.error || !('id' in result) || result.id === null) return setError(result.error ?? SAVE_FAILED);
    setAdded((prev) => [...prev, { id: result.id as string, orderDate: date, product: input.product, supplierId: input.supplierId, quantity, unitPrice: input.unitPrice, amount: input.amount, memo: input.memo }]);
    // 같은 품목·매입처로 이어서 적는 일이 많아서 품목·매입처는 남기고 나머지만 비운다.
    setDraft((d) => ({ ...d, quantity: '', unitPrice: '', amount: '', memo: '' }));
  };

  const togglePaid = async (supplierId: string, paid: boolean) => {
    setError(null);
    setPaidEdits((prev) => ({ ...prev, [supplierId]: paid }));
    const result = await run(saveSupplierPaid(date, [supplierId], paid));
    if (result.error) {
      setPaidEdits((prev) => {
        const copy = { ...prev };
        delete copy[supplierId];
        return copy;
      });
      setError(result.error);
    }
  };

  const cellAt = (r: number, c: EntryCol) => tableRef.current?.querySelector<HTMLInputElement>(`input[data-lr="${r}"][data-lc="${c}"]`) ?? null;
  const onKeyDown = (e: React.KeyboardEvent<HTMLTableElement>) => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement) || t.dataset.lr === undefined || e.nativeEvent.isComposing) return;
    const r = Number(t.dataset.lr);
    const c = t.dataset.lc as EntryCol;
    const go = (el: HTMLInputElement | null) => el?.focus();
    if (e.key === 'Enter') {
      e.preventDefault();
      const next = cellAt(r + (e.shiftKey ? -1 : 1), c);
      if (next) go(next);
      else t.blur();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      go(cellAt(r + (e.key === 'ArrowDown' ? 1 : -1), c));
    } else if (e.key === 'ArrowLeft' && t.selectionStart === 0 && t.selectionEnd === 0) {
      e.preventDefault();
      go(cellAt(r, ENTRY_COLS[ENTRY_COLS.indexOf(c) - 1]));
    } else if (e.key === 'ArrowRight' && t.selectionStart === t.value.length && t.selectionEnd === t.value.length) {
      e.preventDefault();
      go(cellAt(r, ENTRY_COLS[ENTRY_COLS.indexOf(c) + 1]));
    }
  };

  const unpaid = groups.filter((g) => g.supplierId !== null && !g.paid && g.purchase > 0);
  const unpaidTotal = unpaid.reduce((s, g) => s + g.purchase, 0);
  useEffect(() => {
    onSummary({ purchaseTotal: totals.purchaseTotal, profitTotal: totals.profitTotal, unpaidTotal });
  }, [onSummary, totals.purchaseTotal, totals.profitTotal, unpaidTotal]);
  const field = (key: keyof typeof draft, label: string, extra?: { list?: string; numeric?: boolean; wide?: boolean }) => (
    <input
      className={`st-cell${extra?.numeric ? ' is-num' : ''}`}
      style={{ width: extra?.wide ? '10rem' : '7rem' }}
      value={draft[key]}
      placeholder={label}
      aria-label={`새 매입 ${label}`}
      list={extra?.list}
      inputMode={extra?.numeric ? 'decimal' : undefined}
      autoComplete="off"
      onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          void add();
        }
      }}
    />
  );

  return (
    <>
      <SettlementCard
        n={2}
        tone="purchase"
        title="매입"
        lead={
          <>
            {list.length}줄
            {totals.missingPrice > 0 && <span className="st-warn"> · 매입 금액을 모르는 품목 {totals.missingPrice}</span>}
            {saving > 0 && <span role="status" aria-live="polite"> · 저장 중…</span>}
          </>
        }
        total={<CardTotal label="총 매입" value={`${formatWon(totals.purchaseTotal)}원`} />}
      >
        <datalist id="st-suppliers">{suppliers.map((x) => <option key={x.id} value={x.name} />)}</datalist>
        <datalist id="st-products">{products.map((p) => <option key={p} value={p} />)}</datalist>
        {error && <p className="ak-error ak-flash" role="alert">{error}</p>}

        <div className="ak-table-wrap" style={{ maxHeight: '28rem' }}>
          <table className="ak-table st-sheet st-ledger-table" ref={tableRef} onKeyDown={onKeyDown}>
            <colgroup>
              <col className="st-col-product" />
              <col className="st-col-supplier" />
              <col className="st-col-qty" />
              <col className="st-col-money" />
              <col className="st-col-money" />
              <col />
              <col className="st-col-action" />
            </colgroup>
            <thead>
              <tr>
                {ENTRY_COLS.map((c) => <th key={c} scope="col" className={NUMERIC.has(c) ? 'ak-right' : undefined}>{COL_LABEL[c]}</th>)}
                <th aria-label="줄 동작" />
              </tr>
            </thead>
            <tbody>
              {list.length === 0 && <tr><td colSpan={ENTRY_COLS.length + 1} className="ak-muted" style={{ textAlign: 'center' }}>이 날짜에 적은 매입이 없습니다.</td></tr>}
              {list.map((e, r) => {
                const amount = entryAmount(e);
                const name = `${e.product} ${supplierName(e.supplierId) || '매입처 미지정'}`;
                const cell = (col: EntryCol, value: string, extra?: { muted?: boolean; list?: string }) => (
                  <td><Cell grid="ledger" r={r} c={col} numeric={NUMERIC.has(col)} value={value} label={`${name} ${COL_LABEL[col]}`} disabled={!canEdit} muted={extra?.muted} list={extra?.list} onCommit={(text) => void commitCell(e, col, text)} /></td>
                );
                return (
                  <tr key={e.id}>
                    {cell('product', e.product, { list: 'st-products' })}
                    {cell('supplier', supplierName(e.supplierId), { list: 'st-suppliers' })}
                    {cell('quantity', quantityText(e.quantity))}
                    {cell('unitPrice', formatWon(e.unitPrice))}
                    {cell('amount', formatWon(amount), { muted: e.amount === null && amount !== null })}
                    {cell('memo', e.memo)}
                    <td className="ak-fit">{canEdit && <button className="ak-btn st-row-btn" onClick={() => void remove(e)} title="이 매입 줄을 지웁니다">삭제</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {canEdit && (
          <div className="st-add">
            {field('product', '품목', { list: 'st-products', wide: true })}
            {field('supplier', '매입처', { list: 'st-suppliers', wide: true })}
            {field('quantity', '수량(kg)', { numeric: true })}
            {field('unitPrice', '매입 단가', { numeric: true })}
            {field('amount', '매입 금액', { numeric: true })}
            {field('memo', '메모', { wide: true })}
            <button className="ak-btn ak-btn-primary" onClick={() => void add()} disabled={saving > 0}>＋ 매입 추가</button>
          </div>
        )}
      </SettlementCard>

      {(rows.length > 0 || groups.length > 0) && (
        <SettlementCard
          n={3}
          tone="report"
          title="손익 · 지급"
          lead={unpaidTotal > 0 ? <span className="st-warn">미지급 {formatWon(unpaidTotal)}원 ({unpaid.length}곳)</span> : undefined}
          total={<CardTotal label="수익" value={`${formatWon(totals.profitTotal)}원`} danger={totals.profitTotal < 0} />}
        >
          <div className="st-pair">
            {rows.length > 0 && (
              <div className="st-sub">
                <h3 className="st-sub-title">품목별 손익</h3>
                <div className="ak-table-wrap" style={{ maxHeight: '24rem' }}>
                  <table className="ak-table">
                    <thead>
                      <tr>
                        <th scope="col">품목</th>
                        <th scope="col" className="ak-right">판매</th>
                        <th scope="col" className="ak-right">매입</th>
                        <th scope="col" className="ak-right">수익</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => {
                        const profit = profitOf(r);
                        return (
                          <tr key={r.key}>
                            <td>{r.product}{r.salesCount === 0 && <span className="ak-sub"> · 판매 없음</span>}{r.salesPriced < r.salesCount && <span className="st-warn"> · 판매가 미입력 {r.salesCount - r.salesPriced}줄</span>}</td>
                            <td className="ak-right">{formatWon(r.salesTotal)}</td>
                            <td className="ak-right">{r.price === null ? <span className="ak-sub">{list.some((e) => e.product === r.product) ? '금액 모름' : '매입 없음'}</span> : formatWon(r.price)}</td>
                            <td className="ak-right" style={{ color: red(profit) }}>{profit === null ? '' : formatWon(profit)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {groups.length > 0 && (
              <div className="st-sub">
                <div className="st-sub-head">
                  <h3 className="st-sub-title">매입처별 지급</h3>
                  <span className="ak-spacer" />
                  {canEdit && unpaid.length > 0 && <button className="ak-btn" disabled={saving > 0} onClick={() => unpaid.forEach((g) => void togglePaid(g.supplierId as string, true))}>미지급 모두 지급 체크</button>}
                </div>
                <div className="ak-table-wrap" style={{ maxHeight: '24rem' }}>
                  <table className="ak-table st-supplier-table">
                    <thead>
                      <tr>
                        <th scope="col" className="ak-check">지급</th>
                        <th scope="col">매입처 / 품목</th>
                        <th scope="col" className="ak-right">수량</th>
                        <th scope="col" className="ak-right">매입 금액</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groups.flatMap((g) => [
                        <tr key={`${g.supplierId ?? 'none'}-head`} className="st-group">
                          <td className="ak-check">
                            {g.supplierId !== null && <input type="checkbox" checked={g.paid} disabled={!canEdit || saving > 0} onChange={(e) => void togglePaid(g.supplierId as string, e.target.checked)} aria-label={`${supplierName(g.supplierId)} 지급 완료`} />}
                          </td>
                          <td>
                            <strong>{g.supplierId === null ? '매입처 미지정' : supplierName(g.supplierId)}</strong>
                            {g.missing > 0 && <span className="st-warn"> · 금액 없는 줄 {g.missing}</span>}
                          </td>
                          <td />
                          <td className="ak-right"><strong>{formatWon(g.purchase)}</strong></td>
                        </tr>,
                        ...g.products.map((p) => (
                          <tr key={`${g.supplierId ?? 'none'}-${p.product}`}>
                            <td />
                            <td style={{ paddingLeft: '1.2rem' }}>{p.product} <span className="ak-sub">{p.lines}줄</span></td>
                            <td className="ak-right">{quantityText(p.quantity)}</td>
                            <td className="ak-right">{formatWon(p.purchase)}</td>
                          </tr>
                        )),
                      ])}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </SettlementCard>
      )}
    </>
  );
}
