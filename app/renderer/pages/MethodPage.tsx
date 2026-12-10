import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { MethodPolicy, MethodStatus, MethodSummary } from '../../shared/qc-api';
import { EP15_RUNS } from '../../main/domain/ep15';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { PageHeader } from '../components/PageHeader';
import { SearchSelect } from '../components/SearchSelect';
import { canWrite } from '../lib/permissions';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import { useAuthStore } from '../store/auth-store';
import { MethodStudy } from './method/MethodStudy';
import { methodDay, MethodPanel, MethodStatusTag } from './method/method-ui';

type MethodList = Awaited<ReturnType<typeof window.qcApi.listMethodStudies>>;
const emptyList: MethodList = { studies: [], candidates: [], assays: [], instruments: [], policy: { approvePlan: false, independentSigner: false } };
const statusFilters: readonly [MethodStatus | '', string][] = [
  ['', 'Tất cả'], ['draft', 'Nháp'], ['collecting', 'Đang thực hiện'],
  ['review', 'Chờ duyệt'], ['signed', 'Đã ký'], ['cancelled', 'Đã huỷ'],
];

export function MethodPage() {
  const [params, setParams] = useSearchParams();
  const id = params.get('id') ?? '';
  const user = useAuthStore((state) => state.user);
  const writable = canWrite(user?.role ?? 'viewer');
  const approver = writable && (user?.role === 'admin' || (user?.capabilities.includes('method.approve') ?? false));
  const [data, setData] = useState<MethodList>(emptyList);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [create, setCreate] = useState(false);
  const [teaRefKey, setTeaRefKey] = useState('');
  const [instrumentId, setInstrumentId] = useState('');
  const [unit, setUnit] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<MethodStatus | ''>('');
  const [machine, setMachine] = useState('');
  const [year, setYear] = useState('');
  const [owner, setOwner] = useState('');
  const [search, setSearch] = useState('');
  const [policyDraft, setPolicyDraft] = useState<MethodPolicy | null>(null);
  const [policyError, setPolicyError] = useState('');

  const refresh = useCallback(async () => {
    try {
      setData(await window.qcApi.listMethodStudies());
      setLoadError('');
    } catch {
      setLoadError('Không tải được danh sách hồ sơ. Vui lòng thử lại.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useStoreInvalidation(['method_studies', 'tests', 'instruments', 'tea_refs'], undefined, () => { void refresh(); });

  const assayOptions = useMemo(() => data.assays.map((assay) => ({
    value: assay.tea_ref_key, label: assay.name, keywords: `${assay.section} ${assay.unit}`,
  })), [data.assays]);
  const canCreate = data.assays.some((assay) => assay.tea_ref_key === teaRefKey)
    && data.instruments.some((instrument) => instrument.id === instrumentId);

  const open = (next: string) => setParams(next ? { id: next } : {});
  const begin = () => {
    setTeaRefKey('');
    setInstrumentId(data.instruments.length === 1 ? data.instruments[0].id : '');
    setUnit('');
    setError('');
    setCreate(true);
  };
  async function createStudy() {
    if (!canCreate || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await window.qcApi.saveMethodStudy({ action: 'create', teaRefKey, instrumentId, unit });
      if (!result.ok) { setError(result.error.message); return; }
      setCreate(false);
      open(result.data.study.id);
      void refresh();
    } catch {
      setError('Không lập được hồ sơ. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  }

  async function savePolicy() {
    if (!policyDraft || busy) return;
    setBusy(true);
    setPolicyError('');
    try {
      const result = await window.qcApi.saveMethodPolicy({ policy: policyDraft });
      if (!result.ok) { setPolicyError(result.error.message); return; }
      setData((current) => ({ ...current, policy: result.data }));
      setPolicyDraft(null);
    } catch {
      setPolicyError('Không lưu được quy định. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  }

  const searchText = search.trim().toLocaleLowerCase('vi');
  // Bộ đếm giữ phạm vi tìm kiếm hiện tại, độc lập với tab trạng thái đang chọn.
  const scopedStudies = data.studies.filter((study) =>
    (!machine || study.instrument_id === machine)
    && (!year || study.created_at.startsWith(year)) && (!owner || study.owner_name === owner)
    && (!searchText || [study.study_code, study.test_name, study.instrument_name].join(' ').toLocaleLowerCase('vi').includes(searchText)));
  const studies = scopedStudies.filter((study) => !status || study.status === status);
  const machines = new Map(data.studies.map((study) => [study.instrument_id, study.instrument_name]));
  const years = [...new Set(data.studies.map((study) => study.created_at.slice(0, 4)))];
  const owners = [...new Set(data.studies.map((study) => study.owner_name))];
  const newer = (study: MethodSummary) => data.studies.some((entry) => entry.study_code === study.study_code && entry.revision > study.revision);

  return <div className="method-page">
    <PageHeader title="Thẩm định phương pháp" subtitle="Xác minh độ chụm và độ chệch theo EP15 trên từng máy" />
    {id ? <MethodStudy key={id} id={id} writable={writable} approver={approver} policy={data.policy} open={open} hasNewer={newer} />
      : <MethodPanel title="Hồ sơ xác minh phương pháp" tools={writable && <div className="method-toolbar">
          {approver && <button type="button" className="btn ghost" disabled={loading || Boolean(loadError)} onClick={() => {
            setPolicyError('');
            setPolicyDraft(data.policy);
          }}>Quy định SOP</button>}
          <button type="button" className="btn teal" disabled={loading || Boolean(loadError)} onClick={begin}>+ Lập hồ sơ EP15</button>
        </div>}>
        {loadError ? <div className="method-error" role="alert">
          <p>{loadError}</p><button type="button" className="btn ghost sm" onClick={() => void refresh()}>Tải lại</button>
        </div> : <>
          <div className="method-status-filters" role="group" aria-label="Lọc nhanh trạng thái hồ sơ">
            {statusFilters.map(([value, label]) => {
              const count = value ? scopedStudies.filter((study) => study.status === value).length : scopedStudies.length;
              return <button type="button" key={value} className={status === value ? 'on' : ''}
                aria-label={label} aria-description={loading ? 'Đang tải hồ sơ' : count + ' hồ sơ theo bộ lọc hiện tại'}
                aria-pressed={status === value} disabled={loading} onClick={() => setStatus(value)}>
                {label}<span className="count">{loading ? '—' : count}</span>
              </button>;
            })}
          </div>
          <div className="method-filters">
            <label className="field"><span>Tìm hồ sơ</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm mã hồ sơ, xét nghiệm, máy…" /></label>
            <label className="field"><span>Máy xét nghiệm</span><select value={machine} onChange={(e) => setMachine(e.target.value)}><option value="">Tất cả máy</option>
              {[...machines].map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label className="field"><span>Năm</span><select value={year} onChange={(e) => setYear(e.target.value)}><option value="">Tất cả năm</option>
              {years.map((value) => <option key={value}>{value}</option>)}</select></label>
            <label className="field"><span>Người lập</span><select value={owner} onChange={(e) => setOwner(e.target.value)}><option value="">Tất cả</option>
              {owners.map((value) => <option key={value}>{value}</option>)}</select></label>
          </div>
          {loading ? <p role="status" className="hint">Đang tải hồ sơ…</p> : studies.length ? <div className="method-table">
            <table className="method-centered"><thead><tr><th>Hồ sơ</th><th>Xét nghiệm · máy</th><th>Người lập</th><th>Phiên hợp lệ</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
              <tbody>{studies.map((study) => <tr key={study.id}>
                <td><b>{study.study_code}</b><div className="hint">Phiên bản {study.revision} · {methodDay(study.created_at)}</div></td>
                <td><b>{study.test_name}</b><div className="hint">{study.instrument_name}</div></td>
                <td>{study.owner_name}</td><td><div className="method-run-progress">
                  <progress max={EP15_RUNS} value={study.valid_runs}
                    aria-label={'Số phiên hợp lệ của ' + study.study_code + ' phiên bản ' + study.revision}
                    aria-valuetext={study.valid_runs + ' trên ' + EP15_RUNS + ' phiên hợp lệ'} />
                  <span>{study.valid_runs}/{EP15_RUNS}</span>
                </div></td><td><MethodStatusTag status={study.status} /></td>
                <td><button type="button" className="btn ghost sm" aria-label={'Mở ' + study.study_code + ' phiên bản ' + study.revision} onClick={() => open(study.id)}>Mở hồ sơ</button></td>
              </tr>)}</tbody></table>
          </div> : <EmptyState size="compact" title={data.studies.length ? 'Không có hồ sơ phù hợp' : 'Chưa có hồ sơ EP15'} />}
        </>}
      </MethodPanel>}
    {create && <Modal title="Lập hồ sơ xác minh EP15" onClose={() => setCreate(false)} busy={busy} footer={<>
      <button type="button" className="btn ghost" disabled={busy} onClick={() => setCreate(false)}>Huỷ</button>
      <button type="button" className="btn teal" disabled={busy || !canCreate} onClick={() => void createStudy()}>Lập hồ sơ</button>
    </>}>
      {data.instruments.length ? <>
        <div className="field" inert={busy}>
          <label htmlFor="ep15-assay">Xét nghiệm</label>
          <SearchSelect id="ep15-assay" ariaLabel="Xét nghiệm" placeholder="Tìm tên hoặc viết tắt xét nghiệm…" withinDialog
            options={assayOptions} value={teaRefKey} onChange={(key) => {
              if (key !== teaRefKey) setUnit(data.assays.find((assay) => assay.tea_ref_key === key)?.unit ?? '');
              setTeaRefKey(key);
            }} />
        </div>
        <div className="method-fields method-create-fields">
          <label className="field"><span>Máy xét nghiệm</span><select value={instrumentId} disabled={busy} onChange={(event) => setInstrumentId(event.target.value)}>
            <option value="">Chọn máy xét nghiệm</option>
            {data.instruments.map((machine) => <option value={machine.id} key={machine.id}>{machine.name}</option>)}
          </select></label>
          <label className="field"><span>Đơn vị</span><input value={unit} disabled={busy || !teaRefKey} maxLength={40} onChange={(event) => setUnit(event.target.value)} /></label>
        </div>
      </> : <p className="hint">Cần có máy xét nghiệm đang hoạt động trong Cấu hình chung.</p>}
      {error && <p className="method-error" role="alert">{error}</p>}
    </Modal>}
    {policyDraft && <Modal title="Quy định SOP xác minh phương pháp" onClose={() => setPolicyDraft(null)} busy={busy} footer={<>
      <button type="button" className="btn ghost" disabled={busy} onClick={() => setPolicyDraft(null)}>Đóng</button>
      <button type="button" className="btn teal" disabled={busy} onClick={() => void savePolicy()}>Lưu quy định</button>
    </>}>
      <label className="method-check"><input type="checkbox" checked={policyDraft.approvePlan} disabled={busy}
        onChange={(event) => setPolicyDraft({ ...policyDraft, approvePlan: event.target.checked })} />
        Người có quyền duyệt chốt kế hoạch
      </label>
      <label className="method-check"><input type="checkbox" checked={policyDraft.independentSigner} disabled={busy}
        onChange={(event) => setPolicyDraft({ ...policyDraft, independentSigner: event.target.checked })} />
        Người ký độc lập với người lập và người nhập số đo
      </label>
      {policyError && <p className="method-error" role="alert">{policyError}</p>}
    </Modal>}
  </div>;
}
