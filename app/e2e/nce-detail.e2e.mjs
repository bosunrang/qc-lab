// Kiểm tra giao diện và các cổng quyết định bằng hồ sơ trong phiên Electron riêng.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest, todayIn } from './helpers.mjs';

async function openDossier(page) {
  await openPage(page, 'Khắc phục sự cố');
  await page.getByRole('button', { name: 'Mở hồ sơ', exact: true }).click();
  const nav = page.locator('.nce-workflow-nav');
  const active = page.locator('.nce-stage:visible');
  const stage = name => nav.getByRole('button', { name }).click();
  const button = name => active.getByRole('button', { name, exact: true });
  await nav.waitFor();
  return { nav, active, stage, button };
}

test('NCE: nhận diện lần bị loại, đi tới đúng mục, đếm bằng chứng và lưu hai bước cùng phiên', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    const id = await page.evaluate(async ({ testId, date }) => {
      const api = window.qcApi, user = await api.currentUser(), runId = date + '-01';
      for (const [level, val] of [[1, 5], [2, 17.1]]) {
        const result = await api.addPoint({ data: { testId, date, runId, level, val } });
        if (!result.ok) throw new Error(result.error.message);
      }
      const result = await api.createNce({ data: {
        source: 'iqc', testId, trigger: { date, runId }, description: 'QC bị loại trước khi chuyển lô.',
        correction: 'Đã dừng trả kết quả và kiểm tra lô QC.', holdResults: true, detectedAt: date, ownerUserId: user.id,
      } });
      if (!result.ok) throw new Error(result.error.message);
      return result.data.record.id;
    }, { testId, date: await todayIn(page) });
    const { nav, stage, button, active } = await openDossier(page);
    const context = await page.locator('.nce-incident-context').innerText();
    assert.match(context, /Máy E2E · Mức 2 · Lô E2E-2A · .*1-3s/);
    assert.doesNotMatch(context, /Mức 1/);
    await stage(/Ghi nhận sự cố/);
    await button('Sửa').click();
    const note = 'Giữ toàn bộ kết quả từ đầu ca và báo phụ trách ca.';
    await page.locator('#idContainment').fill(note);
    await nav.locator('.nce-stage-link', { hasText: 'Ghi nhận sự cố' }).getByText('Chưa lưu').waitFor();
    const issues = nav.locator('.nce-workflow-missing');
    await issues.locator('summary').click();
    await issues.getByRole('button', { name: /Chưa đánh giá.*Vật liệu QC/ }).click();
    await page.locator('#nce-choice-qcMaterial:focus').waitFor();
    await active.locator('[data-check-key="qcMaterial"]').getByText('Bất thường', { exact: true }).click();
    const hint = nav.locator('.nce-stage-status').nth(1);
    assert.match(await hint.innerText(), /1\/7 mục đã đánh giá · Thiếu bằng chứng 1/);
    assert.match(await active.locator('.nce-checklist-summary').innerText(), /Thiếu bằng chứng 1/);
    await button('Lưu').click();
    await button('Sửa').waitFor();
    await stage(/Ghi nhận sự cố/);
    assert.equal(await page.locator('#idContainment').inputValue(), note);
    assert.equal(await active.locator('.nce-editor-warning').count(), 0);
    await stage(/Điều tra & CAPA/);
    await page.getByRole('radio', { name: /Điều tra & CAPA/ }).check();
    await button('Lưu phân tầng').click();
    await page.locator('.nce-dossier-meta dd', { hasText: 'CAPA' }).waitFor();
    const newDue = await page.evaluate(async id => (await window.qcApi.getNce(id)).record.due_date, id);
    await stage(/Ghi nhận sự cố/);
    await button('Lưu').click();
    await button('Sửa').waitFor();
    const saved = await page.evaluate(id => window.qcApi.getNce(id), id);
    assert.equal(saved.record.due_date, newDue, 'giữ hạn tự cập nhật khi chuyển sang CAPA');
    assert.equal(saved.record.containment_note, note);
    assert.equal(JSON.parse(saved.record.checklist_json).qcMaterial.status, 'abnormal');
    await page.setViewportSize({ width: 800, height: 900 });
    await issues.locator('summary').click();
    await issues.getByRole('button', { name: /Vật liệu QC.*bằng chứng/ }).click();
    await page.locator('#nce-note-qcMaterial:focus').waitFor();
    await page.locator('#nce-note-qcMaterial').fill('Đã kiểm tra và thay lọ QC.');
    assert.doesNotMatch(await hint.textContent(), /Thiếu bằng chứng/);
    assert.equal(await page.locator('.nce-dossier').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test('NCE: hướng dẫn nguồn khác, chặn quyết định khi còn nháp ẩn và khoá biểu mẫu sau nộp', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await page.evaluate(async date => {
      const api = window.qcApi, user = await api.currentUser();
      const must = result => { if (!result.ok) throw new Error(result.error.message); return result.data; };
      let view = must(await api.createNce({ data: { source: 'other', description: 'Sai sót lưu hồ sơ trong ca xét nghiệm', correction: 'Đã đối chiếu hồ sơ liên quan', holdResults: false, detectedAt: date, ownerUserId: user.id } }));
      const base = () => ({ id: view.record.id, expectedVersion: view.record.row_version });
      view = must(await api.recordNcePatientImpact({ data: { ...base(), impact: { outcome: 'not_applicable', description: 'Sự cố hành chính không liên quan kết quả bệnh nhân.', resultCount: null, reference: '', notified: '' } } }));
      must(await api.updateNce({ data: { ...base(), patch: { tier: 'low', tierReason: 'Đã kiểm soát, không tái diễn.', riskSeverity: 1, riskProbability: 1, riskLevel: 'low', riskBasis: 'SOP 12345' } } }));
    }, await todayIn(page));
    const { stage, active, button } = await openDossier(page);
    await stage(/Cho hoạt động trở lại/);
    await active.getByRole('button', { name: 'Phạm vi quyết định' }).click();
    assert.match(await active.innerText(), /Xem xét phạm vi sự cố/);
    assert.doesNotMatch(await active.innerText(), /đủ các mức theo SOP/);
    await active.getByRole('checkbox').check();
    await page.locator('#relReason').fill('Đã kiểm soát việc lưu hồ sơ, dịch vụ vẫn liên tục.');
    await stage(/Ghi nhận sự cố/);
    await button('Sửa').click();
    await page.locator('#idDesc').fill('Nội dung cần kiểm tra lại trước khi cho hoạt động.');
    await stage(/Cho hoạt động trở lại/);
    const release = button('Cho phép hoạt động trở lại');
    assert.equal(await release.isDisabled(), true);
    await stage(/Ghi nhận sự cố/);
    await button('Huỷ').click();
    await page.locator('.confirm-modal').getByRole('button', { name: 'Tiếp tục sửa' }).click();
    assert.equal(await page.locator('#idDesc').inputValue(), 'Nội dung cần kiểm tra lại trước khi cho hoạt động.');
    await button('Huỷ').click();
    await page.locator('.confirm-modal').getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
    await stage(/Cho hoạt động trở lại/);
    await release.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cho phép', exact: true }).click();
    await page.locator('.nce-dossier-summary .tag', { hasText: 'Đã cho chạy lại' }).waitFor();
    await stage(/Ghi nhận sự cố/);
    await button('Sửa').click();
    const text = 'Mô tả mới đã được xác nhận trước khi nộp.';
    await page.locator('#idDesc').fill(text);
    await stage(/Phê duyệt & lịch sử/);
    assert.equal(await button('Nộp duyệt').isDisabled(), true);
    await stage(/Ghi nhận sự cố/);
    await button('Lưu').click();
    await button('Sửa').waitFor();
    await button('Sửa').click();
    await stage(/Phê duyệt & lịch sử/);
    await button('Nộp duyệt').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await page.locator('.nce-dossier-summary .tag', { hasText: 'Chờ duyệt' }).waitFor();
    assert.equal(await page.locator('#idDesc').count(), 0);
    assert.equal(await page.locator('.nce-dossier-description').innerText(), text);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
