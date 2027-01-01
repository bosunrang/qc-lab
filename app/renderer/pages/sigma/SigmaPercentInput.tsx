import { useId, useRef, useState, type ReactNode } from 'react';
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
  const [unsaved, setUnsaved] = useState<string | null>(null);
  // Trình duyệt không cho đọc ký tự gõ dở của ô số (dấu âm, số mũ), nên giữ
  // nguyên ô đang gõ để sửa tiếp thay vì trả về số cũ. Khi quay lại ô thì lấy
  // kỳ mới nhất, vì ô khác của cùng kỳ có thể vừa được lưu.
  const [invalid, setInvalid] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const cv = kind === 'cv';
  const current = editablePercent(value);

  // Giữ đúng kỳ lúc bắt đầu nhập. Bản cập nhật từ máy khác có thể đến trong
  // lúc ô đang được sửa, kể cả khi giá trị của chính ô này không thay đổi.
  const field = <input ref={input} className="sg-number" type="number" step="any" value={draft?.value ?? current}
    placeholder={cv ? 'CV%' : 'Bias%'} disabled={disabled} aria-label={`${cv ? 'CV IQC' : 'Bias EQA'} mức ${level}`}
    aria-invalid={invalid || undefined} aria-describedby={invalid ? errorId : undefined}
    onFocus={() => setDraft({ commit: beginEdit(period), value: draft?.value ?? current, initial: current })}
    onChange={(event) => setDraft({ commit: draft?.commit ?? beginEdit(period), initial: draft?.initial ?? current, value: event.currentTarget.value })}
    onBlur={(event) => {
      // Số gõ dở cũng cho chuỗi rỗng, không được hiểu là xoá giá trị.
      const { value, validity } = event.currentTarget;
      setInvalid(validity.badInput);
      if (validity.badInput) return;
      setDraft(null);
      if (draft && value !== draft.initial) {
        void draft.commit(base => onCommit(kind, base, level, value)).then(result => {
          if (result === 'rejected') setUnsaved(value);
          else if (result) setUnsaved(null);
        }).catch(() => {
          setUnsaved(value);
          void errorDialog('Chưa xác nhận được kết quả lưu. Kiểm tra kỳ Sigma trước khi nhập lại bản nháp.');
        });
      }
    }} />;
  return <div className="sg-level-input-row">
    <div className="sg-percent-field">{field}{children}</div>
    {invalid && <span id={errorId} className="field-error" role="alert">Số chưa hợp lệ, chưa lưu.{current && ` Giá trị đã lưu: ${current}`}</span>}
    {unsaved != null && <button type="button" className="btn ghost sg-retry-draft" disabled={disabled}
      title="Đưa lại số chưa lưu vào ô để đối chiếu hoặc sửa trước khi lưu"
      onClick={() => {
        input.current?.focus();
        setDraft({ commit: beginEdit(period), initial: current, value: unsaved });
        setUnsaved(null);
      }}>Nhập lại {unsaved || '(trống)'}</button>}
  </div>;
}
