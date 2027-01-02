// Thẻ Nhập QC + biểu đồ Levey-Jennings — khoá ba quyết định của đợt rà soát
// 2026-09-23. Cả ba đều thuộc lớp lỗi "hai nửa của cùng một màn hình nói hai
// chuyện khác nhau về CÙNG một điểm QC", đúng lớp lỗi mà snapshot Mean/SD
// từng điểm và `db/operational-levels.ts` được sinh ra để chặn.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { entryDaySummary, treeVerdict } from '../renderer/lib/entry-verdict.ts';
import { nextSharedRunId } from '../renderer/lib/entry-run-id.ts';
import { readEntryPageSources } from './helpers/page-source.mjs';
import { createIqcNce, ensureUser } from './helpers/nce-flow.mjs';
import { chartDocument } from './helpers/design-tokens.mjs';
import { CHART_SURFACE } from '../renderer/lib/chart-colors.ts';
import * as qcMarker from '../renderer/lib/qc-marker.ts';
const require = createRequire(import.meta.url);

const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');

const actor = { userId: 'u1', username: 'admin', name: 'Quan tri', role: 'admin', clientId: 'test-client' };

function entryCase(t) {
  const { db, entry, test: { id: testId } } = twoOperationalLevels();
  t.after(() => db.close());
  const date = '2026-12-20';
  const write = (level, val, run = 1, extra = {}) => entry.addPoint({ data: {
    testId, date, level, val, runId: date + '-' + run, ...extra,
  } }, actor);
  const add = (...args) => {
    const r = write(...args);
    assert.ok(r.ok, JSON.stringify(r.error));
    return r.data;
  };
  const cancel = (p, kind = 'analytical') => {
    const r = entry.voidPoint({ data: { pointId: p.id, kind, reason: 'Đối chiếu bằng chứng lần đo sau khi kiểm tra' } }, actor);
    assert.ok(r.ok, JSON.stringify(r.error));
    return r.data;
  };
  const window = () => entry.getEntryWindow(testId, { worksheetFrom: date, worksheetTo: date,
    chartFrom: date, chartTo: date, previousLots: {} });
  const day = () => entryDaySummary(Object.values(window().current).map(c => c.points)).verdict;
  const westgard = require('../../app-dist/main/ipc/westgard-handlers.js').createWestgardHandlers(db);
  return { db, entry, testId, date, write, add, cancel, window, day, westgard };
}

test('Không dùng mức đạt cũ để hoàn thành lần mới, kể cả sau vi phạm', t => {
  const { add, date, day, westgard } = entryCase(t);
  add(1, 100);
  assert.equal(day(), 'incomplete');
  assert.equal(treeVerdict(westgard.listTestSummaries(), date), 'incomplete');
  add(2, 200);
  assert.equal(day(), 'ok');
  add(1, 108, 2);
  assert.equal(day(), 'rej');
  add(1, 100, 3);
  assert.equal(day(), 'incomplete');
  assert.equal(treeVerdict(westgard.listTestSummaries(), date), 'incomplete');
  add(2, 200, 3);
  assert.equal(day(), 'ok');
});

test('Huỷ phân tích giữ loại cả lần ở Nhập QC, dải, Westgard, Sigma, NCE và biên bản tháng', t => {
  const { db, entry, testId, date, write, add, cancel, window, day, westgard } = entryCase(t);
  for (let i = 1; i < 20; i++) {
    const d = '2026-12-' + String(i).padStart(2, '0');
    add(1, i % 2 ? 101 : 99, 1, { date: d, runId: d + '-1' });
  }
  add(1, 100);
  const bad = add(2, 216);
  assert.equal(entry.rangeCandidate(testId, 1).data.eligible, false);
  const { nceId } = cancel(bad);
  const c = window().current[1];
  assert.equal(c.cumulative.n, 19);
  assert.equal(c.points[0].accepted, false);
  assert.equal(day(), 'rej');
  const range = entry.rangeCandidate(testId, 1).data;
  assert.equal(range.eligible, false);
  assert.equal(range.evidence.used, 19);
  assert.equal(range.evidence.excluded, 1);
  assert.deepEqual(westgard.analyzeLevel(testId, 1).points.at(-1).runRejectedBy, [2]);
  assert.equal(treeVerdict(westgard.listTestSummaries(), date), 'rej');
  const sigma = require('../../app-dist/main/ipc/sigma-handlers.js').createSigmaHandlers(db);
  assert.equal(sigma.listCohorts(testId, '2026-12', [1, 2])[0].outOfControl.unresolved, 1);
  const report = require('../../app-dist/main/ipc/report-handlers.js').createReportHandlers(db);
  const totals = report.getQcMonthlyReview('2026-12').totals;
  assert.deepEqual([totals.accepted, totals.rejected, totals.rejected_runs, totals.voided, totals.nce], [19, 1, 1, 1, 1]);
  const saved = db.prepare('SELECT snapshot_json FROM nce_runs JOIN nce_records ON nce_records.id=nce_record_id WHERE nce_id=?').get(nceId);
  assert.equal(JSON.parse(saved.snapshot_json).points.find(p => p.pointId === bad.id).verdict, 'rej');
  assert.equal(write(2, 200).error.code, 'rerun-required');
  assert.equal(nextSharedRunId(date, [], [bad.run_id], [bad.run_id]), date + '-2');
  add(2, 200, 2);
  add(1, 101, 2);
  assert.equal(day(), 'ok');
  assert.equal(entry.rangeCandidate(testId, 1).data.evidence.used, 20);
});

test('Mức nhập sau khi lập NCE dùng lại đúng hồ sơ và giữ bằng chứng trước khi huỷ', t => {
  for (const [value, legacyContext] of [[100, false], [108, false], [108, true]]) {
    const { db, add, cancel, testId, date } = entryCase(t);
    ensureUser(db, actor);
    const run = { date, runId: date + '-1' };
    add(2, 216);
    if (legacyContext) db.exec("UPDATE qc_points SET run_context=''");
    const nce = require('../../app-dist/main/ipc/nce-handlers.js').createNceHandlers(db);
    const dossier = createIqcNce(nce, actor, testId, run);
    const late = add(1, value);
    if (legacyContext) db.exec("UPDATE qc_points SET run_context=''");
    const result = cancel(late);
    assert.equal(result.reusedAction, true);
    const records = db.prepare('SELECT nce_id,row_version FROM nce_records').all();
    assert.deepEqual(records.map(r => r.nce_id), [result.nceId]);
    assert.ok(records[0].row_version > dossier.record.row_version);
    const saved = JSON.parse(db.prepare('SELECT snapshot_json FROM nce_runs').get().snapshot_json);
    assert.deepEqual(saved.points.map(p => [p.level, p.verdict]), [[1, value === 100 ? 'ok' : 'rej'], [2, 'rej']]);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM activity WHERE type='Bổ sung mức vào lần khởi đầu NCE'").get().n, 1);
  }
});

test('Hồ sơ NCE đời cũ không có danh sách điểm vẫn được dùng lại, hồ sơ chờ duyệt không bị sửa', t => {
  const { db, add, cancel, entry, testId, date } = entryCase(t);
  ensureUser(db, actor);
  const nce = require('../../app-dist/main/ipc/nce-handlers.js').createNceHandlers(db);
  const bad = add(2, 216);
  createIqcNce(nce, actor, testId, { date, runId: date + '-1' });
  const late = add(1, 108);
  db.exec("UPDATE nce_records SET status='pending_approval'");
  const before = db.prepare('SELECT snapshot_json FROM nce_runs').get().snapshot_json;
  const blocked = entry.voidPoint({ data: { pointId: late.id, kind: 'analytical', reason: 'Đã kiểm tra và cần chạy lại QC' } }, actor);
  assert.equal(blocked.error.code, 'attach-prior-failure');
  assert.equal(db.prepare('SELECT snapshot_json FROM nce_runs').get().snapshot_json, before);
  db.exec("UPDATE nce_records SET status='open'; UPDATE nce_runs SET snapshot_json='{\"legacy\":true}'");
  assert.equal(cancel(bad).reusedAction, true);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM nce_records').get().n, 1);
});

test('Nhập sai được sửa cùng lần, không làm mất lượt chạy lại sau khoảng trống', t => {
  const { add, cancel, window, day, date } = entryCase(t);
  const a = add(1, 100);
  const b = add(2, 216);
  cancel(b, 'data-entry');
  add(2, 200);
  assert.equal(day(), 'ok');
  cancel(a, 'data-entry');
  add(1, 108, 2);
  add(2, 200, 2);
  const first = date + '-1', second = date + '-2', third = date + '-3';
  for (const level of [1, 2]) {
    const used = window().current[level].points.map(p => p.run_id);
    assert.equal(nextSharedRunId(date, used, [first, second]), third);
    assert.equal(nextSharedRunId(date, used, [third, first, second]), third);
  }
});

test('Huỷ hết các mức của lần mới nhất không làm cây quay về Đạt của lần trước', t => {
  const { add, cancel, westgard, entry, db, testId, date } = entryCase(t);
  add(1, 100);
  add(2, 200);
  const a = add(1, 100, 2);
  const b = add(2, 216, 2);
  const first = cancel(b);
  assert.deepEqual(entry.getVoidPointAssessment(a.id).data.rejected_levels, [2]);
  const { nceRunSnapshot } = require('../../app-dist/main/db/nce-evaluation.js');
  const { checkNceRerun } = require('../../app-dist/main/domain/nce/rerun.js');
  const candidate = nceRunSnapshot(db, testId, { date, runId: b.run_id });
  const check = checkNceRerun({ testId, trigger: null, repeatRejects: [], candidate, requiredLevels: [1] });
  assert.ok(check.problems.some(p => p.code === 'rerun-invalidated'));
  assert.equal(cancel(a).nceId, first.nceId);
  assert.equal(treeVerdict(westgard.listTestSummaries(), date), 'rej');
  add(2, 201, 3);
  add(1, 101, 3);
  assert.equal(treeVerdict(westgard.listTestSummaries(), date), 'ok');
});

test('Dữ liệu cũ thiếu dấu luồng vẫn loại mức đi kèm trong cùng nhóm lô', t => {
  const { add, cancel, db, window } = entryCase(t);
  add(1, 100);
  const b = add(2, 216);
  db.exec("UPDATE qc_points SET run_context=''");
  cancel(b);
  assert.equal(window().current[1].cumulative.n, 0);
});

test('Chạy tay sau LIS giữ nguyên mã nguồn, ghép cả hai mức và xếp cuối trên Westgard', t => {
  const { add, day, date, westgard, testId } = entryCase(t);
  const runId = 'LIS-57';
  add(1, 108, 1, { runId });
  add(2, 200, 1, { runId });
  const next = nextSharedRunId(date, [runId], [runId]);
  add(2, 200, 2, { runId: next });
  add(1, 100, 2, { runId: nextSharedRunId(date, [runId], [runId, next]) });
  assert.deepEqual(westgard.analyzeLevel(testId, 1).points.map(p => p.runId), [runId, next]);
  assert.equal(day(), 'ok');
  assert.equal(treeVerdict(westgard.listTestSummaries(), date), 'ok');
});

test('Chặn sai kiểu dữ liệu và lô đã hết ngay tại cổng ghi', t => {
  const { db, write } = entryCase(t);
  for (const level of [1.49, true, [1]]) assert.equal(write(level, 100).error.code, 'invalid-level');
  for (const value of [[15], true, Infinity]) assert.equal(write(1, value).ok, false);
  db.prepare("UPDATE qc_lots SET depleted=1 WHERE id='lA1'").run();
  assert.equal(write(1, 100).error.code, 'depleted-lot');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM qc_points').get().n, 0);
});

test('Ghi chú chung ngăn xung đột mới, cho phép hợp nhất bản cũ khi đúng tất cả phiên bản', t => {
  const { db, entry, testId, date, write, add, window } = entryCase(t);
  add(1, 100, 1, { note: 'A' });
  assert.equal(write(2, 200, 1, { note: 'B' }).error.code, 'note-conflict');
  const b = add(2, 200);
  assert.equal(b.note, 'A');
  db.prepare("UPDATE qc_points SET note='B' WHERE id=?").run(b.id);
  const expectedNotes = window().dayNotes[date];
  assert.deepEqual(expectedNotes, ['A', 'B']);
  const save = variants => entry.setDayNote({ data: { testId, date, note: 'C', expectedNote: 'A', expectedNotes: variants } }, actor);
  assert.equal(save().error.code, 'stale');
  db.prepare("UPDATE qc_points SET note='D' WHERE id=?").run(b.id);
  assert.equal(save(expectedNotes).error.code, 'stale');
  assert.equal(save(window().dayNotes[date]).data.updated, 2);
  assert.deepEqual(window().dayNotes[date], ['C']);
});

/** 1 xét nghiệm 2 mức; mức 2 gắn lô thuộc nhóm ĐÃ DỪNG (trạng thái có thật:
 * nhóm bị dừng SAU khi đã nhập, hoặc sau khi chuyển lô). Mức 1 vẫn vận hành
 * nên xét nghiệm vẫn hiện trong cây Nhập QC. */
function labWithStoppedLevel() {
  const db = openDatabase(':memory:');
  const config = createConfigHandlers(db);
  const inst = config.saveInstrument({ data: { name: 'May A' } }, actor).data;
  const test = config.saveTest({ data: { name: 'Natri', instrumentId: inst.id, unit: 'mmol/L' } }, actor).data;
  config.saveTestLevel({ testId: test.id, data: { level: 1, mean: 100, sd: 2 } }, actor);
  config.saveTestLevel({ testId: test.id, data: { level: 2, mean: 200, sd: 4 } }, actor);
  db.prepare('INSERT INTO qc_panels(id,name,instrument_id,active) VALUES (?,?,?,1)').run('p1', 'Panel', inst.id);
  db.prepare('INSERT INTO qc_panel_tests(panel_id,test_id) VALUES (?,?)').run('p1', test.id);
  db.prepare("INSERT INTO lot_groups(id,name,active,status) VALUES ('gA','Nhom A',1,'')").run();
  db.prepare("INSERT INTO qc_lots(id,group_id,lot_no,level) VALUES ('lA1','gA','A1',1)").run();
  db.prepare("UPDATE test_levels SET qc_lot_id='lA1' WHERE test_id=? AND level=1").run(test.id);
  db.prepare("INSERT INTO lot_groups(id,name,active,status) VALUES ('gB','Nhom B',1,'stopped')").run();
  db.prepare("INSERT INTO qc_lots(id,group_id,lot_no,level) VALUES ('lB1','gB','B1',2)").run();
  db.prepare("UPDATE test_levels SET qc_lot_id='lB1' WHERE test_id=? AND level=2").run(test.id);
  return { db, test, config, entry: createEntryHandlers(db) };
}

/** 1 xét nghiệm, HAI mức đều đang vận hành và cùng nhóm lô — nền cho các ca
 * "lần chạy bị loại kéo theo mức còn lại". */
function twoOperationalLevels() {
  const db = openDatabase(':memory:');
  const config = createConfigHandlers(db);
  const inst = config.saveInstrument({ data: { name: 'May A' } }, actor).data;
  const test = config.saveTest({ data: { name: 'Natri', instrumentId: inst.id, unit: 'mmol/L' } }, actor).data;
  config.saveTestLevel({ testId: test.id, data: { level: 1, mean: 100, sd: 2 } }, actor);
  config.saveTestLevel({ testId: test.id, data: { level: 2, mean: 200, sd: 4 } }, actor);
  db.prepare('INSERT INTO qc_panels(id,name,instrument_id,active) VALUES (?,?,?,1)').run('p1', 'Panel', inst.id);
  db.prepare('INSERT INTO qc_panel_tests(panel_id,test_id) VALUES (?,?)').run('p1', test.id);
  db.prepare("INSERT INTO lot_groups(id,name,active,status) VALUES ('gA','Nhom A',1,'')").run();
  db.prepare("INSERT INTO qc_lots(id,group_id,lot_no,level) VALUES ('lA1','gA','A1',1),('lA2','gA','A2',2)").run();
  db.prepare("UPDATE test_levels SET qc_lot_id='lA1' WHERE test_id=? AND level=1").run(test.id);
  db.prepare("UPDATE test_levels SET qc_lot_id='lA2' WHERE test_id=? AND level=2").run(test.id);
  return { db, test, config, entry: createEntryHandlers(db) };
}

test('EN01: mức thuộc nhóm lô đã dừng bị bảng nhập loại khỏi danh sách cột', () => {
  const { test: subject, config, entry } = labWithStoppedLevel();
  const levels = config.listTestLevels(subject.id);
  // Hợp đồng: danh sách trả VỀ ĐỦ (Bảng Mean/SD và Lịch sử cần mức đã dừng),
  // cờ `operational` mới là thứ thẻ Nhập QC phải lọc theo.
  assert.deepEqual(levels.map((l) => [l.level, l.operational]), [[1, 1], [2, 0]]);
  // Cổng ghi chặn mức đó, và nguồn đọc cũng không trả điểm nào — nên một cột
  // nhập dựng cho mức này chỉ có thể là một cột chết.
  const saved = entry.addPoint({ data: { testId: subject.id, level: 2, date: '2026-09-01', val: 200 } }, actor);
  assert.equal(saved.ok, false);
  assert.equal(saved.error.code, 'level-not-operational');
  assert.equal(entry.queryPoints(subject.id, 2).length, 0);

  // Bên renderer, `EntryPage` phải lọc theo đúng cờ đó TRƯỚC khi dựng cột —
  // `levels.length` còn là mẫu số của vệt cam "ngày còn thiếu" ở `rowClass()`.
  const page = readEntryPageSources();
  assert.match(page, /allLevels\.filter\(\(l\) => l\.operational !== 0\)/);
  assert.match(page, /const levels = useMemo\(/);
});

test('EN02: luật cảnh báo đi kèm không bị xếp vào cột "Vi phạm loại bỏ"', () => {
  const { db, test: subject, entry } = labWithStoppedLevel();
  // Hai lần chạy cùng mức, cùng phía, đều vượt +2SD → `2-2s` (loại bỏ) nổ ở
  // điểm sau, và `1-2s` (cảnh báo) cũng nổ ở cả hai điểm.
  const insert = db.prepare('INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd,voided) VALUES (?,?,?,?,?,?,?,?,?,0)');
  insert.run('p1', subject.id, 1, '2026-09-01', '2026-09-01-1', 105, 'A1', 100, 2);
  insert.run('p2', subject.id, 1, '2026-09-02', '2026-09-02-1', 105, 'A1', 100, 2);
  const points = entry.queryPoints(subject.id, 1);
  const last = points.at(-1);
  assert.equal(last.verdict, 'rej');
  assert.deepEqual([...last.rules].sort(), ['1-2s', '2-2s']);
  // Đây là cái khoá: `rejectRules` chỉ giữ luật THẬT SỰ gây loại bỏ.
  assert.deepEqual(last.rejectRules, ['2-2s']);
  assert.deepEqual(points[0].rejectRules, [], 'điểm chỉ cảnh báo không có luật loại bỏ nào');
});

test('EN03: hạ 2-2s xuống "Cảnh báo" cho riêng xét nghiệm thì không còn luật loại bỏ nào', () => {
  const { db, test: subject, entry } = labWithStoppedLevel();
  // Ghi đè theo TỪNG xét nghiệm — `rejectRules` phải đi qua đúng phép phân
  // giải 3 lớp, không phải cờ `alert` thô của registry.
  db.prepare('UPDATE tests SET rule_actions_json=? WHERE id=?').run(JSON.stringify({ '2-2s': 'alert' }), subject.id);
  const insert = db.prepare('INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd,voided) VALUES (?,?,?,?,?,?,?,?,?,0)');
  insert.run('p1', subject.id, 1, '2026-09-01', '2026-09-01-1', 105, 'A1', 100, 2);
  insert.run('p2', subject.id, 1, '2026-09-02', '2026-09-02-1', 105, 'A1', 100, 2);
  const last = entry.queryPoints(subject.id, 1).at(-1);
  assert.equal(last.verdict, 'warn');
  assert.ok(last.rules.includes('2-2s'));
  assert.deepEqual(last.rejectRules, []);
});

/** Nạp đúng phần hình học + `drawLJ` của QcChart.tsx vào một sandbox, giống
 * cách `westgard-view.test.mjs` chạy `drawMulti` — biểu đồ nằm trọn trong
 * bitmap canvas nên không gate DOM nào nhìn thấy nó. */
function drawLjCircles(points, mean, sd) {
  const source = readFileSync(new URL('../renderer/components/QcChart.tsx', import.meta.url), 'utf8');
  const section = [
    source.slice(source.indexOf('function isRunCollateral('), source.indexOf('export interface QcChartCusum')),
    source.slice(source.indexOf('function geometry('), source.indexOf('export interface QcMultiLevelSeries')),
  ].join('\n');
  const LJ = { okBand: 'band', okMid: 'band', warnBand: 'band', rejectBand: 'band', grid: 'grid', mean: 'mean', line: 'line', okPoint: 'OK', warnPoint: 'WARN', rejectPoint: 'REJ' };
  const circles = [];
  // Mỗi điểm vẽ qua `traceMarker` (U6): ghi tâm và hình tại đó, còn ruột/viền
  // ghi đúng lúc `fill()`/`stroke()` vì `drawPoint` đặt màu ngay trước mỗi lệnh.
  const traceMarker = (ctx, shape, x, y) => circles.push({ x, y, shape, fill: null, stroke: null });
  const context = vm.createContext({ ...chartDocument, CHART_SURFACE, vnDayMonth: (date) => date, LJ, BANDS: [], ...qcMarker, traceMarker });
  vm.runInContext(stripTypeScriptTypes(section), context);
  const pen = { fillStyle: null, strokeStyle: null };
  const canvas = new Proxy({}, {
    get: (_, key) => key === 'fill' ? () => { const last = circles.at(-1); if (last && last.fill === null) last.fill = pen.fillStyle; }
      : key === 'stroke' ? () => { const last = circles.at(-1); if (last && last.stroke === null) last.stroke = pen.strokeStyle; }
      : key === 'measureText' ? () => ({ width: 20 }) : () => {},
    set: (_, key, value) => { if (key in pen) pen[key] = value; return true; },
  });
  context.drawLJ(canvas, 1000, 300, points, mean, sd, 2);
  return { circles, geometry: context.geometry(1000, 300, points.length, mean, sd) };
}

test('EN04: điểm cũ được vẽ theo z đã chốt, không theo Mean/SD hiện hành', () => {
  // Kịch bản thật: sau "Thiết lập dải PXN", dải đang dùng là Mean=100/SD=2.
  // Điểm cũ có giá trị ĐÚNG BẰNG 100 nhưng thuộc dải cũ (Mean=95/SD=2) nên z
  // thật của nó là +2,5 — engine kết luận Cảnh báo/Loại bỏ theo z đó.
  const point = { date: '2026-09-01', runId: 'r1', val: 100, z: 2.5, verdict: 'warn', rules: ['1-2s'] };
  const { circles, geometry } = drawLjCircles([point], 100, 2);
  assert.equal(circles.length, 1);
  // Vẽ theo `val` thì chấm nằm đúng đường Mean; phải nằm HẲN phía trên (y nhỏ
  // hơn), tại đúng +2,5SD của thang đang hiển thị.
  assert.ok(circles[0].y < geometry.y(100) - 1, 'chấm không được rơi vào đường Mean');
  assert.ok(Math.abs(circles[0].y - geometry.y(105)) < 0.5, 'chấm phải nằm ở +2,5SD theo z đã chốt');
});

test('EN05: điểm của dải đang dùng vẫn nằm đúng giá trị thật của nó', () => {
  // Không có đổi dải: z khớp với (val − mean)/sd, nên hai cách vẽ trùng nhau.
  const point = { date: '2026-09-01', runId: 'r1', val: 103, z: 1.5, verdict: 'ok', rules: [] };
  const { circles, geometry } = drawLjCircles([point], 100, 2);
  assert.ok(Math.abs(circles[0].y - geometry.y(103)) < 0.5);
});

test('EN06: tooltip và Z của bảng đọc Mean/SD đã chốt, không phải dải hiện hành', () => {
  const chart = readFileSync(new URL('../renderer/components/QcChart.tsx', import.meta.url), 'utf8');
  // Hit-test hover phải dùng CHUNG `plotValue()` với hàm vẽ, nếu không vùng
  // bắt hover trôi khỏi chấm đang hiện.
  assert.match(chart, /const valueOf = \(p: QcChartPoint\) => plotValue\(p, hasTarget, mean, sd\);/, 'drawLJ đặt điểm qua plotValue');
  assert.match(chart, /const value = plotValue\(point, hasTarget, targetMean, targetSd\);/, 'hit-test dùng CHUNG plotValue với hàm vẽ');
  assert.match(chart, /qcMeasurement\(point\.val, decimals\)/, 'tooltip theo số thập phân của xét nghiệm');
  const page = readEntryPageSources();
  assert.match(page, /point\.qc_mean != null && point\.qc_sd != null && point\.qc_sd > 0/);
});

test('EN07: điểm đạt nhưng cả lần chạy bị loại được vẽ VÒNG RỖNG, không phải chấm đặc', () => {
  // Cùng một giá trị, cùng verdict 'ok' — chỉ khác ở chỗ lần chạy có bị mức
  // khác làm hỏng hay không. Trước bản sửa, hai điểm này vẽ y hệt nhau.
  const base = { date: '2026-09-01', runId: 'r1', val: 100, z: 0, verdict: 'ok', rules: [] };
  const counted = drawLjCircles([{ ...base, accepted: true }], 100, 2).circles[0];
  assert.equal(counted.fill, 'OK', 'điểm vào thống kê: chấm đặc màu Đạt');
  assert.equal(counted.stroke, CHART_SURFACE);

  const collateral = drawLjCircles([{ ...base, accepted: false, runRejectedBy: [2] }], 100, 2).circles[0];
  assert.equal(collateral.fill, CHART_SURFACE, 'điểm bị loại theo lần chạy: ruột rỗng');
  assert.equal(collateral.stroke, 'OK', 'viền vẫn mang màu kết luận thật của điểm');

  // Điểm TỰ vi phạm không đổi hình — nó là biến cố, không phải hệ quả.
  const rejected = drawLjCircles([{ ...base, verdict: 'rej', rules: ['1-3s'], accepted: false, runRejectedBy: [1] }], 100, 2).circles[0];
  assert.equal(rejected.fill, 'REJ');
  assert.equal(rejected.stroke, CHART_SURFACE);
  // U6: hình theo kết luận, kể cả điểm rỗng giữ hình của chính nó.
  assert.equal(counted.shape, 'circle');
  assert.equal(collateral.shape, 'circle');
  assert.equal(rejected.shape, 'square');
  const warnCollateral = drawLjCircles([{ ...base, verdict: 'warn', z: 2.5, rules: ['1-2s'], accepted: false, runRejectedBy: [2] }], 100, 2).circles[0];
  assert.equal(warnCollateral.shape, 'triangle');
  assert.equal(warnCollateral.fill, CHART_SURFACE);
  assert.equal(warnCollateral.stroke, 'WARN');
});

test('EN08: queryPoints trả kèm accepted + mức nào làm hỏng lần chạy', () => {
  const db = openDatabase(':memory:');
  const config = createConfigHandlers(db);
  const entry = createEntryHandlers(db);
  const inst = config.saveInstrument({ data: { name: 'May A' } }, actor).data;
  const subject = config.saveTest({ data: { name: 'Natri', instrumentId: inst.id, unit: 'mmol/L' } }, actor).data;
  config.saveTestLevel({ testId: subject.id, data: { level: 1, mean: 100, sd: 2 } }, actor);
  config.saveTestLevel({ testId: subject.id, data: { level: 2, mean: 200, sd: 4 } }, actor);
  db.prepare('INSERT INTO qc_panels(id,name,instrument_id,active) VALUES (?,?,?,1)').run('p1', 'Panel', inst.id);
  db.prepare('INSERT INTO qc_panel_tests(panel_id,test_id) VALUES (?,?)').run('p1', subject.id);
  db.prepare("INSERT INTO lot_groups(id,name,active,status) VALUES ('gA','Nhom A',1,'')").run();
  db.prepare("INSERT INTO qc_lots(id,group_id,lot_no,level) VALUES ('lA1','gA','A1',1),('lA2','gA','A2',2)").run();
  db.prepare("UPDATE test_levels SET qc_lot_id='lA1' WHERE test_id=? AND level=1").run(subject.id);
  db.prepare("UPDATE test_levels SET qc_lot_id='lA2' WHERE test_id=? AND level=2").run(subject.id);
  const ins = db.prepare('INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd,voided) VALUES (?,?,?,?,?,?,?,?,?,0)');
  // Ngày 02: MỨC 1 vượt +3,5SD (1-3s, luật trong mức). Mức 2 hoàn toàn bình thường.
  const days = ['2026-09-01', '2026-09-02', '2026-09-03'];
  days.forEach((date, i) => {
    ins.run('a' + i, subject.id, 1, date, date + '-1', i === 1 ? 107 : (i % 2 ? 99.5 : 100.5), 'A1', 100, 2);
    ins.run('b' + i, subject.id, 2, date, date + '-1', i % 2 ? 199.5 : 200.5, 'A2', 200, 4);
  });
  const level2 = entry.queryPoints(subject.id, 2);
  const collateral = level2.find((p) => p.date === '2026-09-02');
  // Đây là ca người dùng gặp: điểm vẫn ĐẠT nhưng không vào thống kê.
  assert.equal(collateral.verdict, 'ok');
  assert.equal(collateral.accepted, false);
  assert.deepEqual(collateral.runRejectedBy, [1], 'nói rõ MỨC NÀO làm hỏng lần chạy');
  for (const date of ['2026-09-01', '2026-09-03']) {
    const point = level2.find((p) => p.date === date);
    assert.equal(point.accepted, true);
    assert.deepEqual(point.runRejectedBy, []);
  }
  // Mức 1 tự vi phạm: verdict đã nói rồi, không cần nhãn phụ ở renderer.
  const broken = entry.queryPoints(subject.id, 1).find((p) => p.date === '2026-09-02');
  assert.equal(broken.verdict, 'rej');
  assert.equal(broken.accepted, false);
  assert.deepEqual(broken.runRejectedBy, [1]);
});

function dayVerdict(entry, testId, levels, date) {
  return entryDaySummary(levels.map(level => entry.queryPoints(testId, level).filter(p => p.date === date))).verdict;
}

test('Bảng nhập không lấy lần đạt trước che lần bị loại sau, phân biệt thiếu dải với bị loại', () => {
  const ok = { level: 1, accepted: true, verdict: 'ok', rules: [] };
  const rejected = { ...ok, accepted: false, verdict: 'rej', rules: ['1-2s','2-2s'], rejectRules: ['2-2s'] };
  const excluded = { ...ok, level: 2, accepted: false, runRejectedBy: [1] };
  const day = entryDaySummary([[ok, rejected], [excluded]]);
  assert.equal(day.verdict, 'rej');
  assert.deepEqual(day.rejRules, ['2-2s']);
  assert.deepEqual(day.warnRules, ['1-2s']);
  assert.equal(entryDaySummary([[ok, rejected, ok], [excluded]]).verdict, 'rej');
  assert.equal(entryDaySummary([[ok, rejected, ok], [excluded, { ...ok, level: 2 }]]).verdict, 'ok');
  assert.equal(entryDaySummary([[{ ...ok, chartVerdict: 'none', accepted: false }]]).verdict, 'none');
  assert.equal(entryDaySummary([[], []]).verdict, null);
  const missing = { latest: { date: '2026-12-20', runId: '1' }, mean: null, sd: null, latestVerdict: 'ok' };
  assert.equal(treeVerdict([{ levels: [missing] }], '2026-12-20'), 'unevaluated');
  assert.equal(treeVerdict([{ levels: [missing, { ...missing, mean: 10, sd: 1, latestVerdict: 'warn' }] }], '2026-12-20'), 'warn');
});

test('Danh mục Nhập QC ghi Chưa chạy theo hôm nay, vẫn giữ lần bị loại và cảnh báo', () => {
  const today = '2026-12-20', yesterday = '2026-12-19';
  const level = (date, extra = {}) => ({ latest: date && { date, runId: date + '-1' }, mean: 10, sd: 1, latestVerdict: 'ok', ...extra });
  const assay = (...levels) => ({ levels });
  const done = assay(level(today), level(today)), idle = assay(level(yesterday), level(yesterday)), never = assay(level(null), level(null));
  const verdict = (...tests) => treeVerdict(tests, today);
  assert.equal(verdict(done), 'ok');
  assert.equal(verdict(idle), 'none', 'không mượn kết luận Đạt của hôm qua');
  assert.equal(verdict(never), 'none');
  assert.equal(verdict(assay(level(yesterday), level(null))), 'none', 'thiếu mức của hôm qua không phải việc hôm nay');
  assert.equal(verdict(assay(level(today), level(yesterday))), 'incomplete');
  assert.equal(verdict(assay(level(today), level(null))), 'incomplete');
  assert.equal(verdict(assay(level(yesterday, { latestVerdict: 'rej' }))), 'rej');
  assert.equal(verdict(assay(level(yesterday, { latestRunRejectedBy: [2] }))), 'rej');
  assert.equal(verdict(assay(level(null, { latestRequiresRerun: true }))), 'rej');
  assert.equal(verdict(assay(level(yesterday, { latestVerdict: 'warn' }))), 'warn');
  assert.equal(verdict(assay(level(yesterday, { mean: null }))), 'unevaluated');
  // Nhóm lô không ghi Đạt khi còn xét nghiệm chưa chạy, ở bất kỳ thứ tự nào.
  assert.equal(verdict(idle, never), 'none');
  assert.equal(verdict(done, done), 'ok');
  for (const other of [idle, never]) {
    assert.equal(verdict(done, other), 'incomplete');
    assert.equal(verdict(other, done), 'incomplete');
  }
  assert.equal(verdict(done, assay(level(yesterday, { latestVerdict: 'warn' }))), 'warn');
});

test('EN09: chạy lại MỘT mức không đủ để đóng ngày khi mức kia còn kẹt trong lần chạy hỏng', () => {
  const { db, test: subject, entry } = twoOperationalLevels();
  const ins = db.prepare('INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd,voided) VALUES (?,?,?,?,?,?,?,?,?,0)');
  // Lần chạy 1: Mức 1 vượt +3,5SD (1-3s) → CẢ lần chạy mất hiệu lực.
  ins.run('a1', subject.id, 1, '2026-09-03', '2026-09-03-1', 107, 'A1', 100, 2);
  ins.run('b1', subject.id, 2, '2026-09-03', '2026-09-03-1', 200.5, 'A2', 200, 4);
  assert.equal(dayVerdict(entry, subject.id, [1, 2], '2026-09-03'), 'rej');

  // Người dùng CHỈ chạy lại Mức 1 và lần này đạt. Theo Westgard/CLSI, lần
  // chạy bị loại thì MỌI mức phải chạy lại — Mức 2 vẫn chưa có kết quả nào
  // hợp lệ, nên ngày chưa được đóng dấu Chấp nhận.
  ins.run('a2', subject.id, 1, '2026-09-03', '2026-09-03-2', 100.4, 'A1', 100, 2);
  const level2 = entry.queryPoints(subject.id, 2);
  assert.equal(level2[0].verdict, 'ok');
  assert.equal(level2[0].accepted, false, 'điểm Mức 2 vẫn nằm trong lần chạy đã hỏng');
  assert.equal(dayVerdict(entry, subject.id, [1, 2], '2026-09-03'), 'rej');

  // Chạy lại nốt Mức 2 trong lần chạy mới thì ngày mới khép lại.
  ins.run('b2', subject.id, 2, '2026-09-03', '2026-09-03-2', 200.4, 'A2', 200, 4);
  assert.equal(dayVerdict(entry, subject.id, [1, 2], '2026-09-03'), 'ok');
});

test('EN10: ô nhắc chạy lại mở cho MỌI mức của lần chạy bị loại', () => {
  const { db, test: subject, entry } = twoOperationalLevels();
  const ins = db.prepare('INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd,voided) VALUES (?,?,?,?,?,?,?,?,?,0)');
  ins.run('a1', subject.id, 1, '2026-09-03', '2026-09-03-1', 107, 'A1', 100, 2);
  ins.run('b1', subject.id, 2, '2026-09-03', '2026-09-03-1', 200.5, 'A2', 200, 4);
  // `autoOpen` của EntryPage đọc đúng cờ này cho lần chạy cuối của từng mức.
  const lastOf = (level) => entry.queryPoints(subject.id, level).at(-1);
  assert.ok((lastOf(1).runRejectedBy?.length ?? 0) > 0, 'mức tự vi phạm được nhắc chạy lại');
  assert.ok((lastOf(2).runRejectedBy?.length ?? 0) > 0, 'mức bị kéo theo CŨNG được nhắc chạy lại');

  const page = readEntryPageSources();
  assert.match(page, /const autoOpen = !!lastRun && \(lastRun\.runRejectedBy\?\.length \?\? 0\) > 0;/);

  // Ô giá trị trên lưới worksheet mang nét đứt + tooltip cho đúng điểm đó.
  assert.match(page, /\$\{excluded \? ' run-excluded' : ''\}/);
  assert.match(page, /title=\{excluded \|\| undefined\}/);
  const css = readFileSync(new URL('../renderer/styles/pages/entry.css', import.meta.url), 'utf8');
  assert.match(css, /\.qc-value-cell\.run-excluded\{border-style:dashed;/);
  // Nét đổi, MÀU không đổi: chip cảnh báo vẫn giữ viền cảnh báo của nó.
  assert.match(css, /\.qc-value-cell\.warn\.run-excluded\{border-color:var\(--warning-border\);\}/);
});

test('EN11: thống kê tích luỹ bỏ điểm thuộc lần chạy bị loại và nói rõ đã bỏ bao nhiêu', () => {
  const { db, test: subject, entry } = twoOperationalLevels();
  const ins = db.prepare('INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd,voided) VALUES (?,?,?,?,?,?,?,?,?,0)');
  const days = ['2026-09-01', '2026-09-02', '2026-09-03'];
  days.forEach((date, i) => {
    ins.run('a' + i, subject.id, 1, date, date + '-1', i === 1 ? 107 : (i % 2 ? 99.5 : 100.5), 'A1', 100, 2);
    ins.run('b' + i, subject.id, 2, date, date + '-1', i % 2 ? 199.5 : 200.5, 'A2', 200, 4);
  });
  const { current } = entry.getEntryWindow(subject.id, {
    worksheetFrom: '2026-09-03', worksheetTo: '2026-09-03',
    chartFrom: '2026-09-03', chartTo: '2026-09-03', previousLots: {},
  });
  assert.deepEqual(current[2].points.map(p => p.id), ['b2'], 'chỉ gửi điểm trong khoảng đang xem');
  assert.equal(current[2].cumulative.recorded, 3, 'tổng ghi nhận giữ nguyên cho truy vết');
  assert.equal(current[2].cumulative.n, 2, 'điểm thuộc lần chạy bị loại không vào thống kê');
  assert.equal(current[2].cumulative.recorded - current[2].cumulative.n, 1);

  const page = readEntryPageSources();
  assert.match(page, /Tổng ghi nhận \{cumulative\?\.recorded/);
});

test('Nhập QC từ chối khoảng đảo ngày và vẫn cho phép bỏ trống từng đầu', () => {
  const { test: subject, entry } = twoOperationalLevels();
  const load = (chartFrom, chartTo) => entry.getEntryWindow(subject.id, {
    worksheetFrom: '2026-10-01', worksheetTo: '2026-10-31', chartFrom, chartTo, previousLots: {},
  });
  assert.throws(() => load('2026-10-02', '2026-10-01'), /Khoảng ngày/);
  for (const [from, to] of [['', '2026-10-01'], ['2026-10-01', ''], ['', '']]) {
    assert.equal(load(from, to).current[1].cumulative.recorded, 0);
  }
});

test('khoảng Nhập QC giữ bằng chứng Westgard từ trước ngày bắt đầu và tách các khoảng rời nhau', () => {
  const { db, test: subject, entry } = twoOperationalLevels();
  const ins = db.prepare('INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd,voided) VALUES (?,?,?,?,?,?,?,?,?,0)');
  for (const [index, date] of ['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05', '2026-10-01'].entries()) {
    ins.run('window-' + index, subject.id, 1, date, date + '-1', index < 4 ? 102.5 : 100, 'A1', 100, 2);
  }
  const { current } = entry.getEntryWindow(subject.id, {
    worksheetFrom: '2026-10-01', worksheetTo: '2026-10-31',
    chartFrom: '2026-09-04', chartTo: '2026-09-04', previousLots: {},
  });
  assert.deepEqual(current[1].points.map(p => p.id), ['window-3', 'window-5']);
  const [first] = current[1].points;
  assert.equal(first.chartZ, 1.25);
  assert.equal(first.chartVerdict, 'rej');
  assert.ok(first.rules.includes('4-1s'), 'ba điểm ngoài khoảng vẫn tham gia luật');
  assert.equal(current[1].cumulative.recorded, 4);
  assert.equal(current[1].cumulative.n, 3);
});

test('EN13: thẻ biểu đồ là vùng thông tin, không lồng tương tác giả; số điểm nói rõ phần dùng thống kê', () => {
  const page = readEntryPageSources();
  const chart = readFileSync(new URL('../renderer/components/QcChart.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /role="button" tabIndex=\{0\}/,
    'không đặt role button cho cả thẻ khi bên trong còn có nút Xem lô cũ');
  assert.match(page, /const chartPointSummary = acceptedCount === chartPoints\.length/,
    'tiêu đề biểu đồ phân biệt tổng hiển thị với n dùng thống kê');
  assert.match(chart, /role="img" aria-label=\{chartAriaLabel\}/,
    'canvas có mô tả thay thế cho công cụ hỗ trợ');
});

test('Lịch sử điểm QC giữ họ tên lúc nhập và tra theo mã tài khoản khi thiếu tên', t => {
  const { db, test: subject, entry } = twoOperationalLevels();
  t.after(() => db.close());
  db.prepare('INSERT INTO users(id,username,name) VALUES (?,?,?)').run('ktv-1', 'ktv', 'Nguyễn Văn An');
  const insert = db.prepare(`INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,operator_id,operator_username,operator_name)
    VALUES (?, ?, 1, '2026-09-01', ?, 100, 'A1', ?, 'ktv', ?)`);
  insert.run('p1', subject.id, '1', 'ktv-1', 'Họ tên khi nhập');
  insert.run('p2', subject.id, '2', 'ktv-1', '');
  insert.run('p3', subject.id, '3', 'ktv-1', 'ktv');
  insert.run('p4', subject.id, '4', 'tài-khoản-cũ', '');
  const points = entry.listHistoryPoints(subject.id);
  assert.deepEqual(points.map(point => point.operator_name), ['Họ tên khi nhập', 'Nguyễn Văn An', 'Nguyễn Văn An', '']);
  assert.ok(points.every(point => point.operator_username === 'ktv'));
});

test('EN12: listHistoryPoints trả kết luận Westgard thật và giữ snapshot Mean/SD', () => {
  const { db, test: subject, entry } = twoOperationalLevels();
  const ins = db.prepare('INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd,voided) VALUES (?,?,?,?,?,?,?,?,?,0)');
  // Điểm vượt +3,5SD phải nhận verdict từ engine Westgard, không từ một ngưỡng
  // z-score hiển thị độc lập.
  ins.run('a0', subject.id, 1, '2026-09-01', '2026-09-01-1', 107, 'A1', 100, 2);
  const [point] = entry.listHistoryPoints(subject.id);
  assert.equal(point.verdict, 'rej');
  assert.ok(point.rules.includes('1-3s'));
  assert.equal(point.accepted, false);
  assert.deepEqual(point.run_rejected_by, [1]);
  // Vẫn giữ đủ dữ liệu gốc để cột Z không đổi cách hiển thị.
  for (const field of ['id', 'level', 'date', 'run_id', 'lot', 'val', 'qc_mean', 'qc_sd', 'operator_username']) {
    assert.ok(field in point, `thiếu trường ${field}`);
  }
  assert.equal(point.qc_mean, 100);
  assert.equal(point.qc_sd, 2);
});



test('EN14: cây Nhập QC nạp lại trạng thái của mọi xét nghiệm sau khi có điểm mới', () => {
  // Nhãn Đạt/Cảnh báo/Loại trên cây lấy từ `summaries`. Trước đây chỉ dữ liệu
  // của xét nghiệm đang mở được nạp lại, nên cây giữ nhãn cũ tới khi rời trang.
  // Từ 2026-09-26 danh mục nạp lại qua `useCatalog` (kế hoạch D.3): hook nghe
  // theo bảng, không lọc theo testId. Hành vi thật được đếm ở
  // `e2e/reload-count.e2e.mjs`; ở đây khoá việc trang có đăng ký `summaries`.
  const page = readEntryPageSources();
  assert.match(page, /useCatalog\(\[[^\]]*'summaries'[^\]]*\]\)/, 'Nhập QC phải đăng ký danh mục summaries');
  const catalog = readFileSync(new URL('../renderer/lib/useCatalog.ts', import.meta.url), 'utf8');
  assert.match(catalog, /export const SUMMARY_TABLES = \[[^\]]*'qc_points'/, 'summaries phải nạp lại khi qc_points đổi');
  assert.doesNotMatch(catalog.slice(catalog.indexOf('export function useCatalog')), /testId/, 'không lọc theo xét nghiệm đang mở');
});

test('tiêu đề bảng nhập ghi tên máy trước số lô', () => {
  assert.match(readEntryPageSources(), /className="qc-sheet-title">.*<small>\{instrument \? `\$\{instrument\.name\} · ` : ''\}Lô /);
});
