import assert from 'node:assert/strict';

// Mẫu mũi tên đã chọn cho Xuất CSV và Xuất Excel. Kiểm tra cả hình vẽ để
// phát hiện khi nội dung của chính SpreadsheetIcon bị thay bằng biểu tượng khác.
const arrow = 'M12 2v13m-5-5 5 5 5-5M4 16v4h16v-4';

export async function checkExportIcons(scope, expected = {}) {
  const icons = await scope.locator('button svg:is([data-icon="print"], [data-icon="spreadsheet"])').evaluateAll(elements =>
    elements.filter(el => el.closest('button').getClientRects().length).map(el => {
      const button = el.closest('button');
      const { width, height } = el.getBoundingClientRect();
      const { stroke, strokeWidth } = getComputedStyle(el);
      return {
        type: el.dataset.icon, label: button.textContent.trim(), width, height,
        stroke, weight: parseFloat(strokeWidth), color: getComputedStyle(button).color,
        path: el.querySelector('path')?.getAttribute('d'),
      };
    }));
  for (const [type, count] of Object.entries(expected)) {
    assert.equal(icons.filter(icon => icon.type === type).length, count, 'Số icon ' + type + ' trong ' + scope);
  }
  for (const icon of icons) {
    assert.deepEqual([icon.width, icon.height, icon.weight, icon.stroke], [16, 16, 1.8, icon.color], icon.label);
    if (icon.type === 'spreadsheet') assert.equal(icon.path, arrow, icon.label);
  }
}
