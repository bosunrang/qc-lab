import type { ReagentReview, ReagentScope, ReagentZoneReview } from '../../shared/qc-api';
import { isoLocalDate } from '../domain/local-date';
import type { Db } from '../db/sqlite-like';
import { lotKey } from '../domain/lot-code';
import { cleanId, cleanText, uid } from '../domain/text-utils';
import {
  reagentCloseIssue, reagentLotIssue, reagentScopeText, reagentZonePending, reagentZoneText, validateReagentMetadata, prepareReagentRows, DEFAULT_REAGENT_NAME, cleanQuickValueType, addQuickValue, DEFAULT_SAMPLE_TYPES,
  type ReagentMetadataInput, type QuickValueType,
} from '../domain/reagent-validation';
import { calculateReagentComparison, reagentFiniteCell, RC_MIN_PAIRS, type ReagentComparisonResult } from '../domain/reagent-stats';
import { nowIso, type IpcResult } from './shared';
import { sha256Hex } from '../domain/sha256';
import { checkEditVersion, writeCommand, type WriteSteps, type WriteTx } from './write-command';
import { checkInventoryLot } from './reagent-lot-access';

export interface ReagentComparisonRow {
  inventory_lot_id: string;
  id: string; reagent: string; lot_old: string; lot_new: string; date: string; operator: string;
  sample_type: string; unit: string; bias_target: number | null; alpha: number | null;
  coverage_confirmed: 0 | 1; extra_json: string; rows_json: string;
}

export interface ReagentComparisonView extends ReagentComparisonRow {
  scope: ReagentScope[];
  review: ReagentReview | null;
  zone_review: ReagentZoneReview | null;
  edit_version: string;
  rows: [string, string][];
  result: ReagentComparisonResult;
}

function objectInput(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

// Dùng phần mở rộng có sẵn để bản sao lưu và dữ liệu cũ giữ nguyên cấu trúc.
function extra(row: Pick<ReagentComparisonRow, 'extra_json'>) {
  try {
    const data = JSON.parse(row.extra_json);
    if (data && typeof data === 'object' && !Array.isArray(data)) return objectInput(data);
  } catch { /* Không ghi đè phần mở rộng cũ nếu không đọc được. */ }
  return null;
}
export function reviewOf(row: Pick<ReagentComparisonRow, 'extra_json'>): ReagentReview | null {
  const review = extra(row)?.reagentReview as ReagentReview | undefined;
  return review?.state === 'closed' || review?.state === 'cancelled' ? review : null;
}
function scopeOf(row: Pick<ReagentComparisonRow, 'extra_json'>): ReagentScope[] {
  const scope = extra(row)?.testScope;
  return Array.isArray(scope) ? scope.filter((item): item is ReagentScope =>
    ['id', 'name', 'instrument_id', 'instrument_name'].every(key => typeof objectInput(item)[key] === 'string')) : [];
}
const locked = { ok: false, error: { code: 'locked', message: 'Hồ sơ đã chốt hoặc đã huỷ, chỉ được xem lại.' } } as const;

function comparisonVersion(row: ReagentComparisonRow) {
  return sha256Hex(JSON.stringify([row.id, row.reagent, row.lot_old, row.lot_new, row.date, row.operator,
    row.sample_type, row.unit, row.bias_target, row.alpha, row.coverage_confirmed, row.rows_json, row.extra_json, row.inventory_lot_id]));
}

// Từ bản hiện tại có thể lần ngược từng thay đổi theo thứ tự nhật ký.
// Giữ nguyên cả chuỗi số (kể cả số 0 cuối) và phân biệt cặp trống với cặp bị bỏ.
function revisionDetail(before: ReagentComparisonRow, after: ReagentComparisonRow): string {
  const changes: string[] = [];
  const fields = [
    ['reagent', 'Hoá chất'], ['lot_old', 'Lô cũ'], ['lot_new', 'Lô mới'],
    ['inventory_lot_id', 'Mã lô kho'], ['date', 'Ngày'], ['operator', 'Người thực hiện'],
    ['sample_type', 'Loại mẫu'], ['unit', 'Đơn vị'], ['bias_target', 'Ngưỡng Bias'],
    ['alpha', 'Mức ý nghĩa'], ['coverage_confirmed', 'Xác nhận độ bao phủ'],
  ] as const;
  for (const [key, label] of fields) {
    if (before[key] !== after[key]) changes.push(label + ' ' + JSON.stringify(before[key]) + ' → ' + JSON.stringify(after[key]));
  }
  const scopes = [before, after].map(row => JSON.stringify(scopeOf(row)));
  if (scopes[0] !== scopes[1]) changes.push('Xét nghiệm áp dụng ' + scopes[0] + ' → ' + scopes[1]);
  if (before.rows_json !== after.rows_json) {
    const read = (value: string): unknown[] | null => {
      try {
        const rows: unknown = JSON.parse(value);
        return Array.isArray(rows) ? rows : null;
      } catch { return null; }
    };
    const a = read(before.rows_json), b = read(after.rows_json);
    if (!a || !b) changes.push('Bảng gốc ' + JSON.stringify(before.rows_json) + ' → ' + after.rows_json);
    else {
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const x = JSON.stringify(a[i]), y = JSON.stringify(b[i]);
        if (x !== y) changes.push('Cặp ' + (i + 1) + ' (cũ, mới) ' + (x ?? 'null') + ' → ' + (y ?? 'null'));
      }
    }
  }
  return ['Hồ sơ ' + before.id, 'Lô ' + after.lot_old + ' → ' + after.lot_new,
    ...changes, 'Phiên bản ' + comparisonVersion(before) + ' → ' + comparisonVersion(after)].join(' · ');
}

function toView(row: ReagentComparisonRow): ReagentComparisonView {
  let rawRows: unknown = null;
  try { rawRows = JSON.parse(row.rows_json); } catch { /* chuẩn hoá thành dòng trống phía dưới */ }
  // SQLite có thể chứa dữ liệu cũ/khôi phục không đúng cấu trúc. Luôn đi qua
  // cùng chuẩn hoá với saveRows để một bản ghi lỗi không làm hỏng cả trang.
  const rows = prepareReagentRows(rawRows);
  const confirmed = row.coverage_confirmed === 1 && !reagentLotIssue(row.lot_old, row.lot_new);
  const result = calculateReagentComparison({
    rows,
    test: { biasTarget: row.bias_target ?? 6, alpha: row.alpha ?? 0.05, coverageConfirmed: confirmed },
  }, RC_MIN_PAIRS);
  return { ...row, scope: scopeOf(row), review: reviewOf(row),
    zone_review: (extra(row)?.zoneReview as ReagentZoneReview | undefined) ?? null, coverage_confirmed: confirmed ? 1 : 0, edit_version: comparisonVersion(row), rows, result };
}

/** Cùng thứ tự với danh sách hồ sơ. Bỏ qua bản huỷ, không quay lại dùng kết quả cũ khi đang đánh giá lại. */
export function latestLotComparison(db: Db, lotId: string) {
  const rows = db.prepare('SELECT * FROM reagent_tests WHERE inventory_lot_id=? ORDER BY rowid DESC').all(lotId) as unknown as ReagentComparisonRow[];
  const current = rows.find(row => reviewOf(row)?.state !== 'cancelled');
  return current && toView(current);
}

/** Chuyển hồ sơ đang nhập theo lô kho vừa sửa số lô. Hồ sơ đã chốt hoặc đã
 * huỷ giữ nguyên nội dung đã ký. */
export function moveOpenComparisons(db: Db, tx: WriteTx, fromLotId: string, toLotId: string, code: string, ids?: readonly string[]) {
  const read = (sql: string, id: string) => db.prepare('SELECT * FROM reagent_tests WHERE ' + sql).all(id) as unknown as ReagentComparisonRow[];
  const rows = read('inventory_lot_id=?', fromLotId)
    .filter(row => !reviewOf(row) && (ids ? ids.includes(row.id) : row.lot_new !== code));
  for (const row of rows) {
    const coverage = lotKey(row.lot_new) === lotKey(code) ? row.coverage_confirmed : 0;
    db.prepare('UPDATE reagent_tests SET inventory_lot_id=?,lot_new=?,coverage_confirmed=? WHERE id=?').run(toLotId, code, coverage, row.id);
    tx.audit('Sửa thông tin so sánh hoá chất', `Cập nhật "${row.reagent}" theo số lô sửa trong kho · ${revisionDetail(row, read('id=?', row.id)[0])}`, row.reagent);
  }
  if (rows.length) tx.changed(['reagent_tests']);
}

export function createReagentHandlers(db: Db) {
  /** Đọc máy và tên từ danh mục hiện hành. `null`: có xét nghiệm không còn tồn tại. */
  function readScope(testIds: readonly string[]): ReagentScope[] | null {
    const find = db.prepare(`SELECT t.id, COALESCE(NULLIF(t.display_name,''),t.name) AS name, t.instrument_id, i.name AS instrument_name
      FROM tests t JOIN instruments i ON i.id=t.instrument_id WHERE t.id=?`);
    const scope = testIds.map(id => find.get(id) as ReagentScope | undefined);
    return scope.every((item): item is ReagentScope => !!item) ? scope : null;
  }

  /** Phạm vi gửi lên. Trường vắng mặt giữ phạm vi đã lưu. Xét nghiệm đã chọn
   * trước giữ nguyên tên lúc chọn, để sửa phần khác không đổi hồ sơ; chỉ khi nó
   * đã chuyển máy thì lấy lại theo danh mục, đúng máy người dùng đang thấy. */
  function inputScope(value: unknown, saved: readonly ReagentScope[]): ReagentScope[] | null {
    if (value === undefined) return [...saved];
    if (!Array.isArray(value) || value.some(id => typeof id !== 'string' || !id || cleanId(id) !== id)) return null;
    const ids = [...new Set(value as string[])].sort();
    const kept = new Map(saved.map(item => {
      const now = readScope([item.id])?.[0];
      return [item.id, now && now.instrument_id !== item.instrument_id ? now : item];
    }));
    const added = readScope(ids.filter(id => !kept.has(id)));
    if (!added) return null;
    for (const item of added) kept.set(item.id, item);
    return ids.map(id => kept.get(id)!);
  }
  const invalidScope = { ok: false, error: { code: 'invalid-scope', message: 'Có xét nghiệm áp dụng không còn trong danh mục. Hãy chọn lại.' } } as const;

  /** Chỉ đọc. Dòng so sánh trống cho CSDL mới do `seedInitialRows()` tạo. */
  function listComparisons(): ReagentComparisonView[] {
    const rows = db.prepare('SELECT * FROM reagent_tests ORDER BY rowid DESC').all() as unknown as ReagentComparisonRow[];
    return rows.map(toView);
  }

  const createComparison = writeCommand(db, 'createComparison', 'write', (w, input: unknown): IpcResult<ReagentComparisonView> => {
    const id = cleanId(uid());
    const data = objectInput(objectInput(input).data);
    const validated = validateReagentMetadata({ ...data, reagent: data.reagent ?? data.name ?? DEFAULT_REAGENT_NAME, coverageConfirmed: false });
    if (!validated.ok) return validated;
    const { reagent: name, unit, lotOld, lotNew, date, operator, sampleType, biasTarget, alpha } = validated.data;
    const lotId = data.inventoryLotId ?? '';
    if (typeof lotId !== 'string') return { ok: false, error: { code: 'invalid-lot', message: 'Mã lô không hợp lệ.' } };
    const issue = lotId && checkInventoryLot(db, w.actor, lotId, lotNew);
    if (issue) return { ok: false, error: { code: 'invalid-lot', message: issue } };
    const scope = inputScope(data.testIds, []);
    if (!scope) return invalidScope;
    w.commit((tx) => {
      db.prepare(`INSERT INTO reagent_tests(id,reagent,lot_old,lot_new,date,operator,sample_type,unit,bias_target,alpha,coverage_confirmed,rows_json,inventory_lot_id,extra_json)
        VALUES (?,?,?,?,?,?,?,?,?,?,0,?,?,?)`)
        .run(id, name, lotOld, lotNew, date, operator, sampleType, unit, biasTarget, alpha, JSON.stringify(prepareReagentRows(null)), lotId,
          JSON.stringify(scope.length ? { testScope: scope } : {}));
      tx.audit('Tạo phép so sánh hoá chất', `Tạo "${name}" · Hồ sơ ${id}` + (lotId ? ` · Lô ${lotNew} · Kho ${lotId}` : '') + (scope.length ? ' · Áp dụng: ' + reagentScopeText(scope) : ''), name);
      tx.changed(['reagent_tests']);
    });
    return { ok: true, data: toView(db.prepare('SELECT * FROM reagent_tests WHERE id=?').get(id) as unknown as ReagentComparisonRow) };
  });

  function readComparison(id: string) {
    return db.prepare('SELECT * FROM reagent_tests WHERE id=?').get(id) as ReagentComparisonRow;
  }

  function checkComparison(id: string, expected: unknown) {
    const latest = db.prepare('SELECT * FROM reagent_tests WHERE id=?').get(id) as ReagentComparisonRow | undefined;
    checkEditVersion(expected, latest && comparisonVersion(latest));
  }

  const saveMetadata = writeCommand(db, 'saveMetadata', 'write', (w, input: unknown): IpcResult<ReagentComparisonView> => {
    const payload = objectInput(input);
    const id = cleanId(payload.id);
    const existing = db.prepare('SELECT * FROM reagent_tests WHERE id=?').get(id) as ReagentComparisonRow | undefined;
    if (!existing) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy phép so sánh.' } };
    if (reviewOf(existing)) return locked;
    const validation = validateReagentMetadata(objectInput(payload.data) as ReagentMetadataInput, {
      reagent: existing.reagent, lotOld: existing.lot_old, lotNew: existing.lot_new, date: existing.date,
      operator: existing.operator, sampleType: existing.sample_type, unit: existing.unit,
      biasTarget: existing.bias_target ?? 6, alpha: existing.alpha ?? 0.05,
      coverageConfirmed: existing.coverage_confirmed === 1,
    });
    if (!validation.ok) return validation;
    const meta = validation.data;
    const lotId = objectInput(payload.data).inventoryLotId ?? existing.inventory_lot_id;
    if (typeof lotId !== 'string' || (existing.inventory_lot_id && (lotId !== existing.inventory_lot_id || meta.lotNew !== existing.lot_new))) {
      return { ok: false, error: { code: 'invalid-lot', message: 'Không thể đổi lô kho của hồ sơ đã liên kết. Hãy lập hồ sơ mới.' } };
    }
    const linking = lotId !== existing.inventory_lot_id;
    if (linking && existing.lot_new && lotKey(existing.lot_new) !== lotKey(meta.lotNew)) {
      return { ok: false, error: { code: 'invalid-lot', message: 'Lô kho phải khớp số lô mới đã nhập. Hãy lập hồ sơ riêng cho lô khác.' } };
    }
    const stockIssue = linking && checkInventoryLot(db, w.actor, lotId, meta.lotNew);
    if (stockIssue) return { ok: false, error: { code: 'invalid-lot', message: stockIssue } };
    const scope = inputScope(objectInput(payload.data).testIds, scopeOf(existing));
    if (!scope) return invalidScope;
    const testsChanged = JSON.stringify(scope) !== JSON.stringify(scopeOf(existing));
    const data = extra(existing);
    if (testsChanged && !data) return { ok: false, error: { code: 'invalid-data', message: 'Không đọc được thông tin mở rộng của hồ sơ.' } };
    const extraJson = testsChanged ? JSON.stringify({ ...data, testScope: scope }) : existing.extra_json;
    const scopeChanged = testsChanged || meta.reagent !== existing.reagent || meta.lotOld !== existing.lot_old || meta.lotNew !== existing.lot_new
      || meta.sampleType !== existing.sample_type || meta.unit !== existing.unit;
    const issue = reagentLotIssue(meta.lotOld, meta.lotNew);
    if (issue && objectInput(payload.data).coverageConfirmed === true) {
      checkEditVersion(payload.expectedVersion, comparisonVersion(existing));
      return { ok: false, error: { code: 'invalid-comparison-lots', message: issue } };
    }
    if (linking || scopeChanged || issue) meta.coverageConfirmed = false;
    const unchanged = !linking && !testsChanged && meta.reagent === existing.reagent && meta.lotOld === existing.lot_old && meta.lotNew === existing.lot_new
      && meta.date === existing.date && meta.operator === existing.operator && meta.sampleType === existing.sample_type
      && meta.unit === existing.unit && meta.biasTarget === (existing.bias_target ?? 6) && meta.alpha === (existing.alpha ?? 0.05)
      && meta.coverageConfirmed === !!existing.coverage_confirmed;
    if (unchanged && payload.expectedVersion === comparisonVersion(existing)) return w.noChange(toView(existing));
    w.commit((tx) => {
      checkComparison(id, payload.expectedVersion);
      db.prepare(`UPDATE reagent_tests SET reagent=?,lot_old=?,lot_new=?,date=?,operator=?,sample_type=?,unit=?,bias_target=?,alpha=?,coverage_confirmed=?,inventory_lot_id=?,extra_json=? WHERE id=?`)
        .run(meta.reagent, meta.lotOld, meta.lotNew, meta.date, meta.operator, meta.sampleType, meta.unit, meta.biasTarget, meta.alpha, meta.coverageConfirmed ? 1 : 0, lotId, extraJson, id);
      if (linking) tx.audit('Liên kết lô kho', `Lô ${meta.lotNew} · Kho ${lotId} · Hồ sơ ${id}`, meta.reagent);
      tx.audit('Sửa thông tin so sánh hoá chất', `Cập nhật "${meta.reagent}"${existing.coverage_confirmed !== Number(meta.coverageConfirmed) ? (meta.coverageConfirmed ? ` · Xác nhận độ bao phủ mẫu cho lô ${meta.lotOld || "—"}/${meta.lotNew || "—"} · Phiên bản ${comparisonVersion(existing)}` : " · Bỏ xác nhận độ bao phủ mẫu") : ""} · ${revisionDetail(existing, readComparison(id))}`, meta.reagent);
      tx.changed(['reagent_tests']);
    });
    return { ok: true, data: toView(db.prepare('SELECT * FROM reagent_tests WHERE id=?').get(id) as unknown as ReagentComparisonRow) };
  });

  const saveRows = writeCommand(db, 'saveRows', 'write', (w, input: unknown): IpcResult<ReagentComparisonView> => {
    const payload = objectInput(input);
    const id = cleanId(payload.id);
    const existing = db.prepare('SELECT * FROM reagent_tests WHERE id=?').get(id) as ReagentComparisonRow | undefined;
    if (!existing) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy phép so sánh.' } };
    if (reviewOf(existing)) return locked;
    // Chỉ khôi phục dữ liệu cũ khi đọc. Gói ghi sai không được thay cả bảng bằng năm dòng trắng.
    if (!Array.isArray(payload.rows) || !payload.rows.length || payload.rows.some(row => !Array.isArray(row) || row.length !== 2
      || row.some(value => typeof value !== 'string' || (value !== '' && reagentFiniteCell(value) === null)))) {
      return { ok: false, error: { code: 'invalid-rows', message: 'Mỗi mẫu cần hai ô kết quả dạng số hoặc để trống.' } };
    }
    const rows = prepareReagentRows(payload.rows);
    const rowsJson = JSON.stringify(rows);
    if (rowsJson === existing.rows_json && payload.expectedVersion === comparisonVersion(existing)) return w.noChange(toView(existing));
    w.commit((tx) => {
      checkComparison(id, payload.expectedVersion);
      db.prepare('UPDATE reagent_tests SET rows_json=?,coverage_confirmed=0 WHERE id=?').run(rowsJson, id);
      tx.audit('Sửa dữ liệu so sánh hoá chất', `Cập nhật số liệu "${existing.reagent}"${existing.coverage_confirmed ? " · Bỏ xác nhận độ bao phủ mẫu" : ""} · ${revisionDetail(existing, readComparison(id))}`, existing.reagent);
      tx.changed(['reagent_tests']);
    });
    return { ok: true, data: toView(db.prepare('SELECT * FROM reagent_tests WHERE id=?').get(id) as unknown as ReagentComparisonRow) };
  });

  function finish(w: WriteSteps, input: unknown, state: ReagentReview['state']): IpcResult<ReagentComparisonView> {
    const payload = objectInput(input), id = cleanId(payload.id);
    const row = db.prepare('SELECT * FROM reagent_tests WHERE id=?').get(id) as ReagentComparisonRow | undefined;
    if (!row) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy phép so sánh.' } };
    checkEditVersion(payload.expectedVersion, comparisonVersion(row));
    if (reviewOf(row)) return locked;
    const data = extra(row);
    if (!data) return { ok: false, error: { code: 'invalid-data', message: 'Không đọc được thông tin mở rộng của hồ sơ.' } };
    const reason = state === 'cancelled' && typeof payload.reason === 'string' ? cleanText(payload.reason, 1000).trim() : '';
    const view = toView(row);
    if (state === 'closed' && view.scope.length) {
      // Chốt theo đúng máy đã xác nhận. Xét nghiệm đã chuyển máy thì phải chọn lại.
      const current = readScope(view.scope.map(item => item.id));
      if (!current || current.some((item, i) => item.instrument_id !== view.scope[i].instrument_id)) {
        return { ok: false, error: { code: 'incomplete', message: 'Xét nghiệm áp dụng đã chuyển máy hoặc không còn trong danh mục. Hãy chọn lại.' } };
      }
      view.scope = data.testScope = current;
    }
    const issue = state === 'closed' ? reagentCloseIssue(view, isoLocalDate()) : !reason ? 'Cần nhập lý do huỷ hồ sơ.' : '';
    if (issue) return { ok: false, error: { code: 'incomplete', message: issue } };
    const review: ReagentReview = { state, at: nowIso(), by: w.actor.name, user_id: w.actor.userId, reason };
    const extra_json = JSON.stringify({ ...data, reagentReview: review });
    w.commit(tx => {
      checkComparison(id, payload.expectedVersion);
      db.prepare('UPDATE reagent_tests SET extra_json=? WHERE id=?').run(extra_json, id);
      tx.audit(state === 'closed' ? 'Chốt so sánh hoá chất' : 'Huỷ so sánh hoá chất',
        [row.reagent, row.lot_old + ' → ' + row.lot_new, row.date, id, reason || (view.result?.passScreen ? 'Đạt sàng lọc' : 'Không đạt sàng lọc'),
          state === 'closed' && view.result?.needsReview ? 'Cần xem xét Bias theo vùng: ' + reagentZoneText(view.result) : '',
          state === 'closed' && view.scope.length ? 'Áp dụng: ' + reagentScopeText(view.scope) : ''].filter(Boolean).join(' · '), row.reagent);
      tx.changed(['reagent_tests']);
    });
    return { ok: true, data: { ...view, review, extra_json, edit_version: comparisonVersion({ ...row, extra_json }) } };
  }
  const closeComparison = writeCommand(db, 'closeComparison', 'write', (w, input: unknown) => finish(w, input, 'closed'));
  // Giữ kênh quản trị cũ, không còn xoá vật lý hồ sơ.
  const removeComparison = writeCommand(db, 'removeComparison', 'admin', (w, input: unknown) => finish(w, input, 'cancelled'));

  /** Hồ sơ đã chốt không sửa được số liệu, nên quyết định luôn gắn đúng dữ liệu đã xem. */
  const reviewZones = writeCommand(db, 'reviewZones', 'admin', (w, input: unknown): IpcResult<ReagentComparisonView> => {
    const payload = objectInput(input), id = cleanId(payload.id);
    const row = db.prepare('SELECT * FROM reagent_tests WHERE id=?').get(id) as ReagentComparisonRow | undefined;
    if (!row) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy phép so sánh.' } };
    checkEditVersion(payload.expectedVersion, comparisonVersion(row));
    const view = toView(row);
    if (view.review?.state !== 'closed' || !view.result || !reagentZonePending(view)) {
      return { ok: false, error: { code: 'invalid-review', message: 'Chỉ xem xét hồ sơ đã chốt, đạt sàng lọc và còn vùng nồng độ chưa đạt.' } };
    }
    const reason = cleanText(payload.reason, 1000).trim();
    if (reason.length < 5) return { ok: false, error: { code: 'incomplete', message: 'Nhập lý do từ 5 ký tự.' } };
    const basis = `Ngưỡng ${view.result.biasT}%. ${reagentZoneText(view.result)}`;
    const zoneReview: ReagentZoneReview = { at: nowIso(), by: w.actor.name, user_id: w.actor.userId, reason, basis };
    w.commit(tx => {
      checkComparison(id, payload.expectedVersion);
      db.prepare('UPDATE reagent_tests SET extra_json=? WHERE id=?').run(JSON.stringify({ ...extra(row), zoneReview }), id);
      tx.audit('Xem xét Bias theo vùng nồng độ', [row.reagent, row.lot_old + ' → ' + row.lot_new, id, 'Đồng ý dùng làm căn cứ đổi lô', reason, basis].join(' · '), row.reagent);
      tx.changed(['reagent_tests']);
    });
    return { ok: true, data: toView(readComparison(id)) };
  });

  /** "Chọn nhanh" người thực hiện/loại mẫu — 1 danh sách CHUNG cho toàn app
   * (không gắn theo phép so sánh), lưu ở `app_meta` cùng cơ chế key/value đã
   * dùng cho `activityAnchor`/cấu hình LIS (schema không có bảng riêng cho
   * việc này, và bản thân đây chỉ là gợi ý nhập liệu, không phải dữ liệu QC).
   * Loại mẫu luôn có sẵn 3 giá trị mặc định (`prepareReagentMetadata()` cũng
   * fallback về đúng giá trị đầu — "Mẫu bệnh nhân" — khi bỏ trống). */
  function metaKey(type: QuickValueType): string { return `reagent_quick_${type}`; }
  function quickTypeLabel(type: QuickValueType): string { return type === 'sampleType' ? 'Loại mẫu' : 'Người thực hiện'; }
  function readQuickList(type: QuickValueType): string[] {
    const row = db.prepare('SELECT value FROM app_meta WHERE key=?').get(metaKey(type)) as { value: string } | undefined;
    if (!row) return type === 'sampleType' ? [...DEFAULT_SAMPLE_TYPES] : [];
    try { const parsed = JSON.parse(row.value); return Array.isArray(parsed) ? parsed.map(String) : []; } catch { return []; }
  }
  function writeQuickList(type: QuickValueType, items: readonly string[]): void {
    db.prepare('INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(metaKey(type), JSON.stringify(items));
  }

  function listQuickValues(input: unknown): IpcResult<string[]> {
    const type = cleanQuickValueType(objectInput(input).type);
    if (!type) return { ok: false, error: { code: 'invalid-type', message: 'Loại giá trị chọn nhanh không hợp lệ.' } };
    return { ok: true, data: readQuickList(type) };
  }

  const addQuickListValue = writeCommand(db, 'addQuickListValue', 'write', (w, input: unknown): IpcResult<{ items: string[]; value: string }> => {
    const payload = objectInput(input);
    const type = cleanQuickValueType(payload.type);
    if (!type) return { ok: false, error: { code: 'invalid-type', message: 'Loại giá trị chọn nhanh không hợp lệ.' } };
    const result = addQuickValue(readQuickList(type), payload.value);
    if ('error' in result) return { ok: false, error: { code: result.error, message: 'Nhập giá trị cần thêm.' } };
    // Giá trị đã có sẵn trong danh sách: không ghi, không nhật ký.
    if (!result.added) return w.noChange({ items: result.items, value: result.value });
    w.commit((tx) => {
      writeQuickList(type, result.items);
      tx.audit('Thêm giá trị chọn nhanh', `${quickTypeLabel(type)}: "${result.value}"`, '');
      tx.changed(['app_meta']);
    });
    return { ok: true, data: { items: result.items, value: result.value } };
  });

  const removeQuickListValue = writeCommand(db, 'removeQuickListValue', 'write', (w, input: unknown): IpcResult<{ items: string[] }> => {
    const payload = objectInput(input);
    const type = cleanQuickValueType(payload.type);
    if (!type) return { ok: false, error: { code: 'invalid-type', message: 'Loại giá trị chọn nhanh không hợp lệ.' } };
    const items = readQuickList(type);
    const index = Number(payload.index);
    if (!Number.isInteger(index) || index < 0 || index >= items.length) return { ok: false, error: { code: 'invalid-index', message: 'Không tìm thấy giá trị cần xoá.' } };
    if (payload.value !== items[index]) return { ok: false, error: { code: 'stale', message: 'Danh sách đã thay đổi. Hãy mở lại và chọn đúng giá trị cần xoá.' } };
    const [removed] = items.splice(index, 1);
    w.commit((tx) => {
      writeQuickList(type, items);
      tx.audit('Xoá giá trị chọn nhanh', `${quickTypeLabel(type)}: "${removed}"`, '');
      tx.changed(['app_meta']);
    });
    return { ok: true, data: { items } };
  });

  // Hồ sơ lưu tên người thực hiện. Chỉ đọc tên hiển thị, không trả thông tin quản trị tài khoản.
  function listOperators(): string[] {
    const rows = db.prepare("SELECT DISTINCT COALESCE(NULLIF(TRIM(name), ''), username) AS display_name FROM users WHERE active <> 0").all();
    return rows.map(row => String(row.display_name)).sort((a, b) => a.localeCompare(b, 'vi'));
  }

  return { listComparisons, listOperators, createComparison, saveMetadata, saveRows, closeComparison, reviewZones, removeComparison, listQuickValues, addQuickListValue, removeQuickListValue };
}

export type ReagentHandlers = ReturnType<typeof createReagentHandlers>;


