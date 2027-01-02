// Hàng chờ ngoại kiểm và căn cứ điều tra: chỉ đọc, không suy nguyên nhân.
import type { Db } from '../db/sqlite-like';
import type { EqaCorrectiveRow, EqaNceEvidence, EqaNceSource, EqaReportScope, EqaResultRow, EqaRoundRow, EqaRoundView } from '../../shared/qc-api';
import { listNceRows } from '../db/nce-repository';
import { readEqaRecordLinks } from '../db/eqa-record-links';
import { eqaDayRuns } from '../db/nce-evaluation';
import { cleanId } from '../domain/text-utils';
import { sha256Hex } from '../domain/sha256';
import { isoLocalDate } from '../domain/local-date';
import { eqaNceSourceKey } from '../domain/eqa/source-key';
import { eqaReportSource } from '../domain/eqa/report-source';
import { byDeviation, eqaCaseGroups, eqaInvestigationReasons } from '../domain/eqa/investigation';
import type { EqaReadCache } from './eqa-handlers';

export { eqaNceSourceKey } from '../domain/eqa/source-key';

function sourceOf(round: EqaRoundRow, result: EqaResultRow, key = eqaNceSourceKey({ round, result })): EqaNceSource {
  // Nhập bù đợt trước có thể đổi căn cứ dù kết quả và khoá chống lập trùng vẫn như cũ.
  const { required, reasons } = eqaInvestigationReasons(result);
  const fingerprint = sha256Hex(JSON.stringify([round.id, round.version, result.id, key,
    required, reasons, result.trend, result.assigned_check]));
  return { round, result, required, reasons, fingerprint };
}

function evidenceOf(json: string): EqaNceEvidence | null {
  try {
    const saved = JSON.parse(json) as EqaNceEvidence;
    return saved?.round?.id && saved.result?.id && Array.isArray(saved.reasons) ? saved : null;
  } catch { return null; }
}

const samplesOf = (results: readonly EqaResultRow[]) => results.map(r => r.sample);

export function createEqaCorrectiveReader(db: Db, list: () => EqaRoundRow[], get: (id: unknown, cache?: EqaReadCache) => EqaRoundView | null) {
  function listEqaCorrective(raw: unknown): EqaCorrectiveRow[] {
    const scope = raw as EqaReportScope;
    if (!scope || typeof scope.programId !== 'string' || !cleanId(scope.programId) || !Number.isInteger(scope.year)
      || (scope.roundId !== undefined && (typeof scope.roundId !== 'string' || !cleanId(scope.roundId)))
      || (scope.instrumentId !== undefined && (typeof scope.instrumentId !== 'string' || !cleanId(scope.instrumentId)))) throw new Error('Phạm vi khắc phục ngoại kiểm không hợp lệ.');
    const rounds = list().filter(r => r.program_id === scope.programId && r.year === scope.year && r.status === 'open' && (!scope.roundId || r.id === scope.roundId));
    const { linkOf } = readEqaRecordLinks(db);
    const records = listNceRows(db, isoLocalDate()).filter(r => r.source === 'eqa' && r.eqa_source_key && r.status !== 'cancelled');
    const byId = new Map(records.map(record => [record.id, record]));
    const used = new Set<string>();
    const rows: EqaCorrectiveRow[] = [];
    const summary = (r: typeof records[number]): NonNullable<EqaCorrectiveRow['record']> => ({ id: r.id, nce_id: r.nce_id, status: r.status,
      owner_name: r.owner_name, due_date: r.due_date, overdue_days: r.overdue_days, open_actions: r.open_actions, overdue_actions: r.overdue_actions });
    const cache: EqaReadCache = {};
    for (const round of rounds) {
      const { results } = get(round.id, cache)!;
      const linked = new Map(results.map(result => [result.id, linkOf(round, result)]));
      const groups = eqaCaseGroups(results, r => linked.get(r.id)).filter(g => !g.record);
      const covers = new Map(groups.map(g => [g.lead.id, samplesOf(g.covers)]));
      const covered = new Set(groups.flatMap(g => g.covers.map(r => r.id)));
      for (const result of results) {
        const link = linked.get(result.id);
        // Mẫu đi cùng hiện ở dòng của hồ sơ, kể cả khi mẫu đứng tên đã được đính chính.
        if (scope.instrumentId && result.instrument_id !== scope.instrumentId || covered.has(result.id) || link && !link.own) continue;
        const source = sourceOf(round, result);
        const record = link && byId.get(link.id);
        if (!source.reasons.length && !record) continue;
        if (record) used.add(record.id);
        rows.push({ ...source, current: true, record: record ? summary(record) : null, evidence: record ? evidenceOf(record.eqa_snapshot_json) : null,
          covered_samples: link ? samplesOf(results.filter(r => r.id !== result.id && linked.get(r.id)?.id === link.id).sort(byDeviation)) : covers.get(result.id) ?? [] });
      }
    }
    for (const record of records) {
      if (used.has(record.id)) continue;
      const saved = evidenceOf(record.eqa_snapshot_json);
      if (!saved || saved.round.program_id !== scope.programId || saved.round.year !== scope.year
        || (scope.roundId && saved.round.id !== scope.roundId) || (scope.instrumentId && saved.result.instrument_id !== scope.instrumentId)) continue;
      rows.push({ round: saved.round, result: saved.result, required: saved.required, reasons: saved.reasons, fingerprint: saved.fingerprint,
        current: false, covered_samples: saved.covered_samples ?? [], record: summary(record), evidence: saved });
    }
    return rows.sort((a, b) => Number(b.required && !b.record) - Number(a.required && !a.record)
      || (b.record?.overdue_days || 0) - (a.record?.overdue_days || 0) || b.round.round_no - a.round.round_no || a.result.test_name.localeCompare(b.result.test_name, 'vi'));
  }
  function getEqaCorrectiveEvidence(raw: unknown): EqaNceEvidence {
    const input = raw as { resultId?: unknown; runDate?: unknown };
    if (typeof input?.resultId !== 'string' || !cleanId(input.resultId)) throw new Error('Mã kết quả ngoại kiểm không hợp lệ.');
    const id = cleanId(input?.resultId);
    const ref = db.prepare('SELECT round_id,version FROM eqa_results WHERE id=?').get(id) as { round_id: string; version: number } | undefined;
    const view = ref ? get(ref.round_id) : null;
    const result = view?.results.find(r => r.id === id);
    if (!view || view.round.status !== 'open' || !result || ref?.version !== view.round.version) throw new Error('Kết quả đã được thay thế hoặc đợt đã bị huỷ. Tải lại danh sách trước khi lập hồ sơ.');
    const runDate = input.runDate === undefined ? scheduledEqaDate(db, view.round, result.instrument_id) : String(input.runDate);
    if (runDate && (!/^\d{4}-\d{2}-\d{2}$/.test(runDate) || !Number.isFinite(Date.parse(runDate)) || new Date(runDate).toISOString().slice(0, 10) !== runDate || runDate > isoLocalDate())) throw new Error('Ngày chạy mẫu ngoại kiểm không hợp lệ hoặc sau hôm nay.');
    const prior = list().filter(r => r.program_id === view.round.program_id && r.status === 'open'
      && (r.year < view.round.year || r.year === view.round.year && r.round_no < view.round.round_no)).sort((a, b) => b.year - a.year || b.round_no - a.round_no);
    const cache: EqaReadCache = {};
    const last = prior.find(r => { const samples = get(r.id, cache)!.results.filter(p => p.test_id === result.test_id); return samples.length > 0 && samples.every(p => p.class === 'ok' && !eqaInvestigationReasons(p).required); });
    const round = { ...view.round, ...eqaReportSource(view, result.instrument_id, result.sample) };
    const { linkOf } = readEqaRecordLinks(db);
    const covers = eqaCaseGroups(view.results, r => linkOf(view.round, r), id).find(g => g.lead.id === id)?.covers ?? [];
    return { ...sourceOf(round, result), covered_samples: samplesOf(covers),
      covered_keys: covers.map(r => eqaNceSourceKey({ round: view.round, result: r })), run_date: runDate, captured_at: new Date().toISOString(),
      last_accepted: last ? { round_id: last.id, round: last.round, year: last.year,
        report_date: last.by_instrument.find(i => i.instrument_id === result.instrument_id)?.report_date ?? last.report_date } : null,
      related_results: view.results.filter(r => r.id !== result.id && (r.instrument_id === result.instrument_id || r.sample === result.sample)),
      iqc_runs: runDate ? eqaDayRuns(db, result.test_id, runDate) : [] };
  }
  return { listEqaCorrective, getEqaCorrectiveEvidence };
}

/** Lịch riêng của máy được ưu tiên hơn lịch chung của đợt. */
export function scheduledEqaDate(db: Db, round: EqaRoundRow, instrumentId: string): string {
  return (db.prepare(`SELECT s.run_date FROM eqa_schedule s
    WHERE s.program_id=? AND s.year=? AND s.round_no=? AND (
      EXISTS (SELECT 1 FROM eqa_schedule_instruments m WHERE m.schedule_id=s.id AND m.instrument_id=?)
      OR NOT EXISTS (SELECT 1 FROM eqa_schedule_instruments m WHERE m.schedule_id=s.id))
    ORDER BY EXISTS (SELECT 1 FROM eqa_schedule_instruments m WHERE m.schedule_id=s.id AND m.instrument_id=?) DESC, s.updated_at DESC LIMIT 1`)
    .get(round.program_id, round.year, round.round_no, instrumentId, instrumentId) as { run_date: string } | undefined)?.run_date || '';
}
