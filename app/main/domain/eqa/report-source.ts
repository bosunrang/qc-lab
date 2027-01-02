import type { EqaRoundView, EqaSourceFileDraft } from '../../../shared/qc-api';
import { eqaNormalize } from './evaluation';
import { validLocalDate, viDate } from '../local-date';

export const EQA_SOURCE_TYPES = ['import', 'append', 'reimport'];

interface SourcePayload {
  sampleSources?: SampleSource[];
  instrumentIds?: string[];
  reportCode?: string;
  reportDate?: string;
  sourceName?: string;
  assignedLevel?: string;
  reportDateFromFile?: boolean;
  /** Mã băm của tệp duy nhất khi lượt nhập chưa ghi `sampleSources`. */
  onlySha256?: string;
}

export function readEqaSource(json: string): SourcePayload {
  try {
    const data = JSON.parse(json);
    if (!data || typeof data !== 'object') return {};
    // Lượt nhập cũ chưa ghi ngày lấy từ đâu: ngày báo cáo trùng ngày tạo của
    // chính tệp nguồn được coi là ngày của tệp, không phải ngày in trên báo cáo.
    const files: unknown[] = Array.isArray(data.sourceFiles) ? data.sourceFiles : [];
    const fromFile = (date: unknown, sha256?: unknown) => !!date && files.some((f) => {
      const file = f as Partial<EqaSourceFileDraft> | null;
      return file?.creationDate === date && (sha256 === undefined || file?.sha256 === sha256);
    });
    return {
      sampleSources: Array.isArray(data.sampleSources) ? data.sampleSources.filter(validSource).map((s: SampleSource) =>
        ({ ...s, reportDateFromFile: typeof s.reportDateFromFile === 'boolean' ? s.reportDateFromFile : fromFile(s.reportDate, s.sha256) })) : undefined,
      instrumentIds: Array.isArray(data.instrumentIds) ? data.instrumentIds.filter((id: unknown) => typeof id === 'string') : undefined,
      reportCode: typeof data.reportCode === 'string' ? data.reportCode : undefined,
      reportDate: typeof data.reportDate === 'string' ? data.reportDate : undefined,
      sourceName: typeof data.sourceName === 'string' ? data.sourceName : undefined,
      reportDateFromFile: fromFile(data.reportDate),
      onlySha256: !Array.isArray(data.sampleSources) && files.length === 1
        ? eqaPdfKey((files[0] ?? {}) as Partial<EqaSourceFileDraft>) || undefined : undefined,
    };
  } catch { return {}; }
}

export type SampleSource = Omit<NonNullable<EqaSourceFileDraft['report']>, 'samples'> & {
  sample: string; sourceName: string; sha256?: string;
};
function validSource(s: SampleSource) {
  return s && [s.instrumentId, s.sample, s.reportCode, s.reportDate, s.assignedLevel, s.sourceName].every(v => typeof v === 'string');
}

export const slotKey = (instrumentId: string, sample: unknown) => `${instrumentId}\u0000${eqaNormalize(sample)}`;

/** Mỗi cặp máy và mẫu có đúng một tệp. Không tự ghép theo vị trí hay tên tệp. */
export function importSources(files: EqaSourceFileDraft[] | undefined, slots: Map<string, { instrumentId: string; sample: string }>,
  round: { reportCode: string; reportDate: string; assignedLevel: string }, sourceName: string) {
  const out = new Map<string, SampleSource>();
  if (files !== undefined && (!Array.isArray(files) || files.length > 200 || !files.every(f => f &&
    typeof f.fileName === 'string' && f.fileName.trim() && f.fileName.length <= 300 &&
    typeof f.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(f.sha256) &&
    typeof f.creationDate === 'string' && (!f.creationDate || validLocalDate(f.creationDate))))) return null;
  if (!files?.some(f => f.report !== undefined)) {
    if (files && files.length > 1) return null;
    for (const [key, slot] of slots) out.set(key, { ...slot, reportCode: round.reportCode, reportDate: round.reportDate,
      assignedLevel: round.assignedLevel, sourceName: files?.[0]?.fileName.trim() || sourceName, sha256: files?.[0]?.sha256.toLowerCase() });
    return out;
  }
  for (const file of files) {
    const r = file.report;
    if (!r || typeof r.instrumentId !== 'string' || !Array.isArray(r.samples) || !r.samples.length || r.samples.length > slots.size
      || typeof r.reportCode !== 'string' || r.reportCode.length > 60 || typeof r.assignedLevel !== 'string' || r.assignedLevel.length > 60
      || typeof r.reportDate !== 'string' || (r.reportDate && !validLocalDate(r.reportDate))
      || (r.reportDateFromFile !== undefined && typeof r.reportDateFromFile !== 'boolean')) return null;
    for (const sample of r.samples) {
      if (typeof sample !== 'string' || sample.length > 40) return null;
      const key = slotKey(r.instrumentId, sample);
      const slot = slots.get(key);
      if (!slot || out.has(key)) return null;
      out.set(key, { ...slot, sourceName: file.fileName.trim(), sha256: file.sha256.toLowerCase(), reportCode: r.reportCode.trim(),
        reportDate: r.reportDate, assignedLevel: r.assignedLevel.trim(),
        ...(r.reportDateFromFile !== undefined && { reportDateFromFile: r.reportDateFromFile }) });
    }
  }
  return out.size === slots.size ? out : null;
}

/** Lượt mới nhất đứng trước. Giữ nguồn từng mẫu cũ khi chỉ thay một mẫu trong đợt. */
export function sourceIndex(decisions: readonly { payload_json: string }[]) {
  const slots = new Map<string, SampleSource>();
  const machines = new Map<string, SourcePayload>();
  /** Lượt nhập trước 23/12/2026: có mã băm của đúng một tệp và một máy, chưa ghi tệp theo mẫu. */
  const unsorted = new Map<string, SourcePayload & { sha256: string }>();
  for (const d of decisions) {
    const source = readEqaSource(d.payload_json);
    for (const row of source.sampleSources ?? []) {
      const key = slotKey(row.instrumentId, row.sample);
      if (!slots.has(key)) slots.set(key, row);
      if (!machines.has(row.instrumentId)) machines.set(row.instrumentId, row);
    }
    for (const id of source.instrumentIds ?? []) if (!machines.has(id)) machines.set(id, source);
    const only = source.instrumentIds?.length === 1 ? source.instrumentIds[0] : undefined;
    if (only && source.onlySha256 && !unsorted.has(only)) unsorted.set(only, { ...source, sha256: source.onlySha256 });
  }
  return { slots, machines, unsorted };
}

/** Dấu nhận ra cùng một tệp PDF. Mỗi báo cáo là kết quả của một máy nên không
 * xét theo máy: cùng tệp ở máy khác là chọn nhầm máy, không phải kết quả thứ
 * hai. Rỗng khi lượt nhập cũ thiếu mã băm. */
export const eqaPdfKey = (row: { sha256?: string }) => typeof row.sha256 === 'string' ? row.sha256.toLowerCase() : '';

/** Một PDF có thể chứa nhiều mẫu do trung tâm ghi sẵn, nhưng mỗi lượt nhập
 * chỉ chọn một bản của tệp đó, cho đúng một máy. */
export function repeatedEqaPdfFile(files: EqaSourceFileDraft[] | undefined): string | null {
  const seen = new Map<string, string>();
  for (const file of files ?? []) {
    if (!file.report) continue;
    const key = eqaPdfKey(file), machine = seen.get(key);
    if (machine !== undefined) return machine === file.report.instrumentId
      ? `Tệp PDF ${file.fileName} bị chọn lặp cho cùng một máy. Chỉ chọn một bản của mỗi báo cáo.`
      : `Tệp PDF ${file.fileName} đang chọn cho hai máy. Mỗi báo cáo là kết quả của một máy, hãy chọn đúng tệp cho từng máy.`;
    seen.set(key, file.report.instrumentId);
  }
  return null;
}

/** Khoá `slotKey` và mã của các mẫu được thay, theo từng tệp. */
export interface EqaSampleRename {
  instrumentId: string;
  /** Máy đang giữ tệp khi lần nhập này chuyển tệp sang máy khác. */
  fromInstrumentIds: string[];
  from: { slot: string; sample: string }[]; to: { slot: string; sample: string }[];
}

/** Tệp đã nhập trong đợt mà nay mang mã mẫu hoặc máy khác là sửa lựa chọn cũ:
 * mẫu mới thay mẫu cũ, không cộng thêm mẫu. `current` chỉ gồm các mẫu còn kết quả hiện hành.
 * Số mã cũ và mới phải bằng nhau, nếu không sẽ mất hoặc tính trùng một mẫu. */
export function eqaSampleRenames(incoming: ReadonlyMap<string, SampleSource>, current: ReadonlyMap<string, SampleSource>):
  { renames: EqaSampleRename[]; conflict: string | null } {
  const byFile = (rows: ReadonlyMap<string, SampleSource>) => {
    const out = new Map<string, Map<string, SampleSource>>();
    for (const [slot, row] of rows) {
      const key = eqaPdfKey(row);
      if (!key) continue;
      const group = out.get(key) ?? new Map<string, SampleSource>();
      out.set(key, group.set(slot, row));
    }
    return out;
  };
  const without = (rows: Map<string, SampleSource>, other: Map<string, SampleSource>) =>
    [...rows].filter(([slot]) => !other.has(slot)).map(([slot, row]) => ({ slot, sample: row.sample }));
  const stored = byFile(current);
  const renames: EqaSampleRename[] = [];
  for (const [key, rows] of byFile(incoming)) {
    const before = stored.get(key);
    if (!before) continue;
    const [file] = rows.values();
    const machines = new Set([...rows.values()].map(r => r.instrumentId)), from = without(before, rows);
    const fromInstrumentIds = [...new Set([...before.values()].map(r => r.instrumentId))].filter(id => !machines.has(id));
    // Dữ liệu cũ có thể còn đủ cả hai máy cho một tệp: nhập lại máy đúng thì bỏ máy kia.
    const fresh = without(rows, before), to = fresh.length || !fromInstrumentIds.length ? fresh : [...rows].map(([slot, row]) => ({ slot, sample: row.sample }));
    if (!to.length) continue;
    if (from.length !== to.length) return { renames: [], conflict: `Tệp PDF ${file.sourceName} đã được nhập trong cùng đợt với mã mẫu ${[...before.values()].map(r => r.sample || '(trống)').join(', ')}. Số mã mẫu mới phải bằng số mã được thay để tránh mất mẫu hoặc tính trùng.` };
    renames.push({ instrumentId: file.instrumentId, fromInstrumentIds, from, to });
  }
  return { renames, conflict: null };
}

/** Ngày muộn nhất trong phạm vi ký, tách ngày ghi trên báo cáo với ngày tạo
 * tệp. Tệp có thể được tạo lại sau khi phòng xét nghiệm đã nhận bản giấy. */
function latestReportDates(view: EqaRoundView) {
  const index = sourceIndex(view.decisions.filter(d => EQA_SOURCE_TYPES.includes(d.type)));
  let issued = '', file = '';
  for (const row of view.results) {
    const source = index.slots.get(slotKey(row.instrument_id, row.sample)) ?? index.machines.get(row.instrument_id);
    const day = source?.reportDate ?? view.round.report_date;
    if (!validLocalDate(day)) continue;
    if (source?.reportDateFromFile) { if (day > file) file = day; }
    else if (day > issued) issued = day;
  }
  return { issued, file };
}

/** Phiếu một đợt chỉ được nhận khi tất cả báo cáo thuộc phạm vi ký đã
 * phát hành. Không mượn ngày của máy khác. Ngày tạo tệp không phải ngày phát
 * hành nên không chặn, xem `eqaReviewDateNotice()`. */
export function eqaReviewDateError(view: EqaRoundView, received: string, communicated?: string) {
  if (!validLocalDate(received)) return null;
  const { issued } = latestReportDates(view);
  if (issued && received < issued) return { code: 'receivedDate', message: `Ngày nhận báo cáo không được trước ngày phát hành ${viDate(issued)} của báo cáo trong phạm vi ký.` };
  if (communicated && validLocalDate(communicated) && communicated < received)
    return { code: 'communicationDate', message: `Ngày truyền đạt không được trước ngày nhận báo cáo ${viDate(received)}.` };
  return null;
}

/** Lời nhắc trước khi ký khi ngày nhận sớm hơn ngày tạo tệp PDF. */
export function eqaReviewDateNotice(view: EqaRoundView, received: string): string | null {
  if (!validLocalDate(received)) return null;
  const { file } = latestReportDates(view);
  return file && received < file
    ? `Ngày nhận ${viDate(received)} sớm hơn ngày tạo tệp PDF ${viDate(file)}. Báo cáo không ghi ngày phát hành. Chỉ ký tiếp nếu ngày nhận đã đúng.` : null;
}

/** Dựng chỉ mục một lần khi cần tra nhiều mẫu của cùng một phiên bản đợt. */
export function createEqaSourceLookup({ round, decisions }: EqaRoundView) {
  const index = sourceIndex(decisions.filter(d => EQA_SOURCE_TYPES.includes(d.type)));
  return (instrumentId: string, sample?: string) => sourceFor(index, round, instrumentId, sample);
}

export function eqaReportSource(view: EqaRoundView, instrumentId: string, sample?: string) {
  return createEqaSourceLookup(view)(instrumentId, sample);
}

/** Dữ liệu cũ có thể đã nhập lại cùng PDF dưới mã mẫu, năm hoặc đợt khác. Xét
 * riêng từng máy và xét nghiệm trên mọi đợt đang dùng, chỉ đánh dấu bản sao có
 * cùng số đo và giá trị ấn định ở lượt nhập sau. Giữ đủ các mẫu gốc trên cùng một PDF. */
export function repeatedEqaPdfResults(views: readonly EqaRoundView[], testId: string): Set<string> {
  const active = new Map<string, { id: string; key: string; batch: string; at: string }>();
  for (const view of views) {
    const slotOf = (instrumentId: string, sample: string) => JSON.stringify([view.round.id, slotKey(instrumentId, sample)]);
    const results = new Map(view.results.filter(r => r.test_id === testId).map(r => [slotOf(r.instrument_id, r.sample), r]));
    for (const decision of view.decisions.filter(d => EQA_SOURCE_TYPES.includes(d.type)).reverse()) {
      for (const source of readEqaSource(decision.payload_json).sampleSources ?? []) {
        const slot = slotOf(source.instrumentId, source.sample);
        const result = results.get(slot);
        if (!result) continue;
        // Khi thay một mẫu, nguồn cũ của riêng mẫu ấy không còn là căn cứ.
        active.delete(slot);
        if (typeof source.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(source.sha256)) continue;
        active.set(slot, { id: result.id, key: JSON.stringify([eqaPdfKey(source), result.result, result.assigned]), batch: decision.id, at: decision.decided_at });
      }
    }
  }
  const first = new Map<string, string>();
  const repeated = new Set<string>();
  for (const { id, key, batch } of [...active.values()].sort((a, b) => a.at.localeCompare(b.at))) {
    if (!first.has(key)) first.set(key, batch);
    else if (first.get(key) !== batch) repeated.add(id);
  }
  return repeated;
}

function sourceFor(index: ReturnType<typeof sourceIndex>, round: EqaRoundView['round'], instrumentId: string, sample?: string) {
  const slot = sample === undefined ? undefined : index.slots.get(slotKey(instrumentId, sample));
  const source = slot ?? index.machines.get(instrumentId);
  return {
    report_code: source?.reportCode ?? round.report_code,
    report_date: source?.reportDate ?? round.report_date,
    /** Báo cáo không ghi ngày phát hành: `report_date` là ngày tạo tệp PDF. */
    date_from_file: !!source?.reportDateFromFile,
    source_name: source?.sourceName ?? round.source_name,
    assigned_level: source?.assignedLevel ?? round.assigned_level,
  };
}

/** Tóm tắt để hiển thị, không dùng một PDF đại diện cho mọi mẫu trên phiếu. */
export function eqaSourceSummary(view: EqaRoundView, instrumentId?: string, lookup = createEqaSourceLookup(view)) {
  const items = view.results.filter(r => !instrumentId || r.instrument_id === instrumentId)
    .map(r => lookup(r.instrument_id, r.sample));
  const unique = (field: Exclude<keyof typeof items[number], 'date_from_file'>) => [...new Set(items.map(s => s[field]))];
  const codes = unique('report_code'), dates = unique('report_date'), names = unique('source_name'), levels = unique('assigned_level');
  const list = codes.length === 1 ? codes[0] : codes.map(c => c || '—').join(', ');
  return {
    report_code: codes.length > 1 && list.length > 40 ? 'Nhiều mã báo cáo' : list,
    report_date: dates.length === 1 ? dates[0] : '', multipleDates: dates.length > 1,
    date_from_file: items.length > 0 && items.every(s => s.date_from_file),
    source_name: names.length > 1 ? 'Nhiều tệp nguồn' : names[0] || '',
    assigned_level: levels.length > 1 ? 'Theo từng mẫu' : levels[0] || '',
  };
}
