import assert from 'node:assert/strict';
import { flat } from '../tests/helpers/design-tokens.mjs';

const rgb = token => 'rgb(' + flat(token).slice(1).match(/../g).map(pair => parseInt(pair,16)).join(', ') + ')';

/** Kiểm tra cả nhãn phụ và biểu tượng vì chúng có thể ghi đè màu của dòng. */
export async function checkDropdownColors(option, background, ink) {
  const colors = await option.evaluate(el => {
    const style = getComputedStyle(el);
    const children = [...el.querySelectorAll('svg,span,small')].map(node =>
      node.localName === 'svg' ? getComputedStyle(node).stroke : getComputedStyle(node).color);
    return [style.backgroundColor, style.color, ...children];
  });
  assert.equal(colors[0], rgb(background));
  for (const color of colors.slice(1)) assert.equal(color, rgb(ink));
}
