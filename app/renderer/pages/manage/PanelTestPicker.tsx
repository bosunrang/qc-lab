import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { Dropdown } from '../../components/Dropdown';
import { FIELD_EDIT_EVENT } from '../../lib/modal-close';
import type { Test } from '../../../shared/qc-api';
import { EmptyState, RequiredMark } from './shared';

type Preview = { from: number; to: number; height: number; offset: number };

// Giữ nguyên các hàng trong DOM trong lúc kéo để không mất sự kiện con trỏ.
// Chỉ đổi thứ tự thật khi thả. Vị trí hiển thị và số thứ tự cùng đổi theo.
function placement(index: number, preview: Preview | null) {
  if (preview) {
    const { from, to, height, offset } = preview;
    if (index === from) return { position: to, shift: offset };
    if (index > from && index <= to) return { position: index - 1, shift: -height };
    if (index < from && index >= to) return { position: index + 1, shift: height };
  }
  return { position: index, shift: 0 };
}

function MoveHandle({ name, index, count, onPreview, onMove }: {
  name: string; index: number; count: number;
  onPreview: (value: Preview | null) => void;
  onMove: (to: number) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const cancel = useRef<(() => void) | null>(null);
  const dragged = useRef(false);
  useEffect(() => () => cancel.current?.(), []);

  function move(to: number) {
    setOpen(false);
    if (to >= 0 && to < count && to !== index) onMove(to);
    requestAnimationFrame(() => {
      trigger.current?.focus({ preventScroll: true });
      trigger.current?.scrollIntoView({ block: 'nearest' });
    });
  }

  function start(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || cancel.current) return;
    const button = event.currentTarget;
    const viewport = button.closest<HTMLElement>('.panel-order-scroll')!;
    const rows = Array.from(viewport.querySelectorAll('li')).slice(0, count);
    const heights = rows.map(row => row.getBoundingClientRect().height);
    const firstY = event.clientY, scroll = viewport.scrollTop;
    const bounds = viewport.getBoundingClientRect();
    const top = bounds.top + viewport.querySelector('.panel-order-columns')!.getBoundingClientRect().height;
    const lastScroll = Math.max(0, rows[count - 1].getBoundingClientRect().bottom - bounds.bottom + scroll);
    const min = -heights.slice(0, index).reduce((a, b) => a + b, 0);
    const max = heights.slice(index + 1).reduce((a, b) => a + b, 0);
    let y = firstY, to = index, frame = 0;
    dragged.current = false;
    button.setPointerCapture(event.pointerId);

    function update() {
      // Đo từng hàng vì tên dài có thể xuống dòng. Đổi chỗ khi vượt nửa hàng kế tiếp.
      const offset = Math.max(min, Math.min(max, y - firstY + viewport.scrollTop - scroll));
      const step = offset < 0 ? -1 : 1;
      let distance = Math.abs(offset);
      to = index;
      while (to + step >= 0 && to + step < count && distance >= heights[to + step] / 2) {
        to += step;
        distance -= heights[to];
      }
      onPreview({ from: index, to, height: heights[index], offset });
    }
    function autoScroll() {
      frame = 0;
      const speed = y < top + 28 ? -10 : y > bounds.bottom - 28 ? 10 : 0;
      const before = viewport.scrollTop;
      if (!speed || (speed > 0 && before >= lastScroll)) return;
      viewport.scrollTop = speed > 0 ? Math.min(lastScroll, before + speed) : before + speed;
      if (viewport.scrollTop !== before) {
        update();
        frame = requestAnimationFrame(autoScroll);
      }
    }
    function track(e: globalThis.PointerEvent) {
      if (e.pointerId !== event.pointerId) return;
      y = e.clientY;
      if (!dragged.current && Math.abs(y - firstY) < 4) return;
      dragged.current = true;
      setOpen(false);
      update();
      if (!frame) frame = requestAnimationFrame(autoScroll);
    }
    function stop() {
      cancelAnimationFrame(frame);
      button.removeEventListener('pointermove', track);
      button.removeEventListener('pointerup', drop);
      button.removeEventListener('lostpointercapture', stop);
      if (button.hasPointerCapture(event.pointerId)) button.releasePointerCapture(event.pointerId);
      cancel.current = null;
      onPreview(null);
    }
    function drop(e: globalThis.PointerEvent) {
      if (e.pointerId !== event.pointerId) return;
      track(e);
      stop();
      if (dragged.current) move(to);
    }
    cancel.current = stop;
    button.addEventListener('pointermove', track);
    button.addEventListener('pointerup', drop);
    button.addEventListener('lostpointercapture', stop);
  }

  const label = 'Di chuyển ' + name;
  return <div className="panel-order-handle" onBlur={e => {
    if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
  }} onKeyDown={e => {
    if (e.key === 'Escape' && (open || cancel.current)) {
      e.preventDefault();
      cancel.current?.();
      setOpen(false);
      trigger.current?.focus();
    }
  }}>
    <button type="button" ref={trigger} disabled={count < 2} aria-label={label} aria-expanded={open}
      aria-controls={open ? menuId : undefined} aria-keyshortcuts="ArrowUp ArrowDown Home End"
      onPointerDown={start} onClick={e => { if (!e.detail || !dragged.current) setOpen(!open); }}
      onKeyDown={e => {
        const keys: Record<string, number> = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: count - 1 };
        if (Object.hasOwn(keys, e.key)) {
          e.preventDefault();
          if (!cancel.current) move(keys[e.key]);
        }
      }}>
      <svg width="16" height="20" viewBox="0 0 16 20" fill="currentColor" aria-hidden="true">
        {[4, 10, 16].map(y => <g key={y}><circle cx="5" cy={y} r="1.6" /><circle cx="11" cy={y} r="1.6" /></g>)}
      </svg>
    </button>
    {open && <Dropdown anchor={trigger} id={menuId} role="group" label={label}>
      <button type="button" disabled={!index} onClick={() => move(0)}>Đưa lên đầu</button>
      <button type="button" disabled={!index} onClick={() => move(index - 1)}>Lên một vị trí</button>
      <button type="button" disabled={index === count - 1} onClick={() => move(index + 1)}>Xuống một vị trí</button>
      <button type="button" disabled={index === count - 1} onClick={() => move(count - 1)}>Đưa xuống cuối</button>
    </Dropdown>}
  </div>;
}

export function PanelTestPicker({ tests, selected, onChange }: {
  tests: Test[]; selected: string[]; onChange: (ids: string[]) => void;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [message, setMessage] = useState('');
  const group = useRef<HTMLDivElement>(null);
  const byId = new Map(tests.map(t => [t.id, t]));
  const included = new Set(selected);
  const rows = [...selected, ...tests.filter(t => !included.has(t.id)).map(t => t.id)];
  function move(from: number, to: number) {
    const next = selected.slice();
    const [id] = next.splice(from, 1);
    next.splice(to, 0, id);
    onChange(next);
    group.current?.dispatchEvent(new Event(FIELD_EDIT_EVENT, { bubbles: true }));
    setMessage(`${byId.get(id)?.name || id} ở vị trí ${to + 1} trên ${next.length}`);
  }
  return <div className="panel-test-picker" ref={group} role="group" aria-labelledby="panel-test-label">
    <div className="panel-order-heading">
      <span id="panel-test-label">Xét nghiệm trong panel <span>({selected.length})</span><RequiredMark /></span>
      {selected.length > 1 && <span className="panel-order-hint">
        <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M5 2v14m-3-3 3 3 3-3M13 16V2m-3 3 3-3 3 3" />
        </svg>Kéo để đổi thứ tự
      </span>}
    </div>
    {!rows.length ? <EmptyState size="compact">Máy này chưa có xét nghiệm.</EmptyState> :
      <div className="panel-order-scroll">
        <div className="panel-order-columns" aria-hidden="true">
          <span /><span>STT</span><span>Xét nghiệm</span><span>Đơn vị</span><span>Chọn</span>
        </div>
        <ol aria-labelledby="panel-test-label">
          {rows.map((id, index) => {
            const test = byId.get(id);
            const name = test?.name || id;
            const checked = included.has(id);
            const { position, shift } = placement(index, preview);
            return <li key={id} className={preview?.from === index ? 'is-selected panel-moving' : undefined}
              style={shift ? { transform: `translateY(${shift}px)` } : undefined}>
              <div>{checked && <MoveHandle name={name} index={index} count={selected.length} onPreview={setPreview} onMove={to => move(index, to)} />}</div>
              <span className="panel-position">{checked ? String(position + 1).padStart(2, '0') : '—'}</span>
              <span className="panel-test-name">{name}</span>
              <span>{test?.unit || '—'}</span>
              <label><input type="checkbox" data-field="testIds" checked={checked} aria-label={'Chọn ' + name}
                onChange={e => onChange(e.target.checked ? [...selected, id] : selected.filter(item => item !== id))} /></label>
            </li>;
          })}
        </ol>
      </div>}
    <span className="sr-only" role="status">{message}</span>
  </div>;
}
