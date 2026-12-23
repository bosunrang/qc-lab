// Đọc báo cáo PDF "Bản phân tích kết quả ngoại kiểm tra" của TTKCXN TP.HCM
// (`domain/eqa/pdf-report.ts`). Fixture là chữ kèm toạ độ do pdf.js trích từ
// báo cáo thật BC20C đợt 09 (đơn vị 10026, nhóm Beckman DxC 700 AU) — đúng
// dữ liệu renderer đưa vào bộ đọc, không phải file PDF.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { parseEqaPdfReport, parseRiqasReport, parseVeqasReport, splitVeqasTitle } = require('../../app-dist/main/domain/eqa/pdf-report.js');
const { checkEqaImport, eqaPairKey } = require('../../app-dist/main/domain/eqa/import.js');

const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/veqas-bc20c-dot09.json', import.meta.url), 'utf8'));
const RIQAS_FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/riqas-mc-cycle23-sample7.json', import.meta.url), 'utf8'));
const clone = () => JSON.parse(JSON.stringify(FIXTURE));

test('tách tiêu đề thông số: mã là cụm ngoặc cuối, đơn vị sau nó', () => {
  assert.deepEqual(splitVeqasTitle('Alanine Aminotransferase (ALT (GPT)) U/L'), { name: 'Alanine Aminotransferase', code: 'ALT (GPT)', unit: 'U/L' });
  assert.deepEqual(splitVeqasTitle('LDL-Cholesterol (Pilot) (LDL) mmol/L'), { name: 'LDL-Cholesterol (Pilot)', code: 'LDL', unit: 'mmol/L' });
  assert.deepEqual(splitVeqasTitle('γ – Glutamyl Transferase (GGT) U/L'), { name: 'γ – Glutamyl Transferase', code: 'GGT', unit: 'U/L' });
});

test('đọc báo cáo thật: thông tin đợt, 16 thông số, nhóm so sánh, khớp trang tổng hợp', () => {
  const report = parseVeqasReport(FIXTURE);
  assert.deepEqual(report.errors, []);
  assert.equal(report.instrumentGroup, 'Beckman DxC 700 AU');
  assert.equal(report.samplePerFile, true, 'VEQAS: mã mẫu lấy từ tên tệp, người dùng kiểm khi nhập (S3)');
  assert.deepEqual(report.round, {
    program: 'CHƯƠNG TRÌNH NGOẠI KIỂM TRA SINH HÓA', provider: 'TRUNG TÂM KIỂM CHUẨN XÉT NGHIỆM TP.HCM', programCode: 'BC20C', unitCode: '10026',
    year: 2026, round: 'ĐỢT 09', reportCode: '200900161510', reportDate: '2026-10-15', assignedLevel: 'Nhóm thiết bị',
  });
  assert.match(report.warnings[0], /năm 2026 lấy theo ngày tạo file PDF/);
  assert.deepEqual(report.rows.map((r) => r.code), ['ALT (GPT)', 'ALB', 'AST (GOT)', 'BILI-D', 'BILI-T', 'Chloride', 'CHOL', 'CREA', 'GLUC', 'HDL', 'LDL', 'Potassium', 'Sodium', 'TRIG', 'URIC', 'GGT']);
  const alt = report.rows[0];
  assert.deepEqual([alt.unit, alt.result, alt.assigned, alt.sigmaP, alt.zProvider, alt.sample, alt.method, alt.peerGroup],
    ['U/L', 141, 141.069, 9.405, -0.01, '09-01', 'Beckman Mod. IFCC Ref. without P5P', 'Beckman DxC 700 AU']);
  assert.deepEqual(alt.peer, {
    all: { n: 8611, mean: 140.876, sd: 11.56, cv: 8 },
    method: { n: 1279, mean: 141.359, sd: 11.6, cv: 3.6 },
    instrument: { n: 1108, mean: 141.069, sd: 11.58, cv: 3.4 },
  });
  // "Tât cả phương pháp" (báo cáo gõ thiếu dấu) vẫn nhận là nhóm tất cả phương pháp.
  assert.equal(report.rows.find((r) => r.code === 'AST (GOT)').peer.all.n, 8577);
});

test('VEQAS: cảnh báo bên phải cùng hàng với giá trị ấn định và σp không làm mất CHOL', () => {
  const doc = clone();
  const page = doc.pages.find((items) => items.some((item) => item.str.includes('(CHOL)')));
  // Vị trí hai dòng cảnh báo trên mẫu BC05A_25, lệch dưới 3 điểm so với hai hàng số liệu.
  page.push(
    { str: 'Lưu ý cảnh báo: 9 kết quả z-score liên', x: 352.2, y: 622.5 },
    { str: 'tiếp nằm cùng bên', x: 352.2, y: 608.8 },
  );
  const report = parseEqaPdfReport(doc);
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.rows, parseEqaPdfReport(FIXTURE).rows);
});

test('VEQAS: số trong cảnh báo không được thay thế σp bị thiếu hoặc che sai lệch với trang tổng hợp', () => {
  const doc = clone();
  const page = doc.pages.find((items) => items.some((item) => item.str.includes('(CHOL)')));
  const sigma = page.find((item) => item.str === '0.240' && item.y === 606.2);
  page.push({ str: 'Lưu ý cảnh báo: 0.240', x: 352.2, y: sigma.y });
  sigma.str = '0.250';
  assert.match(parseEqaPdfReport(doc).errors.join('\n'), /CHOL — số liệu trang 8 khác trang tổng hợp/);
  sigma.str = '';
  assert.match(parseEqaPdfReport(doc).errors.join('\n'), /trang 8 \(CHOL\): không đọc được/);
});

test('số liệu trang chi tiết khác trang tổng hợp là lỗi chặn; file không phải báo cáo bị từ chối', () => {
  const doc = clone();
  const page = doc.pages[1];
  const item = page.find((i) => i.str.trim() === '141.000' && i.x < 300);
  item.str = '114.000';
  assert.match(parseVeqasReport(doc).errors.join('\n'), /ALT \(GPT\) — số liệu trang 2 khác trang tổng hợp/);

  const empty = parseVeqasReport({ fileName: 'khac.pdf', pages: [[{ str: 'Hoá đơn', x: 10, y: 10 }]], creationDate: '' });
  assert.match(empty.errors.join('\n'), /không phải bản phân tích kết quả ngoại kiểm/);
  assert.match(empty.errors.join('\n'), /không xác định được năm/);
});

test('dòng đọc từ PDF đi qua đúng cổng kiểm của main: z app khớp z nhà cung cấp', () => {
  const report = parseVeqasReport(FIXTURE);
  // Renderer thay nhóm thiết bị bằng máy của PXN mà người dùng chọn.
  const rows = report.rows.map((r) => ({ ...r, instrument: 'DxC700' }));
  const tests = rows.map((r, i) => ({ id: `t${i}`, name: r.code, display_name: '', standard_name: '', abbreviation: '', aliases: [], instrument_id: 'dxc', instrument_name: 'DxC700', instrument_model: '', active: true }));
  const mapping = new Map(rows.map((r, i) => [eqaPairKey(r.code, 'DxC700'), `t${i}`]));
  const check = checkEqaImport({ round: report.round, rows }, { tests, mapping });
  assert.equal(check.blocking, 0, JSON.stringify(check.rows.filter((r) => r.errors.length).map((r) => r.errors)));
  assert.ok(check.rows.every((r) => r.providerCheck === 'match' || r.providerCheck === 'none'), 'z tính lại khớp z trên báo cáo');
  assert.ok(check.rows.every((r) => r.cls === 'ok'));
});

test('đọc báo cáo RIQAS thật: nhận dạng mẫu, Cycle/Sample, SDPA và đối chiếu trang tổng hợp', () => {
  const report = parseRiqasReport(RIQAS_FIXTURE);
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.warnings, []);
  assert.equal(report.instrumentGroup, 'Medica Easylyte Plus');
  assert.deepEqual(report.round, {
    program: 'MONTHLY CLINICAL CHEMISTRY', provider: 'RIQAS - Randox Laboratories', programCode: 'MC', unitCode: '231210.11',
    year: 2026, round: 'CYCLE 23 SAMPLE 7', reportCode: '231210.11-23-7', reportDate: '2026-07-29', assignedLevel: 'Nhóm thiết bị',
  });
  assert.deepEqual(report.rows.map((row) => row.code), ['Chloride', 'Potassium', 'Sodium']);
  assert.deepEqual(report.rows.map((row) => [row.result, row.assigned, row.sigmaP, row.zProvider]), [
    [111.2, 112.325, 2.94, -0.38], [5.89, 5.89, 0.18, 0], [152.9, 153.906, 3.27, -0.31],
  ]);
  assert.equal(report.rows[0].peerGroup, 'Medica Corporation Medica Easylyte instrument');
  assert.deepEqual(report.rows[0].peer, {
    all: { n: 5361, mean: 110.262, sd: 2.88, cv: 2.8 },
    method: { n: 4949, mean: 110.125, sd: 2.88, cv: 2.7 },
    instrument: { n: 66, mean: 112.325, sd: 2.94, cv: 3 },
  });
  assert.equal(parseEqaPdfReport(RIQAS_FIXTURE).round.provider, 'RIQAS - Randox Laboratories');
  assert.equal(parseEqaPdfReport(FIXTURE).round.provider, 'TRUNG TÂM KIỂM CHUẨN XÉT NGHIỆM TP.HCM');
});

test('dòng RIQAS đi qua cổng kiểm của main và SDI khớp z tính lại', () => {
  const report = parseEqaPdfReport(RIQAS_FIXTURE);
  const rows = report.rows.map((row) => ({ ...row, instrument: 'EasyLyte Plus' }));
  const tests = rows.map((row, index) => ({
    id: `riqas-${index}`, name: row.code, display_name: '', standard_name: '', abbreviation: '', aliases: [],
    instrument_id: 'easylyte', instrument_name: 'EasyLyte Plus', instrument_model: '', active: true,
  }));
  const mapping = new Map(rows.map((row, index) => [eqaPairKey(row.code, 'EasyLyte Plus'), `riqas-${index}`]));
  const check = checkEqaImport({ round: report.round, rows }, { tests, mapping });
  assert.equal(check.blocking, 0, JSON.stringify(check.rows.filter((row) => row.errors.length).map((row) => row.errors)));
  assert.ok(check.rows.every((row) => row.providerCheck === 'match'));
  assert.ok(check.rows.every((row) => row.cls === 'ok'));
});

for (const [name, fixture, instrument] of [
  ['VEQAS BC20C', FIXTURE, 'DxC700'],
  ['RIQAS MC', RIQAS_FIXTURE, 'EasyLyte Plus'],
]) {
  test(`${name}: chặn ánh xạ sai máy, đã ngừng dùng hoặc trùng xét nghiệm ngay trên các dòng đọc từ PDF`, () => {
    const report = parseEqaPdfReport(fixture);
    assert.deepEqual(report.errors, []);
    const rows = report.rows.map(row => ({ ...row, instrument, instrumentId: 'machine' }));
    const tests = rows.map((row, i) => ({
      id: `test-${i}`, name: row.code, display_name: '', standard_name: '', abbreviation: '', aliases: [],
      instrument_id: 'machine', instrument_name: instrument, instrument_model: '', active: true,
    }));
    const mapping = new Map(rows.map((row, i) => [eqaPairKey(row.code, instrument), tests[i].id]));
    // Cùng tên với xét nghiệm đúng để kiểm tra cả danh sách gợi ý tự động.
    tests.push({ ...tests[0], id: 'other', instrument_id: 'second', instrument_name: 'Máy khác' },
      { ...tests[0], id: 'inactive', active: false });
    const check = id => checkEqaImport({ round: report.round, rows }, {
      tests, mapping: new Map(mapping).set(eqaPairKey(rows[0].code, instrument), id),
    });
    for (const id of ['other', 'inactive']) {
      const invalid = check(id);
      assert.equal(invalid.blocking, 1);
      assert.equal(invalid.pairs[0].mappingIssue, 'invalid');
      assert.equal(invalid.rows[0].testId, null);
      assert.deepEqual(invalid.pairs[0].suggestions, [tests[0].id]);
    }
    const duplicate = check(tests[1].id);
    assert.equal(duplicate.blocking, 2);
    assert.deepEqual(duplicate.pairs.slice(0, 2).map(p => p.mappingIssue), ['duplicate', 'duplicate']);
    const corrected = check(tests[0].id);
    assert.equal(corrected.blocking, 0);
    assert.deepEqual(corrected.rows.map(r => r.testId), [...mapping.values()]);
    assert.deepEqual(corrected.rows.map(r => r.result), report.rows.map(r => r.result));
  });
}
