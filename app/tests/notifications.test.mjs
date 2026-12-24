import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { clearToasts, dismissToast, showToast, toastDuration, toastStore } from '../renderer/state/toast-store.ts';
import {
  choiceDialog, closeDialog, confirmDialog, dialogStore, errorDialog, reasonDialog, reauthDialog, reportFormError,
} from '../renderer/state/dialog-store.ts';

test('dòng báo thành công tự tắt, giữ tối đa 3 dòng', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    for (const text of ['Một', 'Hai', 'Ba', 'Bốn']) showToast(`Đã lưu ${text}.`);
    assert.deepEqual(toastStore.getState().toasts.map((t) => t.message), ['Đã lưu Hai.', 'Đã lưu Ba.', 'Đã lưu Bốn.']);
    dismissToast(toastStore.getState().toasts[0].id);
    assert.equal(toastStore.getState().toasts.length, 2, 'bấm ✕ thì đóng ngay');
    mock.timers.tick(4000);
    assert.equal(toastStore.getState().toasts.length, 0, 'câu ngắn tắt sau 4 giây');
  } finally {
    mock.timers.reset();
  }
});

test('câu trùng thay dòng đang hiện và tính lại thời gian, khác mức thì giữ riêng', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    showToast('Đã lưu hồ sơ NCE.');
    mock.timers.tick(3000);
    showToast('Đã lưu hồ sơ NCE.');
    assert.equal(toastStore.getState().toasts.length, 1);
    mock.timers.tick(3000);
    assert.equal(toastStore.getState().toasts.length, 1, 'hẹn giờ của dòng cũ không tắt dòng mới');
    showToast('Đã lưu hồ sơ NCE.', 'warn');
    assert.deepEqual(toastStore.getState().toasts.map((t) => t.kind), ['ok', 'warn']);
    mock.timers.tick(4000);
    assert.equal(toastStore.getState().toasts.length, 0);
  } finally { mock.timers.reset(); }
});

test('xoá thông báo khi kết thúc phiên, hẹn giờ cũ không làm mất thông báo mới', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    showToast('Đã lưu Mức 1.');
    showToast('Mức 2 cảnh báo.', 'warn');
    mock.timers.tick(1000);
    clearToasts();
    assert.deepEqual(toastStore.getState().toasts, []);
    showToast('Đã lưu Mức 1.');
    mock.timers.tick(3000);
    assert.equal(toastStore.getState().toasts.length, 1);
  } finally { clearToasts(); mock.timers.reset(); }
});

test('thời gian hiện theo độ dài câu, trong khoảng 4–8 giây', () => {
  assert.equal(toastDuration('Đã lưu.'), 4000);
  assert.equal(toastDuration('x'.repeat(100)), 6000);
  assert.equal(toastDuration('x'.repeat(500)), 8000);
});

test('thông báo nhập QC giữ mức cảnh báo và loại bỏ, không hiển thị như lưu thành công', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    showToast('Đã lưu Mức 1.');
    showToast('Mức 1 cảnh báo — 1-2s.', 'warn');
    showToast('Mức 2 vi phạm — 1-3s.', 'rej');
    assert.deepEqual(toastStore.getState().toasts.map((t) => t.kind), ['ok', 'warn', 'rej']);
    mock.timers.tick(8000);
    assert.equal(toastStore.getState().toasts.length, 0);
  } finally { mock.timers.reset(); }
});

test('đóng hộp thoại trả đúng kết quả huỷ cho từng loại', async () => {
  for (const [open, cancelled] of [
    [() => confirmDialog('Xác nhận xoá?'), false],
    [() => reauthDialog(), false],
    [() => choiceDialog({ message: 'Chọn thao tác', options: [{ key: 'save', label: 'Lưu' }] }), null],
    [() => reasonDialog({ message: 'Nhập lý do', minLength: 10 }), null],
  ]) {
    const result = open();
    closeDialog();
    assert.equal(await result, cancelled);
    assert.equal(dialogStore.getState().dialog.kind, 'none');
  }
});

test('kết quả xác thực đến muộn không đóng thông báo lỗi mở sau đó', async () => {
  const auth = reauthDialog();
  const previous = dialogStore.getState().dialog;
  closeDialog();
  const pending = errorDialog('Tên máy xét nghiệm này đã tồn tại.', { title: 'Chưa lưu được' });
  previous.resolve(true);
  assert.equal(await auth, false);
  const dialog = dialogStore.getState().dialog;
  assert.equal(dialog.kind, 'info');
  assert.deepEqual(dialog.opts, { title: 'Chưa lưu được', type: 'error' });
  closeDialog();
  await pending;
});

test('lỗi nhập liệu giữ trường cần focus, không mở hộp thoại', async () => {
  const error = { message: 'Vui lòng nhập tên xét nghiệm.', fields: ['name'] };
  let fieldError = null;
  await reportFormError(error, (value) => { fieldError = value; });
  assert.equal(fieldError, error);
  assert.equal(dialogStore.getState().dialog.kind, 'none');
});

test('lỗi thao tác xoá lỗi đầu form và chờ xác nhận hộp thoại hệ thống', async () => {
  let fieldError = { message: 'Lỗi cũ', fields: ['name'] };
  let completed = false;
  const pending = reportFormError({ message: 'Thao tác không được mở qua mạng nội bộ.', fields: [] }, (value) => { fieldError = value; })
    .then(() => { completed = true; });
  assert.equal(fieldError, null);
  const dialog = dialogStore.getState().dialog;
  assert.equal(dialog.kind, 'info');
  assert.deepEqual(dialog.opts, { title: 'Chưa lưu được', type: 'error' });
  assert.equal(dialog.message, 'Thao tác không được mở qua mạng nội bộ.');
  assert.equal(completed, false, 'chưa cho lưu lại trong khi đang đọc lỗi');
  dialog.resolve();
  await pending;
  assert.equal(dialogStore.getState().dialog.kind, 'none');
  assert.equal(completed, true);
});
