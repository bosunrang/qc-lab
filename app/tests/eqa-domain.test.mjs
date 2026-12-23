// Nghiệp vụ thuần của phân hệ Ngoại kiểm (docs/Nghiệp vụ/EQA-PLAN-2026-10-28.md):
// xếp loại theo ISO 13528 (E-01), đối chiếu z với báo cáo (E-03), gộp báo cáo
// từng máy và kiểm một lần nhập. Bộ đọc PDF có test riêng ở `eqa-pdf.test.mjs`.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const {
  eqaClass, eqaZ, eqaPct, eqaProviderCheck, eqaPeerComparison, eqaCounts, eqaSuggestTests, eqaRoundNumber,
} = require('../../app-dist/main/domain/eqa/evaluation.js');
const { mergeEqaSources, groupEqaSources, checkEqaImport, eqaPairKey, eqaDate } = require('../../app-dist/main/domain/eqa/import.js');

test('E-01: |z| ≤ 2,0 chấp nhận, 2,0 < |z| < 3,0 cảnh báo, |z| ≥ 3,0 không chấp nhận', () => {
  assert.equal(eqaClass(2), 'ok', '|z| = 2,00 là chấp nhận (công cụ cũ xếp nhầm cảnh báo)');
  assert.equal(eqaClass(-2.004), 'ok', 'so trên z làm tròn 2 chữ số như báo cáo');
  assert.equal(eqaClass(2.01), 'warn');
  assert.equal(eqaClass(-2.99), 'warn');
  assert.equal(eqaClass(3), 'rej');
  assert.equal(eqaClass(-3.5), 'rej');
  assert.equal(eqaZ(54.278, 55, 4.917).toFixed(4), '-0.1468');
  assert.equal(eqaZ(1, 1, 0), null, 'σp phải dương');
  assert.equal(eqaPct(110, 100), 10);
  assert.equal(eqaPct(1, 0), null);
});

test('E-03: đối chiếu z với z trên báo cáo', () => {
  assert.equal(eqaProviderCheck(0.147, 0.15), 'match', 'lệch do làm tròn của nhà cung cấp');
  assert.equal(eqaProviderCheck(-0.147, 0.15), 'swapped');
  assert.equal(eqaProviderCheck(0.5, 1.2), 'mismatch');
  // E-14: trái dấu dù khác độ lớn vẫn là ngược chiều báo cáo, chặn dòng.
  assert.equal(eqaProviderCheck(1.5, -1), 'swapped');
  assert.equal(eqaProviderCheck(0.01, -0.5), 'mismatch', 'z tính lại gần 0 thì không xác định được chiều');
  assert.equal(eqaProviderCheck(0.01, -0.01), 'match');
  assert.equal(eqaProviderCheck(0.3, null), 'none');
});

test('E-03: so hai chữ số thập phân, giữ kiểm tra chiều và ranh giới xếp loại', () => {
  for (const sign of [-1, 1]) {
    assert.equal(eqaProviderCheck(sign * 0.42, sign * 0.40), 'match');
    assert.equal(eqaProviderCheck(sign * 0.4249, sign * 0.40), 'match');
    assert.equal(eqaProviderCheck(sign * 0.4251, sign * 0.40), 'mismatch');
    assert.equal(eqaProviderCheck(sign * 2.01, sign * 2), 'mismatch');
    assert.equal(eqaProviderCheck(sign * 2.99, sign * 3), 'mismatch');
    assert.equal(eqaProviderCheck(sign * 1.51, sign * 1.5, { zWarn: 1.5, zReject: 2.5 }), 'mismatch');
    assert.equal(eqaProviderCheck(sign * 2.01, sign * 2, { zWarn: 1.5, zReject: 2.5 }), 'match');
    assert.equal(eqaProviderCheck(sign * 0.021, -sign * 0.021), 'swapped');
  }
});

test('so nhóm đồng đẳng, tỷ lệ chấp nhận, gợi ý xét nghiệm, số đợt', () => {
  const [peer] = eqaPeerComparison(105, { instrument: { mean: 100, sd: 2.5, cv: 2.5, n: 30 } });
  assert.deepEqual([peer.level, peer.sdi, peer.pct], ['instrument', 2, 5]);
  assert.deepEqual(eqaCounts(['ok', 'ok', 'warn', 'rej']), { total: 4, ok: 2, warn: 1, rej: 1, acceptPct: 50 });
  const catalog = [
    { id: 'alt-au', name: 'ALT', display_name: '', standard_name: '', abbreviation: 'ALT', aliases: ['GPT'], instrument_id: 'au', instrument_name: 'AU5800', instrument_model: '', active: true },
    { id: 'alt-dxc', name: 'ALT', display_name: '', standard_name: '', abbreviation: 'ALT', aliases: [], instrument_id: 'dxc', instrument_name: 'DxC 700', instrument_model: 'DxC700', active: true },
    { id: 'ast-au', name: 'AST', display_name: '', standard_name: '', abbreviation: 'AST', aliases: [], instrument_id: 'au', instrument_name: 'AU5800', instrument_model: '', active: true },
  ];
  assert.deepEqual(eqaSuggestTests('ALT(GPT)', 'AU5800', catalog), ['alt-au']);
  assert.deepEqual(eqaSuggestTests('ALT(GPT)', 'DxC700', catalog), ['alt-dxc'], 'so tên máy không phân biệt khoảng trắng');
  assert.deepEqual(eqaSuggestTests('ALT', 'AU580', catalog), [], 'tên máy chỉ khớp một phần không được gợi ý');
  assert.deepEqual(eqaSuggestTests('ALT', 'AU5800', catalog, 'dxc'), [], 'không gợi ý chéo máy');
  assert.deepEqual(eqaSuggestTests('Calcium', 'AU5800', catalog), []);
  assert.equal(eqaRoundNumber('ĐỢT 09'), 9);
  assert.equal(eqaDate('2026-03-15T08:00:00Z'), '2026-03-15');
  assert.equal(eqaDate('15/03/2026'), '', 'chỉ nhận ngày ISO');
});

test('gộp báo cáo từng máy của cùng đợt; báo cáo khác đợt bị từ chối', () => {
  const round = { program: 'SINH HÓA', provider: 'TTKCXN', programCode: 'BC20C', unitCode: '10026', year: 2026, round: 'ĐỢT 09' };
  const one = (instrument, over = {}) => ({ round: { ...round, ...over }, rows: [{ ref: instrument, code: 'ALT', instrument }], errors: [], warnings: [`${instrument}: cảnh báo`] });
  const merged = mergeEqaSources([one('AU5800'), one('DxC700'), one('Cobas', { round: 'ĐỢT 08' })], ['au.pdf', 'dxc.pdf', 'cobas.pdf']);
  assert.deepEqual(merged.rows.map((r) => r.instrument), ['AU5800', 'DxC700']);
  assert.match(merged.errors[0], /cobas\.pdf: thuộc đợt khác/);
  assert.equal(merged.warnings.length, 3);
});

test('báo cáo thiếu mã đơn vị không được gộp theo mã chương trình nếu tên hoặc đơn vị tổ chức khác nhau', () => {
  const report = (over = {}) => ({ round: { program: 'Sinh hóa', provider: 'Trung tâm A', programCode: 'BC', unitCode: '', year: 2026, round: 'ĐỢT 09', ...over }, rows: [{}], errors: [] });
  const a = report(), b = report({ provider: 'Trung tâm B' }), c = report({ program: 'Sinh hóa khác' });
  assert.equal(groupEqaSources([a, b, c]).length, 3);
  assert.equal(mergeEqaSources([a, b, c]).errors.length, 2);
  assert.equal(groupEqaSources([report({ unitCode: '01' }), report({ unitCode: '01', provider: 'Tên viết tắt' })]).length, 1);
});

test('nhập nhiều đợt: chia file theo đợt, xếp theo năm rồi số đợt, file lỗi thành nhóm riêng', () => {
  const src = (round, year, instrument, rows = 1) => ({ round: { program: 'MC', provider: 'RIQAS', programCode: 'MC', unitCode: '231210.11', year, round },
    rows: Array.from({ length: rows }, () => ({ ref: instrument, code: 'Na', instrument })), errors: [], warnings: [] });
  const groups = groupEqaSources([
    src('CYCLE 23 SAMPLE 2', 2026, 'EasyLyte'), src('CYCLE 22 SAMPLE 12', 2025, 'EasyLyte'),
    src('CYCLE 23 SAMPLE 1', 2026, 'EasyLyte'), src('CYCLE 23 SAMPLE 1', 2026, 'Máy 2'), src('', null, '', 0),
  ]);
  assert.deepEqual(groups.map((g) => [g.round.round, g.indices]), [
    ['', [4]], ['CYCLE 22 SAMPLE 12', [1]], ['CYCLE 23 SAMPLE 1', [2, 3]], ['CYCLE 23 SAMPLE 2', [0]],
  ]);
  assert.equal(groupEqaSources([src('ĐỢT 09', 2026, 'AU'), src('ĐỢT 09', 2025, 'AU')]).length, 2, 'khác năm là khác đợt');
});

const TESTS = [
  { id: 'alt-au', name: 'ALT', display_name: '', standard_name: '', abbreviation: 'ALT', aliases: [], instrument_id: 'au', instrument_name: 'AU5800', instrument_model: '', active: true },
  { id: 'ast-au', name: 'AST', display_name: '', standard_name: '', abbreviation: 'AST', aliases: [], instrument_id: 'au', instrument_name: 'AU5800', instrument_model: '', active: true },
];
const ROUND = { program: 'SINH HÓA', provider: 'TTKCXN', year: 2026, round: 'ĐỢT 01' };
const row = (over) => ({ ref: 'r', code: 'ALT', instrument: 'AU5800', sample: 'S1', unit: 'U/L', result: 55, assigned: 54.278, sigmaP: 4.917, zProvider: 0.15, peer: {}, ...over });
const ctx = (over = {}) => ({ tests: TESTS, mapping: new Map([[eqaPairKey('ALT', 'AU5800'), 'alt-au'], [eqaPairKey('AST', 'AU5800'), 'ast-au']]), ...over });

test('Lưu ý nhập PDF dùng đúng z đã làm tròn để xếp loại ở cả hai phía ngưỡng', () => {
  for (const sign of [1, -1]) {
    const point = (z, zProvider) => checkEqaImport({ round: ROUND, rows: [
      row({ result: sign * z, assigned: 0, sigmaP: 1, zProvider: sign * zProvider }),
    ] }, ctx()).rows[0];
    const prefix = sign < 0 ? '-' : '';
    const calculated = point(2.005, 2);
    assert.equal(calculated.cls, 'ok');
    assert.ok(calculated.warnings.some(w => w.includes('Cảnh báo (z = ' + prefix + '2.01)')));
    const official = point(2, 2.005);
    assert.equal(official.cls, 'warn');
    assert.ok(official.warnings.some(w => w.includes('PDF ghi Cảnh báo (z = ' + prefix + '2.01)')));
  }
});

test('VEQAS đợt 08: chênh lệch nhỏ ở BILI-T và UREA không tạo lưu ý, giữ cả hai điểm z', () => {
  const rows = [
    row({ code: 'BILI-T', result: 0.290, assigned: 0.324, sigmaP: 0.096, zProvider: -0.33 }),
    row({ code: 'UREA', result: 20.400, assigned: 19.078, sigmaP: 3.127, zProvider: 0.40 }),
  ];
  const tests = rows.map(({ code }) => ({ ...TESTS[0], id: code, name: code, abbreviation: code }));
  const mapping = new Map(rows.map((r) => [eqaPairKey(r.code, r.instrument), r.code]));
  const check = checkEqaImport({ round: ROUND, rows }, { tests, mapping });
  assert.equal(check.blocking, 0);
  for (const r of check.rows) {
    assert.ok(Math.abs(r.z - r.zProvider) > 0.02, 'vẫn lưu giá trị chưa làm tròn');
    assert.equal(r.providerCheck, 'match');
    assert.deepEqual(r.warnings, []);
    assert.equal(r.zOfficial, r.zProvider);
    assert.equal(r.cls, 'ok');
  }
});

test('ánh xạ theo đúng mã máy kể cả khi hai máy cùng tên chuẩn hoá', () => {
  const other = { ...TESTS[0], id: 'alt-b', instrument_id: 'au2', instrument_name: 'AU 5800' };
  const catalog = ctx({ tests: [...TESTS, other] });
  const check = (instrumentId) => checkEqaImport({ round: ROUND, rows: [row({ instrumentId })] }, catalog);
  assert.equal(check(undefined).blocking, 1, 'không tự suy đoán máy cho bản nháp chỉ có tên');
  assert.equal(check('au2').blocking, 1, 'không dùng lại ánh xạ thuộc máy cùng tên');
  assert.equal(check('au').blocking, 0);
  assert.deepEqual(check('au').pairs[0].suggestions, ['alt-au']);
  assert.equal(check('khong-ton-tai').blocking, 1);
});

test('trùng ánh xạ chỉ tính trong cùng máy và mẫu, đánh dấu đủ các mã liên quan', () => {
  const mapping = new Map(['ALT', 'GPT', 'SGPT'].map(code => [eqaPairKey(code, 'AU5800'), 'alt-au']));
  const rows = [row(), row({ code: 'GPT', sample: 'S2' }), row({ code: 'SGPT', sample: 'S3' })];
  assert.equal(checkEqaImport({ round: ROUND, rows }, ctx({ mapping })).blocking, 0);
  const same = checkEqaImport({ round: ROUND, rows: rows.map(r => ({ ...r, sample: 'S1' })) }, ctx({ mapping }));
  assert.equal(same.blocking, 3);
  assert.ok(same.pairs.every(p => p.mappingIssue === 'duplicate'));
  assert.ok(same.rows.every(r => r.errors.some(error => error.includes('ALT, GPT, SGPT'))));
  const blank = checkEqaImport({ round: ROUND, rows: rows.map(r => ({ ...r, sample: '' })) }, ctx({ mapping }));
  assert.equal(blank.blocking, 3, 'mẫu trống của RIQAS vẫn kiểm tra trùng xét nghiệm');
});

test('kiểm một lần nhập: ánh xạ, trùng mẫu, z và xếp loại theo z nhà cung cấp (E-04)', () => {
  const ok = checkEqaImport({ round: ROUND, rows: [row(), row({ code: 'AST', sample: 'S1', result: 40, assigned: 30, sigmaP: 3, zProvider: 3.33 })] }, ctx());
  assert.equal(ok.blocking, 0, JSON.stringify(ok.rows.map((r) => r.errors)));
  assert.equal(ok.rows[0].cls, 'ok');
  assert.equal(ok.rows[1].cls, 'rej');
  assert.equal(ok.rows[0].providerCheck, 'match');

  const unmapped = checkEqaImport({ round: ROUND, rows: [row({ code: 'GLU' })] }, ctx());
  assert.match(unmapped.rows[0].errors[0], /chưa ánh xạ/);
  assert.deepEqual(unmapped.pairs.map((p) => [p.code, p.testId]), [['GLU', null]]);

  const dup = checkEqaImport({ round: ROUND, rows: [row(), row({ ref: 'r2' })] }, ctx());
  assert.match(dup.rows[1].errors[0], /trùng mẫu/);

  const mismatch = checkEqaImport({ round: ROUND, rows: [row({ zProvider: 0.9 })] }, ctx());
  assert.equal(mismatch.blocking, 0, 'lệch khác chỉ là cảnh báo');
  assert.match(mismatch.rows[0].warnings[0], /lệch z trên báo cáo/);

  const badRound = checkEqaImport({ round: { ...ROUND, year: 'x' }, rows: [row()] }, ctx());
  assert.deepEqual(badRound.roundErrors, ['Năm ngoại kiểm không hợp lệ.']);
});

test('chặn z tràn số dù có điểm nhà cung cấp', () => {
  const check = checkEqaImport({ round: ROUND, rows: [row({ result: 1e300, sigmaP: 1e-200 })] }, ctx());
  assert.equal(check.blocking, 1);
  assert.match(check.rows[0].errors.join(' '), /phạm vi tính toán/);
});

test('E-03: z tính lại ngược dấu z trên báo cáo là lỗi chặn của dòng đó', () => {
  const flipped = checkEqaImport({ round: ROUND, rows: [row({ result: 54.278, assigned: 55 }), row({ code: 'AST', result: 40, assigned: 30, sigmaP: 3, zProvider: 3.33 })] }, ctx());
  assert.equal(flipped.blocking, 1);
  assert.match(flipped.rows[0].errors[0], /ngược dấu z trên báo cáo/);
  assert.equal(flipped.rows[0].providerCheck, 'swapped');
});

test('tổng quan: máy chưa có báo cáo theo chương trình–năm, kể cả khi nhập đợt muộn trước', () => {
  const { eqaMissingInstruments } = require('../../app-dist/main/domain/eqa/overview.js');
  const round = (id, year, instrumentIds, status = 'open', programId = 'p1') => ({ id, programId, year, status, instrumentIds });
  const missing = eqaMissingInstruments([
    round('d09', 2026, ['au', 'dxc']),
    round('d08', 2026, ['au']),
    round('d07', 2026, [], 'cancelled'),
    round('d12', 2025, ['c501']),
    round('x01', 2026, ['easy'], 'open', 'p2'),
  ]);
  assert.deepEqual([...missing], [['d08', ['dxc']]], 'đợt 08 nhập sau đợt 09 vẫn báo thiếu DxC; đợt huỷ, năm khác, chương trình khác không tính');
  // Đợt đã khai máy trong lịch: so với đúng danh sách đó, kể cả đợt duy nhất của năm.
  const planned = eqaMissingInstruments([{ ...round('d01', 2027, ['au']), expectedIds: ['au', 'c501'] }, { ...round('d02', 2027, ['au', 'dxc']), expectedIds: ['au'] }]);
  assert.deepEqual([...planned], [['d01', ['c501']]], 'máy cố ý bỏ ra khỏi đợt không bị báo thiếu');
});
