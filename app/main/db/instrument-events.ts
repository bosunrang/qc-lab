// Đọc sổ sự kiện máy. Handler của sổ và hồ sơ NCE dùng chung câu đọc này.
import type { Db } from './sqlite-like';
import type { InstrumentEventRow, NceInstrumentScope } from '../../shared/qc-api';
import { DOSSIER_EVENT_DAYS, runNumber, type IncidentAnchor } from '../domain/instrument-events';
import { compareQcRunKey, qcRunKey } from '../domain/sort-order';

type StoredEvent = Omit<InstrumentEventRow, 'tests'> & { tests_json: string };

const COLUMNS = `e.id, e.instrument_id, i.name AS instrument_name, e.kind, e.event_date, e.after_run, e.tests_json, e.lot_old, e.lot_new,
  e.inventory_lot_id, e.comparison_id, e.exemption_reason,
  e.note, e.performed_by, e.created_at, e.created_by_name, e.row_version, e.voided, e.void_reason, e.voided_at, e.voided_by_name`;

function testsOf(json: string): InstrumentEventRow['tests'] {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? value.filter((item): item is { id: string; name: string } => !!item && typeof item.id === 'string' && typeof item.name === 'string') : [];
  } catch { return []; }
}

function toRow({ tests_json, ...row }: StoredEvent): InstrumentEventRow {
  return { ...row, tests: testsOf(tests_json) };
}

export interface InstrumentEventQuery { instrumentId?: string; from?: string; to?: string; includeVoided?: boolean }

/** Mới nhất trước. */
export function readInstrumentEvents(db: Db, { instrumentId = '', from = '', to = '', includeVoided = false }: InstrumentEventQuery): InstrumentEventRow[] {
  const rows = db.prepare(`SELECT ${COLUMNS} FROM instrument_events e JOIN instruments i ON i.id=e.instrument_id
    WHERE (?='' OR e.instrument_id=?) AND (?='' OR e.event_date>=?) AND (?='' OR e.event_date<=?) AND (?=1 OR e.voided=0)
    ORDER BY e.event_date DESC, e.after_run DESC, e.rowid DESC`)
    .all(instrumentId, instrumentId, from, from, to, to, includeVoided ? 1 : 0) as unknown as StoredEvent[];
  return rows.map(toRow);
}

export function readInstrumentEvent(db: Db, id: string): InstrumentEventRow | undefined {
  const row = db.prepare(`SELECT ${COLUMNS} FROM instrument_events e JOIN instruments i ON i.id=e.instrument_id WHERE e.id=?`).get(id) as StoredEvent | undefined;
  return row && toRow(row);
}

/** Sự kiện còn hiệu lực có thể ảnh hưởng một xét nghiệm: khai đúng xét nghiệm
 * đó, hoặc khai toàn máy đang chạy nó. Xét nghiệm chuyển sang máy khác vẫn giữ
 * sự kiện đã khai đích danh ở máy cũ. */
export function eventsForTest(db: Db, testId: string, range: { from?: string; to?: string } = {}): InstrumentEventRow[] {
  const test = db.prepare('SELECT instrument_id FROM tests WHERE id=?').get(testId) as { instrument_id: string } | undefined;
  if (!test) return [];
  return readInstrumentEvents(db, range).filter((event) => event.tests.length
    ? event.tests.some((item) => item.id === testId) : event.instrument_id === test.instrument_id);
}

/** Thứ tự trong ngày của một lần chạy, đếm như `eventMarks()`: đọc số trong mã
 * nhập tay, mã LIS thì xếp cùng các lần chạy khác trong ngày. */
export function runOrdinalInDay(db: Db, testId: string, run: { date: string; runId: string }): number {
  const number = runNumber(run);
  if (number !== null) return number;
  const rows = db.prepare('SELECT DISTINCT run_id FROM qc_points WHERE test_id=? AND date=? AND voided=0').all(testId, run.date) as { run_id: string }[];
  const key = qcRunKey(run);
  return 1 + rows.filter((row) => compareQcRunKey(qcRunKey({ date: run.date, runId: row.run_id }), key) < 0).length;
}

/** Sự kiện để đối chiếu trong hồ sơ NCE: của các xét nghiệm trong phạm vi, hoặc
 * của cả máy khi hồ sơ chỉ gắn máy. */
export function eventsForIncident(db: Db, anchor: IncidentAnchor, testId: string | null, scope: NceInstrumentScope | null): InstrumentEventRow[] {
  const start = Date.parse(anchor.date);
  if (Number.isNaN(start)) return [];
  const range = { from: new Date(start - DOSSIER_EVENT_DAYS * 86_400_000).toISOString().slice(0, 10) };
  const testIds = new Set([...(testId ? [testId] : []), ...(scope?.tests ?? []).map((test) => test.id)]);
  if (!testIds.size) return scope?.instrument_id ? readInstrumentEvents(db, { ...range, instrumentId: scope.instrument_id }) : [];
  const relevant = new Set([...testIds].flatMap((id) => eventsForTest(db, id, range)).map((event) => event.id));
  return readInstrumentEvents(db, range).filter((event) => relevant.has(event.id));
}
