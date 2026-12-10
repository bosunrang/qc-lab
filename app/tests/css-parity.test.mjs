import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import parity from '../scripts/css-parity-check.cjs';
import jsxSource from '../scripts/jsx-source.cjs';

const { checkRenderer, classUses, selectorClasses } = parity;
const { parseJsx } = jsxSource;

test('đọc tên class JSX trong nhánh điều kiện, template, mảng và thuộc tính truyền gián tiếp', () => {
  const source = [
    '<div className = "x _base">',
    "  <div className={active ? 'selected' : 'inactive'} />",
    '  <div className={`base${hidden ? " is-hidden" : ""} size-${wide ? "lg" : "sm"} ${value} prefix-${value}`} />',
    "  <div className={['joined', flag && 'marked', name ?? 'fallback'].filter(Boolean).join(' ')} />",
    "  <div {...{ className: 'sized-' + (big ? 'xl' : 'xs') }} />",
    "  <Link className={({ isActive }) => (isActive ? 'on' : 'off')} />",
    '  <p aria-label="ignored">className="not-an-attribute"</p>',
    '</div>',
  ].join('\n');
  const uses = classUses(parseJsx('kiem-tra.tsx', source));
  assert.deepEqual(uses.map(({ cls }) => cls).sort(), [
    'x', '_base', 'selected', 'inactive', 'base', 'is-hidden', 'size-lg', 'size-sm',
    'joined', 'marked', 'fallback', 'sized-xl', 'sized-xs', 'on', 'off',
  ].sort());
  assert.ok(uses.some(({ cls, line }) => cls === 'fallback' && line === 4));
});

test('chỉ tính tên class thuộc selector CSS có khai báo thực', () => {
  const css = String.raw`
    /* Nhắc đến .commented trong chú thích */
    @supports selector(.condition) { .present { color: inherit } }
    @media (width < 800px) { .parent { &:is(.active, .nested\:item) { display: block } } }
    .long-name, [class~="token"], [class="first second"] { padding: 0 }
    [aria-label=".attribute"] { content: '.text' }
    .empty { /* Chưa có khai báo */ }
  `;
  assert.deepEqual([...selectorClasses(css)].sort(), [
    'present', 'parent', 'active', 'nested:item', 'long-name', 'token', 'first', 'second',
  ].sort());
});

test('phát hiện class sai theo vị trí và chỉ tính CSS in tại tệp JSX nạp CSS đó', t => {
  const renderer = mkdtempSync(path.join(tmpdir(), 'qclab-css-parity-'));
  t.after(() => rmSync(renderer, { recursive: true, force: true }));
  for (const dir of ['styles', 'print']) mkdirSync(path.join(renderer, dir));
  const write = (file, content) => writeFileSync(path.join(renderer, file), content, 'utf8');
  write('index.html', '<link href="./styles/app.css" rel="stylesheet">');
  write('styles/app.css', '.shared, .state-ready { color: inherit }');
  write('styles/unlinked.css', '.unlinked { color: inherit }');
  write('print/report.css', '.paper { display: block }');
  write('Report.tsx', `import css from './print/report.css?raw';\nconst report = <div className="shared paper" />;`);
  write('Screen.tsx', [
    `function Screen({ state }: { state: 'ready' | 'missing' }) {`,
    '  return <div className={`shared paper unlinked state-${state}`} />;',
    '}',
  ].join('\n'));
  const { missing } = checkRenderer(renderer);
  assert.deepEqual(missing, [
    { cls: 'paper', file: 'Screen.tsx', line: 2 },
    { cls: 'unlinked', file: 'Screen.tsx', line: 2 },
    { cls: 'state-missing', file: 'Screen.tsx', line: 2 },
  ]);
});

test('các class JSX xác định được của QC Lab đều có quy tắc CSS', () => {
  const { count, missing } = checkRenderer();
  assert.ok(count > 0, 'phải đọc được class JSX trong renderer');
  assert.deepEqual(missing.map(({ file, line, cls }) => `${file}:${line} .${cls}`), []);
});
