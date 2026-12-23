import { useState } from 'react';
import { uid } from '../../../main/domain/text-utils';
import { useFormError } from '../../lib/useFormError';
import { errorDialog } from '../../state/dialog-store';

const fields = Object.fromEntries([
  'name', 'unit', 'sourceCode', 'category', 'supplier', 'day', 'lot', 'expiry', 'quantity',
  'note', 'reason',
].map(key => ['inventory.' + key, key]));
fields['inventory.itemId'] = 'stock-move-item';

export function useInventoryForm(currentRevision: number) {
  const form = useFormError(fields);
  // Giữ mã lệnh khi thử lại sau mất kết nối. Chỉ nhận phiên bản mới khi đã kiểm tra lại.
  const [requestId] = useState(() => uid() + uid());
  const [revision, setRevision] = useState(currentRevision);

  function review() {
    setRevision(currentRevision);
    form.clear();
  }

  async function report(error: { code?: string; message: string }) {
    if (form.handle(error)) return;
    form.clear();
    await errorDialog(error.message, { title: 'Chưa lưu được' });
  }

  return { form, report, review, stale: revision !== currentRevision, requestId, revision };
}
