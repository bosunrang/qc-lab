import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { finishDecimalText, isPartialDecimal, normalizeDecimalText, sameDecimal } from '../renderer/lib/decimal-text.ts';

test('dấu phẩy gõ vào ô số là dấu thập phân, không bị bỏ', () => {
  for (const [raw, want] of [['5,2', '5.2'], ['5.2', '5.2'], ['0,05', '0.05'], ['-1,5', '-1.5'], ['5,', '5.'], [',5', '.5'],
    ['5.2,', '5.2'], ['5,2.', '5.2'], ['12a', '12'], ['5-', '5'], ['', '']]) {
    assert.equal(normalizeDecimalText(raw), want, raw);
  }
});

test('dán số có dấu ngăn hàng nghìn theo cả hai kiểu viết', () => {
  for (const [raw, want] of [['1.234,5', '1234.5'], ['1,234.5', '1234.5'], ['1.234.567', '1234567'], ['1,234,567', '1234567'],
    [' 5,2 ', '5.2'], ['−2,5', '-2.5'], ['1.234.567,8', '1234567.8']]) {
    assert.equal(normalizeDecimalText(raw, true), want, raw);
  }
});

test('giữ chữ đang gõ khi vẫn là cùng một số', () => {
  assert.equal(sameDecimal('5.', 5), true);
  assert.equal(sameDecimal('0.50', 0.5), true);
  assert.equal(sameDecimal('-', null), true);
  assert.equal(sameDecimal('', ''), true);
  assert.equal(sameDecimal('5', 6), false);
  assert.equal(sameDecimal('5', null), false);
  assert.equal(isPartialDecimal('-'), true);
  assert.equal(isPartialDecimal('-0'), false);
});

test('ô số lẻ luôn dùng DecimalInput, không dùng type="number"', () => {
  const root = join(import.meta.dirname, '../renderer');
  for (const file of readdirSync(root, { recursive: true }).filter(name => name.endsWith('.tsx'))) {
    const source = readFileSync(join(root, file), 'utf8');
    assert.doesNotMatch(source, /step="(?:any|0?\.\d+)"/, file);
  }
});

test('rời ô cặp đo thì lưu số đã gõ xong, giữ số 0 cuối', () => {
  for (const [text, want] of [['5.', '5'], ['-5.', '-5'], ['5.0', '5.0'], ['5.20', '5.20'], ['.', '.'], ['', '']]) {
    assert.equal(finishDecimalText(text), want, text);
  }
  const source = readFileSync(new URL('../renderer/pages/ReagentPairs.tsx', import.meta.url), 'utf8');
  assert.match(source, /onBlur=[\s\S]*?commitRows\(rows\.map\([\s\S]*?finishDecimalText\(pair\[0\]\), finishDecimalText\(pair\[1\]\)/);
});
