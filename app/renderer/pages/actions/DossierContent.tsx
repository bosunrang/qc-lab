import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDownIcon } from '../../components/BtnIcons';
import { DateField } from '../../components/DateField';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { type FieldErrorMap } from '../../lib/field-error';
import { iqcContainmentMissing } from '../../../main/domain/nce/gates';
import { checklistKeys, checklistLabel, checklistMissing, prepareChecklist } from '../../../main/domain/nce/checklist';
import { NCE_PHASE_LABEL } from '../../../main/domain/nce/labels';
import { containmentDraftIncomplete, NCE_DRAFT_BLANK } from '../../../main/domain/nce/containment-draft';
import { useDetectedAtCorrection } from './DetectedAtCorrection';
import { QcRunItem } from './DossierTimeline';
import { MachineEvents } from './MachineEvents';
import { checkCounts, savedChecklist } from './workflow';
import { dateText, timeText, Field, OptionSelect, Section, UserSelect } from './shared';
import { useEditor, useMissingEditor, type SectionProps } from './useDossierEditor';

const IDENTITY_FIELD_ERRORS: FieldErrorMap = {
  'hold-iqc': 'idHold', 'containment': 'idContainment', 'containment-blank': 'idContainment',
  'missing-description': 'idDesc', 'missing-correction': 'idCorr', 'invalid-hold': 'idHold',
  'invalid-phase': 'idPhase', 'missing-owner': 'idOwner',
  'invalid-due-date': 'idDue', 'due-before-detected': 'idDue',
};

export function IdentitySection(props: SectionProps) {
  const { record, runs, can, containment_draft: containmentDraft } = props.dossier;
  const incidentRuns = runs.filter((run) => run.role !== 'rerun');
  const editor = useEditor(props, 'identity', () => ({
    description: record.description, correction: record.correction, holdResults: record.hold_results === null ? null : !!record.hold_results,
    containmentNote: record.containment_note,
    phase: record.phase, ownerUserId: record.owner_user_id, dueDate: record.due_date,
  }), IDENTITY_FIELD_ERRORS);
  useMissingEditor(props, 'identity', can.edit && !editor.draft ? editor.begin : null);
  const d = can.edit ? editor.draft : null;
  const focusContainment = useRef(false);
  const correction = useDetectedAtCorrection(props);
  const containmentMissing = props.dossier.missing.some((item) => item.code === 'containment' || item.code === 'containment-blank');
  function validateIdentity() {
    if (!d) return;
    if (d.holdResults === null) return { fields: ['idHold'], message: 'Ghi rõ có dừng hoặc giữ kết quả liên quan hay không.' };
    if (record.source === 'iqc') {
      const problem = iqcContainmentMissing(d)[0];
      if (problem) return { fields: [problem.code === 'hold-iqc' ? 'idHold' : 'idContainment'], message: problem.message };
    }
  }
  return (
    <Section title="Ghi nhận và xử lý tức thời" actions={editor.actions(can.edit)}>
      {/* Ghi nhận chỉ giữ bằng chứng gây sự cố; diễn biến và quyết định về
          sau được xem trong dòng thời gian tổng thể ở Phê duyệt & lịch sử. */}
      {incidentRuns.length > 0 && <section className="nce-timeline" aria-label="Bằng chứng QC của sự cố">
        <details className="nce-timeline-disclosure" open>
          <summary><span>Bằng chứng QC của sự cố ({incidentRuns.length})</span><span className="nce-timeline-chevron" aria-hidden="true"><ChevronDownIcon /></span></summary>
          <div className="nce-timeline-content">
            <ol>
              {incidentRuns.map((run) => (
                <QcRunItem key={run.id} run={run} label={run.role === 'trigger' ? 'Lần chạy QC bị loại' : undefined} />
              ))}
            </ol>
          </div>
        </details>
      </section>}
      {d ? (
        <div className="nce-form-grid nce-identity-form" ref={editor.formRoot}>
          <FormErrorMessage rootRef={editor.formRoot} error={editor.fieldError} id={editor.errorId} />
          <Field label="Mô tả sự kiện" htmlFor="idDesc" required wide><textarea id="idDesc" aria-required="true" rows={3} value={d.description} onChange={(e) => editor.set('description', e.target.value)} /></Field>
          <Field label="Xử lý tức thời đã thực hiện" htmlFor="idCorr" required wide><textarea id="idCorr" aria-required="true" rows={2} value={d.correction} onChange={(e) => editor.set('correction', e.target.value)} /></Field>
          <Field label="Phạm vi kiểm soát và thông báo" htmlFor="idContainment" required={record.source === 'iqc'} wide>
            <textarea id="idContainment" aria-required={record.source === 'iqc'} ref={(element) => {
              // Nút bổ sung mở đúng bản nháp hiện hành và đưa con trỏ tới mục thiếu.
              if (element && focusContainment.current) {
                focusContainment.current = false;
                element.scrollIntoView({ block: 'center' });
                element.focus({ preventScroll: true });
              }
            }} rows={4} placeholder="Xét nghiệm/máy/lô/ca bị ảnh hưởng; đã giữ kết quả từ lúc nào; đã báo cho ai, khi nào. Nếu không dừng/giữ, ghi căn cứ và người quyết định." value={d.containmentNote} onChange={(e) => editor.set('containmentNote', e.target.value)} />
            {/* Bản nháp từ dữ liệu app biết; người làm chỉ bổ sung các chỗ [cần ghi]. */}
            {!d.containmentNote.trim() && containmentDraft && <div className="nce-field-assist"><button type="button" className="btn ghost sm" onClick={() => editor.set('containmentNote', containmentDraft)}>Điền sẵn từ dữ liệu</button><span>Xét nghiệm, máy, lô QC và khoảng nghi ngờ; bạn bổ sung đã giữ kết quả từ lúc nào và đã báo cho ai.</span></div>}
            {containmentDraftIncomplete(d.containmentNote) && <p className="nce-field-assist is-warning" role="status">
              {d.containmentNote.includes(NCE_DRAFT_BLANK) ? `Còn chỗ ${NCE_DRAFT_BLANK} cần bổ sung trước khi cho hoạt động trở lại.` : 'Bổ sung thời điểm giữ kết quả và người đã được thông báo hoặc ghi rõ căn cứ theo SOP.'}
            </p>}
          </Field>
          <Field label="Dừng/giữ kết quả liên quan" htmlFor="idHold" required>
            <select id="idHold" aria-required="true" value={d.holdResults === null ? '' : d.holdResults ? 'yes' : 'no'} onChange={(e) => editor.set('holdResults', e.target.value === 'yes')}>
              {d.holdResults === null && <option value="">— Chưa xác định —</option>}
              <option value="yes">Có — đã dừng/giữ</option><option value="no">{record.source === 'iqc' ? 'Chưa dừng/giữ' : 'Không cần'}</option>
            </select>
          </Field>
          <Field label="Giai đoạn quá trình" htmlFor="idPhase" required><OptionSelect id="idPhase" required value={d.phase} options={NCE_PHASE_LABEL} onChange={(v) => editor.set('phase', v as typeof d.phase)} /></Field>
          <Field label="Người phụ trách" htmlFor="idOwner" required><UserSelect id="idOwner" required value={d.ownerUserId} users={props.users} onChange={(v) => editor.set('ownerUserId', v)} /></Field>
          <DateField required label="Hạn hoàn thành" id="idDue" value={d.dueDate} onChange={(v) => editor.set('dueDate', v)} />
          {editor.formActions(validateIdentity)}
        </div>
      ) : (
        <div className="nce-identity-view">
          <dl className="nce-identity-status" aria-label="Thông tin ghi nhận">
            <div><dt>Giai đoạn</dt><dd>{NCE_PHASE_LABEL[record.phase] ?? record.phase}</dd></div>
            <div><dt>Người báo cáo</dt><dd>{record.reported_by_name || '—'}</dd></div>
            <div><dt>Ngày phát hiện</dt><dd className="nce-detected-value"><time dateTime={record.detected_at}>{dateText(record.detected_at)}</time>{correction.button}</dd></div>
            <div><dt>Ngày lập hồ sơ</dt><dd><time dateTime={record.created_at}>{timeText(record.created_at)}</time></dd></div>
          </dl>
          <dl className="nce-identity-details">
            <div className="nce-identity-row"><dt>Xử lý tức thời</dt><dd>{record.correction || <span className="nce-identity-empty">Chưa ghi nhận xử lý tức thời.</span>}</dd></div>
            <div className={`nce-identity-row${containmentMissing ? ' nce-identity-heading' : ''}`}>
              <dt>Phạm vi &amp; thông báo</dt>
              <dd><div className="nce-identity-scope"><div>{record.containment_note || <span className="nce-identity-empty">Chưa bổ sung phạm vi kiểm soát và thông báo.</span>}{containmentMissing && <small className="nce-identity-required">Cần bổ sung trước khi cho hoạt động trở lại.</small>}</div>{containmentMissing && can.edit && <button type="button" className="btn ghost sm" aria-label="Bổ sung phạm vi kiểm soát và thông báo" disabled={props.busy} onClick={() => { focusContainment.current = true; editor.begin(); }}>Bổ sung →</button>}</div></dd>
            </div>
            {record.occurred_note && <div className="nce-identity-row"><dt>Ghi thêm về diễn biến</dt><dd>{record.occurred_note}</dd></div>}
          </dl>
        </div>
      )}
      {correction.form}
    </Section>
  );
}

const CHECK_STATUS_LABEL: Record<string, string> = { ok: 'Đạt', abnormal: 'Bất thường', na: 'Không áp dụng' };

export function QuickCheckSection(props: SectionProps & { onChecks: (counts: ReturnType<typeof checkCounts> | null) => void }) {
  const { record, can } = props.dossier;
  const eqaLinked = !!record.eqa_result_id;
  const labels: Record<string, string> = eqaLinked ? { ok: 'Đã loại trừ', abnormal: 'Nghi ngờ', root: 'Nguyên nhân gốc', na: 'Không áp dụng' } : CHECK_STATUS_LABEL;
  const keys = checklistKeys(record.source, eqaLinked);
  const saved = useMemo(() => savedChecklist(record.source, record.checklist_json, eqaLinked), [record.source, record.checklist_json, eqaLinked]);
  const editor = useEditor(props, 'check', () => ({ checklist: saved }));
  useMissingEditor(props, 'check', can.edit && !editor.draft ? editor.begin : null);
  const d = can.edit ? editor.draft : null;
  const [filter, setFilter] = useState<'all' | 'remaining' | 'abnormal'>('all');
  // Giữ mục vừa chọn khi cần nhập bằng chứng, kể cả khi không còn thuộc bộ lọc.
  const [pinned, setPinned] = useState('');
  useLayoutEffect(() => {
    if (props.jump?.checkKey || editor.fieldError) { setFilter('all'); setPinned(''); }
  }, [props.jump, editor.fieldError]);
  function validateChecks() {
    if (!d) return;
    const checks = prepareChecklist(record.source, d.checklist, eqaLinked);
    const problem = checklistMissing(record.source, checks, eqaLinked)[0];
    if (!problem) return;
    setFilter('all');
    const note = problem.code.startsWith('check-note-');
    const key = problem.code.slice(note ? 'check-note-'.length : 'check-'.length);
    return { fields: [`nce-${note ? 'note' : 'choice'}-${key}`], message: problem.message };
  }
  const checklist = d?.checklist ?? saved;
  const setCheck = (key: string, field: 'status' | 'note', value: string) => d && editor.set('checklist', { ...d.checklist, [key]: { ...d.checklist[key], [field]: value } });
  const { assessed, notes, abnormal } = checkCounts(record, checklist);
  const editing = !!d;
  const { onChecks } = props;
  useLayoutEffect(() => {
    onChecks(editing ? { assessed, notes, abnormal } : null);
  }, [editing, assessed, notes, abnormal, onChecks]);
  const remaining = keys.filter((key) => !labels[checklist[key]?.status]);
  const flagged = eqaLinked ? keys.filter(key => ['abnormal', 'root'].includes(checklist[key]?.status)) : [];
  const visibleKeys = !eqaLinked || filter === 'all' ? keys : keys.filter(key =>
    (editing && key === pinned) || (filter === 'remaining' ? remaining : flagged).includes(key));
  const hints = props.dossier.checklist_hints ?? {};
  // Chỉ đánh dấu Đạt cho mục CHƯA đánh giá; mục đã chọn Bất thường/Không áp
  // dụng giữ nguyên. Mục có lời nhắc từ dữ liệu cũng bỏ qua để người rà soát
  // tự xem trước khi kết luận.
  const quickOk = eqaLinked ? [] : remaining.filter((key) => !hints[key]);
  const markRemainingOk = () => d && editor.set('checklist', { ...d.checklist, ...Object.fromEntries(quickOk.map((key) => [key, { ...d.checklist[key], status: 'ok' }])) });
  return (
    <Section title={eqaLinked ? 'Rà soát nguyên nhân ngoại kiểm' : 'Kiểm tra nhanh các yếu tố thường gặp'} actions={keys.length ? editor.actions(can.edit) : null}>
      <MachineEvents events={props.dossier.instrument_events ?? []} />
      {!keys.length && <p className="hint-inline">Nguồn này chưa có checklist định sẵn. Ghi nội dung kiểm tra phù hợp ở phần xử lý tức thời và điều tra nguyên nhân.</p>}
      {keys.length > 0 && (
        <>
          <div className="nce-checklist-summary">
            <p className="nce-checklist-total">{assessed}/{keys.length} mục đã đánh giá</p>
            {notes > 0 && <span className="tag warn">Thiếu bằng chứng {notes}</span>}
            {abnormal > 0 && <span className="tag rej">{abnormal} {eqaLinked ? 'nghi ngờ' : 'bất thường'}</span>}
            {d && quickOk.length > 0 && <button type="button" className="btn ghost sm nce-checklist-all-ok" onClick={markRemainingOk}>
              Đánh dấu {quickOk.length === remaining.length ? `${quickOk.length} mục còn lại` : `${quickOk.length} mục không có lời nhắc`} là Đạt
            </button>}
          </div>
          {eqaLinked && <div className="nce-filters" role="group" aria-label="Lọc mục kiểm tra">
            {([['all', 'Tất cả', keys.length], ['remaining', 'Chưa đánh giá', remaining.length],
              ['abnormal', 'Nghi ngờ / nguyên nhân gốc', flagged.length]] as const).map(([value, text, count]) =>
              <button type="button" key={value} className={filter === value ? 'on' : ''} aria-pressed={filter === value}
                onClick={() => { setFilter(value); setPinned(''); }}>{text} <span className="count">{count}</span></button>)}
          </div>}
          <div className="nce-checklist-fields" ref={editor.formRoot}>
          <FormErrorMessage rootRef={editor.formRoot} error={editor.fieldError} id={editor.errorId} />
          {!visibleKeys.length && <p className="nce-note" role="status">Không có mục phù hợp với bộ lọc.</p>}
          <ul className="nce-checklist-list" hidden={!visibleKeys.length} aria-label="Danh sách kiểm tra nhanh">
            {visibleKeys.map((key) => {
              const item = checklist[key] ?? { status: '', note: '' };
              const label = checklistLabel(key, record.source, eqaLinked);
              // Chỉ tách phần mô tả để trình bày; nhãn chuẩn của nghiệp vụ
              // vẫn được giữ nguyên cho API, báo cáo và tên truy cập ô nhập.
              const parts = /^(.+?) \((.+)\)$/.exec(label);
              const detail = parts?.[2];
              const detailText = detail ? detail.charAt(0).toLocaleUpperCase('vi') + detail.slice(1) : '';
              const tone = item.status === 'ok' ? 'ok' : item.status === 'abnormal' ? 'rej' : item.status === 'na' ? 'warn' : 'none';
              const needsNote = eqaLinked || item.status === 'abnormal' || item.status === 'na';
              return (
                <li data-check-key={key} className={item.status === 'abnormal' ? 'nce-checklist-row is-abnormal' : item.status === 'na' ? 'nce-checklist-row is-na' : 'nce-checklist-row'} key={key}>
                  <div className="nce-checklist-row-main">
                    <div className="nce-checklist-text">
                      <span className="nce-checklist-title">{parts?.[1] ?? label}</span>
                      {detailText && <span className="nce-checklist-detail">{detailText}</span>}
                      {hints[key] && <span className="nce-checklist-hint">{hints[key]}</span>}
                    </div>
                    {d
                      ? <div className="dayseg compact nce-checklist-choice" role="group" aria-label={`Kết quả: ${label}`}>
                        {Object.entries(labels).map(([value, text]) => (
                          <button type="button" key={value} id={value === 'ok' ? `nce-choice-${key}` : undefined} className={item.status === value ? 'on' : ''} aria-pressed={item.status === value}
                            onClick={() => {
                              if (eqaLinked) setPinned(key);
                              setCheck(key, 'status', value);
                            }}>{text}</button>
                        ))}
                      </div>
                      : <span className={`tag ${tone}`}>{labels[item.status] ?? 'Chưa đánh giá'}</span>}
                  </div>
                  {d
                    ? (needsNote || item.note) && <textarea id={`nce-note-${key}`} className="nce-checklist-note-input" aria-required={needsNote} aria-label={`Bằng chứng: ${label}`} rows={2} maxLength={2000}
                      placeholder={item.status === 'abnormal' ? 'Bắt buộc: ghi phát hiện và xử lý đã làm…' : item.status === 'na' ? 'Bắt buộc: ghi lý do không áp dụng…' : 'Nhật ký, mã phiếu hoặc ghi chú…'}
                      value={item.note} onChange={(e) => setCheck(key, 'note', e.target.value)} />
                    : item.note
                      ? <p className="nce-checklist-evidence">{item.note}</p>
                      : needsNote && <p className="nce-checklist-required">Chưa ghi bằng chứng / lý do</p>}
                </li>
              );
            })}
          </ul>
          </div>
          {editor.formActions(validateChecks)}
        </>
      )}
    </Section>
  );
}
