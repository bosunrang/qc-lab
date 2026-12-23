import { useMemo, useState } from 'react';
import type { InventoryVoucher } from '../../../shared/qc-api';
import { inventoryExcelFilename, inventorySheets } from '../../../main/domain/inventory-excel-names';
import { useAsyncAction } from '../../components/AsyncButton';
import { SpreadsheetIcon } from '../../components/BtnIcons';
import { PrintIcon } from '../../components/PrintIcon';
import { Modal } from '../../components/Modal';
import { SuggestionField } from '../../components/SearchSelect';
import { TableTitle } from '../../components/TableTitle';
import { downloadBlob, printHtmlToPdf } from '../../lib/export';
import { loadPrintIdentity, type PrintIdentity } from '../../lib/print-document';
import { errorDialog } from '../../state/dialog-store';
import { useAuthStore } from '../../store/auth-store';
import { controlKinds, makeControlReport, type ControlOptions } from './control-report';
import { controlPrint } from './print';
import { date, type Movement, type Period, periodLabel, qty, StockTable, tableRows } from './Shared';

const nameLimit = 120;
const historyLimit = 20;

// Giữ cách viết của tên đứng trước, kể cả khi tên trên phiếu khác chữ hoa, chữ thường.
function distinctNames(values: string[]) {
  const names = new Map<string,string>();
  for (const value of values) {
    const name = value.trim().normalize();
    const key = name.toLowerCase();
    if (name && !names.has(key)) names.set(key,name);
  }
  return [...names.values()];
}

function readNames(key: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (Array.isArray(saved)) return distinctNames(saved.filter(name =>
      typeof name === 'string' && name.length <= nameLimit)).slice(0,historyLimit);
  } catch { /* Vẫn cho nhập tự do nếu bộ nhớ trình duyệt không khả dụng. */ }
  return [];
}

// Mỗi ô có danh sách riêng trên máy đang dùng, tách theo tài khoản và đơn vị.
function useNameHistory(scope: string, field: 'rooms' | 'operators', value: string) {
  const key = scope && 'qclab.vtth.' + field + '.' + scope;
  const [recent,setRecent] = useState(() => key ? readNames(key) : []);
  function remember() {
    const name = value.trim().normalize();
    if (!key || !name || name === recent[0]) return;
    const next = distinctNames([name,...recent]).slice(0,historyLimit);
    setRecent(next);
    try { localStorage.setItem(key,JSON.stringify(next)); }
    catch { /* Vẫn giữ gợi ý trong lần mở sổ này. */ }
  }
  return [recent,remember] as const;
}

export function ControlReportDrawer({ identity, entries, period, query, vouchers, close }: {
  identity: PrintIdentity; entries: Movement[]; period: Period; query: string; vouchers: InventoryVoucher[]; close: () => void;
}) {
  const user = useAuthStore(s => s.user);
  const scope = user ? JSON.stringify([user.id,identity.labName.trim()]) : '';
  const [room,setRoom] = useState('');
  const [rooms,rememberRoom] = useNameHistory(scope,'rooms',room);
  const [kind,setKind] = useState<ControlOptions['kind']>('');
  const [operator,setOperator] = useState('');
  const [recentOperators,rememberOperator] = useNameHistory(scope,'operators',operator);
  const knownOperators = useMemo(() => distinctNames([user?.name || user?.username || '', ...vouchers.map(v => v.actor)])
    .sort((a,b) => a.localeCompare(b,'vi')), [user,vouchers]);
  const operators = useMemo(() => distinctNames([...recentOperators,...knownOperators]),[recentOperators,knownOperators]);
  const [useIssueDate,setUseIssueDate] = useState(false);
  const [notes,setNotes] = useState(new Map<string,string>());
  // Chọn theo dòng, không theo vị trí trên trang. Nếu kho được cập nhật,
  // dòng bị huỷ tự rời danh sách và dòng mới không tự được chọn.
  const [selected,setSelected] = useState(() => new Set(entries.map(e => e.line.id)));
  const chosen = useMemo(() => entries.filter(e => selected.has(e.line.id)),[entries,selected]);
  const all = chosen.length > 0 && chosen.length === entries.length;
  const dates = period.from === period.to ? date(period.to) : periodLabel(period);
  const { busy,run } = useAsyncAction(async (format:'excel' | 'pdf') => {
    if (!chosen.length) return;
    try {
      const current = await loadPrintIdentity('vtth');
      const report = makeControlReport(current,chosen,{room,kind,operator,useIssueDate,notes});
      if (format === 'pdf') {
        const file = 'Sổ kiểm soát VTTH - ' + (period.from && period.from !== period.to ? period.from + ' - ' : '') + period.to;
        const message = await printHtmlToPdf(controlPrint(report),file + '.pdf',{pageNumbers:true});
        if (message) throw new Error(message);
      } else {
        const { buildControlExcel } = await import('./inventory-excel');
        downloadBlob(await buildControlExcel(report),inventoryExcelFilename(inventorySheets.control,period));
      }
    } catch (e) {
      await errorDialog(e instanceof Error ? e.message : 'Không tạo được tệp báo cáo.',{title:'Chưa xuất được sổ kiểm soát'});
    }
  });
  const disabled = busy || !chosen.length;
  const selectAll = <input type="checkbox" aria-label="Chọn tất cả các dòng xuất" title="Chọn tất cả các trang"
    checked={all} disabled={!entries.length} ref={el => { if (el) el.indeterminate = !all && chosen.length > 0; }}
    onChange={e => setSelected(new Set(e.target.checked ? entries.map(row => row.line.id) : []))} />;
  return <Modal title="Sổ kiểm soát VTTH" size="xl" placement="right" className="rcfg-history-detail-modal stock-control"
    guardUnsaved={false} busy={busy} onClose={() => { rememberRoom(); rememberOperator(); close(); }} footer={<>
      <span role="status">Đã chọn <b>{chosen.length} / {entries.length}</b> dòng</span>
      <button type="button" className="btn ghost" disabled={disabled} onClick={() => run('pdf')}>
        <PrintIcon />In PDF
      </button>
      <button type="button" className="btn teal" disabled={disabled} onClick={() => run('excel')}>
        <SpreadsheetIcon />Xuất Excel
      </button>
    </>}>
    <section className="config-shell-main stock-control-settings" inert={busy}>
      <div className="rcfg-toolbar"><TableTitle>Thông tin biểu mẫu</TableTitle><span className="tag none">{identity.form.formCode}</span></div>
      <dl className="stock-control-unit">
        <dt>Tên đơn vị</dt>
        <dd>{identity.labName.trim() || 'Chưa khai báo trong Cài đặt'}</dd>
      </dl>
      <div className="stock-control-fields">
        <SuggestionField label="Phòng xét nghiệm" name="room" value={room} choices={rooms} maxLength={nameLimit}
          placeholder="Chọn hoặc nhập tên phòng" onChange={setRoom} onBlur={rememberRoom} />
        <label className="field">Loại vật tư
          <select value={kind} onChange={e => setKind(e.target.value as ControlOptions['kind'])}>
            <option value="">Để trống</option>
            {controlKinds.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
        <SuggestionField label="Người thực hiện" name="operator" value={operator} choices={operators} maxLength={nameLimit}
          placeholder="Chọn hoặc nhập họ tên" onChange={setOperator} onBlur={rememberOperator} />
        <label className="stock-control-date">
          <input type="checkbox" checked={useIssueDate} onChange={e => setUseIssueDate(e.target.checked)} />
          Dùng ngày xuất làm ngày mở hộp
        </label>
      </div>
    </section>
    <section className="config-shell-main stock-control-lines" inert={busy}>
      <div className="rcfg-toolbar"><TableTitle>Mặt hàng xuất kho</TableTitle>
        <span className="hint">{dates}{query && ' · Tìm kiếm “' + query + '”'}</span>
      </div>
      <StockTable numbered={false} selectAll={selectAll} variant="stock-control-table" unit="dòng" hideSinglePage
        headers={['Chọn','Mặt hàng','Ngày xuất','Số lô','Hạn dùng','Số lượng','Ghi chú']}
        empty="Không còn phiếu xuất có hiệu lực trong kỳ đã chọn."
        rows={tableRows(entries, ({voucher,line,lot}) => {
          const label = voucher.number + ' · ' + line.item_name + (lot.lot ? ' · Lô ' + lot.lot : '');
          const checked = selected.has(line.id);
          return [
            <input type="checkbox" aria-label={'Chọn ' + label} checked={checked} onChange={e => {
              const next = new Set(selected);
              if (e.target.checked) next.add(line.id); else next.delete(line.id);
              setSelected(next);
            }} />,
            <><b>{line.item_name}</b><div className="hint">{voucher.number}</div></>,
            date(voucher.day),lot.lot || '—',date(lot.expiry),qty(-line.delta) + ' ' + lot.item.unit,
            <input type="text" aria-label={'Ghi chú ' + label} placeholder="Ghi chú" disabled={!checked}
              maxLength={180} value={notes.get(line.id) ?? ''} onChange={e => setNotes(new Map(notes).set(line.id,e.target.value))} />,
          ];
        })} />
    </section>
  </Modal>;
}
