import { dataVersion, type Db } from '../db/sqlite-like';
import { readGlobalRules, writeGlobalRules } from '../db/rule-settings';
import { createHistoricalWestgard } from '../db/historical-westgard';
import { countOperationalLevels } from '../db/operational-levels';
import { filterIqcLots, iqcLotScopes } from './iqc-report-lots';
import { parallelLotTargets } from './parallel-columns';
import { qcCuts } from '../db/westgard-evaluation';
import { qcEpochOf } from '../domain/qc-cuts';
import { cusumScan, acceptedRunPoints, rejectedLevelsByRun, pointTarget, type CombinedPointFlag, type QcPointLike, type RuleVerdict, type CusumResult } from '../domain/westgard-engine';
import { parseRuleActions, parseRuleScopes, serializeRuleActions, isRuleAction, globalRuleList, makeRuleActionLayered, NOT_RETROACTIVE_NOTE, type RuleAction, type RuleActionsMap } from '../domain/rule-config';
import { GLOBAL_RULE_SCOPE, recordRuleConfigChange } from '../db/rule-config-history';
import { WG_RULE_REGISTRY, errorTypeDetail, ERROR_CLASS_LABEL } from '../domain/westgard-rules';
import { compareQcPointOrder, qcRunKey } from '../domain/sort-order';
import { isoLocalDate, isoLocalDateAfter } from '../domain/local-date';
import { observedStats } from '../domain/observed-stats';
import { TEA_CATALOG } from '../domain/tea-catalog';
import { type IpcResult, addChangeListener } from './shared';
import { checkEditVersion, writeCommand } from './write-command';
import { sha256Hex } from '../domain/sha256';
import { TestSummaryCache } from './summary-cache';
import { previousLotsOf } from './previous-lot-cache';
import { listPreviousLotMetadata } from '../db/lot-lineage';
import { activeEvaluationOf, finishSummary } from './active-evaluation';

const VERDICT_RANK: Record<RuleVerdict, number> = { ok: 0, warn: 1, rej: 2 };
const catalogAbbreviations = new Map(TEA_CATALOG.map(item => [item.id, item.abbr]));

/** Chọn từ cùng kết luận của bảng, loại toàn bộ run mất kiểm soát. */
function acceptedIdsOf<T extends QcPointLike & { id: string }>(
  points: readonly T[], byPoint: ReadonlyMap<T, CombinedPointFlag>,
): Set<string> {
  const accepted = acceptedRunPoints(byPoint);
  return new Set(points.filter(point => accepted.has(point)).map(point => point.id));
}
/** CUSUM vượt h là tín hiệu drift/shift cần theo dõi, KHÔNG phải luật
 * Westgard loại bỏ một điểm. Nhãn này đi tới bảng và luồng NCE như cảnh báo
 * sai số hệ thống; chuỗi accepted vẫn chỉ do Westgard quyết định. */
function cusumSignalAt(cs: CusumResult, index: number): 'CUSUM +h' | 'CUSUM −h' | 'CUSUM ±h' | null {
  if (cs.flags[index] !== 'rej') return null;
  if (cs.cPos[index] >= cs.h) return 'CUSUM +h';
  if (cs.cNeg[index] <= -cs.h) return 'CUSUM −h';
  return 'CUSUM ±h';
}

// Nguồn duy nhất: hợp đồng dùng chung.
import type { TestSummary, LevelAnalysis, ArchivedBlock, RuleSettings, WestgardLotScope } from '../../shared/qc-api';

export type { TestSummary };

export type { LevelAnalysis } from '../../shared/qc-api';

function objectInput(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** Phiên bản của cấu hình chung theo NỘI DUNG, không phụ thuộc thứ tự khoá. */
function rulesVersion(rules: RuleActionsMap): string {
  return sha256Hex(JSON.stringify(Object.entries(rules).sort(([a], [b]) => a < b ? -1 : 1)));
}

export function createWestgardHandlers(db: Db) {
  // Mức QC ĐANG VẬN HÀNH của một xét nghiệm cùng kết luận Westgard của chúng
  // lấy từ `activeEvaluationOf()` — chung với Nhập QC, nên hai trang luôn
  // đánh giá trên cùng một tập dữ liệu. Nhóm lô đã dừng/lưu trữ có tab riêng
  // (`listArchivedGroupTests`), đây không phải chỗ hiển thị chúng.

  const globalRules = (): RuleActionsMap => readGlobalRules(db);
  /** Hai cấu hình chung cho cùng hành động ở mọi luật — so theo kết quả phân
   * giải, không theo chuỗi JSON (`{}` và bảng mặc định đầy đủ là một). Lưu lại
   * đúng cấu hình đang dùng không phải một lần đổi, không ghi phiên bản mới. */
  // Mặc định khác nhau giữa 1–2 mức và từ 3 mức (WG-26): hai cấu hình chỉ
  // giống nhau khi phân giải giống nhau ở cả hai nhóm số mức.
  const sameResolvedRules = (a: RuleActionsMap, b: RuleActionsMap) => [2, 3].every((levelCount) => {
    const actionA = makeRuleActionLayered(a, {}, levelCount), actionB = makeRuleActionLayered(b, {}, levelCount);
    return WG_RULE_REGISTRY.every(rule => actionA(rule.id) === actionB(rule.id));
  });
  const settingsOf = (rules: RuleActionsMap, levelCount: number): RuleSettings => {
    const defaults = globalRuleList({}, levelCount);
    return { version: rulesVersion(rules), rules: globalRuleList(rules, levelCount).map((r, i) => {
      const rule = WG_RULE_REGISTRY.find(x => x.id === r.id);
      return { ...r, defaultOn: defaults[i].on, desc: rule?.desc || '', fix: rule?.fix || '', alert: !!rule?.alert };
    }) };
  };
  const cleanLevelCount = (value: unknown) => {
    const n = Number(value);
    return Number.isInteger(n) && n > 0 && n <= 20 ? n : 2;
  };

  /** Cấu hình luật CHUNG (panel "Cấu hình chung của luật"): trạng thái bật/tắt
   * + mô tả + gợi ý xử lý của từng luật, không phụ thuộc xét nghiệm nào. Luật
   * chưa đặt riêng theo mặc định của `levelCount` mức QC (số mức của xét
   * nghiệm đang xem; mặc định 2). `version` gửi lại khi lưu để phát hiện cấu
   * hình đã đổi ở phiên khác. */
  function listRuleSettings(levelCount?: unknown): RuleSettings {
    return settingsOf(globalRules(), cleanLevelCount(levelCount));
  }

  /** Lưu MỌI thay đổi đã xác nhận của cấu hình chung trong một lần ghi: một
   * phiên bản lịch sử, một dòng nhật ký. Một luật không hợp lệ hoặc ghi lỗi thì
   * không luật nào bị đổi. `reset` xoá mọi luật đặt riêng ở cấu hình chung, để
   * mỗi xét nghiệm dùng bộ mặc định theo số mức QC của nó (WG-26, không phải
   * bật tất cả), rồi mới áp `changes`. Ghi đè riêng của từng xét nghiệm giữ
   * nguyên. Là cấu hình của cả phòng nên chỉ quản trị viên được đổi, và chỉ
   * trên máy chính (`lan: false`) — người dùng chốt 2026-09-26. */
  const saveRuleSettings = writeCommand(db, 'saveRuleSettings', 'admin', (w, input: unknown): IpcResult<{ version: string }> => {
    const payload = objectInput(input), data = objectInput(payload.data);
    const invalid = (code: string, message: string) => ({ ok: false as const, error: { code, message } });
    if (data.reset !== undefined && typeof data.reset !== 'boolean') return invalid('invalid-value', 'Yêu cầu khôi phục không hợp lệ.');
    const requested = Object.entries(objectInput(data.changes));
    if (requested.some(([id]) => !WG_RULE_REGISTRY.some(r => r.id === id))) return invalid('invalid-rule', 'Mã luật không hợp lệ.');
    if (requested.some(([, on]) => typeof on !== 'boolean')) return invalid('invalid-value', 'Trạng thái luật không hợp lệ.');
    const before = globalRules();
    checkEditVersion(payload.expectedVersion, rulesVersion(before));
    const base = data.reset ? {} : before;
    // Bỏ mục trùng cấu hình nền để luật không thành "đặt riêng" khi không đổi gì.
    const changes = (requested as [string, boolean][]).filter(([id, on]) => !sameResolvedRules(base, { ...base, [id]: on }));
    const after: RuleActionsMap = { ...base, ...Object.fromEntries(changes) };
    if (sameResolvedRules(before, after)) return w.noChange({ version: rulesVersion(before) });
    w.commit((tx) => {
      writeGlobalRules(db, after);
      recordRuleConfigChange(db, GLOBAL_RULE_SCOPE, { rules: before, scopes: {} }, { rules: after, scopes: {} }, w.actor.name || w.actor.username);
      const stateText = (value: boolean | RuleAction) => value === false || value === 'inactive' ? 'tắt' : 'bật';
      const own = Object.entries(before).map(([id, value]) => `${id} ${stateText(value)}`);
      tx.audit('Sửa cấu hình luật Westgard', [
        ...(data.reset ? [`Khôi phục cấu hình chung của luật về mặc định. Trước đó đặt riêng: ${own.join(', ') || 'không có'}.`] : []),
        ...(changes.length ? [`Luật ${changes.map(([id, on]) => `${id} chuyển thành ${stateText(on)}`).join(', ')} (cấu hình chung).`] : []),
        NOT_RETROACTIVE_NOTE,
      ].join(' '), !data.reset && changes.length === 1 ? changes[0][0] : 'Westgard');
      tx.changed(['app_meta', 'rule_config_history']);
    });
    return { ok: true, data: { version: rulesVersion(after) } };
  });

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

  function summarizeLevels(t: { test_id: string; cusum_on: number; cusum_k: number; cusum_h: number }, today: string, from: string): TestSummary['levels'] {
    const evaluation = activeEvaluationOf(db, t.test_id);
    const { levels: activeLevels, byPoint } = evaluation;
    const required = db.prepare(`SELECT level,lot,date,run_id FROM qc_points WHERE test_id=? AND voided=1 AND void_requires_rerun=1`)
      .all(t.test_id) as { level: number; lot: string; date: string; run_id: string }[];
    // Xét loại cả lần chạy một lần cho tất cả các mức và dùng lại cho CUSUM, CV.
    const accepted = acceptedRunPoints(byPoint);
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
        let scan: CusumResult | undefined;
        const lastFlag = byPoint.get(points[points.length - 1]);
        if (lastFlag) { latestVerdict = lastFlag.level; latestRules = lastFlag.rules.slice(); }
        // CUSUM là cảnh báo xu hướng: vào danh sách cần xử lý/NCE, nhưng
        // không tự biến điểm QC thành reject và không làm bẩn accepted set.
        if (t.cusum_on) {
          // CUSUM dùng cùng tập run được chấp nhận và cùng mốc khắc phục.
          const acceptedIds = new Set(points.filter(point => accepted.has(point)).map(point => point.id));
          const cs = cusumForLevel(t.test_id, points, acceptedIds, lv.mean, lv.sd, t.cusum_k, t.cusum_h, 0);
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
      // CV mẫu của các run được chấp nhận; n < 2 chưa đủ tính SD mẫu.
      const observed = observedStats(points.filter(p => accepted.has(p)));
      return {
        level: lv.level, mean: lv.mean, sd: lv.sd, qcLotId: lv.qc_lot_id, lot: lv.lot_no, exp: lv.exp,
        worstVerdict, latestVerdict, latestRules, daily: [...daily.values()],
        pointCount: points.length, todayPointCount: points.filter(p => p.date === today).length,
        cv: observed.cv,
        latestRunRejectedBy: last ? byPoint.get(last)?.runRejectedBy ?? [] : [],
        latestRequiresRerun: required.some(p => p.level === lv.level && p.lot === lv.lot_no && (!last || compareQcPointOrder(p, last) >= 0)),
        latest: last ? { id: last.id, date: last.date, runId: last.run_id, runContext: last.run_context, val: last.val, valueDecimals: last.value_decimals } : null,
      };
    });
    finishSummary(db, t.test_id, evaluation);
    return levels;
  }

  /** CUSUM dùng các run được chấp nhận; bắt đầu lại sau khắc phục hiệu quả.
   * Điểm bị loại chỉ giữ giá trị cộng dồn trước đó, không mang tín hiệu mới. */
  function cusumForLevel(
    testId: string, rows: readonly { id: string; date: string }[], acceptedIds: ReadonlySet<string>,
    mean: unknown, sd: unknown, k: unknown, h: unknown, maWindow: number,
  ): CusumResult {
    const accepted = rows.filter(r => acceptedIds.has(r.id));
    // Đặt lại khi điểm sang giai đoạn mới so với điểm được chấp nhận trước nó
    // — cùng mốc cắt với luật Westgard (`domain/qc-cuts.ts`).
    const cuts = qcCuts(db, testId);
    let epoch = 0;
    const scan = cusumScan(accepted as unknown as QcPointLike[], mean, sd, Number(k), Number(h), maWindow, (point) => {
      const next = qcEpochOf(point, cuts);
      const reset = next > epoch;
      epoch = next;
      return reset;
    });
    // Ánh xạ về đúng độ dài `rows`: điểm ngoài chuỗi giữ nguyên trạng thái
    // cộng dồn của điểm trước nó, cờ để 'ok'.
    const cPos: number[] = []; const cNeg: number[] = []; const flags: RuleVerdict[] = []; const ma: number[] = [];
    let cursor = 0; let lastPos = 0; let lastNeg = 0; let lastMa = NaN;
    for (const row of rows) {
      if (acceptedIds.has(row.id)) {
        lastPos = scan.cPos[cursor]; lastNeg = scan.cNeg[cursor];
        if (scan.ma) lastMa = scan.ma[cursor];
        cPos.push(lastPos); cNeg.push(lastNeg); flags.push(scan.flags[cursor]); ma.push(lastMa);
        cursor++;
      } else {
        cPos.push(lastPos); cNeg.push(lastNeg); flags.push('ok'); ma.push(lastMa);
      }
    }
    return maWindow ? { cPos, cNeg, flags, k: scan.k, h: scan.h, ma } : { cPos, cNeg, flags, k: scan.k, h: scan.h };
  }

  function analyzeLevel(testId: string, level: number): LevelAnalysis {
    const test = db.prepare('SELECT cusum_on, cusum_k, cusum_h FROM tests WHERE id=?').get(testId) as { cusum_on: number; cusum_k: number; cusum_h: number } | undefined;
    const { levels: activeLevels, byPoint } = activeEvaluationOf(db, testId);
    const levelRow = activeLevels.find((item) => item.level === level), rows = levelRow?.pts || [];
    const hasTarget = !!levelRow && Number.isFinite(levelRow.mean) && levelRow.sd != null && Number.isFinite(levelRow.sd) && levelRow.sd > 0;
    // CUSUM chỉ tính khi xét nghiệm đã bật và mức có Mean/SD hợp lệ; dùng đúng
    // ngưỡng cấu hình của xét nghiệm.
    const cusumOn = !!test?.cusum_on;
    const configuredH = Number(test?.cusum_h);
    const fallbackH = Number.isFinite(configuredH) && configuredH > 0 ? configuredH : 4;
    const configuredK = Number(test?.cusum_k);
    const fallbackK = Number.isFinite(configuredK) && configuredK > 0 ? configuredK : 0.5;
    // Thống kê và CUSUM dùng đúng kết luận của bảng, loại toàn bộ run bị loại.
    const acceptedIds = hasTarget
      ? acceptedIdsOf(rows, byPoint)
      : new Set<string>();
    // MA(5) chỉ để quan sát xu hướng, không tham gia kết luận Westgard/CUSUM.
    // Phải tính SAU `acceptedIds`: CUSUM chạy trên chuỗi được chấp nhận.
    const cs = hasTarget && cusumOn
      ? cusumForLevel(testId, rows, acceptedIds, levelRow!.mean, levelRow!.sd, test!.cusum_k, test!.cusum_h, 5)
      : { cPos: rows.map(() => 0), cNeg: rows.map(() => 0), flags: rows.map(() => 'ok' as RuleVerdict), k: fallbackK, h: fallbackH, ma: rows.map(() => 0) };
    // Lý do loại theo LẦN CHẠY — cùng trường mà `entry:queryPoints` và tab
    // lô lịch sử trả, để ba đường đọc không mô tả cùng một điểm bằng ba hình
    // dạng khác nhau.
    const rejectedBy = rejectedLevelsByRun(activeLevels, byPoint);
    const points = rows.map((r, i) => {
      // Mức chưa có Mean/SD hợp lệ: điểm chưa được đánh giá ('none'), không
      // phải 'ok'; Z không có nghĩa (giữ
      // NaN, renderer tự hiện '—' thay vì "NaNs").
      if (!hasTarget) return { id: r.id, date: r.date, runId: r.run_id, val: r.val, z: NaN, verdict: 'none' as const, rules: [], cusumSignal: null, supportRules: [], accepted: false, runRejected: false, targetMean: null, targetSd: null, errorType: '—', errorDesc: '' };
      const flag = byPoint.get(r)!; const rules = flag.rules;
      const detail = errorTypeDetail(rules);
      const cusumSignal = cusumSignalAt(cs, i);
      const runRejectedBy = flag.runRejectedBy ?? rejectedBy.get(qcRunKey(r)) ?? [];
      return { id: r.id, date: r.date, runId: r.run_id, val: r.val, z: flag.z, verdict: flag.level, rules, cusumSignal, supportRules: flag.supportRules, accepted: acceptedIds.has(r.id), runRejected: runRejectedBy.length > 0, runRejectedBy, targetMean: pointTarget(r, levelRow!.mean, levelRow!.sd).mean, targetSd: pointTarget(r, levelRow!.mean, levelRow!.sd).sd, errorType: cusumSignal ? ERROR_CLASS_LABEL.SE : detail.type, errorDesc: cusumSignal ? 'Xu hướng CUSUM đạt ngưỡng quyết định, cần rà soát nguyên nhân hệ thống.' : detail.desc };
    });
    return { points, cusum: { cPos: cs.cPos, cNeg: cs.cNeg, flags: cs.flags, k: cs.k, h: cs.h, ma: cs.ma || [] }, cusumOn };
  }

  const { listArchivedBlocks, listArchivedGroupTests, analyzeLotBlocks } = createHistoricalWestgard(db);

  function getWestgardLotScope(testId: string, scopeId: string): WestgardLotScope {
    const scopes = iqcLotScopes(db, testId);
    const options = scopes.map(scope => scope.option);
    const selected = scopes.find(scope => scope.option.id === scopeId) ?? scopes[0];
    if (!selected) return { options, selectedId: '', lotIds: [], blocks: [], excludedPointIds: [] };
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
    return { options, selectedId: option.id, lotIds, excludedPointIds, blocks: blocks.filter(block => lotIds.includes(block.lotId)) };
  }
  const listPreviousLotBlocks = (testId: string): ArchivedBlock[] => previousLotsOf(db, testId).blocks;
  const listPreviousLotLevels = (testId: string): number[] => [...new Set(listPreviousLotMetadata(db, testId).map(lot => lot.level))];

  /** Ghi đè riêng cho một xét nghiệm. Chuỗi rỗng xoá ghi đè để quay về cấu
   * hình chung.
   *
   * CHỈ admin, cùng mức với `saveRuleScope` và cấu hình luật chung: hành động
   * của luật quyết định lần chạy nào bị loại (ISO 15189:2022 7.3.7.2). Trước
   * đây cổng là `write`, nên KTV đổi được 1-3s thành "Cảnh báo" qua máy trạm
   * LAN dù giao diện chỉ mở ở trang Cấu hình chung của admin. */
  const saveRuleAction = writeCommand(db, 'saveRuleAction', 'admin', (w, testId: string, ruleId: string, value: RuleAction | ''): IpcResult<{ ruleId: string; action: RuleAction | '' }> => {
    const test = db.prepare('SELECT id, name, rule_actions_json, rule_scopes_json FROM tests WHERE id=?').get(testId) as { id: string; name: string; rule_actions_json: string; rule_scopes_json: string } | undefined;
    if (!test) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy xét nghiệm.' } };
    if (!WG_RULE_REGISTRY.some(r => r.id === ruleId)) return { ok: false, error: { code: 'invalid-rule', message: 'Mã luật không hợp lệ.' } };
    if (value !== '' && !isRuleAction(value)) return { ok: false, error: { code: 'invalid-action', message: 'Hành động luật không hợp lệ.' } };
    const overrides = parseRuleActions(test.rule_actions_json);
    const before = { ...overrides }, scopes = parseRuleScopes(test.rule_scopes_json);
    const previous = overrides[ruleId];
    const action: RuleAction | '' = value;
    if ((previous ?? '') === action) return w.noChange({ ruleId, action });
    if (action) overrides[ruleId] = action; else delete overrides[ruleId];
    // Bản ghi cũ có thể là boolean (`true`/`false` từ trước khi có hành động).
    const labelOf = (item: RuleAction | boolean | '' | undefined) => item === '' || item === undefined ? 'theo cấu hình chung'
      : item === true ? 'bật (hành động mặc định)' : item === false || item === 'inactive' ? 'không dùng' : item === 'alert' ? 'cảnh báo' : 'loại bỏ';
    w.commit((tx) => {
      db.prepare('UPDATE tests SET rule_actions_json=? WHERE id=?').run(serializeRuleActions(overrides), testId);
      recordRuleConfigChange(db, testId, { rules: before, scopes }, { rules: overrides, scopes }, w.actor.name || w.actor.username);
      tx.audit('Sửa cấu hình luật Westgard', `Luật ${ruleId}: ${labelOf(previous)} → ${labelOf(action)}. ${NOT_RETROACTIVE_NOTE}`, test.name);
      tx.changed(['tests', 'rule_config_history'], [testId]);
    });
    return { ok: true, data: { ruleId, action } };
  });

  return { listTestSummaries, analyzeLevel, saveRuleAction, listRuleSettings, saveRuleSettings, getWestgardLotScope, listArchivedBlocks, listArchivedGroupTests, listPreviousLotBlocks, listPreviousLotLevels };
}

export type WestgardHandlers = ReturnType<typeof createWestgardHandlers>;


