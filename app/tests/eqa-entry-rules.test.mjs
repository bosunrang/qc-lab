// Hồi quy rà soát 02/01/2027: nhập nhầm máy, lệch năm, ngày báo cáo và ngày nộp
// thực tế. Mỗi ca dùng cơ sở dữ liệu riêng trong bộ nhớ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { ensureUser } from './helpers/nce-flow.mjs';
const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEqaHandlers } = require('../../app-dist/main/ipc/eqa-handlers.js');

const admin = { userId: 'admin', username: 'admin', name: 'Người nộp', role: 'admin', clientId: 'test' };
const must = r => { assert.equal(r.ok, true, JSON.stringify(r.error)); return r.data; };
const replaceReason = 'Chọn nhầm máy khi nhập báo cáo.';

function setup(t) {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-02T03:00:00Z') });
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  ensureUser(db, admin);
  const c = createConfigHandlers(db), eqa = createEqaHandlers(db);
  const machines = ['Máy A', 'Máy B'].map(name => {
    const { id } = must(c.saveInstrument({ data: { name } }, admin));
    return { id, name, testId: must(c.saveTest({ data: { name: 'Glucose', instrumentId: id } }, admin)).id };
  });
  const input = (machine, { sha = 'a', round = 'ĐỢT 01', year = 2026, reportDate = '2026-01-20', fromFile = false, sample = 'M1', ...extra } = {}) => ({ data: {
    round: { program: 'VEQAS', provider: 'Trung tâm', programCode: 'BC', unitCode: '100', year, round, reportDate }, source: 'pdf', sourceName: `${sha}.pdf`,
    rows: [{ code: 'GLUC', instrument: machine.name, sample, unit: 'mmol/L', result: 5.5, assigned: 5, sigmaP: 1, zProvider: 0.5, peer: {} }],
    mappings: [{ code: 'GLUC', instrument: machine.name, testId: machine.testId }],
    sourceFiles: [{ fileName: `${sha}.pdf`, sha256: sha.repeat(64), creationDate: reportDate,
      report: { reportCode: 'R', instrumentId: machine.id, samples: [sample], reportDate, assignedLevel: '', reportDateFromFile: fromFile } }], ...extra } });
  const schedule = (over = {}) => must(eqa.saveEqaSchedule({ data: { programName: 'VEQAS', provider: 'Trung tâm', year: 2026, round: 'ĐỢT 12',
    dueDate: '2026-12-28', runDate: '2026-12-20', instrumentIds: [], ...over } }, admin));
  const audits = () => db.prepare('SELECT type AS action,detail FROM activity ORDER BY seq').all();
  return { db, eqa, machines, input, schedule, audits };
}

test('nhập lại tệp cho đúng máy thì chuyển kết quả, không tính một mẫu cho cả hai máy', t => {
  const { eqa, machines: [a, b], input, audits } = setup(t);
  const { round } = must(eqa.importEqaRound(input(a), admin));
  const preview = must(eqa.previewEqaImport(input(b)));
  assert.equal(preview.existing.needs_reason, true);
  assert.deepEqual(preview.existing.renamed, [{ instrument: 'Máy B', from: 'M1', to: 'M1', from_instrument: 'Máy A' }]);
  assert.equal(eqa.importEqaRound(input(b), admin).ok, false, 'phải ghi lý do');
  const view = must(eqa.importEqaRound(input(b, { replaceReason }), admin));
  assert.deepEqual(view.results.map(r => r.instrument_id), [b.id]);
  assert.match(audits().at(-1).detail, /chuyển mẫu M1 từ Máy A sang Máy B/);
  assert.equal(eqa.getEqaRound(round.id).results.length, 1);
});

test('một tệp chọn cho hai máy trong cùng lượt bị chặn', t => {
  const { eqa, machines: [a, b], input } = setup(t);
  const one = input(a).data, two = input(b).data;
  const both = { data: { ...one, rows: [...one.rows, ...two.rows], mappings: [...one.mappings, ...two.mappings], sourceFiles: [...one.sourceFiles, ...two.sourceFiles] } };
  const preview = eqa.previewEqaImport(both);
  const text = preview.ok ? preview.data.round_errors.join(' ') : preview.error.message;
  assert.match(text, /hai máy/);
  assert.equal(eqa.importEqaRound(both, admin).ok, false);
});

test('tệp đã nhập ở đợt khác bị chặn dù chọn máy khác; tệp khác cho máy thứ hai vẫn bổ sung được', t => {
  const { eqa, machines: [a, b], input } = setup(t);
  must(eqa.importEqaRound(input(a), admin));
  const other = must(eqa.previewEqaImport(input(b, { round: 'ĐỢT 02' })));
  assert.equal(other.blocking, 1);
  assert.match(other.round_errors.join(' '), /ĐỢT 01\/2026 \(Máy A/);
  const view = must(eqa.importEqaRound(input(b, { sha: 'b' }), admin));
  assert.deepEqual(view.results.map(r => r.instrument_id).sort(), [a.id, b.id].sort());
});

test('ngày báo cáo in ở tương lai bị chặn; ngày tạo tệp thì không', t => {
  const { eqa, machines: [a], input } = setup(t);
  const future = must(eqa.previewEqaImport(input(a, { reportDate: '2027-01-03' })));
  assert.match(future.round_errors.join(' '), /Ngày báo cáo 03\/01\/2027 sau hôm nay/);
  assert.equal(eqa.importEqaRound(input(a, { reportDate: '2027-01-03' }), admin).error.code, 'blocking');
  assert.equal(must(eqa.previewEqaImport(input(a, { reportDate: '2027-01-03', fromFile: true }))).blocking, 0);
  assert.equal(must(eqa.previewEqaImport(input(a, { reportDate: '2027-01-02' }))).blocking, 0);
});

test('báo cáo đợt 12 ghi năm sau: nêu lịch năm trước đang chờ', t => {
  const { eqa, machines: [a], input, schedule } = setup(t);
  must(eqa.importEqaRound(input(a), admin));
  schedule();
  const waiting = (over) => must(eqa.previewEqaImport(input(a, { sha: 'c', round: 'ĐỢT 12', year: 2027, reportDate: '2027-01-02', ...over }))).waiting_last_year;
  assert.equal(waiting(), 'ĐỢT 12/2026');
  assert.equal(waiting({ year: 2026 }), null, 'chọn đúng năm thì không nhắc');
  assert.equal(waiting({ round: 'ĐỢT 11' }), null, 'khác số đợt');
  schedule({ year: 2027, dueDate: '2027-12-28', runDate: '2027-12-20' });
  assert.equal(waiting(), null, 'năm sau đã có lịch của chính đợt đó');
});

test('ghi bù ngày nộp thực tế, nộp trễ tính theo ngày nộp chứ không theo ngày bấm', t => {
  const { eqa, machines: [a, b], schedule, audits } = setup(t);
  const row = schedule({ instrumentIds: [a.id, b.id] });
  const mark = (m, patch) => eqa.markEqaSubmitted({ data: { id: row.id, changes: [{ instrumentId: m.id, submitted: true,
    expectedSubmittedAt: eqa.listEqaSchedule()[0].instruments.find(i => i.instrument_id === m.id).submitted_at, ...patch }] } }, admin);
  for (const submittedDate of ['2027-01-03', '2026-02-30', '', '2026-12-19']) assert.equal(mark(a, { submittedDate }).error.code, 'submitted-date', submittedDate);
  const day = m => eqa.listEqaSchedule()[0].instruments.find(i => i.instrument_id === m.id).submitted_date;
  must(mark(a, { submittedDate: '2026-12-27' }));
  assert.equal(day(a), '2026-12-27');
  assert.doesNotMatch(audits().at(-1).detail, /nộp trễ/);
  must(mark(b));
  assert.equal(day(b), '2027-01-02', 'bỏ trống là hôm nay');
  assert.match(audits().at(-1).detail, /ngày nộp 02\/01\/2027 · nộp trễ 5 ngày/);
  must(mark(b, { submittedDate: '2026-12-28' }));
  assert.deepEqual([day(a), day(b)], ['2026-12-27', '2026-12-28']);
  assert.equal(audits().at(-1).action, 'Sửa ngày nộp ngoại kiểm');
  const count = audits().length;
  must(mark(b, { submittedDate: '2026-12-28' }));
  assert.equal(audits().length, count, 'lưu lại đúng giá trị cũ không ghi nhật ký');
});

test('lịch không khai máy cũng ghi bù và sửa được ngày nộp cả đợt', t => {
  const { eqa, schedule, audits } = setup(t);
  const row = schedule();
  const mark = patch => eqa.markEqaSubmitted({ data: { id: row.id, submitted: true, expectedSubmittedAt: eqa.listEqaSchedule()[0].submitted_at, ...patch } }, admin);
  assert.equal(mark({ submittedDate: '2026-12-01' }).error.code, 'submitted-date');
  assert.equal(must(mark({ submittedDate: '2026-12-27' })).submitted_date, '2026-12-27');
  assert.equal(must(mark({ submittedDate: '2026-12-26' })).submitted_date, '2026-12-26');
  assert.equal(audits().at(-1).action, 'Sửa ngày nộp ngoại kiểm');
  assert.equal(must(mark({ submitted: false })).submitted_at, '');
});

test('dữ liệu cũ còn một tệp ở cả hai máy: nhập lại cho máy đúng thì bỏ bản ở máy nhầm', t => {
  const { db, eqa, machines: [a, b], input } = setup(t);
  must(eqa.importEqaRound(input(a), admin));
  must(eqa.importEqaRound(input(b, { sha: 'b' }), admin));
  db.prepare('UPDATE eqa_decisions SET payload_json=replace(payload_json,?,?)').run('b'.repeat(64), 'a'.repeat(64));
  const again = input(b, { replaceReason });
  assert.equal(must(eqa.previewEqaImport(again)).existing.renamed[0].from_instrument, 'Máy A');
  assert.deepEqual(must(eqa.importEqaRound(again, admin)).results.map(r => r.instrument_id), [b.id]);
});
