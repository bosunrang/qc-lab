import type { Instrument } from '../../../shared/qc-api';
import { eqaNormalize } from '../../../main/domain/eqa/evaluation';
import { groupEqaSources, mergeEqaSources, type EqaParsedSource } from '../../../main/domain/eqa/import';
import type { EqaPdfReport } from '../../../main/domain/eqa/pdf-report';

export interface ImportFile {
  report: EqaPdfReport;
  instrumentId: string;
  year: string;
  sample: string;
}

/** Lỗi/cảnh báo về năm của bộ đọc đã được người dùng xử lý ở bước chọn file. */
const YEAR_NOTICE = /không xác định được năm|không ghi năm/;
const withoutYearNotice = (messages: readonly string[] = []) => messages.filter((m) => !YEAR_NOTICE.test(m));

/** Gợi ý máy của PXN cho nhóm thiết bị ghi trên báo cáo ("Beckman DxC 700 AU"
 * → máy tên "DxC700"). Chỉ điền khi đúng một máy khớp. */
function suggestInstrument(group: string, instruments: readonly Instrument[]): string {
  const key = eqaNormalize(group);
  const hits = instruments.filter((i) => i.active && [i.name, i.model].map(eqaNormalize).some((name) => name.length >= 3 && key.includes(name)));
  return hits.length === 1 ? hits[0].id : '';
}

export function draftFiles(reports: readonly EqaPdfReport[], instruments: readonly Instrument[]): ImportFile[] {
  // VEQAS có thể thiếu năm. Gợi ý từ tệp cùng lượt chọn, vẫn cho phép sửa từng tệp.
  const fallback = reports.find(r => r.round.year)?.round.year;
  return reports.map(report => ({
    report,
    instrumentId: suggestInstrument(report.instrumentGroup, instruments),
    year: String(report.round.year ?? fallback ?? ''),
    sample: String(report.rows[0]?.sample ?? ''),
  }));
}

// Mỗi tệp có thể chứa nhiều thông số trên cùng một mẫu. Chỉ chặn khi mẫu
// của cùng máy và đợt xuất hiện ở hai tệp khác nhau.
function hasDuplicateSample(indices: number[], sources: EqaParsedSource[]) {
  const seen = new Map<string, number>();
  for (const index of indices) {
    for (const row of sources[index].rows) {
      if (!row.instrumentId) continue;
      const key = JSON.stringify([row.instrumentId, String(row.sample ?? '').trim().toLowerCase()]);
      if (seen.has(key) && seen.get(key) !== index) return true;
      seen.set(key, index);
    }
  }
  return false;
}

export function prepareFiles(files: readonly ImportFile[], instruments: readonly Instrument[]) {
  const names = new Map(instruments.map(i => [i.id, i.name]));
  const sources = files.map(({ report, instrumentId, year, sample }): EqaParsedSource => ({
    round: { ...report.round, year: Number(year) || null },
    rows: report.rows.map(row => ({
      ...row, instrumentId, instrument: names.get(instrumentId) ?? row.instrument,
      ...(report.samplePerFile ? { sample: sample.trim() } : {}),
    })),
    errors: withoutYearNotice(report.errors), warnings: withoutYearNotice(report.warnings), files: report.files,
    reportDateFromFile: report.reportDateFromFile,
  }));
  // Tệp không đọc được dòng nào chỉ hiện lỗi của nó, không giữ chân các tệp khác.
  const readable = files.flatMap((file, index) => file.report.rows.length ? [index] : []);
  const usable = readable.map(i => files[i]);
  const groups = groupEqaSources(readable.map(i => sources[i])).map(group => ({ ...group, indices: group.indices.map(i => readable[i]) }));
  const duplicateInstrument = groups.some(group => hasDuplicateSample(group.indices, sources));
  const sampleValid = usable.every(({ report, sample }) => !report.samplePerFile || (sample.trim().length > 0 && sample.trim().length <= 20));
  const yearValid = usable.every(({ year }) => Number.isInteger(Number(year)) && Number(year) >= 2000 && Number(year) <= 2100);
  const ready = usable.length > 0 && yearValid && sampleValid && usable.every(file => file.instrumentId) && !duplicateInstrument;

  function merge() {
    return groups.map(({ key, indices }) => {
      const fileNames = indices.map(i => files[i].report.fileName);
      return { key, source: mergeEqaSources(indices.map(i => sources[i]), fileNames), sourceName: fileNames.join(', ') };
    });
  }

  return { groups, readable: usable.length, duplicateInstrument, sampleValid, ready, fileErrors: sources.map(source => source.errors), merge };
}
