// Phiếu xem xét ngoại kiểm: chụp đúng số liệu lúc ký, giữ mọi lần xem xét.
import type { Db } from '../db/sqlite-like';
import type { EqaPaperEvidence, EqaReportReview, EqaReportScope, EqaReportView, EqaResultRow, EqaReviewDraft, EqaReviewKind, EqaRoundRow, EqaRoundSummary, EqaRoundView } from '../../shared/qc-api';
import { hasUserCapability, parseUserCapabilities } from '../domain/capabilities';
import { isoLocalDate } from '../domain/local-date';
import { cleanId, uid } from '../domain/text-utils';
import { sha256Hex } from '../domain/sha256';
import { eqaCounts } from '../domain/eqa/evaluation';
import { eqaReviewStage, roundSamples } from '../domain/eqa/overview';
import { EQA_PAPER_LIMITS, usesCarReference } from '../domain/eqa/report-form';
import { EQA_SOURCE_TYPES, eqaReportSource, readEqaSource, slotKey, type sourceIndex } from '../domain/eqa/report-source';
import { parseEqaReview } from '../domain/eqa/review-input';
import { nowIso, requireWrite, type IpcResult } from './shared';
import { writeCommand } from './write-command';
import { publicEvidence, readPaperEvidence } from './eqa-paper-evidence';
import { eqaCaseGroups } from '../domain/eqa/investigation';
import { readEqaRecordLinks, type EqaRecordLinks } from '../db/eqa-record-links';
import type { EqaReadCache } from './eqa-handlers';

const object = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
const fail = (code: string, message: string): IpcResult<EqaReportView> => ({ ok: false, error: { code, message } });
/** Lần nhập có chạm tới máy này không. Lần nhập cũ chưa ghi danh sách máy được
 * coi là có, để không bỏ sót nguồn của hồ sơ trước khi sửa (17/11/2026). */
const touches = (d: { payload_json: string }, instrumentId: string) => {
  const ids = readEqaSource(d.payload_json).instrumentIds;
  return !Array.isArray(ids) || ids.includes(instrumentId);
};
type ReviewDecision = { id: string; type: EqaReviewKind; payload_json: string; actor_name: string; decided_at: string };
/** Tăng khi đổi cách tính dấu số liệu hoặc dấu căn cứ của phiếu. */
const FINGERPRINT_VERSION = 2;
type ReviewPayload = { scope: EqaReportScope; fingerprint: string; fingerprintVersion?: number; draft: EqaReviewDraft; preliminaryId?: string; snapshot?: EqaReportView };
const sameScope = (a: EqaReportScope, b: EqaReportScope) => a.programId === b.programId && a.year === b.year
  && (a.roundId || '') === (b.roundId || '') && (a.instrumentId || '') === (b.instrumentId || '');
function reviewView(d: ReviewDecision, p: ReviewPayload, fingerprint: string): EqaReportReview {
  const signed = signedFingerprint(p);
  // Với phiếu cũ, chỉ suy liên kết từ bản chụp ngay trước khi ký phân tích.
  const preliminaryId = d.type === 'analysis_review' ? p.preliminaryId
    ?? p.snapshot?.reviews?.find(r => r.kind === 'preliminary_review' && r.fingerprint === p.fingerprint)?.id : undefined;
  return { id: d.id, kind: d.type, conclusion: p.draft.conclusion, communication: p.draft.communication, warning_note: p.draft.warningNote,
    preliminary_id: preliminaryId,
    received_date: p.draft.receivedDate, next_review_date: p.draft.nextReviewDate, actor_name: d.actor_name, decided_at: d.decided_at,
    fingerprint: signed, current: signed === fingerprint, alternatives: p.draft.alternatives || [],
    assessment: p.draft.assessment || 'pending', car_decision: p.draft.carDecision || 'pending', car_reference: usesCarReference(p.draft.carDecision) ? p.draft.carReference || '' : '', communication_date: p.draft.communicationDate || '' };
}

/** Lịch sử mới nhất trước. Chỉ ghép phân tích ký trên chính sơ khởi hiện hành. */
function currentReviewChain(reviews: EqaReportReview[]) {
  const preliminary = reviews.find(r => r.kind === 'preliminary_review');
  const analysis = reviews.find(r => r.kind === 'analysis_review');
  return reviews.map(r => ({ ...r, current: r.current && (r.kind === 'system_review' ? r === reviews[0]
    : r.kind === 'preliminary_review' ? r === preliminary
    : r === analysis && !!preliminary?.current && r.preliminary_id === preliminary.id) }));
}

function forMachine(view: EqaRoundView, instrumentId: string): EqaRoundView {
  const decisions = view.decisions.filter((d) => !EQA_SOURCE_TYPES.includes(d.type) || touches(d, instrumentId));
  const results = view.results.filter((r) => r.instrument_id === instrumentId);
  const count = eqaCounts(results.map((r) => r.class));
  const instruments = view.instruments.filter((i) => i.instrument_id === instrumentId);
  return { ...view, results, instruments, decisions, round: { ...view.round,
    ...eqaReportSource(view, instrumentId),
    total: count.total, ok: count.ok, warn: count.warn, rej: count.rej, accept_pct: count.acceptPct,
    instruments: instruments.map((i) => i.instrument_name), by_instrument: instruments,
    missing_instruments: view.round.missing_instruments.filter((i) => i.instrument_id === instrumentId) } };
}

const byKey = (a: unknown[], b: unknown[]) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1;
const slotOf = (r: EqaResultRow) => [r.instrument_id, r.test_id, r.sample, r.code];

/** Dấu số liệu của phiếu. Chỉ gồm mã định danh, số liệu và tín hiệu quyết định
 * việc điều tra, xếp theo mã: đổi tên xét nghiệm, tên máy hay danh mục không làm
 * mất hiệu lực chữ ký. Điểm J, số đợt đã có và TEa thay đổi theo dữ liệu ngoài
 * phiếu nên không đưa vào. Mã dòng và số phiên bản đổi khi bổ sung máy khác. */
function reportFingerprint(scope: EqaReportScope, rounds: EqaRoundView[]) {
  const stable = (r: EqaResultRow) => [...slotOf(r), r.unit, r.result, r.assigned, r.sigma_p, r.z_provider, r.z_official, r.class,
    r.method, r.peer_group, r.peer, r.trend ? [r.trend.signals, r.trend.unsuccessful] : null];
  return sha256Hex(JSON.stringify([scope.programId, scope.year, scope.roundId || '', scope.instrumentId || '',
    rounds.map(({ round, results, config, decisions }) => [round.id, round.year, round.round_no, round.round, round.report_code, round.report_date,
      round.assigned_level, config, results.map(stable).sort(byKey),
      decisions.filter((d) => EQA_SOURCE_TYPES.includes(d.type)).map((d) => d.payload_json)])]));
}

/** Căn cứ nội kiểm, TEa và hồ sơ NCE đi cùng phiếu đợt. Mã dòng kết quả đổi khi
 * nhập thêm máy nên được thay bằng máy, xét nghiệm và mẫu. */
function evidenceKeyOf(facts: readonly EqaPaperEvidence[] | undefined, rows: readonly EqaResultRow[]) {
  if (!facts) return undefined;
  const byResult = new Map(facts.map(e => [e.result_id, e]));
  return sha256Hex(JSON.stringify(rows.map(r => [...slotOf(r), { ...byResult.get(r.id), result_id: undefined },
    r.tea_pct, r.tea_note, r.within_tea]).sort(byKey)));
}

/** Phiếu ký trước khi đổi cách tính dấu được tính lại từ chính ảnh chụp lúc ký,
 * nên việc nâng cấp không tự làm mất hiệu lực chữ ký cũ. */
function signedFingerprint(p: ReviewPayload) {
  if (p.fingerprintVersion === FINGERPRINT_VERSION || !Array.isArray(p.snapshot?.rounds)) return p.fingerprint;
  try { return reportFingerprint(p.scope, p.snapshot.rounds); } catch { return p.fingerprint; }
}
function signedEvidenceKey(p: ReviewPayload) {
  if (p.fingerprintVersion === FINGERPRINT_VERSION || !Array.isArray(p.snapshot?.rounds)) return p.snapshot?.evidence_key;
  return evidenceKeyOf(p.snapshot.paper_evidence, p.snapshot.rounds.flatMap(r => r.results));
}

/** Số hồ sơ NCE cần có (N-09), hồ sơ đang liên kết và kết quả chưa có hồ sơ. */
function investigationOf(rounds: readonly EqaRoundView[], { linkOf }: EqaRecordLinks): NonNullable<EqaReportView['investigation']> {
  const codes = new Set<string>(), unlinked: string[] = [];
  let required = 0;
  for (const { round, results } of rounds) {
    for (const r of results) { const link = linkOf(round, r); if (link) codes.add(link.code); }
    for (const { lead, covers, record } of eqaCaseGroups(results, r => linkOf(round, r))) {
      required++;
      if (!record) unlinked.push([lead.test_name, lead.instrument_name, round.round,
        [lead, ...covers].map(r => r.sample).filter(Boolean).join(', ')].filter(Boolean).join(' · '));
    }
  }
  const all = [...codes], reference = all.join(', ');
  return { required, unlinked, reference: reference.length <= EQA_PAPER_LIMITS.carReference ? reference : `${all[0]} và ${all.length - 1} hồ sơ khác` };
}

/** Phiếu phân tích và phiếu năm chỉ ký được khi mọi kết quả phải điều tra đã có
 * hồ sơ. Hồ sơ bị huỷ sau khi ký thì phải xem xét lại, kể cả khi đã lập hồ sơ
 * khác: phiếu đang ghi mã của hồ sơ không còn hiệu lực.
 * Phiếu ký trước khi lưu căn cứ này không bị mất hiệu lực vì nâng cấp. */
function recordsHold(kind: string, p: ReviewPayload, records: EqaRecordLinks, unlinked: () => number) {
  return kind === 'preliminary_review' || p.snapshot?.investigation?.unlinked.length !== 0
    || (unlinked() === 0 && !records.unknownCode(p.draft.carReference || ''));
}

/** Tách chuỗi ký của từng máy và của phiếu tổng hợp (khoá rỗng).
 * Chỉ tính dấu vân tay cho phạm vi thực sự có chữ ký. */
function roundReviewChains(view: EqaRoundView, records: EqaRecordLinks, instrumentId?: string) {
  const { program_id: programId, year, id: roundId } = view.round;
  const scopes = new Map<string, { fingerprint: string; unlinked: () => number }>();
  const byScope = new Map<string, EqaReportReview[]>();
  for (const d of view.decisions) {
    if (d.type !== 'preliminary_review' && d.type !== 'analysis_review') continue;
    let saved: ReviewPayload;
    try { saved = JSON.parse(d.payload_json) as ReviewPayload; } catch { continue; }
    const machine = saved?.scope?.instrumentId || '';
    if (!saved?.scope || (instrumentId && machine && machine !== instrumentId)) continue;
    const scope = { programId, year, roundId, ...(machine ? { instrumentId: machine } : {}) };
    if (!sameScope(saved.scope, scope)) continue;
    let current = scopes.get(machine);
    if (!current) {
      const scoped = [machine ? forMachine(view, machine) : view];
      let count: number | undefined;
      scopes.set(machine, current = { fingerprint: reportFingerprint(scope, scoped), unlinked: () => count ??= investigationOf(scoped, records).unlinked.length });
    }
    if (!saved.draft) continue;
    const reviews = byScope.get(machine) ?? [];
    const review = reviewView({ ...d, type: d.type }, saved, current.fingerprint);
    reviews.push({ ...review, current: review.current && recordsHold(d.type, saved, records, current.unlinked) });
    byScope.set(machine, reviews);
  }
  for (const [id, reviews] of byScope) byScope.set(id, currentReviewChain(reviews));
  return byScope;
}

/** Đợt được bao phủ bởi phiếu đúng máy hoặc phiếu tất cả máy còn hiệu lực. */
export function roundReviewState(view: EqaRoundView, instrumentId: string, records: EqaRecordLinks) {
  const current = [...roundReviewChains(view, records, instrumentId).values()].flat().filter(r => r.current);
  return current.some(r => r.kind === 'analysis_review') ? 'analysis' : current.length ? 'preliminary' : 'pending';
}

const REVIEW_TYPES = ['preliminary_review', 'analysis_review', 'system_review'];

export function createEqaReportHandlers(db: Db, list: () => EqaRoundRow[], get: (id: unknown, history?: 'source', cache?: EqaReadCache) => EqaRoundView | null,
  reportDatesByRound: () => Map<string, ReturnType<typeof sourceIndex>>) {
  /** Đọc đợt một lần, không dựng báo cáo năm hay chuyển bản chụp chữ ký sang bảng. */
  function getEqaRoundSummary(id: unknown): EqaRoundSummary {
    const view = typeof id === 'string' && cleanId(id) ? get(id) : null;
    if (!view) throw new Error('Không tìm thấy đợt ngoại kiểm.');
    const samples = roundSamples(view.results);
    const chains = view.round.status === 'open' ? roundReviewChains(view, readEqaRecordLinks(db)) : null;
    const stage = (key: string) => chains ? eqaReviewStage(chains.get(key) ?? []) : null;
    return {
      review: stage(''),
      machines: view.instruments.map(({ instrument_id }) => ({
        instrument_id, samples: [...(samples.get(instrument_id) ?? [])], review: stage(instrument_id),
      })),
    };
  }

  function scopeOf(raw: unknown): EqaReportScope {
    const input = object(raw);
    if (typeof input.programId !== 'string' || !Number.isInteger(input.year) || Number(input.year) < 2000 || Number(input.year) > 2100
      || (input.roundId !== undefined && typeof input.roundId !== 'string')
      || (input.instrumentId !== undefined && typeof input.instrumentId !== 'string')) throw new Error('Phạm vi báo cáo ngoại kiểm không hợp lệ.');
    if ((input.roundId && !cleanId(input.roundId)) || (input.instrumentId && !cleanId(input.instrumentId))) throw new Error('Mã đợt hoặc máy xét nghiệm không hợp lệ.');
    return { programId: cleanId(input.programId), year: Number(input.year), ...(input.roundId ? { roundId: cleanId(input.roundId) } : {}),
      ...(input.instrumentId ? { instrumentId: cleanId(input.instrumentId) } : {}) };
  }

  function getEqaReport(raw: unknown, reviewId?: unknown, canReadNce = true): EqaReportView {
    const scope = scopeOf(raw);
    if (reviewId !== undefined) {
      const id = typeof reviewId === 'string' ? cleanId(reviewId) : '';
      if (!id) throw new Error('Mã phiếu xem xét không hợp lệ.');
      const decision = db.prepare(`SELECT d.* FROM eqa_decisions d JOIN eqa_rounds r ON r.id=d.round_id
        WHERE d.id=? AND r.program_id=? AND r.year=? AND d.type IN ('preliminary_review','analysis_review','system_review')`)
        .get(id, scope.programId, scope.year) as ReviewDecision | undefined;
      if (!decision) throw new Error('Không tìm thấy phiếu xem xét trong phạm vi đang chọn.');
      let payload: ReviewPayload;
      try { payload = JSON.parse(decision.payload_json) as ReviewPayload; }
      catch { throw new Error('Không đọc được phiếu xem xét đã lưu.'); }
      if (!payload.scope || !sameScope(payload.scope, scope)) throw new Error('Phiếu xem xét không thuộc phạm vi đang chọn.');
      const saved = payload.snapshot;
      if (!saved?.scope || !sameScope(saved.scope, scope) || saved.fingerprint !== payload.fingerprint
        || !Array.isArray(saved.rounds) || !Array.isArray(saved.reviews) || !saved.totals || !saved.coverage) throw new Error('Phiếu này chưa lưu đầy đủ số liệu tại thời điểm ký để xem lại biểu mẫu.');
      // Ảnh chụp được lưu trước khi thêm quyết định ký: ghép đúng chữ ký vừa chọn,
      // giữ các lần xem xét đã tồn tại lúc đó và không lấy số liệu hiện tại thay thế.
      if (!canReadNce && saved.paper_evidence) saved.paper_evidence = publicEvidence(saved.paper_evidence);
      return { ...saved, reviews: currentReviewChain([{ ...reviewView(decision, payload, saved.fingerprint), current: true },
        ...saved.reviews.filter((r) => r.id !== id).map((r) => ({ ...r, current: r.fingerprint === saved.fingerprint }))]) };
    }
    const program = db.prepare('SELECT name FROM eqa_programs WHERE id=?').get(scope.programId) as { name: string } | undefined;
    if (!program) throw new Error('Không tìm thấy chương trình ngoại kiểm.');
    if (scope.instrumentId && !db.prepare('SELECT id FROM instruments WHERE id=?').get(scope.instrumentId)) throw new Error('Không tìm thấy máy xét nghiệm.');
    const cache: EqaReadCache = {};
    let rounds = list().filter((r) => r.program_id === scope.programId && r.year === scope.year && r.status === 'open' && (!scope.roundId || r.id === scope.roundId))
      .sort((a, b) => a.round_no - b.round_no).map((r) => get(r.id, scope.roundId ? 'source' : undefined, cache)!);
    if (scope.roundId && rounds.length !== 1) throw new Error('Đợt báo cáo đã bị huỷ hoặc không thuộc phạm vi đang chọn.');
    const records = readEqaRecordLinks(db);
    // Phiếu cả năm tổng hợp kết luận của từng đợt nên cần biết đợt nào chưa ký
    // đủ hai bước. Xét trên cả đợt: đợt ký chung mọi máy cũng bao phủ phiếu một máy.
    const unsigned = scope.roundId ? undefined : rounds.flatMap(view => {
      const machines = view.instruments.filter(i => !scope.instrumentId || i.instrument_id === scope.instrumentId);
      const open = machines.filter(i => roundReviewState(view, i.instrument_id, records) !== 'analysis');
      return !open.length ? [] : [view.round.round + (open.length < machines.length ? ` (${open.map(i => i.instrument_name).join(', ')})` : '')];
    });
    // Lọc tại main để bản xem trước, hồ sơ ký và tệp xuất cùng một phạm vi máy.
    // Phiếu một máy lấy mã/ngày báo cáo và tệp nguồn của chính máy đó: nhập máy
    // khác sau không đổi phiếu đã ký của máy này.
    if (scope.instrumentId) rounds = rounds.map(view => forMachine(view, scope.instrumentId!))
      .filter(r => !!scope.roundId || r.results.length > 0);
    // Các lần ký từng đợt không đi vào phiếu năm và dấu số liệu.
    if (!scope.roundId) rounds = rounds.map(view => ({ ...view, decisions: view.decisions.filter(d => !REVIEW_TYPES.includes(d.type)) }));
    const rows = rounds.flatMap((r) => r.results);
    const counts = eqaCounts(rows.map((r) => r.class));
    const tests = new Map<string, EqaReportView['tests'][number]>();
    for (const r of rows) {
      const item = tests.get(r.test_id) ?? { test_id: r.test_id, test_name: r.test_name, instrument_name: r.instrument_name, total: 0, ok: 0, warn: 0, rej: 0 };
      item.total++; item[r.class]++; tests.set(r.test_id, item);
    }
    // Bao phủ xét toàn bộ chương trình, tránh báo thiếu khi xét nghiệm đã tham gia nơi khác.
    const today = isoLocalDate();
    const end = `${scope.year}-12-31` < today ? `${scope.year}-12-31` : today;
    const from = new Date(`${end}T00:00:00Z`);
    from.setUTCFullYear(from.getUTCFullYear() - 1);
    // Ngày 29/02 đã tự chuyển sang 01/03 khi lùi về năm thường.
    if (!end.endsWith('-02-29')) from.setUTCDate(from.getUTCDate() + 1);
    const start = from.toISOString().slice(0, 10);
    // Năm đã qua xét các xét nghiệm có chạy nội kiểm trong cửa sổ đó. Danh mục
    // hôm nay không nói được năm ấy phòng đang vận hành những xét nghiệm nào.
    const past = end < today;
    const missing = db.prepare(`SELECT t.id AS test_id, COALESCE(NULLIF(t.display_name,''),t.name) AS test_name, i.name AS instrument_name
      FROM tests t JOIN instruments i ON i.id=t.instrument_id WHERE (?='' OR i.id=?) AND ${past
        ? 'EXISTS (SELECT 1 FROM qc_points q WHERE q.test_id=t.id AND q.voided=0 AND q.date>=? AND q.date<=?)' : 't.active<>0 AND i.active<>0'}
      ORDER BY i.name,t.name,t.id`).all(scope.instrumentId || '', scope.instrumentId || '', ...(past ? [start, end] : [])) as EqaReportView['coverage']['missing'];
    const sources = reportDatesByRound();
    // Đợt thuộc năm của phiếu vẫn là đã bao phủ khi trung tâm phát hành báo cáo
    // đợt cuối sau khi hết năm.
    const entries = db.prepare(`SELECT r.year,e.round_id,e.sample,e.test_id,t.instrument_id,r.report_date,substr(r.created_at,1,10) AS created
      FROM eqa_results e JOIN eqa_rounds r ON r.id=e.round_id AND r.version=e.version JOIN tests t ON t.id=e.test_id
      WHERE r.status='open' AND (?='' OR t.instrument_id=?)`).all(scope.instrumentId || '', scope.instrumentId || '') as (Record<string, string> & { year: number })[];
    const covered = new Set<string>();
    for (const e of entries) {
      const index = sources.get(e.round_id);
      const day = (index?.slots.get(slotKey(e.instrument_id, e.sample))?.reportDate
        ?? index?.machines.get(e.instrument_id)?.reportDate ?? e.report_date) || e.created;
      if (day >= start && (day <= end || e.year === scope.year)) covered.add(e.test_id);
    }
    const investigation = investigationOf(rounds, records);
    const coverage = { start_date: start, end_date: end, missing: missing.filter(t => !covered.has(t.test_id)) };
    const fingerprint = reportFingerprint(scope, rounds);
    // Phiếu cả năm đang chạy phải xem xét lại khi có thêm xét nghiệm chưa bao phủ
    // mà lần ký chưa ghi phương pháp thay thế. Năm đã qua không đổi theo danh mục.
    const covers = (p: ReviewPayload) => {
      if (scope.roundId || past) return true;
      const noted = new Set((p.draft?.alternatives ?? []).map(a => a.testId));
      return coverage.missing.every(t => noted.has(t.test_id));
    };
    // Phiếu năm ký khi mọi đợt đã ký đủ thì phải xem lại nếu có đợt cần ký lại.
    // Phiếu ký trước khi có điều kiện này không bị mất hiệu lực vì nâng cấp.
    const roundsHold = (p: ReviewPayload) => !unsigned?.length || p.snapshot?.unsigned_rounds?.length !== 0;
    // Chỉ đọc các bản ký thuộc loại phiếu đang xem. Một bản chụp có thể chứa cả năm dữ liệu.
    const decisions = db.prepare(`SELECT d.id, d.type, d.payload_json, d.actor_name, d.decided_at
      FROM eqa_decisions d JOIN eqa_rounds r ON r.id=d.round_id
      WHERE r.program_id=? AND r.year=? AND ${scope.roundId
        ? "d.round_id=? AND d.type IN ('preliminary_review','analysis_review')"
        : "d.type='system_review'"} ORDER BY d.decided_at DESC,d.rowid DESC`)
      .all(scope.programId, scope.year, ...(scope.roundId ? [scope.roundId] : [])) as ReviewDecision[];
    const reviews: EqaReportView['reviews'] = [];
    const signedEvidence = new Map<string, string | undefined>();
    for (const d of decisions) {
      try {
        const p = JSON.parse(d.payload_json) as ReviewPayload;
        if (!sameScope(p.scope, scope)) continue;
        const review = reviewView(d, p, fingerprint);
        reviews.push({ ...review, current: review.current && covers(p) && roundsHold(p) && recordsHold(d.type, p, records, () => investigation.unlinked.length) });
        signedEvidence.set(d.id, signedEvidenceKey(p));
      } catch { /* Hồ sơ cũ không có cấu trúc xem xét này vẫn giữ nguyên trong lịch sử đợt. */ }
    }
    // Dùng dấu riêng để chặn ký trên căn cứ vừa đổi, không vô hiệu hoá phiếu khi NCE tiến triển.
    const facts = scope.roundId ? readPaperEvidence(db, rounds[0], today) : undefined;
    const evidence = facts && !canReadNce ? publicEvidence(facts) : facts;
    const evidenceKey = evidenceKeyOf(facts, rows);
    const chain = currentReviewChain(reviews);
    const latest = chain.find(r => r.current);
    return { scope, program_name: program.name, fingerprint, rounds, paper_evidence: evidence, evidence_key: evidenceKey,
      live_evidence_changed: !!latest && !!scope.roundId && signedEvidence.get(latest.id) !== evidenceKey,
      totals: { total: counts.total, ok: counts.ok, warn: counts.warn, rej: counts.rej, accept_pct: counts.acceptPct },
      tests: [...tests.values()], requires_investigation: investigation.required > 0, investigation, unsigned_rounds: unsigned,
      coverage, reviews: chain };
  }

  const reviewEqaReport = writeCommand(db, 'reviewEqaReport', (actor) => {
    const denied = requireWrite(actor);
    if (denied) return denied;
    const user = db.prepare('SELECT capabilities_json FROM users WHERE id=? AND active<>0').get(actor.userId) as { capabilities_json: string } | undefined;
    return hasUserCapability({ role: actor.role, capabilities: parseUserCapabilities(user?.capabilities_json) }, 'nce.approve') ? null
      : { ok: false, error: { code: 'forbidden', message: 'Cần quyền duyệt hồ sơ (nce.approve) để ký xem xét ngoại kiểm.' } };
  }, (w, raw: unknown): IpcResult<EqaReportView> => {
    const data = object(object(raw).data);
    let report: EqaReportView;
    try { report = getEqaReport(data.scope); } catch (e) { return fail('scope', e instanceof Error ? e.message : 'Phạm vi báo cáo không hợp lệ.'); }
    const checked = parseEqaReview(report, data, isoLocalDate());
    if (!checked.ok) return checked;
    const { draft, preliminaryId } = checked.data;
    const unknown = readEqaRecordLinks(db).unknownCode(draft.carReference || '');
    if (unknown) return fail('carReference', `Không có hồ sơ ${unknown} đang hiệu lực. Kiểm tra lại mã hồ sơ.`);
    w.commit((tx) => {
      // Ảnh chụp là căn cứ của chữ ký, không bị thay bằng dữ liệu của lần nhập sau.
      const snapshot = { ...report, live_evidence_changed: false };
      db.prepare(`INSERT INTO eqa_decisions(id,round_id,type,payload_json,actor_user_id,actor_name,decided_at) VALUES (?,?,?,?,?,?,?)`)
        .run(uid(), report.rounds[0].round.id, draft.kind, JSON.stringify({ scope: report.scope, fingerprint: report.fingerprint, fingerprintVersion: FINGERPRINT_VERSION, preliminaryId, draft, snapshot }), w.actor.userId, w.actor.name || w.actor.username, nowIso());
      tx.audit('Xem xét báo cáo ngoại kiểm', `${report.program_name} · ${report.scope.year} · ${draft.kind}: ${draft.conclusion}`, report.program_name);
      tx.changed(['eqa_decisions', 'eqa_rounds']);
    });
    return { ok: true, data: getEqaReport(report.scope) };
  });
  return { getEqaRoundSummary, getEqaReport, reviewEqaReport };
}
