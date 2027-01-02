import { useEffect, useEffectEvent, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { registerLayer } from '../../lib/layer-stack';

// Ngăn đọc dùng chung cho Tổng quan và Khắc phục. Bảng bên dưới vẫn nhận
// thao tác đổi kết quả, còn lịch và hộp thoại mở sau nhận Esc trước ngăn.
export function EqaInspector({ title, label = title, closeLabel, keepOpenOn, className = '', onClose, children }: {
  title: string; label?: string; closeLabel: string; keepOpenOn: string; className?: string;
  onClose: (restoreFocus: boolean) => void; children: ReactNode;
}) {
  const drawer = useRef<HTMLElement>(null);
  const dismiss = useEffectEvent((restoreFocus: boolean) => onClose(restoreFocus));
  useEffect(() => {
    const layer = registerLayer(() => dismiss(true));
    function outside(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Element) || !layer.isTop() || drawer.current?.contains(target)) return;
      if (!target.closest(keepOpenOn)) dismiss(false);
    }
    document.addEventListener('pointerdown', outside, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      layer.release();
    };
  }, [keepOpenOn]);

  const root = document.getElementById('modalRoot');
  if (!root) return null;
  return createPortal(<div className="eqa-inspector-layer">
    <section ref={drawer} className={`eqa-inspector ${className}`.trim()} aria-label={label}>
      <div className="modal-h">
        <h3>{title}</h3>
        <button type="button" className="modal-close" aria-label={closeLabel} title="Đóng (Esc)" onClick={() => onClose(true)}>✕</button>
      </div>
      {children}
    </section>
  </div>, root);
}
