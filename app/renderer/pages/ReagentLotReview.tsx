import { useState } from 'react';
import type { ReagentComparisonView as RecordView } from '../../shared/qc-api';
import { lotKey } from '../../main/domain/lot-code';
import { reagentLotIssue, reagentScopeText } from '../../main/domain/reagent-validation';
import { Modal } from '../components/Modal';
import { useAsyncAction } from '../components/AsyncButton';
import { InfoIcon } from '../components/BtnIcons';
import { vnDate } from '../lib/format';
import { fmt } from '../lib/reagent-format';
import { matchingComparisons, reagentState, screeningLabel, validPairCount } from '../lib/reagent-view';
import { useReagentLots, type ReagentLot } from '../lib/useReagentLots';
import { useReagentStore } from '../store/reagent-store';

export type OpenComparison = (row: RecordView, link?: ReagentLot) => Promise<void>;

// Nếu có hồ sơ mới hoặc dữ liệu đã thay đổi thì phải đối chiếu lại trước khi tạo riêng.
export function reviewKey(id: string, matches: RecordView[]) {
  return JSON.stringify([id, matches.map(row => [row.id, row.edit_version])]);
}

function StockIdentity({ lot }: { lot: ReagentLot }) {
  return <div className="rc-lot-identity">
    <strong>{lot.label}</strong>
    <div className="hint">Mã hàng {lot.detail}{lot.expiry && ' · Hạn dùng ' + vnDate(lot.expiry, '—')}</div>
  </div>;
}

function recordFacts(row: RecordView) {
  const bias = row.result?.bias;
  return <div className="rc-review-facts">
    <span>Ngày thực hiện</span><b>{vnDate(row.date, '—')}</b>
    <span>Người thực hiện</span><b>{row.operator || '—'}</b>
    <span>Hoá chất</span><b>{row.reagent} · {row.unit || '—'}</b>
    <span>Lô cũ → Lô mới</span><b>{row.lot_old || '—'} → {row.lot_new}</b>
    <span>Kết quả</span><b>{validPairCount(row.rows, row.result)} cặp · Bias {bias == null ? '—' : fmt(bias, 3) + '%'}</b>
    <span>Áp dụng</span><b>{reagentScopeText(row.scope) || 'Chưa chọn xét nghiệm'}</b>
  </div>;
}

function linkIssue(row: RecordView, lot: ReagentLot) {
  if (row.review) return 'Hồ sơ ' + reagentState(row).label.toLowerCase() + ', chỉ được xem lại.';
  if (row.inventory_lot_id) return row.inventory_lot_id === lot.value ? 'Đã liên kết lô này.' : 'Đã liên kết với lô kho khác.';
  if (lotKey(row.lot_new) !== lotKey(lot.code)) return 'Số lô mới không khớp.';
  return row.lot_old && reagentLotIssue(row.lot_old, lot.code);
}

type ReviewProps = {
  lot?: ReagentLot; matches: RecordView[]; close: () => void; open: OpenComparison;
  separate: (key: string) => void; currentId?: string;
};

export function ReagentLotReview({ lot, matches, close, open, separate, currentId }: ReviewProps) {
  const [view, setView] = useState<{ row: RecordView; link: boolean }>();
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const { busy, run } = useAsyncAction(async (row: RecordView, target?: ReagentLot) => {
    try { await open(row, target); }
    catch (err) { setError((err as Error).message); }
  });
  const back = () => { setView(undefined); setConfirmed(false); setError(''); };
  const hasLinked = lot && matches.some(row => row.inventory_lot_id === lot.value && row.review?.state !== 'cancelled');
  function actions(row: RecordView) {
    const issue = lot && linkIssue(row, lot);
    return <>
      {row.id !== currentId && <button className="btn ghost" disabled={busy} onClick={() => void run(row)}>
        {row.review ? 'Mở hồ sơ' : 'Tiếp tục nhập'}
      </button>}
      {lot && !issue && <button className="btn teal" disabled={busy} onClick={() => setView({ row, link: true })}>Liên kết lô</button>}
    </>;
  }
  if (view) {
    // Không tự thay bằng phiên bản mới khi người khác sửa hồ sơ đang xác nhận.
    const row = view.row;
    const stale = !matches.some(item => item.id === row.id && item.edit_version === row.edit_version);
    return <Modal key={view.link ? 'link' : 'preview'} title={view.link ? 'Xác nhận liên kết lô kho' : 'Xem hồ sơ cùng số lô'}
      guardUnsaved={false} busy={busy} onClose={back} footer={<>
        <button className="btn ghost rc-review-back" disabled={busy} onClick={back}>{view.link ? 'Huỷ' : 'Quay lại'}</button>
        {!stale && (view.link ? lot && <button className="btn teal" disabled={busy || !confirmed || !!linkIssue(row, lot)}
          onClick={() => void run(row, lot)}>Xác nhận liên kết</button> : actions(row))}
      </>}>
      <div className="rc-lot-review">
        {lot && <StockIdentity lot={lot} />}
        {recordFacts(row)}
        {stale ? <div className="field-error" role="alert">Hồ sơ vừa thay đổi. Quay lại để đối chiếu phiên bản mới.</div>
          : view.link ? <>
            <div className="rc-review-note"><span><b>Cần xác nhận lại độ bao phủ.</b> Liên kết giữ nguyên các cặp đo{row.coverage_confirmed ? ' và bỏ dấu xác nhận trước đó' : ''}.</span></div>
            <label className="rc-review-check"><input type="checkbox" checked={confirmed} disabled={busy}
              onChange={event => setConfirmed(event.target.checked)} />Tôi đã đối chiếu đúng mặt hàng, số lô và hồ sơ ngày {vnDate(row.date, '—')}.</label>
          </> : <div className="rc-review-note">{[reagentState(row).label, screeningLabel(row), lot && linkIssue(row, lot)].filter(Boolean).join(' · ')}</div>}
        {error && <div className="field-error" role="alert">{error}</div>}
      </div>
    </Modal>;
  }
  return <Modal title={currentId ? 'Đối chiếu lô kho' : 'Đối chiếu hồ sơ trước khi tạo'} onClose={close}
    guardUnsaved={false} busy={busy} footer={<>
      <button className="btn ghost rc-review-back" disabled={busy} onClick={close}>Quay lại</button>
      <button className="btn ghost" disabled={busy} onClick={() => separate(reviewKey(lot?.value ?? '', matches))}>Tạo hồ sơ riêng</button>
    </>}>
    <div className="rc-lot-review">
      {lot && <StockIdentity lot={lot} />}
      <div className="rc-review-note"><InfoIcon /><span>
        {lot && <b>{hasLinked ? 'Đã có hồ sơ liên kết. ' : 'Chưa có hồ sơ liên kết. '}</b>}
        Có {matches.length} hồ sơ cùng số lô mới. Hãy đối chiếu trước khi lập hồ sơ khác.
      </span></div>
      {error && <div className="field-error" role="alert">{error}</div>}
      {matches.map(row => {
        const state = reagentState(row);
        const issue = lot && linkIssue(row, lot);
        return <section key={row.id} className="rc-candidate">
          <div><strong>{row.reagent} · {row.unit || '—'}</strong><span className={'tag ' + state.tone}>{state.label}</span></div>
          <div><b>{row.lot_old || '—'} → {row.lot_new}</b><span>{vnDate(row.date, '—')}</span></div>
          <div><span>{row.operator || '—'}</span><span>{validPairCount(row.rows, row.result)} cặp · Bias <b>
            {row.result?.bias == null ? '—' : fmt(row.result.bias, 3) + '%'}</b></span></div>
          <div className="hint">{reagentScopeText(row.scope) || 'Chưa chọn xét nghiệm'}</div>
          {issue && <div className="hint">{issue}</div>}
          <div>
            <button className="btn ghost rc-review-back" disabled={busy} onClick={() => setView({ row, link: false })}>Xem hồ sơ</button>
            {actions(row)}
          </div>
        </section>;
      })}
    </div>
  </Modal>;
}

export function StockReview({ current, open, close, create }: {
  current: RecordView; open: OpenComparison; close: () => void; create: (id: string, key: string) => void;
}) {
  const stock = useReagentLots('comparison');
  const records = useReagentStore(s => s.comparisons);
  const [choice, setChoice] = useState('');
  const linked = current.inventory_lot_id;
  const lots = (stock.data?.lots ?? []).filter(item => linked ? item.value === linked : lotKey(item.code) === lotKey(current.lot_new));
  const lot = choice ? lots.find(item => item.value === choice) : lots.length === 1 ? lots[0] : undefined;
  const matches = lot ? matchingComparisons(records, lot.code, lot.value, current.reagent) : [];
  if (lot && !linked && !current.review && !stock.error) {
    return <ReagentLotReview key={JSON.stringify(lot)} lot={lot} matches={matches} currentId={current.id}
      open={open} close={lots.length > 1 ? () => setChoice('') : close} separate={key => create(lot.value, key)} />;
  }
  return <Modal title={linked ? 'Thông tin lô kho' : 'Đối chiếu lô kho'} onClose={close} guardUnsaved={false}
    footer={<button className="btn ghost" onClick={close}>Đóng</button>}>
    <div className="rc-lot-review">
      {stock.error ? <div role="alert">{stock.error} <button className="btn ghost sm" onClick={stock.retry}>Thử lại</button></div>
        : !stock.data ? 'Đang tải lô kho…'
        : !lots.length ? 'Không tìm thấy lô đang hoạt động có số lô mới tương ứng.'
        : linked ? <StockIdentity lot={lots[0]} />
        : <><strong>Chọn đúng mặt hàng có số lô {current.lot_new}</strong>
          {lots.map(item => <button className="btn ghost" key={item.value} onClick={() => setChoice(item.value)}>
            <StockIdentity lot={item} />
          </button>)}</>}
    </div>
  </Modal>;
}
