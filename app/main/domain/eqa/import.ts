// Dạng chuẩn và kiểm tra một lần nhập kỳ ngoại kiểm (docs/Nghiệp vụ/EQA-PLAN-2026-10-28.md).
//
// Nguồn duy nhất là báo cáo PDF của trung tâm ngoại kiểm (`pdf-report.ts`):
// mỗi file một máy, nhiều file của cùng đợt được gộp bằng `mergeEqaSources`.
// Main KHÔNG tin dữ liệu renderer đã đọc: `checkEqaImport` ép kiểu, kiểm và
// tính lại toàn bộ trước khi xem trước lẫn khi ghi.
import {
  EQA_CLASS_LABEL, EQA_DEFAULT_CONFIG, EQA_PEER_LEVELS, canonicalEqaRound, eqaClass, eqaNormalize, eqaPct, eqaProviderCheck, eqaRoundZ, eqaRoundNumber, eqaSuggestTests, eqaZ,
  type EqaCatalogTest, type EqaClass, type EqaConfig, type EqaPeer, type EqaProviderCheck,
} from './evaluation';
import type { EqaImportPreview, EqaSourceFileDraft } from '../../../shared/qc-api';
import { validLocalDate } from '../local-date';

export interface EqaRoundInput {
  program: string; provider: string; programCode: string; unitCode: string;
  year: number | null; round: string; reportCode: string; reportDate: string; assignedLevel: string;
}

export interface EqaRowInput {
  zFromSummary?: boolean;
  instrumentId?: string;
  /** Vị trí trong nguồn ("tệp · trang 5"), để báo lỗi đúng chỗ. */
  ref: string;
  code: string; instrument: string; sample: string; unit: string;
  result: number | null; assigned: number | null; sigmaP: number | null; zProvider: number | null;
  /** Nhóm phương pháp và nhóm thiết bị ghi trên báo cáo. */
  method: string; peerGroup: string;
  peer: EqaPeer;
}

/** `errors` chặn ghi (đọc sai/thiếu, file khác đợt); `warnings` chỉ để người dùng kiểm lại. */
export interface EqaParsedSource { round: EqaRoundInput; rows: EqaRowInput[]; errors: string[]; warnings?: string[]; files?: EqaSourceFileDraft[];
  /** Ngày báo cáo là ngày tạo tệp vì báo cáo không ghi ngày phát hành. */
  reportDateFromFile?: boolean }

// ------------------------------------------------------------ ép kiểu

const text = (value: unknown, max = 200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function num(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const parsed = Number(/^-?\d+,\d+$/.test(raw) ? raw.replace(',', '.') : raw);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Ngày `YYYY-MM-DD` (nhận cả chuỗi ISO đầy đủ); chuỗi rỗng nếu không đọc được. */
export function eqaDate(value: unknown): string {
  const m = String(value ?? '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}

function year(value: unknown): number | null {
  const n = num(value);
  return n !== null && Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : null;
}

/** Khoá nhận diện một đợt: chương trình, đơn vị, tên đợt, năm. Cùng khoá thì
 * là các máy của cùng một đợt (mỗi máy một PDF). */
function eqaRoundSignature(r: EqaRoundInput): string {
  const code = eqaNormalize(r.programCode), unit = eqaNormalize(r.unitCode);
  const program = code && unit ? [code, unit] : [code, unit, eqaNormalize(r.program), eqaNormalize(r.provider)];
  return [...program, eqaNormalize(canonicalEqaRound(r.round)), r.year ?? ''].join('|');
}

/** Chia các file đã đọc thành từng đợt để nhập nhiều đợt một lần (ví dụ 12
 * sample RIQAS của một năm). Nhóm xếp theo năm rồi số thứ tự đợt; mỗi nhóm
 * giữ chỉ số file gốc. File không có dòng nào vẫn thành nhóm riêng để lỗi
 * đọc của nó không bị bỏ qua. */
export function groupEqaSources(sources: readonly EqaParsedSource[]): { key: string; round: EqaRoundInput; indices: number[] }[] {
  const groups = new Map<string, { key: string; round: EqaRoundInput; indices: number[] }>();
  sources.forEach((source, index) => {
    const key = source.rows.length ? eqaRoundSignature(source.round) : `file:${index}`;
    const group = groups.get(key);
    if (group) group.indices.push(index); else groups.set(key, { key, round: source.round, indices: [index] });
  });
  return [...groups.values()].sort((a, b) => (a.round.year ?? 0) - (b.round.year ?? 0)
    || eqaRoundNumber(a.round.round) - eqaRoundNumber(b.round.round) || a.round.round.localeCompare(b.round.round, 'vi'));
}

export function mergeEqaSources(sources: readonly EqaParsedSource[], names: readonly string[] = []): EqaParsedSource {
  const errors = sources.flatMap((source) => source.errors);
  const warnings = sources.flatMap((source) => source.warnings ?? []);
  const base = sources.find((source) => source.rows.length) ?? sources[0];
  if (!base) return { round: cleanRound(null), rows: [], errors: ['Chưa chọn file nào.'], warnings };
  const rows: EqaRowInput[] = [];
  sources.forEach((source, i) => {
    if (!source.rows.length) return;
    if (source !== base && eqaRoundSignature(source.round) !== eqaRoundSignature(base.round)) {
      errors.push(`${names[i] || `File ${i + 1}`}: thuộc đợt khác (${source.round.programCode || source.round.program} / ${source.round.round} / ${source.round.year ?? '?'}); không nhập file này.`);
      return;
    }
    rows.push(...source.rows);
  });
  const files = sources.flatMap(s => {
    const instrumentId = s.rows[0]?.instrumentId;
    if (!instrumentId || s.files?.length !== 1 || !s.rows.every(r => r.instrumentId === instrumentId)) return s.files || [];
    const { reportCode, reportDate, assignedLevel } = s.round;
    return [{ ...s.files[0], report: { instrumentId, samples: [...new Set(s.rows.map(r => r.sample))], reportCode, reportDate, assignedLevel,
      ...(s.reportDateFromFile !== undefined && { reportDateFromFile: s.reportDateFromFile }) } }];
  });
  return { round: base.round, rows, errors, warnings, ...(files.length ? { files } : {}) };
}

// ------------------------------------------------ kiểm tra tại main

export interface EqaCheckedRow extends EqaRowInput {
  testId: string | null;
  z: number | null; pct: number | null; zOfficial: number | null; cls: EqaClass | null;
  providerCheck: EqaProviderCheck;
  errors: string[]; warnings: string[];
}

export interface EqaPairCheck {
  code: string; instrument: string; instrumentId: string | null; testId: string | null;
  mappingIssue?: EqaImportPreview['pairs'][number]['mappingIssue']; suggestions: string[]; rows: number;
}

export interface EqaImportCheck {
  round: EqaRoundInput; roundErrors: string[]; rows: EqaCheckedRow[];
  pairs: EqaPairCheck[]; blocking: number;
}

export interface EqaCheckContext {
  tests: readonly EqaCatalogTest[];
  /** Ánh xạ khoá `eqaPairKey()` → `test_id` (đã lưu cộng với lựa chọn của lần nhập này). */
  mapping: ReadonlyMap<string, string>;
  config?: EqaConfig;
}

/** Khoá ánh xạ: mã thông số × tên máy, không phân biệt cách viết. */
export function eqaPairKey(code: string, instrument: string): string { return `${eqaNormalize(code)}|${eqaNormalize(instrument)}`; }

function cleanRound(raw: unknown): EqaRoundInput {
  const r = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  return {
    program: text(r.program), provider: text(r.provider), programCode: text(r.programCode, 60), unitCode: text(r.unitCode, 60),
    year: year(r.year), round: canonicalEqaRound(text(r.round, 40)), reportCode: text(r.reportCode, 60),
    reportDate: eqaDate(r.reportDate), assignedLevel: text(r.assignedLevel, 60),
  };
}

function cleanPeer(raw: unknown): EqaPeer {
  const p = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const out: EqaPeer = {};
  for (const level of EQA_PEER_LEVELS) {
    const q = p[level] && typeof p[level] === 'object' ? p[level] as Record<string, unknown> : null;
    if (q) out[level] = { mean: num(q.mean), sd: num(q.sd), cv: num(q.cv), n: num(q.n) };
  }
  return out;
}

function cleanRow(raw: unknown, index: number): EqaRowInput {
  const r = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  return {
    ref: text(r.ref, 120) || `dòng ${index + 1}`, code: text(r.code, 80), instrument: text(r.instrument, 120),
    instrumentId: text(r.instrumentId, 120) || undefined,
    ...(r.zFromSummary === true && { zFromSummary: true }),
    sample: text(r.sample, 40), unit: text(r.unit, 40), result: num(r.result), assigned: num(r.assigned), sigmaP: num(r.sigmaP),
    zProvider: num(r.zProvider), method: text(r.method, 120), peerGroup: text(r.peerGroup, 120), peer: cleanPeer(r.peer),
  };
}

const MAX_ROWS = 2000;
export const EQA_UNMAPPED_ERROR = 'chưa ánh xạ sang xét nghiệm trong danh mục';

/** Kiểm mỗi cặp mã và máy một lần cho tất cả các mẫu trong đợt.
 * Chỉ gắn testId vào dòng khi máy và xét nghiệm còn hợp lệ trong danh mục. */
function checkMappings(rows: EqaCheckedRow[], ctx: EqaCheckContext): EqaPairCheck[] {
  const testsById = new Map(ctx.tests.map((test) => [test.id, test]));
  const devices = new Map<string, Set<string>>();
  for (const test of ctx.tests) {
    const name = eqaNormalize(test.instrument_name);
    const ids = devices.get(name) ?? new Set<string>();
    ids.add(test.instrument_id);
    devices.set(name, ids);
  }

  const groups = new Map<string, EqaCheckedRow[]>();
  for (const row of rows) {
    if (!row.code || !row.instrument) continue;
    const key = eqaPairKey(row.code, row.instrument);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }

  const pairs: EqaPairCheck[] = [];
  const slots = new Map<string, { row: EqaCheckedRow; pair: EqaPairCheck }[]>();
  for (const [key, group] of groups) {
    const { code, instrument } = group[0];
    const ids = devices.get(eqaNormalize(instrument));
    // Bản nháp cũ chỉ có tên máy. Chỉ suy ra mã máy nếu tên khớp duy nhất.
    const inferred = ids?.size === 1 ? [...ids][0] : null;
    const selected = new Set(group.map((row) => row.instrumentId ?? inferred));
    const instrumentId = selected.size === 1 ? [...selected][0] : null;
    const mapped = ctx.mapping.get(key);
    const test = mapped && testsById.get(mapped);
    const pair: EqaPairCheck = {
      code, instrument, instrumentId, testId: null, rows: group.length,
      suggestions: instrumentId ? eqaSuggestTests(code, instrument, ctx.tests, instrumentId) : [],
    };
    pairs.push(pair);
    let reason = '';
    if (!ids) {
      reason = `Không tìm thấy xét nghiệm của máy ${instrument}. Kiểm tra lại máy và danh mục xét nghiệm.`;
    } else if (!instrumentId || !ids.has(instrumentId)) {
      reason = 'Không xác định được đúng máy trong danh mục xét nghiệm. Kiểm tra lại máy đã chọn.';
    } else if (mapped === undefined) {
      reason = EQA_UNMAPPED_ERROR;
    } else if (!test) {
      reason = 'Xét nghiệm đã chọn không còn trong danh mục. Vui lòng chọn lại.';
    } else if (test.instrument_id !== instrumentId) {
      reason = `Xét nghiệm ${test.name} thuộc máy ${test.instrument_name}. Chọn lại xét nghiệm của máy ${instrument}.`;
    } else if (!test.active) {
      reason = `Xét nghiệm ${test.name} hoặc máy ${instrument} đã ngừng sử dụng. Vui lòng chọn lại.`;
    } else {
      pair.testId = test.id;
    }
    if (reason && reason !== EQA_UNMAPPED_ERROR) pair.mappingIssue = 'invalid';

    const seen = new Map<string, string>();
    for (const row of group) {
      if (reason) row.errors.push(reason);
      row.testId = pair.testId;
      const sample = eqaNormalize(row.sample);
      if (seen.has(sample)) row.errors.push(`trùng mẫu ${row.sample || '(trống)'} với ${seen.get(sample)}`);
      else seen.set(sample, row.ref);
      if (!row.testId) continue;
      // Mỗi test_id đã thuộc đúng một máy. Những mẫu khác nhau có thể dùng chung xét nghiệm.
      const slot = `${row.testId}|${sample}`;
      const uses = slots.get(slot) ?? [];
      uses.push({ row, pair });
      slots.set(slot, uses);
    }
  }

  for (const uses of slots.values()) {
    if (uses.length < 2) continue;
    const codes = [...new Set(uses.map(({ pair }) => pair.code))];
    if (codes.length < 2) continue;
    const names = codes.length > 4 ? `${codes.slice(0, 3).join(', ')} và ${codes.length - 3} mã khác` : codes.join(', ');
    for (const { row, pair } of uses) {
      pair.mappingIssue = 'duplicate';
      row.errors.push(`Các mã ${names} cùng ánh xạ vào một xét nghiệm trên máy ${row.instrument}${row.sample ? `, mẫu ${row.sample}` : ''}. Chọn lại xét nghiệm cho mã bị gán nhầm.`);
    }
  }
  return pairs;
}

/** Kiểm toàn bộ một lần nhập: thông tin đợt, từng dòng, ánh xạ, đối chiếu z
 * với báo cáo (E-03) và tính z, xếp loại (E-01, E-04). `blocking` > 0 thì
 * không được ghi. */
export function checkEqaImport(input: { round?: unknown; rows?: unknown }, ctx: EqaCheckContext): EqaImportCheck {
  const config = ctx.config ?? EQA_DEFAULT_CONFIG;
  const round = cleanRound(input.round);
  const roundErrors: string[] = [];
  if (round.program.length < 3) roundErrors.push('Thiếu tên chương trình ngoại kiểm.');
  if (!round.round) roundErrors.push('Thiếu đợt ngoại kiểm.');
  if (round.year === null) roundErrors.push('Năm ngoại kiểm không hợp lệ.');
  if (round.reportDate && !validLocalDate(round.reportDate)) roundErrors.push('Ngày báo cáo ngoại kiểm không hợp lệ.');
  const rawRows = Array.isArray(input.rows) ? input.rows : [];
  if (!rawRows.length) roundErrors.push('Không có dòng kết quả nào.');
  if (rawRows.length > MAX_ROWS) roundErrors.push(`Một đợt nhận tối đa ${MAX_ROWS} dòng kết quả.`);

  const rows: EqaCheckedRow[] = rawRows.slice(0, MAX_ROWS).map((raw, i) => {
    const row = cleanRow(raw, i);
    const errors: string[] = [], warnings: string[] = [];
    if (row.zFromSummary) warnings.push('Thiếu z-score ở trang chi tiết. Dùng z-score nhà cung cấp từ bảng tổng hợp đã đối chiếu.');
    if (!row.code) errors.push('thiếu mã thông số');
    if (!row.instrument) errors.push('thiếu máy');
    if (row.result === null || row.assigned === null) errors.push('kết quả hoặc giá trị ấn định không phải số');
    if (row.sigmaP === null || !(row.sigmaP > 0)) errors.push('σp phải là số lớn hơn 0');
    const z = eqaZ(row.result, row.assigned, row.sigmaP);
    if (!errors.length && (z === null || !Number.isFinite(z * 100) || (row.zProvider !== null && !Number.isFinite(row.zProvider * 100)))) {
      errors.push('z vượt phạm vi tính toán, kiểm tra lại số liệu gốc');
    }
    const providerCheck = eqaProviderCheck(z, row.zProvider, config);
    const zOfficial = row.zProvider ?? z;
    const cls = zOfficial === null ? null : eqaClass(zOfficial, config);
    const pct = eqaPct(row.result, row.assigned);
    if (providerCheck === 'swapped') errors.push('z tính lại ngược dấu z trên báo cáo: đối chiếu kết quả và giá trị ấn định với báo cáo gốc');
    if (providerCheck === 'mismatch' && z !== null && row.zProvider !== null && cls) {
      const calculated = eqaClass(z, config);
      const calculatedText = eqaRoundZ(z).toFixed(2);
      const providerText = eqaRoundZ(row.zProvider).toFixed(2);
      const reason = calculated === cls
        ? `z tính lại (${calculatedText}) lệch z trên báo cáo (${providerText})`
        : `Khác xếp loại. PDF ghi ${EQA_CLASS_LABEL[cls]} (z = ${providerText}), tính lại là ${EQA_CLASS_LABEL[calculated]} (z = ${calculatedText})`;
      warnings.push(`${reason}. Kiểm tra giá trị ấn định, σp và kết quả trên báo cáo gốc.`);
    }
    return { ...row, testId: null, z, pct, zOfficial, cls, providerCheck, errors, warnings };
  });

  const pairs = checkMappings(rows, ctx);
  const blocking = roundErrors.length + rows.filter((row) => row.errors.length).length;
  return { round, roundErrors, rows, pairs, blocking };
}
