import { useId, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { vnDate } from '../lib/format';
import { openDatePicker } from '../state/date-picker-store';
import { FIELD_EDIT_EVENT } from '../lib/modal-close';

export function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x={4} y={5} width={16} height={16} rx={2} /><path d="M8 3v4M16 3v4M4 10h16" />
    </svg>
  );
}

/** ISO `yyyy-mm-dd` → `dd/mm/yyyy` để hiện, qua `vnDate()`; giá trị khác
 * giữ nguyên. */
export function formatDateDisplay(value: unknown): string {
  if (!value) return '';
  return vnDate(String(value));
}

/** Người dùng gõ tay → ISO. Nhận `dd/mm/yyyy`, `d/m/yyyy` (và cả `-`/`.`
 * thay `/`) lẫn ISO sẵn; chuỗi không phải ngày hợp lệ trả về ''. Kiểm cả
 * ngày có thật (31/02 không hợp lệ) chứ không chỉ khớp regex. */
export function parseDateInput(value: unknown): string {
  const text = String(value ?? '').trim();
  if (!text) return '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const vn = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/.exec(text);
  const [y, m, d] = iso ? [+iso[1], +iso[2], +iso[3]] : vn ? [+vn[3], +vn[2], +vn[1]] : [0, 0, 0];
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return '';
  const probe = new Date(y, m - 1, d);
  if (probe.getFullYear() !== y || probe.getMonth() !== m - 1 || probe.getDate() !== d) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function DateField({ label, ariaLabel, value, onChange, defaultValue, name, id, disabled, required, suggestedValue, onInvalidText, invalid, describedBy, className = '' }: {
  label?: string; ariaLabel?: string; id?: string; name?: string; disabled?: boolean; className?: string;
  invalid?: boolean; describedBy?: string; required?: boolean;
  /** Ngày gợi ý hiện khi chưa nhập hoặc khi xoá ngày tự chọn. */
  suggestedValue?: string; onInvalidText?: () => void;
  value?: string; onChange?: (value: string) => void; defaultValue?: string;
}) {
  // Không truyền `id` thì tự sinh: có `label` mà ô không có id thì bấm nhãn
  // không focus được ô và trình đọc màn hình không nối nhãn với ô (U7).
  const autoId = useId();
  const inputId = id || autoId;
  const isControlled = value !== undefined;
  const nativeRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLInputElement>(null);
  // Chỉ dùng ở chế độ KHÔNG điều khiển: giữ ISO hiện tại để đồng bộ 2 ô với
  // nhau. Chế độ có điều khiển đọc thẳng từ `value`.
  const [ownIso, setOwnIso] = useState(defaultValue || '');
  const iso = isControlled ? (value || suggestedValue || '') : ownIso;

  // Đổi ngày gợi ý không được thay ô đang gõ hoặc xoá ngày sai đang chờ sửa.
  useLayoutEffect(() => {
    const input = textRef.current;
    if (suggestedValue !== undefined && !value && !invalid && input && input !== document.activeElement) {
      input.value = formatDateDisplay(suggestedValue);
    }
  }, [suggestedValue, value, invalid]);

  function commitText(text: string) {
    const parsed = parseDateInput(text);
    if (text.trim() && !parsed && onInvalidText) { onInvalidText(); return; }
    commit(parsed);
  }

  function commit(nextIso: string) {
    if (!isControlled) setOwnIso(nextIso);
    if (textRef.current) textRef.current.value = formatDateDisplay(nextIso || suggestedValue);
    // Báo modal chứa ô này là người dùng đã sửa form: chọn trên lịch (nằm ngoài
    // khung modal) không phát `input` nào nổi bọt qua modal. Rời ô mà không
    // đổi ngày (blur cũng gọi `commit`) thì không tính là sửa.
    if (nextIso !== iso) textRef.current?.dispatchEvent(new Event(FIELD_EDIT_EVENT, { bubbles: true }));
    // Chỉ lấy nét rồi rời ô không được biến ngày gợi ý thành hạn cố định.
    onChange?.(suggestedValue && !value && nextIso === suggestedValue ? '' : nextIso);
  }

  function openPicker(event: MouseEvent<HTMLElement>) {
    if (!textRef.current || textRef.current.matches(':disabled')) return;
    // `pickDate()` ghi thẳng vào 2 input rồi gọi callback này với ISO — cần
    // `commit()` để chế độ có điều khiển cập nhật React state (chế độ không
    // điều khiển cũng cần, để `ownIso`/ô ẩn khớp nhau).
    openDatePicker(event.currentTarget.parentElement as HTMLElement, textRef.current, nativeRef.current, commit);
  }

  const box = (
    <span className={`datebox ${className}`.trim()}>
      <input ref={textRef} id={inputId} className="date-text" inputMode="numeric" placeholder="dd/mm/yyyy"
        disabled={disabled} aria-required={required} aria-label={ariaLabel ?? label} aria-invalid={invalid || undefined} aria-describedby={describedBy} defaultValue={formatDateDisplay(iso)}
        key={isControlled ? value : undefined}
        onBlur={(e) => commitText(e.target.value)}
        onKeyDown={(e) => {
          // Enter CHỐT ngày đang gõ rồi DỪNG ở đây (preventDefault), không để
          // nổi bọt lên `Modal` — nếu không, modal sẽ lưu TRƯỚC khi `onBlur`
          // kịp commit và ngày vừa gõ bị mất im lặng. Cùng quy ước với ô năm
          // của lịch chọn ngày. Bấm Enter lần nữa mới là lưu modal.
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          commitText(e.currentTarget.value);
        }} />
      <span className="datepick" title={disabled ? undefined : 'Chọn ngày'} onClick={openPicker}><CalendarIcon /></span>
      <input ref={nativeRef} name={name} className="native-date" type="date" lang="vi" title="Chọn ngày"
        disabled={disabled} value={iso} onChange={(e) => commit(e.target.value)} />
    </span>
  );

  if (label === undefined) return box;
  return <div className="field">{label && <label htmlFor={inputId}>{label}{required && <span className="req" aria-hidden="true"> *</span>}</label>}{box}</div>;
}


