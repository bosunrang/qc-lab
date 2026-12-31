import { confirmLock } from './helpers/confirm-lock.mjs';
import { resetRules, setRule } from './helpers/global-rules.mjs';
// Kiểm chứng end-to-end RANH GIỚI QUYỀN THẬT ở main process: mọi handler
// ghi phải chặn đúng vai trò, và khi bị chặn thì KHÔNG được đụng vào DB lẫn
// nhật ký hoạt động (chặn nằm TRƯỚC writeAudit — nếu đảo thứ tự, mỗi lần một
// người không có quyền bấm nút sẽ đẻ ra 1 dòng audit rác).
//
// Trước bản này, `actor.role` không xuất hiện ở BẤT KỲ handler dữ liệu nào —
// vai trò "chỉ xem" thêm/huỷ được điểm QC và khoá/mở được kỳ báo cáo qua
// `window.qcApi` (ẩn nút ở renderer chỉ là hiển thị). Bài test này tồn tại
// để điều đó không lặng lẽ quay lại.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
const require = createRequire(import.meta.url);

const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const { createReportHandlers } = require('../../app-dist/main/ipc/report-handlers.js');
const { createSigmaHandlers } = require('../../app-dist/main/ipc/sigma-handlers.js');
const { createNceHandlers } = require('../../app-dist/main/ipc/nce-handlers.js');
const { createReagentHandlers } = require('../../app-dist/main/ipc/reagent-handlers.js');
const { createInstrumentEventHandlers } = require('../../app-dist/main/ipc/instrument-event-handlers.js');
const { createWestgardHandlers } = require('../../app-dist/main/ipc/westgard-handlers.js');
const { createSettingsHandlers } = require('../../app-dist/main/ipc/settings-handlers.js');
const { createAuditHandlers } = require('../../app-dist/main/ipc/audit-handlers.js');

const db = openDatabase(':memory:');
const config = createConfigHandlers(db);
const entry = createEntryHandlers(db);
const report = createReportHandlers(db);
const sigma = createSigmaHandlers(db);
const nce = createNceHandlers(db);
const reagent = createReagentHandlers(db);
const instrumentEvent = createInstrumentEventHandlers(db);
const westgard = createWestgardHandlers(db);
const settings = createSettingsHandlers(db, ':memory:');
const audit = createAuditHandlers(db);

const admin = { userId: 'u-admin', username: 'admin', name: 'Quan tri', role: 'admin', clientId: 'test' };
const tech = { userId: 'u-tech', username: 'ktv', name: 'Ky thuat vien', role: 'technician', clientId: 'test' };
const viewer = { userId: 'u-view', username: 'xem', name: 'Nguoi xem', role: 'viewer', clientId: 'test' };
const unknown = { userId: 'u-x', username: 'la', name: 'Vai tro la', role: 'guest', clientId: 'test' };

function activityCount() {
  return db.prepare('SELECT COUNT(*) AS n FROM activity').get().n;
}

function assertForbidden(result, what) {
  assert.equal(result.ok, false, `${what}: phai bi chan`);
  assert.equal(result.error.code, 'forbidden', `${what}: phai tra ma loi 'forbidden'`);
}

// ── Dữ liệu nền do admin tạo ───────────────────────────────────────────────
const instrument = config.saveInstrument({ data: { name: 'May Quyen' } }, admin).data;
const test = config.saveTest({ data: { name: 'Glucose', instrumentId: instrument.id } }, admin).data;
const operational = makeOperationalQc(db, { testId: test.id, instrumentId: instrument.id, assignments: [{ level: 1 }] });
const comparison = reagent.createComparison({ data: { name: 'Hoa chat A' } }, admin).data;

// ── 1) viewer: bị chặn ở MỌI đường ghi ────────────────────────────────────
const beforeViewer = activityCount();
const pointCountBefore = db.prepare('SELECT COUNT(*) AS n FROM qc_points').get().n;

assertForbidden(entry.addPoint({ data: { testId: test.id, level: 1, date: '2026-09-01', val: 5, runId: 'r1' } }, viewer), 'viewer addPoint');
assertForbidden(entry.voidPoint({ data: { pointId: 'bat-ky', reason: 'Ly do du dai' } }, viewer), 'viewer voidPoint');
assertForbidden(sigma.savePeriod({ testId: test.id, period: '2026-09', tea: 10, levels: [{ level: 1, cv: 3 }] }, viewer), 'viewer saveSigmaPeriod');
assertForbidden(westgard.saveRuleAction(test.id, '1-3s', 'inactive', viewer), 'viewer saveRuleAction');
assertForbidden(nce.createNce({ data: { source: 'other', description: 'Hồ sơ đào tạo thiếu chữ ký', correction: 'Bổ sung hồ sơ đào tạo', holdResults: false, detectedAt: '2026-09-01', ownerUserId: 'u-tech' } }, viewer), 'viewer createNce');
assertForbidden(reagent.saveMetadata({ id: comparison.id, expectedVersion: comparison.edit_version, data: { reagent: 'Doi ten' } }, viewer), 'viewer saveReagentMetadata');
assertForbidden(reagent.removeComparison({ id: comparison.id }, viewer), 'viewer removeReagentComparison');
assertForbidden(instrumentEvent.saveEvent({ data: {} }, viewer), 'viewer saveInstrumentEvent');
assertForbidden(instrumentEvent.voidEvent({ id: 'x', expectedVersion: 1, reason: 'Ly do du dai' }, viewer), 'viewer voidInstrumentEvent');
assertForbidden(report.lockPeriod({ data: { ym: '2026-09' } }, viewer), 'viewer lockPeriod');
assertForbidden(report.unlockPeriod({ data: { ym: '2026-09', note: 'Ly do du dai' } }, viewer), 'viewer unlockPeriod');
assertForbidden(config.saveInstrument({ data: { name: 'May cua viewer' } }, viewer), 'viewer saveInstrument');
assertForbidden(config.saveTestLevel({ testId: test.id, data: { level: 1, mean: 5, sd: 0.2 } }, viewer), 'viewer saveTestLevel');
assertForbidden(settings.saveLabProfile({ data: { name: 'Khoa cua viewer' } }, viewer), 'viewer saveLabProfile');
assertForbidden(audit.archive({ data: { months: 12 } }, viewer), 'viewer archiveActivity');

// Bị chặn thì KHÔNG được ghi gì: không thêm điểm QC, không thêm dòng audit
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM qc_points').get().n, pointCountBefore, 'viewer bi chan van khong duoc them diem QC');
assert.equal(activityCount(), beforeViewer, 'thao tac bi chan KHONG duoc de ra dong audit rac');
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM period_locks').get().n, 0, 'viewer khong khoa duoc ky bao cao');

// Cổng quyền chạy TRƯỚC cổng validate: input sai định dạng + không có
// quyền phải trả 'forbidden', không phải 'invalid-period' (không tiết lộ
// input hợp lệ hay không cho vai trò không được phép, và giữ thứ tự cổng
// nhất quán ở mọi handler).
const wrongBoth = report.lockPeriod({ data: { ym: '2026/09' } }, viewer);
assert.equal(wrongBoth.error.code, 'forbidden', 'cong quyen phai chan truoc cong validate');

// ── 2) Vai trò lạ cũng bị chặn như viewer ─────────────────────────────────
assertForbidden(entry.addPoint({ data: { testId: test.id, level: 1, date: '2026-09-02', val: 5, runId: 'r1' } }, unknown), 'vai tro la addPoint');
assertForbidden(config.saveInstrument({ data: { name: 'May la' } }, unknown), 'vai tro la saveInstrument');

// ── 3) technician: ghi được dữ liệu QC ────────────────────────────────────
const techPoint = entry.addPoint({ data: { testId: test.id, level: 1, date: '2026-09-01', val: 5, runId: 'r1' } }, tech);
assert.equal(techPoint.ok, true, 'KTV phai them duoc diem QC');
assert.equal(sigma.savePeriod({ testId: test.id, period: '2026-09', tea: 10, levels: [{ level: 1, cv: 3 }] }, tech).ok, true, 'KTV phai luu duoc ky Sigma');
assert.equal(reagent.saveMetadata({ id: comparison.id, expectedVersion: comparison.edit_version, data: { reagent: 'KTV sua ten' } }, tech).ok, true, 'KTV phai sua duoc so sanh hoa chat');
db.prepare("INSERT INTO users(id,username,name,role,active) VALUES ('u-tech','ktv','Ky thuat vien','technician',1)").run();
const techNce = nce.createNce({ data: { source: 'other', description: 'Hồ sơ đào tạo thiếu chữ ký', correction: 'Bổ sung hồ sơ đào tạo', holdResults: false, detectedAt: '2026-09-01', ownerUserId: 'u-tech' } }, tech);
assert.equal(techNce.ok, true, 'KTV phai lap duoc ho so NCE');

// ── 4) technician: KHÔNG đụng được cấu hình/khoá kỳ/xoá/cài đặt/nhật ký ──
assertForbidden(config.saveInstrument({ data: { name: 'May cua KTV' } }, tech), 'KTV saveInstrument');
assertForbidden(config.saveTest({ data: { name: 'Test cua KTV', instrumentId: instrument.id } }, tech), 'KTV saveTest');
assertForbidden(config.saveTestLevel({ testId: test.id, data: { level: 1, mean: 5, sd: 0.2 } }, tech), 'KTV saveTestLevel');
// Hành động luật quyết định lần chạy nào bị loại: cùng mức admin với phạm vi
// luật (đánh giá tổng thể 2026-10-31, N1). Trước đó KTV đổi được qua LAN.
assertForbidden(westgard.saveRuleAction(test.id, '1-2s', 'alert', tech), 'KTV saveRuleAction');
assertForbidden(config.saveTeaRef({ data: { test: 'Glucose', value: 10, source: 'clia', reference: 'CLIA 2024', reason: 'Ly do du dai de qua gate', effective: '2026-01-01', prepared: 'A', approved: 'B', approvedDate: '2026-01-01' } }, tech), 'KTV saveTeaRef');
assertForbidden(report.lockPeriod({ data: { ym: '2026-09' } }, tech), 'KTV lockPeriod');
assertForbidden(reagent.removeComparison({ id: comparison.id }, tech), 'KTV removeReagentComparison');
assertForbidden(reagent.reviewZones({ id: comparison.id }, tech), 'KTV reviewReagentZones');
assertForbidden(settings.saveLabProfile({ data: { name: 'Khoa cua KTV' } }, tech), 'KTV saveLabProfile');
assertForbidden(audit.archive({ data: { months: 12 } }, tech), 'KTV archiveActivity');
// Luật Westgard CHUNG là cấu hình của cả phòng: chỉ quản trị viên (người dùng
// chốt 2026-09-26); luật riêng từng xét nghiệm ở mục 3 thì KTV vẫn sửa được.
assertForbidden(setRule(westgard, '1-2s', false, tech), 'KTV saveRuleSetting');
assertForbidden(resetRules(westgard, tech), 'KTV resetRuleSettings');
assert.equal(westgard.listRuleSettings().rules.find((rule) => rule.id === '1-2s').on, true, 'KTV bị chặn thì luật chung không đổi');

// ── 5) admin: làm được cả 2 nhóm ──────────────────────────────────────────
assert.equal(config.saveTestLevel({ testId: test.id, data: { level: 1, mean: 5, sd: 0.2, qcLotId: operational.lotIds[0] } }, admin).ok, true, 'admin phai luu duoc Mean/SD');
assert.equal(confirmLock(report, { ym: '2026-10' }, admin).ok, true, 'admin phai khoa duoc ky bao cao');
assert.equal(setRule(westgard, '1-2s', false, admin).ok, true, 'admin phai tat duoc luat chung');
assert.equal(resetRules(westgard, admin).ok, true, 'admin phai khoi phuc duoc luat chung');
assert.equal(settings.saveLabProfile({ data: { name: 'Khoa Xet nghiem' } }, admin).ok, true, 'admin phai luu duoc ho so PXN');
assert.equal(entry.addPoint({ data: { testId: test.id, level: 1, date: '2026-09-03', val: 5.1, runId: 'r1' } }, admin).ok, true, 'admin phai them duoc diem QC');

// ── 5b) Xuất bản sao lưu: CHỈ admin — bản backup chứa cả chuỗi mật khẩu PBKDF2
// của mọi người dùng, không phải dữ liệu ai cũng được tải về.
const backupDir = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'qclab-role-'));
const backupFile = require('node:path').join(backupDir, 'backup.sqlite');
const backup = require('../../app-dist/main/ipc/backup-handlers.js').createBackupHandlers(db, backupDir);
assertForbidden(backup.exportBackupTo(backupFile, viewer), 'viewer exportBackup');
assertForbidden(backup.exportBackupTo(backupFile, tech), 'KTV exportBackup');
assert.equal(backup.exportBackupTo(backupFile, admin).ok, true, 'admin phai xuat duoc backup');

// ── 6) Đọc KHÔNG bị chặn: chỉ-xem vẫn xem được dữ liệu QC ────────────────
// Cố ý: 6 trang (Tổng quan/Nhập QC/Westgard/Sigma/Hoá chất/Báo cáo) mở cho
// mọi vai trò — chặn ghi, không chặn đọc.
assert.ok(entry.queryPoints(test.id, 1).length > 0, 'doc diem QC khong bi chan');
assert.ok(report.queryReport({ testId: test.id }).length > 0, 'doc bao cao khong bi chan');
assert.ok(westgard.listTestSummaries().length > 0, 'doc tong quan Westgard khong bi chan');

// ── 7) Ngoai le cua muc 6: ĐỌC nhat ky hoat dong la ADMIN-ONLY ───────────
const beforeAuditRead = activityCount();
for (const [role, who] of [['viewer', viewer], ['KTV', tech], ['vai tro la', unknown]]) {
  assertForbidden(audit.query({}, who), role + ' queryActivity');
  assertForbidden(audit.previewArchive({ data: { months: 12 } }, who), role + ' previewArchiveActivity');
  assertForbidden(audit.exportCsv({}, who), role + ' exportActivityCsv');
  assertForbidden(audit.verifyChainNow(who), role + ' verifyActivityChainNow');
}
assert.equal(activityCount(), beforeAuditRead, 'doc nhat ky bi chan KHONG duoc de ra dong audit rac');

const adminRead = audit.query({}, admin);
assert.equal(adminRead.ok, true, 'admin phai doc duoc nhat ky');
assert.ok(adminRead.data.rows.length > 0, 'admin phai thay duoc cac dong da ghi o tren');
const adminCsv = audit.exportCsv({}, admin);
assert.equal(adminCsv.ok, true, 'admin phai xuat duoc CSV nhat ky');
assert.ok(adminCsv.data.startsWith('Seq,Thời gian,Người dùng'), 'CSV phai co header audit day du');
const adminVerify = audit.verifyChainNow(admin);
assert.equal(adminVerify.ok, true, 'admin phai kiem duoc chuoi hash');
assert.equal(adminVerify.data.ok, true, 'chuoi hash phai con nguyen ven');

console.log('app role-gating end-to-end tests passed');


