import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');

const db = openDatabase(':memory:');
const config = createConfigHandlers(db);
const actor = { userId: 'u1', username: 'admin', name: 'Quản trị viên', role: 'admin', clientId: 'test-client' };
// Mốc hiệu lực theo ngày địa phương; đầu ngày ở Việt Nam, UTC vẫn là hôm trước.
const today = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const instrument = config.saveInstrument({ data: { name: 'Máy A' } }, actor).data;
const test = config.saveTest({ data: { name: 'Glucose', instrumentId: instrument.id } }, actor).data;

// 1) Mức 1 tự tạo lúc thêm xét nghiệm — CHƯA từng lưu qua Bảng Mean/SD nên
// chưa có mốc hiệu lực nào (khác hẳn xử lý cho "changed" của history).
const freshLevel = config.listTestLevels(test.id).find((l) => l.level === 1);
assert.equal(freshLevel.mean_sd_effective_from, '', 'muc tu tao chua duoc dong dau hieu luc');

// 2) Lưu Mean/SD lần đầu — phải đóng dấu ĐÚNG hôm nay.
const lot1 = config.saveLot({ data: { lotNo: 'L1', level: 1 } }, actor).data;
const saved1 = config.saveTestLevel({ testId: test.id, data: { level: 1, mean: 100, sd: 2, qcLotId: lot1.id } }, actor);
assert.equal(saved1.ok, true);
assert.equal(saved1.data.mean_sd_effective_from, today, 'luu Mean/SD lan dau phai dong dau hom nay');

// 3) Lưu lại Y HỆT số cũ (không đổi mean/sd) — vẫn phải đóng dấu lại hôm
// nay, KHÔNG chỉ khi giá trị khác (mỗi lần bấm "Lưu Mean/SD mức này" đều
// re-stamp effectiveFrom, không điều kiện gì).
const saved2 = config.saveTestLevel({ testId: test.id, data: { level: 1, mean: 100, sd: 2, qcLotId: lot1.id } }, actor);
assert.equal(saved2.ok, true);
assert.equal(saved2.data.mean_sd_effective_from, today, 'luu lai cung so cu van phai dong dau lai hom nay');
// Vì giá trị không đổi, KHÔNG được chốt thêm dòng lịch sử nào (khác hẳn
// mean_sd_effective_from — 2 cột có 2 điều kiện khác nhau).
assert.equal(JSON.parse(saved2.data.mean_sd_history_json).length, 0, 'gia tri khong doi thi khong chot lich su');

// 4) Lô đã có điểm QC: đổi sang giá trị khác — vẫn đóng dấu hôm nay, VÀ chốt giá trị cũ vào
// lịch sử (2 hành vi độc lập, không cái nào thay cái kia).
db.prepare("INSERT INTO qc_points(id,test_id,level,date,run_id,lot,val,voided) VALUES ('p',?,1,?,'1','L1',100,0)").run(test.id, today);
const saved3 = config.saveTestLevel({ testId: test.id, data: { level: 1, mean: 105, sd: 3, qcLotId: lot1.id } }, actor);
assert.equal(saved3.ok, true);
assert.equal(saved3.data.mean_sd_effective_from, today);
assert.equal(JSON.parse(saved3.data.mean_sd_history_json).some((h) => h.mean === 100 && h.sd === 2), true,
  'gia tri cu (100/2) phai duoc chot vao lich su khi doi sang gia tri moi');

console.log('app config-mean-sd-effective-from oracle tests passed');


