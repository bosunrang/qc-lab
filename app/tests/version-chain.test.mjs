import assert from 'node:assert/strict';
import test from 'node:test';
import { createVersionChains } from '../renderer/lib/version-chain.ts';

test('Lần ghi sau vẫn mang phiên bản cũ thì nối vào lần ghi mới nhất của mình', () => {
  const chains = createVersionChains();
  assert.equal(chains.resolve('a', 'v0'), 'v0');
  chains.saved('a', 'v1');
  assert.equal(chains.resolve('a', 'v0'), 'v1');
  chains.saved('a', 'v2');
  assert.equal(chains.resolve('a', 'v1'), 'v2');
  assert.equal(chains.resolve('b', 'v0'), 'v0', 'mỗi hồ sơ một chuỗi riêng');
});

test('Phiên bản do máy khác ghi không được nối và cắt chuỗi cũ', () => {
  const chains = createVersionChains();
  chains.resolve('a', 'v0');
  chains.saved('a', 'v1');
  assert.equal(chains.resolve('a', 'khác'), 'khác');
  chains.saved('a', 'v3');
  // Bản nháp cũ gửi đúng phiên bản của nó để main báo xung đột.
  assert.equal(chains.resolve('a', 'v0'), 'v0');
});

test('Thao tác phải gắn với bản đã xem không bị nối, xung đột thì bắt đầu lại', () => {
  const chains = createVersionChains();
  chains.resolve('a', 'v0');
  chains.saved('a', 'v1');
  assert.equal(chains.resolve('a', 'v0', true), 'v0');
  chains.forget('a');
  assert.equal(chains.resolve('a', 'v0'), 'v0');
});
