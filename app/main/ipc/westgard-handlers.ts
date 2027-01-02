import { dataVersion, type Db } from '../db/sqlite-like';
import { createHistoricalWestgard } from '../db/historical-westgard';
import { countOperationalLevels } from '../db/operational-levels';
import { filterIqcLots, iqcLotScopes } from './iqc-report-lots';
import { parallelLotTargets } from './parallel-columns';
import { analysisPoint, qcCuts } from '../db/westgard-evaluation';
import { qcEpochOf, type QcCut } from '../domain/qc-cuts';
import { cusumLimitResolver, type CusumConfig, type CusumLimit } from '../db/cusum-config-history';
import { cusumScan, acceptedRunPoints, type RuleVerdict, type CusumResult } from '../domain/westgard-engine';
import { parseRuleActions, parseRuleScopes, effectiveRuleConfigList, globalRuleList, type RuleAction, type RuleActionsMap } from '../domain/rule-config';
import { WG_RULE_BY_ID } from '../domain/westgard-rules';
import { compareQcPointOrder } from '../domain/sort-order';
import { isoLocalDate, isoLocalDateAfter } from '../domain/local-date';
import { observedStats } from '../domain/observed-stats';
import { TEA_CATALOG } from '../domain/tea-catalog';
import { type IpcResult, addChangeListener } from './shared';
import { checkEditVersion, writeCommand, type WriteSteps } from './write-command';
import { sha256Hex } from '../domain/sha256';
import { TestSummaryCache } from './summary-cache';
import { previousLotsOf } from './previous-lot-cache';
import { listPreviousLotMetadata } from '../db/lot-lineage';
import { planRuleChanges } from './rule-changes';
import { activeEvaluationOf, finishSummary, type ActivePoint } from './active-evaluation';

const VERDICT_RANK: Record<RuleVerdict, number> = { ok: 0, warn: 1, rej: 2 };
const catalogAbbreviations = new Map(TEA_CATALOG.map(item => [item.id, item.abbr]));

/** Chuỗi CUSUM của một mức, kèm ngưỡng đã dùng cho từng điểm. */
type CusumSeries = Pick<LevelAnalysis['cusum'], 'cPos' | 'cNeg' | 'flags' | 'ma' | 'limits'>;

/** CUSUM vượt h là tín hiệu drift/shift cần theo dõi, KHÔNG phải luật
 * Westgard loại bỏ một điểm. Nhãn này đi tới bảng và luồng NCE như cảnh báo
 * sai số hệ thống; chuỗi accepted vẫn chỉ do Westgard quyết định. */
function cusumSignalAt(cs: CusumSeries, index: number): 'CUSUM +h' | 'CUSUM −h' | 'CUSUM ±h' | null {
  if (cs.flags[index] !== 'rej') return null;
  const { h } = cs.limits[index];
  const positive = cs.cPos[index] >= h;
  const negative = cs.cNeg[index] <= -h;
  if (positive && negative) return 'CUSUM ±h';
  return positive ? 'CUSUM +h' : negative ? 'CUSUM −h' : null;
}

// Nguồn duy nhất: hợp đồng dùng chung.
import type { TestSummary, LevelAnalysis, ArchivedBlock, RuleSettings, TestRuleSettings, TestRuleActionsInput, TestRuleChanges, WestgardLotScope } from '../../shared/qc-api';

export type { TestSummary };

export type { LevelAnalysis } from '../../shared/qc-api';

/** Dấu nhận diện không phụ thuộc thứ tự khoá. */
function rulesVersion(rules: RuleActionsMap): string {
  return sha256Hex(JSON.stringify(Object.entries(rules).sort(([a], [b]) => a < b ? -1 : 1)));
}

export function createWestgardHandlers(db: Db) {
  // Mức QC ĐANG VẬN HÀNH của một xét nghiệm cùng kết luận Westgard của chúng
  // lấy từ `activeEvaluationOf()` — chung với Nhập QC, nên hai trang luôn
  // đánh giá trên cùng một tập dữ liệu. Nhóm lô đã dừng/lưu trữ có tab riêng
  // (`listArchivedGroupTests`), đây không phải chỗ hiển thị chúng.

  const settingsOf = (levelCount: number): RuleSettings => {
    const defaults = globalRuleList({}, levelCount);
    return { version: sha256Hex(JSON.stringify(defaults)), rules: defaults.map((r) => {
      const rule = WG_RULE_BY_ID[r.id];
      return { ...r, defaultOn: r.on, desc: rule?.desc || '', fix: rule?.fix || '', alert: !!rule?.alert };
    }) };
  };
  const cleanLevelCount = (value: unknown) => {
    const n = Number(value);
    return Number.isInteger(n) && n > 0 && n <= 20 ? n : 2;
  };

  function testConfig(testId: string) {
    const row = db.prepare(`SELECT t.id, t.name, t.instrument_id, i.name AS instrument_name, t.rule_actions_json, t.rule_scopes_json
      FROM tests t LEFT JOIN instruments i ON i.id=t.instrument_id WHERE t.id=?`).get(testId) as {
      id: string; name: string; instrument_id: string | null; instrument_name: string | null;
      rule_actions_json: string; rule_scopes_json: string;
    } | undefined;
    if (!row) return null;
    const actions = parseRuleActions(row.rule_actions_json), scopes = parseRuleScopes(row.rule_scopes_json);
    const levelCount = countOperationalLevels(db, testId);
    // Việc gán lại máy, đổi mức QC hoặc phạm vi luật đều có thể làm sai bản xem trước.
    const versionOf = (values: RuleActionsMap) => sha256Hex(JSON.stringify([
      row.id, row.name, row.instrument_id, row.instrument_name, levelCount, scopes, rulesVersion(values),
    ]));
    const assay: TestRuleSettings = {
      testId: row.id, testName: row.name, instrumentId: row.instrument_id || '', instrumentName: row.instrument_name || '',
      version: versionOf(actions), levelCount,
      rules: effectiveRuleConfigList(scopes, levelCount, {}, actions).map(({ id, desc, action, defaultAction, runnable }) =>
        ({ id, desc, action, defaultAction, runnable, custom: Object.hasOwn(actions, id) })),
    };
    return { assay, versionOf };
  }

  // Mức QC của xét nghiệm do máy chính xác định.
  function listRuleSettings(levelCount?: unknown, testId?: string): RuleSettings & { assay?: TestRuleSettings } {
    if (!testId) return settingsOf(cleanLevelCount(levelCount));
    const config = testConfig(testId);
    if (!config) throw new Error('Không tìm thấy xét nghiệm.');
    return { ...settingsOf(config.assay.levelCount), assay: config.assay };
  }

  // Phần `levels` đã tính của từng xét nghiệm — xem `summary-cache.ts`.
  const summaryCache = new TestSummaryCache<TestSummary['levels']>();
  addChangeListener((payload) => summaryCache.onChanged(payload));

  let version: number | undefined;
  function listTestSummaries(): TestSummary[] {
    const current = dataVersion(db);
    if (version !== current) {
      summaryCache.retain([]);
      version = current;
    }
    // ORDER BY t.rowid (không phải t.name) — cùng quy ước "xét nghiệm thêm
    // trước nằm đầu" đã chốt cho `listTests()` (config-handlers.ts). Trước
    // đây hàm này tự sắp lại theo TÊN, làm cây điều hướng trang Nhập QC (đọc
    // trực tiếp mảng `summaries` này, không tự sắp lại) hiện SAI thứ tự so
    // với "Danh mục xét nghiệm" ở Cấu hình chung.
    const tests = db.prepare(`
      SELECT t.id as test_id, t.name as test_name, t.abbreviation, t.tea_ref_key, t.unit, t.decimal_places, t.cusum_on, t.cusum_k, t.cusum_h,
             i.id as instrument_id, i.name as instrument_name, i.section as instrument_section, i.active as instrument_active
      FROM tests t LEFT JOIN instruments i ON i.id = t.instrument_id
      ORDER BY t.rowid
    `).all() as { test_id: string; test_name: string; abbreviation: string; tea_ref_key: string; unit: string; decimal_places: number; cusum_on: number; cusum_k: number; cusum_h: number; instrument_id: string | null; instrument_name: string | null; instrument_section: string | null; instrument_active: number | null }[];

    // Đọc mã của PXN một lần cho cả danh mục. Không đoán mã từ tên hoặc đơn vị.
    const refs = db.prepare("SELECT analyte_id, abbreviation FROM tea_refs WHERE analyte_id <> '' AND abbreviation <> ''")
      .all() as { analyte_id: string; abbreviation: string }[];
    const localAbbreviations = new Map(refs.map(ref => [ref.analyte_id, ref.abbreviation.trim()]));

    // Một mốc `hôm nay` cho cả lượt: theo GIỜ ĐỊA PHƯƠNG (xem local-date.ts)
    // và tính MỘT lần, không dựng lại Date cho từng xét nghiệm.
    const now = new Date(), today = isoLocalDate(now), from = isoLocalDateAfter(-29, now);
    summaryCache.retain(tests.map(t => t.test_id));
    // Tên, đơn vị, máy luôn đọc mới từ câu SQL trên; chỉ phần tính Westgard
    // theo mức là lấy từ bộ nhớ đệm.
    return tests.map(t => ({
      testId: t.test_id, testName: t.test_name, instrumentName: t.instrument_name || '', unit: t.unit || '', decimalPlaces: t.decimal_places ?? 2,
      testAbbreviation: t.abbreviation.trim() || localAbbreviations.get(t.tea_ref_key) || catalogAbbreviations.get(t.tea_ref_key) || '',
      instrumentId: t.instrument_id || '', instrumentSection: t.instrument_section || '', instrumentActive: t.instrument_active === 1,
      levels: summaryCache.get(t.test_id, today, () => summarizeLevels(t, today, from)),
    }));
  }

  function summarizeLevels(t: { test_id: string } & CusumConfig, today: string, from: string): TestSummary['levels'] {
    const evaluation = activeEvaluationOf(db, t.test_id);
    const { levels: activeLevels, byPoint } = evaluation;
    const required = db.prepare(`SELECT level,lot,date,run_id FROM qc_points WHERE test_id=? AND voided=1 AND void_requires_rerun=1`)
      .all(t.test_id) as { level: number; lot: string; date: string; run_id: string }[];
    // Xét loại cả lần chạy một lần cho tất cả các mức và dùng lại cho CUSUM, CV.
    const accepted = acceptedRunPoints(byPoint);
    const cuts = t.cusum_on ? qcCuts(db, t.test_id) : [];
    const limitAt = t.cusum_on ? cusumLimitResolver(db, t.test_id, t).at : undefined;
    const levels = activeLevels.map(lv => {
      const points = lv.pts;
      let worstVerdict: RuleVerdict = 'ok';
      // `latestVerdict`/`latestRules` là kết luận của ĐIỂM CUỐI CÙNG, KHÁC
      // `worstVerdict` (xấu nhất trong MỌI điểm) — không phải trùng lặp:
      // Trang Tổng quan chỉ báo động theo điểm cuối, nên
      // một mức từng vi phạm hôm trước mà điểm mới nhất đã đạt thì KHÔNG
      // còn nằm trong "Cần xử lý". Cây điều hướng trang Nhập QC và trang
      // Phân tích Westgard vẫn dùng `worstVerdict` như trước.
      let latestVerdict: RuleVerdict = 'ok';
      let latestRules: string[] = [];
      const daily = new Map<string, { date: string; evaluated: number; passed: number; rejected: number }>();
      if (lv.mean != null && Number.isFinite(lv.mean) && lv.sd != null && Number.isFinite(lv.sd) && lv.sd > 0 && points.length) {
        let scan: CusumSeries | undefined;
        const lastFlag = byPoint.get(points[points.length - 1]);
        if (lastFlag) { latestVerdict = lastFlag.level; latestRules = lastFlag.rules.slice(); }
        // CUSUM là cảnh báo xu hướng: vào danh sách cần xử lý/NCE, nhưng
        // không tự biến điểm QC thành reject và không làm bẩn accepted set.
        if (limitAt) {
          // CUSUM dùng cùng tập run được chấp nhận và cùng mốc khắc phục.
          const cs = cusumForLevel(cuts, points, accepted, lv.mean, lv.sd, limitAt, 0);
          scan = cs;
          const signal = cusumSignalAt(cs, points.length - 1);
          if (signal) {
            if (latestVerdict === 'ok') latestVerdict = 'warn';
            latestRules = [...new Set([...latestRules, signal])];
          }
        }
        // Tận dụng lượt đánh giá đang có. Điểm đi kèm lần chạy bị loại
        // vẫn thuộc mẫu số, nhưng không được cộng vào số điểm đạt.
        for (const [index, point] of points.entries()) {
          const flag = byPoint.get(point)!;
          const signal = scan && cusumSignalAt(scan, index);
          if (VERDICT_RANK[flag.level] > VERDICT_RANK[worstVerdict]) worstVerdict = flag.level;
          if (signal && worstVerdict === 'ok') worstVerdict = 'warn';
          if (point.date < from || point.date > today) continue;
          // Điểm không tính được Z cũng vắng trong tập chấp nhận, nhưng không phải là điểm bị loại.
          if (!Number.isFinite(flag.z)) continue;
          const entry = daily.get(point.date) ?? { date: point.date, evaluated: 0, passed: 0, rejected: 0 };
          entry.evaluated++;
          // Phân loại cả lần chạy trước để một điểm cảnh báo đi kèm không bị đếm hai lần.
          if (!accepted.has(point)) entry.rejected++;
          else if (flag.level === 'ok' && !signal) entry.passed++;
          daily.set(point.date, entry);
        }
      }
      const last = points.at(-1);
      // Lần đã huỷ mới nhất còn chờ chạy lại, tính cả khi mức không còn điểm nào.
      const rerun = required.filter(p => p.level === lv.level && p.lot === lv.lot_no && (!last || compareQcPointOrder(p, last) >= 0))
        .sort(compareQcPointOrder).at(-1);
      // CV mẫu của các run được chấp nhận; n < 2 chưa đủ tính SD mẫu.
      const observed = observedStats(points.filter(p => accepted.has(p)));
      return {
        level: lv.level, mean: lv.mean, sd: lv.sd, qcLotId: lv.qc_lot_id, lot: lv.lot_no, exp: lv.exp,
        worstVerdict, latestVerdict, latestRules, daily: [...daily.values()],
        pointCount: points.length, todayPointCount: points.filter(p => p.date === today).length,
        cv: observed.cv,
        latestRunRejectedBy: last ? byPoint.get(last)?.runRejectedBy ?? [] : [],
        latestRequiresRerun: !!rerun, rerunOf: rerun ? { date: rerun.date, runId: rerun.run_id } : null,
        latest: last ? { id: last.id, date: last.date, runId: last.run_id, runContext: last.run_context, val: last.val, valueDecimals: last.value_decimals } : null,
      };
    });
    finishSummary(db, t.test_id, evaluation);
    return levels;
  }

  /** Xét mốc trên toàn bộ lần chạy, chỉ cộng dồn những điểm đã chấp nhận.
   * Mỗi ngưỡng từng dùng được quét trên cả chuỗi, rồi mỗi điểm lấy kết quả
   * theo ngưỡng có hiệu lực lúc nhập (`db/cusum-config-history.ts`). */
  function cusumForLevel(
    cuts: readonly QcCut[], rows: readonly ActivePoint[], accepted: ReadonlySet<ActivePoint>,
    mean: unknown, sd: unknown, limitAt: (point: ActivePoint) => CusumLimit, maWindow: number,
  ): CusumSeries {
    const limits = rows.map(limitAt);
    const scans = new Map<CusumLimit, CusumResult>();
    for (const limit of new Set(limits)) {
      let epoch = 0;
      scans.set(limit, cusumScan(rows, mean, sd, limit.k, limit.h, maWindow, point => {
        const next = qcEpochOf(point, cuts);
        const reset = next !== epoch;
        epoch = next;
        return reset;
      }, accepted));
    }
    const at = (index: number) => scans.get(limits[index])!;
    return {
      cPos: rows.map((_, i) => at(i).cPos[i]), cNeg: rows.map((_, i) => at(i).cNeg[i]),
      flags: rows.map((_, i) => at(i).flags[i]), ma: maWindow ? rows.map((_, i) => at(i).ma![i]) : [], limits,
    };
  }

  function analyzeLevel(testId: string, level: number): LevelAnalysis {
    const test = db.prepare('SELECT cusum_on, cusum_k, cusum_h FROM tests WHERE id=?').get(testId) as CusumConfig | undefined;
    const { levels: activeLevels, byPoint } = activeEvaluationOf(db, testId);
    const levelRow = activeLevels.find((item) => item.level === level), rows = levelRow?.pts || [];
    const hasTarget = !!levelRow && Number.isFinite(levelRow.mean) && levelRow.sd != null && Number.isFinite(levelRow.sd) && levelRow.sd > 0;
    // CUSUM chỉ tính khi xét nghiệm đã bật và mức có Mean/SD hợp lệ; dùng đúng
    // ngưỡng cấu hình của xét nghiệm.
    const cusumOn = !!test?.cusum_on;
    // Thống kê và CUSUM dùng đúng kết luận của bảng, loại toàn bộ run bị loại.
    const accepted = acceptedRunPoints(byPoint);
    const { latest, at: limitAt } = cusumLimitResolver(db, testId, test ?? { cusum_k: 0, cusum_h: 0 });
    const zeros = rows.map(() => 0);
    const cs: CusumSeries = hasTarget && cusumOn
      ? cusumForLevel(qcCuts(db, testId), rows, accepted, levelRow!.mean, levelRow!.sd, limitAt, 5)
      : { cPos: zeros, cNeg: zeros, flags: rows.map(() => 'ok' as RuleVerdict), ma: zeros, limits: rows.map(() => latest) };
    const points = rows.map((row, i) => analysisPoint(row, hasTarget ? levelRow : undefined,
      byPoint.get(row)!, accepted.has(row), cusumSignalAt(cs, i)));
    return { points, cusum: { ...cs, ...latest }, cusumOn };
  }

  const { listArchivedBlocks, listArchivedGroupTests, analyzeLotBlocks } = createHistoricalWestgard(db);

  function getWestgardLotScope(testId: string, scopeId: string): WestgardLotScope {
    const scopes = iqcLotScopes(db, testId);
    const options = scopes.map(scope => scope.option);
    const selected = scopes.find(scope => scope.option.id === scopeId) ?? scopes[0];
    if (!selected) return { options, selectedId: '', lotIds: [], blocks: [], excludedPointIds: [], voidedPoints: [] };
    const { option, members, keys } = selected;
    const lotIds = members.map(lot => lot.id);
    // Chỉ cần tách theo lần chạy khi một mức vẫn dùng chung lô sau chuyển tiếp.
    let excludedPointIds: string[] = [];
    if (scopes.some(scope => scope !== selected && [...scope.keys].some(key => keys.has(key)))) {
      const rows = db.prepare('SELECT id,level,lot,date,run_id FROM qc_points WHERE test_id=?').all(testId) as
        { id: string; level: number; lot: string; date: string; run_id: string }[];
      const included = new Set(filterIqcLots(rows, scopes, option.id).map(row => row.id));
      excludedPointIds = rows.filter(row => !included.has(row.id) &&
        members.some(lot => lot.level === row.level && lot.lot_no === row.lot)).map(row => row.id);
    }
    // Luôn đánh giá đủ các mức liên quan trước khi tách nhóm để hiển thị.
    // Nhóm đang vận hành vẫn dùng analyzeLevel để giữ cả phân tích CUSUM.
    let blocks: ArchivedBlock[] = [];
    if (option.kind === 'parallel') {
      const candidates = parallelLotTargets(db, testId).map(({ row, target }) => ({
        id: row.lot_id, level: row.level, lot_no: row.lot_no, target,
      }));
      blocks = analyzeLotBlocks(testId, candidates, countOperationalLevels(db, testId));
    } else if (option.kind === 'history') {
      blocks = option.group ? listArchivedBlocks(testId, option.group.id) : analyzeLotBlocks(testId, members);
    }
    // Bảng có thể đối chiếu cả lô cũ. Chỉ gửi khoá ô, tách khỏi chuỗi điểm còn hiệu lực.
    const voidedPoints = db.prepare(`SELECT id, level, lot, date, run_id, run_context
      FROM qc_points WHERE test_id=? AND voided=1`).all(testId) as WestgardLotScope['voidedPoints'];
    return { options, selectedId: option.id, lotIds, excludedPointIds, voidedPoints, blocks: blocks.filter(block => lotIds.includes(block.lotId)) };
  }
  const listPreviousLotBlocks = (testId: string): ArchivedBlock[] => previousLotsOf(db, testId).blocks;
  const listPreviousLotLevels = (testId: string): number[] => [...new Set(listPreviousLotMetadata(db, testId).map(lot => lot.level))];

  // Hai màn hình cùng ghi hành động theo mã xét nghiệm. Không thay đổi phạm vi
  // từng mức/liên mức, không ghi vào cấu hình chung của phòng xét nghiệm.
  function updateTestActions(w: WriteSteps, testId: string, changes: unknown, expected?: { version: string }): IpcResult<{ version: string }> {
    if (!testId || typeof testId !== 'string' || !changes || typeof changes !== 'object' || Array.isArray(changes)) {
      return { ok: false, error: { code: 'invalid-input', message: 'Thiếu xét nghiệm hoặc thay đổi luật.' } };
    }
    const config = testConfig(testId);
    if (!config) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy xét nghiệm.' } };
    if (expected) checkEditVersion(expected.version, config.assay.version);
    const plan = planRuleChanges(db, testId, { actions: changes as TestRuleChanges['actions'] });
    if (!plan.ok) return plan;
    if (!plan.data.details.length) return w.noChange({ version: config.assay.version });
    w.commit(tx => plan.data.write(tx, w.actor.name || w.actor.username));
    return { ok: true, data: { version: config.versionOf(plan.data.actions) } };
  }

  const saveRuleAction = writeCommand(db, 'saveRuleAction', 'admin', (w, testId: string, ruleId: string, action: RuleAction | ''): IpcResult<{ ruleId: string; action: RuleAction | '' }> => {
    if (typeof ruleId !== 'string') return { ok: false, error: { code: 'invalid-rule', message: 'Mã luật không hợp lệ.' } };
    const result = updateTestActions(w, testId, { [ruleId]: action });
    return result.ok ? { ok: true, data: { ruleId, action } } : result;
  });

  const saveTestRuleActions = writeCommand(db, 'saveTestRuleActions', 'admin', (w, input: TestRuleActionsInput) =>
    updateTestActions(w, input?.testId, input?.data?.changes, { version: input?.expectedVersion }));

  return { listTestSummaries, analyzeLevel, saveRuleAction, saveTestRuleActions, listRuleSettings, getWestgardLotScope, listArchivedBlocks, listArchivedGroupTests, listPreviousLotBlocks, listPreviousLotLevels };
}

export type WestgardHandlers = ReturnType<typeof createWestgardHandlers>;


