import assert from 'node:assert/strict';
import test from 'node:test';
import { previewMode } from '../renderer/browser-mock/preview-mode.ts';

test('mở 5174 mặc định dùng dữ liệu gốc trên cả localhost và địa chỉ IP', () => {
  assert.equal(previewMode(new URL('http://localhost:5174/')), 'preview');
  assert.equal(previewMode(new URL('http://127.0.0.1:5174/')), 'preview');
  assert.equal(previewMode(new URL('http://127.0.0.1:5174/?src=link#/entry')), 'preview');
  assert.equal(previewMode(new URL('http://localhost:5175/')), 'preview');
});

test('giữ các lựa chọn dữ liệu riêng trên cổng 5174', () => {
  for (const mode of ['lab', 'qc', 'preview']) {
    assert.equal(previewMode(new URL(`http://localhost:5174/?demo=${mode}#/dashboard`)), mode);
  }
  assert.equal(previewMode(new URL('http://localhost:5174/?demo=unknown')), 'preview');
  assert.equal(previewMode(new URL('http://localhost:5174/?demo=year#/dashboard')), 'preview');
});
