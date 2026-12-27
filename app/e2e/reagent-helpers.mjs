// Mở trực tiếp từ lịch sử như người dùng, kể cả khi có nhiều phép so sánh cùng tên.
export async function openComparison(page, id) {
  await page.locator('.rc-navigation').getByRole('button', { name: 'Lịch sử' }).click();
  const history = page.locator('.rc-history');
  await history.locator('tr[data-comparison-id="' + id + '"]').getByRole('button', { name: 'Xem' }).click();
  await page.locator('.rc-entry-grid[data-comparison-id="' + id + '"]').waitFor();
}
