import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';

registerHooks({ resolve(specifier, context, next) {
  if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier)) {
    try { return next(`${specifier}.ts`, context); } catch { /* Vite tự nối đuôi trong ứng dụng. */ }
  }
  return next(specifier, context);
} });
const { REVIEW_HEADERS, dateTimeText, reviewForMachine } = await import('../renderer/lib/monthly-review-document.ts');
const { buildMonthlyReviewPrintHtml, reviewRowCells } = await import('../renderer/lib/monthly-review-print.ts');
const { groupReviewRows } = await import('../renderer/lib/monthly-review-groups.ts');
const { buildMonthlyReviewWorkbook } = await import('../renderer/lib/monthly-review-workbook.ts');
const { REPORT_STATUS_COLOR } = await import('../main/domain/report-palette.ts');
const identity = { labName: 'Phòng xét nghiệm', labDept: '', labAddress: '', logoData: '', form: { formCode: 'BM-XX-01', version: '1.0', effectiveDate: '' } };
const row = (over = {}) => ({ test_id: 'cl', test_name: 'Chloride (Cl)', instrument_name: 'Máy A', unit: '', decimal_places: 2, level: 1, lot: '1102', n: 10, accepted: 10, rejected: 0, unevaluated: 0, mean: 102, sd: 2, cv: 1.96, target_mean: 102, target_sd: 2, target_cv: 1.96, target_changed: false, shift_sd: 0, bias_pct: 0, voided: 0, voided_rejected: 0, ...over });
const table = (rows) => buildMonthlyReviewPrintHtml({ identity, data: { ym: '2026-11', rows, nce: [], totals: { points: 0, accepted: 0, rejected: 0, rejected_runs: 0, voided: 0, voided_rejected: 0, nce: 0, nce_open: 0 }, open_items: '' } }).match(/<table>([\s\S]*?)<\/table>/)[1];

test('nhóm máy và xét nghiệm chỉ cộng số điểm, giữ riêng từng mức và lô', () => {
  const rows = [
    row({ n: 4, accepted: 2, rejected: 1, unevaluated: 1, voided: 2 }),
    row({ lot: '1103', n: 6, accepted: 5, rejected: 1, mean: 120 }),
    row({ test_id: 'cl-2' }),
    row({ instrument_name: '' }),
    row({ instrument_name: '', test_id: 'cl-2' }),
  ];
  const groups = groupReviewRows(rows);
  assert.deepEqual(groups.map(group => [group.rowCount, group.tests.length, group.points, group.rejected]),
    [[3, 2, 20, 2], [1, 1, 10, 0], [1, 1, 10, 0]]);
  const [test] = groups[0].tests;
  assert.deepEqual([test.n, test.accepted, test.rejected, test.unevaluated, test.voided], [10, 7, 2, 1, 2]);
  assert.deepEqual(test.levels.map(level => [level.lot, level.mean]), [['1102', 102], ['1103', 120]]);
  assert.deepEqual(groupReviewRows([]), []);
});

test('bản in tháng: gộp máy chung và tên xét nghiệm, giữ đủ dòng mức/lô và giá trị', () => {
  const rows = ['cl', 'k', 'na'].flatMap((id, index) => [1, 2].map((level) => row({ test_id: id, test_name: id, level, mean: 100 + index * 10 + level })));
  const html = table(rows);
  assert.deepEqual(REVIEW_HEADERS.slice(0, 2), ['Máy', 'Xét nghiệm']);
  assert.deepEqual(reviewRowCells(rows[0]).slice(0, 2), ['Máy A', 'cl']);
  assert.match(html, /<tr><td rowspan="6">Máy A<\/td><td rowspan="2">cl<\/td>/);
  const [machine] = groupReviewRows(rows);
  assert.deepEqual(machine.tests.flatMap(test => test.levels), rows);
  assert.equal(machine.rowCount, rows.length);
  assert.match(html, /<td rowspan="6">Máy A<\/td>/);
  for (const id of ['cl', 'k', 'na']) assert.match(html, new RegExp(`<td rowspan="2">${id}</td>`));
  assert.equal((html.match(/<tr>/g) || []).length, 7);
  assert.equal((html.match(/<td>M1<\/td>/g) || []).length, 3);
  assert.equal((html.match(/<td>M2<\/td>/g) || []).length, 3);
  for (const r of rows) assert.ok(html.includes(`<td>${r.mean.toFixed(2)}</td>`));
});

test('bản in tháng: không gộp trùng tên khác định danh, khác máy hoặc nhóm không liền nhau', () => {
  const html = table([row({ test_id: 'a' }), row({ test_id: 'b' }), row({ test_id: 'a', instrument_name: 'Máy B' }), row({ test_id: 'a' })]);
  assert.equal((html.match(/<td rowspan="1">Chloride \(Cl\)<\/td>/g) || []).length, 4);
  assert.equal((html.match(/<tbody class="review-group">/g) || []).length, 3);
  assert.match(html, /<td rowspan="2">Máy A<\/td>/);
});

test('PDF và Excel tháng ghép đúng các cặp thực tế và đích, phân biệt điểm bị loại và huỷ', async () => {
  const rows = [
    row({ n: 12, accepted: 11, mean: 101.234, target_mean: 102, target_changed: true, sd: 1.6543,
      cv: 1.634, target_cv: 1.96, shift_sd: -0.383, bias_pct: -0.751, rejected: 1, voided: 2, voided_rejected: 1 }),
    row({ level: 2, lot: '1103', mean: null, sd: null, cv: null, target_cv: null, shift_sd: null, bias_pct: null }),
  ];
  const headers = ['Máy', 'Xét nghiệm', 'Mức', 'Lô', 'Điểm QC', 'Điểm TK', 'Mean', 'Mean đích',
    'SD', 'CV %', 'CV đích %', 'Dịch (SD)', 'Bias %', 'Bị loại', 'Huỷ'];
  const html = table(rows);
  assert.deepEqual([...html.matchAll(/<th>(.*?)<\/th>/g)].map(match => match[1]), headers);
  assert.deepEqual(reviewRowCells(rows[0]).slice(4), ['12', '11', '101.23', '102.00 *', '1.654', '1.63', '1.96', '-0.38', '-0.75', '1', '2 (1 lần chạy loại)']);
  assert.deepEqual([...html.matchAll(/<td class="(rejected|voided)">(.*?)<\/td>/g)].map(match => match.slice(1)),
    [['rejected', '1'], ['voided', '2 (1 lần chạy loại)']]);
  const data = { ym: '2026-11', rows, nce: [], open_items: '',
    totals: { points: 22, accepted: 21, rejected: 1, rejected_runs: 1, voided: 2, voided_rejected: 1, nce: 0, nce_open: 0 } };
  const sheet = (await buildMonthlyReviewWorkbook({ identity, data })).worksheets[0];
  const first = sheet.getSheetValues().findIndex(values => values?.[3] === 'M1');
  assert.deepEqual(sheet.getRow(first - 1).values.slice(1), headers);
  assert.deepEqual(sheet.getRow(first).values.slice(5), [12, 11, 101.234, 102, 1.6543, 1.634, 1.96, -0.383, -0.751, 1, 2]);
  assert.deepEqual(sheet.getRow(first + 1).values.slice(7), ['—', 102, '—', '—', '—', '—', '—', 0, 0]);
  assert.deepEqual([7, 8, 9, 10, 11, 12, 13, 15].map(col => sheet.getCell(first, col).numFmt),
    ['0.00', '0.00" *"', '0.000', '0.00', '0.00', '0.00', '0.00', '0" (1)"']);
  const argb = key => 'FF' + REPORT_STATUS_COLOR[key].slice(1).toUpperCase();
  for (const [col, role] of [[14, 'rej'], [15, 'warn']]) {
    const cell = sheet.getCell(first, col);
    assert.equal(cell.fill.fgColor.argb, argb(role + '-surface'));
    assert.equal(cell.font.color.argb, argb(role + '-text'));
    assert.notEqual(sheet.getCell(first + 1, col).fill?.pattern, 'solid');
  }
});

test('bản in tháng: giữ số liệu khác lô, escape ô gộp và xử lý tháng rỗng', () => {
  const html = table([row({ test_name: 'Cl <1>', instrument_name: 'Máy & A', lot: 'A' }), row({ test_name: 'Cl <1>', instrument_name: 'Máy & A', lot: 'B', level: 2 })]);
  assert.match(html, /<td rowspan="2">Cl &lt;1&gt;<\/td>/);
  assert.match(html, /<td rowspan="2">Máy &amp; A<\/td>/);
  assert.match(html, /<td class="lot">A<\/td>/);
  assert.match(html, /<td class="lot">B<\/td>/);
  assert.match(table([]), /<td colspan="15">Không có kết quả QC trong tháng\.<\/td>/);
});

test('bản ký cũ in và xuất Excel từ dữ liệu đã lưu, ghi rõ phần nhận diện còn thiếu', async () => {
  const data = {
    ym: '2026-11', rows: [row()], nce: [], open_items: 'Đang theo dõi thiết bị',
    totals: { points: 10, accepted: 10, rejected: 0, rejected_runs: 0, voided: 0, voided_rejected: 0, nce: 0, nce_open: 0 },
  };
  const signature = { id: 'lan-ky-1', ym: data.ym, conclusion: 'monitor', note: 'Rà soát & lưu lịch sử', reviewer_name: 'Người ký cũ', reviewer_username: 'ktv', reviewed_at: '2026-12-01T01:00:00Z' };
  const legacy = buildMonthlyReviewPrintHtml({ identity: null, data, signature });
  assert.match(legacy, /Lần ký này chưa lưu thông tin đơn vị và mẫu biểu/);
  assert.match(legacy, /10 kết quả · 10 dùng thống kê/);
  assert.match(legacy, /Đang theo dõi thiết bị/);
  assert.match(legacy, /Rà soát &amp; lưu lịch sử/);
  assert.match(legacy, /Người xem xét: Người ký cũ/);
  assert.doesNotMatch(legacy, /Mã biểu mẫu:|Ngày in:|Bản chưa ký/);
  const book = await buildMonthlyReviewWorkbook({ identity: null, data, signature });
  const text = book.worksheets[0].getSheetValues().flat().join(' ');
  assert.match(text, /Lần ký này chưa lưu thông tin đơn vị và mẫu biểu/);
  assert.match(text, /Người xem xét: Người ký cũ/);
  assert.doesNotMatch(text, /Mã biểu mẫu:|Ngày in:|Bản chưa ký/);

  const draft = buildMonthlyReviewPrintHtml({ identity, data });
  assert.match(draft, /Bản chưa ký/);
  assert.match(draft, /Mã biểu mẫu: BM-XX-01/);
  assert.doesNotMatch(draft, /Người xem xét: Người ký cũ/);
});

test('PDF và Excel theo máy tách hồ sơ trùng tên xét nghiệm, không suy diễn số liệu thiếu trong bản cũ', async () => {
  const data = {
    ym: '2026-11', rows: [row(), row({ instrument_name: 'Máy B', test_id: 'cl-2', lot: 'B-02' })],
    nce: ['A', 'B'].map(id => ({ instrument_name: 'Máy ' + id, test_name: 'Chloride (Cl)', nce_id: 'NCE-' + id, status: 'open' })),
    machine_summaries: ['A', 'B'].map(id => ({ instrument_name: 'Máy ' + id, open_items: 'Theo dõi NCE-' + id, rejected_runs: 0 })),
    open_items: 'Theo dõi NCE-A và NCE-B',
  };
  assert.equal(reviewForMachine(data, null), data);
  const signed = { ...data, rows: data.rows.map((item, index) => ({ ...item, instrument_id: 'id-' + index })),
    nce: data.nce.map((item, index) => ({ ...item, instrument_id: 'id-' + index })),
    machine_summaries: data.machine_summaries.map((item, index) => ({ ...item, instrument_id: 'id-' + index })) };
  assert.throws(() => reviewForMachine(signed, 'Máy B', 'máy-mới-trùng-tên'), /không có số liệu/);
  assert.throws(() => reviewForMachine(data, 'Máy B', 'id-1'), /chưa lưu mã máy/);
  const renamed = reviewForMachine(signed, 'Máy C', 'id-1');
  assert.equal(renamed.machineLabel, 'Máy B');
  assert.equal(renamed.rows[0].lot, 'B-02');
  assert.equal(renamed.nce[0].nce_id, 'NCE-B');
  assert.throws(() => reviewForMachine(data, 'Máy C'), /không có số liệu/);
  for (const legacy of [false, true]) {
    const selected = reviewForMachine(legacy ? { ...data, machine_summaries: undefined, nce: [{ nce_id: 'NCE-A' }] } : data, 'Máy B');
    const book = await buildMonthlyReviewWorkbook({ data: selected, identity });
    for (const text of [buildMonthlyReviewPrintHtml({ identity, data: selected }), book.worksheets[0].getSheetValues().flat().join(' ')]) {
      assert.match(text, /Máy B/);
      assert.match(text, /10 kết quả · 10 dùng thống kê/);
      assert.doesNotMatch(text, /Máy A|NCE-A/);
      if (legacy) {
        assert.match(text, /chưa lưu riêng/);
        assert.doesNotMatch(text, /0 hồ sơ NCE|0 lần chạy bị loại|Không có hồ sơ NCE/);
      } else {
        assert.match(text, /Theo dõi NCE-B/);
        assert.match(text, /1 hồ sơ NCE, 1 chưa đóng/);
      }
    }
  }
});

test('Excel biên bản tháng ghi rõ khi chưa có kết quả QC và hồ sơ NCE', async () => {
  const data = {
    ym: '2026-11', rows: [], nce: [], open_items: '',
    totals: { points: 0, accepted: 0, rejected: 0, rejected_runs: 0, voided: 0, voided_rejected: 0, nce: 0, nce_open: 0 },
  };
  const book = await buildMonthlyReviewWorkbook({ identity, data });
  const text = book.worksheets[0].getSheetValues().flat().join(' ');
  assert.match(text, /Không có kết quả QC trong tháng/);
  assert.match(text, /Không có hồ sơ NCE nào có lần chạy trong tháng/);
  assert.match(text, /Bản chưa ký/);
});

test('bản in và Excel nêu số điểm chưa đánh giá, loại sai số đầy đủ và ngày dd/mm/yyyy', async () => {
  const totals = { points: 22, accepted: 15, rejected: 0, rejected_runs: 0, voided: 0, voided_rejected: 0, nce: 1, nce_open: 1 };
  const data = { ym: '2026-11', rows: [row({ n: 12, accepted: 5, unevaluated: 7 }), row({ level: 2 })], totals, open_items: '',
    nce: [{ nce_id: 'NCE-1', test_name: 'Cl', instrument_name: 'Máy A', status: 'open', error_class: 'SE', detected_at: '2026-11-03' },
      { nce_id: 'NCE-2', test_name: 'Cl', instrument_name: 'Máy A', status: 'open', error_class: '', detected_at: '2026-11-03' }] };
  const signature = { id: 's', ym: data.ym, conclusion: 'ok', note: '', reviewer_name: 'A', reviewer_username: 'a', reviewed_at: '2027-01-02T08:51:00Z' };
  assert.match(dateTimeText(signature.reviewed_at), /15:51.*02\/01\/2027/);
  const html = buildMonthlyReviewPrintHtml({ identity, data, signature });
  const sheet = (await buildMonthlyReviewWorkbook({ identity, data, signature })).worksheets[0];
  const text = sheet.getSheetValues().flat().join(' ');
  for (const out of [html, text]) {
    assert.match(out, /22 kết quả · 15 dùng thống kê · 7 chưa đánh giá/);
    assert.match(out, /SE — Sai số hệ thống/);
    assert.match(out, /02\/01\/2027/);
  }
  assert.match(html, /<td>12 \(7 chưa đánh giá\)<\/td>/);
  assert.match(text, /số trong ngoặc là số điểm chưa đánh giá/);
  const first = sheet.getSheetValues().findIndex(values => values?.[3] === 'M1');
  assert.deepEqual([sheet.getRow(first).getCell(5).value, sheet.getRow(first).getCell(5).numFmt], [12, '0" (7)"']);
  // Trích từng máy khi bản cũ chưa lưu hồ sơ theo máy.
  const extract = reviewForMachine({ ...data, rows: [...data.rows, row({ instrument_name: 'Máy B' })], machine_summaries: undefined, nce: [{ nce_id: 'NCE-1' }] }, 'Máy A');
  assert.match(buildMonthlyReviewPrintHtml({ identity, data: extract }), /22 kết quả · 15 dùng thống kê · 7 chưa đánh giá · 0 điểm/);
  // Không có điểm chưa đánh giá, hoặc bản ký cũ thiếu trường này, thì giữ nguyên câu cũ.
  const legacy = { ...data, rows: [row({ unevaluated: undefined })] };
  for (const rows of [legacy.rows, [row()]]) assert.doesNotMatch(buildMonthlyReviewPrintHtml({ identity: null, data: { ...data, rows } }), /chưa đánh giá|NaN|undefined/);
});
