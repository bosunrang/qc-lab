import type { Db } from '../db/sqlite-like';
import type {
  Instrument, IpcResult, MethodAssay, MethodCalculation, MethodCandidate, MethodDetail, MethodEvent, MethodPlan, MethodPolicy,
  MethodRelease, MethodReview, MethodRun, MethodSnapshot, MethodStatus, MethodSummary,
  TeaRef,
} from '../../shared/qc-api';
import { hasUserCapability, parseUserCapabilities } from '../domain/capabilities';
import { blankEp15Plan, blankEp15Runs, calculateEp15, validEp15Run } from '../domain/ep15';
import { resolveMethodReportForm } from '../domain/report-template-validation';
import { readReportTemplateSettings } from '../db/report-templates';
import { EP15_EVIDENCE_MAX, Ep15InputError, ep15Object, ep15Text, isEp15Date, parseEp15Plan, parseEp15Runs } from '../domain/ep15-input';
import { parseEp15Workbook } from '../domain/ep15-workbook';
import { isoLocalDate } from '../domain/local-date';
import { sha256Hex } from '../domain/sha256';
import { findTeaSuggestion, teaSuggestions } from '../domain/tea-suggest';
import { cleanId, uid } from '../domain/text-utils';
import { type Actor, requireWrite } from './shared';
import { writeCommandAsync } from './write-command';
import { createMethodQuickValueHandlers } from './method-quick-value-handlers';

type StoredStudy = MethodSummary & {
  plan_json: string; runs_json: string; review_calc_json: string | null; signed_json: string | null; release_json: string | null;
};
type StoredEvent = Omit<MethodEvent, 'previous_runs' | 'source'> & {
  previous_runs_json: string | null; source_name: string | null; source_hash: string | null;
};
type Source = { name: string; hash: string; content: string };

const summaryColumns = 'id, study_code, revision, previous_id, test_id, test_name, instrument_id, instrument_name, unit, principle, reagent, owner_name, status, created_at, updated_at, valid_runs, row_version';
const fail = (code: string, message: string) => ({ ok: false as const, error: { code, message } });
const conflict = () => fail('stale', 'Hồ sơ đã đổi ở phiên khác. Tải lại hồ sơ trước khi tiếp tục.');

function parseJson<T>(value: string): T { return JSON.parse(value) as T; }

function summary(row: StoredStudy): MethodSummary {
  const { plan_json, runs_json, review_calc_json, signed_json, release_json, ...result } = row;
  return result;
}

function eventView(row: StoredEvent): MethodEvent {
  const { previous_runs_json, source_name, source_hash, ...fields } = row;
  const event: MethodEvent = fields;
  if (previous_runs_json) event.previous_runs = parseJson<MethodRun[]>(previous_runs_json);
  if (source_name && source_hash) event.source = { name: source_name, hash: source_hash };
  return event;
}

function occupied(run: MethodRun) {
  return Boolean(run.date || run.note || run.qc || run.values.some((level) => level.some(Boolean)));
}

function changedRecordedData(current: MethodRun, next: MethodRun): boolean {
  return Boolean((current.date && next.date !== current.date) || (current.qc && next.qc !== current.qc)
    || current.values.some((level, n) => level.some((value, i) => value && next.values[n][i] !== value)));
}

const actions = ['save-plan', 'freeze', 'save-runs', 'import', 'attach', 'submit', 'return', 'sign', 'release', 'cancel', 'revise'] as const;
type Action = typeof actions[number];
const actionLabels: Record<Action | 'create', string> = {
  create: 'Lập hồ sơ', 'save-plan': 'Lưu kế hoạch', freeze: 'Chốt kế hoạch',
  'save-runs': 'Lưu phiên', import: 'Nhập Excel', attach: 'Thêm căn cứ PDF', submit: 'Gửi xem xét', return: 'Trả về',
  sign: 'Ký kết luận', release: 'Ghi nhận đưa vào sử dụng', cancel: 'Huỷ hồ sơ', revise: 'Tạo phiên bản mới',
};
const policyKey = 'methodPolicy';
const policyLabel = 'Quy định SOP xác minh phương pháp';

/** Ngày địa phương của lần chốt kế hoạch gần nhất trong lịch sử hồ sơ. */
function frozenOn(history: MethodEvent[]): string {
  const event = [...history].reverse().find((item) => item.kind === actionLabels.freeze);
  return event ? isoLocalDate(new Date(event.created_at)) : '';
}

const stateActions: Record<MethodStatus, readonly Action[]> = {
  draft: ['save-plan', 'freeze', 'attach', 'cancel'],
  collecting: ['save-runs', 'import', 'attach', 'submit', 'cancel'],
  review: ['return', 'sign', 'cancel'],
  signed: ['release', 'revise'],
  cancelled: ['revise'],
};

export function createMethodHandlers(db: Db) {
  function candidateRows() {
    // Mọi xét nghiệm đang hoạt động trên máy đang hoạt động; đơn vị có thể trống (pH).
    return db.prepare(`SELECT t.id,t.name,t.display_name,t.tea_ref_key,t.unit,t.method AS principle,t.reagent,
      t.instrument_id,i.name AS instrument_name FROM tests t JOIN instruments i ON i.id=t.instrument_id
      WHERE t.active<>0 AND i.active<>0 ORDER BY i.name,t.name,t.id`).all() as
      (Omit<MethodCandidate, 'test_name'> & { name: string; display_name: string; tea_ref_key: string })[];
  }

  function candidates(): MethodCandidate[] {
    return candidateRows().map(({ id, name, display_name, instrument_id, instrument_name, unit, principle, reagent }) =>
      ({ id, test_name: display_name || name, instrument_id, instrument_name, unit: unit.trim(), principle, reagent }));
  }

  function referenceRows() {
    return db.prepare('SELECT analyte_id,name,abbreviation,unit,section FROM tea_refs ORDER BY name').all() as
      Pick<TeaRef, 'analyte_id' | 'name' | 'abbreviation' | 'unit' | 'section'>[];
  }

  function policy(): MethodPolicy {
    const row = db.prepare('SELECT value FROM app_meta WHERE key=?').get(policyKey) as { value: string } | undefined;
    let stored: Record<string, unknown> = {};
    try { stored = ep15Object(row ? JSON.parse(row.value) : {}); } catch { stored = {}; }
    return { approvePlan: stored.approvePlan === true, independentSigner: stored.independentSigner === true };
  }

  function list() {
    const assays: MethodAssay[] = teaSuggestions(referenceRows()).map(({ teaRefKey, displayName, unit, section }) =>
      ({ tea_ref_key: teaRefKey, name: displayName, unit, section }));
    return {
      candidates: candidates(),
      assays,
      instruments: db.prepare('SELECT id,name FROM instruments WHERE active<>0 ORDER BY name,id').all() as Pick<Instrument, 'id' | 'name'>[],
      studies: db.prepare(`SELECT ${summaryColumns} FROM method_studies ORDER BY created_at DESC, study_code, revision DESC`).all() as MethodSummary[],
      policy: policy(),
    };
  }

  function read(id: unknown): StoredStudy | undefined {
    return db.prepare('SELECT * FROM method_studies WHERE id=?').get(cleanId(id)) as StoredStudy | undefined;
  }

  function events(studyId: string): MethodEvent[] {
    return (db.prepare(`SELECT id,kind,actor_name,created_at,note,previous_runs_json,source_name,source_hash
      FROM method_study_events WHERE study_id=? ORDER BY seq`).all(studyId) as StoredEvent[]).map(eventView);
  }

  function get(id: unknown): MethodDetail | null {
    const row = read(id);
    if (!row) return null;
    const signed = row.signed_json ? parseJson<MethodSnapshot>(row.signed_json) : null;
    if (signed) {
      const { fingerprint, ...content } = signed;
      if (sha256Hex(JSON.stringify(content)) !== fingerprint) throw new Error('Dấu vân tay của bản ký EP15 không khớp.');
    }
    const plan = signed?.plan ?? parseJson<MethodPlan>(row.plan_json);
    const runs = signed?.runs ?? parseJson<MethodRun[]>(row.runs_json);
    const history = events(row.id);
    const frozenDate = frozenOn(history);
    const calculation = signed?.calculation ?? (row.review_calc_json ? parseJson<MethodCalculation>(row.review_calc_json)
      : calculateEp15(plan, runs, Boolean(frozenDate), frozenDate));
    return { study: summary(row), plan, runs, calculation, events: history, signed,
      form: resolveMethodReportForm(signed, readReportTemplateSettings(db).method),
      release: row.release_json ? parseJson<MethodRelease>(row.release_json) : null };
  }

  function approve(actor: Actor): boolean {
    const user = db.prepare('SELECT role,capabilities_json FROM users WHERE id=? AND active<>0').get(actor.userId) as
      { role: string; capabilities_json: string } | undefined;
    return !!user && hasUserCapability({ role: user.role, capabilities: parseUserCapabilities(user.capabilities_json) }, 'method.approve');
  }

  async function workbook(row: StoredStudy, content: string) {
    const current = parseJson<MethodRun[]>(row.runs_json);
    const plan = parseJson<MethodPlan>(row.plan_json);
    const incoming = await parseEp15Workbook(content, plan, row.unit);
    if (incoming.some((run) => run.date > isoLocalDate())) throw new Ep15InputError('Ngày chạy không thể nằm trong tương lai.');
    let replaced = 0;
    let added = 0;
    const runs = current.map((run, index) => {
      const next = incoming[index];
      if (!occupied(next)) return run;
      if (run.date === next.date) {
        next.note ||= run.note;
        next.values = next.values.map((level, n) => level.map((value, col) => value || run.values[n][col]));
      }
      if (JSON.stringify(run) === JSON.stringify(next)) return run;
      if (occupied(run)) replaced++;
      else added++;
      return next;
    });
    return { runs: parseEp15Runs(runs, plan.levels.length), replaced, added };
  }

  async function preview(input: unknown, actor: Actor): Promise<IpcResult<Awaited<ReturnType<typeof workbook>>>> {
    const denied = requireWrite(actor);
    if (denied) return denied;
    const payload = ep15Object(input);
    const row = read(payload.id);
    if (row?.status !== 'collecting') return fail('state', 'Chỉ xem trước nhập khi đang thực hiện.');
    try {
      return { ok: true, data: await workbook(row, typeof payload.content === 'string' ? payload.content : '') };
    } catch (error) {
      if (error instanceof Ep15InputError) return fail('invalid', error.message);
      throw error;
    }
  }

  function getEvidence(input: unknown): IpcResult<{ name: string; content: string }> {
    const payload = ep15Object(input);
    const row = db.prepare(`SELECT source_name AS name,source_content AS content,source_hash AS expected FROM method_study_events
      WHERE study_id=? AND id=? AND source_content IS NOT NULL`).get(cleanId(payload.id), cleanId(payload.eventId)) as
      { name: string; content: string; expected: string } | undefined;
    if (!row) return fail('not-found', 'Không tìm thấy tệp căn cứ.');
    const hash = sha256Hex(Uint8Array.from(atob(row.content), (character) => character.charCodeAt(0)));
    return hash === row.expected ? { ok: true, data: { name: row.name, content: row.content } } : fail('integrity', 'Mã kiểm tra tệp căn cứ không khớp.');
  }

  const save = writeCommandAsync(db, 'saveMethodStudy', 'write', async (write, input: unknown): Promise<IpcResult<MethodDetail>> => {
    const payload = ep15Object(input);
    const action = payload.action as Action | 'create';
    const actor = write.actor;
    const stamp = new Date().toISOString();
    const actorName = actor.name || actor.username;
    const recordEvent = (id: string, seq: number, note = '', priorRuns?: MethodRun[], source?: Source) => {
      db.prepare(`INSERT INTO method_study_events
        (id,study_id,seq,kind,actor_id,actor_name,created_at,note,previous_runs_json,source_name,source_hash,source_content)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(uid(), id, seq, actionLabels[action], actor.userId, actorName, stamp, note,
        priorRuns ? JSON.stringify(priorRuns) : null, source?.name ?? null, source?.hash ?? null, source?.content ?? null);
    };
    const create = (target: Omit<MethodCandidate, 'id'>, testId: string, code: string, revision: number, previousId: string, plan: MethodPlan, note: string) => {
      const id = uid();
      return write.commit((tx) => {
        db.prepare(`INSERT INTO method_studies (${summaryColumns},plan_json,runs_json)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
          id, code || 'EP15-' + stamp.slice(0, 4) + '-' + id.toUpperCase(), revision, previousId, testId,
          target.test_name, target.instrument_id, target.instrument_name, target.unit, target.principle, target.reagent,
          actorName, 'draft', stamp, stamp, 0, 1, JSON.stringify(plan), JSON.stringify(blankEp15Runs(plan.levels.length)),
        );
        recordEvent(id, 1, note);
        tx.audit(actionLabels[action] + ' EP15', note || target.test_name + ' · ' + target.instrument_name, id);
        tx.changed(['method_studies', 'method_study_events'], testId ? [testId] : []);
        return { ok: true as const, data: get(id)! };
      });
    };

    if (action === 'create') {
      if ('teaRefKey' in payload || 'instrumentId' in payload) {
        const key = cleanId(payload.teaRefKey);
        const refs = referenceRows();
        const assay = teaSuggestions(refs).find((item) => item.teaRefKey === key);
        if (!assay) return fail('invalid', 'Chọn xét nghiệm từ danh mục TEa tham chiếu.');
        const machine = db.prepare('SELECT id,name FROM instruments WHERE id=? AND active<>0').get(cleanId(payload.instrumentId)) as
          Pick<Instrument, 'id' | 'name'> | undefined;
        if (!machine) return fail('invalid', 'Chọn máy xét nghiệm đang hoạt động.');
        if (payload.unit !== undefined && typeof payload.unit !== 'string') return fail('invalid', 'Đơn vị xét nghiệm không hợp lệ.');
        const configured = candidateRows().filter((item) => item.instrument_id === machine.id);
        const linked = configured.filter((item) => item.tea_ref_key === key);
        // Chỉ điền phương pháp của cấu hình khớp duy nhất trên chính máy đang chọn.
        const matches = linked.length ? linked : configured.filter((item) => !item.tea_ref_key &&
          [item.name, item.display_name].some((name) => findTeaSuggestion(name, refs)?.teaRefKey === key));
        const match = matches.length === 1 ? matches[0] : undefined;
        const target = {
          test_name: assay.displayName, instrument_id: machine.id, instrument_name: machine.name,
          unit: payload.unit === undefined ? assay.unit : ep15Text(payload.unit, 40),
          principle: match?.principle ?? '', reagent: match?.reagent ?? '',
        };
        return create(target, match?.id ?? '', '', 1, '', blankEp15Plan(target.principle, target.reagent), '');
      }
      const candidate = candidates().find((item) => item.id === cleanId(payload.testId));
      if (!candidate) return fail('invalid', 'Chọn xét nghiệm đã cấu hình trên máy đang hoạt động.');
      return create(candidate, candidate.id, '', 1, '', blankEp15Plan(candidate.principle, candidate.reagent), '');
    }
    const row = read(payload.id);
    if (!row) return fail('not-found', 'Không tìm thấy hồ sơ xác minh.');
    if (payload.rowVersion !== row.row_version) return conflict();
    if (!stateActions[row.status].includes(action)) return fail('state', 'Thao tác không phù hợp với trạng thái hồ sơ hiện tại.');
    const rules = policy();
    const requiresReviewer = action === 'freeze' && rules.approvePlan;
    if ((requiresReviewer || action === 'sign' || action === 'return' || action === 'release' || (action === 'cancel' && row.status === 'review')) && !approve(actor)) {
      return fail('forbidden', 'Cần quyền duyệt hồ sơ xác minh phương pháp.');
    }
    let reason = ep15Text(payload.reason, 1000);
    let status = row.status;
    let plan = parseJson<MethodPlan>(row.plan_json);
    let runs = parseJson<MethodRun[]>(row.runs_json);
    let priorRuns: MethodRun[] | undefined;
    let reviewCalc = row.review_calc_json;
    let signed = row.signed_json;
    let release = row.release_json;
    let source: Source | undefined;

    try {
      switch (action) {
        case 'revise': {
          if (!reason) return fail('reason', 'Ghi lý do tạo phiên bản mới.');
          const latest = db.prepare('SELECT MAX(revision) AS revision FROM method_studies WHERE study_code=?').get(row.study_code) as { revision: number };
          if (latest.revision !== row.revision) return fail('state', 'Hãy mở phiên bản mới nhất trước khi lập phiên bản tiếp theo.');
          return create(row, row.test_id, row.study_code, row.revision + 1, row.id, plan, reason);
        }
        case 'save-plan':
        case 'freeze':
          // Quy định SOP lấy từ cấu hình cấp phòng, không lấy từ nội dung kế hoạch do người lập gửi.
          plan = {
            ...parseEp15Plan(payload.plan, action === 'freeze'),
            approvePlan: rules.approvePlan, independentReviewer: rules.independentSigner,
          };
          // Bản nháp chưa có số đo nên bảng phiên dựng lại theo số mức của kế hoạch.
          if (!runs.some(occupied)) runs = blankEp15Runs(plan.levels.length);
          if (action === 'freeze') status = 'collecting';
          break;
        case 'attach': {
          const name = ep15Text(payload.name, 180);
          const content = typeof payload.content === 'string' ? payload.content : '';
          if (!reason || !/^[^\\/:*?"|]+\.pdf$/i.test(name) || content.length > Math.ceil(EP15_EVIDENCE_MAX / 3) * 4 ||
            content.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) {
            return fail('invalid', 'Chọn tệp PDF tối đa 512 KB và ghi thông tin căn cứ.');
          }
          const bytes = atob(content);
          if (!bytes.startsWith('%PDF-') || bytes.length > EP15_EVIDENCE_MAX) return fail('invalid', 'Tệp đính kèm không đúng định dạng PDF.');
          const hash = sha256Hex(Uint8Array.from(bytes, (character) => character.charCodeAt(0)));
          if (db.prepare("SELECT 1 FROM method_study_events WHERE study_id=? AND source_hash=? AND kind=?").get(row.id, hash, actionLabels.attach)) {
            return write.noChange(get(row.id)!);
          }
          const { n } = db.prepare('SELECT COUNT(*) AS n FROM method_study_events WHERE study_id=? AND kind=?').get(row.id, actionLabels.attach) as { n: number };
          if (n >= 12) return fail('invalid', 'Hồ sơ đã có 12 tệp căn cứ PDF.');
          source = { name, content, hash };
          break;
        }
        case 'save-runs':
        case 'submit':
        case 'import': {
          let next: MethodRun[];
          if (action === 'import') {
            const name = ep15Text(payload.name, 180);
            if (!/^[^\\/:*?"|]+\.xlsx$/i.test(name)) return fail('invalid', 'Chọn tệp có phần mở rộng .xlsx.');
            const content = typeof payload.content === 'string' ? payload.content : '';
            const imported = await workbook(row, content);
            if (read(row.id)?.row_version !== row.row_version) return conflict();
            const user = db.prepare('SELECT role FROM users WHERE id=? AND active<>0').get(actor.userId) as { role: string } | undefined;
            if (!user || requireWrite({ ...actor, role: user.role })) {
              return fail('forbidden', 'Phiên đăng nhập hiện tại không có quyền nhập.');
            }
            if (!imported.replaced && !imported.added) return write.noChange(get(row.id)!);
            next = imported.runs;
            if (imported.replaced && !reason) return fail('reason', 'Ghi lý do để thay thế phiên đã lưu từ Excel.');
            source = { name, content, hash: sha256Hex(Uint8Array.from(atob(content), (character) => character.charCodeAt(0))) };
          } else {
            next = parseEp15Runs(payload.runs, plan.levels.length);
          }
          if (next.some((run) => run.date > isoLocalDate())) return fail('invalid', 'Ngày chạy không thể nằm trong tương lai.');
          if (runs.some((run, i) => changedRecordedData(run, next[i])) && !reason) {
            return fail('reason', 'Ghi lý do sửa, loại hoặc thay thế dữ liệu đã lưu.');
          }
          const changed = JSON.stringify(runs) !== JSON.stringify(next);
          if (!changed && action === 'save-runs') return write.noChange(get(row.id)!);
          if (changed && runs.some(occupied)) priorRuns = runs;
          runs = next;
          if (action === 'submit') {
            if (!runs.some((run) => run.values.some((level) => level.some(Boolean)))) return fail('invalid', 'Nhập ít nhất một số đo trước khi gửi xem xét.');
            const calculation = calculateEp15(plan, runs, true, frozenOn(events(row.id)));
            if ((calculation.issues.length || calculation.notices?.length) && !reason) {
              return fail('reason', 'Ghi lý do gửi xem xét khi dữ liệu còn thiếu, có sai lệch hoặc có phiên chạy trước ngày chốt kế hoạch.');
            }
            reviewCalc = JSON.stringify(calculation);
            status = 'review';
          }
          break;
        }
        case 'cancel':
        case 'return':
          if (!reason) return fail('reason', 'Ghi lý do ' + (action === 'cancel' ? 'huỷ hồ sơ.' : 'trả hồ sơ.'));
          status = action === 'cancel' ? 'cancelled' : 'collecting';
          if (action === 'return') reviewCalc = null;
          break;
        case 'sign': {
          // Áp quy định chặt hơn giữa bản chụp lúc chốt và quy định hiện hành.
          if ((plan.independentReviewer || rules.independentSigner) && db.prepare(`SELECT 1 FROM method_study_events
            WHERE study_id=? AND (actor_id=? OR (actor_id='' AND actor_name=?)) AND kind IN (?,?,?,?,?,?)`).get(row.id, actor.userId, actorName,
            actionLabels.create, actionLabels.revise, actionLabels['save-plan'], actionLabels['save-runs'], actionLabels.import, actionLabels.submit)) {
            return fail('independence', 'SOP yêu cầu người ký độc lập với người lập và người nhập số đo.');
          }
          const item = ep15Object(payload.review);
          const decision = item.decision;
          const rationale = ep15Text(item.rationale, 1000);
          const followUp = ep15Text(item.action, 1000);
          if ((decision !== 'pass' && decision !== 'fail' && decision !== 'inconclusive') ||
            !rationale || (decision !== 'pass' && !followUp)) {
            return fail('invalid', 'Chọn kết luận, ghi căn cứ và hướng xử lý nếu chưa đạt hoặc chưa kết luận.');
          }
          const calculation = parseJson<MethodCalculation>(reviewCalc!);
          if (decision === 'pass' && calculation.decision !== 'pass') return fail('criteria', 'Chỉ ký đạt khi cả hai mức đủ điều kiện và đáp ứng tiêu chí.');
          const review: MethodReview = { decision, rationale, action: followUp, nceRef: ep15Text(item.nceRef, 120) };
          const identity = db.prepare('SELECT name,dept,address,logo_data FROM lab WHERE id=1').get() as MethodSnapshot['identity'] | undefined;
          const form = readReportTemplateSettings(db).method;
          const snapshot: Omit<MethodSnapshot, 'fingerprint'> = {
            study: { ...summary(row), status: 'signed', row_version: row.row_version + 1, updated_at: stamp },
            plan, runs, calculation, review, events: events(row.id), signedAt: stamp, signer: actorName, signerId: actor.userId,
            identity: identity ?? { name: '', dept: '', address: '', logo_data: '' }, template: form.formCode + ' v' + form.version, form,
          };
          signed = JSON.stringify({ ...snapshot, fingerprint: sha256Hex(JSON.stringify(snapshot)) });
          reason = rationale;
          status = 'signed';
          break;
        }
        case 'release': {
          const snapshot = parseJson<MethodSnapshot>(signed!);
          const effectiveDate = ep15Text(payload.effectiveDate);
          const evidence = ep15Text(payload.evidence, 1000);
          if (db.prepare('SELECT 1 FROM method_studies WHERE study_code=? AND revision>?').get(row.study_code, row.revision)) {
            return fail('state', 'Hồ sơ đã có phiên bản mới. Dùng phiên bản mới nhất để ghi nhận ngày áp dụng.');
          }
          if (release || snapshot.review.decision !== 'pass' || !isEp15Date(effectiveDate) || !evidence) {
            return fail('invalid', 'Cần hồ sơ đã ký đạt, ngày áp dụng hợp lệ và căn cứ đưa vào sử dụng.');
          }
          const next: MethodRelease = { effectiveDate, evidence, by: actorName, at: stamp };
          release = JSON.stringify(next);
          reason = evidence;
          break;
        }
      }
    } catch (error) {
      if (error instanceof Ep15InputError) return fail('invalid', error.message);
      throw error;
    }

    if (read(row.id)?.row_version !== row.row_version) return conflict();
    return write.commit((tx) => {
      const changed = db.prepare(`UPDATE method_studies SET status=?,updated_at=?,row_version=row_version+1,valid_runs=?,
        plan_json=?,runs_json=?,review_calc_json=?,signed_json=?,release_json=? WHERE id=? AND row_version=?`)
        .run(status, stamp, runs.filter((run) => validEp15Run(run, plan.levels.length)).length, JSON.stringify(plan), JSON.stringify(runs), reviewCalc, signed, release, row.id, row.row_version);
      if (!Number(changed.changes)) throw new Error('Phiên bản hồ sơ EP15 vừa thay đổi.');
      recordEvent(row.id, row.row_version + 1, reason, priorRuns, source);
      tx.audit(actionLabels[action] + ' EP15', [row.study_code, 'v' + row.revision, reason, source?.name].filter(Boolean).join(' · '), row.id);
      tx.changed(['method_studies', 'method_study_events'], row.test_id ? [row.test_id] : []);
      return { ok: true as const, data: get(row.id)! };
    });
  });

  const savePolicy = writeCommandAsync(db, 'saveMethodPolicy', 'write', async (write, input: unknown): Promise<IpcResult<MethodPolicy>> => {
    if (!approve(write.actor)) return fail('forbidden', 'Cần quyền duyệt hồ sơ xác minh phương pháp.');
    const item = ep15Object(ep15Object(input).policy);
    const next: MethodPolicy = { approvePlan: item.approvePlan === true, independentSigner: item.independentSigner === true };
    const current = policy();
    if (next.approvePlan === current.approvePlan && next.independentSigner === current.independentSigner) return write.noChange(current);
    const describe = (value: MethodPolicy) => 'Duyệt khi chốt kế hoạch: ' + (value.approvePlan ? 'có' : 'không') +
      ' · Người ký độc lập: ' + (value.independentSigner ? 'có' : 'không');
    return write.commit((tx) => {
      db.prepare('INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
        .run(policyKey, JSON.stringify(next));
      tx.audit(policyLabel, describe(current) + ' → ' + describe(next), policyKey);
      tx.changed(['method_studies']);
      return { ok: true as const, data: next };
    });
  });

  return { list, get, preview, getEvidence, save, savePolicy, ...createMethodQuickValueHandlers(db) };
}
