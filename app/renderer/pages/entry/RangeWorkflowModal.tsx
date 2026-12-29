// Hộp thoại thiết lập dải PXN / hoàn dải nhà sản xuất. Tự giữ trạng thái
// form (lý do, cách áp dụng, Mean/SD chỉnh tay, cổng an toàn) để gõ vào đây
// không vẽ lại bảng nhập và biểu đồ của trang.
import { useLayoutEffect, useRef, useState } from 'react';
import { Modal } from '../../components/Modal';
import { AsyncButton } from '../../components/AsyncButton';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { errorDialog, reauthDialog } from '../../state/dialog-store';
import { formError } from '../../lib/field-error';
import { useFormError } from '../../lib/useFormError';
import { useEntryStore } from '../../store/entry-store';
import { useAuthStore } from '../../store/auth-store';
import { hasUserCapability, QC_CONFIG_DENIED_MESSAGE } from '../../../main/domain/capabilities';
import { rangeDeviations, needsStabilityReview, MANUAL_MEAN_SHIFT_LIMIT_SD, MANUAL_SD_RATIO_LIMIT } from '../../../main/domain/range-workflow';
import type { RangeCandidateView } from '../../../shared/qc-api';
import { RangeComparison, RangeConditions, RangeSummary, stabilitySummary } from './RangeComparison';

export type RangeMode = 'apply' | 'revert';

interface RangeProps {
  mode: RangeMode;
  testId: string;
  testName: string;
  unit?: string;
  rangeCandidate: RangeCandidateView;
  decimals: number;
  onClose: () => void;
}

export function RangeWorkflowModal(props: RangeProps) {
  // Dữ liệu nền có thể tự làm mới khi máy khác nhập QC. Chỉ đổi bản
  // người dùng đang đối chiếu sau khi họ chủ động yêu cầu tải lại.
  const [snapshot, setSnapshot] = useState(props.rangeCandidate);
  async function refresh() {
    await useEntryStore.getState().loadRangeCandidate(snapshot.testId, snapshot.level);
    const next = useEntryStore.getState().rangeCandidate;
    if (!next || next.testId !== snapshot.testId || next.level !== snapshot.level ||
        (props.mode === 'apply' ? !next.proposed : !next.canRevert)) {
      props.onClose();
      return;
    }
    setSnapshot(next);
  }
  return <RangeForm key={snapshot.fingerprint} {...props} rangeCandidate={snapshot}
    outdated={props.rangeCandidate.fingerprint !== snapshot.fingerprint} refresh={refresh} />;
}

function RangeForm({ mode, testId, testName, unit, rangeCandidate, decimals, onClose, outdated, refresh }:
  RangeProps & { outdated: boolean; refresh: () => Promise<void> }) {
  const applyLabRange = useEntryStore((s) => s.applyLabRange);
  const revertManufacturerRange = useEntryStore((s) => s.revertManufacturerRange);
  const proposed = rangeCandidate.proposed;
  const [details, setDetails] = useState(false);
  const detailsTrigger = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (!details && detailsTrigger.current) {
      detailsTrigger.current.focus();
      detailsTrigger.current = null;
    }
  }, [details]);
  const [rangeReason, setRangeReason] = useState('');
  const [rangeCauseConfirmed, setRangeCauseConfirmed] = useState(false);
  const [rangeBias, setRangeBias] = useState('');
  const [stale, setStale] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [justification, setJustification] = useState('');
  const [rangeSelection, setRangeSelection] = useState<'proposed' | 'manual'>('proposed');
  const [rangeManualMean, setRangeManualMean] = useState(() => (proposed ? proposed.mean.toFixed(decimals) : ''));
  const [rangeManualSd, setRangeManualSd] = useState(() => (proposed?.sd?.toFixed(4) ?? ''));
  const formIssue = useFormError({
    'reason-too-short': 'rangeReasonInput',
    'incomplete-manual-range': ['rangeManualMean', 'rangeManualSd'],
    'invalid-manual-range': ['rangeManualMean', 'rangeManualSd'],
    'cause-not-confirmed': 'rangeCauseConfirmed',
    'bias-out-of-range': 'rangeBias',
    'review-required': 'rangeReviewed',
    'justification-required': 'rangeJustification',
  });
  // Main chặn bằng `qc.config`; ở đây chỉ khoá nút và nói rõ lý do, người
  // không có quyền vẫn xem được dải đề xuất.
  const canConfigure = hasUserCapability(useAuthStore((s) => s.user), 'qc.config');
  const applying = mode === 'apply';
  const minimum = applying ? 10 : 5;
  const length = rangeReason.trim().length;
  const manual = applying && rangeSelection === 'manual';
  const manualMean = Number(rangeManualMean), manualSd = Number(rangeManualSd);
  const meanValid = !!rangeManualMean.trim() && Number.isFinite(manualMean);
  const sdValid = Number.isFinite(manualSd) && manualSd > 0 && (!meanValid || Number.isFinite(Math.abs(manualMean) + 2 * manualSd));
  const cv = meanValid && sdValid && manualMean !== 0 ? manualSd / Math.abs(manualMean) * 100 : null;
  const changes = rangeDeviations(rangeCandidate, manual && meanValid && sdValid ? { mean: manualMean, sd: manualSd } : undefined);
  const needsReview = needsStabilityReview(rangeCandidate.evidence);
  const { safety } = rangeCandidate;
  const changed = outdated || stale || testId !== rangeCandidate.testId;
  const pending = !canConfigure ? 'Thiếu quyền cấu hình'
    : !rangeCandidate.eligible || !proposed ? 'Chưa đủ dữ liệu'
    : needsReview && !reviewed ? 'Cần rà soát chuỗi QC'
    : manual && (!meanValid || !sdValid) ? 'Kiểm tra Mean và SD'
    : changes.exceeds && justification.trim().length < 10 ? 'Cần giải trình chênh lệch'
    : safety.needed && safety.biasThreshold == null ? 'Chưa có TEa của PXN'
    : safety.needed && !rangeCauseConfirmed ? 'Cần xác nhận xử lý nguyên nhân'
    : safety.needed && (!rangeBias || !Number.isFinite(Number(rangeBias)) || Math.abs(Number(rangeBias)) > safety.biasThreshold!) ? 'Cần Bias hợp lệ'
    : '';
  const readyToApply = !pending && length >= minimum;
  const canSubmit = !changed && canConfigure && (applying ? readyToApply : rangeCandidate.canRevert);

  function chooseRange(choice: typeof rangeSelection) {
    if (choice === rangeSelection) return;
    formIssue.clear();
    setJustification('');
    setRangeSelection(choice);
  }

  async function submitRangeWorkflow() {
    if (!canSubmit) return;
    if (length < minimum) { formIssue.set(formError(`Cần ghi lý do tối thiểu ${minimum} ký tự.`, 'rangeReasonInput')); return; }
    if (manual && (!meanValid || !sdValid)) {
      formIssue.set(formError('Nhập Mean hợp lệ và SD lớn hơn 0.', !meanValid ? 'rangeManualMean' : 'rangeManualSd')); return;
    }
    const verified = await reauthDialog({ title: 'Xác thực thay đổi dải QC', message: 'Nhập lại mật khẩu để xác nhận thay đổi Mean/SD đang dùng.' });
    if (!verified) return;
    const common = { testId, level: rangeCandidate.level, reason: rangeReason.trim(), expectedFingerprint: rangeCandidate.fingerprint };
    const result = applying
      ? await applyLabRange({ ...common, causeConfirmed: rangeCauseConfirmed, bias: rangeBias === '' ? undefined : Number(rangeBias),
          stabilityReviewed: reviewed, justification: changes.exceeds ? justification.trim() : undefined,
          ...(manual ? { mean: manualMean, sd: manualSd } : {}) })
      : await revertManufacturerRange(common);
    if (!result.ok) {
      if (result.error.code === 'range-stale') { setStale(true); return; }
      if (!formIssue.handle(result.error)) await errorDialog(result.error.message, { title: 'Chưa đổi được dải QC' });
      return;
    }
    onClose();
  }

  return (
    <Modal title={details ? 'Chi tiết dữ liệu thống kê' : applying ? 'Thiết lập dải QC mới' : 'Hoàn dải QC nhà sản xuất'}
      onClose={onClose} size="lg" placement="right" className="range-workflow-modal"
      footer={details ? <button key="back" type="button" className="btn ghost" autoFocus onClick={() => setDetails(false)}>← Quay lại so sánh</button> : <>
        {changed ? <span className="range-pending" role="alert">Dữ liệu đã thay đổi. Tải lại để đối chiếu từ đầu.</span>
          : applying && (pending || readyToApply) && <span className={pending ? 'range-pending' : 'range-ready'} role="status">{pending || 'Có thể áp dụng'}</span>}
        <button className="btn ghost" onClick={onClose}>Đóng</button>
        {changed ? <AsyncButton className="btn ghost" onClick={refresh}>Tải lại dữ liệu</AsyncButton> :
          <AsyncButton className={`btn ${applying ? 'teal' : 'danger'}`}
            disabled={!canSubmit}
            onClick={submitRangeWorkflow}>{applying ? (manual ? 'Áp dụng dải chỉnh tay' : 'Áp dụng dải đề xuất') : 'Hoàn dải'}</AsyncButton>}
      </>}>
      {applying && <div className="range-workflow-meta">
        <b>{testName || 'Xét nghiệm'}</b>
        <span>Mức {rangeCandidate.level}</span>
        {rangeCandidate.lot && <span>Lô {rangeCandidate.lot}</span>}
        {unit && <span>{unit}</span>}
      </div>}
      {details && proposed && <RangeConditions proposed={proposed} candidate={rangeCandidate} />}
      <div ref={formIssue.rootRef} className="range-form" hidden={details}>
        <FormErrorMessage rootRef={formIssue.rootRef} error={formIssue.error} id={formIssue.errorId} />
        {applying && proposed && (
          <>
            <div className="range-overview">
              <RangeSummary proposed={proposed} eligible={rangeCandidate.eligible} onDetails={event => {
                detailsTrigger.current = event.currentTarget;
                setDetails(true);
              }} />
              {needsReview && <div className="alert warn range-safety-gate">
                <b>Cần rà soát tính ổn định</b><p>{stabilitySummary(rangeCandidate.evidence)}</p>
                <div data-field-container><label><input id="rangeReviewed" type="checkbox" checked={reviewed}
                  onChange={e => setReviewed(e.target.checked)} /> Đã rà soát chuỗi QC và xác nhận dữ liệu phù hợp để lập dải theo SOP</label></div>
              </div>}
              <RangeComparison candidate={rangeCandidate} proposed={proposed} decimals={decimals} onSelect={chooseRange}
                manual={manual ? { mean: meanValid ? manualMean : null, sd: sdValid ? manualSd : null, cv: Number.isFinite(cv) ? cv : null } : null} />
            </div>
            {manual && <div className="range-manual-fields">
              <label className="field"><span>Mean áp dụng <b>*</b></span><input id="rangeManualMean" aria-label="Mean áp dụng" type="number" inputMode="decimal" step="any" value={rangeManualMean} onChange={(e) => { formIssue.clear(); setJustification(''); setRangeManualMean(e.target.value); }} /></label>
              <label className="field"><span>SD áp dụng <b>*</b></span><input id="rangeManualSd" aria-label="SD áp dụng" type="number" inputMode="decimal" min="0" step="any" value={rangeManualSd} onChange={(e) => { formIssue.clear(); setJustification(''); setRangeManualSd(e.target.value); }} /></label>
            </div>}
            {changes.exceeds && <div className="alert warn range-safety-gate">
              <b>Vượt ngưỡng nội bộ · Mean lệch hơn {MANUAL_MEAN_SHIFT_LIMIT_SD} SD hoặc SD lớn hơn {MANUAL_SD_RATIO_LIMIT} lần</b>
              {changes.proposal?.exceeds && <p>Đề xuất so với dải đang dùng: Mean lệch {changes.proposal.meanShiftSd.toFixed(2)} SD, SD gấp {changes.proposal.sdRatio.toFixed(2)} lần.</p>}
              {changes.chosen?.exceeds && <p>Chỉnh tay so với dải đang dùng: Mean lệch {changes.chosen.meanShiftSd.toFixed(2)} SD, SD gấp {changes.chosen.sdRatio.toFixed(2)} lần.</p>}
              {changes.adjusted?.exceeds && <p>SD chốt gấp {changes.adjusted.sdRatio.toFixed(2)} lần SD quan sát, Mean lệch {changes.adjusted.meanShiftSd.toFixed(2)} SD so với dải đề xuất.</p>}
              <div data-field-container><label className="field"><span>Giải trình chênh lệch <b>*</b></span>
                <textarea id="rangeJustification" rows={2} required minLength={10} maxLength={1000} placeholder="Nêu căn cứ chuyên môn, tối thiểu 10 ký tự"
                  value={justification} onChange={e => { formIssue.clear(); setJustification(e.target.value); }} />
              </label></div>
            </div>}
            {rangeCandidate.safety.needed && (
              <div className="alert warn range-safety-gate">
                <b>Cổng an toàn sai số hệ thống {rangeCandidate.safety.nceId ? `· ${rangeCandidate.safety.nceId}` : ''}</b>
                <p>TEa/4 là ngưỡng mặc định của phần mềm, không phải yêu cầu bắt buộc của ISO; áp dụng theo SOP của phòng xét nghiệm. Không đổi Mean/SD chỉ để che sai số.</p>
                <div data-field-container><label><input id="rangeCauseConfirmed" type="checkbox" checked={rangeCauseConfirmed} onChange={(e) => { formIssue.clear(); setRangeCauseConfirmed(e.target.checked); }} /> Đã xác nhận và xử lý nguyên nhân hệ thống</label></div>
                {safety.biasThreshold == null ? <p>Cần khai báo TEa của PXN trong Cấu hình chung → Bảng TEa tham chiếu trước khi đổi dải.</p> :
                  <label className="field"><span>Bias đo được (%) · yêu cầu trong ±{safety.biasThreshold.toFixed(2)}% (TEa/4)</span><input id="rangeBias" type="number" step="any" value={rangeBias} onChange={(e) => { formIssue.clear(); setRangeBias(e.target.value); }} /></label>}
              </div>
            )}
          </>
        )}
        {!applying && <p>{testName} · Mức {rangeCandidate.level} · Lô {rangeCandidate.lot}. Khôi phục Mean={rangeCandidate.manufacturer.mean?.toFixed(decimals) ?? '—'} và SD={rangeCandidate.manufacturer.sd?.toFixed(4) ?? '—'} của nhà sản xuất.</p>}
        <label className="field range-reason">
          <span>{applying ? 'Lý do thay đổi' : 'Lý do'} <b>*</b>
            <small aria-hidden="true">{!length ? `Tối thiểu ${minimum} ký tự` : length < minimum ? `Còn thiếu ${minimum - length} ký tự` : `${length} ký tự`}</small>
          </span>
          <textarea id="rangeReasonInput" rows={applying ? 2 : 3} required minLength={minimum} maxLength={1000} value={rangeReason}
            onChange={(e) => { formIssue.clear(); setRangeReason(e.target.value); }}
            placeholder={applying ? 'Ghi căn cứ áp dụng dải QC mới…' : 'Tối thiểu 5 ký tự'} />
        </label>
        {!canConfigure && <div className="alert info">{QC_CONFIG_DENIED_MESSAGE}</div>}
      </div>
    </Modal>
  );
}
