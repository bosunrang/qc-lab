// Handler phân hệ Ngoại kiểm (docs/Nghiệp vụ/EQA-PLAN-2026-10-28.md): xem trước và nhập
// một kỳ, huỷ kỳ, đọc danh sách, chi tiết và chuỗi theo xét nghiệm. Mọi phép
// tính (z, xếp loại, đối chiếu nhà cung cấp, tín hiệu chuỗi) chạy lại ở đây
// bằng `domain/eqa/*`; renderer chỉ gửi dữ liệu thô đã đọc từ báo cáo PDF.
import type { Db } from '../db/sqlite-like';
import { createEqaCorrectiveReader } from './eqa-corrective-reader';
import type {
  EqaAttentionRow, EqaDecisionRow, EqaImportInput, EqaImportPreview, EqaInstrumentGridRow, EqaInstrumentSummary, EqaResultRow, EqaRoundRow,
  EqaNceEvidence, EqaRoundView, EqaSeriesView, EqaProgramOption, EqaScheduleInstrument, EqaScheduleRow, EqaAssigneeOption, EqaWorkload, EqaReportScope,
} from '../../shared/qc-api';
import { daysBetween, eqaScheduleLocked, eqaScheduleStatus, eqaSubmittedDate, needsLoginReminder, validateEqaSchedule } from '../domain/eqa/schedule';
import { isAdminRole } from '../domain/page-roles';
import { isoLocalDate, validLocalDate, viDate } from '../domain/local-date';
import { cleanId, uid } from '../domain/text-utils';
import { sha256Hex } from '../domain/sha256';
import {
  EQA_CLASS_LABEL, EQA_DEFAULT_CONFIG, canonicalEqaRound, eqaCounts, eqaNormalize, eqaPeerComparison, eqaRoundNumber, eqaWithinTea,
  type EqaCatalogTest, type EqaClass, type EqaConfig, type EqaPeer,
} from '../domain/eqa/evaluation';
import { checkEqaImport, eqaPairKey, type EqaImportCheck } from '../domain/eqa/import';
import { eqaMissingInstruments } from '../domain/eqa/overview';
import { canUserAccessPage } from '../domain/page-roles';
import { pagePermsOf } from './access-gate';
import { eqaChainSignals, eqaCorrectiveStatus, eqaShownSignals } from '../domain/eqa/investigation';
import { EQA_SOURCE_TYPES, eqaPdfKey, eqaSampleRenames, importSources, repeatedEqaPdfFile, slotKey, sourceIndex, type EqaSampleRename, type SampleSource } from '../domain/eqa/report-source';
import { eqaAssignedUncertainty, eqaSeries, EQA_SERIES_DEFAULTS, EQA_SIGNAL_ORDER, type EqaSeriesPoint, type EqaSeriesResult } from '../domain/eqa/series';
import { type IpcResult, nowIso } from './shared';
import { checkEditVersion, writeCommand } from './write-command';
import { eqaNceSourceKey } from '../domain/eqa/source-key';
import { readEqaRecordLinks } from '../db/eqa-record-links';
import { operationalTeaResolver } from '../db/operational-tea';
import { createEqaReportHandlers, roundReviewState } from './eqa-report-handlers';
import { withoutPaperEvidence } from './eqa-paper-evidence';

const fail = <T>(code: string, message: string): IpcResult<T> => ({ ok: false, error: { code, message } });
const objectInput = (value: unknown): Record<string, unknown> => value && typeof value === 'object' ? value as Record<string, unknown> : {};
const text = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);
const parseJson = <T>(raw: string, fallback: T): T => { try { return JSON.parse(raw || '') as T; } catch { return fallback; } };

/** Hai màn chi tiết dùng cùng căn cứ lưu ý; không đổi xếp loại nhà cung cấp. */
function resultChecks(row: Pick<EqaResultRow, 'result' | 'assigned' | 'sigma_p' | 'provider_check'>, peer: EqaPeer, warnings: string[]): Pick<EqaResultRow, 'assigned_check' | 'provider_check' | 'warnings'> {
  const check = eqaAssignedUncertainty(row.result, row.assigned, row.sigma_p, peer);
  return { provider_check: row.provider_check, warnings,
    assigned_check: check ? { level: check.level, n: check.n, u: check.u, ratio: check.ratio, uncertain: check.uncertain, z_prime: check.zPrime } : null };
}

/** Giải TEa ngay tại đơn vị của báo cáo, vì giá trị ấn định theo đơn vị đó.
 * Số liệu PDF và điểm nhà cung cấp luôn giữ nguyên. */
function eqaTea(teaOf: ReturnType<typeof operationalTeaResolver>, testId: string, assigned: number, unit: string) {
  const resolved = teaOf(testId, assigned, null, unit);
  const detail = resolved?.criterionDetail;
  const tea_note = detail?.unitMismatch
    ? `Không đánh giá được TEa tuyệt đối. Đơn vị báo cáo (${unit || 'trống'}) chưa quy đổi được theo giới hạn ${detail.unit || 'chưa rõ đơn vị'}.`
    : detail?.convertedFrom && detail.rule !== 'percent' && resolved?.value != null
      ? `Đã quy đổi giới hạn TEa tuyệt đối từ ${detail.convertedFrom} sang ${detail.unit}.` : '';
  return { tea_pct: resolved?.value ?? null, tea_note };
}

/** Phần đã dựng trong MỘT lần đọc nhiều đợt (phiếu cả năm, hàng chờ khắc phục).
 * Nơi gọi tạo mới cho từng lần đọc, không giữ qua các lần ghi. */
export interface EqaReadCache {
  /** Xét nghiệm → mã kết quả → điểm của chuỗi. */
  trends?: Map<string, Map<string, EqaSeriesPoint>>;
  teaOf?: ReturnType<typeof operationalTeaResolver>;
  /** Chương trình và năm → đợt → máy chưa có báo cáo. */
  missing?: Map<string, Map<string, EqaRoundRow['missing_instruments']>>;
}

/** Các bảng một lần ghi ngoại kiểm có thể đổi; renderer nghe `eqa_rounds`. */
const EQA_TABLES = ['eqa_programs', 'eqa_test_map', 'eqa_rounds', 'eqa_results', 'eqa_decisions'];

interface RoundRecord {
  id: string; program_id: string; year: number; round: string; status: string; version: number; row_version: number;
  report_code: string; report_date: string; assigned_level: string;
}

function readEqaConfig(db: Db): EqaConfig {
  const row = db.prepare("SELECT value FROM app_meta WHERE key='eqaConfig'").get() as { value: string } | undefined;
  const raw = parseJson<Record<string, unknown>>(row?.value ?? '', {});
  const pick = (key: keyof EqaConfig, min: number, max: number) => {
    const n = Number(raw[key]);
    return Number.isFinite(n) && n >= min && n <= max ? n : EQA_DEFAULT_CONFIG[key];
  };
  const zWarn = pick('zWarn', 0.5, 5), zReject = pick('zReject', 1, 10);
  return { zWarn, zReject: zReject > zWarn ? zReject : EQA_DEFAULT_CONFIG.zReject };
}

export function createEqaHandlers(db: Db) {
  function catalogTests(): EqaCatalogTest[] {
    const rows = db.prepare(`SELECT t.id, t.name, t.display_name, t.standard_name, t.abbreviation, t.aliases_json, t.instrument_id, (t.active AND i.active) AS active,
      i.name AS instrument_name, i.model AS instrument_model FROM tests t JOIN instruments i ON i.id=t.instrument_id`).all() as
      { id: string; name: string; display_name: string; standard_name: string; abbreviation: string; aliases_json: string; instrument_id: string; active: number; instrument_name: string; instrument_model: string }[];
    return rows.map((row) => ({
      id: row.id, name: row.name, display_name: row.display_name, standard_name: row.standard_name, abbreviation: row.abbreviation,
      aliases: parseJson<unknown[]>(row.aliases_json, []).filter((a): a is string => typeof a === 'string'),
      instrument_id: row.instrument_id, instrument_name: row.instrument_name, instrument_model: row.instrument_model, active: !!row.active,
    }));
  }

  /** Ưu tiên đúng cặp mã chương trình và đơn vị. Lịch lập trước khi có PDF
   * có thể thiếu mã, chỉ ghép theo tên nếu các mã đã biết không mâu thuẫn. */
  function matchingPrograms(round: Record<string, unknown>) {
    const rows = db.prepare('SELECT id, name, provider, program_code, unit_code FROM eqa_programs').all() as { id: string; name: string; provider: string; program_code: string; unit_code: string }[];
    const code = eqaNormalize(round.programCode), unit = eqaNormalize(round.unitCode);
    if (code && unit) {
      const exact = rows.filter((row) => eqaNormalize(row.program_code) === code && eqaNormalize(row.unit_code) === unit);
      if (exact.length) return exact;
    }
    const name = eqaNormalize(round.program), provider = eqaNormalize(round.provider);
    const named = rows.filter((row) => eqaNormalize(row.name) === name
      && (!code || !row.program_code || eqaNormalize(row.program_code) === code)
      && (!unit || !row.unit_code || eqaNormalize(row.unit_code) === unit));
    // Đơn vị tổ chức không bắt buộc khi lên lịch. Nếu chưa rõ đơn vị,
    // trả đủ ứng viên để chặn trường hợp nhập nhằng, không chọn dòng đầu.
    if (!provider) return named;
    const sameProvider = named.filter(row => eqaNormalize(row.provider) === provider);
    return sameProvider.length ? sameProvider : named.filter(row => !row.provider.trim());
  }

  /** Khoá thay kết quả trong một kỳ: máy + mẫu (R02 rà soát 10/11/2026). Một
   * đợt VEQAS gồm nhiều mẫu, mỗi mẫu một tệp PDF (N-16 trong
   * `docs/Nghiệp vụ/EQA-REVIEW-2026-10-28.md`): nhập mẫu khác của cùng máy là bổ sung,
   * chỉ nhập lại đúng mẫu đã có mới là thay. */

  interface LiveSlot { label: string; instrumentId: string; sample: string }
  /** Máy + mẫu của các kết quả đang hiện hành trong một kỳ, theo `slotKey`. */
  function currentSlots(round: RoundRecord): Map<string, LiveSlot> {
    const rows = db.prepare(`SELECT DISTINCT t.instrument_id, i.name, e.sample FROM eqa_results e JOIN tests t ON t.id=e.test_id JOIN instruments i ON i.id=t.instrument_id
      WHERE e.round_id=? AND e.version=?`).all(round.id, round.version) as { instrument_id: string; name: string; sample: string }[];
    return new Map(rows.map((row) => [slotKey(row.instrument_id, row.sample),
      { label: row.sample ? `${row.name} (mẫu ${row.sample})` : row.name, instrumentId: row.instrument_id, sample: row.sample }]));
  }

  /** Máy của các kết quả đang hiện hành trong một kỳ (id → tên). */
  function currentInstruments(round: RoundRecord): Map<string, string> {
    const rows = db.prepare(`SELECT DISTINCT t.instrument_id, i.name FROM eqa_results e JOIN tests t ON t.id=e.test_id JOIN instruments i ON i.id=t.instrument_id
      WHERE e.round_id=? AND e.version=?`).all(round.id, round.version) as { instrument_id: string; name: string }[];
    return new Map(rows.map((row) => [row.instrument_id, row.name]));
  }

  function matchingRounds(programId: string | undefined, year: number | null, round: string): RoundRecord[] {
    if (!programId || year === null) return [];
    const rows = db.prepare('SELECT id, program_id, year, round, status, version, row_version, report_code, report_date, assigned_level FROM eqa_rounds WHERE program_id=? AND year=?').all(programId, year) as unknown as RoundRecord[];
    const matches = rows.filter((row) => eqaNormalize(canonicalEqaRound(row.round)) === eqaNormalize(round));
    const active = matches.filter(r => r.status === 'open');
    return active.length ? active : matches;
  }

  function sourceHistory(roundId: string) {
    return sourceIndex(db.prepare(`SELECT payload_json FROM eqa_decisions WHERE round_id=? AND type IN ('import','append','reimport')
      ORDER BY decided_at DESC, rowid DESC`).all(roundId) as { payload_json: string }[]);
  }

  /** Nguồn của các mẫu còn kết quả hiện hành. Lịch sử vẫn giữ mã mẫu đã được thay. */
  function liveSources(index: ReturnType<typeof sourceIndex>, slots: ReadonlyMap<string, LiveSlot>) {
    const live = new Map([...index.slots].filter(([slot]) => slots.has(slot)));
    // Lượt nhập cũ chỉ ghi mã băm theo máy. Suy ra mẫu khi máy đó còn đúng một
    // mẫu chưa rõ nguồn; nhiều hơn thì không đoán tệp nào của mẫu nào.
    for (const [instrumentId, file] of index.unsorted) {
      const open = [...slots].filter(([slot]) => !live.has(slot) && slot.startsWith(slotKey(instrumentId, '')));
      if (open.length !== 1) continue;
      const [slot, { sample }] = open[0];
      live.set(slot, { instrumentId, sample, sha256: file.sha256, sourceName: file.sourceName ?? '',
        reportCode: file.reportCode ?? '', reportDate: file.reportDate ?? '', assignedLevel: '' });
    }
    return live;
  }

  /** Nơi các tệp này đang được dùng ở đợt khác chưa huỷ, theo mã băm. Năm
   * và đợt do người nhập sửa được nên không dựa vào chúng để nhận ra bản trùng. */
  function pdfInOtherRounds(sources: Iterable<SampleSource>, exceptRoundId = ''): Map<string, string> {
    const wanted = new Set<string>(), hashes = new Set<string>();
    for (const row of sources) {
      const key = eqaPdfKey(row);
      if (key) { wanted.add(key); hashes.add(row.sha256!.toLowerCase()); }
    }
    const found = new Map<string, string>();
    const find = db.prepare(`SELECT DISTINCT d.round_id AS id FROM eqa_decisions d JOIN eqa_rounds r ON r.id=d.round_id
      WHERE r.status='open' AND r.id<>? AND d.type IN ('import','append','reimport') AND instr(lower(d.payload_json), ?)>0`);
    const ids = new Set([...hashes].flatMap(hash => (find.all(exceptRoundId, hash) as { id: string }[]).map(row => row.id)));
    for (const id of ids) {
      const round = db.prepare('SELECT r.*, p.name AS program_name FROM eqa_rounds r JOIN eqa_programs p ON p.id=r.program_id WHERE r.id=?').get(id) as unknown as RoundRecord & { program_name: string };
      const slots = currentSlots(round);
      for (const row of liveSources(sourceHistory(id), slots).values()) {
        const key = eqaPdfKey(row);
        if (wanted.has(key)) found.set(key, `${round.program_name} · ${round.round}/${round.year} (${slots.get(slotKey(row.instrumentId, row.sample))?.label})`);
      }
    }
    return found;
  }

  /** Ánh xạ đã lưu của chương trình, đè bằng lựa chọn của lần nhập này. */
  function mappingFor(programId: string | undefined, input: EqaImportInput) {
    const saved = new Map<string, string>();
    if (programId) {
      const rows = db.prepare(`SELECT m.pair_key, m.code, m.test_id, i.name FROM eqa_test_map m LEFT JOIN tests t ON t.id=m.test_id
        LEFT JOIN instruments i ON i.id=t.instrument_id WHERE m.program_id=?`).all(programId) as { pair_key: string; code: string; test_id: string; name: string | null }[];
      for (const row of rows) saved.set(row.pair_key, row.test_id);
      // Ánh xạ lưu theo tên máy lúc nhập. Máy đã đổi tên thì dùng tiếp dưới tên mới.
      for (const row of rows) {
        const key = eqaPairKey(row.code, row.name ?? '');
        if (row.name && !saved.has(key)) saved.set(key, row.test_id);
      }
    }
    const draft = new Map<string, string>();
    for (const item of Array.isArray(input.mappings) ? input.mappings : []) {
      const m = objectInput(item), testId = cleanId(m.testId);
      // Kiểm cả lựa chọn không còn hợp lệ, tránh âm thầm quay về ánh xạ đã lưu.
      draft.set(eqaPairKey(text(m.code, 80), text(m.instrument, 120)), testId);
    }
    return { saved, draft, mapping: new Map([...saved, ...draft]) };
  }

  interface Prepared {
    mappingFingerprint: string; usesSavedMapping: boolean;
    completeProvider: boolean;
    input: EqaImportInput; check: EqaImportCheck; programId: string | undefined; existing: RoundRecord | undefined;
    /** Máy đang có kết quả hiện hành trong kỳ (id → tên) và nhãn máy + mẫu mà lần nhập này thay kết quả. */
    present: Map<string, string>; replaces: string[];
    /** Máy + mẫu (`slotKey`) của các dòng trong lần nhập này. */
    incoming: Set<string>;
    /** Máy của các dòng trong lần nhập này. */
    sampleSources: ReturnType<typeof importSources>;
    changedRows: EqaImportCheck['rows'];
    incomingInstruments: string[];
    /** Tệp đã nhập trong đợt nay mang mã mẫu khác. */
    renames: EqaSampleRename[];
    /** Mẫu giữ nguyên, chỉ đổi cách viết mã. */
    respelled: EqaSampleRename[];
    /** Mẫu cũ không chuyển sang phiên bản mới: đã đổi mã, hoặc tệp đang dùng ở đợt khác. */
    leaving: Set<string>;
    /** Nhãn các mẫu bỏ lại vì tệp đang dùng ở đợt khác. */
    dropped: string[];
    /** Đợt đang dùng và mọi dòng nhập trùng khớp kết quả hiện hành: lưu lại không tạo phiên bản mới. */
    unchanged: boolean;
  }

  /** Nội dung số liệu của một dòng, để so lần nhập lại với kết quả đang lưu.
   * Máy đã nằm trong mã xét nghiệm, không so tên máy vì tên có thể đổi. */
  const rowContent = (r: readonly unknown[]) => JSON.stringify(r.map((v) => (typeof v === 'string' ? v.trim() : v ?? null)));

  function prepare(raw: unknown): Prepared {
    const input = objectInput(objectInput(raw).data) as unknown as EqaImportInput;
    const tests = catalogTests();
    const programs = matchingPrograms(objectInput(input.round));
    const program = programs.length === 1 ? programs[0] : undefined;
    const programId = program?.id;
    const { saved, draft, mapping } = mappingFor(programId, input);
    const check = checkEqaImport({ round: input.round, rows: input.rows }, { tests, mapping, config: readEqaConfig(db) });
    // Cả lựa chọn hiển thị và ánh xạ gốc đều phải còn đúng. Đổi mã của máy
    // không thuộc lần nhập này không làm mất hiệu lực bản xem trước.
    const pairs = check.pairs.map(p => {
      const key = eqaPairKey(p.code, p.instrument);
      return [key, p.instrumentId, p.testId, saved.get(key) ?? null] as const;
    });
    const completeProvider = !!program && !program.provider.trim() && !!check.round.provider;
    const mappingFingerprint = sha256Hex(JSON.stringify([programId, pairs]));
    const usesSavedMapping = pairs.some(([key]) => !draft.has(key));
    if (programs.length > 1) {
      check.roundErrors.push('Báo cáo khớp với nhiều chương trình ngoại kiểm. Đối chiếu đơn vị tổ chức, mã chương trình và mã đơn vị trước khi nhập.');
      check.blocking++;
    }
    // Ngày in trên báo cáo ở tương lai là đọc sai hoặc đồng hồ máy tính sai. Ngày
    // tạo tệp không phải ngày phát hành nên không xét ở đây.
    const today = isoLocalDate();
    const issued = (Array.isArray(input.sourceFiles) ? input.sourceFiles : []).flatMap(f => f?.report ? [f.report] : []);
    const future = (issued.length ? issued.filter(r => !r.reportDateFromFile).map(r => r.reportDate) : [check.round.reportDate])
      .find(date => validLocalDate(date) && date > today);
    if (future) {
      check.roundErrors.push(`Ngày báo cáo ${viDate(future)} sau hôm nay. Đối chiếu ngày trên báo cáo và ngày giờ của máy tính trước khi nhập.`);
      check.blocking++;
    }
    const matches = matchingRounds(programId, check.round.year, check.round.round);
    if (matches.length > 1) {
      check.roundErrors.push(`Có nhiều đợt trùng định danh (${matches.map(r => r.round).join(', ')}). Kiểm tra các báo cáo cũ trước khi nhập.`);
      check.blocking++;
    }
    const existing = matches[0];
    // Một kỳ gom kết quả của nhiều máy và nhiều mẫu (báo cáo PDF: mỗi máy, mỗi
    // mẫu một file). Nhập máy hoặc mẫu mới là bổ sung; chỉ kết quả của đúng
    // máy + mẫu đã có mới bị thay. Mở lại đợt đã huỷ cũng giữ kết quả các máy
    // khác của phiên bản cuối (E-13), lần nhập chỉ thay đúng máy + mẫu của nó.
    const present = existing ? currentInstruments(existing) : new Map<string, string>();
    const slots = existing ? currentSlots(existing) : new Map<string, LiveSlot>();
    const instrumentOf = new Map(tests.map((t) => [t.id, t.instrument_id]));
    const targets = new Map<string, { instrumentId: string; sample: string }>();
    const keyOf = (row: EqaImportCheck['rows'][number]) => slotKey(instrumentOf.get(row.testId ?? '') ?? '', row.sample);
    const grouped = new Map<string, string[]>();
    for (const row of check.rows) {
      const instrumentId = instrumentOf.get(row.testId ?? '');
      if (!instrumentId) continue;
      const key = keyOf(row);
      targets.set(key, { instrumentId, sample: row.sample });
      const values = grouped.get(key) ?? [];
      values.push(rowContent([row.testId, row.code, row.sample, row.unit, row.result, row.assigned, row.sigmaP, row.zProvider, row.method, row.peerGroup, JSON.stringify(row.peer)]));
      grouped.set(key, values);
    }
    const sampleSources = importSources(input.sourceFiles, targets, check.round, text(input.sourceName, 200));
    const incoming = new Set(targets.keys());
    // Kiểm cả khi toàn bộ mã mẫu đều mới. Khi mở lại đợt đã huỷ, các
    // mẫu cũ vẫn được chuyển tiếp sang phiên bản mới nên cũng cần đối chiếu.
    const index = existing && sampleSources && !check.blocking ? sourceHistory(existing.id) : sourceIndex([]);
    const renames: EqaSampleRename[] = [], leaving = new Set<string>(), dropped: string[] = [];
    if (sampleSources && !check.blocking) {
      const current = liveSources(index, slots);
      const matched = eqaSampleRenames(sampleSources, current);
      // Tệp đang nằm đúng mẫu trong đợt còn mở thì không phải nhập thêm. Mở lại
      // đợt đã huỷ làm mọi mẫu của đợt có hiệu lực trở lại nên phải xét cả.
      const entering = [...sampleSources].filter(([slot, row]) => existing?.status !== 'open' || !current.has(slot) || eqaPdfKey(current.get(slot)!) !== eqaPdfKey(row)).map(([, row]) => row);
      const carried = existing && existing.status !== 'open' ? [...current].filter(([slot]) => !sampleSources.has(slot)) : [];
      const elsewhere = pdfInOtherRounds([...entering, ...carried.map(([, row]) => row)], existing?.id);
      const used = entering.find(row => elsewhere.has(eqaPdfKey(row)));
      const conflict = repeatedEqaPdfFile(input.sourceFiles) ?? matched.conflict ?? (used
        ? `Tệp PDF ${used.sourceName} đã được nhập ở ${elsewhere.get(eqaPdfKey(used))}. Kiểm tra lại máy, năm và đợt. Nếu đợt kia nhập sai, huỷ đợt đó trước rồi nhập lại để tránh tính trùng.` : null);
      if (conflict) {
        check.roundErrors.push(conflict);
        check.blocking++;
      } else {
        renames.push(...matched.renames);
        for (const { from } of renames) for (const { slot } of from) if (!incoming.has(slot)) leaving.add(slot);
        for (const [slot, row] of carried) {
          const place = elsewhere.get(eqaPdfKey(row));
          if (!place || leaving.has(slot)) continue;
          leaving.add(slot);
          dropped.push(`${slots.get(slot)?.label}: tệp đang dùng ở ${place}`);
        }
      }
    }
    const renamedSlots = new Set(renames.flatMap(({ to }) => to.map(({ slot }) => slot)));
    // Khi nhập nhiều tệp, loại riêng từng mẫu trùng khớp. Không làm mất hiệu lực phiếu của máy không đổi.
    if (existing?.status === 'open' && sampleSources && !check.blocking && [...incoming].some(key => slots.has(key))) {
      const stored = new Map<string, string[]>();
      const rows = db.prepare(`SELECT e.test_id,e.code,e.sample,e.unit,e.result,e.assigned,e.sigma_p,e.z_provider,e.method,e.peer_group,e.peer_json,t.instrument_id
        FROM eqa_results e JOIN tests t ON t.id=e.test_id WHERE e.round_id=? AND e.version=?`).all(existing.id, existing.version) as Record<string, unknown>[];
      for (const r of rows) {
        const key = slotKey(String(r.instrument_id), r.sample);
        const values = stored.get(key) ?? [];
        values.push(rowContent([r.test_id, r.code, r.sample, r.unit, r.result, r.assigned, r.sigma_p, r.z_provider, r.method, r.peer_group, r.peer_json]));
        stored.set(key, values);
      }
      for (const [key, source] of sampleSources) {
        // Mẫu nhận tệp của mã khác luôn là thay đổi, dù số liệu tình cờ giống nhau.
        if (renamedSlots.has(key)) continue;
        const old = index.slots.get(key) ?? index.machines.get(source.instrumentId);
        if ((old?.reportCode ?? existing.report_code) !== source.reportCode || (old?.reportDate ?? existing.report_date) !== source.reportDate
          || (old?.assignedLevel ?? existing.assigned_level) !== source.assignedLevel) continue;
        const before = stored.get(key)?.sort();
        const next = grouped.get(key)!.sort();
        if (before && before.length === next.length && before.every((value, i) => value === next[i])) incoming.delete(key);
      }
    }
    const changedRows = check.rows.filter(row => incoming.has(keyOf(row)));
    const incomingInstruments = [...new Set([...incoming].map(key => targets.get(key)!.instrumentId))].sort();
    const replaces = [...slots].filter(([key]) => incoming.has(key)).map(([, { label }]) => label);
    // Cùng một mẫu nhưng đổi cách viết mã ("09-01" thành "0901"): hồ sơ NCE nhận
    // ra kết quả theo mã viết nguyên văn nên cũng phải chuyển theo.
    const respelled = [...slots].flatMap(([slot, { instrumentId, sample }]): EqaSampleRename[] => {
      const next = incoming.has(slot) && !renamedSlots.has(slot) ? targets.get(slot)!.sample : sample;
      return next === sample ? [] : [{ instrumentId, fromInstrumentIds: [], from: [{ slot, sample }], to: [{ slot, sample: next }] }];
    });
    const unchanged = !!existing && !check.blocking && !!sampleSources && targets.size > 0 && !incoming.size;
    return { input, check, programId, completeProvider, existing, present, replaces, incoming, incomingInstruments, renames, respelled, leaving, dropped, sampleSources, changedRows, unchanged, mappingFingerprint, usesSavedMapping };
  }

  /** Nhập vào kỳ đã có cần lý do khi thay kết quả của máy đã có hoặc mở lại kỳ đã huỷ. */
  // Chỉ thay số liệu của máy + mẫu đã có hoặc mở lại đợt đã huỷ mới cần lý do.
  // Bổ sung máy/mẫu mới vào đợt đã ký không sửa số liệu đã xem xét (N-08, kế
  // hoạch 2c, chốt 17/11/2026): bản ký riêng từng máy giữ hiệu lực.
  const needsReason = (p: Prepared) => !!p.existing && !p.unchanged && (p.existing.status !== 'open' || p.replaces.length > 0 || p.renames.length > 0);

  const renameLabels = (p: Prepared) => p.renames.map(({ instrumentId, fromInstrumentIds, from, to }) => {
    const names = (items: readonly { sample: string }[]) => items.map(({ sample }) => sample || '(trống)').join(', ');
    const [instrument, ...others] = instrumentNames([instrumentId, ...fromInstrumentIds]);
    return { instrument, from: names(from), to: names(to), ...(others.length && { from_instrument: others.join(', ') }) };
  });

  /** Hồ sơ NCE nhận ra kết quả ngoại kiểm qua khoá có mã mẫu. Khi chỉ sửa mã mẫu,
   * chuyển khoá sang kết quả mới để không đòi lập hồ sơ thứ hai và Bias vẫn
   * theo kết luận điều tra. Ảnh chụp căn cứ trong hồ sơ giữ nguyên. Hồ sơ của
   * máy nhập nhầm không chuyển theo vì đã điều tra trên nội kiểm của máy khác. */
  function moveNceSourceKeys(roundId: string, renames: readonly EqaSampleRename[]): boolean {
    const view = getEqaRound(roundId)!;
    const moves: { id: string; key: string }[] = [];
    const { links } = readEqaRecordLinks(db);
    const covered = new Map<string, Map<string, string>>();
    for (const { from, to } of renames.filter(r => !r.fromInstrumentIds.length)) for (const result of view.results) {
      if (!to.some(({ slot }) => slot === slotKey(result.instrument_id, result.sample))) continue;
      for (const { sample } of from) {
        const old = eqaNceSourceKey({ round: view.round, result: { ...result, sample } });
        const record = links.get(old);
        if (!record) continue;
        const key = eqaNceSourceKey({ round: view.round, result });
        if (record.own) moves.push({ id: record.id, key });
        else covered.set(record.id, (covered.get(record.id) ?? new Map()).set(old, key));
      }
    }
    const taken = db.prepare("SELECT 1 FROM nce_records WHERE eqa_source_key=? AND status<>'cancelled'");
    let moved = false;
    for (const { id, key } of moves) {
      if (taken.get(key)) continue;
      db.prepare('UPDATE nce_records SET eqa_source_key=? WHERE id=?').run(key, id);
      moved = true;
    }
    // Mẫu đi cùng đổi mã thì hồ sơ vẫn bao nó. Chỉ đổi khoá tra, không đổi số liệu đã chụp.
    for (const [id, keys] of covered) {
      const row = db.prepare('SELECT eqa_snapshot_json FROM nce_records WHERE id=?').get(id) as { eqa_snapshot_json: string };
      const snapshot = JSON.parse(row.eqa_snapshot_json) as EqaNceEvidence;
      const covered_keys = snapshot.covered_keys?.map(key => keys.get(key) ?? key);
      db.prepare('UPDATE nce_records SET eqa_snapshot_json=? WHERE id=?').run(JSON.stringify({ ...snapshot, covered_keys }), id);
      moved = true;
    }
    return moved;
  }

  /** Đợt đang có phiếu sơ khởi/phân tích "Tất cả máy" ký trên phiên bản hiện hành:
   * bổ sung máy làm phiếu đó cần ký lại để bao gồm máy mới. */
  const reviewedAllMachines = (p: Prepared) => !!p.existing && p.existing.status === 'open'
    && (db.prepare("SELECT payload_json FROM eqa_decisions WHERE round_id=? AND type IN ('preliminary_review','analysis_review')").all(p.existing.id) as { payload_json: string }[])
      .some((d) => {
        const payload = parseJson<{ scope?: { instrumentId?: string }; snapshot?: { rounds?: EqaRoundView[] } }>(d.payload_json, {});
        return !payload.scope?.instrumentId && !!payload.snapshot?.rounds?.some((r) => r.round.id === p.existing!.id && r.round.version === p.existing!.version);
      });

  /** Đợt cuối năm thường có báo cáo phát hành đầu năm sau; VEQAS không ghi năm nên
   * năm gợi ý có thể lệch. Trả lịch năm trước cùng số đợt còn chờ báo cáo khi năm
   * đang chọn chưa có lịch hay kết quả. */
  function waitingLastYear({ programId, existing, check }: Prepared): string | null {
    const { year, reportDate } = check.round, no = eqaRoundNumber(check.round.round);
    if (!programId || existing || year === null || !no) return null;
    const rows = listEqaSchedule().filter(s => s.program_id === programId && s.round_no === no);
    if (rows.some(s => s.year === year)) return null;
    const at = validLocalDate(reportDate) ? reportDate : isoLocalDate();
    const waiting = rows.find(s => s.year === year - 1 && s.status !== 'reported' && Math.abs(daysBetween(s.due_date, at)) <= 180);
    return waiting ? `${waiting.round}/${waiting.year}` : null;
  }

  function previewEqaImport(raw: unknown): IpcResult<EqaImportPreview> {
    const prepared = prepare(raw);
    const { check, existing } = prepared;
    if (!check.blocking && !prepared.sampleSources) return fail('source-files', 'Dấu vết tệp PDF không khớp với máy và mẫu. Chọn lại tệp trước khi nhập.');
    const counts = eqaCounts(check.rows.filter((row) => row.cls).map((row) => row.cls as EqaClass));
    const teaOf = operationalTeaResolver(db);
    for (const row of check.rows) if (row.testId && row.assigned !== null) {
      const { tea_note } = eqaTea(teaOf, row.testId, row.assigned, row.unit);
      if (tea_note) row.warnings.push(tea_note);
    }
    return { ok: true, data: {
      round: check.round, round_errors: check.roundErrors, rows: check.rows, blocking: check.blocking,
      complete_provider: prepared.completeProvider && !prepared.unchanged,
      mapping_fingerprint: prepared.mappingFingerprint, waiting_last_year: waitingLastYear(prepared),
      pairs: check.pairs.map((p) => ({ code: p.code, instrument: p.instrument, instrument_id: p.instrumentId,
        test_id: p.testId, mappingIssue: p.mappingIssue, suggestions: p.suggestions, rows: p.rows })),
      counts: { total: counts.total, ok: counts.ok, warn: counts.warn, rej: counts.rej, accept_pct: counts.acceptPct },
      existing: existing ? {
        id: existing.id, version: existing.version, row_version: existing.row_version, status: existing.status,
        instruments: [...prepared.present.values()].sort((a, b) => a.localeCompare(b, 'vi')), replaces: prepared.replaces, needs_reason: needsReason(prepared), unchanged: prepared.unchanged,
        updated_instruments: prepared.incomingInstruments.flatMap(id => prepared.present.has(id) ? [prepared.present.get(id)!] : []),
        renamed: renameLabels(prepared), dropped: prepared.dropped,
        reviewed_all: !prepared.unchanged && reviewedAllMachines(prepared),
      } : null,
    } };
  }

  const importEqaRound = writeCommand(db, 'importEqaRound', 'write', (w, raw: unknown): IpcResult<EqaRoundView> => {
    const prepared = prepare(raw);
    const { input, check, programId, existing } = prepared;
    if (check.blocking) return fail('blocking', `Còn ${check.blocking} lỗi chặn trong dữ liệu nhập. Xem trước để sửa trước khi ghi.`);
    if (!prepared.sampleSources) return fail('source-files', 'Dấu vết tệp PDF không khớp với máy và mẫu. Chọn lại tệp trước khi nhập.');
    if (input.expectedMappingFingerprint !== undefined && input.expectedMappingFingerprint !== prepared.mappingFingerprint)
      return fail('stale-mapping', 'Ánh xạ xét nghiệm đã thay đổi. Xem trước lại các cặp mã và máy trước khi ghi.');
    const sampleSources = [...prepared.sampleSources].filter(([key]) => prepared.incoming.has(key)).map(([, item]) => item);
    const sourceFiles = input.sourceFiles?.map((f) => ({ fileName: f.fileName.trim(), sha256: f.sha256.toLowerCase(), creationDate: f.creationDate }));
    // Nhập lại đúng số liệu đang lưu: không tạo phiên bản mới, không làm chữ ký mất hiệu lực.
    if (prepared.unchanged && existing) return w.noChange(getEqaRound(existing.id)!);
    const replaceReason = text(input.replaceReason, 1000);
    const replacing = needsReason(prepared);
    if (existing) {
      if (replacing && replaceReason.length < 10) {
        return fail('replace-reason', existing.status !== 'open'
          ? 'Kỳ này đã bị huỷ. Ghi lý do nhập lại (ít nhất 10 ký tự).'
          : 'Kỳ này đã có kết quả hoặc đã được xem xét. Ghi lý do nhập lại (ít nhất 10 ký tự); phiên bản cũ vẫn được giữ.');
      }
      if (input.expectedVersion !== undefined && Number(input.expectedVersion) !== existing.row_version) return fail('stale', 'Kỳ ngoại kiểm vừa được người khác cập nhật, hãy xem trước lại.');
    }
    if (prepared.usesSavedMapping && !input.expectedMappingFingerprint)
      return fail('stale-mapping', 'Thiếu xác nhận ánh xạ xét nghiệm đã lưu. Xem trước lại trước khi ghi.');
    const source = 'pdf';
    const sourceName = text(input.sourceName, 200);
    const round = check.round;
    const counts = eqaCounts(prepared.changedRows.map((row) => row.cls as EqaClass));
    const roundId = existing?.id ?? uid();
    const version = existing ? existing.version + 1 : 1;
    const renamed = renameLabels(prepared);
    w.commit((tx) => {
      const now = nowIso();
      let pid = programId;
      if (!pid) {
        pid = uid();
        db.prepare('INSERT INTO eqa_programs(id,name,provider,program_code,unit_code,created_at) VALUES (?,?,?,?,?,?)')
          .run(pid, round.program, round.provider, round.programCode, round.unitCode, now);
      } else {
        db.prepare(`UPDATE eqa_programs SET program_code=CASE WHEN program_code='' THEN ? ELSE program_code END,
          unit_code=CASE WHEN unit_code='' THEN ? ELSE unit_code END,
          provider=CASE WHEN trim(provider)='' THEN ? ELSE provider END WHERE id=?`)
          .run(round.programCode, round.unitCode, round.provider, pid);
      }
      const upsertMap = db.prepare(`INSERT INTO eqa_test_map(id,program_id,pair_key,code,instrument_label,test_id) VALUES (?,?,?,?,?,?)
        ON CONFLICT(program_id,pair_key) DO UPDATE SET test_id=excluded.test_id, code=excluded.code, instrument_label=excluded.instrument_label`);
      for (const pair of check.pairs) if (pair.testId) upsertMap.run(uid(), pid, eqaPairKey(pair.code, pair.instrument), pair.code, pair.instrument, pair.testId);
      if (existing) {
        db.prepare(`UPDATE eqa_rounds SET report_code=?,report_date=?,assigned_level=?,source=?,source_name=?,status='open',
          version=?,row_version=row_version+1,updated_at=? WHERE id=?`)
          .run(round.reportCode, round.reportDate, round.assignedLevel, source, sourceName, version, now, roundId);
      } else {
        db.prepare(`INSERT INTO eqa_rounds(id,program_id,year,round,round_no,report_code,report_date,assigned_level,source,source_name,status,version,row_version,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,'open',1,1,?,?)`)
          .run(roundId, pid, round.year, round.round, eqaRoundNumber(round.round), round.reportCode, round.reportDate, round.assignedLevel, source, sourceName, now, now);
      }
      const insert = db.prepare(`INSERT INTO eqa_results(id,round_id,version,test_id,code,instrument_label,sample,unit,result,assigned,sigma_p,z,z_provider,z_official,pct,class,
        provider_check,method,peer_group,peer_json,warnings_json)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      // Giữ kết quả hiện hành của các máy + mẫu không có trong lần nhập này.
      if (existing && prepared.present.size) {
        const previous = db.prepare('SELECT e.*, t.instrument_id FROM eqa_results e JOIN tests t ON t.id=e.test_id WHERE e.round_id=? AND e.version=?')
          .all(existing.id, existing.version) as Record<string, unknown>[];
        for (const old of previous) {
          const slot = slotKey(String(old.instrument_id), old.sample);
          if (prepared.incoming.has(slot) || prepared.leaving.has(slot)) continue;
          insert.run(uid(), roundId, version, old.test_id, old.code, old.instrument_label, old.sample, old.unit, old.result, old.assigned, old.sigma_p,
            old.z, old.z_provider, old.z_official, old.pct, old.class, old.provider_check, old.method, old.peer_group, old.peer_json, old.warnings_json);
        }
      }
      for (const row of prepared.changedRows) {
        insert.run(uid(), roundId, version, row.testId, row.code, row.instrument, row.sample, row.unit, row.result, row.assigned, row.sigmaP,
          row.z, row.zProvider, row.zOfficial, row.pct, row.cls, row.providerCheck, row.method, row.peerGroup, JSON.stringify(row.peer), JSON.stringify(row.warnings));
      }
      const decide = db.prepare('INSERT INTO eqa_decisions(id,round_id,type,payload_json,actor_user_id,actor_name,decided_at) VALUES (?,?,?,?,?,?,?)');
      const actorName = w.actor.name || w.actor.username;
      const kind = !existing ? 'import' : replacing ? 'reimport' : 'append';
      // Máy, mã và ngày báo cáo của chính lần nhập: phiếu xem xét theo máy lấy
      // nguồn của đúng máy đó, không lấy báo cáo của máy nhập sau.
      decide.run(uid(), roundId, kind, JSON.stringify({
        source, sourceName, sourceFiles, sampleSources, version, rows: counts.total, ok: counts.ok, warn: counts.warn, rej: counts.rej,
        replaces: prepared.replaces, renamed, dropped: prepared.dropped, reason: replacing ? replaceReason : '',
        instrumentIds: prepared.incomingInstruments, reportCode: round.reportCode, reportDate: round.reportDate,
      }), w.actor.userId, actorName, now);
      const label = `${round.program} · ${round.round}/${round.year}`;
      tx.audit(kind === 'import' ? 'Nhập kỳ ngoại kiểm' : kind === 'append' ? 'Bổ sung kết quả vào kỳ ngoại kiểm' : 'Nhập lại kỳ ngoại kiểm',
        `${label} · ${counts.total} kết quả (${counts.ok} ${EQA_CLASS_LABEL.ok.toLowerCase()}, ${counts.warn} cảnh báo, ${counts.rej} không chấp nhận)${existing ? ` · phiên bản ${version}` : ''}${prepared.completeProvider ? ` · bổ sung đơn vị tổ chức ${round.provider}` : ''}${renamed.map(r => r.from_instrument ? ` · chuyển mẫu ${r.to} từ ${r.from_instrument} sang ${r.instrument}` : ` · đổi mã mẫu ${r.from} → ${r.to} trên ${r.instrument}`).join('')}${prepared.dropped.map(d => ` · không giữ lại ${d}`).join('')}${replacing ? `: ${replaceReason}` : ''}`, label);
      const moving = [...prepared.renames, ...prepared.respelled];
      const nceMoved = moving.length > 0 && moveNceSourceKeys(roundId, moving);
      tx.changed(nceMoved ? [...EQA_TABLES, 'nce_records'] : EQA_TABLES);
    });
    return { ok: true, data: getEqaRound(roundId)! };
  });

  const cancelEqaRound = writeCommand(db, 'cancelEqaRound', 'write', (w, raw: unknown): IpcResult<EqaRoundView> => {
    const data = objectInput(objectInput(raw).data);
    const id = cleanId(data.id);
    const round = db.prepare('SELECT r.id, r.status, r.row_version, r.year, r.round, p.name AS program FROM eqa_rounds r JOIN eqa_programs p ON p.id=r.program_id WHERE r.id=?').get(id) as
      { id: string; status: string; row_version: number; year: number; round: string; program: string } | undefined;
    if (!round) return fail('not-found', 'Không tìm thấy kỳ ngoại kiểm.');
    if (round.status !== 'open') return fail('status', 'Kỳ này đã được huỷ.');
    if (Number(data.expectedVersion) !== round.row_version) return fail('stale', 'Kỳ ngoại kiểm vừa được người khác cập nhật, hãy tải lại.');
    const reason = text(data.reason, 1000);
    if (reason.length < 10) return fail('missing-reason', 'Huỷ kỳ phải ghi lý do (ít nhất 10 ký tự).');
    w.commit((tx) => {
      const now = nowIso();
      db.prepare("UPDATE eqa_rounds SET status='cancelled', row_version=row_version+1, updated_at=? WHERE id=?").run(now, id);
      db.prepare('INSERT INTO eqa_decisions(id,round_id,type,payload_json,actor_user_id,actor_name,decided_at) VALUES (?,?,?,?,?,?,?)')
        .run(uid(), id, 'cancel', JSON.stringify({ reason }), w.actor.userId, w.actor.name || w.actor.username, now);
      const label = `${round.program} · ${round.round}/${round.year}`;
      tx.audit('Huỷ kỳ ngoại kiểm', `${label}: ${reason}`, label);
      tx.changed(['eqa_rounds', 'eqa_decisions']);
    });
    return { ok: true, data: getEqaRound(id)! };
  });

  // Đọc dữ liệu

  const ROUND_SQL = `SELECT r.id, r.program_id, r.year, r.round, r.round_no, r.report_code, r.report_date, r.assigned_level, r.source, r.source_name,
    r.status, r.version, r.row_version, r.created_at, r.updated_at, p.name AS program_name, p.provider, p.program_code, p.unit_code
    FROM eqa_rounds r JOIN eqa_programs p ON p.id=r.program_id`;

  /** Chuỗi z của một xét nghiệm qua các đợt đang dùng (phiên bản hiện hành). */
  type SeriesMeta = { round_id: string; report_date: string; pct: number | null; result: number; assigned: number; unit: string; program_id: string; program_name: string };
  type SeriesWithMeta = EqaSeriesResult & { meta: Map<string, SeriesMeta> };
  type SeriesDbRow = { id: string; test_id: string; z_official: number; sample: string; year: number; round: string; round_no: number } & SeriesMeta;

  function buildSeries(rows: readonly SeriesDbRow[], config: EqaConfig): SeriesWithMeta {
    const result = eqaSeries(rows.map((r) => ({ id: r.id, year: r.year, roundNo: r.round_no, round: r.round, sample: r.sample,
      z: r.z_official, roundId: r.round_id, programId: r.program_id, reportDate: r.report_date })), config);
    return { ...result, meta: new Map(rows.map((r) => [r.id, { round_id: r.round_id, report_date: r.report_date,
      pct: r.pct, result: r.result, assigned: r.assigned, unit: r.unit, program_id: r.program_id, program_name: r.program_name }])) };
  }

  const signalView = (p: EqaSeriesPoint) => ({ class: p.cls, trend: { signals: p.signals, unsuccessful: p.unsuccessful, j: p.j, j_single: p.jSingle, enough: p.enough } });

  /** Đọc các chuỗi bằng một truy vấn. Trang chi tiết kỳ và danh sách cần chú
   * ý thường dùng nhiều xét nghiệm; truy vấn từng xét nghiệm gây N+1. */
  function seriesForTests(testIds: readonly string[], config: EqaConfig): Map<string, SeriesWithMeta> {
    const ids = [...new Set(testIds)].filter(Boolean);
    if (!ids.length) return new Map();
    const placeholders = ids.map(() => '?').join(',');
    const rows = db.prepare(`SELECT e.id, e.test_id, e.z_official, e.sample, e.pct, e.result, e.assigned, e.unit, r.id AS round_id, r.program_id, r.year, r.round, r.round_no, r.report_date, p.name AS program_name
      FROM eqa_results e JOIN eqa_rounds r ON r.id=e.round_id AND e.version=r.version JOIN eqa_programs p ON p.id=r.program_id
      WHERE r.status='open' AND e.test_id IN (${placeholders})`).all(...ids) as SeriesDbRow[];
    const grouped = new Map<string, SeriesDbRow[]>();
    for (const row of rows) {
      const list = grouped.get(row.test_id);
      if (list) list.push(row); else grouped.set(row.test_id, [row]);
    }
    return new Map(ids.map((id) => [id, buildSeries(grouped.get(id) ?? [], config)]));
  }

  function seriesOf(testId: string, config: EqaConfig): SeriesWithMeta {
    return seriesForTests([testId], config).get(testId) ?? buildSeries([], config);
  }

  /** Kết quả hiện hành của một kỳ kèm so sánh nhóm, độ tin cậy giá trị ấn định
   * và tín hiệu chuỗi — chỉ trang chi tiết kỳ cần. */
  function resultRows(roundId: string, version: number, cache: EqaReadCache = {}): EqaResultRow[] {
    const rows = db.prepare(`SELECT e.id, e.test_id, e.code, e.instrument_label, e.sample, e.unit, e.result, e.assigned, e.sigma_p, e.z, e.z_provider,
      e.z_official, e.pct, e.class, e.provider_check, e.method, e.peer_group, e.peer_json, e.warnings_json,
      COALESCE(NULLIF(t.display_name,''), t.name) AS test_name, t.instrument_id, i.name AS instrument_name
      FROM eqa_results e JOIN tests t ON t.id=e.test_id JOIN instruments i ON i.id=t.instrument_id
      WHERE e.round_id=? AND e.version=? ORDER BY i.name, test_name, e.sample`).all(roundId, version) as unknown as (Omit<EqaResultRow, 'peer' | 'warnings' | 'assigned_check' | 'tea_pct' | 'within_tea' | 'trend'> & { peer_json: string; warnings_json: string })[];
    const config = readEqaConfig(db);
    // Đọc nhiều đợt liền nhau thì chuỗi và TEa của mỗi xét nghiệm chỉ dựng một lần.
    const trends = cache.trends ??= new Map();
    const pending = rows.map((row) => row.test_id).filter((id) => !trends.has(id));
    for (const [id, series] of seriesForTests(pending, config)) trends.set(id, new Map(series.points.map((p) => [p.id, p])));
    const teaOf = cache.teaOf ??= operationalTeaResolver(db);
    return rows.map(({ peer_json, warnings_json, ...row }) => {
      const peer = parseJson<EqaPeer>(peer_json, {});
      const point = trends.get(row.test_id)?.get(row.id);
      // TEa vận hành (hồ sơ TEa PXN trước, TEa chung vì mẫu ngoại kiểm không
      // ứng với mức QC nào), quy đổi giới hạn tuyệt đối tại giá trị ấn định
      // của mẫu. Thiếu TEa thì để trống, không báo "Vượt TEa".
      const tea = eqaTea(teaOf, row.test_id, row.assigned, row.unit);
      return {
        ...row, peer: eqaPeerComparison(row.result, peer), ...resultChecks(row, peer, parseJson<string[]>(warnings_json, [])),
        ...tea, within_tea: eqaWithinTea(row.pct, tea.tea_pct),
        // `enough` đếm số đợt của chương trình tới chính đợt này (N-07), nên đợt
        // nhập sau không đổi kết luận xu hướng của phiếu đã ký.
        trend: point ? { signals: point.signals, unsuccessful: point.unsuccessful, j: point.j, j_single: point.jSingle, enough: point.enough } : null,
      };
    });
  }

  /** Đọc gộp ngày báo cáo theo đợt và máy, không tải ảnh chụp của các lần ký. */
  function reportDatesByRound(testId?: string) {
    const filter = testId ? 'AND round_id IN (SELECT round_id FROM eqa_results WHERE test_id=?)' : '';
    const decisions = db.prepare(`SELECT round_id, payload_json FROM eqa_decisions
      WHERE type IN (${EQA_SOURCE_TYPES.map(() => '?').join(',')}) ${filter} ORDER BY decided_at DESC, rowid DESC`)
      .all(...EQA_SOURCE_TYPES, ...(testId ? [testId] : [])) as { round_id: string; payload_json: string }[];
    const grouped = new Map<string, typeof decisions>();
    for (const d of decisions) {
      const rows = grouped.get(d.round_id) ?? [];
      rows.push(d);
      grouped.set(d.round_id, rows);
    }
    return new Map([...grouped].map(([id, rows]) => [id, sourceIndex(rows)]));
  }

  /** Chuỗi của một xét nghiệm cho biểu đồ z và bảng điểm J (N-07). */
  function getEqaSeries(testId: unknown): EqaSeriesView | null {
    const id = cleanId(testId);
    const test = db.prepare(`SELECT t.id, COALESCE(NULLIF(t.display_name,''), t.name) AS test_name, t.unit, t.instrument_id, i.name AS instrument_name
      FROM tests t JOIN instruments i ON i.id=t.instrument_id WHERE t.id=?`).get(id) as { id: string; test_name: string; unit: string; instrument_id: string; instrument_name: string } | undefined;
    if (!test) return null;
    const config = readEqaConfig(db);
    const series = seriesOf(id, config);
    const dates = reportDatesByRound(id);
    // Đọc gộp căn cứ lưu ý của các phiên bản hiện hành, không gọi lại từng đợt.
    const checkRows = db.prepare(`SELECT e.id, e.result, e.assigned, e.sigma_p, e.provider_check, e.peer_json, e.warnings_json
      FROM eqa_results e JOIN eqa_rounds r ON r.id=e.round_id AND e.version=r.version
      WHERE r.status='open' AND e.test_id=?`).all(id) as (Pick<EqaResultRow, 'id' | 'result' | 'assigned' | 'sigma_p' | 'provider_check'> & { peer_json: string; warnings_json: string })[];
    const checks = new Map(checkRows.map(row => [row.id, resultChecks(row, parseJson<EqaPeer>(row.peer_json, {}), parseJson<string[]>(row.warnings_json, []))]));
    const teaOf = operationalTeaResolver(db);
    const programNames = new Map([...series.meta.values()].map((m) => [m.program_id, m.program_name]));
    return {
      test_id: test.id, test_name: test.test_name, instrument_id: test.instrument_id, instrument_name: test.instrument_name, unit: test.unit, enough: series.enough, rounds: series.rounds,
      programs: series.programs.map((p) => ({ program_id: p.programId, program_name: programNames.get(p.programId) ?? '', rounds: p.rounds, enough: p.enough })),
      config: { z_warn: config.zWarn, z_reject: config.zReject },
      j_limit: EQA_SERIES_DEFAULTS.jLimit, min_points: EQA_SERIES_DEFAULTS.minPoints,
      points: series.points.map((p) => {
        const meta = series.meta.get(p.id)!;
        // TEa vận hành quy đổi tại giá trị ấn định của từng mẫu, như bảng kết quả kỳ.
        const tea = eqaTea(teaOf, test.id, meta.assigned, meta.unit);
        return { result_id: p.id, round_id: meta.round_id, program_id: meta.program_id, program_name: meta.program_name, year: p.year, round: p.round, sample: p.sample,
          report_date: dates.get(meta.round_id)?.slots.get(slotKey(test.instrument_id, p.sample))?.reportDate
            ?? dates.get(meta.round_id)?.machines.get(test.instrument_id)?.reportDate ?? meta.report_date,
          result: meta.result, assigned: meta.assigned, unit: meta.unit, z: p.z, class: p.cls, pct: meta.pct, ...tea, ...checks.get(p.id)!,
          within_tea: eqaWithinTea(meta.pct, tea.tea_pct), j: p.j, signals: eqaShownSignals(signalView(p)), unsuccessful: p.unsuccessful };
      }),
    };
  }

  /** Xét nghiệm có tín hiệu hoặc không thành công ở đợt mới nhất (N-06/N-07): xét
   * MỌI mẫu của đợt mới nhất, không chỉ mẫu cuối — mẫu không đạt đứng trước
   * trong cùng đợt từng bị bỏ sót. Mỗi dòng là một xét nghiệm trong MỘT chương
   * trình: gộp chương trình thì tín hiệu nặng ở chương trình này che mất
   * "không thành công" ở chương trình kia (N-09 bắt buộc điều tra cả hai).
   * Dòng hiện kết quả nặng nhất và hợp mọi tín hiệu của các mẫu đó. */
  function listEqaAttention(raw?: unknown): EqaAttentionRow[] {
    const input = objectInput(raw);
    const programId = cleanId(input.programId), instrumentId = cleanId(input.instrumentId);
    const hasYear = input.year !== undefined && input.year !== null;
    const year = Number(input.year);
    if ((input.programId && !programId) || (input.instrumentId && !instrumentId) || (hasYear && !Number.isInteger(year))) return [];
    const conditions = ["r.status='open'"];
    const params: (string | number)[] = [];
    if (programId) { conditions.push('r.program_id=?'); params.push(programId); }
    if (hasYear) { conditions.push('r.year=?'); params.push(year); }
    if (instrumentId) { conditions.push('t.instrument_id=?'); params.push(instrumentId); }
    const tests = db.prepare(`SELECT DISTINCT e.test_id, COALESCE(NULLIF(t.display_name,''), t.name) AS test_name,
      t.instrument_id, i.name AS instrument_name FROM eqa_results e
      JOIN eqa_rounds r ON r.id=e.round_id AND e.version=r.version
      JOIN tests t ON t.id=e.test_id JOIN instruments i ON i.id=t.instrument_id
      WHERE ${conditions.join(' AND ')}`).all(...params) as { test_id: string; test_name: string; instrument_id: string; instrument_name: string }[];
    const series = seriesForTests(tests.map((test) => test.test_id), readEqaConfig(db));
    const severity = (p: { unsuccessful: boolean; cls: string; z: number }) => (p.unsuccessful ? 4 : 0) + (p.cls === 'rej' ? 2 : 0) + Math.abs(p.z) / 100;
    return tests.flatMap((test) => {
      const testSeries = series.get(test.test_id);
      if (!testSeries) return [];
      // Tính chuỗi trên toàn lịch sử trước, rồi chọn đợt mới nhất trong phạm vi đọc.
      const byProgram = new Map<string, EqaSeriesResult['points']>();
      for (const p of testSeries.points) {
        if ((programId && p.programId !== programId) || (hasYear && p.year !== year)) continue;
        const list = byProgram.get(p.programId ?? '');
        if (list) list.push(p); else byProgram.set(p.programId ?? '', [p]);
      }
      return [...byProgram].flatMap(([program, points]) => {
        // Điểm đã xếp theo thời gian: điểm cuối là đợt mới nhất của chương trình.
        const latestId = points.at(-1)?.roundId ?? '';
        const flagged = points.filter((p) => (p.roundId ?? '') === latestId && (eqaShownSignals(signalView(p)).length || p.unsuccessful));
        if (!flagged.length) return [];
        const worst = flagged.reduce((a, b) => (severity(b) > severity(a) ? b : a));
        const signals = EQA_SIGNAL_ORDER.filter((s) => flagged.some((p) => eqaShownSignals(signalView(p)).includes(s)));
        const unsuccessful = flagged.some((p) => p.unsuccessful);
        const chain = unsuccessful || flagged.some((p) => eqaChainSignals(signalView(p)).length > 0);
        return [{ test_id: test.test_id, test_name: test.test_name, instrument_id: test.instrument_id, instrument_name: test.instrument_name, points: points.length, flagged: flagged.length,
          latest: { result_id: worst.id, round_id: worst.roundId ?? '', program_id: program, program_name: testSeries.meta.get(worst.id)?.program_name ?? '',
            year: worst.year, round: worst.round, sample: worst.sample, z: worst.z, class: worst.cls, signals, unsuccessful, chain } }];
      });
    }).sort((a, b) => Number(b.latest.unsuccessful) - Number(a.latest.unsuccessful) || a.instrument_name.localeCompare(b.instrument_name, 'vi')
      || a.test_name.localeCompare(b.test_name, 'vi') || severity({ ...b.latest, cls: b.latest.class }) - severity({ ...a.latest, cls: a.latest.class }));
  }


  interface ResultBrief { class: EqaClass; instrument_id: string; instrument_name: string }

  function instrumentSummaries(results: readonly ResultBrief[]): EqaInstrumentSummary[] {
    const byInstrument = new Map<string, ResultBrief[]>();
    for (const r of results) {
      const list = byInstrument.get(r.instrument_id);
      if (list) list.push(r); else byInstrument.set(r.instrument_id, [r]);
    }
    return [...byInstrument.values()].map((list) => {
      const c = eqaCounts(list.map((r) => r.class));
      return { instrument_id: list[0].instrument_id, instrument_name: list[0].instrument_name, total: c.total, ok: c.ok, warn: c.warn, rej: c.rej, accept_pct: c.acceptPct };
    }).sort((a, b) => a.instrument_name.localeCompare(b.instrument_name, 'vi'));
  }

  /** Kết quả rút gọn (xếp loại, máy) của phiên bản hiện hành, gom theo đợt. */
  function briefsByRound(where = '', ...params: (string | number)[]): Map<string, ResultBrief[]> {
    const rows = db.prepare(`SELECT e.round_id, e.class, t.instrument_id, i.name AS instrument_name FROM eqa_results e JOIN eqa_rounds r ON r.id=e.round_id AND e.version=r.version
      JOIN tests t ON t.id=e.test_id JOIN instruments i ON i.id=t.instrument_id ${where}`).all(...params) as (ResultBrief & { round_id: string })[];
    const out = new Map<string, ResultBrief[]>();
    for (const b of rows) {
      const list = out.get(b.round_id);
      if (list) list.push(b); else out.set(b.round_id, [b]);
    }
    return out;
  }

  /** Máy chưa có báo cáo của từng đợt, theo các đợt cùng chương trình–năm. */
  function missingByRound(rounds: readonly Record<string, unknown>[], briefs: ReadonlyMap<string, readonly ResultBrief[]>): Map<string, EqaRoundRow['missing_instruments']> {
    const names = new Map((db.prepare('SELECT id, name FROM instruments').all() as { id: string; name: string }[]).map((r) => [r.id, r.name]));
    const planned = new Map<string, string[]>();
    for (const r of db.prepare(`SELECT s.program_id, s.year, s.round_no, si.instrument_id FROM eqa_schedule s
      JOIN eqa_schedule_instruments si ON si.schedule_id=s.id`).all() as { program_id: string; year: number; round_no: number; instrument_id: string }[]) {
      const key = `${r.program_id}\u0000${r.year}\u0000${r.round_no}`;
      planned.set(key, [...(planned.get(key) ?? []), r.instrument_id]);
    }
    const missing = eqaMissingInstruments(rounds.map((r) => ({
      id: String(r.id), programId: String(r.program_id), year: Number(r.year), status: String(r.status),
      instrumentIds: [...new Set((briefs.get(String(r.id)) ?? []).map((b) => b.instrument_id))],
      expectedIds: planned.get(`${String(r.program_id)}\u0000${Number(r.year)}\u0000${Number(r.round_no)}`),
    })));
    return new Map([...missing].map(([roundId, ids]) => [roundId, ids
      .map((id) => ({ instrument_id: id, instrument_name: names.get(id) ?? '' }))
      .sort((a, b) => a.instrument_name.localeCompare(b.instrument_name, 'vi'))]));
  }

  function toRoundRow(row: Record<string, unknown>, results: readonly ResultBrief[], missing: EqaRoundRow['missing_instruments'] = []): EqaRoundRow {
    const counts = eqaCounts(results.map((r) => r.class));
    const byInstrument = instrumentSummaries(results);
    return {
      ...(row as unknown as EqaRoundRow),
      total: counts.total, ok: counts.ok, warn: counts.warn, rej: counts.rej, accept_pct: counts.acceptPct,
      instruments: byInstrument.map((i) => i.instrument_name), by_instrument: byInstrument, missing_instruments: missing,
    };
  }

  /** Danh sách chỉ cần đếm xếp loại theo máy, không dựng lại từng kết quả. */
  function listEqaRounds(): EqaRoundRow[] {
    const rounds = db.prepare(`${ROUND_SQL} ORDER BY r.year DESC, r.round_no DESC, p.name`).all() as Record<string, unknown>[];
    const briefs = briefsByRound();
    const missing = missingByRound(rounds, briefs);
    const dates = reportDatesByRound();
    return rounds.map((row) => {
      const round = toRoundRow(row, briefs.get(String(row.id)) ?? [], missing.get(String(row.id)));
      const byMachine = dates.get(round.id)?.machines;
      for (const item of round.by_instrument) item.report_date = byMachine?.get(item.instrument_id)?.reportDate ?? round.report_date;
      return round;
    });
  }

  /** Lưới z của một máy trong một chương trình–năm: mỗi xét nghiệm một dòng,
   * mỗi đợt đang dùng một ô (một đợt có thể có nhiều mẫu). */
  function getEqaInstrumentGrid(raw: unknown): EqaInstrumentGridRow[] {
    const input = objectInput(raw);
    const programId = cleanId(input.programId), instrumentId = cleanId(input.instrumentId), year = Number(input.year);
    if (!programId || !instrumentId || !Number.isInteger(year)) return [];
    const rows = db.prepare(`SELECT e.id, e.test_id, e.sample, e.z_official, e.class, e.round_id, t.unit,
      COALESCE(NULLIF(t.display_name,''), t.name) AS test_name
      FROM eqa_results e JOIN eqa_rounds r ON r.id=e.round_id AND e.version=r.version JOIN tests t ON t.id=e.test_id
      WHERE r.status='open' AND r.program_id=? AND r.year=? AND t.instrument_id=?
      ORDER BY test_name, e.sample`).all(programId, year, instrumentId) as
      { id: string; test_id: string; sample: string; z_official: number; class: EqaClass; round_id: string; unit: string; test_name: string }[];
    const byTest = new Map<string, EqaInstrumentGridRow>();
    for (const r of rows) {
      const entry = byTest.get(r.test_id) ?? { test_id: r.test_id, test_name: r.test_name, unit: r.unit, cells: [] };
      entry.cells.push({ round_id: r.round_id, result_id: r.id, sample: r.sample, z: r.z_official, class: r.class });
      byTest.set(r.test_id, entry);
    }
    return [...byTest.values()];
  }

  function getEqaRound(id: unknown, history?: 'source', cache: EqaReadCache = {}): EqaRoundView | null {
    const row = db.prepare(`${ROUND_SQL} WHERE r.id=?`).get(cleanId(id)) as Record<string, unknown> | undefined;
    if (!row) return null;
    const results = resultRows(String(row.id), Number(row.version), cache);
    const config = readEqaConfig(db);
    // Máy còn thiếu cần mọi đợt cùng chương trình–năm.
    const scopeKey = `${String(row.program_id)}\u0000${Number(row.year)}`;
    const missingCache = cache.missing ??= new Map();
    let missing = missingCache.get(scopeKey);
    if (!missing) {
      const siblings = db.prepare(`${ROUND_SQL} WHERE r.program_id=? AND r.year=?`).all(String(row.program_id), Number(row.year)) as Record<string, unknown>[];
      missing = missingByRound(siblings, briefsByRound('WHERE r.program_id=? AND r.year=?', String(row.program_id), Number(row.year)));
      missingCache.set(scopeKey, missing);
    }
    const round = toRoundRow(row, results, missing.get(String(row.id)));
    return {
      round, results,
      // Lịch sử phục vụ rà soát thao tác gần nhất, nên luôn trả mới nhất trước.
      // `rowid DESC` giữ thứ tự đúng cả khi hai thao tác có cùng mili giây.
      // Phiếu tra các lần ký riêng theo đúng phạm vi. Không đọc lồng mọi phiếu của các máy trong đợt.
      decisions: (db.prepare(`SELECT id, type, payload_json, actor_name, decided_at FROM eqa_decisions WHERE round_id=?
        ${history === 'source' ? "AND type NOT IN ('preliminary_review','analysis_review','system_review')" : ''}
        ORDER BY decided_at DESC, rowid DESC`).all(row.id) as unknown as EqaDecisionRow[]).map(withoutPaperEvidence),
      instruments: round.by_instrument,
      config: { z_warn: config.zWarn, z_reject: config.zReject },
    };
  }

  // ---- Lịch đợt và hạn nộp ----

  const SCHEDULE_SQL = `SELECT s.*, p.name AS program_name, p.provider,
      (SELECT r.id FROM eqa_rounds r WHERE r.program_id=s.program_id AND r.year=s.year AND r.round_no=s.round_no AND r.status='open' LIMIT 1) AS round_id
    FROM eqa_schedule s JOIN eqa_programs p ON p.id=s.program_id`;
  type ScheduleDbRow = Omit<EqaScheduleRow, 'edit_version' | 'status' | 'days_left' | 'instruments' | 'submitted_date'>;
  type ScheduleInstrumentDbRow = Omit<EqaScheduleInstrument, 'reported' | 'submitted_date'> & { schedule_id: string };

  /** Máy khai cho các đợt trong lịch (id đợt lịch → máy); `scheduleId` để đọc một đợt. */
  function scheduleInstruments(scheduleId?: string): Map<string, ScheduleInstrumentDbRow[]> {
    const rows = db.prepare(`SELECT si.schedule_id, si.instrument_id, i.name AS instrument_name, si.submitted_at, si.submitted_by
      FROM eqa_schedule_instruments si JOIN instruments i ON i.id=si.instrument_id
      ${scheduleId ? 'WHERE si.schedule_id=?' : ''} ORDER BY i.name`).all(...(scheduleId ? [scheduleId] : [])) as unknown as ScheduleInstrumentDbRow[];
    const out = new Map<string, ScheduleInstrumentDbRow[]>();
    for (const row of rows) out.set(row.schedule_id, [...(out.get(row.schedule_id) ?? []), row]);
    return out;
  }

  /** Máy có kết quả ở phiên bản hiện hành của các đợt đang dùng (id đợt → máy). */
  function reportedInstruments(roundId?: string): Map<string, Set<string>> {
    const rows = db.prepare(`SELECT DISTINCT e.round_id, t.instrument_id FROM eqa_results e JOIN eqa_rounds r ON r.id=e.round_id AND e.version=r.version
      JOIN tests t ON t.id=e.test_id WHERE r.status='open' ${roundId ? 'AND r.id=?' : ''}`).all(...(roundId ? [roundId] : [])) as { round_id: string; instrument_id: string }[];
    const out = new Map<string, Set<string>>();
    for (const row of rows) out.set(row.round_id, (out.get(row.round_id) ?? new Set()).add(row.instrument_id));
    return out;
  }

  /** Đợt có khai máy: đã nộp khi mọi máy đã nộp hoặc đã có trong báo cáo; đã có
   * báo cáo khi báo cáo của trung tâm có đủ mọi máy. Đợt không khai máy giữ cách
   * tính cho cả đợt. */
  function toScheduleRow(row: ScheduleDbRow, machines: readonly ScheduleInstrumentDbRow[], reported: ReadonlyMap<string, ReadonlySet<string>>, today: string): EqaScheduleRow {
    const roundId = row.round_id || null;
    const present = roundId ? reported.get(roundId) : undefined;
    const instruments = machines.map(({ schedule_id: _scheduleId, ...m }) => ({ ...m, submitted_date: eqaSubmittedDate(m.submitted_at), reported: !!present?.has(m.instrument_id) }));
    let { submitted_at, submitted_by } = row;
    if (instruments.length) {
      const done = instruments.every((m) => m.submitted_at || m.reported);
      const last = instruments.filter((m) => m.submitted_at).sort((a, b) => b.submitted_at.localeCompare(a.submitted_at))[0];
      submitted_at = done ? last?.submitted_at ?? '' : '';
      submitted_by = done ? last?.submitted_by ?? '' : '';
    }
    const fullyReported = !!roundId && instruments.every((m) => m.reported);
    return {
      // Không đưa số ngày còn lại vào phiên bản vì lịch có thể mở qua nửa đêm.
      edit_version: sha256Hex(JSON.stringify([row, instruments.map(m => [m.instrument_id, m.submitted_at, m.submitted_by, m.reported])])),
      ...row, submitted_at, submitted_date: eqaSubmittedDate(submitted_at), submitted_by, instruments, round_id: roundId, days_left: daysBetween(today, row.due_date),
      status: eqaScheduleStatus({ due_date: row.due_date, submitted_at, reported: fullyReported }, today),
    };
  }

  function listEqaSchedule(today = isoLocalDate()): EqaScheduleRow[] {
    const machines = scheduleInstruments(), reported = reportedInstruments();
    return (db.prepare(`${SCHEDULE_SQL} ORDER BY s.due_date, p.name`).all() as unknown as ScheduleDbRow[])
      .map((row) => toScheduleRow(row, machines.get(row.id) ?? [], reported, today));
  }

  // Cổng eqa: kiểm quyền vào trang. Kể cả người chỉ xem cũng có thể nhận
  // nhắc hạn của chính mình. Tài khoản và ngày đều do máy chủ xác định.
  const claimEqaReminders = writeCommand(db, 'claimEqaReminders',
    actor => actor.userId ? null : { ok: false, error: { code: 'forbidden', message: 'Cần đăng nhập để nhận nhắc hạn.' } },
    (w): IpcResult<EqaScheduleRow[]> => {
      const { userId, role } = w.actor;
      const key = `eqaReminderDay:${userId}`, today = isoLocalDate();
      if (db.prepare('SELECT 1 FROM app_meta WHERE key=? AND value=?').get(key, today)) return w.noChange([]);
      const rows = listEqaSchedule(today).filter(row => needsLoginReminder(row, userId, isAdminRole(role)));
      if (!rows.length) return w.noChange([]);
      w.commit(tx => {
        db.prepare('INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, today);
        tx.audit('Nhắc hạn nộp ngoại kiểm', `${rows.length} lịch cần nộp · ${viDate(today)}`, w.actor.username);
        tx.changed(['app_meta']);
      });
      return { ok: true, data: rows };
    });
  const scheduleById = (id: string) => {
    const row = db.prepare(`${SCHEDULE_SQL} WHERE s.id=?`).get(id) as unknown as ScheduleDbRow | undefined;
    return row ? toScheduleRow(row, scheduleInstruments(id).get(id) ?? [], row.round_id ? reportedInstruments(row.round_id) : new Map(), isoLocalDate()) : null;
  };

  /** Chỉ đọc danh tính để chọn người; không mở thông tin quản trị tài khoản. */
  function listEqaAssignees(): EqaAssigneeOption[] {
    const rows = db.prepare("SELECT id, COALESCE(NULLIF(name,''),username) AS name, username, role, page_perms_json FROM users WHERE active<>0 ORDER BY name, username")
      .all() as (EqaAssigneeOption & { role: string; page_perms_json: string | null })[];
    // Người không vào được trang Ngoại kiểm sẽ không nhận nhắc hạn của chính mình.
    return rows.filter(r => canUserAccessPage('eqa', { role: r.role, pagePerms: pagePermsOf(r.page_perms_json) }))
      .map(({ id, name, username }) => ({ id, name, username }));
  }

  /** Loại mẫu và máy gợi sẵn cùng lấy từ một lịch gần nhất; chưa có lịch thì
   * dùng thông tin chương trình và báo cáo. Không đổi nhãn các lịch đã lưu. */
  function listEqaPrograms(): EqaProgramOption[] {
    const programs = db.prepare('SELECT id, name, provider, sample_type FROM eqa_programs ORDER BY name').all() as unknown as Omit<EqaProgramOption, 'instrument_ids'>[];
    const latest = (rows: { program_id: string; owner: string; instrument_id: string }[]) => {
      const owner = new Map<string, string>(), out = new Map<string, string[]>();
      for (const r of rows) {
        if (!owner.has(r.program_id)) owner.set(r.program_id, r.owner);
        if (owner.get(r.program_id) === r.owner) out.set(r.program_id, [...(out.get(r.program_id) ?? []), r.instrument_id]);
      }
      return out;
    };
    const recent = new Map<string, { id: string; sample_type: string }>();
    for (const row of db.prepare('SELECT id,program_id,sample_type FROM eqa_schedule ORDER BY year DESC,round_no DESC,updated_at DESC,id').all() as { id: string; program_id: string; sample_type: string }[]) {
      if (!recent.has(row.program_id)) recent.set(row.program_id, row);
    }
    const machines = new Map<string, string[]>();
    for (const row of db.prepare(`SELECT si.schedule_id,si.instrument_id FROM eqa_schedule_instruments si
      JOIN instruments i ON i.id=si.instrument_id AND i.active=1 ORDER BY i.name`).all() as { schedule_id: string; instrument_id: string }[]) {
      machines.set(row.schedule_id, [...(machines.get(row.schedule_id) ?? []), row.instrument_id]);
    }
    const fromReports = latest(db.prepare(`SELECT DISTINCT r.program_id, r.id AS owner, t.instrument_id, r.year, r.round_no FROM eqa_rounds r
      JOIN eqa_results e ON e.round_id=r.id AND e.version=r.version JOIN tests t ON t.id=e.test_id JOIN instruments i ON i.id=t.instrument_id AND i.active=1
      WHERE r.status='open' ORDER BY r.year DESC, r.round_no DESC, r.id`).all() as { program_id: string; owner: string; instrument_id: string }[]);
    return programs.map((p) => {
      const plan = recent.get(p.id);
      return { ...p, sample_type: plan?.sample_type ?? p.sample_type, instrument_ids: plan ? machines.get(plan.id) ?? [] : fromReports.get(p.id) ?? [] };
    });
  }

  const instrumentNames = (ids: readonly string[]) => {
    const names = new Map((db.prepare('SELECT id, name FROM instruments').all() as { id: string; name: string }[]).map((r) => [r.id, r.name]));
    return ids.map((id) => names.get(id) ?? id);
  };

  /** Thêm/sửa một đợt trong lịch. Chương trình mới tạo theo tên + đơn vị tổ
   * chức, khớp với báo cáo PDF theo `matchingPrograms()`. Cùng một đợt có thể có
   * nhiều lịch với các nhóm máy không giao nhau, loại mẫu và hạn nộp riêng. */
  const saveEqaSchedule = writeCommand(db, 'saveEqaSchedule', 'write', (w, raw: unknown): IpcResult<EqaScheduleRow> => {
    const input = objectInput(raw);
    const id = cleanId(input.id);
    const result = validateEqaSchedule(objectInput(input.data));
    if (!result.ok) return fail(result.code, result.message);
    const d = result.data;
    const existing = id ? db.prepare('SELECT * FROM eqa_schedule WHERE id=?').get(id) as Record<string, unknown> | undefined : undefined;
    if (id && !existing) return fail('not-found', 'Không tìm thấy đợt trong lịch.');
    // Giữ bản tên khi sửa các trường khác. Chỉ lấy tên mới từ tài khoản
    // đang hoạt động khi người dùng thực sự thay đổi phân công.
    if (d.assigneeId) {
      if (existing?.assignee_id === d.assigneeId) d.assignee = String(existing.assignee);
      else {
        const person = listEqaAssignees().find(user => user.id === d.assigneeId);
        if (!person) return fail('invalid-assignee', 'Tài khoản phụ trách không còn hoạt động hoặc không có quyền vào trang Ngoại kiểm. Vui lòng chọn lại.');
        d.assignee = person.name;
      }
    } else if (d.assignee && existing?.assignee === d.assignee) {
      d.assigneeId = String(existing.assignee_id);
    } else if (d.assignee) {
      // Tương thích máy trạm cũ chỉ gửi tên.
      const matches = listEqaAssignees().filter(user => user.name === d.assignee);
      if (matches.length === 1) d.assigneeId = matches[0].id;
    }
    let programId = d.programId;
    if (programId && !db.prepare('SELECT 1 FROM eqa_programs WHERE id=?').get(programId)) return fail('not-found', 'Không tìm thấy chương trình ngoại kiểm.');
    if (!programId) {
      const programs = matchingPrograms({ program: d.programName, provider: d.provider });
      if (programs.length > 1) return fail('ambiguous-program', 'Có nhiều chương trình cùng tên. Chọn đúng chương trình có sẵn để lập lịch.');
      programId = programs[0]?.id ?? '';
    }
    const known = new Set((db.prepare('SELECT id FROM instruments').all() as { id: string }[]).map((r) => r.id));
    if (d.instrumentIds.some((iid) => !known.has(iid))) return fail('invalid-instrument', 'Không tìm thấy máy xét nghiệm.');
    const siblings = programId ? db.prepare(`SELECT s.id,si.instrument_id FROM eqa_schedule s
      LEFT JOIN eqa_schedule_instruments si ON si.schedule_id=s.id
      WHERE s.program_id=? AND s.year=? AND s.round_no=? AND s.id<>?`).all(programId, d.year, d.roundNo, id) as { id: string; instrument_id: string | null }[] : [];
    if (siblings.length) {
      if (!d.instrumentIds.length || siblings.some((r) => !r.instrument_id)) {
        return fail('duplicate-round', `Đợt ${d.round}/${d.year} đã có lịch. Muốn chia hạn nộp riêng, cần khai rõ máy trong từng lịch, không dùng lịch chung chưa chọn máy.`);
      }
      const overlap = [...new Set(siblings.filter((r) => d.instrumentIds.includes(r.instrument_id!)).map((r) => r.instrument_id!))];
      if (overlap.length) return fail('duplicate-instrument', `${instrumentNames(overlap).join(', ')} đã có lịch ${d.round}/${d.year} của chương trình này. Sửa lịch đã có hoặc chọn máy khác.`);
    }
    const before = id ? db.prepare('SELECT instrument_id, submitted_at, submitted_by FROM eqa_schedule_instruments WHERE schedule_id=?').all(id) as { instrument_id: string; submitted_at: string; submitted_by: string }[] : [];
    // Dấu nộp/báo cáo thuộc đúng máy của lịch; không được gỡ để làm mất hồ sơ.
    const current = id ? scheduleById(id) : null;
    const removedRecorded = (current?.instruments ?? []).filter((m) => (m.submitted_at || m.reported) && !d.instrumentIds.includes(m.instrument_id));
    if (removedRecorded.length) return fail('locked', `${instrumentNames(removedRecorded.map((m) => m.instrument_id)).join(', ')} đã nộp hoặc có báo cáo; không thể gỡ máy khỏi lịch này.`);
    // Dấu nộp gắn với đúng chương trình–năm–đợt của lịch (EQA-REVIEW mục 5): không
    // chuyển lịch đã có dấu nộp/báo cáo sang đợt khác, vì dấu nộp sẽ đi theo sai đợt.
    if (current && eqaScheduleLocked(current) && (current.program_id !== programId || current.year !== d.year || current.round_no !== d.roundNo)) {
      return fail('locked', 'Lịch đã có dấu nộp hoặc báo cáo; không thể chuyển sang chương trình, năm hoặc đợt khác. Thêm lịch mới cho đợt đó.');
    }
    if (current?.round_id && !before.length && d.instrumentIds.length) {
      const recorded = reportedInstruments(current.round_id).get(current.round_id);
      if (recorded && [...recorded].some(iid => !d.instrumentIds.includes(iid))) return fail('locked', 'Lịch chung đã có báo cáo. Cần giữ đủ các máy đã có kết quả trong đợt.');
    }
    if (current?.round_id && before.length && !d.instrumentIds.length && reportedInstruments(current.round_id).get(current.round_id)?.size) {
      return fail('locked', 'Đợt đã có báo cáo của máy khác. Bỏ hết máy sẽ làm lịch này thành "Đã có báo cáo" và mất nhắc hạn. Giữ ít nhất một máy, hoặc xoá lịch nếu không dùng nữa.');
    }
    // Ngày nộp không trước ngày chạy hoặc ngày nhận mẫu, cùng quy tắc với lúc ghi
    // nộp. Chỉ xét khi đổi ngày để lịch cũ vẫn sửa được các trường khác.
    const start = d.runDate || d.receiveDate;
    if (current && start && (d.runDate !== current.run_date || d.receiveDate !== current.receive_date)) {
      const first = [current.submitted_date, ...current.instruments.map(m => m.submitted_date)].filter(Boolean).sort()[0];
      if (first && first < start) return fail(d.runDate ? 'run-after-submitted' : 'receive-after-submitted',
        `${d.runDate ? 'Ngày chạy mẫu' : 'Ngày nhận mẫu'} ${viDate(start)} sau ngày đã nộp kết quả ${viDate(first)}. Kiểm tra lại ngày, hoặc sửa ngày nộp trước.`);
    }
    const sameInstruments = before.length === d.instrumentIds.length && before.every((m) => d.instrumentIds.includes(m.instrument_id));
    const fields = [d.year, d.round, d.roundNo, d.sampleType, d.receiveDate, d.runDate, d.dueDate, d.assignee, d.assigneeId, d.note];
    if (existing && existing.program_id === programId && sameInstruments
      && fields.every((value, i) => existing[['year', 'round', 'round_no', 'sample_type', 'receive_date', 'run_date', 'due_date', 'assignee', 'assignee_id', 'note'][i]] === value)) {
      return w.noChange(scheduleById(id)!);
    }
    const savedId = id || uid();
    w.commit((tx) => {
      if (id) checkEditVersion(input.expectedVersion, scheduleById(id)?.edit_version);
      const now = nowIso();
      if (!programId) {
        programId = uid();
        db.prepare('INSERT INTO eqa_programs(id,name,provider,program_code,unit_code,created_at,sample_type) VALUES (?,?,?,?,?,?,?)').run(programId, d.programName, d.provider, '', '', now, d.sampleType);
      }
      if (existing) {
        db.prepare(`UPDATE eqa_schedule SET program_id=?,year=?,round=?,round_no=?,sample_type=?,receive_date=?,run_date=?,due_date=?,assignee=?,assignee_id=?,note=?,updated_at=? WHERE id=?`)
          .run(programId, ...fields, now, savedId);
      } else {
        db.prepare(`INSERT INTO eqa_schedule(id,program_id,year,round,round_no,sample_type,receive_date,run_date,due_date,assignee,assignee_id,note,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(savedId, programId, ...fields, now, now);
      }
      for (const m of before) {
        if (!d.instrumentIds.includes(m.instrument_id)) db.prepare('DELETE FROM eqa_schedule_instruments WHERE schedule_id=? AND instrument_id=?').run(savedId, m.instrument_id);
      }
      // Đợt đã đánh dấu nộp cả đợt trước khi khai máy: lần nộp đó phủ mọi máy.
      const inherited = !before.length && existing?.submitted_at ? [String(existing.submitted_at), String(existing.submitted_by ?? '')] : ['', ''];
      for (const iid of d.instrumentIds) {
        if (!before.some((m) => m.instrument_id === iid)) db.prepare('INSERT INTO eqa_schedule_instruments(schedule_id,instrument_id,submitted_at,submitted_by) VALUES (?,?,?,?)').run(savedId, iid, ...inherited);
      }
      // Khi gỡ máy cuối không khôi phục dấu chung đã chuyển xuống từng máy,
      // kể cả lịch cũ còn đồng thời cả hai dấu.
      if (existing?.submitted_at && (before.length || d.instrumentIds.length)) {
        db.prepare("UPDATE eqa_schedule SET submitted_at='', submitted_by='' WHERE id=?").run(savedId);
      }
      const name = (db.prepare('SELECT name FROM eqa_programs WHERE id=?').get(programId) as { name: string }).name;
      const parts = [name, `${d.round}/${d.year}`, d.sampleType, `hạn nộp ${viDate(d.dueDate)}`,
        d.instrumentIds.length ? `máy: ${instrumentNames(d.instrumentIds).join(', ')}` : '', d.assignee ? `phụ trách ${d.assignee}` : ''];
      // Sửa lịch ghi rõ từng trường cũ và mới để tra lại được ai đổi gì.
      const show = (value: unknown) => String(value || '(trống)');
      const edits = !current ? [] : ([
        ['chương trình', current.program_name, name], ['đợt', `${current.round}/${current.year}`, `${d.round}/${d.year}`], ['loại mẫu', current.sample_type, d.sampleType],
        ['ngày nhận', current.receive_date && viDate(current.receive_date), d.receiveDate && viDate(d.receiveDate)],
        ['ngày chạy', current.run_date && viDate(current.run_date), d.runDate && viDate(d.runDate)],
        ['hạn nộp', viDate(current.due_date), viDate(d.dueDate)],
        ['máy', instrumentNames(before.map(m => m.instrument_id)).sort().join(', '), instrumentNames(d.instrumentIds).sort().join(', ')],
        ['phụ trách', current.assignee, d.assignee], ['ghi chú', current.note, d.note],
      ] as const).filter(([, from, to]) => from !== to).map(([label, from, to]) => `${label}: ${show(from)} → ${show(to)}`);
      tx.audit(existing ? 'Sửa lịch ngoại kiểm' : 'Thêm lịch ngoại kiểm',
        (edits.length ? [name, `${d.round}/${d.year}`, ...edits] : parts.filter(Boolean)).join(' · '), name);
      tx.changed(['eqa_schedule', 'eqa_schedule_instruments', 'eqa_programs']);
    });
    return { ok: true, data: scheduleById(savedId)! };
  });

  /** Chỉ sửa máy người dùng đã đổi, kiểm lại dấu nộp của chính máy đó. */
  const markEqaSubmitted = writeCommand(db, 'markEqaSubmitted', 'write', (w, raw: unknown): IpcResult<EqaScheduleRow> => {
    const input = objectInput(objectInput(raw).data);
    const id = cleanId(input.id), submitted = input.submitted === true;
    const row = scheduleById(id);
    if (!row) return fail('not-found', 'Không tìm thấy đợt trong lịch.');
    const actor = w.actor.name || w.actor.username;
    const today = isoLocalDate();
    /** Ngày nộp thực tế do người dùng ghi; máy trạm cũ không gửi thì là hôm nay. */
    const submitDay = (value: unknown) => value === undefined ? today : String(value);
    const dayError = (day: string) => {
      if (!validLocalDate(day) || day > today) return fail<EqaScheduleRow>('submitted-date', 'Chọn ngày nộp hợp lệ, không sau hôm nay.');
      const [start, label] = row.run_date ? [row.run_date, 'ngày chạy mẫu'] : [row.receive_date, 'ngày nhận mẫu'];
      return start && day < start ? fail<EqaScheduleRow>('submitted-date',
        `Ngày nộp ${viDate(day)} trước ${label} ${viDate(start)} trong lịch. Kiểm tra ngày nộp, hoặc sửa lịch nếu đã làm sớm hơn.`) : null;
    };
    // Giữ giờ bấm khi nộp trong ngày; ngày ghi bù lấy giữa trưa để không lệch ngày.
    const stampOf = (day: string) => day === today ? nowIso() : new Date(`${day}T12:00:00`).toISOString();
    const dayNote = (day: string) => {
      const late = daysBetween(row.due_date, day);
      return ` · ngày nộp ${viDate(day)}${late > 0 ? ` · nộp trễ ${late} ngày` : ''}`;
    };
    const where = `${row.program_name} · ${row.round}/${row.year}`;
    const stale = () => fail<EqaScheduleRow>('stale', 'Tình trạng nộp hoặc danh sách máy đã thay đổi. Mở lại lịch để kiểm tra trước khi ghi.');
    if (!row.instruments.length) {
      if (typeof input.submitted !== 'boolean' || input.changes !== undefined || input.instrumentIds !== undefined ||
        (input.expectedSubmittedAt !== undefined && input.expectedSubmittedAt !== row.submitted_at)) return stale();
      const day = submitDay(input.submittedDate);
      if (!!row.submitted_at === submitted && (!submitted || input.submittedDate === undefined || day === row.submitted_date)) return w.noChange(row);
      const invalid = submitted ? dayError(day) : null;
      if (invalid) return invalid;
      w.commit((tx) => {
        db.prepare('UPDATE eqa_schedule SET submitted_at=?, submitted_by=?, updated_at=? WHERE id=?')
          .run(submitted ? stampOf(day) : '', submitted ? actor : '', nowIso(), id);
        tx.audit(submitted ? row.submitted_at ? 'Sửa ngày nộp ngoại kiểm' : 'Đã nộp kết quả ngoại kiểm' : 'Bỏ đánh dấu đã nộp ngoại kiểm',
          `${where} · hạn nộp ${viDate(row.due_date)}${submitted ? dayNote(day) : ''}`, row.program_name);
        tx.changed(['eqa_schedule']);
      });
      return { ok: true, data: scheduleById(id)! };
    }
    const changes = new Map<string, string>();
    const machines = new Map(row.instruments.map(m => [m.instrument_id, m]));
    if (Array.isArray(input.changes)) {
      if (input.instrumentIds !== undefined || input.submitted !== undefined) return stale();
      for (const item of input.changes) {
        const change = objectInput(item), iid = cleanId(change.instrumentId);
        const m = machines.get(iid);
        if (!m || m.reported || change.expectedSubmittedAt !== m.submitted_at) return stale();
        if (changes.has(iid) || typeof change.submitted !== 'boolean') return fail('invalid-instrument', 'Thay đổi dấu nộp theo máy không hợp lệ.');
        const day = submitDay(change.submittedDate);
        const invalid = change.submitted ? dayError(day) : null;
        if (invalid) return invalid;
        // Máy đã nộp mà không kèm ngày mới thì giữ nguyên ngày cũ.
        changes.set(iid, !change.submitted ? '' : m.submitted_at && change.submittedDate === undefined ? m.submitted_date : day);
      }
    } else {
      // Máy trạm cũ chỉ được bổ sung dấu. Máy ngoài danh sách không đồng nghĩa
      // với yêu cầu bỏ nộp và không được tự xoá dấu của người khác.
      if (input.changes !== undefined || input.expectedSubmittedAt !== undefined || input.submitted === false) return stale();
      const ids = Array.isArray(input.instrumentIds) ? input.instrumentIds.map(v => cleanId(v)) : submitted ? [...machines.keys()] : [];
      if (!ids.length) return stale();
      for (const iid of ids) {
        if (!machines.has(iid)) return fail('invalid-instrument', 'Máy không thuộc đợt này.');
        const m = machines.get(iid)!;
        if (!m.reported) changes.set(iid, m.submitted_date || today);
      }
      const invalid = [...changes.values()].includes(today) ? dayError(today) : null;
      if (invalid) return invalid;
    }
    const marking = row.instruments.filter(m => !!changes.get(m.instrument_id) && changes.get(m.instrument_id) !== m.submitted_date);
    const clearing = row.instruments.filter(m => m.submitted_at && changes.get(m.instrument_id) === '');
    if (!marking.length && !clearing.length) return w.noChange(row);
    w.commit((tx) => {
      const now = nowIso();
      const set = db.prepare('UPDATE eqa_schedule_instruments SET submitted_at=?, submitted_by=? WHERE schedule_id=? AND instrument_id=?');
      for (const m of marking) set.run(stampOf(changes.get(m.instrument_id)!), actor, id, m.instrument_id);
      for (const m of clearing) set.run('', '', id, m.instrument_id);
      db.prepare("UPDATE eqa_schedule SET submitted_at='', submitted_by='', updated_at=? WHERE id=?").run(now, id);
      for (const [action, group] of [['Đã nộp kết quả ngoại kiểm', marking.filter(m => !m.submitted_at)], ['Sửa ngày nộp ngoại kiểm', marking.filter(m => m.submitted_at)]] as const) {
        for (const day of new Set(group.map(m => changes.get(m.instrument_id)!))) {
          tx.audit(action, `${where} · máy: ${group.filter(m => changes.get(m.instrument_id) === day).map((m) => m.instrument_name).join(', ')} · hạn nộp ${viDate(row.due_date)}${dayNote(day)}`, row.program_name);
        }
      }
      if (clearing.length) tx.audit('Bỏ đánh dấu đã nộp ngoại kiểm', `${where} · máy: ${clearing.map((m) => m.instrument_name).join(', ')}`, row.program_name);
      tx.changed(['eqa_schedule', 'eqa_schedule_instruments']);
    });
    return { ok: true, data: scheduleById(id)! };
  });

  /** Xoá một đợt khỏi lịch (lập nhầm). Đợt đã nộp (dù chỉ một máy) hoặc đã có
   * báo cáo là hồ sơ, không xoá. */
  const removeEqaSchedule = writeCommand(db, 'removeEqaSchedule', 'write', (w, raw: unknown): IpcResult<{ id: string }> => {
    const id = cleanId(objectInput(objectInput(raw).data).id);
    const row = scheduleById(id);
    if (!row) return fail('not-found', 'Không tìm thấy đợt trong lịch.');
    if (eqaScheduleLocked(row)) {
      return fail('locked', 'Đợt đã nộp hoặc đã có báo cáo là hồ sơ, không xoá được.');
    }
    w.commit((tx) => {
      checkEditVersion(objectInput(objectInput(raw).data).expectedVersion, scheduleById(id)?.edit_version);
      db.prepare('DELETE FROM eqa_schedule_instruments WHERE schedule_id=?').run(id);
      db.prepare('DELETE FROM eqa_schedule WHERE id=?').run(id);
      tx.audit('Xoá lịch ngoại kiểm', `${row.program_name} · ${row.round}/${row.year} · hạn nộp ${viDate(row.due_date)}`, row.program_name);
      tx.changed(['eqa_schedule']);
    });
    return { ok: true, data: { id } };
  });

  function getEqaWorkload(raw: unknown): EqaWorkload {
    // Dùng lại danh sách đã kiểm tra phạm vi và các đợt đã đọc khi lập hàng chờ.
    const views: EqaRoundView[] = [];
    const reader = createEqaCorrectiveReader(db, listEqaRounds, (id, cache) => {
      const view = getEqaRound(id, undefined, cache);
      if (view) views.push(view);
      return view;
    });
    const rows = reader.listEqaCorrective(raw);
    const records = readEqaRecordLinks(db);
    const { instrumentId } = raw as EqaReportScope;
    const rounds = views.filter(view => !instrumentId || view.instruments.some(i => i.instrument_id === instrumentId))
      .map(view => {
        const states = (instrumentId ? [instrumentId] : view.instruments.map(i => i.instrument_id)).map(id => roundReviewState(view, id, records));
        const state = states.includes('pending') ? 'pending' : states.includes('preliminary') ? 'preliminary' : 'analysis';
        return { round_id: view.round.id, state } as const;
      });
    const counts = { required: 0, ongoing: 0, closed: 0 };
    for (const row of rows) {
      const status = eqaCorrectiveStatus(row);
      if (status !== 'warning') counts[status]++;
    }
    return { rounds, ...counts };
  }

  return { ...createEqaCorrectiveReader(db, listEqaRounds, (id, cache) => getEqaRound(id, undefined, cache)), ...createEqaReportHandlers(db, listEqaRounds, getEqaRound, reportDatesByRound), getEqaWorkload, listEqaRounds, getEqaRound, getEqaSeries, getEqaInstrumentGrid, listEqaAttention, previewEqaImport, importEqaRound, cancelEqaRound,
    listEqaSchedule, claimEqaReminders, listEqaPrograms, listEqaAssignees, saveEqaSchedule, markEqaSubmitted, removeEqaSchedule };
}
