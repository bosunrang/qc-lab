// Sổ sự kiện máy: ghi, sửa và huỷ sự kiện. Sự kiện ghi nhầm được huỷ kèm lý
// do, không xoá, để hồ sơ còn dấu vết (ISO 15189:2022 8.4).
import type { Db } from '../db/sqlite-like';
import { eventsForTest, readInstrumentEvent, readInstrumentEvents } from '../db/instrument-events';
import { isDateInLockedPeriod } from '../db/period-locks';
import { eventSummaryText, validateInstrumentEvent } from '../domain/instrument-events';
import { isoLocalDate, validLocalDate } from '../domain/local-date';
import { ymOfDate } from '../domain/period-lock-validation';
import { cleanId, cleanText, uid } from '../domain/text-utils';
import type { InstrumentEventRow } from '../../shared/qc-api';
import { nowIso, type IpcResult } from './shared';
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
   * đồ. Không có: cả sổ, kể cả sự kiện đã huỷ. */
  function listEvents(input?: unknown): InstrumentEventRow[] {
    const query = objectInput(input);
    const range = { from: validLocalDate(query.from), to: validLocalDate(query.to) };
    const testId = cleanId(query.testId);
    return testId ? eventsForTest(db, testId, range) : readInstrumentEvents(db, { ...range, instrumentId: cleanId(query.instrumentId), includeVoided: true });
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
    const values = [data.instrumentId, data.kind, data.date, data.afterRun, testsJson, data.lotOld, data.lotNew, data.note, data.performedBy];
    if (existing && payload.expectedVersion === existing.row_version && JSON.stringify(values) === JSON.stringify([existing.instrument_id, existing.kind,
      existing.event_date, existing.after_run, JSON.stringify(existing.tests), existing.lot_old, existing.lot_new, existing.note, existing.performed_by])) {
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
          updated_at=?,row_version=row_version+1 WHERE id=?`).run(...values, nowIso(), eventId);
      } else {
        const now = nowIso();
        db.prepare(`INSERT INTO instrument_events(id,instrument_id,kind,event_date,after_run,tests_json,lot_old,lot_new,note,performed_by,
          created_at,created_by_user_id,created_by_name,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(eventId, ...values, now, w.actor.userId, w.actor.name || w.actor.username, now);
      }
      const after = readInstrumentEvent(db, eventId)!;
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
