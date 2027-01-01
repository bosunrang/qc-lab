import { Fragment, useId, useRef, useState, type ReactNode } from 'react';
import { Dropdown } from './Dropdown';
import { useAsyncAction } from './AsyncButton';

interface MenuAction {
  label: string;
  icon: ReactNode;
  title?: string;
  disabled?: boolean;
  separate?: boolean;
  danger?: boolean;
  run: () => void | Promise<void>;
}

/** Menu trên thanh công cụ hoặc cuối hàng dữ liệu. Mỗi hàng có nhãn riêng để phân biệt khi dùng bàn phím. */
export function MoreActions({ label, items, variant = 'toolbar', children }: {
  label: string; items: MenuAction[]; variant?: 'toolbar' | 'row';
  children?: ReactNode;
}) {
  const triggerLabel = variant === 'row' || children ? label : 'Thêm thao tác';
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const { busy, run } = useAsyncAction((item: MenuAction) => item.run());
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  return <div className="more-actions" onBlur={e => {
    if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
  }} onKeyDown={e => {
    if (open && e.key === 'Escape') { e.stopPropagation(); close(); }
  }}>
    <button type="button" className={variant === 'row' ? 'more-actions-trigger is-row' : children ? 'btn ghost' : 'btn ghost more-actions-trigger'} ref={trigger}
      aria-label={triggerLabel} title={busy ? 'Đang xử lý…' : triggerLabel}
      aria-expanded={open} aria-controls={open ? id : undefined} aria-busy={busy}
      aria-disabled={busy} onClick={() => { if (!busy) setOpen(!open); }}>
      {children ?? <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
      </svg>}
    </button>
    {open && <Dropdown anchor={trigger} id={id} role="group" label={label}>
      {items.map(item => <Fragment key={item.label}>
        {item.separate && <div className="more-actions-divider" role="separator" />}
        <button type="button" className={item.danger ? 'is-danger' : undefined}
          title={item.title} disabled={item.disabled} onClick={() => { close(); void run(item); }}>
          {item.icon}{item.label}
        </button>
      </Fragment>)}
    </Dropdown>}
  </div>;
}
