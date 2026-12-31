// N4.6: thay đổi luật chung được soạn ở màn hình rồi mới lưu một lần.
import assert from 'node:assert/strict';
import test from 'node:test';
import { draftRule, resetRules, toggleRule } from '../renderer/lib/rule-draft.ts';

const rule = (id, on, defaultOn = on) => ({ id, on, defaultOn, custom: on !== defaultOn, desc: '', fix: '', alert: false });
const rules = [rule('1-3s', false, true), rule('10x', false), rule('2-2s', true)];

test('Bật rồi tắt lại không để lại nháp; nhiều luật gộp một nháp theo phiên bản lúc bắt đầu', () => {
  const one = toggleRule(rules[1], true, null, 'v1');
  assert.deepEqual(one, { version: 'v1', reset: false, changes: { '10x': true } });
  assert.equal(toggleRule(rules[1], false, one, 'v1'), null);
  const two = toggleRule(rules[2], false, one, 'v2');
  assert.deepEqual(two, { version: 'v1', reset: false, changes: { '10x': true, '2-2s': false } });
  assert.deepEqual(rules.map(r => draftRule(r, two).on), [false, true, false]);
});

test('Khôi phục bỏ thay đổi đang soạn, hiện mặc định và cho chỉnh tiếp trước khi lưu', () => {
  const reset = resetRules(rules, toggleRule(rules[1], true, null, 'v1'), 'v1');
  assert.deepEqual(reset, { version: 'v1', reset: true, changes: {} });
  assert.deepEqual(rules.map(r => draftRule(r, reset)), [{ on: true, custom: false }, { on: false, custom: false }, { on: true, custom: false }]);
  assert.deepEqual(toggleRule(rules[0], false, reset, 'v1').changes, { '1-3s': false });
  assert.equal(resetRules(rules.slice(1), null, 'v1'), null, 'đang đúng mặc định thì không có gì để lưu');
});
