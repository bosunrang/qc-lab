import assert from 'node:assert/strict';

/** Kiểm tra cả phần bấm và biểu tượng, kể cả khi CSS của hộp thoại có khoảng đệm riêng. */
export async function assertBackButton(scope, label = 'Quay lại') {
  const button = scope.getByRole('button', { name: label, exact: true });
  await button.waitFor();
  assert.equal(await button.getAttribute('title'), label);
  assert.equal(await button.innerText(), '');
  assert.equal(await button.locator('svg[aria-hidden="true"]').count(), 1);
  const sizes = await button.evaluate(el => {
    const icon = getComputedStyle(el.querySelector('svg'));
    return [el.offsetWidth, el.offsetHeight, getComputedStyle(el).borderRadius, icon.width, icon.height];
  });
  assert.deepEqual(sizes, [36, 36, '8px', '16px', '16px'], label);
  return button;
}
