import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import colorNames from 'color-name';
import jsxSource from '../scripts/jsx-source.cjs';

const { parseJsx, writtenValues, inlineProperties, visitJsxAttributes } = jsxSource;
const RENDERER = fileURLToPath(new URL('../renderer/', import.meta.url));
const SVG_PAINT = new Set(['fill', 'stroke', 'color', 'stop-color', 'flood-color', 'lighting-color']);
const COLOR_PROPERTY = /(?:color$|^(?:--|background|border|outline|fill$|stroke$|box-shadow$|text-shadow$|text-decoration$|filter$))/;
const SPACE_PROPERTY = /^(?:(?:scroll-)?(?:margin|padding)(?:-|$)|(?:row-|column-)?gap$)/;
const RAW_COLOR = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|device-cmyk)\s*\(/i;
const NUMBER = /(?<![\w.-])[+-]?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?/gi;

// Giữ fallback để bắt cả giá trị thô ẩn trong var(--token, ...).
function withoutTokenNames(value) {
  return value.replace(/\bvar\(\s*--[\w-]+/gi, 'var(');
}

function hasRawColor(value) {
  const paint = withoutTokenNames(value).replace(/\burl\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\)/gi, '');
  return RAW_COLOR.test(paint) || (paint.toLowerCase().match(/[-\w]+/g) ?? []).some(word => Object.hasOwn(colorNames, word));
}

function cssName(property) {
  return property.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
}

function jsxDesignViolations(file, source) {
  const tree = parseJsx(file, source);
  const violations = [];
  const check = (property, expression) => {
    const checksColor = SVG_PAINT.has(property) || COLOR_PROPERTY.test(property);
    const checksSpacing = SPACE_PROPERTY.test(property);
    if (!checksColor && !checksSpacing) return;
    const line = tree.getLineAndCharacterOfPosition(expression.getStart(tree)).line + 1;
    for (const text of writtenValues(expression)) {
      const color = checksColor && hasRawColor(text);
      const spacing = checksSpacing && Array.from(withoutTokenNames(text).matchAll(NUMBER)).some(match => Number(match[0]) !== 0);
      if (color || spacing) violations.push({ property, value: text, line });
    }
  };
  visitJsxAttributes(tree, (name, value) => {
    const property = cssName(name);
    if (name === 'style') inlineProperties(value, (key, expression) => check(cssName(key), expression));
    else if (SVG_PAINT.has(property)) check(property, value);
  });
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

test('JSX của renderer dùng chung nguồn màu và khoảng cách', () => {
  const errors = readdirSync(RENDERER, { recursive: true, withFileTypes: true }).flatMap(entry => {
    if (!entry.isFile() || !/\.[jt]sx$/.test(entry.name)) return [];
    const file = path.join(entry.parentPath, entry.name);
    return jsxDesignViolations(file, readFileSync(file, 'utf8')).map(({ property, value, line }) =>
      path.relative(RENDERER, file) + ':' + line + ': ' + property + ' = ' + value);
  });
  assert.deepEqual(errors, [], 'dùng token khoảng cách hoặc màu dùng chung cho khai báo viết trực tiếp trong JSX');
});
