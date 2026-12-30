import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { TrashIcon } from './BtnIcons';

const ICON_PATHS = {
  compare: <path d="M3 7h18l-4-4M21 17H3l4 4" />,
  chart: <path d="M3 3v18h18M6 15l4-5 4 3 6-8" />,
  previous: <path d="m15 18-6-6 6-6" />,
  next: <path d="m9 6 6 6-6 6" />,
  pause: <><rect x="3" y="3" width="18" height="18" rx="5" /><path d="M9.5 9v6m5-6v6" /></>,
  play: <><circle cx="12" cy="12" r="9" /><path d="m10 8 6 4-6 4Z" /></>,
  detail: <path d="M3 5h7m4 0h7M14 3v4M3 12h5m4 0h9M8 10v4M3 19h9m4 0h5M16 17v4" />,
  edit: <><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" /></>,
  // KeyRound của Lucide, cùng mẫu với trang Người dùng của app Hợp đồng.
  key: <>
    <path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" />
    <circle cx="16.5" cy="7.5" r=".5" fill="currentColor" />
  </>,
  lock: <><rect x="4.5" y="10.5" width="15" height="11" rx="3" /><path d="M7.5 10.5V7a4.5 4.5 0 0 1 9 0v3.5" /><circle cx="12" cy="16" r="1.35" fill="currentColor" stroke="none" /></>,
  unlock: <><rect x="4.5" y="10.5" width="15" height="11" rx="3" /><path d="M7.5 10.5V7a4.5 4.5 0 0 1 9 0" /><circle cx="12" cy="16" r="1.35" fill="currentColor" stroke="none" /></>,
} satisfies Record<string, ReactNode>;

type RowActionKind = keyof typeof ICON_PATHS | 'delete';
type RowActionButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  kind: RowActionKind;
  label: string;
};

export function RowActionIcon({ kind }: { kind: RowActionKind }) {
  if (kind === 'delete') return <TrashIcon />;
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICON_PATHS[kind]}
    </svg>
  );
}

/** Nút có biểu tượng trong hàng dữ liệu, dùng nhãn chung cho chú giải và trình đọc màn hình. */
export function RowActionButton({ kind, label, className = '', title, type = 'button', ...props }: RowActionButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={`row-action${kind === 'delete' ? ' is-danger' : kind === 'detail' ? ' is-detail' : ''}${className ? ` ${className}` : ''}`}
      title={title || label}
      aria-label={props['aria-label'] || label}
    >
      <RowActionIcon kind={kind} />
    </button>
  );
}


