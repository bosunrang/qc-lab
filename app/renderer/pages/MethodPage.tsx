import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { MethodPolicy, MethodStatus, MethodSummary } from '../../shared/qc-api';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { PageHeader } from '../components/PageHeader';
import { canWrite } from '../lib/permissions';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import { useAuthStore } from '../store/auth-store';
import { MethodStudy } from './method/MethodStudy';
import { methodDay, MethodPanel, methodStatus, MethodStatusTag } from './method/method-ui';

type MethodList = Awaited<ReturnType<typeof window.qcApi.listMethodStudies>>;
const emptyList: MethodList = { studies: [], candidates: [], policy: { approvePlan: false, independentSigner: false } };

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
  const [testId, setTestId] = useState('');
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
  useStoreInvalidation(['method_studies', 'tests', 'instruments'], undefined, () => { void refresh(); });

  const open = (next: string) => setParams(next ? { id: next } : {});
  const begin = () => {
    setTestId(data.candidates.length === 1 ? data.candidates[0].id : '');
    setError('');
    setCreate(true);
  };
  async function createStudy() {
    if (!testId || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await window.qcApi.saveMethodStudy({ action: 'create', testId });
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
  const studies = data.studies.filter((study) =>
    (!status || study.status === status) && (!machine || study.instrument_id === machine)
    && (!year || study.created_at.startsWith(year)) && (!owner || study.owner_name === owner)
    && (!searchText || [study.study_code, study.test_name, study.instrument_name].join(' ').toLocaleLowerCase('vi').includes(searchText)));
  const machines = new Map(data.studies.map((study) => [study.instrument_id, study.instrument_name]));
  const years = [...new Set(data.studies.map((study) => study.created_at.slice(0, 4)))];
  const owners = [...new Set(data.studies.map((study) => study.owner_name))];
  const newer = (study: MethodSummary) => data.studies.some((entry) => entry.study_code === study.study_code && entry.revision > study.revision);

  return <div className="method-page">
    <PageHeader title="Xác minh & thẩm định" subtitle="Xác minh độ chụm và độ chệch theo EP15 trên từng máy" />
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
          <div className="method-filters">
            <label className="field"><span>Tìm hồ sơ</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm mã hồ sơ, xét nghiệm, máy…" /></label>
            <label className="field"><span>Máy xét nghiệm</span><select value={machine} onChange={(e) => setMachine(e.target.value)}><option value="">Tất cả máy</option>
              {[...machines].map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label className="field"><span>Năm</span><select value={year} onChange={(e) => setYear(e.target.value)}><option value="">Tất cả năm</option>
              {years.map((value) => <option key={value}>{value}</option>)}</select></label>
            <label className="field"><span>Người lập</span><select value={owner} onChange={(e) => setOwner(e.target.value)}><option value="">Tất cả</option>
              {owners.map((value) => <option key={value}>{value}</option>)}</select></label>
            <label className="field"><span>Trạng thái</span><select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}><option value="">Tất cả trạng thái</option>
              {Object.entries(methodStatus).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          </div>
          {loading ? <p role="status" className="hint">Đang tải hồ sơ…</p> : studies.length ? <div className="method-table">
            <table className="method-centered"><thead><tr><th>Hồ sơ</th><th>Xét nghiệm · máy</th><th>Người lập</th><th>Phiên hợp lệ</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
              <tbody>{studies.map((study) => <tr key={study.id}>
                <td><b>{study.study_code}</b><div className="hint">Phiên bản {study.revision} · {methodDay(study.created_at)}</div></td>
                <td><b>{study.test_name}</b><div className="hint">{study.instrument_name}</div></td>
                <td>{study.owner_name}</td><td>{study.valid_runs}/5</td><td><MethodStatusTag status={study.status} /></td>
                <td><button type="button" className="btn ghost sm" aria-label={'Mở ' + study.study_code + ' phiên bản ' + study.revision} onClick={() => open(study.id)}>Mở hồ sơ</button></td>
              </tr>)}</tbody></table>
          </div> : <EmptyState size="compact" title={data.studies.length ? 'Không có hồ sơ phù hợp' : 'Chưa có hồ sơ EP15'} />}
        </>}
      </MethodPanel>}
    {create && <Modal title="Lập hồ sơ xác minh EP15" onClose={() => setCreate(false)} busy={busy} footer={<>
      <button type="button" className="btn ghost" disabled={busy} onClick={() => setCreate(false)}>Huỷ</button>
      <button type="button" className="btn teal" disabled={busy || !testId} onClick={() => void createStudy()}>Lập hồ sơ</button>
    </>}>
      {data.candidates.length ? <>
        <label className="field"><span>Xét nghiệm · máy</span><select value={testId} onChange={(e) => setTestId(e.target.value)}>
          <option value="">Chọn xét nghiệm trên một máy</option>
          {data.candidates.map((test) => <option value={test.id} key={test.id}>{test.test_name} · {test.instrument_name}{test.unit && ' (' + test.unit + ')'}</option>)}
        </select></label>
        <p className="hint">Thiết kế EP15-A3 gồm 5 ngày, 5 lần lặp mỗi ngày, ở 2 hoặc 3 mức nồng độ.</p>
      </> : <p className="hint">Cần cấu hình xét nghiệm trên một máy đang hoạt động.</p>}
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
