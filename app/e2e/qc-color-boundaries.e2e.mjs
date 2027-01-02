// Đối chiếu số và màu từ cùng dữ liệu qua màn hình, Excel và PDF thật.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest, todayIn } from './helpers.mjs';

async function printRows(app, page, filePath) {
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, filePath);
  const printed = app.waitForEvent('window').then(win => win.waitForEvent('close'));
  await page.getByRole('button', { name: 'In PDF', exact: true }).first().click();
  await printed;
  const task = getDocument({ data: new Uint8Array(readFileSync(filePath)), useSystemFonts: true });
  try {
    const doc = await task.promise;
    const items = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const content = await (await doc.getPage(i)).getTextContent();
      items.push(...content.items.map(item => item.str));
    }
    return items.join(' ').replace(/\s+/g, ' ');
  } finally { await task.destroy(); }
}

test('Z sát 2s và 3s giữ đúng phía ngưỡng ở bảng, Excel và hai PDF', { timeout: 90_000 }, async () => {
  const { app, page, userDataDir, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    await page.evaluate(async ({ testId, date }) => {
      // Xen điểm tại Mean để tách các lần vượt ngưỡng đơn lẻ.
      for (const [index, val] of [16, 15, 16.001, 15, 16.5, 15, 16.501].entries()) {
        const result = await window.qcApi.addPoint({ data: { testId, date, level: 2, runId: String(index + 1), val } });
        if (!result.ok) throw Error(result.error.message);
      }
    }, { testId, date: await todayIn(page) });
    await openPage(page, 'Phân tích Westgard');
    await page.getByRole('heading', { name: 'Bảng điểm QC', exact: true }).waitFor();
    for (const [value, z, tone] of [['16.001', '+2.002s', 'warn'], ['16.50', '+3.00s', 'warn'], ['16.501', '+3.002s', 'rej']]) {
      const row = page.locator('.wg-table tbody tr').filter({ has: page.getByText(value, { exact: true }) });
      await row.getByText(z, { exact: true }).waitFor();
      await row.locator('.tag.' + tone).first().waitFor();
    }
    const pdf = await printRows(app, page, join(userDataDir, 'wg.pdf'));
    assert.match(pdf, /16\.5 15 0\.5 3\.00 Cảnh báo/);
    assert.match(pdf, /16\.501 15 0\.5 3\.002 Loại bỏ/);
    const file = join(userDataDir, 'wg.xlsx');
    await app.evaluate(({ session }, path) => {
      globalThis.westgardDownload = new Promise(resolve => session.defaultSession.once('will-download', (_, item) => {
        item.setSavePath(path);
        item.once('done', (_, state) => resolve(state));
      }));
    }, file);
    await page.getByRole('button', { name: 'Xuất Excel', exact: true }).first().click();
    assert.equal(await app.evaluate(() => globalThis.westgardDownload), 'completed');
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(file);
    const sheet = book.worksheets[0];
    // Bảng điểm nằm dưới phần đầu biểu mẫu và biểu đồ, nên tìm theo tiêu đề cột.
    let header = 1;
    while (header <= sheet.rowCount && sheet.getCell('H' + header).value !== 'Z') header++;
    assert.ok(header <= sheet.rowCount, 'tệp Excel có bảng điểm với cột Z');
    for (const [index, expected] of [2, 0, 2.002, 0, 3, 0, 3.002].entries()) {
      const actual = sheet.getCell('H' + (header + 1 + index)).value;
      assert.equal(typeof actual, 'number');
      assert.ok(Math.abs(actual - expected) < 1e-12);
    }
    await openPage(page, 'Báo cáo & Biểu mẫu');
    await page.locator('#rTest').fill('Glucose E2E');
    await page.getByRole('listbox').getByRole('option').click();
    await page.locator('#reportNceAppendix').uncheck();
    const iqc = await printRows(app, page, join(userDataDir, 'iqc.pdf'));
    assert.match(iqc, /16\.001 2\.002 Cảnh báo/);
    assert.match(iqc, /16\.501 3\.002 Loại bỏ/);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

async function prepareTea(page) {
  return page.evaluate(async () => {
    const api = window.qcApi;
    const must = (result) => { if (!result.ok) throw new Error(JSON.stringify(result.error)); return result.data; };
    const instrument = must(await api.saveInstrument({ data: { name: 'Máy rà soát' } }));
    must(await api.saveTeaRef({ data: {
      analyteId: 'qclab-sodium', name: 'Sodium', unit: 'mmol/L', labValue: 1.5, levelValues: [],
      labSource: 'regulation', reference: 'CLIA 2024', reason: 'Tiêu chí TEa đã xem xét cho xét nghiệm Natri',
      effectiveDate: '2026-01-01', approvedDate: '2026-01-01', nextReviewDate: '2027-01-01', preparedBy: 'KTV A', approvedBy: 'Trưởng khoa',
    } }));
    const assay = must(await api.saveTest({ data: { name: 'Sodium (Na)', teaRefKey: 'qclab-sodium', operationalTeaSource: 'lab', instrumentId: instrument.id, unit: 'mmol/L' } }));
    let latest;
    for (const [year, round, z] of [[2025, 'ĐỢT 01', 1.5], [2026, 'ĐỢT 02', 1.501]]) {
      latest = must(await api.importEqaRound({ data: {
        round: { program: 'Chương trình rà soát', provider: 'Trung tâm ngoại kiểm', programCode: 'REVIEW', unitCode: 'E2E',
          year, round, reportCode: `REVIEW-${year}`, reportDate: `${year}-02-20`, assignedLevel: '' },
        rows: [{ ref: 'R', code: 'R', instrument: instrument.name, sample: 'A', unit: 'mmol/L', result: 100 + z,
          assigned: 100, sigmaP: 1, zProvider: z, method: '', peerGroup: '', peer: {} }],
        mappings: [{ code: 'R', instrument: instrument.name, testId: assay.id }], source: 'pdf', sourceName: 'review.pdf',
      } }));
    }
    return { test: assay.id, year: '2026', program: latest.round.program_id, machine: instrument.id };
  });
}

test('EQA giữ z chấp nhận khi vượt TEa và dùng cùng nhãn cảnh báo ở cả hai màn hình', { timeout: 60_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const scope = await prepareTea(page);
    await openPage(page, 'Phân tích ngoại kiểm');
    await page.evaluate(query => { location.hash = '/eqa?' + new URLSearchParams(query); }, scope);
    await page.getByRole('button', { name: '% lệch / TEa', exact: true }).click();
    const legend = page.locator('[data-eqa-chart=pct] .qc-legend');
    await legend.locator('.qc-mark.warn').waitFor();
    assert.equal(await legend.locator('.qc-mark.rej').count(), 0);
    const row = page.locator('tr').filter({ hasText: '101.501' });
    for (const view of ['series', 'round']) {
      await row.locator('.tag.warn').filter({ hasText: 'Vượt TEa 1.500%' }).waitFor();
      await row.locator('.tag.ok').filter({ hasText: 'Chấp nhận' }).waitFor();
      if (view === 'series') {
        assert.equal(await page.locator('tr').filter({ hasText: 'ĐỢT 01' }).locator('.tag.warn').count(), 0);
        await row.locator('.eqa-test-link').click();
        await page.getByRole('button', { name: 'Mở đợt báo cáo', exact: true }).click();
        await page.getByText('Chi tiết kết quả ngoại kiểm', { exact: true }).waitFor();
      }
    }
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
