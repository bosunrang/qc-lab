import { readFileSync } from 'node:fs';
import { parse } from 'postcss';

export const tokensSrc = readFileSync(new URL('../../renderer/styles/tokens.css', import.meta.url), 'utf8');
export const TOKEN = {};
parse(tokensSrc).walkRules(':root', rule => {
  if (rule.parent.type === 'root') rule.walkDecls(/^--/, decl => { TOKEN[decl.prop] = decl.value; });
});

export function flat(name, depth = 0) {
  const value = TOKEN[name];
  if (depth > 8 || value === undefined) return null;
  const reference = value.match(/^var\((--[a-z0-9-]+)\)$/);
  return reference ? flat(reference[1], depth + 1) : value;
}

function luminance(value) {
  const hex = flat(value) ?? value;
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error('Không đọc được màu ' + value);
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
}

export function contrastRatio(foreground, background) {
  const x = luminance(foreground), y = luminance(background);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// Dùng cùng danh sách cho CSS, style của React và thuộc tính trình bày SVG.
export const FONT_SIZE_TOKENS = new Set([
  '--text-xs', '--text-sm', '--text-base', '--text-md',
  '--text-lg', '--text-xl', '--text-2xl',
  '--title-page', '--title-hero', '--title-panel', '--title-sub',
  '--title-card', '--title-overline', '--title-expanded', '--title-dialog',
  '--table-head-size', '--table-head-size-sm', '--table-body-size', '--table-note-size',
  '--button-font-size', '--sidebar-group-font-size',
]);

export const weights = new Set([
  '--weight-normal', '--weight-medium', '--weight-semibold', '--weight-bold',
  '--title-page-weight', '--title-panel-weight', '--title-sub-weight', '--title-card-weight',
  '--title-overline-weight', '--title-expanded-weight', '--title-dialog-weight', '--table-head-weight', '--button-font-weight',
  '--table-body-weight', '--table-emphasis-weight', '--table-note-weight',
]);

export function validTracking(value) {
  if (value === '0' || value === 'normal') return true;
  const name = /^var\(\s*(--[\w-]+)\s*\)$/.exec(value)?.[1];
  return Object.hasOwn(TOKEN, name) && /^--(?:tracking-[a-z]+|title-overline-tracking|table-head-tracking(?:-sm)?)$/.test(name);
}

export function validWeight(property, value) {
  if (property === 'font') return value === 'inherit';
  return weights.has(/^var\(\s*(--[\w-]+)\s*\)$/.exec(value)?.[1]);
}

// Bộ thử canvas chạy trong VM, dùng đúng thang chữ của renderer dù không có DOM.
export const chartDocument = {
  document: { documentElement: {} },
  getComputedStyle: () => ({ getPropertyValue: flat }),
};
