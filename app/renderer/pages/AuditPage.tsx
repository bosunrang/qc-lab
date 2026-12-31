// Nhật ký hoạt động: xuất CSV, lưu trữ bản ghi cũ theo 12/24/36 tháng sau khi
// xác thực lại và đối chiếu tệp đã tải với phần nhật ký cần lưu trữ.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAuditStore, type ChainVerifyView } from '../store/audit-store';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import { Modal } from '../components/Modal';
import { DateField } from '../components/DateField';
import { confirmDialog, infoDialog, errorDialog, reauthDialog } from '../state/dialog-store';
import { showToast } from '../state/toast-store';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';
import { Pagination } from '../components/Pagination';
import { MoreActions } from '../components/MoreActions';
import { SpreadsheetIcon } from '../components/BtnIcons';
import { TableTitle } from '../components/TableTitle';
import { useBusinessDay } from '../lib/useBusinessDay';
import { auditActionLabel, auditActorKey, auditActorLabels, auditRoleLabel, formatAuditDateTimeVN, formatAuditDetailVN } from '../../main/domain/audit-format';
import { auditSizeWarning, updateAuditDateRange } from '../../main/domain/audit-filter';
import type { ActivityArchivePreview } from '../../shared/qc-api';
import { downloadCsv, matchesArchivedCsv } from '../lib/export';
import { AsyncButton } from '../components/AsyncButton';

const AUTO_VERIFY_MAX = 5000;

export function AuditPage() {
  const { result, revision, error, filtering, query, actors, actorKey, types, type, period, from, to, load, setQuery, setActor, setType,
    setRange, setPage, clearFilters, exportCsv, verifyChainNow } = useAuditStore(useShallow(s => ({
      result: s.result, revision: s.revision, error: s.error, filtering: s.filtering, query: s.query, actors: s.actors, actorKey: s.actorKey,
      period: s.period, from: s.from, to: s.to, load: s.load, setQuery: s.setQuery,
      types: s.types, type: s.type, setType: s.setType, setActor: s.setActor, setRange: s.setRange, setPage: s.setPage,
      clearFilters: s.clearFilters, exportCsv: s.exportCsv, verifyChainNow: s.verifyChainNow,
    })));
  const { today, clockError, refreshDay } = useBusinessDay();
  const [archiving, setArchiving] = useState(false);
  const [chain, setChain] = useState<ChainVerifyView | null>(null);
  const [chainError, setChainError] = useState('');
  const [checking, setChecking] = useState(false);
  const chainEpoch = useRef(0);
  const tableWrap = useRef<HTMLDivElement>(null);
  const [initialRevision] = useState(revision);

  useEffect(() => { void load(true); }, [load]);
  useEffect(() => {
    if (tableWrap.current) tableWrap.current.scrollTop = 0;
  }, [result.page, actorKey, type, period, from, to, query]);
  useEffect(() => {
    if (period === 'today' && today && today !== from) setRange('today', today, today);
  }, [period, today, from, setRange]);

  const verify = useCallback(async () => {
    const epoch = ++chainEpoch.current;
    setChecking(true);
    setChainError('');
    try {
      const r = await verifyChainNow();
      if (epoch !== chainEpoch.current) return;
      if (r.ok) setChain(r.data);
      else setChainError(r.error.message);
    } catch {
      if (epoch === chainEpoch.current) setChainError('Không kiểm tra được chuỗi hash. Vui lòng thử lại.');
    } finally {
      if (epoch === chainEpoch.current) setChecking(false);
    }
  }, [verifyChainNow]);

  // Chỉ kiểm lại khi nhật ký thay đổi. Tìm kiếm và phân trang giữ nguyên kết quả.
  const cancelVerify = useCallback(() => { ++chainEpoch.current; }, []);
  useStoreInvalidation(['activity'], undefined, () => {
    cancelVerify();
    setChain(null);
    setChainError('');
    setChecking(false);
    void load(true);
  });
  useEffect(() => {
    if (revision !== initialRevision && result.total && result.total <= AUTO_VERIFY_MAX) void verify();
    return cancelVerify;
  }, [revision, initialRevision, result.total, verify, cancelVerify]);

  async function onExport() {
    const day = await refreshDay();
    if (!day) return;
    try {
      const csv = await exportCsv();
      if (!csv.ok) { await errorDialog(csv.error.message); return; }
      downloadCsv(csv.data, `nhat-ky-hoat-dong-${day}.csv`);
    } catch {
      await errorDialog('Không xuất được nhật ký. Hãy kiểm tra kết nối và thử lại.');
    }
  }

  function changePeriod(mode: string) {
    const day = today;
    if (mode === 'all') setRange('all', '', '');
    if (mode === 'today') setRange('today', day, day);
    if (mode === 'range') setRange('range', day.slice(0, 7) + '-01', day);
  }
  function changeDate(field: 'from' | 'to', value: string) {
    const range = updateAuditDateRange({ from, to }, field, value);
    setRange('range', range.from, range.to);
  }

  const hasFilter = !!(query || actorKey || type || period !== 'all');
  const { labels, codes } = auditActorLabels(actors);
  // Loại đang chọn vẫn hiện khi mọi dòng của nó vừa được lưu trữ.
  const typeOptions = [...new Set(type ? [...types, type] : types)]
    .map(value => ({ value, label: auditActionLabel(value) })).sort((a, b) => a.label.localeCompare(b.label, 'vi'));
  const sizeWarning = auditSizeWarning(result.total);
  const warning = chain && !chain.ok
    ? chain.brokenIndex < 0 ? chain.reason : `Nhật ký có dấu hiệu bị sửa ở dòng thứ ${chain.brokenIndex + 1}. ${chain.reason}`
    : chainError;
  const unchecked = chain?.unhashed ?? 0;
  return <>
    <PageHeader title="Nhật ký hoạt động" />
    <div className="config-shell audit-page">
      {clockError && <div className="alert rej" role="alert">{clockError} <button className="btn ghost sm" onClick={refreshDay}>Thử lại</button></div>}
      {error && <div className="alert rej" role="alert">{error} <button className="btn ghost sm" onClick={() => void load(true)}>Tải lại nhật ký</button></div>}
      {!error && warning && <div className="alert rej" role="alert">{warning}</div>}
      {!error && !warning && unchecked > 0 && <div className="alert warn" role="alert">
        {unchecked.toLocaleString('vi-VN')} dòng chưa có hash nên chưa thể xác minh tính toàn vẹn.
      </div>}
      {sizeWarning && <div className="alert warn" role="status">{sizeWarning}</div>}
      <section className="config-shell-main" aria-label="Hoạt động gần đây">
        <div className="audit-log-head">
          <TableTitle>Hoạt động gần đây</TableTitle>
          <div className="audit-filters">
            <div className="audit-period">
              <select aria-label="Kỳ xem" value={period} onChange={e => changePeriod(e.target.value)}>
                <option value="today" disabled={!today || !!clockError}>Hôm nay</option>
                <option value="range" disabled={!today || !!clockError}>Khoảng ngày</option>
                <option value="all">Toàn bộ</option>
              </select>
              {period === 'range' && <>
                <DateField ariaLabel="Từ ngày" value={from} onChange={v => changeDate('from', v)} />
                <DateField ariaLabel="Đến ngày" value={to} onChange={v => changeDate('to', v)} />
              </>}
            </div>
            <select className="audit-actor" aria-label="Lọc theo người dùng" value={actorKey} onChange={e => setActor(e.target.value)}>
              <option value="">Tất cả người dùng</option>
              {actorKey && !actors.some(a => a.actor_key === actorKey) && <option value={actorKey}>Người dùng ngoài danh sách</option>}
              {actors.map(a => <option key={a.actor_key} value={a.actor_key}>
                {labels.get(a.actor_key)}
              </option>)}
            </select>
            <select className="audit-actor" aria-label="Lọc theo hành động" value={type} onChange={e => setType(e.target.value)}>
              <option value="">Tất cả hành động</option>
              {typeOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <input className="search-input" type="search" aria-label="Tìm trong nhật ký hoạt động"
              value={query} onChange={e => setQuery(e.target.value)} placeholder="Tìm theo nội dung…" />
            {hasFilter && <button type="button" className="btn ghost" onClick={clearFilters}>Xoá bộ lọc</button>}
          </div>
          <MoreActions label="Công cụ nhật ký" items={[
            { label: 'Xuất CSV nhật ký', title: 'Xuất toàn bộ nhật ký, gồm cả các dòng ngoài bộ lọc', disabled: !!error, run: onExport,
              icon: <SpreadsheetIcon /> },
            { label: 'Lưu trữ nhật ký cũ', disabled: !result.total, run: () => setArchiving(true),
              icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M3 4h18v5H3zM5 9v11h14V9m-10 4h6" /></svg> },
          ]} />
        </div>
        <div className="audit-table-wrap" ref={tableWrap} aria-busy={filtering}>
          <table className="audit-table">
            <thead><tr><th scope="col">Thời gian</th><th scope="col">Người dùng</th><th scope="col">Hành động</th><th scope="col">Đối tượng</th><th scope="col">Chi tiết</th></tr></thead>
            <tbody>
              {!filtering && result.rows.map(a => (
                <tr key={a.id}>
                  <td><div className="audit-time-cell"><span className="audit-seq">#{a.seq}</span><span className="audit-time">{formatAuditDateTimeVN(a.ts)}</span></div></td>
                  <td><b>{a.user || a.username || 'Hệ thống'}</b><div className="hint">{auditRoleLabel(a)}{a.username ? ` · @${a.username}` : ''}</div>
                    {codes.has(auditActorKey(a)) && <div className="hint">{codes.get(auditActorKey(a))}</div>}</td>
                  <td><span className="pill">{auditActionLabel(a.type)}</span></td>
                  <td title={result.targetLabels?.[a.id] ? a.target : undefined}>{result.targetLabels?.[a.id] || a.target || <span className="hint">—</span>}</td>
                  <td className="audit-detail">{a.detail ? formatAuditDetailVN(a.detail, a.type) : <span className="hint">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtering && <div className="hint" role="status">Đang lọc nhật ký…</div>}
          {!filtering && !error && !result.rows.length && <EmptyState title={hasFilter ? 'Không có dữ liệu phù hợp' : 'Chưa có hoạt động'}>
            {hasFilter ? 'Thử xoá bộ lọc hoặc chọn khoảng ngày khác.' : 'Các thao tác được ghi nhận sẽ xuất hiện tại đây.'}
          </EmptyState>}
        </div>
        {!filtering && <Pagination footer page={result.page} pageCount={result.pageCount} from={result.resultFrom} to={result.resultTo}
          total={result.filteredCount} unit="dòng" label="Phân trang nhật ký" onPageChange={setPage}
          footerContent={!error && (
            <span className="audit-integrity-status" role="status">
              {!result.total ? <span className="tag none">Chưa có nhật ký</span>
                : checking ? <span className="tag none">Đang kiểm tra…</span>
                : warning ? <span className="tag rej">{chainError ? 'Chưa xác minh' : 'Chuỗi hash không hợp lệ'}</span>
                : chain ? <span className={unchecked ? 'tag warn' : 'tag ok'} title={`Đã kiểm tra ${chain.checked.toLocaleString('vi-VN')} dòng trong toàn bộ nhật ký`}>
                  {unchecked ? 'Chưa đủ hash' : 'Chuỗi hash hợp lệ'}
                </span> : <span className="tag none">Chưa kiểm chuỗi hash</span>}
              {!!result.total && !checking && (warning || (!chain && result.total > AUTO_VERIFY_MAX)) &&
                <button type="button" className="btn ghost sm" onClick={verify}>Kiểm tra chuỗi hash</button>}
            </span>
          )} />}
      </section>
    </div>
    {archiving && <ArchiveModal onClose={() => setArchiving(false)} />}
  </>;
}

function ArchiveModal({ onClose }: { onClose: () => void }) {
  const { archive, previewArchive } = useAuditStore(useShallow((s) => ({ archive: s.archive, previewArchive: s.previewArchive })));
  const [months, setMonths] = useState<ActivityArchivePreview['months']>(24);

  const [pending, setPending] = useState<ActivityArchivePreview | null>(null);
  const [file, setFile] = useState<File | null>(null);

  async function submit() {
    const preview = await previewArchive(months);
    if (!preview.ok) { await errorDialog(preview.error.message, { title: 'Chưa lưu trữ được nhật ký' }); return; }
    if (!preview.data.removedCount) {
      await infoDialog('Không có dòng nhật ký nào cũ hơn mốc đã chọn.');
      onClose();
      return;
    }
    const firstConfirm = await confirmDialog(
      `Xuất CSV rồi gỡ ${preview.data.removedCount} dòng nhật ký cũ hơn ${months} tháng? Mốc ${formatAuditDateTimeVN(preview.data.cutoffIso)}. Còn lại ${preview.data.retainedCount} dòng trong hệ thống. File CSV giữ nguyên PrevHash/Hash để nối tiếp và kiểm chứng chuỗi còn lại.`,
      { title: 'Lưu trữ nhật ký cũ', confirmLabel: 'Lưu trữ', cancelLabel: 'Huỷ', danger: true },
    );
    if (!firstConfirm) return;
    const ok = await reauthDialog({ message: 'Lưu trữ (xoá) nhật ký cũ là thao tác không thể hoàn tác — xác thực lại mật khẩu.' });
    if (!ok) return;
    // CSV là đúng đoạn sẽ bị gỡ, gồm PrevHash/Hash. Nếu bước tải gây lỗi thì
    // luồng dừng trước khi gọi archive(), nên không thể xoá mà mất bản lưu.
    try {
      downloadCsv(preview.data.csv, `Lưu trữ nhật ký - ${formatAuditDateTimeVN(preview.data.cutoffIso).replace(/[^0-9]+/g, '-')}.csv`);
    } catch {
      await errorDialog('Không tạo được file CSV lưu trữ. Nhật ký chưa bị thay đổi.', { title: 'Chưa tạo được tệp lưu trữ' });
      return;
    }
    setPending(preview.data);
  }

  async function verifyAndArchive() {
    if (!pending || !file) return;
    try {
      if (!await matchesArchivedCsv(file, pending.csv)) {
        await errorDialog('Tệp đã chọn không khớp với nhật ký vừa xuất. Hãy chọn bản CSV gốc chưa chỉnh sửa.', { title: 'Đã giữ nguyên nhật ký' });
        return;
      }
    } catch {
      await errorDialog('Không đọc được tệp đã chọn. Vui lòng kiểm tra lại tệp.', { title: 'Đã giữ nguyên nhật ký' });
      return;
    }
    const result = await archive(pending.months, pending.previewId);
    if (!result.ok) {
      setPending(null);
      setFile(null);
      await errorDialog(result.error.message, { title: 'Chưa lưu trữ được nhật ký' });
      return;
    }
    showToast(result.data.removedCount > 0 ? `Đã lưu trữ ${result.data.removedCount} dòng cũ hơn ${months} tháng.` : 'Không có dòng nào cũ hơn mốc đã chọn.');
    onClose();
  }

  return (
    <Modal title="Lưu trữ nhật ký cũ" onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Huỷ</button>{pending
        ? <AsyncButton className="btn danger" disabled={!file} onClick={verifyAndArchive}>Đối chiếu và gỡ {pending.removedCount} dòng</AsyncButton>
        : <AsyncButton className="btn teal" onClick={submit}>Xuất CSV</AsyncButton>}</>}>
      {pending ? <>
        <p className="audit-archive-copy">Chọn lại tệp CSV vừa tải. Chỉ khi nội dung khớp hoàn toàn, hệ thống mới gỡ {pending.removedCount} dòng trước {formatAuditDateTimeVN(pending.cutoffIso)}. Thao tác này không thể hoàn tác.</p>
        <div className="field">
          <label htmlFor="audit-archive-file">Tệp CSV đã lưu</label>
          <input id="audit-archive-file" type="file" accept=".csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </div>
      </> : <>
      <p className="audit-archive-copy">Xuất CSV kèm PrevHash/Hash để đối chiếu chuỗi. Nhật ký được giữ nguyên cho đến khi bạn xác thực và đối chiếu tệp đã lưu.</p>
      <div className="field">
        <label htmlFor="audit-archive-months">Giữ lại dữ liệu trong</label>
        <select id="audit-archive-months" value={months} onChange={(e) => setMonths(Number(e.target.value) as ActivityArchivePreview['months'])}>
          <option value="12">12 tháng gần nhất</option><option value="24">24 tháng gần nhất</option><option value="36">36 tháng gần nhất</option>
        </select>
      </div>
      </>}
    </Modal>
  );
}

