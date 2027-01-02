/** Giữ nhãn và số đếm trên cùng dòng, chỉ tô màu số theo kết luận. */
export function ResultFilterButton({ label, count, tone, active, onClick }: {
  label: string;
  count: number;
  tone: 'ok' | 'warn' | 'rej' | 'all';
  active: boolean;
  onClick: () => void;
}) {
  return <button type="button" className={active ? 'on' : ''} aria-pressed={active} onClick={onClick}>
    <span>{label} (<span data-count-tone={tone}>{count}</span>)</span>
  </button>;
}
