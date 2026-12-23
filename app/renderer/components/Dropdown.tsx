import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';

/** Neo danh sách vào ô mở trên lớp nổi để tránh bị cắt bởi khung cuộn.
 * Giữ nguyên vị trí trong DOM để hộp thoại vẫn quản lý được bàn phím. */
export function Dropdown({ anchor, id, label, role = 'listbox', children }: {
  anchor: RefObject<HTMLElement | null>; id: string; label: string; role?: 'listbox' | 'group'; children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current;
    const source = anchor.current;
    if (!menu || !source) return;
    menu.showPopover({ source });
    return () => {
      if (menu.matches(':popover-open')) menu.hidePopover();
    };
  }, [anchor]);

  return <div ref={ref} popover="manual" id={id} role={role} aria-label={label}
    className={role === 'listbox' ? 'search-select-menu' : 'dropdown-actions more-actions-list'}>
    {children}
  </div>;
}
