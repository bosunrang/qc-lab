import type { ReactElement } from 'react';
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { FormError } from '../lib/field-error';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  cancelAsBack?: boolean;
  danger?: boolean;
  /** Chọn biểu tượng theo thao tác, độc lập với nội dung đã dịch. */
  intent?: 'delete' | 'discard';
  /** Giữ nguyên độ chính xác và đơn vị do màn hình nhập QC cung cấp. */
  qcWarning?: { level: number; value: string; deviation: string };
}
/** Mặc định là thông tin. Dùng `error` khi thao tác thất bại, `warn` để lưu ý trước khi làm
 * tiếp. Lưu thành công thì dùng `showToast()` (toast-store), trừ khi thông báo
 * có thông tin phải đọc kỹ (đường dẫn tệp, bước làm tiếp). */
export interface InfoOptions { title?: string; type?: 'info' | 'warn' | 'success' | 'error' }
export interface ReauthOptions { title?: string; message?: string }
/** Hộp thoại nhiều hơn 2 đường đi (Huỷ + N lựa chọn) — `confirmDialog` chỉ có
 * đúng 2. Dựng khi bảng Mean/SD cần 3 đường: Huỷ / Dự kiến / Lưu và chuyển
 * lô. Trả `key` của nút được bấm, `null` nếu người dùng huỷ. */
export interface ChoiceOption { key: string; label: string; variant?: 'teal' | 'ghost' | 'danger'; hint?: string }
export interface ChoiceOptions { title?: string; message: string; options: ChoiceOption[]; cancelLabel?: string }
/** Hỏi một lý do bằng chữ trước khi làm tiếp (vd nhập lùi ngày làm đổi kết
 * luận lần chạy đã có). Trả lý do đã cắt khoảng trắng, `null` nếu huỷ. */
export interface ReasonOptions { title?: string; message: string; label?: string; minLength: number; confirmLabel?: string; placeholder?: string }

export type OpenDialog =
  | { kind: 'confirm'; opts: ConfirmOptions; resolve: (v: boolean) => void }
  | { kind: 'info'; message: string | ReactElement; opts: InfoOptions; resolve: () => void }
  | { kind: 'reauth'; opts: ReauthOptions; resolve: (v: boolean) => void }
  | { kind: 'choice'; opts: ChoiceOptions; resolve: (v: string | null) => void }
  | { kind: 'reason'; opts: ReasonOptions; resolve: (v: string | null) => void };

interface DialogStoreShape { dialog: OpenDialog | { kind: 'none' } }

export const dialogStore = createStore<DialogStoreShape>(() => ({ dialog: { kind: 'none' } }));

export function useDialogState() {
  return useStore(dialogStore, (s) => s.dialog);
}

function openDialog<T>(create: (resolve: (value: T) => void) => OpenDialog): Promise<T> {
  return new Promise(resolve => {
    const dialog = create(value => {
      // Kết quả xác thực trả về sau khi huỷ không được đóng hộp thoại mới.
      if (dialogStore.getState().dialog === dialog) {
        dialogStore.setState({ dialog: { kind: 'none' } });
      }
      resolve(value);
    });
    dialogStore.setState({ dialog });
  });
}

export function confirmDialog(message: string, opts: Omit<ConfirmOptions, 'message'> = {}): Promise<boolean> {
  return openDialog(resolve => ({ kind: 'confirm', opts: { message, ...opts }, resolve }));
}

export function infoDialog(message: string | ReactElement, opts: InfoOptions = {}): Promise<void> {
  return openDialog(resolve => ({ kind: 'info', message, opts, resolve }));
}

/** Báo thao tác không thực hiện được — thường là `result.error.message`. */
export function errorDialog(message: string, opts: Omit<InfoOptions, 'type'> = {}): Promise<void> {
  return infoDialog(message, { ...opts, type: 'error' });
}

/** Lỗi nhập liệu giữ viền đỏ và focus tại ô sai; lỗi thao tác dùng hộp thoại
 * chung để luôn nhìn thấy khi biểu mẫu đang cuộn xuống dưới. */
export async function reportFormError(
  error: FormError,
  setFieldError: (error: FormError | null) => void,
  opts: Omit<InfoOptions, 'type'> = {},
): Promise<void> {
  if (error.fields.length) {
    setFieldError(error);
    return;
  }
  setFieldError(null);
  await errorDialog(error.message, { title: 'Chưa lưu được', ...opts });
}

/** Mở dialog xác thực lại mật khẩu người dùng hiện tại — resolve true nếu
 * đúng mật khẩu, false nếu người dùng huỷ. Không throw khi sai mật khẩu, để
 * gọi ở dạng `if (!(await reauthDialog())) return;`. */
export function reauthDialog(opts: ReauthOptions = {}): Promise<boolean> {
  return openDialog(resolve => ({ kind: 'reauth', opts, resolve }));
}

export function choiceDialog(opts: ChoiceOptions): Promise<string | null> {
  return openDialog(resolve => ({ kind: 'choice', opts, resolve }));
}

export function reasonDialog(opts: ReasonOptions): Promise<string | null> {
  return openDialog(resolve => ({ kind: 'reason', opts, resolve }));
}

export function closeDialog(): void {
  const { dialog } = dialogStore.getState();
  switch (dialog.kind) {
    case 'none': return;
    case 'confirm': case 'reauth': return dialog.resolve(false);
    case 'info': return dialog.resolve();
    case 'choice': case 'reason': return dialog.resolve(null);
  }
}

