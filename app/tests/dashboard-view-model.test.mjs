import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';

// Nạp cùng module và các hàm sắp xếp mà renderer dùng khi chạy thật.
const server = await createServer({ configFile: false, root: fileURLToPath(new URL('../renderer', import.meta.url)), logLevel: 'error',
  appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] } });
let model;
try { model = await server.ssrLoadModule('/view-models/dashboard-view-model.ts'); }
finally { await server.close(); }
const {
  buildDashboardViewModel, dashboardWork, daysToExpiry, dashboardShiftStatus, levelTargetOk, qcPassPeriod, qcPassRateText,
  dashboardNceOverdue, dashboardTestRank, operationalDashboardSummaries,
} = model;

test('Nhắc sao lưu theo giờ hẹn của máy chính, không báo quá hạn giả trên máy vừa cài', () => {
  const now = new Date(2026,8,10,18);
  const backup = {enabled:true, hour:17, lastAt:null, failure:''};
  assert.equal(model.backupReminder(backup,now),undefined);
  assert.equal(model.backupReminder({...backup, failure:'Hết chỗ'},now).failed,true);
  assert.equal(model.backupReminder({...backup, lastAt:new Date(2026,8,9,18).toISOString()},now).failed,false);
  assert.equal(model.backupReminder({...backup, lastAt:now.toISOString()},now),undefined);
  assert.equal(model.backupReminder({...backup, enabled:false, failure:'Lỗi cũ'},now),undefined);
});

test('Nhắc việc dùng chung thứ tự và số lượng cho chuông, danh sách và ba dòng đầu', () => {
  const work = dashboardWork(buildDashboardViewModel([], []), [], [
    {kind:'maintenance',id:'m',days:6}, {kind:'comparison',id:'x'}, {kind:'expiry',id:'x',days:-1},
    {kind:'minimum',id:'i'}, {kind:'backup',failed:true,hour:17}, {kind:'review',ym:'2026-10'},
  ]);
  assert.equal(work.count,6);
  assert.deepEqual(work.preview,work.urgent);
  assert.deepEqual(work.urgent.map(x => x.item.kind),['minimum','backup','expiry']);
  assert.equal(new Set([...work.urgent,...work.watch].map(x => x.key)).size,6);
});

function level(over = {}) {
  return {
    level: 1, mean: 100, sd: 2, qcLotId: 'L1', lot: 'LOT-1', exp: '2026-09-20',
    worstVerdict: 'ok', latestVerdict: 'ok', latestRules: [], pointCount: 5, todayPointCount: 1,
    cv: 1.5, latest: { date: '2026-09-01', runId: '1', val: 100 }, ...over,
  };
}

test('công việc trong ca: ba việc đầu, không mất việc phía sau, mỗi lô chung chỉ đếm một lần', () => {
  const tests = ['A', 'B', 'C'].map((id, index) => ({
    testId: id, levels: [level({ latestVerdict: ['rej', 'warn', 'ok'][index] })],
  }));
  const schedules = [
    { id: 'late', status: 'overdue', days_left: -4 }, { id: 'soon', status: 'planned', days_left: 2 },
    { id: 'done', status: 'submitted', days_left: -5 }, { id: 'later', status: 'planned', days_left: 8 },
  ];
  const model = buildDashboardViewModel(tests, [{ id: 'N1', overdueDays: 3 }], new Date(2026, 8, 2));
  const work = dashboardWork(model, schedules);
  assert.deepEqual(work.preview.map(row => row.kind), ['qc', 'eqa', 'nce']);
  assert.deepEqual(work.watch.map(row => row.kind), ['qc', 'eqa', 'lot']);
  assert.equal(work.watch.at(-1).item.count, 3);
  assert.equal(work.count, 6);
  assert.equal(new Set([...work.urgent, ...work.watch].map(row => row.key)).size, work.count);
  assert.equal(dashboardWork(buildDashboardViewModel([], []), []).count, 0);
});

test('công việc trong ca: giữ đủ cảnh báo, dải thiếu và lô quá hạn khi có nhiều hơn 5 xét nghiệm', () => {
  const tests = Array.from({ length: 9 }, (_, i) => ({
    testId: String(i), levels: [level({ latestVerdict: 'rej', qcLotId: 'L' + i, sd: i ? 2 : null })],
  }));
  const work = dashboardWork(buildDashboardViewModel(tests, [], new Date(2026, 8, 21)), []);
  assert.equal(work.count, 18);
  assert.equal(work.preview.length, 3);
  assert.equal(work.urgent.filter(row => row.kind === 'lot').length, 9);
  assert.equal(work.urgent.filter(row => row.kind === 'qc').length, 8);
  assert.equal(work.watch[0].kind, 'target');
});

test('thẻ máy: phân biệt máy trùng tên, đủ mức vẫn giữ vi phạm và qua ngày vẫn báo việc cần xem', () => {
  const sample = (id, instrumentId, levels) => ({ testId: id, testName: id, instrumentId, instrumentName: 'AU480', levels });
  const six = Array.from({ length: 6 }, (_, i) => level({ level: i + 1, latestVerdict: i === 5 ? 'rej' : 'ok' }));
  const { devices } = buildDashboardViewModel([
    sample('A', 'one', six),
    sample('B', 'one', [level({ latestVerdict: 'warn' })]),
    sample('C', 'two', [level({ todayPointCount: 0, latestVerdict: 'warn' })]),
    sample('D', 'three', [level({ sd: null })]),
    sample('E', 'four', [level(), level({ level: 2, latest: null, todayPointCount: 0 })]),
    sample('F', 'five', [level({ todayPointCount: 0 })]),
    sample('G', '', [level()]),
  ], []);
  assert.deepEqual(devices.map(d => [d.id, d.state, d.started, d.needsReview, d.complete]), [
    ['one', 'rej', true, true, 2], ['two', 'warn', false, true, 0], ['three', 'target', true, true, 1],
    ['five', 'idle', false, false, 0], ['four', 'partial', true, false, 0],
  ]);
  assert.equal(devices[0].rejected, 1);
  assert.equal(devices[0].warnings, 1);
  assert.deepEqual(devices[0].progress, { ok: 0, warn: 1, rej: 1, unevaluated: 0 });
  assert.deepEqual(devices[1].progress, { ok: 0, warn: 0, rej: 0, unevaluated: 0 });
  assert.deepEqual(devices[2].progress, { ok: 0, warn: 0, rej: 0, unevaluated: 1 });
  assert.deepEqual(devices[4].progress, { ok: 0, warn: 0, rej: 0, unevaluated: 0 });
});

test('tỷ lệ QC cộng theo điểm qua tháng, bỏ mức thiếu dải và tách ngày trống khỏi 0%', () => {
  const counts = (date, passed, evaluated, rejected = 0) => ({ date, passed, evaluated, rejected });
  const { daily } = buildDashboardViewModel([{ testId: 'A', levels: [
    level({ daily: [counts('2026-12-03', 2, 2), counts('2026-12-04', 0, 1, 1), counts('2027-01-02', 2, 3)] }),
    level({ level: 2, daily: [counts('2027-01-02', 1, 1)] }),
    level({ level: 3, sd: 0, daily: [counts('2027-01-02', 2, 2)] }),
  ] }], [], new Date(2027, 0, 2));
  assert.equal(daily.length, 30);
  assert.deepEqual(daily[0], { date: '2026-12-04', passed: 0, evaluated: 1, rejected: 1, warnings: 0, rate: 0 });
  assert.equal(daily[1].rate, null);
  assert.deepEqual(daily.at(-1), { date: '2027-01-02', passed: 3, evaluated: 4, rejected: 0, warnings: 1, rate: 75 });
});

test('Hôm nay dùng đúng ngày máy chủ và giữ xu hướng 7 ngày, kể cả khi qua năm mới', () => {
  const { daily } = buildDashboardViewModel([{ testId: 'A', levels: [level({ daily: [
    { date: '2026-12-26', passed: 5, evaluated: 5, rejected: 0 },
    { date: '2026-12-27', passed: 3, evaluated: 3, rejected: 0 },
    { date: '2027-01-02', passed: 7, evaluated: 10, rejected: 2 },
  ] })] }], [], new Date(2027, 0, 2));
  const today = qcPassPeriod(daily, 1);
  assert.equal(today.days.length, 1);
  assert.deepEqual([today.rate, today.passed, today.warnings, today.rejected], [70, 7, 1, 2]);
  assert.equal(today.trendDays.length, 7);
  assert.equal(today.trendDays[0].date, '2026-12-27');
  assert.deepEqual(today.trendDays, qcPassPeriod(daily, 7).days);
  assert.equal(qcPassPeriod(daily, 7).evaluated, 13);
});

test('kỳ QC tính cả ngày đầu và hôm nay, cộng số điểm thay vì bình quân tỷ lệ từng ngày', () => {
  const counts = (date, passed, evaluated, rejected = 0) => ({ date, passed, evaluated, rejected });
  const { daily } = buildDashboardViewModel([{ testId: 'A', levels: [level({ daily: [
    counts('2026-12-04', 4, 5), counts('2026-12-19', 5, 5),
    counts('2026-12-20', 2, 3, 1), counts('2026-12-26', 2, 2),
    counts('2026-12-27', 1, 9, 5), counts('2027-01-01', 1, 1),
  ] })] }], [], new Date(2027, 0, 2));
  const today = qcPassPeriod(daily, 1);
  assert.equal(today.rate, null);
  assert.equal(today.evaluated, 0);
  assert.equal(today.trendDays.at(-2).rate, 100);
  for (const [period, start, expected] of [
    [7, '2026-12-27', [2, 3, 5, 10, 20]],
    [14, '2026-12-20', [6, 3, 6, 15, 40]],
    [30, '2026-12-04', [15, 4, 6, 25, 60]],
  ]) {
    const { days, passed, warnings, rejected, evaluated, rate } = qcPassPeriod(daily, period);
    assert.equal(days.length, period);
    assert.equal(days[0].date, start);
    assert.equal(days.at(-1).date, '2027-01-02');
    assert.equal(days.at(-1).rate, null);
    assert.deepEqual([passed, warnings, rejected, evaluated, rate], expected);
  }
});

test('tỷ lệ điểm đạt không làm tròn mất cảnh báo hoặc điểm đạt hiếm', () => {
  assert.deepEqual([null, 0, 0.02, 0.05, 77.777, 99.94, 99.95, 99.99, 100].map(qcPassRateText),
    ['—', '0%', '<0,1%', '0,1%', '77,8%', '99,9%', '>99,9%', '>99,9%', '100%']);
});

test('kỳ QC trống không phải 0%, đổi kỳ chỉ lấy những ngày trong khoảng chọn', () => {
  const { daily } = buildDashboardViewModel([{ testId: 'A', levels: [level({ daily: [
    { date: '2026-12-26', passed: 0, evaluated: 2, rejected: 2 },
    { date: '2026-12-19', passed: 2, evaluated: 4 },
  ] })] }], [], new Date(2027, 0, 2));
  assert.equal(qcPassPeriod(daily, 7).rate, null);
  assert.equal(qcPassPeriod(daily, 14).rate, 0);
  assert.equal(qcPassPeriod(daily, 14).rejected, 2);
  const month = qcPassPeriod(daily, 30);
  assert.equal(month.rate, 100 * 2 / 6);
  assert.equal(month.rejected, null);
  assert.equal(month.warnings, null);
});

test('máy chủ cũ thiếu số bị loại vẫn giữ tỷ lệ, không đoán số cảnh báo', () => {
  const { daily } = buildDashboardViewModel([{ testId: 'A', levels: [
    level({ daily: [{ date: '2027-01-02', passed: 7, evaluated: 10 }] }),
  ] }], [], new Date(2027, 0, 2));
  assert.deepEqual(daily.at(-1), { date: '2027-01-02', passed: 7, evaluated: 10, rate: 70, rejected: null, warnings: null });
});

// ── 1) Điểm CUỐI quyết định, không phải điểm xấu nhất ─────────────────────
// Mức từng vi phạm (worstVerdict='rej') nhưng điểm mới nhất đã đạt
// (latestVerdict='ok') thì KHÔNG được vào "Cần xử lý" và không làm xét
// nghiệm đỏ. Đây chính là chỗ bản trước sai.
const healed = buildDashboardViewModel([{
  testId: 'T1', testName: 'Glucose', instrumentName: 'May A', unit: 'mmol/L', decimalPlaces: 2,
  levels: [level({ worstVerdict: 'rej', latestVerdict: 'ok' })],
}], []);
assert.equal(healed.tests[0].status, 'ok', 'da khac phuc xong thi khong con bao do');
assert.equal(healed.urgent.length, 0);
assert.equal(healed.kpi.rejected, 0);

// ── 2) Một dòng cho mỗi MỨC, kèm đúng điểm + luật của mức đó ──────────────
const alerting = buildDashboardViewModel([{
  testId: 'T1', testName: 'Sodium (Na)', instrumentName: 'May A', unit: 'mmol/L', decimalPlaces: 2,
  levels: [
    level({ level: 1, latestVerdict: 'warn', latestRules: ['1-2s'], latest: { date: '2026-09-01', runId: '1', val: 104 } }),
    level({ level: 2, qcLotId: 'L2', lot: 'LOT-2', latestVerdict: 'rej', latestRules: ['1-3s'],
      latest: { id: 'point-m2', date: '2026-09-02', runId: '1', val: 109.5 } }),
  ],
}], []);
assert.equal(alerting.tests[0].status, 'rej', 'xet nghiem lay muc xau nhat trong cac diem cuoi');
assert.equal(alerting.urgent.length, 1);
assert.deepEqual(alerting.tests[0].entry, {
  testId: 'T1', level: 2, sheetDate: '2026-09-02', pointId: 'point-m2',
}, 'Mở đúng điểm bị loại khi mức khác có cảnh báo');
assert.equal(alerting.tests[0].alertLevel, alerting.urgent[0].level);
assert.equal(alerting.watch.length, 1);
assert.equal(alerting.urgent[0].level.level, 2, 'dong "loai bo" phai la muc 2');
assert.deepEqual(alerting.urgent[0].rules, ['1-3s'], 'kem dung luat cua muc do');
assert.equal(alerting.urgent[0].point.val, 109.5, 'kem dung diem cuoi cua muc do');
assert.equal(alerting.watch[0].level.level, 1);
assert.deepEqual(alerting.watch[0].rules, ['1-2s']);
// 1 xét nghiệm bị loại → chỉ đếm 1 lần ở KPI dù có 2 mức báo động
assert.equal(alerting.kpi.rejected, 1);
assert.equal(alerting.kpi.warnings, 0, 'xet nghiem da tinh la rej thi khong dem lai o warn');

// ── 3) % hoàn tất theo XÉT NGHIỆM, không theo MỨC ─────────────────────────
// 1 xét nghiệm 2 mức, chỉ 1 mức có điểm hôm nay → xét nghiệm CHƯA đủ QC:
// 0/1 xét nghiệm, 0%. (Theo mức sẽ ra 50% — con số bản trước hiển thị sai.)
const halfDone = buildDashboardViewModel([{
  testId: 'T1', testName: 'Glucose', instrumentName: 'May A', unit: 'mmol/L', decimalPlaces: 2,
  levels: [level({ level: 1, todayPointCount: 1 }), level({ level: 2, todayPointCount: 0,
    latest: { id: 'old-m2', date: '2026-09-01', runId: '1', val: 100 } })],
}], [], new Date(2026, 8, 2));
assert.equal(halfDone.kpi.completeTests, 0);
assert.deepEqual(halfDone.tests[0].entry, {
  testId: 'T1', level: 2, sheetDate: '2026-09-02', pointId: undefined,
}, 'Ưu tiên ô chưa nhập theo ngày máy chủ dù mức đó có điểm ngày trước');
assert.equal(halfDone.kpi.completionPercent, 0);
assert.equal(halfDone.kpi.missingToday, 1);
assert.equal(halfDone.kpi.todayPoints, 1, 'todayPoints van dem theo MUC da co diem hom nay');

// ── 4) daysToExpiry: đếm theo NGÀY LỊCH, không phụ thuộc giờ trong ngày ───
// Trước 2026-09-27 phép tính so với giờ hiện tại nên buổi chiều ra số khác
// buổi sáng, và đúng ngày hết hạn mà quá 12 giờ trưa thì hiện "Hết hạn 1 ngày".
const afternoon = new Date(2026, 8, 2, 15, 45, 0);
assert.equal(daysToExpiry('2026-09-20', afternoon), 18);
assert.equal(daysToExpiry('2026-09-20', new Date(2026, 8, 2, 8, 0, 0)), 18, 'sáng hay chiều cùng một số ngày');
assert.equal(daysToExpiry('2026-08-31', afternoon), -2);
assert.equal(daysToExpiry('2026-09-02', new Date(2026, 8, 2, 13, 0, 0)), 0, 'đúng ngày hết hạn là 0, chưa phải "hết hạn 1 ngày"');
assert.equal(daysToExpiry('', afternoon), null);
assert.equal(daysToExpiry('2026-02-30', afternoon), null, 'không tự chuyển hạn không hợp lệ sang tháng khác');
assert.equal(daysToExpiry('2026-13-01', afternoon), null);

// ── 5) Gom lô sắp hết hạn theo lô, giữ ngày gần nhất, đếm số mức dùng chung
const shared = buildDashboardViewModel([
  {
    testId: 'T1', testName: 'Glucose', instrumentName: 'May A', unit: 'mmol/L', decimalPlaces: 2,
    levels: [level({ level: 1, qcLotId: 'L1', lot: 'LOT-1', exp: '2026-09-20' })],
  },
  {
    testId: 'T2', testName: 'Urea', instrumentName: 'May A', unit: 'mmol/L', decimalPlaces: 2,
    levels: [level({ level: 1, qcLotId: 'L1', lot: 'LOT-1', exp: '2026-09-20' }), level({ level: 2, qcLotId: 'L9', lot: 'LOT-9', exp: '2030-01-01' })],
  },
], [], afternoon);
assert.equal(shared.expiringLots.length, 1, 'lo dung chung chi hien 1 dong; lo con han 3 nam khong hien');
assert.equal(shared.expiringLots[0].count, 2, 'dem dung 2 muc dung chung lo L1');
assert.equal(shared.expiringLots[0].days, 18);

const evaluatedShift = { testCount: 10, unevaluated: 0, rejected: 0, overdueActions: 0, warnings: 0, missingToday: 0, hasPointsMissingTarget: false };
assert.deepEqual(dashboardShiftStatus({ ...evaluatedShift, rejected: 1, overdueActions: 9, warnings: 9, missingToday: 9 }), {
  mood: 'Cần xử lý ngay', text: 'Có xét nghiệm đang bị loại, ưu tiên kiểm tra và ghi nhận khắc phục.',
});
assert.equal(dashboardShiftStatus({ ...evaluatedShift, overdueActions: 2, warnings: 9, missingToday: 9 }).text,
  '2 hồ sơ khắc phục đã qua hạn xử lý mà chưa khép vòng.');
assert.equal(dashboardShiftStatus({ ...evaluatedShift, warnings: 1, missingToday: 9 }).mood, 'Có cảnh báo cần theo dõi');
assert.equal(dashboardShiftStatus({ ...evaluatedShift, missingToday: 1 }).mood, 'Còn QC cần nhập');
assert.equal(dashboardShiftStatus(evaluatedShift).mood, 'Đang trong kiểm soát');
assert.equal(buildDashboardViewModel([healed.tests[0]], [{ id: 'N1', overdueDays: 1 }]).mood, 'Có hồ sơ NCE quá hạn');

// Không có xét nghiệm vận hành và có xét nghiệm nhưng chưa có điểm là hai trạng thái riêng.
const empty = buildDashboardViewModel([], [{ id: 'N1' }]);
assert.equal(empty.mood, 'Chưa cấu hình');
assert.equal(empty.overdueActions.length, 1, 'vẫn giữ hồ sơ quá hạn trong khung việc cần xử lý');
const noQcTest = { testId: 'T-no-qc', testName: 'Chưa có kết quả', levels: [level({ pointCount: 0, todayPointCount: 0, latest: null })] };
const noQc = buildDashboardViewModel([noQcTest], []);
assert.equal(noQc.mood, 'Chưa đánh giá');
assert.equal(noQc.tests[0].status, 'unevaluated');
assert.equal(noQc.tests[0].missingToday, true);
const zeroResultTest = { ...healed.tests[0], levels: [level({ latest: { date: '2026-09-01', runId: '1', val: 0 } })] };
const mixed = buildDashboardViewModel([noQcTest, zeroResultTest], []);
assert.deepEqual(mixed.tests.map(item => item.status), ['unevaluated', 'ok'], 'giá trị QC bằng 0 vẫn là một điểm đã có');
assert.equal(mixed.mood, 'Còn QC cần nhập');

// ── 7) Mức thiếu Mean/SD: vào noTarget theo MỨC, không theo xét nghiệm ────
const noTarget = buildDashboardViewModel([{
  testId: 'T1', testName: 'Glucose', instrumentName: 'May A', unit: 'mmol/L', decimalPlaces: 2,
  levels: [level({ level: 1 }), level({ level: 2, mean: null, sd: null }), level({ level: 3, sd: 0 })],
}], []);
assert.equal(noTarget.noTarget.length, 2, 'ca muc thieu Mean/SD lan muc SD=0 deu tinh la chua co dai');
assert.deepEqual(noTarget.noTarget.map(item => item.level.level), [2, 3]);
assert.equal(levelTargetOk(level({ sd: 0 })), false);
assert.equal(levelTargetOk(level()), true);
assert.equal(levelTargetOk(level({ mean: null, sd: 2 })), false, 'thiếu Mean không được ép thành 0 rồi coi là đủ dải');
assert.equal(levelTargetOk(level({ mean: 0, sd: 2 })), true, 'Mean bằng 0 thật vẫn là giá trị hữu hạn');
assert.equal(levelTargetOk(level({ mean: NaN })), false);
const missingMean = buildDashboardViewModel([{
  testId: 'T-missing', testName: 'Thiếu Mean', levels: [level({ mean: null, sd: 2 })],
}], []);
assert.equal(missingMean.noTarget.length, 1, 'mức thiếu Mean phải xuất hiện trong nhắc thiết lập dải');
assert.equal(missingMean.tests[0].missingTarget, missingMean.noTarget[0].level);

test('Tổng quan để điểm đã nhập ở trạng thái chưa đánh giá khi Mean/SD thiếu hoặc không hợp lệ', () => {
  for (const target of [{ mean: null }, { sd: null }, { sd: 0 }, { sd: -1 }]) {
    const point = level(target);
    const view = buildDashboardViewModel([{ testId: 'T1', testName: 'Glucose', levels: [point] }], []);

    assert.equal(view.tests[0].status, 'unevaluated');
    assert.equal(view.mood, 'Chưa đánh giá');
    assert.match(view.moodText, /thiếu Mean\/SD hợp lệ/);
    assert.equal(view.noTarget.length, 1);
    assert.equal(view.kpi.totalPoints, point.pointCount);
    assert.equal(view.kpi.completeTests, 1, 'tiến độ nhập QC vẫn tính điểm đã ghi nhận');
  }
});

test('Mức thiếu dải mục tiêu ngăn kết luận đạt ở đúng xét nghiệm và ngăn kết luận kiểm soát của ca', () => {
  const view = buildDashboardViewModel([
    { testId: 'T1', testName: 'Glucose', levels: [level(), level({ level: 2, sd: null })] },
    { testId: 'T2', testName: 'Urea', levels: [level()] },
  ], []);

  assert.deepEqual(view.tests.map(item => item.status), ['unevaluated', 'ok']);
  assert.equal(view.mood, 'Chưa đánh giá');
  assert.equal(view.noTarget.length, 1);
  assert.equal(view.noTarget[0].level.level, 2);
});

test('Cảnh báo và loại bỏ từ mức có dải hợp lệ vẫn được ưu tiên khi có mức chưa đánh giá', () => {
  for (const [verdict, rule, mood] of [
    ['warn', '1-2s', 'Có cảnh báo cần theo dõi'],
    ['rej', '1-3s', 'Cần xử lý ngay'],
  ]) {
    const view = buildDashboardViewModel([{
      testId: 'T1', testName: 'Glucose', levels: [
        level({ latestVerdict: verdict, latestRules: [rule] }),
        level({ level: 2, mean: null, sd: null, latestVerdict: 'rej', latestRules: ['1-3s'] }),
      ],
    }], []);

    assert.equal(view.tests[0].status, verdict);
    assert.equal(view.mood, mood);
    assert.equal(view.noTarget.length, 1);
    const alerts = verdict === 'rej' ? view.urgent : view.watch;
    assert.deepEqual(alerts.map(item => item.level.level), [1]);
    assert.deepEqual(alerts[0].rules, [rule]);
    assert.equal((verdict === 'rej' ? view.watch : view.urgent).length, 0);
  }
});

// Cột Gần nhất phải dùng cùng thứ tự lần chạy tự nhiên với bảng lịch sử,
// kể cả khi hai mức có điểm cuối khác nhau trong cùng ngày.
for (const prefix of ['', '2026-11-12-']) {
  const latest = buildDashboardViewModel([{
    testId: 'T-order', testName: 'Nhiều lần chạy', levels: [
      level({ level: 1, latest: { date: '2026-11-12', runId: `${prefix}10`, val: 110 } }),
      level({ level: 2, latest: { date: '2026-11-12', runId: `${prefix}2`, val: 102 } }),
      level({ level: 3, latest: { date: '2026-11-11', runId: `${prefix}99`, val: 99 } }),
    ],
  }], []);
  assert.equal(latest.tests[0].latest.runId, `${prefix}10`);
  assert.equal(latest.tests[0].latest.level, 1);
  assert.equal(latest.tests[0].latest.val, 110);
}

// ── 8) Chỉ lấy xét nghiệm thực sự đang vận hành ──────────────────────────
const operationalSource = [
  { testId: 'T1', testName: 'Panel trước', levels: [level()] },
  { testId: 'T2', testName: 'Panel sau', levels: [level()] },
  { testId: 'T3', testName: 'Test tắt', levels: [level()] },
  { testId: 'T4', testName: 'Không có nhóm lô', levels: [] },
  { testId: 'T5', testName: 'Panel tắt', levels: [level()] },
];
test('TQ01–02 · Loại máy ngừng và giữ vi phạm của mức chưa chạy lại', () => {
  const item = { testId: 'A', instrumentId: 'one', levels: [
    level({ latest: { date: '2026-09-01', runId: '2', val: 100 } }),
    level({ level: 2, latestRunRejectedBy: [1] }),
  ] };
  assert.deepEqual(operationalDashboardSummaries([{ ...item, instrumentActive: false }],
    [{ id: 'A', active: 1 }], [{ id: 'P', active: 1, testIds: ['A'] }]), []);
  const model = buildDashboardViewModel([item], []);
  assert.equal(model.devices[0].rejected, 1);
  assert.equal(item.levels[1].latestVerdict, 'ok');
});

const operational = operationalDashboardSummaries(
  operationalSource,
  [
    { id: 'T1', active: 1 }, { id: 'T2', active: 1 }, { id: 'T3', active: 0 },
    { id: 'T4', active: 1 }, { id: 'T5', active: 1 },
  ],
  [
    { id: 'P0', active: 0, testIds: ['T5'] },
    { id: 'P1', active: 1, testIds: ['T2'] },
    { id: 'P2', active: 1, testIds: ['T1', 'T3', 'T4'] },
  ],
);
assert.deepEqual(operational.map(item => item.testId), ['T2', 'T1'], 'lọc đủ active/panel/nhóm lô và giữ thứ tự Panel');

// ── 9) Hồ sơ quá hạn: số ngày và tên người phụ trách do main tính
// (`overdue_days`, `owner_name`), ở đây chỉ dựng nhãn. Quy tắc nằm ở
// `domain/nce/overdue.ts`, test ở nce-domain-queue.test.mjs.
const nce = (over = {}) => ({ id: 'N1', due_date: '2026-09-01', status: 'open', owner_name: 'Nguyễn An', overdue_days: 3, ...over });
assert.deepEqual(dashboardNceOverdue(nce()), {
  overdue: true, days: 3, label: 'Quá hạn 3 ngày', owner: 'Nguyễn An',
});
assert.deepEqual(dashboardNceOverdue(nce({ overdue_days: 0 })), { overdue: false, days: 0, label: '', owner: 'Nguyễn An' });
assert.equal(dashboardNceOverdue(null).overdue, false);

// ── 10) Thứ tự trong khung trượt: loại → cảnh báo → chưa QC → đạt ───────────────
assert.deepEqual([
  { status: 'ok', missingToday: false },
  { status: 'ok', missingToday: true },
  { status: 'warn', missingToday: false },
  { status: 'rej', missingToday: false },
].sort((a, b) => dashboardTestRank(a) - dashboardTestRank(b)).map(item => `${item.status}:${item.missingToday}`), [
  'rej:false', 'warn:false', 'ok:true', 'ok:false',
]);

test('Lần QC đã huỷ do sự cố, chưa chạy lại vẫn là việc cần xử lý', () => {
  const now = new Date(2026, 8, 2), today = '2026-09-02';
  const voided = { latestRequiresRerun: true, rerunOf: { date: today, runId: '1' }, todayPointCount: 0 };
  const view = (...levels) => buildDashboardViewModel([{ testId: 'A', instrumentId: 'm', instrumentName: 'Máy', testName: 'A', levels }], [], now);
  // Mức không còn điểm nào, mức còn điểm đạt hôm trước, và mức thiếu Mean/SD.
  for (const over of [{ latest: null, pointCount: 0 }, {}, { sd: null }]) {
    const result = view(level({ ...voided, ...over }));
    assert.equal(result.kpi.rejected, 1);
    assert.equal(result.mood, 'Cần xử lý ngay');
    assert.equal(result.devices[0].state, 'rej');
    assert.deepEqual(result.urgent.map(item => [item.point.date, item.rules]), [[today, ['Đã huỷ điểm QC, cần chạy lại']]]);
    assert.deepEqual(result.tests[0].entry, { testId: 'A', level: 1, sheetDate: today, pointId: undefined });
  }
  // Mức đi kèm trong lần bị huỷ không lặp thêm một việc nữa.
  const pair = view(level({ latest: { date: today, runId: '1', val: 100 }, latestRunRejectedBy: [2] }), level({ level: 2, ...voided, latest: null }));
  assert.deepEqual(pair.urgent.map(item => item.level.level), [2]);
});

test('Đủ mức chỉ khi các mức có kết quả trong cùng lần chạy mới nhất', () => {
  const now = new Date(2026, 8, 2), today = '2026-09-02';
  const view = (first, second) => buildDashboardViewModel([{ testId: 'A', instrumentId: 'm', instrumentName: 'Máy', testName: 'A', levels: [
    level({ latest: { date: today, runId: '3', val: 100, runContext: 'x', ...first } }),
    level({ level: 2, latest: { date: today, runId: '3', val: 100, runContext: 'x', ...second } }),
  ] }], [], now);
  assert.equal(view({}, {}).mood, 'Đang trong kiểm soát');
  assert.equal(view({}, {}).kpi.completeTests, 1);
  for (const second of [{ runId: '1' }, { runContext: 'y' }]) {
    const split = view(...(second.runId ? [{}, second] : [second, {}]));
    assert.equal(split.mood, 'Còn QC cần nhập');
    assert.equal(split.devices[0].state, 'partial');
    assert.equal(split.kpi.completeTests, 0);
    assert.equal(split.tests[0].entry.level, second.runId ? 2 : 1);
  }
});

console.log('app dashboard view-model tests passed');


