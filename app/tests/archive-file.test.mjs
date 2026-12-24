import test from 'node:test';
import assert from 'node:assert/strict';
import { CSV_BOM, matchesArchivedCsv } from '../renderer/lib/export.ts';

test('Chỉ chấp nhận đúng CSV đã xuất, đủ dấu tiếng Việt, BOM, xuống dòng và nội dung', async () => {
  const csv = 'Người tạo,Hash\r\nKỹ thuật viên,123';
  assert.equal(await matchesArchivedCsv(new Blob([CSV_BOM, csv]), csv), true);
  for (const text of ['', csv, CSV_BOM + csv.slice(0, -1), CSV_BOM + csv.replace('123', '124'), CSV_BOM + csv + '\n']) {
    assert.equal(await matchesArchivedCsv(new Blob([text]), csv), false);
  }
});
