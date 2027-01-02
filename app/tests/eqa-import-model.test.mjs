import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

let server;
test.before(async () => {
  server = await createServer({
    configFile: false, root: fileURLToPath(new URL('../renderer', import.meta.url)),
    logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
});
test.after(() => server?.close());

test('ngoại kiểm: nhiều thông số trong một tệp khác với trùng mẫu giữa hai tệp', async () => {
  const { draftFiles, prepareFiles } = await server.ssrLoadModule('/pages/eqa/import-files.ts');
  const { importInput, suggestedMappings } = await server.ssrLoadModule('/pages/eqa/import-model.ts');
  const machines = [{ id: 'a', name: 'AU480', model: '', active: true }, { id: 'b', name: 'AU680', model: '', active: true }];
  const pdf = (fileName, sample, year) => ({
    fileName, instrumentGroup: 'Beckman AU480', samplePerFile: true,
    round: { programCode: 'P', unitCode: 'U', round: 'ĐỢT 1', year },
    rows: ['AST', 'ALT'].map(code => ({ code, sample })), errors: [], warnings: ['không ghi năm', 'Kiểm tra mã'],
  });
  const files = draftFiles([pdf('1.pdf', 'A', 2026), pdf('2.pdf', ' a ', null)], machines);
  assert.deepEqual(files.map(f => [f.instrumentId, f.year]), [['a', '2026'], ['a', '2026']]);
  const second = patch => prepareFiles([files[0], { ...files[1], ...patch }], machines);
  assert.equal(second({}).duplicateInstrument, true);
  assert.equal(second({ instrumentId: 'b' }).ready, true);
  assert.equal(second({ year: '2025' }).groups.length, 2);
  assert.equal(second({ year: '1999' }).ready, false);
  assert.equal(second({ sample: ' ' }).ready, false);
  const prepared = second({ sample: ' B ' });
  assert.equal(prepared.ready, true);
  const [item] = prepared.merge();
  assert.equal(item.sourceName, '1.pdf, 2.pdf');
  assert.deepEqual(item.source.warnings, ['Kiểm tra mã', 'Kiểm tra mã']);
  const mappings = suggestedMappings([
    { code: 'ALT', instrument: 'AU480', suggestions: ['x'] },
    { code: 'AST', instrument: 'AU480', suggestions: ['y'], mappingIssue: 'Sai máy' },
  ]);
  const input = importInput(item, mappings);
  assert.deepEqual(input.rows.map(r => r.sample), ['A', 'A', 'B', 'B']);
  assert.deepEqual(input.mappings, [{ code: 'ALT', instrument: 'AU480', testId: 'x' }]);
  assert.deepEqual({ ...input, mappings: [] }, importInput(item));
  assert.equal(files[1].report.rows[0].sample, ' a ');
});

test('ngoại kiểm: đếm theo mã và máy, giữ lỗi và cảnh báo của từng mẫu tại đúng vị trí', async () => {
  const { groupImportMappings } = await server.ssrLoadModule('/pages/eqa/import-model.ts');
  const { checkEqaImport, eqaPairKey } = await server.ssrLoadModule('/../main/domain/eqa/import.ts');
  const row = { code: 'ALT', instrument: 'AU480', sample: '01', result: 11, assigned: 10, sigmaP: 1 };
  const checked = checkEqaImport({
    round: { program: 'Sinh hóa', round: '08', year: 2026 },
    rows: [
      { ...row, ref: 'a.pdf · trang 2' },
      { ...row, ref: 'b.pdf · trang 2', code: 'alt', sample: '02', sigmaP: 0 },
      { ...row, ref: 'c.pdf · trang 2', instrument: 'AU680', zProvider: 1.6 },
      { ...row, ref: 'a.pdf · trang 3', code: 'AST', result: 14 },
      { ...row, ref: 'a.pdf · trang 4', code: '' },
      { ...row, ref: 'a.pdf · trang 5', code: 'GGT' },
    ],
  }, {
    tests: [['x', 'AU680'], ['y', 'AU480']].map(([id, machine]) => ({
      id, active: true, name: id, instrument_id: machine, instrument_name: machine, aliases: [],
    })),
    mapping: new Map([[eqaPairKey('ALT', 'AU680'), 'x'], [eqaPairKey('AST', 'AU480'), 'y']]),
  });
  const review = groupImportMappings({
    rows: checked.rows, pairs: checked.pairs.map((pair) => ({ ...pair, test_id: pair.testId })),
  });
  assert.equal(checked.blocking, 4);
  assert.equal(review.pairs.length, 4);
  assert.equal(review.mapped, 2);
  assert.equal(review.needsAction, 2);
  assert.equal(review.needsReview, 1);
  const [alt, otherMachine, ast, ggt] = review.pairs;
  assert.equal(alt.rows.length, 2);
  assert.equal(alt.issues.length, 1);
  assert.equal(alt.issues[0].sample, '02');
  assert.equal(alt.issues[0].ref, 'b.pdf · trang 2');
  assert.deepEqual(alt.issues[0].errors, ['σp phải là số lớn hơn 0']);
  assert.equal(alt.hasError, true);
  assert.equal(otherMachine.hasWarning, true);
  assert.equal(otherMachine.needsAction, false, 'cảnh báo đối chiếu không chặn ghi');
  assert.equal(ast.rows[0].cls, 'rej');
  assert.equal(ast.needsAction, false, 'kết quả không chấp nhận trên báo cáo vẫn nhập được');
  assert.deepEqual(ggt.issues, [], 'chưa chọn xét nghiệm không tạo thêm dòng lỗi dữ liệu');
  assert.equal(ggt.needsAction, true);
  assert.equal(review.unpaired.length, 1);
  assert.deepEqual(review.unpaired[0].errors, ['thiếu mã thông số']);
});

test('ngoại kiểm: tệp PDF hỏng hiện lỗi riêng, không giữ chân các tệp đọc được', async () => {
  const { draftFiles, prepareFiles } = await server.ssrLoadModule('/pages/eqa/import-files.ts');
  const machines = [{ id: 'a', name: 'AU480', model: '', active: true }];
  const good = sample => ({ fileName: `${sample}.pdf`, instrumentGroup: 'Beckman AU480', samplePerFile: true,
    round: { programCode: 'P', unitCode: 'U', round: 'ĐỢT 1', year: 2026 }, rows: [{ code: 'AST', sample }], errors: [], warnings: [] });
  const broken = { fileName: 'hong.pdf', instrumentGroup: '', samplePerFile: false, round: { programCode: '', unitCode: '', round: '', year: null }, rows: [], errors: ['hong.pdf: không đọc được'], warnings: [] };
  const prepared = prepareFiles(draftFiles([broken, good('A'), good('B')], machines), machines);
  assert.deepEqual([prepared.ready, prepared.readable, prepared.groups.length], [true, 2, 1]);
  assert.deepEqual(prepared.groups[0].indices, [1, 2], 'chỉ số nhóm trỏ về đúng tệp trong danh sách gốc');
  assert.deepEqual(prepared.fileErrors[0], ['hong.pdf: không đọc được']);
  assert.equal(prepared.merge()[0].sourceName, 'A.pdf, B.pdf');
  assert.equal(prepareFiles(draftFiles([broken], machines), machines).ready, false);
});
