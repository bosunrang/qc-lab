// Sổ sự kiện máy: ghi, sửa và huỷ sự kiện. Sự kiện ghi nhầm được huỷ kèm lý
// do, không xoá, để hồ sơ còn dấu vết (ISO 15189:2022 8.4).
import type { Db } from '../db/sqlite-like';
import { dayRunIds, eventsForTest, readInstrumentEvent, readInstrumentEvents } from '../db/instrument-events';
import { isDateInLockedPeriod } from '../db/period-locks';
import { eventSummaryText, validateInstrumentEvent } from '../domain/instrument-events';
import { isoLocalDate, validLocalDate } from '../domain/local-date';
import { ymOfDate } from '../domain/period-lock-validation';
import { reagentScopeText, reagentZonePending } from '../domain/reagent-validation';
import { lotKey } from '../domain/lot-code';
import { cleanId, cleanText, uid } from '../domain/text-utils';
import type { InstrumentEventRow } from '../../shared/qc-api';
import { nowIso, type IpcResult } from './shared';
import { checkInventoryLot } from './reagent-lot-access';
import { latestLotComparison } from './reagent-handlers';
import { checkEditVersion, writeCommand } from './write-command';

const NOT_FOUND = { ok: false, error: { code: 'not-found', message: 'Không tìm thấy sự kiện.' } } as const;
const VOIDED = { ok: false, error: { code: 'voided', message: 'Sự kiện đã huỷ, chỉ được xem lại.' } } as const;

function objectInput(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function createInstrumentEventHandlers(db: Db) {
  /** Kỳ đã khoá giữ nguyên cả sự kiện, như điểm và ghi chú QC. */
  function lockedPeriod(dates: readonly string[], action: string) {
    const date = dates.find((item) => isDateInLockedPeriod(db, item));
    return date ? { ok: false, error: { code: 'period-locked', message: `Kỳ ${ymOfDate(date)} đã bị khoá, không thể ${action} sự kiện máy.` } } as const : null;
  }

  /** Có `testId`: chỉ sự kiện còn hiệu lực ảnh hưởng xét nghiệm đó, cho biểu
   * đồ, kèm các lần chạy trong ngày để đặt vạch. Không có: cả sổ, kể cả sự
   * kiện đã huỷ. */
  function listEvents(input?: unknown): InstrumentEventRow[] {
    const query = objectInput(input);
    const range = { from: validLocalDate(query.from), to: validLocalDate(query.to) };
    const testId = cleanId(query.testId);
    return testId ? eventsForTest(db, testId, range).map((event) => ({ ...event, day_runs: dayRunIds(db, testId, event.event_date) })) : readInstrumentEvents(db, { ...range, instrumentId: cleanId(query.instrumentId), includeVoided: true });
  }

  const saveEvent = writeCommand(db, 'saveInstrumentEvent', 'write', (w, input: unknown): IpcResult<InstrumentEventRow> => {
    const payload = objectInput(input);
    const id = cleanId(payload.id);
    const existing = id ? readInstrumentEvent(db, id) : undefined;
    if (id && !existing) return NOT_FOUND;
    if (existing?.voided) return VOIDED;
    const checked = validateInstrumentEvent(payload.data, isoLocalDate());
    if (!checked.ok) return checked;
    const data = checked.data;
    const raw = objectInput(payload.data);
    const lotId = raw.inventoryLotId ?? existing?.inventory_lot_id ?? '';
    const comparisonId = raw.comparisonId ?? existing?.comparison_id ?? '';
    const reason = cleanText(raw.exemptionReason ?? existing?.exemption_reason, 500).trim();
    const invalid = (message: string) => ({ ok: false, error: { code: 'invalid-comparison', message } } as const);
    if (typeof lotId !== 'string' || typeof comparisonId !== 'string'
      || (raw.exemptionReason !== undefined && typeof raw.exemptionReason !== 'string') || (!lotId && (comparisonId || reason))) {
      return invalid('Liên kết lô không hợp lệ.');
    }
    // Không gán lại hồ sơ khác cho một lần đổi lô đã ghi. Giữ nguyên căn cứ lịch sử khi sửa ghi chú.
    if (existing?.inventory_lot_id) {
      if (lotId !== existing.inventory_lot_id || comparisonId !== existing.comparison_id || reason !== existing.exemption_reason
        || data.kind !== existing.kind || data.lotNew !== existing.lot_new || data.lotOld !== existing.lot_old) {
        return invalid('Sự kiện đã liên kết với lô kho. Nếu nhầm lô, hãy huỷ và ghi sự kiện mới.');
      }
      // Danh sách rỗng là toàn máy, rộng hơn mọi danh sách xét nghiệm.
      const before = new Set(existing.tests.map(test => test.id));
      if (data.instrumentId !== existing.instrument_id
        || (before.size > 0 && (!data.testIds.length || data.testIds.some(id => !before.has(id))))) {
        return { ok: false, error: { code: 'invalid-tests', message: 'Sự kiện đã gắn căn cứ, không đổi máy hoặc mở rộng xét nghiệm. Hãy huỷ và ghi sự kiện mới.' } };
      }
      if (comparisonId && data.date !== existing.event_date) {
        const source = db.prepare('SELECT date FROM reagent_tests WHERE id=?').get(comparisonId);
        if (!source || data.date < source.date) return invalid('Kiểm tra ngày thực hiện so sánh trước khi đổi lô.');
      }
    } else if (lotId) {
      if (data.kind !== 'reagent_lot') return invalid('Chỉ liên kết kho khi đổi lô hoá chất.');
      const issue = checkInventoryLot(db, w.actor, lotId, data.lotNew, true);
      if (issue) return invalid(issue);
      const source = latestLotComparison(db, lotId);
      if (source) {
        if (source.id !== comparisonId || source.review?.state !== 'closed' || !source.result?.passScreen
          // Hồ sơ đã chốt giữ cách viết cũ khi kho sửa hoa thường của số lô.
          || source.lot_old !== data.lotOld || lotKey(source.lot_new) !== lotKey(data.lotNew) || reason) {
          return invalid('Cần hồ sơ mới nhất đã chốt, đạt sàng lọc và khớp cả hai lô. Hãy kiểm tra lại.');
        }
        if (reagentZonePending(source)) return invalid('Có vùng nồng độ chạm hoặc vượt ngưỡng Bias. Quản trị viên cần xem xét hồ sơ trước khi ghi đổi lô.');
        if (data.date < source.date) return invalid('Ngày đổi lô phải từ ngày thực hiện so sánh.');
        if (!source.scope.length) return invalid('Hồ sơ so sánh chưa ghi xét nghiệm áp dụng. Hãy lập hồ sơ mới cho đúng xét nghiệm và máy.');
        // Toàn máy gồm cả xét nghiệm thêm về sau nên không hồ sơ nào bao trùm được.
        const covered = new Set(source.scope.filter(item => item.instrument_id === data.instrumentId).map(item => item.id));
        if (!data.testIds.length || data.testIds.some(id => !covered.has(id))) {
          return { ok: false, error: { code: 'invalid-tests', message: `Hồ sơ chỉ áp dụng cho ${reagentScopeText(source.scope)}. Hãy chọn trong phạm vi này.` } };
        }
      } else if (comparisonId || w.actor.role !== 'admin' || reason.length < 5) {
        return invalid('Chưa có hồ sơ so sánh. Quản trị viên có thể ghi rõ lý do nếu SOP không yêu cầu so sánh.');
      }
    }
    const instrument = db.prepare('SELECT name FROM instruments WHERE id=?').get(data.instrumentId) as { name: string } | undefined;
    if (!instrument) return { ok: false, error: { code: 'missing-instrument', message: 'Máy xét nghiệm đã chọn không còn tồn tại.' } };
    const testOf = db.prepare("SELECT id, instrument_id, COALESCE(NULLIF(display_name,''),name) AS name FROM tests WHERE id=?");
    // Tên và phạm vi đã ghi được giữ khi sửa phần khác, kể cả khi xét nghiệm
    // sau đó đổi tên, chuyển máy hoặc bị gỡ khỏi danh mục.
    const saved = new Map(existing?.instrument_id === data.instrumentId ? existing.tests.map((test) => [test.id, test]) : []);
    const tests: InstrumentEventRow['tests'] = [];
    for (const testId of data.testIds) {
      const kept = saved.get(testId);
      if (kept) { tests.push(kept); continue; }
      const test = testOf.get(testId) as { id: string; instrument_id: string; name: string } | undefined;
      if (test?.instrument_id !== data.instrumentId) return { ok: false, error: { code: 'invalid-tests', message: 'Có xét nghiệm không thuộc máy đã chọn.' } };
      tests.push({ id: test.id, name: test.name });
    }
    const testsJson = JSON.stringify(tests);
    const values = [data.instrumentId, data.kind, data.date, data.afterRun, testsJson, data.lotOld, data.lotNew, data.note, data.performedBy, lotId, comparisonId, reason];
    if (existing && payload.expectedVersion === existing.row_version && JSON.stringify(values) === JSON.stringify([existing.instrument_id, existing.kind,
      existing.event_date, existing.after_run, JSON.stringify(existing.tests), existing.lot_old, existing.lot_new, existing.note, existing.performed_by,
      existing.inventory_lot_id, existing.comparison_id, existing.exemption_reason])) {
      return w.noChange(existing);
    }
    // Sửa ngày thì cả kỳ cũ lẫn kỳ mới đều phải còn mở.
    const locked = lockedPeriod(existing ? [existing.event_date, data.date] : [data.date], existing ? 'sửa' : 'ghi thêm');
    if (locked) return locked;
    const eventId = existing?.id ?? cleanId(uid());
    const row = w.commit((tx) => {
      if (existing) {
        checkEditVersion(String(payload.expectedVersion), String(existing.row_version));
        db.prepare(`UPDATE instrument_events SET instrument_id=?,kind=?,event_date=?,after_run=?,tests_json=?,lot_old=?,lot_new=?,note=?,performed_by=?,
          inventory_lot_id=?,comparison_id=?,exemption_reason=?,updated_at=?,row_version=row_version+1 WHERE id=?`).run(...values, nowIso(), eventId);
      } else {
        const now = nowIso();
        db.prepare(`INSERT INTO instrument_events(id,instrument_id,kind,event_date,after_run,tests_json,lot_old,lot_new,note,performed_by,
          inventory_lot_id,comparison_id,exemption_reason,created_at,created_by_user_id,created_by_name,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(eventId, ...values, now, w.actor.userId, w.actor.name || w.actor.username, now);
      }
      const after = readInstrumentEvent(db, eventId)!;
      if (lotId && !existing?.inventory_lot_id) tx.audit('Liên kết sự kiện đổi lô',
        `Sự kiện ${eventId} · Kho ${lotId} · ${comparisonId ? 'Hồ sơ ' + comparisonId : 'Không yêu cầu so sánh · ' + reason}`, after.instrument_name);
      tx.audit(existing ? 'Sửa sự kiện máy' : 'Ghi sự kiện máy',
        existing ? `Trước: ${existing.instrument_name} · ${eventSummaryText(existing)}. Sau: ${after.instrument_name} · ${eventSummaryText(after)}` : eventSummaryText(after), after.instrument_name);
      tx.changed(['instrument_events']);
      return after;
    });
    return { ok: true, data: row };
  });

  const voidEvent = writeCommand(db, 'voidInstrumentEvent', 'write', (w, input: unknown): IpcResult<InstrumentEventRow> => {
    const payload = objectInput(input);
    const existing = readInstrumentEvent(db, cleanId(payload.id));
    if (!existing) return NOT_FOUND;
    if (existing.voided) return VOIDED;
    const locked = lockedPeriod([existing.event_date], 'huỷ');
    if (locked) return locked;
    const reason = cleanText(payload.reason, 500).trim();
    if (String(payload.reason ?? '').trim().length > 500) return { ok: false, error: { code: 'reason-too-long', message: 'Lý do huỷ tối đa 500 ký tự. Hãy rút gọn rồi lưu lại.' } };
    if (reason.length < 5) return { ok: false, error: { code: 'missing-reason', message: 'Ghi lý do huỷ, ít nhất 5 ký tự.' } };
    const row = w.commit((tx) => {
      checkEditVersion(String(payload.expectedVersion), String(existing.row_version));
      db.prepare('UPDATE instrument_events SET voided=1,void_reason=?,voided_at=?,voided_by_name=?,row_version=row_version+1 WHERE id=?')
        .run(reason, nowIso(), w.actor.name || w.actor.username, existing.id);
      tx.audit('Huỷ sự kiện máy', `${eventSummaryText(existing)} · Lý do: ${reason}`, existing.instrument_name);
      tx.changed(['instrument_events']);
      return readInstrumentEvent(db, existing.id)!;
    });
    return { ok: true, data: row };
  });

  return { listEvents, saveEvent, voidEvent };
}
