import { useState } from 'react';
import type { SigmaPeriodView } from '../../../shared/qc-api';
import { editablePercent } from './shared';

export function SigmaPercentInput({ period, level, value, kind, disabled, onCommit }: {
  period: SigmaPeriodView;
  level: number;
  value: number | null;
  kind: 'cv' | 'bias';
  disabled: boolean;
  onCommit: (period: SigmaPeriodView, level: number, value: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<{ period: SigmaPeriodView; value: string } | null>(null);
  const cv = kind === 'cv';
  const current = editablePercent(value);

  // Giữ đúng kỳ lúc bắt đầu nhập. Bản cập nhật từ máy khác có thể đến trong
  // lúc ô đang được sửa, kể cả khi giá trị của chính ô này không thay đổi.
  return <input className="sg-number" type="number" step={cv ? '0.01' : 'any'} value={draft?.value ?? current}
    placeholder={cv ? 'CV%' : 'Bias%'} disabled={disabled} aria-label={`${cv ? 'CV IQC' : 'Bias EQA'} mức ${level}`}
    onFocus={() => setDraft({ period, value: current })}
    onChange={(event) => setDraft({ period: draft?.period ?? period, value: event.currentTarget.value })}
    onBlur={(event) => {
      // Trình duyệt cũng trả chuỗi rỗng khi người dùng gõ dở dấu âm hoặc số mũ.
      const invalid = event.currentTarget.validity.badInput;
      const value = event.currentTarget.value;
      setDraft(null);
      if (draft && !invalid) void onCommit(draft.period, level, value);
    }} />;
}
