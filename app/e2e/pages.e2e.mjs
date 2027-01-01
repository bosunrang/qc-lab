// Mở lần lượt mọi trang ở thanh điều hướng, với dữ liệu thật đã cấu hình:
// không trang nào rơi vào `PageErrorBoundary`, không có lỗi console hay lỗi
// không được bắt. Đây là lưới an toàn cho các đợt tách trang lớn (giai đoạn D).
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { bootstrapAndLogin, enterValue, launchApp, login, openPage, seedOperationalTest, selectSeededTest, todayIn } from './helpers.mjs';

test('mọi trang ở thanh điều hướng mở được không lỗi', { timeout: 180_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await bootstrapAndLogin(page);
    await seedOperationalTest(page);
    // Có sẵn một điểm để Westgard, Sigma, Báo cáo có dữ liệu mà vẽ.
    await openPage(page, 'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    await enterValue(page, await todayIn(page), 1, 5.1);
    const saved = page.locator('[data-toast-kind="ok"]', { hasText: 'Đã lưu Mức 1' });
    await saved.waitFor();
    await saved.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
    const initial = await saved.boundingBox();
    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    assert.ok(initial.x > viewport.width / 2 && initial.y > viewport.height / 2, 'thông báo nằm ở góc dưới bên phải cửa sổ');
    assert.equal(await page.locator('.toast-stack').evaluate((element) => getComputedStyle(element).position), 'fixed');
    await page.locator('main').evaluate((element) => { element.scrollTop = element.scrollHeight; });
    const scrolled = await saved.boundingBox();
    assert.ok(Math.abs(initial.y - scrolled.y) < 2, 'cuộn trang vẫn thấy thông báo ở cùng vị trí');
    assert.equal(await page.locator('.entry-sheet-message').count(), 0, 'không còn thông báo dưới bảng nhập');
    await page.screenshot({ path: path.join(userDataDir, 'entry-toast-corner.png') });
    console.log(`Ảnh thông báo nhập QC ở góc màn hình: ${path.join(userDataDir, 'entry-toast-corner.png')}`);
    await saved.waitFor({ state: 'detached', timeout: 9000 });
    await page.locator('main').evaluate((element) => { element.scrollTop = 0; });

    const nav = page.getByRole('navigation', { name: 'Điều hướng chính' });
    const labels = await nav.getByRole('link').allInnerTexts();
    assert.equal(labels.length, 14, `quản trị viên thấy đủ 14 trang: ${labels.join(', ')}`);
    assert.equal(labels[0], 'Tổng quan');
    assert.deepEqual(await nav.getByRole('group').evaluateAll(groups => groups.map(group => [
      group.getAttribute('aria-label'), ...Array.from(group.querySelectorAll('a'), link => link.innerText),
    ])), [
      ['Nội kiểm', 'Nhập QC & Biểu đồ', 'Phân tích Westgard', 'Six Sigma & Sai số'],
      ['Chất lượng', 'Phân tích ngoại kiểm', 'Khắc phục sự cố', 'Báo cáo & Biểu mẫu'],
      ['Vận hành', 'Sổ sự kiện máy', 'Kho vật tư & hoá chất', 'So sánh hoá chất'],
      ['Hệ thống', 'Cấu hình chung', 'Người dùng', 'Nhật ký hoạt động', 'Cài đặt & Kết nối'],
    ]);
    assert.equal(await page.evaluate(() => 'listMethodStudies' in window.qcApi || 'saveMethodStudy' in window.qcApi), false);
    await page.evaluate(() => { location.hash = '#/method'; });
    await page.waitForFunction(() => location.hash === '#/dashboard');
    for (const label of labels) {
      await openPage(page, label.trim());
      await page.locator('main .head').getByRole('heading', { name: label.trim(), level: 1, exact: true }).waitFor();
      const subtitle = page.locator('main .head > div:first-child > p');
      await subtitle.filter({ hasText: 'Đang mở trang…' }).waitFor({ state: 'hidden' });
      assert.equal(await subtitle.count(), label.trim() === 'Tổng quan' ? 1 : 0, `Kiểm tra dòng phụ dưới tiêu đề "${label}"`);
      // Cho các lệnh nạp dữ liệu bất đồng bộ của trang kịp chạy xong.
      await page.waitForTimeout(400);
      const insets = await page.locator('main .head').evaluate((header) => {
        const pageStyle = getComputedStyle(header.closest('main'));
        const headerStyle = getComputedStyle(header);
        return [pageStyle.paddingLeft, pageStyle.paddingRight, headerStyle.paddingLeft, headerStyle.paddingRight];
      });
      assert.deepEqual(insets, ['24px', '24px', '24px', '24px'], `tiêu đề và nội dung trang "${label}" cùng lề 24 px`);
      const [brand, header] = await Promise.all([
        page.locator('.brand-row').boundingBox(),
        page.locator('main .head').boundingBox(),
      ]);
      assert.ok(Math.abs(brand.y + brand.height - (header.y + header.height)) < 1, `viền dưới cụm logo và header trang "${label}" thẳng hàng`);
      const crashed = await page.getByText('Trang này gặp lỗi khi hiển thị').count();
      assert.equal(crashed, 0, `trang "${label}" rơi vào PageErrorBoundary`);
      if (label.trim() === 'Kho vật tư & hoá chất') {
        const tabs = page.getByRole('navigation', { name: 'Quản lý kho' }).getByRole('button');
        await page.locator('.stock-overview').waitFor();
        assert.deepEqual(await tabs.allInnerTexts(), ['Tổng quan', 'Nhập xuất', 'Tồn kho', 'Kiểm kê', 'Danh mục']);
        assert.equal(await tabs.first().getAttribute('aria-pressed'), 'true');
        await tabs.nth(1).click();
        await page.locator('.stock-page .stock-journal').waitFor();
        await tabs.nth(2).click();
        await page.locator('.stock-page .stock-lots').waitFor();
      }
      if (label.trim() === 'Phân tích Westgard') {
        // Bảng điểm dùng chung (`WestgardPointTable`) hiện đúng điểm vừa nhập.
        await page.getByRole('heading', { name: 'Bảng điểm QC', exact: true }).waitFor();
        await page.locator('.wg-table tbody tr', { hasText: '5.10' }).first().waitFor();
      }
      if (label.trim() === 'Phân tích ngoại kiểm') {
        await page.getByText('Chưa có đợt ngoại kiểm nào').waitFor();
      }
      if (label.trim() === 'Six Sigma & Sai số') {
        await page.getByRole('heading', { name: 'Tình trạng' }).waitFor();
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('menu trái giữ lựa chọn thu gọn, tên liên kết và chỉ hiện nhóm có quyền', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    const wide = { width: 1440, height: 900 };
    await page.setViewportSize(wide);
    await bootstrapAndLogin(page);
    const nav = page.getByRole('navigation', { name: 'Điều hướng chính' });
    const eqa = nav.getByRole('link', { name: 'Phân tích ngoại kiểm', exact: true });
    await eqa.click();
    await page.getByRole('button', { name: 'Thu gọn thanh điều hướng' }).click();
    await page.reload();
    await page.getByRole('button', { name: 'Mở thanh điều hướng' }).waitFor();
    assert.equal(await eqa.getAttribute('aria-current'), 'page');
    assert.equal(await eqa.getAttribute('title'), 'Phân tích ngoại kiểm');
    assert.equal(await nav.locator('.nav-label:visible').count(), 0);

    await page.getByRole('button', { name: 'Mở thanh điều hướng' }).click();
    await page.setViewportSize({ width: 1050, height: 768 });
    await nav.locator('a[title="Phân tích ngoại kiểm"]').waitFor();
    assert.equal(await eqa.getAttribute('aria-label'), 'Phân tích ngoại kiểm');
    await page.getByRole('button', { name: 'Mở thanh điều hướng' }).click();
    await eqa.locator('.nav-label').waitFor();
    await page.getByRole('button', { name: 'Thu gọn thanh điều hướng' }).click();
    await page.setViewportSize(wide);
    await eqa.locator('.nav-label').waitFor();
    assert.equal(await eqa.getAttribute('title'), null, 'mở rộng cửa sổ khôi phục menu có chữ');

    const account = { username: 'menu_ktv', password: 'mat-khau-menu-123' };
    const result = await page.evaluate(user => window.qcApi.createUser({
      data: { ...user, name: 'Kỹ thuật viên', role: 'technician', pagePerms: ['eqa', 'report'] },
    }), account);
    assert.ok(result.ok);
    await page.getByRole('button', { name: 'Đăng xuất' }).first().click();
    await login(page, account);
    assert.deepEqual(await nav.locator('.nav-group').allTextContents(), ['Chất lượng']);
    assert.deepEqual(await nav.getByRole('link').allInnerTexts(), ['Phân tích ngoại kiểm', 'Báo cáo & Biểu mẫu']);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
