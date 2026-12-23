import colorNames from 'color-name';
import { parse } from 'postcss';
import { TOKEN, flat, tokensSrc } from './design-tokens.mjs';

const primitiveBlock = tokensSrc.slice(tokensSrc.indexOf(':root{'), tokensSrc.indexOf('LỚP 2'));
export const primitiveColors = new Set([...primitiveBlock.replace(/\/\*[\s\S]*?\*\//g, '')
  .matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1])
  .filter(name => !/^--(?:text|weight|leading|space|radius|tracking|font)-/.test(name)));
export const spacingProperty = /^(?:(?:scroll-)?(?:margin|padding)(?:-|$)|(?:row-|column-)?gap$)/;
const radius = /^border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius$/;
const paint = /(?:color$|^(?:background|border|outline|fill$|stroke$|box-shadow$|text-shadow$|text-decoration$|filter$|column-rule|list-style|caret$))/;
const colorOnly = /(?:color$|^(?:fill|stroke|background|background-image)$)/;
const colorFunction = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|device-cmyk)\s*\(/i;
const spacingToken = /^--(?:space-[\d-]+|[\w-]+-(?:gap|padding|padding-x|px|py)|page-gutter)$/;
const radiusToken = /^--(?:radius-[\w-]+|table-radius|control-radius)$/;

export function references(value) {
  return [...value.replace(/\/\*[\s\S]*?\*\//g, ' ').matchAll(/\bvar\(\s*(--[\w-]+)/gi)].map(m => m[1]);
}

export function hasRawColor(value) {
  // Không nhầm tên biến và mã phần tử SVG với màu. Vẫn kiểm tra phần dự phòng của var().
  const text = value.replace(/\burl\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\)/gi, '')
    .replace(/\bvar\(\s*--[\w-]+/gi, 'var(');
  return /#[\da-f]{3,8}\b/i.test(text) || colorFunction.test(text)
    || (text.toLowerCase().match(/[-\w]+/g) ?? []).some(word => Object.hasOwn(colorNames, word));
}

function validSpacing(name, prop, value) {
  if (spacingToken.test(name)) return true;
  // Dành chỗ cho đầu bảng ghim, biểu tượng và nút mở danh sách trong ô nhập.
  if (prop.startsWith('scroll-')) return /^--(?:panel-header-h|control-h|table-header-h|table-index-width)$/.test(name);
  if (prop === 'padding-right' && name === '--control-h') return true;
  return prop.startsWith('padding') && value.includes('calc(') && ['--icon', '--control-h-compact'].includes(name);
}

// Dùng chung cho khai báo CSS, style của React và thuộc tính trình bày SVG.
export function invalidRole(prop, value) {
  if (prop === 'line-height') return value !== 'inherit' && !/^var\(\s*--leading-[\w-]+\s*\)$/.test(value);
  if (radius.test(prop)) {
    if (value === 'inherit') return false;
    const rest = value.replace(/var\(\s*(--[\w-]+)\s*\)/g, (match, name) => radiusToken.test(name) ? '0' : match);
    return !/^0(?:\s+0)*(?:\s*\/\s*0(?:\s+0)*)?$/.test(rest);
  }
  if ((paint.test(prop) || prop.startsWith('--')) && hasRawColor(value)) return true;
  return references(value).some(name => {
    if (primitiveColors.has(name)) return true;
    if (spacingProperty.test(prop)) return !validSpacing(name, prop, value);
    if (colorOnly.test(prop) && Object.hasOwn(TOKEN, name)) {
      return !/^(?:#|rgba?\(|color-mix\(|linear-gradient\()/.test(flat(name) ?? '');
    }
    return false;
  });
}

export function cssViolations(source, file) {
  const issues = [];
  parse(source, { from: file }).walkDecls(decl => {
    const prop = decl.prop.toLowerCase();
    const value = decl.value.replace(/\/\*[\s\S]*?\*\//g, ' ').trim();
    if (decl.important || invalidRole(prop, value)) {
      issues.push({ line: decl.source.start.line, property: prop, value: decl.toString() });
    }
  });
  return issues;
}
