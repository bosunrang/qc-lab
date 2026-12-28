// Luồng NCE protocol 4 dùng chung cho các test tích hợp (handler + SQLite).
// Người phụ trách hồ sơ phải là tài khoản có thật trong bảng `users`, nên các
// test dựng actor bằng tay phải gọi `ensureUser()` trước.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { checklistKeys } = createRequire(import.meta.url)('../../../app-dist/main/domain/nce/checklist.js');

export function must(result, step) {
  assert.equal(result?.ok, true, `${step}: ${JSON.stringify(result?.error)}`);
  return result.data;
}

/** Chèn tài khoản cho actor nếu chưa có. `username` lấy theo id để các actor
 * test trùng username (ví dụ người duyệt là bản sao của quản trị) không đụng
 * ràng buộc UNIQUE. */
export function ensureUser(db, actor, capabilities = []) {
  db.prepare("INSERT OR IGNORE INTO users(id,username,name,role,active,capabilities_json) VALUES (?,?,?,?,1,?)")
    .run(actor.userId, `u-${actor.userId}`, actor.name || actor.username || actor.userId, actor.role, JSON.stringify(capabilities));
}

/** Hồ sơ IQC từ một lần chạy bị loại. */
export function createIqcNce(nce, actor, testId, run, over = {}) {
  return must(nce.createNce({ data: {
    source: 'iqc', testId, trigger: run, description: 'QC bị loại, cần lập hồ sơ', correction: 'Dừng trả kết quả, kiểm tra máy',
    holdResults: true, detectedAt: run.date, ownerUserId: actor.userId, ...over,
  } }, actor), 'tạo NCE IQC');
}

/** Lập hồ sơ IQC cho mọi lần chạy bị loại chưa có hồ sơ — điều kiện để đổi
 * lô, dừng nhóm lô hay tắt Panel mà không làm mất việc trong hàng chờ (R03 rà
 * soát 10/11/2026). Dùng cho test mà bước đổi cấu hình không phải trọng tâm. */
export function receivePendingRejectedRuns(db, actor) {
  const require = createRequire(import.meta.url);
  const { createNceHandlers } = require('../../../app-dist/main/ipc/nce-handlers.js');
  const { nceQueueRows } = require('../../../app-dist/main/db/nce-evaluation.js');
  ensureUser(db, actor);
  const nce = createNceHandlers(db);
  // Đọc lại hàng chờ sau mỗi bước: hồ sơ vừa lập thành hồ sơ đang mở mà các
  // lần chạy sau của cùng xét nghiệm phải gắn vào (D-01).
  for (let row = nceQueueRows(db).find((r) => !r.record); row; row = nceQueueRows(db).find((r) => !r.record)) {
    const run = { date: row.date, runId: row.runId };
    if (!row.attachTo) { createIqcNce(nce, actor, row.testId, run); continue; }
    const expectedVersion = db.prepare('SELECT row_version FROM nce_records WHERE id=?').get(row.attachTo.id).row_version;
    must(nce.attachNceRun({ data: { id: row.attachTo.id, expectedVersion, run } }, actor), 'gắn lần chạy vào hồ sơ đang mở');
  }
}

export const validTechnicalAssessment = {
  controlStatus: 'controlled', classificationReason: 'Đã đối chiếu chuỗi, xác minh lỗi riêng của thao tác hút mẫu',
  errorNature: 'random', verificationMethod: 'Đối chiếu vật liệu, máy và nhật ký thao tác',
  correctiveEvidence: 'Đã vệ sinh kim hút và chạy lại đủ các mức QC',
  technicalConclusion: 'QC sau xử lý ổn định, chưa ghi nhận lệch hệ thống',
  metricMode: 'not_applicable', metricReason: 'Sai số ngẫu nhiên, không đủ nhóm dữ liệu để ước lượng Bias tin cậy',
  unit: '', tea: null, teaSource: '', stableBias: null, incidentBias: null, postCorrectionBias: null,
  sd: null, sdSource: '', observedDispersion: null, sampleCount: null,
  meanResetDecision: 'not_applicable', meanResetReason: '', meanResetEvidence: '',
};

export function recordTechnicalAssessment(nce, actor, dossier, assessment = validTechnicalAssessment) {
  return must(nce.recordNceTechnicalAssessment({ data: {
    id: dossier.record.id, expectedVersion: dossier.record.row_version, assessment,
  } }, actor), 'xác minh kỹ thuật IQC');
}

/** Ghi quyết định ảnh hưởng bệnh nhân rồi cho chạy lại bằng `rerun`. Trả hồ sơ sau cùng. */
export function releaseWith(nce, actor, dossier, rerun, extra = {}) {
  dossier = must(nce.updateNce({ data: { id: dossier.record.id, expectedVersion: dossier.record.row_version, patch: {
    checklist: Object.fromEntries(checklistKeys(dossier.record.source).map((key) => [key, { status: 'ok', note: '' }])),
    ...(dossier.record.source === 'iqc' ? {
      containmentNote: 'Đã giữ kết quả trong khoảng nghi ngờ và thông báo phụ trách ca',
      occurredNote: '08:00 phát hiện, 08:15 dừng trả kết quả, 09:00 hoàn tất xử lý',
    } : {}),
  } } }, actor), 'kiểm tra nhanh trước release');
  if (dossier.record.source === 'iqc') dossier = recordTechnicalAssessment(nce, actor, dossier);
  const impact = must(nce.recordNcePatientImpact({ data: { id: dossier.record.id, expectedVersion: dossier.record.row_version, impactScopeKey: dossier.impact_scope_key, impact: {
    outcome: 'not_reported', description: 'Đã giữ kết quả trong khoảng nghi ngờ', resultCount: 12, heldCount: 12, heldHandling: 'Chạy lại các mẫu đang giữ sau khi QC đạt',
  } } }, actor), 'ảnh hưởng bệnh nhân');
  const preview = rerun && must(nce.previewNceRelease({ data: { id: impact.record.id, rerun, lotChangeNote: extra.lotChangeNote } }), 'xem QC xác minh');
  return must(nce.releaseNce({ data: { id: impact.record.id, expectedVersion: impact.record.row_version, release: {
    // Nhiều ca chỉ dựng một mức. Main bỏ qua căn cứ này khi đã đủ mức.
    confirmInstrument: impact.instrument_review?.fingerprint, evidenceKey: preview?.evidence_key, reason: 'QC chạy lại đạt, cho hoạt động trở lại', rerun, missingLevelReason: 'SOP thử cho phép xác minh riêng mức bị loại', ...extra,
  } } }, actor), 'cho chạy lại');
}

/** Hồ sơ nguồn "hiệu chuẩn" cho chạy lại bằng một lần chạy QC xác minh (đặt mốc cắt). */
export function releaseByVerificationRun(nce, actor, testId, run) {
  const created = must(nce.createNce({ data: {
    source: 'calibration', testId, description: 'Lệch hiệu chuẩn, đã hiệu chuẩn lại', correction: 'Hiệu chuẩn lại',
    holdResults: true, detectedAt: run.date, ownerUserId: actor.userId,
  } }, actor), 'tạo NCE hiệu chuẩn');
  return releaseWith(nce, actor, created, run);
}

/** Chuẩn bị yêu cầu như giao diện sau khi mở hồ sơ và xem lần QC đã chọn.
 * Giữ nguyên khoá do ca thử cung cấp, kể cả khi thử gửi bản đã cũ. */
export function reviewedInput(nce, dossier, fields) {
  const data = { id: dossier.record.id, expectedVersion: dossier.record.row_version, ...fields };
  if (fields.impact) return { impactScopeKey: dossier.impact_scope_key, ...data };
  if (!fields.release?.rerun || fields.release.confirmEvidence) return data;
  const { rerun, lotChangeNote } = fields.release;
  const preview = nce.previewNceRelease({ data: { id: data.id, rerun, lotChangeNote } });
  return { ...data, release: { evidenceKey: preview.data?.evidence_key, ...fields.release } };
}
