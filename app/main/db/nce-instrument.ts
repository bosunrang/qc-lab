// Sự cố thiết bị có thể liên quan nhiều xét nghiệm. Bằng chứng xác minh
// từng xét nghiệm không tự tạo mốc cắt chuỗi Westgard cho các xét nghiệm khác.
import type { Db } from './sqlite-like';
import type { NceLoaded } from './nce-repository';
import type { NceInstrumentReview, NceInstrumentScope, NceRepairLog } from '../../shared/qc-api';
import type { NceMissing, NceRunSnapshot } from '../domain/nce/types';
import { checkNceRerun, nceRunMembers, nceSignedLevels } from '../domain/nce/rerun';
import { compareRun } from '../domain/nce/format';
import { sha256Hex } from '../domain/sha256';
import { nceOperationalLevels, nceRunOutcomes, nceRunSnapshot } from './nce-evaluation';

export function instrumentScope(db: Db, primary: string | null, instrument: unknown, tests: unknown): NceInstrumentScope | null {
  if (tests !== undefined && (!Array.isArray(tests) || tests.some(id => typeof id !== 'string' || !id.trim()))) return null;
  if (instrument !== undefined && typeof instrument !== 'string') return null;
  let machine = typeof instrument === 'string' ? instrument.trim() : '';
  const ids = new Set<string>([...(primary ? [primary] : []), ...(Array.isArray(tests) ? tests : [])]);
  const selected: NceInstrumentScope['tests'] = [];
  const lookup = db.prepare("SELECT instrument_id, COALESCE(NULLIF(display_name,''),name) AS name FROM tests WHERE id=?");
  for (const id of ids) {
    const test = lookup.get(id) as { instrument_id: string; name: string } | undefined;
    if (!test || (machine && machine !== test.instrument_id)) return null;
    machine = test.instrument_id;
    selected.push({ id, name: test.name });
  }
  const name = machine && (db.prepare('SELECT name FROM instruments WHERE id=?').get(machine) as { name: string } | undefined)?.name;
  if (machine && !name) return null;
  return { instrument_id: machine, instrument_name: name || '', tests: selected };
}

/** Đã dừng/giữ kết quả vì hoá chất hoặc hiệu chuẩn thì phải biết xét nghiệm
 * nào cần QC xác minh, không dùng căn cứ miễn thay cho phạm vi còn thiếu. */
export function needsTestScope(source: string, held: unknown): boolean {
  return (source === 'reagent' || source === 'calibration') && !!held;
}

export function parseScope(json: string | null | undefined): NceInstrumentScope | null {
  try { return json ? JSON.parse(json) as NceInstrumentScope : null; } catch { return null; }
}

interface SignedEvidence { repairLog?: NceRepairLog; snapshots: NceRunSnapshot[]; reason: string; actor: string; at: string }

function previousEvidence(loaded: NceLoaded): SignedEvidence | undefined {
  for (const revision of [...loaded.revisions].reverse()) {
    const record = JSON.parse(revision.changes_json) as { instrumentEvidence?: [unknown, { snapshots: NceRunSnapshot[]; reason: string }] };
    const signed = record?.instrumentEvidence?.[1];
    if (signed) return { ...signed, actor: revision.actor_name, at: revision.at };
  }
  const release = loaded.decisions.filter(d => d.type === 'release').at(-1);
  if (!release) return;
  const data = JSON.parse(release.payload_json) as { instrumentEvidence?: NceRunSnapshot[]; repairLog?: NceRepairLog; reason: string };
  if (data?.instrumentEvidence) return { snapshots: data.instrumentEvidence, repairLog: data.repairLog, reason: data.reason, actor: release.actor_name, at: release.decided_at };
}

/** Ngày muộn nhất trong các lần QC xác minh và giờ sửa xong đã ký. */
export function verifiedOn(loaded: NceLoaded): string | undefined {
  let signed: SignedEvidence | undefined;
  try { signed = previousEvidence(loaded); } catch { /* `checkInstrument` đã báo bằng chứng hỏng. */ }
  const rerun = loaded.dossier.release?.rerun?.date;
  const snapshots = Array.isArray(signed?.snapshots) ? signed.snapshots : [];
  return [rerun, signed?.repairLog?.completed_at?.slice(0, 10), ...snapshots.map(s => s.date)].filter(d => !!d).sort().at(-1);
}

function pointBasis(snapshot: NceRunSnapshot) {
  return nceRunMembers(snapshot).filter(p => !p.voided).map(p => [p.pointId, p.level, p.lot, p.runContext, p.val, p.mean, p.sd, p.verdict, p.rules]);
}

export interface InstrumentCheck {
  view: NceInstrumentReview;
  snapshots: NceRunSnapshot[];
  missing: NceMissing[];
}

export function checkInstrument(db: Db, loaded: NceLoaded): InstrumentCheck | undefined {
  const { row } = loaded;
  const eqaQc = row.source === 'eqa' && (row.hold_results || row.cause_status === 'undetermined'
    || row.cause_category === 'eqa_technical');
  if (!['instrument', 'reagent', 'calibration'].includes(row.source) && !eqaQc) return;
  const done = row.status === 'closed' || row.status === 'cancelled';
  let scope: NceInstrumentScope | null = null;
  let signed: SignedEvidence | undefined;
  try {
    scope = row.instrument_scope_json ? JSON.parse(row.instrument_scope_json) : instrumentScope(db, row.test_id, undefined, undefined);
    signed = previousEvidence(loaded);
  } catch { scope = null; }
  const missing: NceMissing[] = [];
  if (!scope || !Array.isArray(scope.tests) || scope.tests.some(test => !test?.id || typeof test.name !== 'string')
    || (row.test_id && !scope.tests.some(t => t?.id === row.test_id)) || (signed && !Array.isArray(signed.snapshots))) {
    missing.push({ code: 'instrument-scope', message: 'Không đọc được phạm vi máy và xét nghiệm cần xác minh.' });
    signed = undefined;
    scope = { instrument_id: '', instrument_name: '', tests: [] };
  }
  if (eqaQc && !scope.tests.length && (row.cause_status === 'undetermined' || row.cause_category === 'eqa_technical')) {
    missing.push({ code: 'instrument-scope', message: 'Ngoại kiểm kỹ thuật cần gắn xét nghiệm để xác minh QC.' });
  }
  if (needsTestScope(row.source, row.hold_results) && !scope.tests.length && !missing.length) {
    missing.push({ code: 'instrument-scope', message: 'Đã dừng/giữ kết quả. Gắn xét nghiệm bị ảnh hưởng để xác minh QC.' });
  }
  const snapshots: NceRunSnapshot[] = [];
  const checks: NceInstrumentReview['checks'] = [];
  let confirmed = !!signed && (row.source !== 'instrument' || !scope.tests.length || !!signed.repairLog);
  for (const test of scope.tests) {
    const prior = signed?.snapshots.find(s => s.testId === test.id);
    let snapshot: NceRunSnapshot | undefined;
    let issue = '';
    // Duyệt lại đúng lần đã ký. Lần đo mới sau khi trả máy không thay thế
    // bằng chứng cũ, đổi cấu hình cũng không làm thay đổi mức phải xác minh.
    if (prior && !done) {
      const current = nceRunSnapshot(db, test.id, prior, [], prior);
      if (prior.date >= row.detected_at && JSON.stringify(pointBasis(current)) === JSON.stringify(pointBasis(prior))) snapshot = prior;
    }
    if (done) snapshot = prior;
    else if (!snapshot) {
      confirmed = false;
      const sameMachine = db.prepare('SELECT 1 FROM tests WHERE id=? AND instrument_id=?').get(test.id, scope.instrument_id);
      const latest = sameMachine && nceRunOutcomes(db, test.id).filter(r => r.date >= row.detected_at).sort(compareRun).at(-1);
      if (!sameMachine) issue = 'Xét nghiệm không còn gắn với máy đã ghi nhận.';
      else if (!latest) issue = 'Chưa có lần QC từ ngày phát hiện.';
      else {
        snapshot = nceRunSnapshot(db, test.id, latest);
        const check = checkNceRerun({ testId: test.id, trigger: null, repeatRejects: [], candidate: snapshot,
          requiredLevels: nceOperationalLevels(db, test.id), notBeforeDate: row.detected_at, lotChangeNote: '' });
        issue = check.problems.map(p => p.message).join(' ');
        if (!issue && (!latest.complete || latest.rejected)) issue = 'QC gần nhất chưa đủ mức hoặc bị loại.';
      }
    }
    if (issue) missing.push({ code: 'instrument-qc', message: test.name + ' · ' + issue });
    if (snapshot) snapshots.push(Object.assign({ testName: test.name }, snapshot));
    checks.push({ test_id: test.id, test_name: test.name, issue, levels: snapshot ? nceSignedLevels(snapshot) : [],
      run: snapshot ? { date: snapshot.date, runId: snapshot.runId } : null });
  }
  const fingerprint = missing.length || done ? '' : sha256Hex(JSON.stringify([scope, row.detected_at, snapshots.map(s => [s.testId, s.date, s.runId, pointBasis(s)])]));
  if (!confirmed && !done && row.status !== 'open') missing.push({ code: 'instrument-recheck',
    message: 'Cần xác nhận lại phạm vi và bằng chứng QC. Nếu đang chờ duyệt, trả hồ sơ về xử lý trước.' });
  return { snapshots, missing: done ? [] : missing, view: { scope, checks, fingerprint, confirmed, can_confirm: false,
    ...(signed && { repair_log: signed.repairLog, confirmed_by: signed.actor, confirmed_at: signed.at, reason: signed.reason }) } };
}
