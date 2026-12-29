// Luồng nghiệp vụ chính trên app thật: nhập điểm QC ở bảng Nhập QC, điểm vi
// phạm 1-3s hiện đúng cảnh báo, lần chạy bị loại vào hàng chờ của trang Khắc
// phục sự cố, lập hồ sơ NCE từ hàng chờ, rồi huỷ một điểm theo quy trình huỷ
// (không xoá cứng). Vòng đời đầy đủ của hồ sơ ở `nce-flow.e2e.mjs`.
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { checkDeleteButton, checkEntrySpacing, checkTableHeadingGap } from './ui-roles.mjs';
import { ADMIN, bootstrapAndLogin, enterValue, launchApp, openPage, seedOperationalTest, selectSeededTest, todayIn } from './helpers.mjs';

function ddmmyyyy(iso) {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

test('bảng nhập không dùng lần đạt trước che lần bị loại sau trong cùng ngày', { timeout: 60_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    const { today } = await page.evaluate(() => window.qcApi.getBusinessClock());
    await openPage(page, 'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    const row = page.locator('.qc-sheet tr.today');
    const record = async (run, level, val) => {
      const result = await page.evaluate(data => window.qcApi.addPoint({ data }),
        { testId, date: today, runId: today + '-' + run, level, val });
      assert.ok(result.ok, JSON.stringify(result.error));
      await row.locator('.qc-run-cell').nth(level - 1).locator('.qc-value-cell').nth(run - 1).waitFor();
    };
    await record(1, 1, 5);
    await record(1, 2, 15);
    await row.getByText('A', { exact: true }).waitFor();
    await record(2, 1, 5.8);
    await record(2, 2, 15);
    await row.getByText('R', { exact: true }).waitFor();
    await row.locator('.qc-value-cell.run-excluded').waitFor();
    const marked = row.locator('.qc-run-slot').filter({ has: page.locator('.qc-exclusion') });
    assert.equal(await marked.count(), 1);
    assert.match(await marked.innerText(), /Đạt[\s\S]*Lần bị loại/);
    assert.ok(await marked.locator('.qc-exclusion').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await record(3, 1, 5);
    assert.equal(await row.locator('.tag').innerText(), 'R');
    await record(3, 2, 15);
    await row.getByText('A', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('Ghi chú ngày giữ nháp khi trạm khác lưu, Esc tải bản đã lưu và chặn ghi chú dài', { timeout: 60_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    const { today: date } = await page.evaluate(() => window.qcApi.getBusinessClock());
    const point = await page.evaluate(data => window.qcApi.addPoint({ data }), { testId, date, level: 1, val: 5 });
    assert.ok(point.ok, JSON.stringify(point.error));
    await openPage(page, 'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    const row = page.locator('.qc-sheet tr.today');
    const editor = row.locator('.qc-note-input');
    const long = 'a'.repeat(1000) + 'CUỐI';
    await editor.fill(long);
    await editor.press('Tab');
    await row.getByRole('alert').filter({ hasText: 'Chưa lưu' }).waitFor();
    assert.equal(await editor.inputValue(), long);
    await editor.fill('Nháp B');
    const saved = await page.evaluate(data => window.qcApi.setDayNote({ data }), { testId, date, expectedNote: '', note: 'Máy A' });
    assert.ok(saved.ok, JSON.stringify(saved.error));
    await editor.press('Tab');
    await page.getByText('Chưa lưu được ghi chú', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Đã hiểu' }).click();
    assert.equal(await editor.inputValue(), 'Nháp B');
    await editor.press('Escape');
    await page.waitForFunction(() => document.querySelector('.qc-sheet tr.today .qc-note-input')?.value === 'Máy A');
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('nhập điểm, điểm vi phạm, lập NCE, huỷ điểm', { timeout: 180_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const seeded = await seedOperationalTest(page);
    const today = await todayIn(page);

    await openPage(page, 'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    await page.locator('.qc-sheet-title strong', { hasText: seeded.testName }).waitFor();

    // Mức 1: Mean 5, SD 0,2 → 5,1 đạt.
    await enterValue(page, today, 1, 5.1);
    await page.locator('[data-toast-kind="ok"]', { hasText: 'Mức 1' }).waitFor();
    await checkDeleteButton(page, '.qc-row-actions');
    await page.getByRole('button', { name: `Huỷ điểm QC ngày ${ddmmyyyy(today)}` }).first().click();
    const cleanDialog = page.getByRole('dialog', { name: 'Huỷ điểm QC', exact: true });
    await cleanDialog.getByText('Chưa đủ căn cứ phân loại', { exact: false }).waitFor();
    assert.equal(await cleanDialog.locator('#voidKindInput').inputValue(), 'analytical');
    assert.equal(await cleanDialog.locator('#voidReasonInput').inputValue(), '', 'xem phân loại không tự điền lý do');
    await cleanDialog.getByRole('button', { name: 'Đóng', exact: true }).click();
    // Mức 2: Mean 15, SD 0,5 → 17,1 là +4,2SD, vi phạm 1-3s.
    await enterValue(page, today, 2, 17.1);
    await page.locator('.toast-rej', { hasText: '1-3s' }).waitFor();

    const points = await page.evaluate((testId) => Promise.all([1, 2].map((level) => window.qcApi.queryPoints(testId, level))), seeded.testId);
    assert.deepEqual(points.map((list) => list.map((p) => p.val)), [[5.1], [17.1]], 'hai điểm đã lưu vào CSDL');

    // Lần chạy bị loại vào hàng chờ, một dòng cho một lần chạy; lập hồ sơ ngay trên dòng đó.
    await openPage(page, 'Khắc phục sự cố');
    await page.getByRole('button', { name: /Lần chạy QC/ }).click();
    const queueRow = page.locator(`tr.nce-queue-item[aria-label^="Sự cố ${seeded.testName} "]`).first();
    await queueRow.waitFor();
    assert.match(await queueRow.innerText(), /M2 \(1-3s\)/);
    await queueRow.getByRole('button', { name: 'Lập hồ sơ' }).click();
    const modal = page.locator('.modal[role=dialog]', { hasText: 'Lập hồ sơ NCE' });
    await modal.locator('#nceCorrection').fill('Dừng trả kết quả mức 2, chạy lại QC với lọ mới.');
    await modal.getByLabel('Đã dừng/giữ kết quả').check();
    await modal.getByRole('button', { name: 'Lập hồ sơ' }).click();
    const heading = page.locator('.panel-head h2', { hasText: /Hồ sơ NCE-/ });
    await heading.waitFor();
    await page.locator('.tag', { hasText: 'Đang xử lý' }).first().waitFor();

    // Huỷ điểm mức 1 do nhập sai: điểm được giữ lại với dấu huỷ, không mở NCE.
    await openPage(page, 'Nhập QC & Biểu đồ');
    await page.locator('.qc-table-grid').waitFor();
    assert.equal(await page.locator('.qc-voided-box').count(), 0);
    await checkEntrySpacing(page);
    await page.getByRole('button', { name: `Huỷ điểm QC ngày ${ddmmyyyy(today)}` }).first().click();
    const dialog = page.locator('.modal[role=dialog]', { hasText: 'Huỷ điểm QC' });
    const assessment = dialog.getByRole('status');
    await assessment.getByText(/RE.*Sai số ngẫu nhiên/).waitFor();
    assert.match(await assessment.innerText(), /Luật làm căn cứ: 1-3s/);
    await dialog.screenshot({ path: path.join(userDataDir, 'void-westgard.png') });
    console.log(`Ảnh hộp thoại huỷ có căn cứ Westgard: ${path.join(userDataDir, 'void-westgard.png')}`);
    await dialog.locator('#voidKindInput').selectOption('data-entry');
    await dialog.locator('#voidReasonInput').fill('Gõ nhầm giá trị khi nhập tay.');
    await dialog.getByRole('button', { name: 'Huỷ điểm này' }).click();
    await page.locator('.toast-warn', { hasText: 'Đã huỷ điểm QC' }).waitFor();
    await page.locator('.qc-voided-table').getByRole('cell', { name: ADMIN.name, exact: true }).waitFor();
    await checkTableHeadingGap(page.locator('.qc-voided-box h4'));
    await page.setViewportSize({ width: 1680, height: 960 });
    await checkTableHeadingGap(page.locator('.qc-voided-box h4'));
    await checkEntrySpacing(page);
    await page.locator('.toast-stack .toast').first().waitFor({ state: 'hidden' });
    await page.locator('.qc-voided-box').screenshot({ path: path.join(userDataDir, 'qc-voided-table.png') });
    const backgrounds = await page.locator('.qc-voided-box').evaluate(box => {
      const color = el => getComputedStyle(el).backgroundColor;
      const panel = box.closest('.entry-secondary-panel');
      return {
        content: color(panel), subtitle: color(box.querySelector('h4')),
        heading: color(panel.querySelector('.entry-secondary-summary')),
        columns: color(box.querySelector('thead th')),
      };
    });
    assert.equal(backgrounds.subtitle, backgrounds.content, 'Tiêu đề điểm đã huỷ liền nền với nội dung');
    assert.notEqual(backgrounds.subtitle, backgrounds.heading, 'Giữ nền riêng của tiêu đề khung');
    assert.notEqual(backgrounds.subtitle, backgrounds.columns, 'Giữ nền riêng của hàng tên cột');

    const voided = await page.evaluate(async (testId) => {
      const active = await window.qcApi.queryPoints(testId, 1);
      const history = await window.qcApi.listVoidedEntryPoints(testId);
      return { active: active.length, voided: history.length };
    }, seeded.testId);
    assert.equal(voided.active, 0, 'điểm đã huỷ không còn tham gia tính toán');
    assert.equal(voided.voided, 1, 'điểm đã huỷ vẫn được lưu lại, không xoá cứng');
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
