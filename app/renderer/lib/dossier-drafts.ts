import type { NceStage } from '../pages/actions/workflow';
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { useBlocker } from 'react-router-dom';
import { confirmDialog } from '../state/dialog-store';

// Chỉ giữ dấu hiệu có thay đổi. Nội dung nháp vẫn thuộc từng biểu mẫu,
// kể cả khi người dùng ẩn bước đang sửa hoặc mở nhiều bước cùng lúc.
const edits = new Map<symbol, NceStage>();
const listeners = new Set<() => void>();
let steps: readonly NceStage[] = [];
function publish() {
  steps = [...new Set(edits.values())];
  listeners.forEach(notify => notify());
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}
export function useDraftSteps() {
  return useSyncExternalStore(subscribe, () => steps);
}

export function useDossierDraft(changed: boolean, stage: NceStage) {
  useLayoutEffect(() => {
    if (!changed) return;
    const key = Symbol();
    edits.set(key, stage);
    publish();
    return () => { edits.delete(key); publish(); };
  }, [changed, stage]);
}

export function useDossierForm(form: object | null, stage: NceStage) {
  const original = useRef<string | null>(null);
  const value = form && JSON.stringify(form);
  useLayoutEffect(() => {
    if (value === null || original.current === null) original.current = value;
  }, [value]);
  const changed = value !== null && original.current !== null && value !== original.current;
  useDossierDraft(changed, stage);
  return changed;
}

export async function discardDossierForm(changed: boolean, discard: () => void) {
  if (!changed || await confirmDialog('Các thay đổi chưa lưu trong phần này sẽ bị bỏ. Bản nháp ở các phần khác vẫn được giữ.', {
    title: 'Bỏ thay đổi chưa lưu?', intent: 'discard', confirmLabel: 'Bỏ thay đổi', cancelLabel: 'Tiếp tục sửa', danger: true,
  })) discard();
}

export function confirmLeaveDossier() {
  return edits.size === 0 || confirmDialog('Rời hồ sơ sẽ bỏ các thay đổi chưa lưu ở tất cả các bước.', {
    title: 'Bỏ thay đổi chưa lưu?', intent: 'discard', confirmLabel: 'Bỏ thay đổi', cancelLabel: 'Tiếp tục sửa', danger: true,
  });
}

export function useDossierLeave() {
  const blocker = useBlocker(() => edits.size > 0);
  const asking = useRef(false);
  useEffect(() => {
    if (blocker.state !== 'blocked' || asking.current) return;
    asking.current = true;
    void Promise.resolve(confirmLeaveDossier()).then(leave => {
      asking.current = false;
      if (leave) blocker.proceed();
      else blocker.reset();
    });
  }, [blocker]);
  useEffect(() => {
    // Cửa sổ Electron được ẩn xuống khay khi đóng. Trình duyệt cần
    // cảnh báo riêng khi tải lại trang hoặc đóng thẻ.
    if (location.protocol === 'file:') return;
    const warn = (event: BeforeUnloadEvent) => {
      if (!edits.size) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
}
