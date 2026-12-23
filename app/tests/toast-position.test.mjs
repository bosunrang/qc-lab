import assert from 'node:assert/strict';
import test from 'node:test';
import { toastBottom } from '../renderer/lib/toast-position.ts';

const stack = { left: 1100, right: 1346, height: 44 };
const bar = (top, bottom, left = 300, right = 1340) => ({ left, right, top, bottom });

test('thông báo ở góc dưới phải khi không vướng thanh nút', () => {
  assert.equal(toastBottom(768, 20, stack, []), 20);
  assert.equal(toastBottom(768, 20, stack, [bar(300, 360)]), 20, 'thanh nút ở xa');
  assert.equal(toastBottom(768, 20, stack, [bar(707, 768, 300, 1000)]), 20, 'thanh nút không cùng cột');
});

test('thông báo đứng trên thanh nút, kể cả khi có hai thanh sát nhau', () => {
  assert.equal(toastBottom(768, 20, stack, [bar(707, 768)]), 768 - 697);
  assert.equal(toastBottom(768, 20, stack, [bar(640, 690), bar(707, 768)]), 768 - 630);
});

test('không đủ chỗ phía trên thì giữ vị trí mặc định, không đẩy thông báo ra ngoài', () => {
  assert.equal(toastBottom(200, 20, stack, [bar(30, 200)]), 20);
});
