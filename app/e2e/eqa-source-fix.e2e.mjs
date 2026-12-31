// Sửa lỗi nhập ngoại kiểm trên màn hình thật: gõ sai mã mẫu, gõ sai năm, và
// ngày nhận sớm hơn ngày tạo tệp của báo cáo không ghi ngày phát hành.
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { bootstrapAndLogin, launchApp, openPage } from './helpers.mjs';

/** PDF một trang theo nhãn của báo cáo VEQAS. Ký tự "~" của phông được gán cho chữ σ. */
function veqasPdf() {
  const lines = ['TRUNG TAM KIEM CHUAN XET NGHIEM E2E', 'Chuong trinh ngoai kiem tra: SINH HOA E2E', 'Ma chuong trinh: BC99', 'Ma don vi: 99999',
    'Beckman AU480', 'Dot: 10', '202610990001', 'THONG SO: Glucose (GLUC) mmol/L', 'N  Gia tri an dinh  SD  CV%  So KQ loai', 'Beckman AU480 64 10 0.4 4 0',
    'Ket qua don vi: 9.9', 'Gia tri an dinh so sanh: 10', '~p: 0.4', 'z-score: -0.25', 'Thong so  Don vi do  Ket qua  Gia tri an dinh  ~p  z-score',
    'GLUC mmol/L 9.9 10 0.4 -0.25'];
  const body = lines.map((line, i) => `BT /F 11 Tf 40 ${790 - i * 36} Td (${line}) Tj ET`).join('\n');
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F 5 0 R >> >> >>',
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding << /BaseEncoding /WinAnsiEncoding /Differences [126 /sigma] >> >>',
    '<< /CreationDate (D:20261023120000) >>'];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => { const at = pdf.length; pdf += `${i + 1} 0 obj\n${object}\nendobj\n`; return `${String(at).padStart(10, '0')} 00000 n \n`; });
  const xref = pdf.length;
  pdf += `xref\n0 7\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return { name: 'VEQAS_BC99_10_10-01_99999_AU480.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf, 'ascii') };
}

test('sửa mã mẫu gõ sai, chặn cùng PDF ở năm khác và hỏi lại ngày nhận khi ký', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const machine = await page.evaluate(async () => {
      const must = (r) => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
      const saved = must(await window.qcApi.saveInstrument({ data: { name: 'AU480' } }));
      must(await window.qcApi.saveTest({ data: { name: 'Glucose', instrumentId: saved.id, unit: 'mmol/L' } }));
      return saved.id;
    });
    await openPage(page, 'Phân tích ngoại kiểm');
    const modal = page.getByRole('dialog', { name: 'Nhập báo cáo ngoại kiểm' });
    const file = veqasPdf();
    const open = async ({ sample, year } = {}) => {
      await page.getByRole('button', { name: /^(Nhập báo cáo PDF|Bổ sung \/ nhập lại PDF)$/ }).first().click();
      await modal.locator('#eqaFile').setInputFiles(file);
      await modal.getByLabel('Máy của PXN cho ' + file.name).selectOption(machine);
      if (sample) await modal.getByLabel('Mã mẫu cho ' + file.name).fill(sample);
      if (year) await modal.getByLabel('Năm của đợt cho ' + file.name).fill(year);
      await modal.getByRole('button', { name: 'Xem trước', exact: true }).click();
    };
    const rounds = () => page.evaluate(async () => {
      const list = await window.qcApi.listEqaRounds();
      return Promise.all(list.map(async (r) => ({ id: r.id, programId: r.program_id, year: r.year, version: r.version, samples: (await window.qcApi.getEqaRound(r.id)).results.map((x) => x.sample) })));
    });

    await open({ sample: '10-09' });
    const mapping = modal.getByRole('region', { name: 'Ánh xạ xét nghiệm', exact: true });
    await mapping.getByRole('combobox').first().waitFor();
    if (!await modal.getByText('Đã ánh xạ 1/1', { exact: true }).isVisible()) {
      await mapping.getByRole('combobox').first().fill('Glucose');
      await mapping.getByRole('option').first().click();
    }
    await modal.getByRole('button', { name: 'Ghi đợt ngoại kiểm', exact: true }).click();
    await modal.waitFor({ state: 'hidden' });
    assert.deepEqual((await rounds()).map(r => r.samples), [['10-09']]);

    // Nhập lại đúng tệp đó với mã đúng: mã mới thay mã cũ, bắt buộc lý do.
    await open();
    await modal.getByText(/Ghi sẽ đổi mã mẫu 10-09 thành 10-01/).waitFor();
    const save = modal.getByRole('button', { name: 'Nhập lại đợt này', exact: true });
    assert(await save.isDisabled(), 'chưa có lý do thì chưa ghi được');
    await page.screenshot({ path: path.join(userDataDir, 'eqa-doi-ma-mau.png') });
    await modal.getByLabel(/Lý do nhập lại/).fill('Gõ sai mã mẫu khi nhập lần đầu');
    await save.click();
    await modal.waitFor({ state: 'hidden' });
    const [round] = await rounds();
    assert.deepEqual([round.version, round.samples], [2, ['10-01']]);

    // Cùng tệp nhưng đổi năm: báo đúng đợt đang giữ tệp, không ghi được.
    await open({ year: '2025' });
    await modal.getByRole('alert').getByText(/đã được nhập cho máy này ở .*ĐỢT 10\/2026 \(mẫu 10-01\)/).waitFor();
    assert(await modal.getByRole('button', { name: 'Ghi đợt ngoại kiểm', exact: true }).isDisabled());
    await page.screenshot({ path: path.join(userDataDir, 'eqa-trung-nam.png') });
    await page.keyboard.press('Escape');
    await modal.waitFor({ state: 'hidden' });
    assert.equal((await rounds()).length, 1);

    // Báo cáo VEQAS không ghi ngày phát hành: ngày tạo tệp 23/10 chỉ dùng để hỏi lại.
    await page.locator('.btn-back').click();
    await page.getByRole('button', { name: 'Báo cáo', exact: true }).click();
    await page.selectOption('#eqa-report-machine', machine);
    const editor = page.getByRole('complementary', { name: 'Chỉnh sửa nội dung xem xét' });
    await editor.getByRole('heading', { name: 'Máy AU480', exact: true }).waitFor();
    const received = editor.getByLabel('Ngày nhận báo cáo', { exact: true });
    await received.fill('20/10/2026');
    await received.press('Tab');
    await editor.locator('[name=conclusion]').fill('Đã kiểm tra mẫu Glucose đạt yêu cầu.');
    await editor.locator('.eqa-review-extra summary').click();
    await editor.locator('[name=communication]').fill('Thông báo đến tổ sinh hoá.');
    const sign = editor.getByRole('button', { name: /^Ký phiếu / });
    const reviews = () => page.evaluate(async (scope) => (await window.qcApi.getEqaReport(scope)).reviews.map(r => r.received_date),
      { programId: round.programId, year: round.year, roundId: round.id, instrumentId: machine });
    const ask = page.getByRole('dialog', { name: 'Kiểm tra ngày nhận báo cáo' });
    await sign.click();
    await ask.getByText(/Ngày nhận 20\/10\/2026 sớm hơn ngày tạo tệp PDF 23\/10\/2026/).waitFor();
    await page.screenshot({ path: path.join(userDataDir, 'eqa-hoi-ngay.png') });
    await ask.getByRole('button', { name: 'Sửa ngày', exact: true }).click();
    await ask.waitFor({ state: 'hidden' });
    assert.deepEqual(await reviews(), [], 'chưa đồng ý thì chưa ký');
    await sign.click();
    await ask.getByRole('button', { name: 'Ký với ngày này', exact: true }).click();
    await page.locator('.eqa-history-toggle').click();
    await page.getByRole('region', { name: 'Lịch sử phiếu xem xét' }).getByRole('button', { name: 'Xem xét sơ khởi', exact: true }).waitFor();
    assert.deepEqual(await reviews(), ['2026-10-20']);
    assert.deepEqual(errors, []);
    console.log('# Ảnh: ' + userDataDir);
  } catch (error) {
    await page.screenshot({ path: path.join(userDataDir, 'hong.png') }).catch(() => {});
    console.log('# Ảnh lúc hỏng: ' + userDataDir);
    throw error;
  } finally {
    await app.close();
  }
});
