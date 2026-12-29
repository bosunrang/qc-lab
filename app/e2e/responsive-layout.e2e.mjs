import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout, seedOperationalTest } from './helpers.mjs';

// Chờ đúng nội dung của trang, tránh đo khung tải hoặc tiêu đề của trang trước.
const pages = {
  'Tổng quan': '.dash-device',
  'Nhập QC & Biểu đồ': '.tree-tools',
  'Phân tích Westgard': '.wg-setup-panel',
  'Six Sigma & Sai số': '.sg-setup-fields',
  'Phân tích ngoại kiểm': '.eqa-scope-controls',
  'Khắc phục sự cố': '.nce-list-tools',
  'Báo cáo & Biểu mẫu': '.report-export-bar',
  'Sổ sự kiện máy': '.events-toolbar',
  'Kho vật tư & hoá chất': '.stock-overview',
  'So sánh hoá chất': '.rc-info-panel .panel-head',
  'Cấu hình chung': '.config-shell-main > *',
  'Người dùng': '.users-toolbar',
  'Nhật ký hoạt động': '.audit-log-head',
  'Cài đặt & Kết nối': '.settings-unit-fields',
};

function layoutProblems(main) {
  const problems = [];
  const header = main.querySelector('.head');
  const title = header.querySelector('h1');
  const bounds = main.getBoundingClientRect();
  const side = document.querySelector('.brand-row').getBoundingClientRect();
  if (bounds.left < side.right - 1 || bounds.right > innerWidth + 1) problems.push('khung nội dung');
  if (Math.abs(side.bottom - header.getBoundingClientRect().bottom) > 1) problems.push('lệch tiêu đề');
  if (!title.clientWidth || title.scrollWidth > title.clientWidth + 1) problems.push('cắt tiêu đề');
  // Bảng rộng được cuộn bên trong vùng riêng. Không cho tràn sang cả trang hoặc thanh công cụ.
  const bars = main.querySelectorAll('.panel-head,.config-shell-tabs,.nce-workbar,.nce-list-tools,.users-toolbar,.tree-tools,.eqa-scope-controls,.rc-header-actions,.report-export-bar,.audit-log-head,.events-toolbar,.events-filters');
  for (const el of [document.documentElement, main, header, ...bars]) {
    if (!el.clientWidth) continue;
    if (el.scrollWidth > el.clientWidth + 1) problems.push([el.className || el.tagName, el.scrollWidth, el.clientWidth]);
    if (el === main || el === document.documentElement) continue;
    const boxes = [];
    for (const control of el.querySelectorAll('button,input,select')) {
      const rect = control.getBoundingClientRect();
      if (!rect.width || !rect.height || getComputedStyle(control).visibility === 'hidden') continue;
      if (rect.left < bounds.left - 1 || rect.right > bounds.right + 1) problems.push(['tràn', control.outerHTML.slice(0, 80)]);
      if (control.matches('button') && control.scrollWidth > control.clientWidth + 1) problems.push(['cắt nút', control.textContent]);
      if (boxes.some(b => Math.min(b.right, rect.right) - Math.max(b.left, rect.left) > 1
        && Math.min(b.bottom, rect.bottom) - Math.max(b.top, rect.top) > 1)) problems.push(['chồng lấn', control.outerHTML.slice(0, 80)]);
      boxes.push(rect);
    }
  }
  return problems;
}

test('Bố cục mọi trang khi đổi độ phân giải và thu gọn menu', { timeout: 180_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await page.setViewportSize({ width: 1366, height: 768 });
  await bootstrapAndLogin(page);
  await seedOperationalTest(page);
  const links = page.locator('#primary-navigation a');
  const shell = page.locator('.app-shell');
  const toggle = page.locator('.nav-toggle');
  const sidebar = page.locator('.app-shell > aside');
  await links.first().waitFor();
  assert.deepEqual((await links.allTextContents()).map(s => s.trim()), Object.keys(pages));
  const failures = [];
  // Cửa sổ thấp vẫn thấy đủ 14 thẻ.
  for (const [width, height] of [[1280, 720], [1280, 800], [1366, 768], [1920, 900]]) {
    await resizeAndWaitForLayout(page, width, height);
    assert.ok(await page.locator('#primary-navigation').evaluate(el => el.scrollHeight <= el.clientHeight), `menu phải cuộn ở ${width}×${height}`);
    assert.ok(await links.first().evaluate(el => el.offsetHeight >= 32), 'mục menu thấp hơn 32px');
  }
  for (const [name, selector] of Object.entries(pages)) {
    await openPage(page, name);
    await page.locator(selector).first().waitFor();
    // Dưới 1180 px thanh điều hướng tự chuyển sang biểu tượng.
    for (const [width, height, collapsed] of [[1050, 768, false], [1051, 768, false], [1179, 768, false], [1180, 768, false], [1366, 768, false], [1920, 1080, false],
      [1920, 1080, true], [1366, 768, true]]) {
      if (collapsed && await toggle.getAttribute('aria-expanded') === 'true') await toggle.click();
      await resizeAndWaitForLayout(page, width, height);
      const compact = collapsed || width < 1180;
      // Khi qua ngưỡng 1180px, React có thể bắt đầu đổi độ rộng sau lần điều chỉnh cửa sổ.
      await links.first().locator('.nav-label').waitFor({ state: compact ? 'hidden' : 'visible' });
      await shell.evaluate(el => Promise.allSettled(el.getAnimations().map(animation => animation.finished)));
      assert.ok(await toggle.isVisible());
      assert.equal(await toggle.getAttribute('aria-expanded'), String(!compact));
      const sidebarWidth = await sidebar.evaluate(el => el.offsetWidth);
      if (compact) assert.equal(sidebarWidth, 78);
      else assert.ok(sidebarWidth >= 232 && sidebarWidth <= 258, `Chiều rộng thanh điều hướng: ${sidebarWidth}px`);
      const active = page.locator('#primary-navigation a.active');
      const sizes = await active.evaluate(row => {
        const icon = row.querySelector('svg');
        const box = icon.getBoundingClientRect();
        return [row.offsetHeight, box.width, box.height, parseFloat(getComputedStyle(icon).strokeWidth)];
      });
      // Mục menu co dần khi cửa sổ thấp hơn 940px, giữ 44px ở cửa sổ cao.
      const [itemHeight, ...icon] = sizes;
      assert.ok(height >= 940 ? itemHeight === 44 : itemHeight >= 32 && itemHeight < 44, `${name} · cao ${height}px: mục menu ${itemHeight}px`);
      assert.deepEqual(icon, [18, 18, 1.8], `${name} · ${width}px · thu gọn ${collapsed}`);
      const issues = await page.locator('main').evaluate(layoutProblems);
      if (issues.length) failures.push({ name, width, collapsed, issues });
    }
    await toggle.click();
  }
  assert.deepEqual(failures, [], JSON.stringify(failures));
  assert.deepEqual(errors, []);
});
