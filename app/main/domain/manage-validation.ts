import { cleanId, cleanText, finiteNumber, sameText } from './text-utils';
import { isoLocalDate, validLocalDate } from './local-date';
import { cusumParameters } from './cusum-parameters';
import type { TestDraft } from '../../shared/qc-api';

export interface InstrumentInput {
  name?: unknown;
  manufacturer?: unknown;
  model?: unknown;
  serial?: unknown;
  section?: unknown;
  active?: unknown;
}
export interface PreparedInstrument {
  name: string;
  manufacturer: string;
  model: string;
  serial: string;
  section: string;
  active: boolean;
}

export function prepareInstrument(input: InstrumentInput = {}): PreparedInstrument {
  return {
    name: cleanText(input.name).trim(),
    manufacturer: cleanText(input.manufacturer).trim(),
    model: cleanText(input.model).trim(),
    serial: cleanText(input.serial).trim(),
    section: cleanText(input.section).trim(),
    active: input.active !== false,
  };
}

export type ValidationResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string };

/** `existingNames` = tên các máy đã có (loại trừ chính bản ghi đang sửa, nếu
 * có) — caller (IPC handler) tự SELECT từ SQLite rồi truyền vào, giữ hàm này
 * thuần, dễ test không cần DB thật. */
export function validateInstrument(input: InstrumentInput, existingNames: readonly string[]): ValidationResult<PreparedInstrument> {
  const cleaned = prepareInstrument(input);
  if (!cleaned.name) return { ok: false, code: 'missing-name', message: 'Nhập tên máy.' };
  if (existingNames.some(name => sameText(name, cleaned.name))) {
    return { ok: false, code: 'duplicate-name', message: 'Tên máy xét nghiệm này đã tồn tại.' };
  }
  return { ok: true, data: cleaned };
}

export interface TestInput {
  name?: unknown;
  instrumentId?: unknown;
  instrumentIds?: unknown;
  assignmentIds?: unknown;
  analyteId?: unknown;
  preserveExistingAssignments?: unknown;
  unit?: unknown;
  decimalPlaces?: unknown;
  tea?: unknown;
  section?: unknown;
  teaSource?: unknown;
  operationalTeaSource?: unknown;
  teaRefKey?: unknown;
  method?: unknown;
  reagent?: unknown;
  cusumOn?: unknown;
  cusumK?: unknown;
  cusumH?: unknown;
  active?: unknown;
  rules?: TestDraft['rules'];
  expectedTeaVersion?: unknown;
}
export interface PreparedTest {
  name: string;
  instrumentId: string;
  unit: string;
  decimalPlaces: number;
  tea: number;
  section: string;
  teaSource: string;
  operationalTeaSource: string;
  teaRefKey: string;
  method: string;
  reagent: string;
  cusumOn: boolean;
  cusumK: number;
  cusumH: number;
  active: boolean;
}

export function prepareTest(input: TestInput = {}): PreparedTest {
  const { k: cusumK, h: cusumH } = cusumParameters(input.cusumK, input.cusumH);
  return {
    name: cleanText(input.name).trim(),
    instrumentId: cleanId(input.instrumentId),
    unit: cleanText(input.unit).trim(),
    decimalPlaces: Math.min(6, Math.max(0, Math.round(finiteNumber(input.decimalPlaces, 2)))),
    // TEa KHÔNG bị clamp về 0 ở đây — giá trị âm phải rơi qua validateTest()
    // để báo lỗi rõ ràng ('invalid-tea'), thay vì âm thầm ép về 0 như trước.
    tea: finiteNumber(input.tea, 0),
    section: cleanText(input.section).trim(),
    // Hai màn hình dùng cùng nguồn vận hành; giữ trường cũ cho client cũ.
    teaSource: cleanText(input.operationalTeaSource, 20).trim().toLowerCase() || cleanText(input.teaSource, 200).trim(),
    operationalTeaSource: cleanText(input.operationalTeaSource, 20).trim().toLowerCase(),
    teaRefKey: cleanText(input.teaRefKey, 80).trim(),
    method: cleanText(input.method, 200).trim(),
    reagent: cleanText(input.reagent, 200).trim(),
    cusumOn: input.cusumOn === true,
    cusumK, cusumH,
    active: input.active !== false,
  };
}

export function validateTest(
  input: TestInput,
  knownInstrumentIds: ReadonlySet<string>,
  existingNamesOnSameInstrument: readonly string[],
  existingTeaRefKeysOnSameInstrument: readonly string[] = [],
): ValidationResult<PreparedTest> {
  const cleaned = prepareTest(input);
  if (!cleaned.name) return { ok: false, code: 'missing-name', message: 'Nhập tên xét nghiệm.' };
  if (!cleaned.instrumentId || !knownInstrumentIds.has(cleaned.instrumentId)) {
    return { ok: false, code: 'missing-instrument', message: 'Chọn máy xét nghiệm.' };
  }
  if (cleaned.tea < 0) return { ok: false, code: 'invalid-tea', message: 'TEa không được âm.' };
  if (!['', 'lab', 'clia', 'ricos', 'eflm'].includes(cleaned.operationalTeaSource)) {
    return { ok: false, code: 'invalid-operational-tea-source', message: 'Chọn nguồn TEa vận hành hợp lệ.' };
  }
  // Chặn trùng trên CÙNG máy theo tên HOẶC `teaRefKey` (khoá analyte của
  // danh mục TEa); nhờ đó "Glucose" và "GLU" không thể thành hai cấu hình
  // của cùng analyte trên một máy, còn cùng analyte trên hai máy khác nhau
  // vẫn là hai cấu hình QC độc lập.
  if (existingNamesOnSameInstrument.some(name => sameText(name, cleaned.name))
    || !!cleaned.teaRefKey && existingTeaRefKeysOnSameInstrument.includes(cleaned.teaRefKey)) {
    return { ok: false, code: 'duplicate-name', message: 'Xét nghiệm này đã tồn tại trên máy đã chọn.' };
  }
  return { ok: true, data: cleaned };
}

export interface TestLevelInput {
  level?: unknown;
  mean?: unknown;
  sd?: unknown;
  low?: unknown;
  high?: unknown;
  qcLotId?: unknown;
  correctionReason?: unknown;
}
export interface PreparedTestLevel {
  level: number;
  mean: number | null;
  sd: number | null;
  low: number | null;
  high: number | null;
  qcLotId: string;
}

export function prepareTestLevel(input: TestLevelInput = {}): PreparedTestLevel {
  const level = Math.round(finiteNumber(input.level, 1));
  const mean = input.mean == null || input.mean === '' ? null : finiteNumber(input.mean, NaN);
  const sd = input.sd == null || input.sd === '' ? null : finiteNumber(input.sd, NaN);
  const low = input.low == null || input.low === '' ? null : finiteNumber(input.low, NaN);
  const high = input.high == null || input.high === '' ? null : finiteNumber(input.high, NaN);
  return {
    level: Math.min(6, Math.max(1, level)),
    mean: mean != null && Number.isFinite(mean) ? mean : null,
    sd: sd != null && Number.isFinite(sd) && sd > 0 ? sd : null,
    // Giới hạn dưới/trên ĐÃ PHÊ DUYỆT (khác dải hiển thị suy từ Mean±k·SD) —
    // bug thật tìm được khi audit: bảng Mean/SD (`TargetsTab.tsx`) tính ra
    // 2 giá trị này qua `normalizeTargetPick()` nhưng KHÔNG gửi kèm khi lưu,
    // nên `test_levels.low/high` luôn NULL sau khi lưu qua tab này — tab
    // "Lịch sử dữ liệu" đọc thẳng 2 cột này (không suy từ Mean±k·SD) nên
    // luôn hiện "—" dù đã nhập đủ giới hạn.
    low: low != null && Number.isFinite(low) ? low : null,
    high: high != null && Number.isFinite(high) ? high : null,
    qcLotId: cleanId(input.qcLotId),
  };
}

// saveTestLevel là UPSERT theo (testId, level) — không có khái niệm
// "trùng mức" nữa (mọi xét nghiệm luôn có sẵn Mức 1 tự tạo lúc thêm xét
// nghiệm; lưu lại đúng mức đó chỉ là cập nhật Mean/SD, không phải tạo mới).
// `existingLevels` giữ lại tham số để caller có thể truyền — hiện không
// dùng để chặn gì, chỉ còn validate mean/sd đi cùng nhau.
export function validateTestLevel(input: TestLevelInput, _existingLevels: readonly number[] = []): ValidationResult<PreparedTestLevel> {
  const cleaned = prepareTestLevel(input);
  const present = (value: unknown) => value != null && String(value).trim() !== '';
  const hasMean = present(input.mean), hasSd = present(input.sd);
  const hasLow = present(input.low), hasHigh = present(input.high);
  if (hasMean && cleaned.mean == null) {
    return { ok: false, code: 'invalid-mean', message: 'Trung bình mục tiêu phải là số hợp lệ.' };
  }
  if (hasSd && cleaned.sd == null) {
    return { ok: false, code: 'invalid-sd', message: 'Độ lệch chuẩn phải là số lớn hơn 0.' };
  }
  if ((hasLow && cleaned.low == null) || (hasHigh && cleaned.high == null)) {
    return { ok: false, code: 'invalid-limits', message: 'Giới hạn dưới/trên phải là số hợp lệ.' };
  }
  if (hasLow !== hasHigh || hasLow && hasHigh && cleaned.high! <= cleaned.low!) {
    return { ok: false, code: 'invalid-range', message: 'Nếu nhập giới hạn, cần nhập đủ giới hạn dưới và trên; giới hạn trên phải lớn hơn giới hạn dưới.' };
  }
  if (cleaned.mean != null && cleaned.sd == null) {
    return { ok: false, code: 'missing-sd', message: 'Đã nhập Mean thì phải nhập SD > 0.' };
  }
  if (cleaned.mean == null && cleaned.sd != null) {
    return { ok: false, code: 'missing-mean', message: 'Đã nhập SD thì phải nhập Mean hợp lệ.' };
  }
  if (cleaned.qcLotId && (cleaned.mean == null || cleaned.sd == null)) {
    return { ok: false, code: 'missing-target', message: 'Phải nhập đủ Mean/SD trước khi gán lô QC.' };
  }
  return { ok: true, data: cleaned };
}

export interface MeanSdHistoryEntry {
  at: string; mean: number | null; sd: number | null; qcLotId: string;
  /** Ảnh chụp nghiệp vụ của chính mốc cũ. Các trường tuỳ chọn giữ khả năng
   * đọc dữ liệu đã tạo trước khi lịch sử được làm đầy đủ. */
  lot?: string; low?: number | null; high?: number | null;
  effectiveFrom?: string; effectiveTo?: string; source?: 'mfg' | 'lab';
}


/** Mean/SD đang hiệu lực của lô `qcLotId` vào ngày `date` (N9). Điểm nhập
 * lùi về trước lần đổi dải gần nhất phải mang dải của chính ngày chạy, không
 * phải dải hiện hành: snapshot trên điểm quyết định z và kết luận Westgard.
 * Mốc lịch sử có hiệu lực trong `[effectiveFrom, effectiveTo)` — `effectiveTo`
 * là ngày đổi dải, dải mới áp từ chính ngày đó. Mốc cũ thiếu ngày, khác lô
 * hoặc không có SD dương thì không dùng được; khi đó giữ dải hiện hành. */
export function meanSdOnDate(
  historyJson: string | null | undefined, qcLotId: string, date: string,
  current: { mean: number | null; sd: number | null; effectiveFrom: string },
): { mean: number | null; sd: number | null; fromHistory: boolean } {
  const now = { mean: current.mean, sd: current.sd, fromHistory: false };
  if (!current.effectiveFrom || date >= current.effectiveFrom) return now;
  let history: MeanSdHistoryEntry[];
  try { history = JSON.parse(historyJson || '[]'); if (!Array.isArray(history)) return now; } catch { return now; }
  let latest: MeanSdHistoryEntry | undefined;
  for (let i = history.length - 1; i >= 0; i--) {
    const entry = history[i];
    if (!entry || entry.qcLotId !== qcLotId || !entry.effectiveTo || !usableRange(entry)) continue;
    if (entry.effectiveFrom && date < entry.effectiveFrom) continue;
    if (date < entry.effectiveTo) return { mean: Number(entry.mean), sd: Number(entry.sd), fromHistory: true };
    if (!latest || (entry.effectiveFrom || '') > (latest.effectiveFrom || '')) latest = entry;
  }
  // Ngày nằm giữa lúc lô rời vận hành và lúc được gán lại: dải gần nhất trước
  // ngày đó, không phải dải đặt sau khi lô quay lại.
  return latest ? { mean: Number(latest.mean), sd: Number(latest.sd), fromHistory: true } : now;
}

/** Lô đang vận hành vào ngày `date` nếu đã được thay bằng lô khác, kèm Mean/SD
 * của ngày đó. Lấy theo lúc đổi lô thật trên ứng dụng (`at`): `effectiveTo` có
 * thể lùi về ngày mở lô mới, khi lô cũ vẫn còn chạy. Chính ngày đổi lô vẫn trả
 * lô cũ, vì QC buổi sáng có thể đã chạy trước lúc đổi. */
export function replacedLotOnDate(historyJson: string | null | undefined, currentLotId: string, date: string):
  { lotId: string; replacedOn: string; mean: number; sd: number } | null {
  let history: MeanSdHistoryEntry[];
  try { history = JSON.parse(historyJson || '[]'); if (!Array.isArray(history)) return null; } catch { return null; }
  for (const entry of history) {
    const replacedOn = (entry?.at && validLocalDate(isoLocalDate(new Date(entry.at)))) || entry?.effectiveTo || '';
    if (!replacedOn || replacedOn < date) continue;
    if (!entry.qcLotId || entry.qcLotId === currentLotId) return null;
    // Ngày trước mọi mốc dùng dải sau cùng của lô, như khi lô còn đang dùng.
    const last = history.filter((item) => item?.qcLotId === entry.qcLotId && usableRange(item)).at(-1);
    const { mean, sd } = meanSdOnDate(historyJson, entry.qcLotId, date, { mean: last?.mean ?? null, sd: last?.sd ?? null, effectiveFrom: '\uffff' });
    return mean == null || sd == null ? null : { lotId: entry.qcLotId, replacedOn, mean, sd };
  }
  return null;
}

function usableRange(entry: MeanSdHistoryEntry): boolean {
  return entry.mean != null && Number.isFinite(Number(entry.mean)) && Number(entry.sd) > 0;
}

/** Ngày bắt đầu hiệu lực của Mean/SD khi gán lô vào mức. Lô mới tính từ ngày
 * mở lô. Lô từng dùng quay lại thì nối tiếp mốc cũ nếu giữ nguyên Mean/SD, hoặc
 * tính từ hôm nay nếu đổi số. Lấy lại ngày mở lô sẽ che các dải trước đó,
 * làm điểm nhập bù mang sai Mean/SD (N9). */
export function rangeStartForLot(
  historyJson: string | null | undefined, lot: { id: string; opened?: string | null },
  target: { mean: number | null; sd: number | null }, fallback: string, today: string,
): string {
  const last = lastLotRange(historyJson, lot.id);
  if (!last) return fallback;
  return last.mean === target.mean && last.sd === target.sd ? last.effectiveFrom || fallback : today;
}

/** Dải gần nhất của lô trong lịch sử Mean/SD, null khi lô chưa từng dùng. */
export function lastLotRange(historyJson: string | null | undefined, lotId: string): { mean: number; sd: number; effectiveFrom: string } | null {
  let history: unknown;
  try { history = JSON.parse(historyJson || '[]'); } catch { history = []; }
  const last = (Array.isArray(history) ? history as MeanSdHistoryEntry[] : [])
    .filter(entry => entry?.qcLotId === lotId && usableRange(entry)).at(-1);
  return last ? { mean: Number(last.mean), sd: Number(last.sd), effectiveFrom: last.effectiveFrom || '' } : null;
}

/** Ngày bắt đầu sớm nhất của lô trong lịch sử Mean/SD, rỗng khi chưa có mốc. */
export function firstRangeStart(historyJson: string | null | undefined, lotId: string): string {
  try {
    const history: unknown = JSON.parse(historyJson || '[]');
    return (Array.isArray(history) ? history as MeanSdHistoryEntry[] : [])
      .flatMap(entry => entry?.qcLotId === lotId && entry.effectiveFrom ? [entry.effectiveFrom] : []).sort()[0] ?? '';
  } catch { return ''; }
}

/** Bỏ các mốc của một lô khỏi lịch sử Mean/SD. Giữ nguyên chuỗi không đọc được. */
export function withoutLotHistory(historyJson: string | null | undefined, lotId: string): string {
  try {
    const history: unknown = JSON.parse(historyJson || '[]');
    return Array.isArray(history) ? JSON.stringify(history.filter(entry => entry?.qcLotId !== lotId)) : historyJson || '[]';
  } catch { return historyJson || '[]'; }
}

export function appendMeanSdHistory(
  historyJson: string | null | undefined,
  previous: Omit<MeanSdHistoryEntry, 'at'> | null,
  at: string,
): string {
  let history: MeanSdHistoryEntry[];
  try { history = JSON.parse(historyJson || '[]'); if (!Array.isArray(history)) history = []; } catch { history = []; }
  if (!previous || (previous.mean == null && previous.sd == null)) return JSON.stringify(history);
  history.push({ at, ...previous });
  return JSON.stringify(history);
}

export interface LotInput {
  groupId?: unknown; lotNo?: unknown; level?: unknown; description?: unknown; supplier?: unknown;
  program?: unknown; exp?: unknown; opened?: unknown; active?: unknown; depleted?: unknown; note?: unknown;
}
export interface PreparedLot {
  groupId: string; lotNo: string; level: number; description: string; supplier: string;
  program: string; exp: string; opened: string; active: boolean; depleted: boolean; note: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function prepareLot(input: LotInput = {}): PreparedLot {
  const exp = cleanText(input.exp, 10).trim();
  const opened = cleanText(input.opened, 10).trim();
  return {
    groupId: cleanId(input.groupId),
    lotNo: cleanText(input.lotNo, 80).trim(),
    level: Math.min(6, Math.max(1, Math.round(finiteNumber(input.level, 1)))),
    description: cleanText(input.description, 200).trim(),
    supplier: cleanText(input.supplier, 200).trim(),
    program: cleanText(input.program, 200).trim(),
    exp: DATE_RE.test(exp) ? exp : '',
    opened: DATE_RE.test(opened) ? opened : '',
    active: input.active !== false,
    depleted: input.depleted === true,
    note: cleanText(input.note, 500).trim(),
  };
}

export function validateLot(input: LotInput): ValidationResult<PreparedLot> {
  const cleaned = prepareLot(input);
  if (!cleaned.lotNo) return { ok: false, code: 'missing-lot-no', message: 'Nhập số lô.' };
  if (String(input.opened ?? '').trim() && !validLocalDate(String(input.opened).trim())) {
    return { ok: false, code: 'invalid-opened', message: 'Ngày mở lô không hợp lệ.' };
  }
  if (String(input.exp ?? '').trim() && !validLocalDate(String(input.exp).trim())) {
    return { ok: false, code: 'invalid-exp', message: 'Hạn sử dụng không hợp lệ.' };
  }
  if (cleaned.opened && cleaned.exp && cleaned.opened > cleaned.exp) {
    return { ok: false, code: 'invalid-exp', message: 'Hạn sử dụng phải từ ngày mở lô trở đi.' };
  }
  return { ok: true, data: cleaned };
}

export interface LotGroupInput {
  name?: unknown; manufacturer?: unknown; material?: unknown; catalog?: unknown; note?: unknown;
  active?: unknown; status?: unknown; lotIds?: unknown;
}
export interface PreparedLotGroup {
  name: string; manufacturer: string; material: string; catalog: string; note: string;
  active: boolean; status: '' | 'stopped' | 'planned'; lotIds: string[];
}

const GROUP_STATUSES = ['stopped', 'planned'] as const;

export function prepareLotGroup(input: LotGroupInput = {}): PreparedLotGroup {
  const status = GROUP_STATUSES.includes(input.status as never) ? (input.status as PreparedLotGroup['status']) : '';
  const lotIds = Array.isArray(input.lotIds) ? input.lotIds.map(cleanId).filter(Boolean) : [];
  return {
    name: cleanText(input.name, 200).trim(),
    manufacturer: cleanText(input.manufacturer, 200).trim(),
    material: cleanText(input.material, 200).trim(),
    catalog: cleanText(input.catalog, 200).trim(),
    note: cleanText(input.note, 500).trim(),
    active: input.active !== false,
    status,
    lotIds: Array.from(new Set(lotIds)),
  };
}


export function validateLotGroup(input: LotGroupInput, fallbackName = ''): ValidationResult<PreparedLotGroup> {
  const cleaned = prepareLotGroup(input);
  if (!cleaned.name) cleaned.name = cleanText(fallbackName, 200).trim();
  // Kiểm đủ 2 lô trước; tên để trống được tự sinh từ số lô đã chọn.
  if (cleaned.lotIds.length < 2) return { ok: false, code: 'not-enough-lots', message: 'Nhóm lô QC cần ít nhất 2 lô.' };
  if (!cleaned.name) return { ok: false, code: 'missing-name', message: 'Nhập tên nhóm lô.' };
  return { ok: true, data: cleaned };
}

export interface PanelInput { name?: unknown; instrumentId?: unknown; note?: unknown; active?: unknown; testIds?: unknown }
export interface PreparedPanel { name: string; instrumentId: string; note: string; active: boolean; testIds: string[] }

export function preparePanel(input: PanelInput = {}): PreparedPanel {
  const testIds = Array.isArray(input.testIds) ? input.testIds.map(cleanId).filter(Boolean) : [];
  return {
    name: cleanText(input.name, 200).trim(),
    instrumentId: cleanId(input.instrumentId),
    note: cleanText(input.note, 500).trim(),
    active: input.active !== false,
    testIds: Array.from(new Set(testIds)),
  };
}

export function validatePanel(input: PanelInput, knownInstrumentIds: ReadonlySet<string>): ValidationResult<PreparedPanel> {
  const cleaned = preparePanel(input);
  if (!cleaned.name) return { ok: false, code: 'missing-name', message: 'Nhập tên Panel QC.' };
  if (!cleaned.instrumentId || !knownInstrumentIds.has(cleaned.instrumentId)) {
    return { ok: false, code: 'missing-instrument', message: 'Chọn máy xét nghiệm cho Panel QC.' };
  }
  return { ok: true, data: cleaned };
}

export interface LotTransitionInput {
  panelId?: unknown; fromLotId?: unknown; toLotId?: unknown; startDate?: unknown; note?: unknown; status?: unknown;
}
export interface PreparedLotTransition {
  panelId: string; fromLotId: string; toLotId: string; startDate: string; note: string;
  status: 'planned' | 'active' | 'accepted' | 'rejected';
}

const LOT_TRANSITION_STATUSES = ['planned', 'active', 'accepted', 'rejected'] as const;

export function prepareLotTransition(input: LotTransitionInput = {}): PreparedLotTransition {
  const startDate = cleanText(input.startDate, 10).trim();
  const status = LOT_TRANSITION_STATUSES.includes(input.status as never) ? (input.status as PreparedLotTransition['status']) : 'planned';
  return {
    panelId: cleanId(input.panelId),
    fromLotId: cleanId(input.fromLotId),
    toLotId: cleanId(input.toLotId),
    startDate: DATE_RE.test(startDate) ? startDate : '',
    note: cleanText(input.note, 500).trim(),
    status,
  };
}

export function validateLotTransition(input: LotTransitionInput): ValidationResult<PreparedLotTransition> {
  const cleaned = prepareLotTransition(input);
  if (!cleaned.panelId) return { ok: false, code: 'missing-panel', message: 'Chọn Panel QC.' };
  if (!cleaned.fromLotId || !cleaned.toLotId) return { ok: false, code: 'missing-lots', message: 'Chọn đủ lô cũ và lô mới.' };
  if (cleaned.fromLotId === cleaned.toLotId) return { ok: false, code: 'same-lot', message: 'Lô cũ và lô mới phải khác nhau.' };
  return { ok: true, data: cleaned };
}


