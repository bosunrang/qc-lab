import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import type { IpcResult } from '../../../shared/qc-api';
import { useLeaveGuard } from '../../lib/leave-guard';
import { confirmDialog, errorDialog } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';
import { Modal } from '../../components/Modal';
import { RestoreIcon } from '../../components/BtnIcons';

type Step = 'edit' | 'review' | 'discard' | 'reset';
const titles = { edit: 'Cấu hình luật Westgard', review: 'Xác nhận thay đổi', discard: 'Bỏ thay đổi chưa lưu?', reset: 'Khôi phục mặc định?' };
const actions = { edit: 'Xem thay đổi', review: 'Lưu thay đổi', discard: 'Bỏ thay đổi', reset: 'Đưa vào bản nháp' };

export interface RuleEditorProps<T> {
  initial: T; live: T | null; error: string; reload: () => void; onClose: () => void;
}

export type ReviewStep = 'reset' | 'review' | 'discard';

export function RuleDrawer({ context, scope, count, ready, stale, error, reload, onClose, compareLatest, canReset, reset,
  resetLabel, saveLabel, save, children, review }: {
  context: string; scope: string; count: number; ready: boolean; stale: boolean; error: string;
  reload: () => void; onClose: () => void; compareLatest: () => void; canReset: boolean; reset: () => void;
  resetLabel: string; saveLabel: string; save: () => Promise<IpcResult<{ version: string }>>;
  children: ReactNode; review: (step: ReviewStep) => ReactNode;
}) {
  const [step, setStep] = useState<Step>('edit');
  const ruleList = useRef<HTMLDivElement>(null);
  const scrollTop = useRef(0);
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  // Khi quay lại từ bước xác nhận, giữ vị trí luật đang sửa.
  useLayoutEffect(() => {
    if (step === 'edit' && ruleList.current) ruleList.current.scrollTop = scrollTop.current;
  }, [step]);

  useLeaveGuard(() => lock.current || count > 0, () => !lock.current && confirmDialog('Các thay đổi luật Westgard chưa lưu sẽ bị bỏ.', {
    title: titles.discard, intent: 'discard', confirmLabel: actions.discard, cancelLabel: 'Tiếp tục sửa', danger: true,
  }));

  function back() {
    if (count) setStep('discard');
    else onClose();
  }

  async function proceed() {
    if (lock.current) return;
    if (step === 'discard') return onClose();
    if (!ready || error || stale) return;
    if (step === 'reset') {
      reset();
      return setStep('edit');
    }
    if (!count) return;
    if (step === 'edit') return setStep('review');
    lock.current = true;
    setSaving(true);
    try {
      const result = await save();
      if (!result.ok) {
        if (result.error.code === 'stale') reload();
        await errorDialog(result.error.message);
        return;
      }
      showToast('Đã lưu cấu hình luật Westgard.');
      onClose();
    } catch (e) {
      await errorDialog(e instanceof Error ? e.message : 'Không lưu được cấu hình.');
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  return <Modal size="lg" placement="right" className="wg-config" title={step === 'reset' ? resetLabel + '?' : titles[step]}
    subtitle={<span className="hint">{context}</span>} guardUnsaved={false} busy={saving} onClose={back}
    footer={
      <div className="wg-config-line wg-config-foot">
        <span className="hint" role="status">{count ? count + ' luật chưa lưu' : 'Chưa có thay đổi'}</span>
        <div className="wg-config-actions">
          <button type="button" className="btn ghost" disabled={saving} onClick={step === 'edit' ? back : () => setStep('edit')}>
            {step === 'edit' ? 'Huỷ' : step === 'discard' ? 'Tiếp tục sửa' : 'Quay lại'}</button>
          <button type="button" className={step === 'discard' ? 'btn danger' : 'btn teal'} onClick={() => void proceed()}
            disabled={saving || (step !== 'discard' && (!ready || !!error || stale || (step !== 'reset' && !count)))}>
            {saving ? 'Đang lưu…' : step === 'review' ? saveLabel : actions[step]}</button>
        </div>
      </div>
    }>
      <div className="wg-config-line wg-config-scope">
        <div className="hint">{scope}</div>
        {step === 'edit' && <button type="button" className="btn ghost sm restore compact" disabled={!canReset || !ready || stale || !!error}
          onClick={() => setStep('reset')}><RestoreIcon />{resetLabel}</button>}
      </div>
      {error ? <div className="alert rej" role="alert">{error} <button className="btn ghost sm" onClick={reload}>Thử lại</button></div>
        : stale && !saving && <div className="alert warn" role="alert">Cấu hình đã thay đổi ở phiên khác. Đối chiếu bản nháp trước khi lưu.
          <button className="btn ghost sm" onClick={() => { compareLatest(); setStep('edit'); }}>Đối chiếu với bản mới</button></div>}
      {step === 'edit' ? <div className="wg-rule-scroll" ref={ruleList}
        onScroll={event => { scrollTop.current = event.currentTarget.scrollTop; }}>
        {children}
      </div> : <div className="wg-confirm">{review(step)}</div>}
  </Modal>;
}
