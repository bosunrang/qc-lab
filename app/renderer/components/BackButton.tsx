/** Nút quay lại dùng chung. Giữ tên đích cho trình đọc màn hình kể cả khi
 * chú thích giải thích lý do tạm khoá nút. */
export function BackButton({ onBack, label = 'Quay lại', disabled, title }: {
  onBack: () => void; label?: string; disabled?: boolean; title?: string;
}) {
  return (
    <button type="button" className="btn ghost btn-back" onClick={onBack} disabled={disabled}
      aria-label={label} title={title ?? label}>
      <svg className="btn-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 8H2m5-5L2 8l5 5" />
      </svg>
    </button>
  );
}
