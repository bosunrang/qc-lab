import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';

export async function downloadReportExcel(app, button, file) {
  await app.evaluate(({ session }, filePath) => {
    globalThis.savedReport = new Promise(resolve => {
      session.defaultSession.once('will-download', (_event, item) => {
        const name = item.getFilename();
        item.setSavePath(filePath);
        item.once('done', (_event, state) => resolve({ state, name }));
      });
    });
  }, file);
  await button.click();
  const saved = await app.evaluate(() => globalThis.savedReport);
  assert.equal(saved.state, 'completed');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(file);
  return { workbook, name: saved.name };
}
