// Oracle cho lớp giải TEa dùng khi tạo kỳ Six Sigma. Những giới hạn CLIA
// tuyệt đối là nghiệp vụ lâm sàng: chỉ quy đổi khi Mean + đơn vị hợp lệ và
// không được thay bằng nhánh Ricos một cách im lặng.
import assert from 'node:assert/strict';
import { findCatalog, labLevelTeas, resolveTea, teaCriterionText } from '../../app-dist/main/domain/sigma-tea-core.js';
import { TEA_CATALOG_WITH_CLIA_ABSOLUTE } from '../../app-dist/main/domain/tea-catalog.js';

const sodium = {
  name: 'Sodium', tea_ref_key: '', unit: 'mmol/L', tea: 0,
};
const catalog = [{ id: 'qclab-sodium', name: 'Sodium', abbr: 'Na', unit: 'mmol/L', clia: null, ricos: 0.73, cliaAbsolute: 4, cliaAbsoluteUnit: 'mmol/L' }];

assert.equal(findCatalog(sodium, catalog)?.id, 'qclab-sodium');
assert.equal(findCatalog({ ...sodium, tea_ref_key: 'khoa-cu-khong-con' }, catalog)?.id, 'qclab-sodium', 'khoá cũ hỏng phải thử lại bằng tên khớp chính xác');
const cliaAt100 = resolveTea(sodium, [], catalog, 'clia', 100);
assert.equal(cliaAt100.value, 4, '±4 mmol/L ở Mean 100 phải thành 4%');
assert.match(cliaAt100.criterion, /±4 mmol\/L/);
const cliaAt200 = resolveTea(sodium, [], catalog, 'clia', 200);
assert.equal(cliaAt200.value, 2, 'cùng giới hạn tuyệt đối ở Mean 200 phải thành 2%, không được dùng TEa của mức 1');

const customClia = resolveTea(
  { id: 't-custom', name: 'Custom marker', tea_ref_key: 'marker-x', unit: 'liter', tea: 0 },
  [{ name: 'Marker X', aliases_json: '["marker-x"]', lab: null, lab_source: '', clia: 3, clia_rule: 'greater-of', clia_absolute: 0.05, clia_absolute_unit: 'L' }], [],
  'clia', 1,
);
assert.equal(customClia.value, 5, 'hồ sơ CLIA tự khai phải dùng alias, chuẩn hoá liter/L và giới hạn tuyệt đối');
assert.equal(findCatalog({ ...sodium, name: 'CK-MB', tea_ref_key: '' }, [{ id: 'ck', name: 'Creatine kinase', abbr: 'CK', unit: 'U/L', clia: 20, ricos: null }]), null, 'không được ghép mơ hồ CK-MB vào CK');

const cliaNoMean = resolveTea(sodium, [], catalog, 'clia', null);
assert.equal(cliaNoMean.value, null, 'không được đoán TEa% từ giới hạn tuyệt đối khi thiếu Mean');
assert.match(cliaNoMean.note || '', /Cần Mean/);

const mismatch = resolveTea({ ...sodium, unit: 'mg/dL' }, [], catalog, 'clia', 100);
assert.equal(mismatch.value, null, 'đơn vị lệch không được áp dụng giới hạn tuyệt đối');
assert.match(mismatch.note || '', /không khớp/);

const ricos = resolveTea(sodium, [], catalog, 'ricos', 100);
assert.equal(ricos.value, 0.73);

const lab = resolveTea(sodium, [{ name: 'Sodium', lab: 2.5, lab_source: 'SOP-01' }], catalog, 'lab', 100);
assert.equal(lab.value, 2.5);
const labByGenericLevelRef = [{ name: 'Sodium', lab: 2.5, lab_source: 'SOP-02',
  lab_level_defaults: [{ level: 1, tea: 6.5 }, { level: 2, tea: 7.5 }],
}];
assert.equal(resolveTea(sodium, labByGenericLevelRef, catalog, 'lab', 100, 1).value, 6.5, 'TEa riêng của mức phải thắng TEa chung');
assert.equal(resolveTea(sodium, labByGenericLevelRef, catalog, 'lab', 100, 2).value, 7.5);
assert.equal(resolveTea(sodium, labByGenericLevelRef, catalog, 'lab', 100).value, 2.5, 'không có mức thì chỉ trả TEa chung');
assert.equal(resolveTea(sodium, labByGenericLevelRef, catalog, 'lab', 100, 3).value, 2.5, 'mức chưa khai riêng phải rơi về TEa chung');
assert.equal(resolveTea(sodium, [{ ...labByGenericLevelRef[0], lab: null }], catalog, 'lab', 100, 3).value, null, 'không mượn TEa của mức khác');

// Trang Sigma chỉ được báo "theo mức QC" khi chính xét nghiệm này khớp hồ sơ
// có TEa theo mức — hồ sơ của analyte khác không được tính.
const otherAnalyteRef = { name: 'Glucose', lab: 5, lab_source: 'SOP-03', lab_level_defaults: [{ level: 1, tea: 4 }] };
assert.deepEqual(labLevelTeas(sodium, [otherAnalyteRef], catalog), []);
assert.deepEqual(labLevelTeas(sodium, [otherAnalyteRef, ...labByGenericLevelRef], catalog).map((item) => item.level), [1, 2]);

// Tên dạng `Tên (Viết tắt)` — ĐÚNG định dạng mà ô "Tên xét nghiệm" ở Cấu hình
// chung tự sinh khi gợi ý analyte. Trước 2026-09-11 nó KHÔNG tra được analyte
// của chính mình nếu `tea_ref_key` chưa được gán (vd xét nghiệm tạo trước khi
// có gợi ý, hoặc tên gõ tay), nên trang Six Sigma chỉ nói "chưa có" mà không
// nói vì sao — đúng lỗi người dùng báo.
{
  const display = { ...sodium, name: 'Sodium (Na)', tea_ref_key: '' };
  assert.equal(findCatalog(display, catalog)?.id, 'qclab-sodium', '"Sodium (Na)" phải tra được analyte Sodium');
  assert.equal(resolveTea(display, [], catalog, 'ricos', 140).value, 0.73);
  const clia = resolveTea(display, [], catalog, 'clia', 140);
  assert.ok(Math.abs(clia.value - (4 / 140) * 100) < 1e-12, `CLIA ±4 mmol/L tại Mean 140 phải ra ${(4 / 140) * 100}%, nhận được ${clia.value}`);

  // Hồ sơ TEa PXN của analyte CÓ SẴN được lưu theo `analyte_id` + tên danh mục
  // ("Sodium"), nên so tên trần với "Sodium (Na)" sẽ không bao giờ gặp nhau.
  const lab = resolveTea(display, [{ name: 'Sodium', analyte_id: 'qclab-sodium', lab: 2.5, lab_source: 'SOP-01' }], catalog, 'lab', 140);
  assert.equal(lab.value, 2.5, 'hồ sơ TEa PXN theo analyte_id phải khớp được xét nghiệm mang tên hiển thị');
  const legacyLab = resolveTea(display, [{ name: 'Sodium', lab: 2.5, lab_source: 'SOP-OLD' }], catalog, 'lab', 140);
  assert.equal(legacyLab.value, 2.5, 'hồ sơ cũ chưa có analyte_id vẫn phải khớp chính xác qua tên catalog');
}

// Bất biến không được nới: chỉ khớp tuyệt đối, không đoán theo tiền tố. TEa
// là tiêu chí lâm sàng; thừa hưởng sai còn tệ hơn báo "chưa có".
{
  const two = [
    { id: 'qclab-ck', name: 'Creatine kinase', abbr: 'CK', unit: 'U/L', clia: 20, ricos: null },
    { id: 'qclab-ck-mb', name: 'Creatine kinase-MB', abbr: 'CK-MB', unit: 'U/L', clia: 25, ricos: null },
  ];
  const at = (name) => findCatalog({ name, tea_ref_key: '', unit: 'U/L', tea: 0 }, two)?.id ?? null;
  assert.equal(at('CK'), 'qclab-ck', 'viết tắt CK khớp đúng dòng CK');
  assert.equal(at('CK-MB'), 'qclab-ck-mb', 'CK-MB KHÔNG được nuốt bởi CK');
  assert.equal(at('Creatine kinase (CK)'), 'qclab-ck');
  assert.equal(at('Creatine kinase-MB (CK-MB)'), 'qclab-ck-mb');
  // Tên tự đặt của phòng xét nghiệm: KHÔNG được đoán ra analyte nào.
  assert.equal(at('Natri máy A'), null, 'tên tự đặt phải trả về không khớp, không đoán');
  assert.equal(at('Creatine kinase toàn phần'), null, 'không được khớp theo tiền tố');
}
console.log('app sigma-tea resolver oracle tests passed');



// Đối chiếu danh mục tích hợp với CMS-3355-F (42 CFR §§493.931, 493.933) cho
// mọi analyte có tiêu chí "±% hoặc giới hạn tuyệt đối, lấy số lớn hơn" hoặc
// chỉ có giới hạn tuyệt đối. Trước 2026-12-28 Urê thiếu vế ±2 mg/dL nên TEa
// tại Mean 5 mmol/L là 9% thay vì 14,28%, làm Sigma mức thấp bị hạ sai.
{
  const row = (id) => TEA_CATALOG_WITH_CLIA_ABSOLUTE.find((item) => item.id === `qclab-${id}`);
  // [mã, %, giới hạn tuyệt đối theo văn bản đã đổi sang đơn vị danh mục]
  const law = [
    ['alt', 15, 6], ['ast', 15, 6], ['bilirubin-total', 20, 0.4 * 17.104], ['blood-gas-pco2', 8, 5], ['blood-gas-po2', 15, 15],
    ['calcium', null, 0.2495], ['hdl-c', 20, 6 * 0.02586], ['creatinine', 10, 0.2 * 88.4], ['ggt', 15, 5], ['glucose', 8, 6 * 0.05551],
    ['phosphate', 10, 0.3 * 0.3229], ['potassium', null, 0.3], ['psa', 20, 0.2], ['sodium', null, 4], ['troponin-i', 30, 0.9], ['troponin-t', 30, 0.2],
    ['urea', 9, 2 * 0.357], ['cea', 15, 1], ['folate', 30, 1], ['fsh', 18, 2], ['ft4', 15, 0.3 * 12.87], ['hcg', 18, 3],
    ['testosterone', 30, 20 * 0.0347], ['tsh', 20, 0.2], ['t4-total', 20, 12.87], ['vitamin-b12', 25, 30],
  ];
  for (const [id, percent, absolute] of law) {
    const item = row(id);
    assert.equal(item?.clia, percent, `${id}: CLIA %`);
    assert.ok(Math.abs((item.cliaAbsolute ?? 0) - absolute) <= absolute * 0.001, `${id}: giới hạn tuyệt đối phải là ${absolute}, danh mục ghi ${item.cliaAbsolute}`);
    assert.equal(item.cliaAbsoluteUnit, item.unit, `${id}: đơn vị giới hạn tuyệt đối`);
  }
  assert.deepEqual(TEA_CATALOG_WITH_CLIA_ABSOLUTE.filter((item) => item.cliaAbsolute != null).map((item) => item.id).sort(),
    law.map(([id]) => `qclab-${id}`).sort(), 'không thừa, không thiếu giới hạn tuyệt đối');

  const urea = { name: 'Urea', tea_ref_key: '', unit: 'mmol/L', tea: 0 };
  const at = (mean, unit = 'mmol/L') => resolveTea({ ...urea, unit }, [], TEA_CATALOG_WITH_CLIA_ABSOLUTE, 'clia', mean);
  assert.ok(Math.abs(at(5).value - 14.28) < 1e-9, 'Mean thấp lấy ±0,714 mmol/L');
  assert.equal(at(15).value, 9, 'Mean cao lấy 9%');
  assert.match(at(5).criterion, /lớn hơn giữa ±9% và ±0\.714 mmol\/L/);
  // "mg/dL" có thể là urê hay nitơ urê (BUN); 9% riêng lẻ không phải tiêu chí CLIA.
  assert.equal(at(5, 'mg/dL').value, null, 'urê mg/dL: không suy đoán BUN và không rơi về riêng vế %');
  assert.equal(at(5, 'mg/dL').criterionDetail.unitMismatch, true);
  assert.equal(at(null).value, null, 'chưa có Mean: chưa biết vế nào lớn hơn');
  const bun = resolveTea({ ...urea, unit: 'mg/dL' }, [{ name: 'Urea', lab: null, lab_source: '', clia: 9, clia_rule: 'greater-of', clia_absolute: 2, clia_absolute_unit: 'mg/dL' }], TEA_CATALOG_WITH_CLIA_ABSOLUTE, 'clia', 10);
  assert.equal(bun.value, 20, 'PXN báo cáo BUN tự khai ±2 mg/dL thì tính được');
}

// F02 · Cùng một mẫu phải ra cùng TEa% dù xét nghiệm báo cáo theo đơn vị nào.
{
  const clia = (id, unit, mean, refs = []) => {
    const item = TEA_CATALOG_WITH_CLIA_ABSOLUTE.find((row) => row.id === `qclab-${id}`);
    return resolveTea({ name: item.name, tea_ref_key: item.id, unit, tea: 0 }, refs, TEA_CATALOG_WITH_CLIA_ABSOLUTE, 'clia', mean);
  };
  const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual} khác ${expected}`);
  for (const [id, unit, mean, expected] of [
    ['glucose', 'mg/dL', 40, 15], ['glucose', 'mg/dL', 75, 8], ['glucose', 'mg/dL', 100, 8], ['glucose', 'mmol/L', 2, 16.655], ['glucose', 'mmol/L', 5, 8],
    ['creatinine', 'mg/dL', 0.8, 25], ['creatinine', 'mg/dL', 5, 10], ['creatinine', 'mmol/L', 0.08, 22.1],
    ['bilirubin-total', 'mg/dL', 0.8, 50], ['calcium', 'mg/dL', 10, 10], ['hdl-c', 'mg/dL', 20, 30], ['phosphate', 'mg/dL', 2, 15],
    ['ft4', 'ng/dL', 1, 30], ['t4-total', 'mcg/dL', 4, 25], ['testosterone', 'ng/dL', 50, 40],
    ['alt', 'IU/L', 20, 30], ['cea', 'µg/L', 2, 50], ['vitamin-b12', 'ng/L', 100, 30], ['tsh', 'µIU/mL', 0.5, 40], ['fsh', 'mIU/mL', 5, 40],
  ]) near(clia(id, unit, mean).value, expected, `${id} ${mean} ${unit}`);

  // Khối lượng sang mol, U sang IU của hormone, đơn vị áp suất: phải có hệ số riêng.
  for (const [id, unit] of [['glucose', 'g'], ['cea', 'nmol/L'], ['tsh', 'mU/L'], ['blood-gas-pco2', 'kPa'], ['glucose', '']]) {
    const result = clia(id, unit, 5);
    assert.deepEqual([result.value, result.criterionDetail.unitMismatch], [null, true], `${id} ${unit}`);
    assert.match(teaCriterionText(result), /^chưa tính được/);
  }
  const converted = clia('creatinine', 'mmol/L', 0.08).criterionDetail;
  assert.deepEqual([converted.absolute, converted.unit, converted.convertedFrom], [0.01768, 'mmol/L', 'µmol/L'], 'giới hạn trả về đúng đơn vị xét nghiệm, không sai số nhị phân');

  const own = [{ name: 'Glucose', lab: null, lab_source: '', clia: 8, clia_rule: 'greater-of', clia_absolute: 0.5, clia_absolute_unit: 'mmol/L' }];
  assert.equal(clia('glucose', 'mg/dL', 40, own).value, null, 'giới hạn PXN đã khai không bị thay bằng giới hạn danh mục khi khác đơn vị');
  assert.equal(clia('glucose', 'mmol/L', 2, own).value, 25);
}
