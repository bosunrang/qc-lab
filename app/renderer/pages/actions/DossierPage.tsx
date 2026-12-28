// Trang một hồ sơ NCE: đầu trang (mã, trạng thái, bước tiếp theo và những gì
// còn thiếu do main tính), rồi các phần theo thứ tự quy trình. Mỗi phần chỉ
// mở form khi người đang xem được phép (`dossier.can`).
import { useManageStore } from '../../store/manage-store';
import { useDraftSteps, useDossierLeave } from '../../lib/dossier-drafts';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNceStore } from '../../store/nce-store';
import { BackButton } from '../../components/BackButton';
import { EmptyState } from '../../components/EmptyState';
import { nceStatusBadge } from '../../lib/nce-labels';
import { NCE_SOURCE_LABEL, NCE_TIER_LABEL } from '../../../main/domain/nce/labels';
import { IdentitySection, QuickCheckSection } from './DossierContent';
import { InvestigationSection } from './DossierInvestigation';
import { TechnicalAssessmentSection } from './DossierTechnical';
import { PatientImpactSection } from './DossierImpact';
import { ReleaseSection } from './DossierRelease';
import { CapaWorkflow } from './CapaWorkflow';
import { EqaDossierEvidence } from './EqaDossierEvidence';
import { ReviewSection } from './DossierReview';
import { dateText, eqaReportOf, runPoints, Facts, holdText, Section, timeText, useDossier } from './shared';
import { confirmDialog, errorDialog } from '../../state/dialog-store';
import { checkCounts, gateAction, nextStage, stageProgress, missingTarget, type MissingTarget, type NceStage } from './workflow';

function LegacySection({ json }: { json: string }) {
  let detail: Record<string, unknown> = {};
  try { detail = JSON.parse((JSON.parse(json || '{}') as { detail_json?: string }).detail_json || '{}'); } catch { /* dữ liệu cũ hỏng: hiện phần còn đọc được */ }
  const text = (key: string) => String(detail[key] ?? '');
  return (
    <Section title="Dữ liệu hồ sơ phiên bản cũ">
      <p className="nce-note">Hồ sơ được chuyển từ phiên bản cũ. Các mục dưới đây là dữ liệu gốc, chỉ để tra cứu; nội dung mới ghi ở các phần trên.</p>
      <Facts items={[
        ['Người phụ trách (ghi tay)', text('owner')], ['Nguyên nhân', text('cause') || text('causeDescription')], ['Hành động khắc phục', text('action')],
        ['Cho phép trở lại', [text('releaseStatus') || text('releaseDecision'), text('releaseBy'), text('releaseNote')].filter(Boolean).join(' · ')],
        ['Ảnh hưởng bệnh nhân', [text('patientImpact'), text('patientAction')].filter(Boolean).join(' · ')],
        ['Hiệu lực', [text('effectivenessStatus'), text('effectivenessNote')].filter(Boolean).join(' · ')],
        ['Người duyệt', [text('approvedBy'), text('approvedAt')].filter(Boolean).join(' · ')],
      ]} />
    </Section>
  );
}

export function DossierPage({ id, onBack }: { id: string; onBack: () => void }) {
  useDossierLeave();
  const users = useNceStore(s => s.users);
  const { dossier, error, busy, pending, loading, reload, run, versionFor, clearError } = useDossier(id);
  const [selectedStage, setSelectedStage] = useState<NceStage | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const workspace = useRef<HTMLDivElement>(null);
  const stageScroll = useRef<HTMLDivElement>(null);
  const [jump, setJump] = useState<MissingTarget>();
  useEffect(() => {
    if (!jump) return;
    let highlighted: HTMLElement | null = null;
    // Đợi nhóm CAPA và biểu mẫu tương ứng mở xong. Hồ sơ chỉ đọc dừng ở phần bằng chứng.
    const clearHighlight = () => highlighted?.classList.remove('nce-jump-target');
    const frame = requestAnimationFrame(() => {
      const stage = workspace.current?.querySelector<HTMLElement>('.nce-stage:not([hidden])');
      if (!stage) return;
      const field = jump.field && document.getElementById(jump.field);
      const group = jump.part && stage.querySelector<HTMLElement>('[data-nce-group="' + jump.part + '"]');
      const row = jump.checkKey && stage.querySelector<HTMLElement>('[data-check-key="' + CSS.escape(jump.checkKey) + '"]');
      const action = jump.action && stage.querySelector<HTMLElement>('[data-nce-action="' + jump.action + '"]');
      const target = field && stage.contains(field) && field.getClientRects().length ? field : action || row || group || stage;
      target.scrollIntoView({ block: 'center' });
      if (target.matches('input,select,textarea,button')) target.focus({ preventScroll: true });
      highlighted = target.closest<HTMLElement>('.field,.nce-checklist-row') ?? target;
      highlighted.classList.add('nce-jump-target');
      highlighted.addEventListener('focusout', clearHighlight, { once: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      highlighted?.removeEventListener('focusout', clearHighlight);
      clearHighlight();
    };
  }, [jump]);
  const status = dossier?.record.status;
  const [ready, setReady] = useState(false);
  const releaseReady = ready && status === 'open';
  const missing = dossier && releaseReady ? dossier.missing.filter(item => item.code !== 'missing-rerun') : dossier?.missing ?? [];
  const currentStage = dossier ? nextStage(dossier.record, missing) : undefined;
  const activeStage = selectedStage ?? currentStage;
  const visibleStage = showAll ? 'all' : activeStage;

  // Đặt lại vùng đọc trước khi chuyển tiêu điểm đến điều kiện còn thiếu.
  useLayoutEffect(() => {
    const root = workspace.current;
    if (!root) return;
    stageScroll.current?.scrollTo(0, 0);
    if (root.getBoundingClientRect().top < 0) root.scrollIntoView({ block: 'start' });
    const nav = root.querySelector('nav');
    if (nav && nav.scrollHeight > nav.clientHeight) {
      nav.querySelector('[aria-current="step"]')?.scrollIntoView({ block: 'nearest' });
    }
  }, [visibleStage, jump]);

  const dirtySteps = useDraftSteps();
  const [draftChecks, setDraftChecks] = useState<ReturnType<typeof checkCounts> | null>(null);
  const instrument = useManageStore(state => {
    if (dossier?.record.source !== 'iqc') return '';
    const test = state.tests.find(t => t.id === dossier.record.test_id);
    return state.instruments.find(machine => machine.id === test?.instrument_id)?.name;
  });

  // Chuyển bước sau một quyết định thành công; khi chờ duyệt, mở toàn bộ
  // bằng chứng để người duyệt không phải tìm qua từng mục.
  useEffect(() => {
    setJump(undefined);
    setSelectedStage(null);
    setShowAll(status === 'pending_approval' || status === 'closed' || status === 'cancelled');
  }, [status]);

  // Lỗi ghi không gắn được với ô là lỗi thao tác: dùng hộp thoại chung thay
  // vì một thanh đỏ nằm xa biểu mẫu. Lỗi tải, stale và chưa rõ kết quả vẫn
  // giữ ở cấp hồ sơ vì cần tải lại/đối chiếu.
  useEffect(() => {
    if (error?.kind !== 'write' || error.stale) return;
    let active = true;
    void errorDialog(error.message, { title: 'Chưa lưu được' }).then(() => { if (active) clearError(); });
    return () => { active = false; };
  }, [error, clearError]);

  if (dossier === undefined) {
    return <div className="panel">
      <EmptyState size="compact" title={error ? 'Không tải được hồ sơ' : 'Đang tải hồ sơ…'} action={<>
        <BackButton label="Về danh sách" onBack={onBack} />
        {error && <button type="button" className="btn ghost" disabled={loading} onClick={() => void reload()}>
          {loading ? 'Đang thử lại…' : 'Thử lại'}
        </button>}
      </>}>{error?.message}</EmptyState>
    </div>;
  }
  if (dossier === null) {
    return <div className="panel"><EmptyState title="Không tìm thấy hồ sơ" action={<BackButton label="Về danh sách" onBack={onBack} />}>Hồ sơ có thể đã được phục hồi từ bản sao lưu khác.</EmptyState></div>;
  }
  const { record } = dossier;
  const trigger = dossier.runs.find(run => run.role === 'trigger');
  const levels = trigger ? runPoints(trigger).filter(p => !p.voided && p.verdict === 'rej').map(point =>
    ['Mức ' + point.level, point.lot && 'Lô ' + point.lot, (point.rejectRules ?? point.rules).join(', ')].filter(Boolean).join(' · ')) : [];
  const scope = dossier.instrument_review?.scope;
  const context = [scope?.instrument_name || instrument || eqaReportOf(record)?.instrument, scope?.tests.map(t => t.name).join(', '), scope?.lot_no && `Lô ${scope.lot_no}`, ...levels].filter(Boolean).join(' · ');
  const badge = nceStatusBadge(record);
  const props = { jump, dossier, users, versionFor, dirtySteps, busy, pending, run, error, onIdentity: () => openStage('identity') };
  const terminal = record.status === 'closed' || record.status === 'cancelled';
  const eqaLinked = record.source === 'eqa';

  const stages = stageProgress(dossier, releaseReady, draftChecks);
  const position = stages.findIndex(stage => stage.id === activeStage);
  const next = stages[position + 1];
  const draftStage = dirtySteps[0];
  // Ưu tiên quay lại bản nháp. Chỉ thêm lối tắt xử lý khi phải nhảy qua bước.
  const resume = !terminal && !showAll && activeStage && !dirtySteps.includes(activeStage)
    ? stages.find((stage, index) => draftStage
        ? stage.id === draftStage
        : stage.id === currentStage && Math.abs(index - position) > 1)
    : undefined;
  const onContinue = !showAll && next ? () => openStage(next.id) : undefined;
  const holding = record.hold_results === 1;

  function openIssue(item: typeof missing[number]) {
    const target = missingTarget(item, record);
    openStage(target.stage, target);
  }

  function openStage(stage: NceStage, target?: MissingTarget) {
    setJump(target);
    setSelectedStage(stage);
    setShowAll(false);
  }

  function toggleView() {
    setJump(undefined);
    setShowAll((value) => !value);
  }

  async function reloadDrafts() {
    if (!(await confirmDialog('Tải dữ liệu mới sẽ bỏ các bản nháp đang mở trong hồ sơ này. Bạn có thể sao chép nội dung cần giữ trước khi tải lại.', { title: 'Hồ sơ đã được cập nhật', intent: 'discard', confirmLabel: 'Tải dữ liệu mới', cancelAsBack: true }))) return;
    if (await reload()) { setJump(undefined); setEditorEpoch((value) => value + 1); }
  }

  return (
    <div className="nce-dossier">
      <div className="panel nce-dossier-summary">
        <div className="panel-head">
          <BackButton label="Về danh sách" onBack={onBack} />
          <h2>Hồ sơ {record.nce_id}</h2>
          <span className={`tag ${holding && !terminal ? 'warn' : 'none'}`} title={holdText(record.hold_results, record.source === 'iqc')}>
            {holding ? 'Đã dừng / giữ kết quả' : holdText(record.hold_results, record.source === 'iqc')}
          </span>
          <span className={`tag ${badge.tone}`}>{badge.label}</span>
        </div>
        <div className="nce-dossier-details">
          <div>
            <h3 className="nce-dossier-description">{record.description}</h3>
            {context && <p className="nce-meta nce-incident-context">{context}</p>}
            <p className="nce-meta">
              {NCE_SOURCE_LABEL[record.source] ?? record.source}{record.test_name ? ` · ${record.test_name}` : ''} · cập nhật {timeText(record.updated_at)}
              {record.protocol_version < 4 && ' · hồ sơ phiên bản cũ'}
            </p>
          </div>
          <dl className="nce-dossier-meta">
            <div><dt>Người phụ trách</dt><dd>{record.owner_name || 'Chưa ghi nhận'}</dd></div>
            <div><dt>Hạn hoàn thành</dt><dd className={record.overdue_days ? 'nce-overdue' : undefined}>{dateText(record.due_date)}{record.overdue_days > 0 && ` · quá hạn ${record.overdue_days} ngày`}</dd></div>
            <div><dt>Phân tầng</dt><dd>{NCE_TIER_LABEL[record.tier] || 'Chưa phân tầng'}</dd></div>
          </dl>
        </div>
      </div>

      {!dossier.can.edit && dirtySteps.some(step => step !== 'review') && !error && <div className="alert warn nce-dossier-error" role="alert">
        <span>Hồ sơ đã khoá sửa. Các thay đổi chưa lưu ở phiên này chưa được ghi vào hồ sơ.</span>
        <button type="button" className="btn ghost sm" disabled={loading || pending} onClick={() => void reloadDrafts()}>Tải dữ liệu mới</button>
      </div>}
      {error && (error.kind !== 'write' || error.stale) && <div className="alert rej nce-dossier-error" role="alert"><div>{error.message}{error.stale && <p className="nce-note">Bản nháp chưa được lưu. Tải dữ liệu mới để xem thay đổi của người khác.</p>}</div>{error.stale || error.kind === 'uncertain' ? <button type="button" className="btn ghost sm" disabled={loading} onClick={() => void reloadDrafts()}>Tải dữ liệu mới</button> : <button type="button" className="btn ghost sm" disabled={loading} onClick={() => void reload()}>Thử lại</button>}</div>}

      <div className="nce-workspace" ref={workspace}>
        <nav className="nce-workflow-nav" aria-label="Các bước xử lý hồ sơ">
          {missing.length > 0 && <details className="nce-workflow-missing" key={`${record.next_step}-${record.row_version}`}>
            <summary><span className="nce-gate-label">Còn {missing.length} điều kiện<small>Để {gateAction(record)}</small></span><span className="nce-workflow-missing-chevron" aria-hidden="true"><svg viewBox="0 0 16 16" focusable="false"><path d="m4 6 4 4 4-4" /></svg></span></summary>
            <ul className="nce-workflow-missing-list">{missing.map((item) => <li key={item.code + item.message}><button type="button" onClick={event => {
              event.currentTarget.closest('details')?.removeAttribute('open');
              openIssue(item);
            }}>{item.message}<span aria-hidden="true">→</span></button></li>)}</ul>
          </details>}
          <select className="nce-stage-select" aria-label="Chọn bước xử lý hồ sơ" value={showAll ? '' : activeStage}
            onChange={event => {
              const stage = stages.find(item => item.id === event.target.value);
              if (stage) openStage(stage.id);
            }}>
            {showAll && <option value="" disabled>Toàn bộ hồ sơ</option>}
            {stages.map((stage, index) => <option key={stage.id} value={stage.id}>
              {dirtySteps.includes(stage.id) ? 'Chưa lưu · ' : stage.done ? '✓ ' : ''}Bước {index + 1}/{stages.length} · {stage.label}{stage.hint && ` · ${stage.hint}`}
            </option>)}
          </select>
          <ol className="nce-steps">{stages.map((stage, index) => {
            const isCurrent = !showAll && activeStage === stage.id;
            const done = stage.done && !dirtySteps.includes(stage.id);
            return <li className={`nce-step is-${done ? 'done' : 'todo'}${isCurrent ? ' is-current' : ''}`} key={stage.id}>
              <button type="button" className={`nce-stage-link${isCurrent ? ' on' : ''}`} aria-pressed={isCurrent} aria-current={isCurrent ? 'step' : undefined} onClick={() => openStage(stage.id)}>
                <span className="step-number" aria-hidden="true">{done ? '✓' : index + 1}</span>
                <span className="nce-stage-copy">
                  <b>{stage.label}</b>
                  {dirtySteps.includes(stage.id) && <small className="nce-draft-note">Chưa lưu</small>}
                  <small className={`nce-stage-status is-${stage.tone}`}>{stage.hint}</small>
                </span>
              </button>
            </li>;
          })}</ol>
          {showAll
            ? <BackButton label="Quay về từng bước" onBack={toggleView} />
            : <button type="button" className="btn ghost sm nce-view-all" onClick={toggleView}>Xem toàn bộ hồ sơ</button>}
          {record.status === 'pending_approval' && <p className="nce-note">Hồ sơ đang khoá sửa để người duyệt rà soát.</p>}
          {terminal && <p className="nce-note">Hồ sơ chỉ đọc, giữ nguyên nội dung và lịch sử.</p>}
        </nav>
        {/* Giữ các phần được gắn trong DOM để chuyển bước không làm mất bản
            nháp. Chỉ tải lại có xác nhận mới đặt lại các form đang mở. */}
        <div className="nce-stage-scroll" ref={stageScroll} key={editorEpoch}>
          <EqaDossierEvidence key={visibleStage} dossier={dossier} />
          <div className="nce-stage" hidden={!showAll && activeStage !== 'identity'}><IdentitySection {...props} onContinue={onContinue} /></div>
          <div className="nce-stage" hidden={!showAll && activeStage !== 'check'}><QuickCheckSection onChecks={setDraftChecks} {...props} onContinue={eqaLinked ? undefined : onContinue} />{eqaLinked && <InvestigationSection {...props} onContinue={missing.some(item => item.code.startsWith('check-')) ? undefined : onContinue} />}</div>
          {!eqaLinked && <div className="nce-stage" hidden={!showAll && activeStage !== 'technical'}><TechnicalAssessmentSection {...props} onContinue={onContinue} /></div>}
          <div className="nce-stage" hidden={!showAll && activeStage !== 'impact'}><PatientImpactSection {...props} onContinue={onContinue} /></div>
          <div className="nce-stage" hidden={!showAll && activeStage !== 'release'}><ReleaseSection onReady={setReady} onMissing={openIssue} {...props} /></div>
          <div className="nce-stage" hidden={!showAll && activeStage !== 'capa'}><CapaWorkflow {...props} showAll={showAll} activeStage={activeStage === 'capa'} /></div>
          <div className="nce-stage" hidden={!showAll && activeStage !== 'review'}>
            <ReviewSection {...props} dossier={{ ...dossier, missing }} onViewEvidence={!showAll ? () => setShowAll(true) : undefined} onMissing={openIssue} />
            {record.protocol_version < 4 && <LegacySection json={record.legacy_json} />}
          </div>
          {resume && <div className="nce-stage-footer">
            <button type="button" className="btn teal nce-resume" disabled={pending}
              onClick={() => openStage(resume.id)}>{draftStage ? 'Về bản nháp' : 'Tiếp tục xử lý'} · {resume.label} →</button>
          </div>}
        </div>
      </div>
    </div>
  );
}
