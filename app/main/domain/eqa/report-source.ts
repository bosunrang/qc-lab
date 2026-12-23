import type { EqaRoundView, EqaSourceFileDraft } from '../../../shared/qc-api';
import { eqaNormalize } from './evaluation';
import { validLocalDate } from '../local-date';

export const EQA_SOURCE_TYPES = ['import', 'append', 'reimport'];

interface SourcePayload {
  sampleSources?: SampleSource[];
  instrumentIds?: string[];
  reportCode?: string;
  reportDate?: string;
  sourceName?: string;
  assignedLevel?: string;
}

export function readEqaSource(json: string): SourcePayload {
  try {
    const data = JSON.parse(json);
    if (!data || typeof data !== 'object') return {};
    return {
      sampleSources: Array.isArray(data.sampleSources) ? data.sampleSources.filter(validSource) : undefined,
      instrumentIds: Array.isArray(data.instrumentIds) ? data.instrumentIds.filter((id: unknown) => typeof id === 'string') : undefined,
      reportCode: typeof data.reportCode === 'string' ? data.reportCode : undefined,
      reportDate: typeof data.reportDate === 'string' ? data.reportDate : undefined,
      sourceName: typeof data.sourceName === 'string' ? data.sourceName : undefined,
    };
  } catch { return {}; }
}

type SampleSource = Omit<NonNullable<EqaSourceFileDraft['report']>, 'samples'> & {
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
      || typeof r.reportDate !== 'string' || (r.reportDate && !validLocalDate(r.reportDate))) return null;
    for (const sample of r.samples) {
      if (typeof sample !== 'string' || sample.length > 40) return null;
      const key = slotKey(r.instrumentId, sample);
      const slot = slots.get(key);
      if (!slot || out.has(key)) return null;
      out.set(key, { ...slot, sourceName: file.fileName.trim(), sha256: file.sha256.toLowerCase(), reportCode: r.reportCode.trim(),
        reportDate: r.reportDate, assignedLevel: r.assignedLevel.trim() });
    }
  }
  return out.size === slots.size ? out : null;
}

/** Lượt mới nhất đứng trước. Giữ nguồn từng mẫu cũ khi chỉ thay một mẫu trong đợt. */
export function sourceIndex(decisions: readonly { payload_json: string }[]) {
  const slots = new Map<string, SampleSource>();
  const machines = new Map<string, SourcePayload>();
  for (const d of decisions) {
    const source = readEqaSource(d.payload_json);
    for (const row of source.sampleSources ?? []) {
      const key = slotKey(row.instrumentId, row.sample);
      if (!slots.has(key)) slots.set(key, row);
      if (!machines.has(row.instrumentId)) machines.set(row.instrumentId, row);
    }
    for (const id of source.instrumentIds ?? []) if (!machines.has(id)) machines.set(id, source);
  }
  return { slots, machines };
}

/** Dựng chỉ mục một lần khi cần tra nhiều mẫu của cùng một phiên bản đợt. */
export function createEqaSourceLookup({ round, decisions }: EqaRoundView) {
  const index = sourceIndex(decisions.filter(d => EQA_SOURCE_TYPES.includes(d.type)));
  return (instrumentId: string, sample?: string) => sourceFor(index, round, instrumentId, sample);
}

export function eqaReportSource(view: EqaRoundView, instrumentId: string, sample?: string) {
  return createEqaSourceLookup(view)(instrumentId, sample);
}

function sourceFor(index: ReturnType<typeof sourceIndex>, round: EqaRoundView['round'], instrumentId: string, sample?: string) {
  const slot = sample === undefined ? undefined : index.slots.get(slotKey(instrumentId, sample));
  const source = slot ?? index.machines.get(instrumentId);
  return {
    report_code: source?.reportCode ?? round.report_code,
    report_date: source?.reportDate ?? round.report_date,
    source_name: source?.sourceName ?? round.source_name,
    assigned_level: source?.assignedLevel ?? round.assigned_level,
  };
}

/** Tóm tắt để hiển thị, không dùng một PDF đại diện cho mọi mẫu trên phiếu. */
export function eqaSourceSummary(view: EqaRoundView, instrumentId?: string, lookup = createEqaSourceLookup(view)) {
  const items = view.results.filter(r => !instrumentId || r.instrument_id === instrumentId)
    .map(r => lookup(r.instrument_id, r.sample));
  const unique = (field: keyof typeof items[number]) => [...new Set(items.map(s => s[field]))];
  const codes = unique('report_code'), dates = unique('report_date'), names = unique('source_name'), levels = unique('assigned_level');
  const list = codes.length === 1 ? codes[0] : codes.map(c => c || '—').join(', ');
  return {
    report_code: codes.length > 1 && list.length > 40 ? 'Nhiều mã báo cáo' : list,
    report_date: dates.length === 1 ? dates[0] : '', multipleDates: dates.length > 1,
    source_name: names.length > 1 ? 'Nhiều tệp nguồn' : names[0] || '',
    assigned_level: levels.length > 1 ? 'Theo từng mẫu' : levels[0] || '',
  };
}
