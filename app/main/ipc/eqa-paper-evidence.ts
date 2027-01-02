// Chỉ đọc khi lập phiếu đợt. Căn cứ đã ký đi cùng bản chụp, không tra cứu lại khi mở lịch sử.
import type { EqaDecisionRow, EqaNceEvidence, EqaPaperEvidence, EqaRoundView } from '../../shared/qc-api';
import type { Db } from '../db/sqlite-like';
import { loadNce, readNceConfig } from '../db/nce-repository';
import { nceRunOutcomesByLot } from '../db/nce-evaluation';
import { readEqaRecordLinks } from '../db/eqa-record-links';
import { NCE_CAUSE_CATEGORY_LABEL, NCE_CAUSE_STATUS_LABEL, NCE_EFFECTIVENESS_RESULT_LABEL, NCE_PATIENT_OUTCOME_LABEL } from '../domain/nce/labels';
import { uncorrectedPatientImpacts } from '../domain/nce/tier';
import { scheduledEqaDate } from './eqa-corrective-reader';

type Link = NonNullable<EqaPaperEvidence['nce']>;

/** Quyền xem thẻ Ngoại kiểm không tự cấp quyền đọc chi tiết hồ sơ sự cố. */
export function publicEvidence(rows: EqaPaperEvidence[]) {
  return rows.map(item => {
    if (!item.nce) return item;
    const { code, status, owner, due_date } = item.nce;
    return { ...item, nce: { code, status, owner, due_date } };
  });
}

/** Không trả phụ lục trong lịch sử nhập đợt. Mở phiếu qua getEqaReport để kiểm tra phạm vi và quyền. */
export function withoutPaperEvidence(d: EqaDecisionRow): EqaDecisionRow {
  if (!d.type.endsWith('_review')) return d;
  try {
    const p = JSON.parse(d.payload_json);
    if (p?.snapshot?.paper_evidence) {
      delete p.snapshot.paper_evidence;
      return { ...d, payload_json: JSON.stringify(p) };
    }
    return d;
  } catch { return { ...d, payload_json: '{}' }; }
}

function nceLink(loaded: NonNullable<ReturnType<typeof loadNce>>): Link {
  const { row, decisions, actions, dossier } = loaded;
  const impact = uncorrectedPatientImpacts(dossier.patientImpacts).at(-1);
  const actor = impact && decisions.find(d => d.id === impact.decisionId);
  const efficacy = dossier.effectivenessReviews.at(-1);
  return {
    code: row.nce_id, owner: row.owner_name, status: row.status, due_date: row.due_date,
    detail: {
      cause: [row.cause_status && NCE_CAUSE_STATUS_LABEL[row.cause_status], row.cause_category && NCE_CAUSE_CATEGORY_LABEL[row.cause_category], row.cause_text].filter(Boolean).join(' · '),
      correction: row.correction,
      impact: impact ? NCE_PATIENT_OUTCOME_LABEL[impact.outcome] : '',
      assessment_by: actor?.actor_name || '', assessed_at: actor?.decided_at || '',
      reviewed: impact?.reviewedCount ?? (impact?.outcome === 'reported_no_impact' ? impact.resultCount : null),
      affected: impact?.outcome === 'reported_corrected' ? impact.resultCount : null,
      notified: !!impact?.notified,
      actions: actions.filter(a => a.status !== 'cancelled').map(a => ({
        description: a.description, owner: a.owner_name, due_date: a.due_date, done_at: a.status === 'done' ? a.done_at : '',
      })),
      criteria: row.effectiveness_criteria, review_due: row.effectiveness_review_due,
      effectiveness: efficacy ? NCE_EFFECTIVENESS_RESULT_LABEL[efficacy.result] : '', reviewed_at: efficacy?.reviewedAt || '',
    },
  };
}

export function readPaperEvidence(db: Db, view: EqaRoundView, today: string): EqaPaperEvidence[] {
  const { round, results } = view;
  const { linkOf } = readEqaRecordLinks(db);
  const links = new Map(results.map(result => [result.id, linkOf(round, result)]));
  // Mẫu đứng tên đã được đính chính thì mẫu đi cùng đầu tiên mang căn cứ của hồ sơ.
  const holders = new Map<string, string>();
  for (const [id, link] of links) if (link && (link.own || !holders.has(link.id))) holders.set(link.id, id);
  const dates = new Map<string, string>();
  const runs = new Map<string, ReturnType<typeof nceRunOutcomesByLot>>();
  const windowDays = readNceConfig(db).recurrenceWindowDays;
  return results.map(result => {
    const link = links.get(result.id);
    const linked = link && holders.get(link.id) === result.id ? loadNce(db, link.id, today, windowDays) : null;
    let recorded = '';
    if (linked) {
      try {
        const saved = JSON.parse(linked.row.eqa_snapshot_json) as EqaNceEvidence;
        if (saved.round.id === round.id && saved.result.test_id === result.test_id && saved.result.instrument_id === result.instrument_id) recorded = saved.run_date;
      } catch { /* Hồ sơ cũ thiếu ngày chạy chỉ có thể đối chiếu theo lịch. */ }
    }
    const machine = result.instrument_id;
    if (!dates.has(machine)) dates.set(machine, scheduledEqaDate(db, round, machine));
    const date = recorded || dates.get(machine) || '';
    let iqc: EqaPaperEvidence['iqc'] = null;
    if (date && date <= today) {
      if (!runs.has(result.test_id)) runs.set(result.test_id, nceRunOutcomesByLot(db, result.test_id));
      const day = runs.get(result.test_id)!.filter(r => r.date === date);
      iqc = { total: day.length, rejected: day.filter(r => r.rejected).length, incomplete: day.filter(r => !r.complete).length };
    }
    return { result_id: result.id, ...(link && !linked && { covered_by: link.code }), run_date: date, run_source: recorded ? 'nce' : date ? 'schedule' : '', iqc, nce: linked && nceLink(linked) };
  });
}
