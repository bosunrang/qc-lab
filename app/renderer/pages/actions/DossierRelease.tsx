import { discardDossierForm, useDossierDraft } from '../../lib/dossier-drafts';
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { useFormError } from '../../lib/useFormError';
import { useManageStore } from '../../store/manage-store';
import { useNceStore } from '../../store/nce-store';
import { confirmDialog, reasonDialog } from '../../state/dialog-store';
import { ChevronDownIcon, InfoIcon } from '../../components/BtnIcons';
import { localMinute, verifyRepairLog } from '../../../main/domain/nce/repair-log';
import type { NceReleasePreview } from '../../../shared/qc-api';
import { canAssignTests, nceRerunChoices, nceRunLabel, type NceRunChoice } from '../../../main/domain/nce/presentation';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { type SectionProps } from './useDossierEditor';
import { AffectedTests, dateText, Facts, Field, runPoints, Section, SnapshotTable, timeText } from './shared';
import { NewLotEvidence } from './NewLotEvidence';
import { decisionPayload as payload, type TechnicalPayload } from './decision-data';
import { ReleasePrerequisites, ReleasePreview } from './ReleasePreview';
import { stageForMissing } from './workflow';

interface ReleasePayload { exemptionBasis?: string; newLotSop?: string; reason: string; notApplicable: boolean; rerun: { date: string; runId: string } | null; lotChangeNote: string; cutReason?: string; missingLevelReason?: string; verificationWarnings?: { code: string; message: string }[] }

/** Đếm số lần chạy theo từng lý do bị loại khỏi danh sách rerun. */
function reasonCounts(choices: readonly { exclusionReasons: string[] }[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const choice of choices) for (const reason of choice.exclusionReasons) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  return [...counts];
}

function useRerunOptions(testId: string | null, failures: { date: string; runId: string }[], notBefore: string, enabled: boolean) {
  const [choices, setChoices] = useState<NceRunChoice[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((value) => value + 1);
  useStoreInvalidation(['qc_points', 'tests', 'test_levels', 'qc_lots', 'lot_groups', 'lot_transitions', 'instruments', 'qc_panels', 'qc_panel_tests', 'nce_records', 'nce_cuts', 'period_locks', 'app_meta'], testId ?? undefined, refresh);
  useEffect(() => {
    if (!enabled || !testId) { setError(''); setChoices([]); setLoading(false); return; }
    let alive = true;
    setLoading(true); setError('');
    void (async () => {
      try {
        const levels = (await window.qcApi.listTestLevels(testId)).filter((level) => level.operational);
        const points = (await Promise.all(levels.map((level) => window.qcApi.queryPoints(testId, level.level)))).flat();
        if (alive) setChoices(nceRerunChoices(points, failures, notBefore));
      } catch (error) {
        if (alive) { setChoices([]); setError(error instanceof Error ? error.message : 'Không tải được lần chạy QC.'); }
      } finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [enabled, testId, failures, notBefore, revision]);
  return { choices, loading, error, refresh, revision };
}

export function ReleaseSection(props: SectionProps & {
  onReady: (ready: boolean) => void;
  onMissing: (item: SectionProps['dossier']['missing'][number]) => void;
}) {
  const { record, runs, decisions, can } = props.dossier;
  const update = useNceStore(s => s.update);
  const tests = useManageStore(s => s.tests);
  const instruments = useManageStore(s => s.instruments);
  const [assignIds, setAssignIds] = useState<string[]>([]);
  const [assignMachine, setAssignMachine] = useState('');
  const { release, previewRelease, attachRun } = useNceStore(useShallow((s) => ({ release: s.release, previewRelease: s.previewRelease, attachRun: s.attachRun })));
  const { trigger_additions: additions, rerun_review: review, rerun_confirmation: confirmed } = props.dossier;
  const decision = decisions.filter((d) => d.type === 'release').at(-1);
  const technical = decisions.filter(d => d.type === 'technical_assessment').at(-1);
  const assessment = technical && payload<TechnicalPayload>(technical);
  const newLotId = assessment?.metricMode === 'new_lot' ? technical?.id : undefined;
  const [confirmedNewLot, setConfirmedNewLot] = useState('');
  const activeRerun = decision ? payload<ReleasePayload>(decision).rerun : null;
  const rerunRun = runs.find((r) => r.role === 'rerun' && r.date === activeRerun?.date && r.run_id === activeRerun.runId);
  const { suspended_after: suspendedAfter } = props.dossier;
  const failures = useMemo(() => {
    const failed = runs.filter(r => r.role !== 'rerun').map(r => ({ date: r.date, runId: r.run_id }));
    if (suspendedAfter) failed.push(suspendedAfter);
    return failed;
  }, [runs, suspendedAfter]);
  const open = record.status === 'open';
  const candidates = useRerunOptions(record.test_id, failures, record.detected_at, open && can.release);
  const options = candidates.choices.filter((o) => !o.exclusionReasons.length);
  const excluded = candidates.choices.filter((o) => o.exclusionReasons.length);
  const [runKey, setRunKey] = useState('');
  const [seen, setSeen] = useState<{ runKey: string; key: string } | null>(null);
  const [preview, setPreview] = useState<NceReleasePreview | null>(null);
  // Căn cứ ngoại lệ chỉ áp dụng cho lần QC đã chọn. Giữ riêng từng bản nháp khi đối chiếu nhiều lần.
  const [notesByRun, setNotesByRun] = useState<Record<string, { lotChangeNote?: string; missingLevelReason?: string }>>({});
  const { lotChangeNote = '', missingLevelReason = '' } = notesByRun[runKey] ?? {};
  function editRunNote(field: 'lotChangeNote' | 'missingLevelReason', value: string) {
    releaseError.clear();
    setDraftVersion(v => v ?? record.row_version);
    setNotesByRun(previous => ({ ...previous, [runKey]: { ...previous[runKey], [field]: value } }));
  }
  const [reason, setReason] = useState('');
  const [notApplicable, setNotApplicable] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [draftVersion, setDraftVersion] = useState<number | null>(null);
  const equipment = props.dossier.instrument_review;
  const scopeMachine = equipment?.scope.instrument_id || assignMachine;
  const [confirmedEquipment, setConfirmedEquipment] = useState('');
  const [exemptionBasis, setExemptionBasis] = useState('');
  const [completedAt, setCompletedAt] = useState('');
  const [times, setTimes] = useState<Record<string, string>>({});
  const needsLog = record.source === 'instrument' && !!equipment?.checks.length;
  const timeKey = (id: string) => equipment?.fingerprint + ':' + id;
  const repairLog = needsLog && equipment ? verifyRepairLog({
    completed_at: completedAt, runs: equipment.checks.map(item => ({ test_id: item.test_id, time: times[timeKey(item.test_id)] })),
  }, equipment.checks, record.detected_at, localMinute()) : undefined;
  const exempt = equipment ? !equipment.checks.length && !props.dossier.missing.some(m => m.code === 'instrument-scope') : record.source === 'eqa' && !runKey;
  const equipmentReady = !equipment || (!!equipment.fingerprint && confirmedEquipment === equipment.fingerprint);
  const modified = !!(completedAt || exemptionBasis || Object.keys(times).length || runKey || reason || notApplicable || confirmedNewLot || confirmedEquipment)
    || Object.values(notesByRun).some(note => note.lotChangeNote || note.missingLevelReason);
  useEffect(() => { if (!modified) setDraftVersion(null); }, [modified]);
  useDossierDraft(open && modified, 'release');
  const releaseError = useFormError({ 'missing-rerun': 'relRun', 'invalid-rerun': 'relRun', 'missing-reason': 'relReason', 'rerun-lot-change': 'relLot', 'missing-level-reason': 'relLevels' });
  const missingLevels = !!preview?.warnings.some(w => w.code === 'rerun-operational-levels');
  const chosen = options.find((o) => o.key === runKey) ?? null;
  const iqc = record.source === 'iqc';
  const [showScope, setShowScope] = useState(false);
  const prerequisites = props.dossier.missing.filter((item) => item.code !== 'missing-rerun');
  const localIssues = prerequisites.filter(item => stageForMissing(item, record.source === 'eqa') === 'release');
  const chosenDate = chosen?.date, chosenRunId = chosen?.runId;

  // Tính lại preview khi QC đổi hoặc giải thích đổi lô đổi; bỏ phản hồi cũ
  // nếu người dùng chuyển ứng viên trong lúc yêu cầu trước còn đang chạy.
  useEffect(() => {
    let alive = true;
    setPreviewError('');
    if (!open || !can.release || !chosenDate || chosenRunId === undefined || candidates.loading) { setPreview(null); setPreviewLoading(false); return; }
    setPreviewLoading(true);
    void previewRelease(record.id, { date: chosenDate, runId: chosenRunId }, lotChangeNote).then((result) => {
      if (!alive) return;
      setPreviewLoading(false);
      if (result.ok) {
        setSeen(previous => previous?.runKey === runKey ? previous : { runKey, key: result.data.evidence_key });
        setPreview(result.data);
      } else { setPreview(null); setPreviewError(result.error.message); }
    }).catch((error) => { if (alive) { setPreview(null); setPreviewLoading(false); setPreviewError(error instanceof Error ? error.message : 'Không đánh giá được lần QC.'); } });
    return () => { alive = false; };
  }, [record.id, record.row_version, open, can.release, chosenDate, chosenRunId, lotChangeNote, candidates.loading, candidates.revision, previewRelease, runKey]);

  const otherDrafts = props.dirtySteps.some(step => step !== 'release');
  const stale = modified && draftVersion !== null && props.versionFor(draftVersion) !== record.row_version;
  const evidenceChanged = !!preview && seen?.runKey === runKey && seen.key !== preview.evidence_key;
  const ready = !evidenceChanged && open && can.release && equipmentReady && repairLog !== null && (!exempt || exemptionBasis.trim().length >= 10) && !otherDrafts && !stale && !candidates.loading && !previewLoading && !prerequisites.length
    && (!newLotId || confirmedNewLot === newLotId) && (!missingLevels || missingLevelReason.trim().length >= 10)
    && reason.trim().length >= (iqc ? 5 : 10) && (!iqc || !!chosen) && (!runKey || !!chosen)
    && (!chosen || (preview?.ok === true && !!preview.evidence_key && !preview.impact_problems.length));
  const { onReady } = props;
  useLayoutEffect(() => { onReady(ready); }, [ready, onReady]);
  function discard() {
    setCompletedAt(''); setTimes({}); setExemptionBasis(''); setRunKey(''); setNotesByRun({}); setReason(''); setNotApplicable(false); setConfirmedEquipment(''); setConfirmedNewLot('');
    setDraftVersion(null); setPreview(null); setSeen(null); releaseError.clear();
  }
  async function submit() {
    if (!ready) return;
    const target = chosen ? `Từ lần chạy ${chosen.label}, luật Westgard nhiều lần chạy và CUSUM bắt đầu chuỗi mới; ` : '';
    let cutReason = '';
    if (iqc && preview?.cut_fingerprint) {
      const basis = await reasonDialog({ title: 'Đối chiếu vi phạm trước khi cho hoạt động trở lại',
        message: `${target}các vi phạm đã nêu sẽ đổi kết luận. Ghi cách xử lý và căn cứ chấp nhận thay đổi. Hồ sơ không thể huỷ sau khi xác nhận.`,
        label: 'Căn cứ đối chiếu các lần QC', minLength: 10, confirmLabel: 'Cho phép hoạt động trở lại' });
      if (!basis) return;
      cutReason = basis;
    } else if (!(await confirmDialog(`${target}hồ sơ sẽ không huỷ được nữa. Cho phép hoạt động trở lại?`, { title: 'Cho phép hoạt động trở lại', confirmLabel: 'Cho phép', cancelAsBack: true }))) return;
    if (await props.run((base) => release({ ...base, expectedVersion: props.versionFor(draftVersion ?? record.row_version), release: { reason, repairLog: repairLog ?? undefined, exemptionBasis, rerun: chosen ? { date: chosen.date, runId: chosen.runId } : null, lotChangeNote, notApplicable: !chosen && notApplicable, evidenceKey: preview?.evidence_key, confirmCut: preview?.cut_fingerprint, cutReason, missingLevelReason: missingLevels ? missingLevelReason : undefined, confirmNewLotId: newLotId ? confirmedNewLot : undefined, confirmInstrument: equipment ? confirmedEquipment : undefined } }), { handleValidationError: error => {
      if (error.code === 'rerun-preview-changed') candidates.refresh();
      return releaseError.handle(error);
    } })) discard();
  }

  async function addEvidence() {
    if (!additions || !await confirmDialog('Bổ sung các điểm này vào lần khởi đầu và đánh giá lại kỹ thuật, ảnh hưởng bệnh nhân?', { title: 'Bổ sung bằng chứng QC', confirmLabel: 'Bổ sung' })) return;
    await props.run(base => attachRun({ ...base, expectedVersion: record.row_version, run: additions.run, confirmTrigger: additions.fingerprint }));
  }
  async function confirmEvidence() {
    if (!review?.can_confirm) return;
    const basis = await reasonDialog({ title: 'Xác nhận lại bằng chứng QC', label: 'Căn cứ xác nhận', minLength: 10, confirmLabel: 'Xác nhận',
      message: 'Chỉ xác nhận khi đã đối chiếu các điểm QC còn hiệu lực với SOP và quyết định cho hoạt động trở lại vẫn phù hợp. Bản đã ký vẫn được lưu.' });
    if (basis) await props.run(base => release({ ...base, expectedVersion: record.row_version, release: { reason: basis, confirmEvidence: review.fingerprint } }));
  }
  const additionPanel = additions && <div className="nce-release-verification">
    <h3>Điểm nhập thêm vào lần khởi đầu · {nceRunLabel(additions.run)}</h3>
    <SnapshotTable points={additions.points} />
    {can.edit && <button type="button" className="btn" disabled={props.busy || otherDrafts} onClick={addEvidence}>Bổ sung vào hồ sơ</button>}
  </div>;

  const equipmentText = equipment?.checks.length ? 'Đã đối chiếu QC sau xử lý của tất cả xét nghiệm trên' : 'Sự cố không ảnh hưởng phép đo. Ghi căn cứ miễn xác minh QC trong quyết định.';
  const equipmentPanel = equipment && <div className="nce-release-verification">
    <h3>Phạm vi xác minh · {equipment.scope.instrument_name || 'Không gắn máy'}{equipment.scope.lot_no && ` · Lô ${equipment.scope.lot_no}`}</h3>
    {canAssignTests(record) && can.edit && <div className="nce-form-grid">
      {record.source === 'eqa' ? <Field label="Bổ sung xét nghiệm ngoại kiểm" htmlFor="relEqaTest">
        <select id="relEqaTest" value={assignIds[0] ?? ''} onChange={event => setAssignIds(event.target.value ? [event.target.value] : [])}>
          <option value="">— Chọn xét nghiệm —</option>
          {tests.map(test => <option key={test.id} value={test.id}>{test.name} · {instruments.find(m => m.id === test.instrument_id)?.name}</option>)}
        </select>
      </Field> : <>
        {!equipment.scope.instrument_id && <Field label="Máy xét nghiệm" htmlFor="relScopeMachine" wide>
          <select id="relScopeMachine" value={assignMachine} onChange={event => { setAssignMachine(event.target.value); setAssignIds([]); }}>
            <option value="">— Chọn máy —</option>
            {instruments.map(machine => <option key={machine.id} value={machine.id}>{machine.name}</option>)}
          </select>
        </Field>}
        {scopeMachine && <div className="nce-field-wide"><AffectedTests tests={tests.filter(test => test.instrument_id === scopeMachine)} selected={assignIds} onChange={setAssignIds} /></div>}
      </>}
      <div><button type="button" className="btn" disabled={!assignIds.length || props.busy || otherDrafts || modified} onClick={async () => {
        if (await confirmDialog('Sau khi gắn xét nghiệm cần rà soát lại ảnh hưởng bệnh nhân. Không thể thay đổi xét nghiệm đã gắn.', { title: 'Gắn xét nghiệm', confirmLabel: 'Gắn xét nghiệm' })) {
          await props.run(base => update({ ...base, expectedVersion: record.row_version, patch: {}, assignTestIds: assignIds }));
        }
      }}>Gắn xét nghiệm</button></div>
    </div>}
    {equipment.checks.map(item => <p key={item.test_id}>
      <strong>{item.test_name}</strong> · {item.run && nceRunLabel(item.run)} {item.levels.map(l => 'M' + l).join(', ')}
      {item.issue && <span className="nce-note"> {item.issue}</span>}
    </p>)}
    {needsLog && ((open && can.release) || equipment.can_confirm) && !!equipment.fingerprint && <>
      <div className="nce-form-grid">
        <Field label="Hoàn tất sửa máy theo nhật ký" htmlFor="repairAt" required>
          <input id="repairAt" type="datetime-local" min={record.detected_at + 'T00:00'} max={localMinute()} value={completedAt}
            onChange={e => { setDraftVersion(v => v ?? record.row_version); setCompletedAt(e.target.value); setTimes({}); setConfirmedEquipment(''); }} />
        </Field>
        {equipment.checks.filter(c => c.run?.date === completedAt.slice(0, 10)).map((item, index) =>
          <Field key={item.test_id} label={`Giờ QC · ${item.test_name}`} htmlFor={'repairRun' + index} required>
            <input type="time" id={'repairRun' + index} value={times[timeKey(item.test_id)] ?? ''}
              onChange={e => { setTimes({ ...times, [timeKey(item.test_id)]: e.target.value }); setConfirmedEquipment(''); }} />
          </Field>)}
      </div>
      {completedAt && !repairLog && <p className="nce-editor-warning">Kiểm tra nhật ký. QC phải chạy sau khi sửa xong, không ở tương lai.</p>}
    </>}
    {!open && equipment.repair_log && <p>Hoàn tất sửa máy · {dateText(equipment.repair_log.completed_at.slice(0, 10))} {equipment.repair_log.completed_at.slice(11)}
      {equipment.repair_log.runs.map(r => <span key={r.test_id}> · QC {equipment.checks.find(c => c.test_id === r.test_id)?.test_name} {r.time}</span>)}</p>}
    {open && can.release && !!equipment.fingerprint && <label className="nce-check">
      <input id="relEquipment" type="checkbox" disabled={repairLog === null} checked={equipmentReady} onChange={event => {
        setDraftVersion(v => v ?? record.row_version);
        setConfirmedEquipment(event.target.checked ? equipment.fingerprint : '');
      }} />{equipmentText}
    </label>}
    {!open && equipment.confirmed && <p className="nce-note">{equipment.checks.length ? 'Đã xác minh QC' : 'Đã xác nhận không ảnh hưởng phép đo'} · {equipment.confirmed_by} · {timeText(equipment.confirmed_at ?? '')} · {equipment.reason}</p>}
    {!open && !equipment.confirmed && <p className="nce-note">Chưa có xác nhận hợp lệ cho phạm vi này.</p>}
    {equipment.can_confirm && <button className="btn sm" type="button" disabled={props.busy || otherDrafts || repairLog === null} onClick={async () => {
      const basis = await reasonDialog({ title: 'Xác nhận lại phạm vi QC', message: equipmentText, label: 'Căn cứ xác nhận', minLength: 10, confirmLabel: 'Xác nhận' });
      if (basis && await props.run(base => release({ ...base, expectedVersion: record.row_version, release: { reason: basis, repairLog: repairLog ?? undefined, confirmInstrument: equipment.fingerprint } }))) discard();
    }}>Xác nhận lại phạm vi</button>}
  </div>;
  if (decision && !open) {
    const p = payload<ReleasePayload>(decision);
    return (
      <Section title="Cho phép hoạt động trở lại" actions={<span className="tag ok">Đã cho phép</span>}>
        <div className="nce-release-record">
          <div className="nce-release-record-main">
            <div className="nce-release-record-head">
              <p className="nce-eyebrow">Quyết định đã ghi</p>
              <h3>Đã cho phép hoạt động trở lại</h3>
              <p>{decision.actor_name} · {timeText(decision.decided_at)}</p>
            </div>
            <div className="nce-release-record-field"><p className="nce-eyebrow">Căn cứ</p><p>{p.reason || 'Chưa ghi nhận căn cứ.'}</p></div>
            <div className="nce-release-record-field">
              <p className="nce-eyebrow">Lần chạy lại để xác minh</p>
              <p>{p.rerun ? <>{nceRunLabel(p.rerun)}<span className="nce-release-record-support">Mốc bắt đầu lại chuỗi Westgard/CUSUM</span></> : equipment?.checks.length ? 'Theo từng xét nghiệm' : p.notApplicable ? 'Không phải dừng dịch vụ' : 'Không dùng lần chạy QC'}</p>
            </div>
            {p.lotChangeNote && <div className="nce-release-record-field nce-release-lot-note"><p className="nce-eyebrow">Giải thích đổi lô</p><p>{p.lotChangeNote}</p></div>}
          </div>
          {props.dossier.missing.some(item => item.code.startsWith('recheck-')) && <div className="alert warn" role="alert">Bằng chứng đã lưu tại thời điểm quyết định. Dữ liệu QC hiện tại cần kiểm tra lại.<ul className="nce-list">{props.dossier.missing.filter(item => item.code.startsWith('recheck-')).map(item => <li key={item.message}>{item.message}</li>)}</ul></div>}
          {p.exemptionBasis && <p>Miễn xác minh QC · {p.exemptionBasis}</p>}
          {equipmentPanel}
          {additionPanel}
          {review && <div className="nce-release-verification">
            <h3>Dữ liệu QC hiện tại</h3>
            <SnapshotTable points={review.points} />
            {review.can_confirm && <button type="button" className="btn" disabled={props.busy || otherDrafts} onClick={confirmEvidence}>Xác nhận lại bằng chứng</button>}
          </div>}
          {confirmed && <div className="nce-release-evidence">
            <h3>Bằng chứng QC đã xác nhận lại</h3>
            <p>{confirmed.actor_name} · {timeText(confirmed.at)} · {confirmed.reason}</p>
            <SnapshotTable points={confirmed.points} />
            {rerunRun && <details><summary>Bằng chứng tại thời điểm cho hoạt động trở lại</summary><SnapshotTable points={runPoints(rerunRun)} /></details>}
          </div>}
          {rerunRun && !confirmed && (
            <div className="nce-release-evidence">
              <div><p className="nce-eyebrow">Bằng chứng QC xác minh</p><h3 title={rerunRun.run_id}>{nceRunLabel({ date: rerunRun.date, runId: rerunRun.run_id })}</h3></div>
              <div className="nce-release-evidence-table"><SnapshotTable points={runPoints(rerunRun)} /></div>
            </div>
          )}
        </div>
        {p.newLotSop && <p>Đã xác nhận đạt tiêu chí thay thế theo {p.newLotSop}.</p>}
        {!!p.verificationWarnings?.length && <div className="alert warn"><ul className="nce-list">{p.verificationWarnings.map((w) => <li key={w.code}>{w.message}</li>)}</ul></div>}
        {p.missingLevelReason && <p><strong>Căn cứ chấp nhận thiếu mức QC</strong> · {p.missingLevelReason}</p>}
        {p.cutReason && <p><strong>Căn cứ đối chiếu các lần QC</strong> · {p.cutReason}</p>}
      </Section>
    );
  }
  if (!open) {
    const cancelled = decisions.find(d => d.type === 'cancel');
    return <Section title="Cho phép hoạt động trở lại">
      <p className="nce-note">{record.status === 'cancelled' ? 'Hồ sơ đã huỷ trước khi có quyết định cho hoạt động trở lại.' : 'Hồ sơ chưa lưu quyết định cho hoạt động trở lại.'}</p>
      {cancelled && <Facts items={[[ 'Người huỷ', cancelled.actor_name ], ['Thời gian huỷ', timeText(cancelled.decided_at)], ['Lý do huỷ', payload<{ reason: string }>(cancelled).reason]]} />}
    </Section>;
  }
  return (
    <Section title="Cho phép hoạt động trở lại" group="release" actions={
      <button type="button" className="nce-release-help" aria-expanded={showScope} aria-controls="relScope" onClick={() => setShowScope(value => !value)}>
        <InfoIcon /> Phạm vi quyết định <ChevronDownIcon />
      </button>
    }>
      {showScope && <div id="relScope" className="nce-release-intro">
        {can.release && <strong className="nce-release-permission">Bạn có quyền quyết định cho hoạt động trở lại</strong>}
        <p>{record.source === 'eqa'
          ? 'Ngoại kiểm phản ánh lần chạy mẫu đã qua. Chỉ cho tiếp tục khi nội kiểm hiện tại đạt đủ các mức theo SOP. Ghi kết quả chạy lại mẫu lưu nếu còn.'
          : iqc ? 'QC sau xử lý phải đạt yêu cầu và đủ mức theo SOP. Lần QC được chọn sẽ bắt đầu chuỗi Westgard và CUSUM mới.'
          : 'Xem xét phạm vi sự cố. Nếu không phải dừng dịch vụ, chọn xác nhận bên dưới và ghi rõ lý do.'}</p>
        <p>Quyết định này không tự trả các kết quả đang giữ hoặc đóng hồ sơ CAPA.</p>
      </div>}
      {props.dossier.suspended_after && <div className="alert warn" role="alert">
        Đã tạm dừng sau kết luận kỹ thuật mới. Cần xác minh và đánh giá lại ảnh hưởng bệnh nhân, sau đó chọn lần QC mới sau {nceRunLabel(props.dossier.suspended_after)}. Mốc QC trước vẫn được lưu.
      </div>}
      {equipmentPanel}
      {additionPanel}
      {!can.release ? <p className="hint-inline">Bạn chưa được cấp quyền cho hoạt động trở lại. Chuyển hồ sơ cho người có thẩm quyền để xem xét.</p> : (
        <div className="nce-release-flow" ref={releaseError.rootRef}>
          <FormErrorMessage rootRef={releaseError.rootRef} error={releaseError.error} id={releaseError.errorId} />
          {record.test_id && (
            <div className="field nce-release-choice">
              <div className="nce-release-label">
                <label htmlFor="relRun">{iqc ? <>Lần chạy QC xác minh<span className="req" aria-hidden="true"> *</span></> : equipment ? `Mốc bắt đầu chuỗi mới cho ${record.test_name} (nếu cần)` : 'Lần chạy QC xác minh (nếu có)'}</label>
                <span className="nce-release-date">
                  <svg className="btn-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                    <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 10h18" />
                  </svg>
                  Phát hiện ngày {dateText(record.detected_at)}
                </span>
              </div>
              <div className="nce-release-selector">
                <select id="relRun" title={chosen?.runId} aria-required={iqc} disabled={candidates.loading} value={chosen ? runKey : ''} onChange={(e) => { releaseError.clear(); setDraftVersion((v) => v ?? record.row_version); setPreview(null); setNotApplicable(false); setRunKey(e.target.value); }}>
                  <option value="">{candidates.loading ? 'Đang tải các lần QC…' : options.length ? 'Chọn lần QC để đánh giá' : 'Chưa có lần QC phù hợp để chọn'}</option>
                  {options.map((o) => <option key={o.key} value={o.key} title={o.runId}>{o.label} · {o.levels.map((l) => `M${l}`).join(', ')}</option>)}
                </select>
                <button type="button" className="btn ghost nce-release-refresh" aria-label="Cập nhật lần chạy QC" title="Cập nhật lần chạy QC" disabled={candidates.loading} onClick={candidates.refresh}>
                  <svg className="btn-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M20 10a8 8 0 0 0-14-4L3 9m0-5v5h5m-4 5a8 8 0 0 0 14 4l3-3m0 5v-5h-5" />
                  </svg>
                </button>
              </div>
              {candidates.error && <div className="alert rej" role="alert">Không tải được danh sách QC: {candidates.error}</div>}
              {!candidates.loading && !candidates.error && !candidates.choices.length && <div className="alert info">Không tìm thấy điểm QC ở các mức đang vận hành của xét nghiệm này. Kiểm tra đúng xét nghiệm, mức và dữ liệu đã lưu.</div>}
            </div>
          )}
          {(chosen || previewLoading || previewError) && <div className="nce-release-verification" aria-busy={previewLoading}>
            {previewError && <div className="alert rej" role="alert">{previewError}</div>}
            {previewLoading && <p className="nce-release-helper" role="status">Đang đánh giá lại lần QC đã chọn…</p>}
            {evidenceChanged && !previewLoading && <div className="alert warn" role="alert">
              Bằng chứng của lần QC đã chọn đã thay đổi. Kiểm tra lại các mức và kết quả bên dưới.
              <button type="button" className="btn ghost sm" onClick={() => setSeen({ runKey, key: preview.evidence_key })}>Đã đối chiếu lại</button>
            </div>}
            {preview && !previewLoading && <ReleasePreview preview={preview} testId={record.test_id} trigger={iqc ? runs.find(r => r.role === 'trigger') : undefined} />}
          </div>}
          {/* Chỉ giải thích khi không còn lần nào chọn được, và gom theo lý do
              thay vì liệt kê từng lần chạy (danh sách sẽ dài dần theo thời gian). */}
          {!candidates.loading && !options.length && excluded.length > 0 && (
            <div className="alert info nce-rerun-excluded" role="status">
              <p>Chưa có lần QC phù hợp. {excluded.length} lần QC hiện có không dùng được vì:</p>
              <ul className="nce-list">{reasonCounts(excluded).map(([reason, count]) => <li key={reason}>{reason}: {count} lần</li>)}</ul>
              {excluded.some((o) => o.date < record.detected_at) && <p>Nếu nhập nhầm ngày phát hiện, đính chính có căn cứ ở bước Ghi nhận sự cố.{props.onIdentity && <button type="button" className="btn ghost sm" onClick={props.onIdentity}>Đến phần ghi nhận</button>}</p>}
            </div>
          )}
          {preview && preview.lot_changed_levels.length > 0 && (
            <Field label="Giải thích dùng lô QC khác lần chạy khởi đầu" htmlFor="relLot" required wide><input id="relLot" aria-required="true" value={lotChangeNote} onChange={e => editRunNote('lotChangeNote', e.target.value)} /></Field>
          )}
          {missingLevels && (
            <Field label="Căn cứ chấp nhận thiếu mức QC theo SOP" htmlFor="relLevels" required wide><input id="relLevels" aria-required="true" maxLength={2000} value={missingLevelReason} onChange={e => editRunNote('missingLevelReason', e.target.value)} /></Field>
          )}
          {exempt && <Field label="Căn cứ miễn xác minh QC và mã SOP" htmlFor="relExempt" required wide>
            <input id="relExempt" value={exemptionBasis} maxLength={2000} onChange={e => { setDraftVersion(v => v ?? record.row_version); setExemptionBasis(e.target.value); }} />
          </Field>}
          {!iqc && !chosen && !record.hold_results && (
            <label className="nce-check nce-field-wide"><input type="checkbox" checked={notApplicable} onChange={(e) => { setDraftVersion(v => v ?? record.row_version); setNotApplicable(e.target.checked); }} /> Không phải dừng dịch vụ (ghi lý do ở dưới)</label>
          )}
          {newLotId && assessment && <div className="nce-release-verification">
            <NewLotEvidence value={assessment} />
            <label className="nce-check"><input type="checkbox" id="relNewLot" checked={confirmedNewLot === newLotId}
              onChange={e => { setDraftVersion(v => v ?? record.row_version); setConfirmedNewLot(e.target.checked ? newLotId : ''); }} />
              Tôi đã đối chiếu bằng chứng và xác nhận lô mới đạt tiêu chí thay thế theo SOP đã phê duyệt.
            </label>
          </div>}
          <div className="nce-release-decision">
            <Field label="Căn cứ cho phép hoạt động trở lại" htmlFor="relReason" required><textarea id="relReason" aria-required="true" rows={2} placeholder={iqc ? 'Ghi kết quả xác minh sau xử lý và căn cứ theo SOP…' : 'Ghi căn cứ theo SOP hoặc lý do không cần dừng dịch vụ…'} value={reason} onChange={(e) => { releaseError.clear(); setDraftVersion((v) => v ?? record.row_version); setReason(e.target.value); }} /></Field>
            {localIssues.map(item => <p className="nce-draft-note" key={item.code + item.message}>{item.message}</p>)}
            {stale && <p className="nce-draft-note">Hồ sơ đã thay đổi ở nơi khác. Đối chiếu nội dung rồi bỏ thay đổi và chọn lại căn cứ.</p>}
            {otherDrafts && <p className="nce-draft-note">Lưu hoặc bỏ thay đổi ở các bước có bản nháp trước khi quyết định.</p>}
            {runKey && !chosen && !candidates.loading && <p className="nce-draft-note">Lần QC đã chọn không còn khả dụng. Chọn lại hoặc bỏ thay đổi.</p>}
            <div className="nce-form-actions nce-editor-actions nce-release-footer">
              <ReleasePrerequisites items={prerequisites} eqa={record.source === 'eqa'} onMissing={props.onMissing} />
              {modified && <button type="button" className="btn ghost" disabled={props.pending} onClick={() => void discardDossierForm(modified, discard)}>Huỷ</button>}
              <button type="button" className="btn" disabled={props.busy || !ready} onClick={() => void submit()}>
                {!ready && <svg className="btn-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3" />
                </svg>}
                Cho phép hoạt động trở lại
              </button>
            </div>
          </div>
        </div>
      )}
    </Section>
  );
}
