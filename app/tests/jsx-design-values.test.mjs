import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { invalidRole, spacingProperty } from './helpers/css-roles.mjs';
import jsxSource from '../scripts/jsx-source.cjs';
import { FONT_SIZE_TOKENS, TOKEN, validTracking, validWeight } from './helpers/design-tokens.mjs';

const { DYNAMIC, localConstants, parseJsx, writtenValues, inlineProperties, visitJsxAttributes } = jsxSource;
const RENDERER = fileURLToPath(new URL('../renderer/', import.meta.url));
const SVG_PAINT = new Set(['fill', 'stroke', 'color', 'stop-color', 'flood-color', 'lighting-color']);
const FONT_PROPERTY = /^font(?:-size|-weight)?$/;
const NUMBER = /(?<![\w.-])[+-]?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?/gi;

// Giữ fallback để bắt cả giá trị thô ẩn trong var(--token, ...).
function withoutTokenNames(value) {
  return value.replace(/\bvar\(\s*--[\w-]+/gi, 'var(');
}

function cssName(property) {
  return property.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
}

function jsxDesignViolations(file, source) {
  const tree = parseJsx(file, source);
  const resolve = localConstants(tree);
  const violations = [];
  const check = (property, expression) => {
    const checksSpacing = spacingProperty.test(property);
    const line = tree.getLineAndCharacterOfPosition(expression.getStart(tree)).line + 1;
    for (const text of writtenValues(expression, (node, visit) => resolve(node, visit) ?? [DYNAMIC])) {
      const spacing = checksSpacing && Array.from(withoutTokenNames(text).matchAll(NUMBER)).some(match => Number(match[0]) !== 0);
      const font = FONT_PROPERTY.test(property) && (property === 'font-size'
        ? !FONT_SIZE_TOKENS.has(/^var\(\s*(--[\w-]+)\s*\)$/.exec(text)?.[1])
        : !validWeight(property, text));
      if (invalidRole(property, text) || spacing || font || (property === 'letter-spacing' && !validTracking(text)) || Object.hasOwn(TOKEN, property)) violations.push({ property, value: text, line });
    }
  };
  visitJsxAttributes(tree, (name, value) => {
    const property = cssName(name);
    if (name === 'style') inlineProperties(value, (key, expression) => check(cssName(key), expression), resolve);
    else if (SVG_PAINT.has(property) || property === 'letter-spacing' || FONT_PROPERTY.test(property)) check(property, value);
  }, resolve);
  return violations;
}

test('JSX chặn màu và khoảng cách thô trong giá trị trực tiếp, nhánh điều kiện và fallback', () => {
  const source = [
    '<g fill={ok ? "var(--accent)" : "rebeccapurple"} stroke="var(--surface, #abc)">',
    '  <div style={active && ({ margin: "10px 12px 18px", ["paddingInlineStart"]: 7,',
    '    gap: "calc(var(--space-2) + 1rem)", rowGap: "var(--space-1, 4px)",',
    '    ...{ backgroundColor: "rgb(1 2 3)", border: "1px solid red" },',
    '    "--local-accent": "#fff", color: "#" + "abc",',
    '  } as React.CSSProperties)} />',
    '  <stop {...{ stopColor: "oklch(60% .1 200)", style: { columnGap: 8 } }} />',
    '</g>',
  ].join('\n');
  assert.deepEqual(jsxDesignViolations('kiem-tra.tsx', source).map(({ property, value }) => [property, value]), [
    ['fill', 'rebeccapurple'],
    ['stroke', 'var(--surface, #abc)'],
    ['margin', '10px 12px 18px'],
    ['padding-inline-start', '7'],
    ['gap', 'calc(var(--space-2) + 1rem)'],
    ['row-gap', 'var(--space-1, 4px)'],
    ['background-color', 'rgb(1 2 3)'],
    ['border', '1px solid red'],
    ['--local-accent', '#fff'],
    ['color', '#abc'],
    ['stop-color', 'oklch(60% .1 200)'],
    ['column-gap', '8'],
  ]);
});

test('JSX cho phép token, kích thước theo dữ liệu và thuộc tính hình học của SVG', () => {
  const source = [
    '<svg viewBox="0 0 200 100" color="currentColor">',
    '  <path stroke="url(#abc)" fill={zone.color} strokeWidth={1.8} />',
    '  <div style={show ? ({ width: percent + "%", left: point.x,',
    '    margin: "0 auto", paddingTop: 0, gap: "var(--space-2)",',
    '    border: "1px solid var(--surface-border)",',
    '    color: "color-mix(in srgb, var(--accent), transparent)",',
    '    [marginMode]: layoutValue,',
    '    "--eqa-evidence-width": width + "px", "--sg-color": sigmaZone().c,',
    '  } as React.CSSProperties) : undefined}>#abc</div>',
    '</svg>',
  ].join('\n');
  assert.deepEqual(jsxDesignViolations('kiem-tra.tsx', source), []);
});

test('JSX và SVG chỉ dùng token chữ, không ghi đè token hệ thống tại chỗ', () => {
  const source = `<svg style={{ fontSize: 'var(--text-sm)', '--table-head-bg': 'var(--surface)' }}>
    <text letterSpacing=".1em" style={{ letterSpacing: 'var(--tracking-label)' }} />
    <text fontWeight={ok ? 'var(--weight-bold)' : 500} fontSize="14" />
    <text style={{ fontWeight: 'bold', font: '600 14px sans-serif' }} />
    <text font-weight="var(--weight-semibold, 600)" />
  </svg>`;
  assert.deepEqual(jsxDesignViolations('kiem-tra.tsx', source).map(v => v.value),
    ['var(--surface)', '.1em', '500', '14', 'bold', '600 14px sans-serif', 'var(--weight-semibold, 600)']);
});

test('JSX lần theo hằng, bí danh, thuộc tính rút gọn và đối tượng trải theo đúng phạm vi', () => {
  const source = `
    const color = 'red', padding = 13;
    const base = { color, padding } as const;
    const alias = base;
    const palette = { warning: 'oklch(70% .1 60)' };
    const props = { style: { ...alias, backgroundColor: palette.warning, lineHeight: 1.3 } };
    const A = <div {...props} />;
    const bad = { borderRadius: '1rem', gap: 'var(--text-sm)' };
    const B = <div style={bad} />;
    function Safe() {
      const color = 'var(--text-primary)';
      const alias = { color, gap: 'var(--toolbar-gap)' };
      return <div style={alias} />;
    }
  `;
  for (const file of ['kiem-tra.tsx', path.join(RENDERER, 'KiemTra.tsx')]) {
    assert.deepEqual(jsxDesignViolations(file, source).map(v => v.property),
      ['color', 'padding', 'background-color', 'line-height', 'border-radius', 'gap']);
  }
});

test('JSX không đệ quy vô hạn khi biến tham chiếu nhau', () => {
  const source = 'const a = b, b = a; const C = <div style={{ ...a, color: a, margin: 8 }} />;';
  assert.deepEqual(jsxDesignViolations('vong.tsx', source).map(v => v.property), ['margin']);
});

test('JSX của renderer dùng chung nguồn chữ, màu và khoảng cách', () => {
  const errors = readdirSync(RENDERER, { recursive: true, withFileTypes: true }).flatMap(entry => {
    if (!entry.isFile() || !/\.[jt]sx$/.test(entry.name)) return [];
    const file = path.join(entry.parentPath, entry.name);
    return jsxDesignViolations(file, readFileSync(file, 'utf8')).map(({ property, value, line }) =>
      path.relative(RENDERER, file) + ':' + line + ': ' + property + ' = ' + value);
  });
  assert.deepEqual(errors, [], 'dùng token chữ, khoảng cách và màu dùng chung trong JSX');
});
