// Sổ sự kiện máy: hiệu chuẩn, đổi lô hoá chất, bảo trì và sửa chữa. Đây là
// những việc có thể làm lệch chuỗi QC, nên biểu đồ Levey-Jennings vẽ vạch tại
// đúng chỗ sự kiện xảy ra và hồ sơ khắc phục sự cố liệt kê lại (ISO 15189:2022
// 6.4.5, 6.5.2, 6.6.7 đòi lưu hồ sơ bảo trì, hiệu chuẩn và lô hoá chất).
//
// Phần này thuần tính toán, dùng chung cho main và renderer.
import { isoLocalDateAfter, validLocalDate, viDate } from './local-date';
import { lotKey } from './lot-code';
import { compareRunId } from './sort-order';
import { cleanId, cleanText } from './text-utils';

export const INSTRUMENT_EVENT_KINDS = ['calibration', 'reagent_lot', 'maintenance', 'repair'] as const;
export type InstrumentEventKind = typeof INSTRUMENT_EVENT_KINDS[number];

export const INSTRUMENT_EVENT_LABEL: Readonly<Record<InstrumentEventKind, string>> = {
  calibration: 'Hiệu chuẩn',
  reagent_lot: 'Đổi lô hoá chất',
  maintenance: 'Bảo trì',
  repair: 'Sửa chữa',
};

/** Điểm QC chỉ lưu ngày và thứ tự lần chạy, không lưu giờ đo. Sự kiện vì vậy
 * khai theo lần chạy: 0 là trước lần chạy đầu tiên trong ngày, n là sau lần
 * chạy thứ n. Ca hay gặp: QC lần 1 bị loại, hiệu chuẩn, rồi chạy lần 2. */
export const MAX_AFTER_RUN = 9;
export const EVENT_NOTE_LIMIT = 2000;

export interface InstrumentEventValues {
  instrumentId: string; kind: InstrumentEventKind; date: string; afterRun: number;
  testIds: string[]; lotOld: string; lotNew: string; note: string; performedBy: string;
}

type Checked = { ok: true; data: InstrumentEventValues } | { ok: false; error: { code: string; message: string } };
const fail = (code: string, message: string): Checked => ({ ok: false, error: { code, message } });

/** Kiểm dữ liệu thuần. Máy và xét nghiệm có tồn tại hay không do handler đối chiếu. */
export function validateInstrumentEvent(input: unknown, today: string): Checked {
  const raw = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const instrumentId = cleanId(raw.instrumentId);
  if (!instrumentId) return fail('missing-instrument', 'Chọn máy xét nghiệm.');
  const kind = INSTRUMENT_EVENT_KINDS.find((item) => item === raw.kind);
  if (!kind) return fail('invalid-kind', 'Chọn loại sự kiện.');
  const date = validLocalDate(raw.date);
  if (!date) return fail('invalid-date', 'Nhập ngày xảy ra sự kiện.');
  if (date > today) return fail('future-date', 'Ngày xảy ra không được sau ngày hôm nay.');
  const afterRun = Number(raw.afterRun ?? 0);
  if (!Number.isInteger(afterRun) || afterRun < 0 || afterRun > MAX_AFTER_RUN) return fail('invalid-after-run', 'Chọn thời điểm so với QC trong ngày.');
  if (raw.testIds !== undefined && !Array.isArray(raw.testIds)) return fail('invalid-tests', 'Phạm vi xét nghiệm không hợp lệ.');
  const testIds = [...new Set(((raw.testIds as unknown[] | undefined) ?? []).map(cleanId).filter(Boolean))];
  const text = (value: unknown, max: number) => cleanText(value, max).trim();
  const lotOld = kind === 'reagent_lot' ? text(raw.lotOld, 100) : '';
  // Hiệu chuẩn dùng cùng cột cho lô calibrator; bảo trì và sửa chữa không có lô.
  const lotNew = kind === 'reagent_lot' || kind === 'calibration' ? text(raw.lotNew, 100) : '';
  if (kind === 'reagent_lot') {
    if (!lotNew) return fail('missing-lot', 'Nhập số lô hoá chất mới.');
    if (lotKey(lotNew) === lotKey(lotOld)) return fail('same-lot', 'Lô mới phải khác lô cũ.');
  }
  // Cắt bớt sẽ mất phần cuối, thường là kết luận, mà người ghi không biết.
  if (String(raw.note ?? '').trim().length > EVENT_NOTE_LIMIT) return fail('note-too-long', 'Nội dung tối đa 2.000 ký tự. Hãy rút gọn rồi lưu lại.');
  const note = text(raw.note, EVENT_NOTE_LIMIT);
  if (!note && (kind === 'maintenance' || kind === 'repair')) return fail('missing-note', 'Ghi nội dung đã thực hiện.');
  const performedBy = text(raw.performedBy, 200);
  if (!performedBy) return fail('missing-performer', 'Nhập người thực hiện.');
  return { ok: true, data: { instrumentId, kind, date, afterRun, testIds, lotOld, lotNew, note, performedBy } };
}

export function afterRunText(afterRun: number): string {
  return afterRun ? `Sau lần chạy QC ${afterRun}` : 'Trước khi chạy QC';
}

/** Số lô theo loại sự kiện, rỗng khi không có. */
export function eventLotText(event: { kind: InstrumentEventKind; lot_old: string; lot_new: string }): string {
  if (!event.lot_new) return '';
  if (event.kind === 'calibration') return `Calibrator lô ${event.lot_new}`;
  return event.lot_old ? `Lô ${event.lot_old} → ${event.lot_new}` : `Lô ${event.lot_new}`;
}

/** Xét nghiệm chịu ảnh hưởng; danh sách rỗng nghĩa là toàn máy. */
export function eventScopeText(tests: readonly { name: string }[]): string {
  return tests.length ? tests.map((test) => test.name).join(', ') : 'Toàn máy';
}

/** Nội dung một sự kiện trên một dòng, cho nhật ký và báo cáo xuất. */
export function eventSummaryText(event: { kind: InstrumentEventKind; event_date: string; after_run: number; tests: readonly { name: string }[];
  lot_old: string; lot_new: string; note: string; performed_by: string }): string {
  return [`${INSTRUMENT_EVENT_LABEL[event.kind]} ngày ${viDate(event.event_date)}`, afterRunText(event.after_run), eventScopeText(event.tests),
    eventLotText(event), event.note, `Thực hiện: ${event.performed_by}`].filter(Boolean).join(' · ');
}

/** Số thứ tự trong mã lần chạy nhập tay `ngày-số`; mã LIS không mang số này. */
export function runNumber({ date, runId }: { date: string; runId: string }): number | null {
  const value = runId.startsWith(date + '-') ? Number(runId.slice(date.length + 1)) : NaN;
  return Number.isInteger(value) ? value : null;
}

/** Thứ tự của từng lần chạy trong một ngày. Mã nhập tay mang sẵn số. Mã LIS
 * không có số nên đếm theo vị trí; `dayRuns` phải gồm cả lần đã huỷ và mọi mức,
 * nếu không huỷ lần 1 sẽ biến lần 2 thành lần 1. */
export function runOrdinals(date: string, dayRuns: Iterable<string>): Map<string, number> {
  const out = new Map<string, number>();
  let last = 0;
  for (const runId of [...new Set(dayRuns)].sort(compareRunId)) {
    const ordinal = runNumber({ date, runId }) ?? Math.max(out.size, last) + 1;
    out.set(runId, ordinal);
    last = Math.max(last, ordinal);
  }
  return out;
}

export interface EventMarkSource {
  event_date: string; after_run: number;
  /** Mọi lần chạy trong ngày sự kiện của xét nghiệm đang xem, kể cả đã huỷ. */
  day_runs?: readonly string[];
}

/** Sự kiện nằm trong khoảng ngày của các lần chạy đang hiện. */
export function eventsWithin<T extends EventMarkSource>(runs: readonly { date: string }[], events: readonly T[]): T[] {
  if (!runs.length || !events.length) return [];
  let first = runs[0].date, last = first;
  for (const { date } of runs) { if (date < first) first = date; if (date > last) last = date; }
  return events.filter((event) => event.event_date >= first && event.event_date <= last);
}

/** Tách chuỗi đã xếp thứ tự tại sự kiện, kể cả khi chỉ có điểm ở một phía.
 * Chuỗi vẽ chỉ có điểm còn hiệu lực của một mức, nên thứ tự lần chạy phải lấy
 * theo toàn bộ danh sách trong `day_runs`. */
export function eventSplitIndex(runs: readonly { date: string; runId: string }[], event: EventMarkSource): number {
  const ordinals = runOrdinals(event.event_date, [...(event.day_runs ?? []),
    ...runs.filter((run) => run.date === event.event_date).map((run) => run.runId)]);
  for (let index = 0; index < runs.length; index++) {
    const run = runs[index];
    if (run.date < event.event_date) continue;
    if (run.date > event.event_date) return index;
    if (ordinals.get(run.runId)! > event.after_run) return index;
  }
  return runs.length;
}

/** Vị trí vạch trên trục X của một chuỗi lần chạy đã xếp theo thứ tự. `index`
 * nằm trong 0..runs.length: vạch đứng ngay trước lần chạy thứ `index`, hoặc
 * sau lần cuối khi bằng `runs.length`. Sự kiện ngoài khoảng ngày của chuỗi
 * không có chỗ đứng đúng nên không vẽ. Sự kiện cùng vị trí gộp một vạch. */
export function eventMarks<T extends EventMarkSource>(runs: readonly { date: string; runId: string }[], events: readonly T[]): { index: number; events: T[] }[] {
  const byIndex = new Map<number, T[]>();
  for (const event of eventsWithin(runs, events)) {
    const index = eventSplitIndex(runs, event);
    byIndex.set(index, [...(byIndex.get(index) ?? []), event]);
  }
  return [...byIndex].sort(([a], [b]) => a - b).map(([index, items]) => ({ index, events: items }));
}

/** Ngày cuối của biểu đồ mở từ sổ: hai tuần sau sự kiện, không quá hôm nay.
 * Dừng đúng ngày sự kiện thì ngày không chạy QC không có vạch, và không thấy
 * được QC sau can thiệp. */
export function eventChartEnd(date: string, today: string): string {
  const end = isoLocalDateAfter(14, new Date(date + 'T12:00:00'));
  return end < today ? end : today;
}

/** Số ngày trước sự cố còn nhắc sự kiện ở checklist, cùng mốc với lô QC mới. */
export const RECENT_EVENT_DAYS = 14;
/** Hồ sơ NCE liệt kê sự kiện từ chừng này ngày trước sự cố tới hiện tại. */
export const DOSSIER_EVENT_DAYS = 30;

/** Mục checklist NCE mà mỗi loại sự kiện cần được đối chiếu. Hồ sơ chỉ hiện
 * những mục có trong checklist của nguồn đó. */
const HINT_KEYS: Readonly<Record<InstrumentEventKind, readonly string[]>> = {
  calibration: ['calibration'],
  reagent_lot: ['lotChange'],
  maintenance: ['instrument', 'maintenance'],
  repair: ['instrument', 'maintenance'],
};

/** Hồ sơ ngoại kiểm có liên kết gộp hoá chất, calibrator và hiệu chuẩn vào mục `reagent`. */
const EQA_HINT_KEYS: typeof HINT_KEYS = { calibration: ['reagent'], reagent_lot: ['reagent'], maintenance: ['instrument'], repair: ['instrument'] };

/** Mốc để đối chiếu: ngày sự cố, hoặc ngày chạy mẫu của hồ sơ ngoại kiểm.
 * `runOrdinal` là thứ tự trong ngày của lần QC bị loại, `null` khi không có. */
export interface IncidentAnchor { date: string; eqaRun: boolean; runOrdinal: number | null }

/** Sự kiện xảy ra sau sự cố là việc khắc phục, không phải nguyên nhân. Cùng
 * ngày thì so với thứ tự lần QC bị loại; thiếu thứ tự thì chưa kết luận. */
export function eventAfterIncident({ date, runOrdinal }: IncidentAnchor, event: EventMarkSource): boolean {
  return event.event_date > date || (event.event_date === date && runOrdinal !== null && event.after_run >= runOrdinal);
}

/** Lời nhắc cho checklist từ các sự kiện xảy ra trước sự cố, cũ trước. */
export function instrumentEventHints(anchor: IncidentAnchor, events: readonly (EventMarkSource & { kind: InstrumentEventKind; lot_old: string; lot_new: string })[]): Record<string, string> {
  const { date, eqaRun, runOrdinal } = anchor;
  const name = eqaRun ? 'chạy mẫu ngoại kiểm' : 'sự cố';
  const hints: Record<string, string> = {};
  for (const event of [...events].reverse()) {
    const days = Math.round((Date.parse(date) - Date.parse(event.event_date)) / 86_400_000);
    if (eventAfterIncident(anchor, event) || !(days <= RECENT_EVENT_DAYS)) continue;
    const lot = eventLotText(event);
    const text = `${INSTRUMENT_EVENT_LABEL[event.kind]} ngày ${viDate(event.event_date)}${days ? ` (${days} ngày trước ${eqaRun ? 'khi ' : ''}${name})` : runOrdinal === null ? ` (cùng ngày ${name})` : ' (cùng ngày, trước lần QC bị loại)'}${lot ? ` · ${lot}` : ''}.`;
    for (const key of (eqaRun ? EQA_HINT_KEYS : HINT_KEYS)[event.kind]) hints[key] = hints[key] ? `${hints[key]} ${text}` : text;
  }
  return hints;
}
