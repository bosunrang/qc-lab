import { useRef, useState, type ReactNode } from 'react';
import type { SigmaPeriodView } from '../../../shared/qc-api';
import { editablePercent, type CommitPercent } from './sigma-period-changes';
import { errorDialog } from '../../state/dialog-store';
import type { createSigmaEditQueue } from './sigma-edit-queue';

export function SigmaPercentInput({ period, level, value, kind, disabled, beginEdit, onCommit, children }: {
  period: SigmaPeriodView;
  level: number;
  value: number | null;
  kind: 'cv' | 'bias';
  disabled: boolean;
  children?: ReactNode;
  beginEdit: ReturnType<typeof createSigmaEditQueue>;
  onCommit: CommitPercent;
}) {
  const [draft, setDraft] = useState<{ commit: ReturnType<typeof beginEdit>; value: string; initial: string } | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const cv = kind === 'cv';
  const current = editablePercent(value);

  // Giữ đúng kỳ lúc bắt đầu nhập. Bản cập nhật từ máy khác có thể đến trong
  // lúc ô đang được sửa, kể cả khi giá trị của chính ô này không thay đổi.
  const field = <input ref={input} className="sg-number" type="number" step="any" value={draft?.value ?? current}
    placeholder={cv ? 'CV%' : 'Bias%'} disabled={disabled} aria-label={`${cv ? 'CV IQC' : 'Bias EQA'} mức ${level}`}
    onFocus={() => setDraft({ commit: beginEdit(period), value: current, initial: current })}
    onChange={(event) => setDraft({ commit: draft?.commit ?? beginEdit(period), initial: draft?.initial ?? current, value: event.currentTarget.value })}
    onBlur={(event) => {
      // Trình duyệt cũng trả chuỗi rỗng khi người dùng gõ dở dấu âm hoặc số mũ.
      const invalid = event.currentTarget.validity.badInput;
      const value = event.currentTarget.value;
      setDraft(null);
      if (draft && !invalid && value !== draft.initial) {
        void draft.commit(base => onCommit(kind, base, level, value)).then(result => {
          if (result === 'conflict') setConflict(value);
          else if (result) setConflict(null);
        }).catch(() => {
          setConflict(value);
          void errorDialog('Chưa xác nhận được kết quả lưu. Kiểm tra kỳ Sigma trước khi nhập lại bản nháp.');
        });
      }
    }} />;
  return <div className="sg-level-input-row">
    <div className="sg-percent-field">{field}{children}</div>
    {conflict != null && <button type="button" className="btn ghost sg-retry-draft" disabled={disabled}
      title="Đưa lại bản nháp vào ô để đối chiếu với giá trị mới trước khi lưu"
      onClick={() => {
        input.current?.focus();
        setDraft({ commit: beginEdit(period), initial: current, value: conflict });
        setConflict(null);
      }}>Nhập lại {conflict || '(trống)'}</button>}
  </div>;
}
