// Bộ máy đánh giá Westgard từng mức, liên mức và CUSUM. R4s/2-2s/2of3-2s
// được đánh giá trong cùng lần chạy; các luật chuỗi 3-1s/4-1s/6x… theo thứ tự
// lần chạy rồi đến mức QC.
import { WG_RULE_BY_ID, WG_RUN_RULES, defaultRuleAction, wgScanRuns } from './westgard-rules';
import type { RuleAction } from './rule-config';
import { compareQcRunKey, qcRunKey } from './sort-order';
import { qcEpochOf, type QcCut } from './qc-cuts';
import { sampleMoments } from './stable-stats';
import { cusumParameters } from './cusum-parameters';

export interface StatsResult { n: number; m: number; sd: number; cv: number }

export function stats(values: readonly unknown[]): StatsResult | null {
  const vals = (values || []).map(Number).filter(Number.isFinite);
  const n = vals.length;
  if (!n) return null;
  const moments = sampleMoments(vals);
  const m = moments.mean, sd = moments.sd ?? 0;
  return { n, m, sd, cv: m ? (sd / Math.abs(m)) * 100 : 0 };
}

export interface QcPointLike { val: unknown; qcMean?: unknown; qcSd?: unknown; runId?: unknown; date?: unknown; trendTarget?: unknown; run_level_count?: number; run_context?: string }

export interface PointTarget { mean: number; sd: number; key: string; z: number }

const KEY_SEP = String.fromCharCode(0);

/** SQLite dùng NULL khi chưa có dải. Chỉ số 0 nhập thật mới là Mean 0. */
function qcNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  return typeof value === 'string' && value.trim() ? Number(value) : NaN;
}

/** Điểm cũ chỉ lưu Mean/SD. Thử khôi phục hai giới hạn nhập tay đến 6 số lẻ.
 * Chỉ nhận biên khi phép tính cũ tái tạo CHÍNH XÁC cả hai số đã chốt và
 * phép tính thập phân cho điểm đúng biên. Không nới ngưỡng bằng dung sai. */
function legacyBoundaryZ(value: number, mean: number, sd: number): number | null {
  const scale = 1e6;
  const low = Math.round((mean - 2 * sd) * scale);
  const high = Math.round((mean + 2 * sd) * scale);
  if (low >= high || !Number.isSafeInteger(low) || !Number.isSafeInteger(high)) return null;
  const lo = low / scale, hi = high / scale;
  if ((lo + hi) / 2 !== mean || (hi - lo) / 4 !== sd) return null;
  const z = Math.round((value - mean) / sd);
  if (Math.abs(z) < 1 || Math.abs(z) > 3) return null;
  const numerator = 2 * (low + high) + z * (high - low);
  return Number.isSafeInteger(numerator) && numerator / (4 * scale) === value ? z : null;
}

/** Phép trừ trên cùng thang số nguyên tránh làm Z tại ±1/2/3 SD nhảy
 * qua biên. Chỉ dùng nếu khôi phục đúng cả ba số đầu vào, không làm tròn
 * kết quả theo số chữ số hiển thị của xét nghiệm. */
export function qcZScore(value: number, mean: number, sd: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(mean) || !Number.isFinite(sd) || sd <= 0) return NaN;
  if (mean === 0 && sd === 1) return value;
  // Tối đa 6 số lẻ khi nhập tay. Dải tính từ dữ liệu có thể chính xác hơn.
  for (const scale of [1e6, 1e9, 1e12, 1e15]) {
    const v = Math.round(value * scale), m = Math.round(mean * scale), s = Math.round(sd * scale);
    if (!Number.isSafeInteger(v) || !Number.isSafeInteger(m) || !Number.isSafeInteger(s)) break;
    if (v / scale === value && m / scale === mean && s / scale === sd) return (v - m) / s;
    if (scale === 1e6 && (m / scale !== mean || s / scale !== sd)) {
      const boundary = legacyBoundaryZ(value, mean, sd);
      if (boundary !== null) return boundary;
    }
  }
  return (value - mean) / sd;
}

export function pointTarget(point: QcPointLike | null | undefined, fallbackMean: unknown, fallbackSd: unknown): PointTarget {
  const savedMean = qcNumber(point?.qcMean);
  const savedSd = qcNumber(point?.qcSd);
  const hasSnapshot = Number.isFinite(savedMean) && Number.isFinite(savedSd) && savedSd > 0;
  const mean = hasSnapshot ? savedMean : qcNumber(fallbackMean);
  const sd = hasSnapshot ? savedSd : qcNumber(fallbackSd);
  const valid = Number.isFinite(mean) && Number.isFinite(sd) && sd > 0;
  const key = valid ? (String(mean) + KEY_SEP + String(sd)) : '';
  const z = key ? qcZScore(qcNumber(point?.val), mean, sd) : NaN;
  return { mean, sd, key, z };
}

export function pointZ(point: QcPointLike | null | undefined, fallbackMean: unknown, fallbackSd: unknown): number {
  return pointTarget(point, fallbackMean, fallbackSd).z;
}

function sameTrendTarget(points: readonly QcPointLike[], start: number, end: number): boolean {
  const first = points && points[start] && points[start].trendTarget;
  for (let i = start + 1; i <= end; i++) if ((points[i] && points[i].trendTarget) !== first) return false;
  return true;
}

export type RuleVerdict = 'ok' | 'warn' | 'rej';
export interface PointFlag {
  level: RuleVerdict; rules: string[]; supportRules: string[];
  /** Chỉ số các điểm vượt ngưỡng cùng phía với điểm mang kết luận 2of3-2s. */
  twoOfThreeIndices?: number[];
}
export interface WestgardResult { F: PointFlag[]; zs: number[] }

/** Bộ luật của lần chạy mang kết luận. Điểm làm bằng chứng có thể đã
 * được nhập khi cấu hình khác hoặc khi số mức đang vận hành khác. */
export interface RuleFunctions {
  actionOf: (rule: string) => RuleAction;
  within: (rule: string) => boolean;
  across: (rule: string) => boolean;
  /** Số mức QC của xét nghiệm lúc nhập lần chạy, kể cả mức chưa có điểm. */
  levelCount: number;
}

export function westgard(
  points: readonly QcPointLike[], mean: unknown, sd: unknown,
  isOn: (rule: string) => boolean = () => true,
  actionOf?: (rule: string) => RuleAction,
  at?: (index: number) => RuleFunctions,
): WestgardResult {
  const meanN = qcNumber(mean);
  const sdN = qcNumber(sd);
  if (!Number.isFinite(meanN) || !Number.isFinite(sdN) || sdN <= 0) {
    return { F: (points || []).map(() => ({ level: 'ok', rules: [], supportRules: [] })), zs: (points || []).map(() => NaN) };
  }
  const zs = (points || []).map(p => qcZScore(qcNumber(p.val), meanN, sdN));
  const F: PointFlag[] = zs.map(() => ({ level: 'ok', rules: [], supportRules: [] }));
  const order: Record<RuleVerdict, number> = { ok: 0, warn: 1, rej: 2 };
  const set = (i: number, l: RuleVerdict, r: string) => {
    if (i < 0 || i >= F.length) return;
    const action = (at?.(i).actionOf ?? actionOf)?.(r);
    if (action === 'inactive') return;
    const resolved: RuleVerdict = action === 'alert' ? 'warn' : action === 'reject' ? 'rej' : l;
    if (!F[i].rules.includes(r)) F[i].rules.push(r);
    if (order[resolved] > order[F[i].level]) F[i].level = resolved;
  };
  const support = (i: number, r: string) => {
    if (i < 0 || i >= F.length || F[i].rules.includes(r)) return;
    if (!F[i].supportRules.includes(r)) F[i].supportRules.push(r);
  };
  for (let i = 0; i < zs.length; i++) {
    const current = at?.(i);
    const enabled = current?.within ?? isOn;
    const a = Math.abs(zs[i]);
    if (enabled('1-3s') && a > 3) set(i, 'rej', '1-3s');
    // Giữ nhãn 1-3s gọn ở cấu hình thường, nhưng không để nó che một
    // hành động 1-2s nghiêm ngặt hơn do xét nghiệm ghi đè.
    if (enabled('1-2s') && a > 2 && (!F[i].rules.includes('1-3s') || ((current?.actionOf ?? actionOf)?.('1-2s') === 'reject' && F[i].level !== 'rej'))) set(i, 'warn', '1-2s');
    // 2of3-2s: "2 trong 3 kết quả cùng vượt một phía ±2SD" — quét CẢ cửa sổ
    // [i-2..i], KHÔNG đòi điểm hiện tại phải là một trong hai điểm vượt.
    // Cửa sổ được xét toàn bộ: không đòi điểm hiện tại phải là một trong hai
    // điểm vượt ngưỡng, nên [+2,1; +2,2; 0] vẫn được phát hiện.
    if ((at || isOn('2of3-2s')) && i >= 2 && sameTrendTarget(points, i - 2, i)) {
      const pos: number[] = [];
      const neg: number[] = [];
      for (let k = i - 2; k <= i; k++) { if (zs[k] > 2) pos.push(k); if (zs[k] < -2) neg.push(k); }
      // Điểm MỚI NHẤT TRONG SỐ CÁC ĐIỂM VƯỢT mang kết luận loại bỏ, các điểm
      // vượt còn lại là bằng chứng — cùng quy ước "điểm mới nhất mang kết
      // luận" mà `wgScanRuns()` dùng cho 2-2s/4-1s/10x…
      //
      // KHÔNG dùng điểm chốt cửa sổ (`i`) như bản trước: với cửa sổ
      // [+2,5; +2,5; 0,0] thì điểm z = 0 — một điểm ĐẠT — bị dán "Loại bỏ",
      // còn hai điểm thật sự vượt chỉ hiện là "bằng chứng"; `acceptedRunPoints()`
      // theo đó cũng loại nhầm lần chạy. Lý do biện hộ cũ ("`acceptedPoints()`
      // quét tăng dần chỉ đọc điểm mới nhất") đã hết hiệu lực: hàm đó là
      // `@deprecated` và chỉ còn test tham chiếu.
      const flag = (hits: readonly number[]) => {
        if (hits.length < 2) return;
        const trigger = hits[hits.length - 1];
        if (at && !at(trigger).within('2of3-2s')) return;
        set(trigger, 'rej', '2of3-2s');
        const evidence = F[trigger].twoOfThreeIndices ??= [];
        for (const k of hits.slice(0, -1)) if (!evidence.includes(k)) evidence.push(k);
        hits.slice(0, -1).forEach(k => support(k, '2of3-2s'));
      };
      flag(pos);
      flag(neg);
    }
    // 7T là bảy phép đo QC cùng chiều, tương ứng sáu bước liên tiếp.
    if (enabled('7T') && i >= 6 && sameTrendTarget(points, i - 6, i)) {
      let inc = true;
      let dec = true;
      for (let k = i - 5; k <= i; k++) { if (!(zs[k] > zs[k - 1])) inc = false; if (!(zs[k] < zs[k - 1])) dec = false; }
      // 'rej' khớp `defaultRuleAction('7T')` — mức độ mặc định CHỈ được khai ở
      // `WG_RULE_REGISTRY`; giá trị ở đây là nhánh dự phòng khi caller không
      // truyền `actionOf`, để nó nói khác registry là tự mâu thuẫn.
      if (inc || dec) { set(i, 'rej', '7T'); for (let k = i - 6; k < i; k++) support(k, '7T'); }
    }
  }
  // Chuỗi đếm (2-2s/4-1s/6x…) không được vượt qua mốc đổi Mean/SD.
  // `trendTarget` đã là snapshot của từng điểm nên lịch sử vẫn giữ nguyên,
  // chỉ quan hệ liên tiếp giữa hai baseline khác nhau bị chặn.
  for (let start = 0; start < points.length;) {
    const key = points[start]?.trendTarget || '';
    let end = start + 1;
    while (end < points.length && (points[end]?.trendTarget || '') === key) end++;
    wgScanRuns(zs.slice(start, end), WG_RUN_RULES, isOn, (idx, rule) => {
      const indices = idx.map(index => index + start), trigger = indices.at(-1)!;
      set(trigger, 'rej', rule);
      indices.slice(0, -1).forEach(k => support(k, rule));
    }, at && ((index, rule) => at(index + start).within(rule)));
    start = end;
  }
  return { F, zs };
}

/** @deprecated Luồng vận hành dùng `acceptedRunPoints()` trên cùng kết luận
 * ghép với bảng, không đánh giá lại chuỗi đã lọc. Không dùng hàm này cho
 * thống kê hoặc biểu đồ mới.
 * Chuỗi điểm được chấp nhận của một mức: đi lần lượt từng điểm, điểm nào
 * làm nổ luật LOẠI BỎ thì KHÔNG được vào chuỗi (và cũng không tính vào cửa
 * sổ để đánh giá các điểm sau) — nghĩa là 1 lần chạy bị loại không "làm
 * bẩn" chuỗi của những lần chạy sau.
 *
 * Chỉ dùng cho phần trình bày của trang Nhập QC (biểu đồ Levey-Jennings, số
 * điểm, thống kê Mean/SD/CV thực), không dùng cho Six Sigma. Một điểm bị loại
 * khi engine kết luận `level === 'rej'`; cửa sổ đánh giá giữ tối đa 11 điểm.
 *
 * MỖI ĐIỂM DÙNG TARGET RIÊNG của nó (`pointTarget`, ưu tiên snapshot
 * `qc_mean`/`qc_sd` đã chốt lúc nhập) — KHÔNG phải Mean/SD hiện hành dùng
 * chung. Nhờ đó, khi Mean/SD của mức thay đổi, verdict, biểu đồ và thống kê
 * thực tế vẫn dùng cùng baseline của từng điểm. */
export function acceptedPoints<T extends QcPointLike>(
  points: readonly T[], mean: unknown, sd: unknown, isOn: (rule: string) => boolean = () => true,
  actionOf?: (rule: string) => RuleAction,
  /** Điểm đã bị một luật NGOÀI phạm vi chuỗi này loại (thực tế: luật LIÊN
   * MỨC, chỉ thấy được khi xét cả lần chạy). Bị loại khỏi chuỗi VÀ khỏi cửa
   * sổ đánh giá các điểm sau — cùng ngữ nghĩa "lần chạy bị loại thì chạy
   * lại, kết quả cũ không dùng" mà hàm này vốn áp cho luật từng mức. Thiếu
   * cổng này thì một điểm có thể vừa `verdict: 'rej'` vừa `accepted: true`. */
  rejectedOutside?: (point: T) => boolean,
): T[] {
  const out: T[] = [];
  // Cửa sổ giữ điểm ĐÃ CHUẨN HOÁ sang z (cùng cách `westgardByPoint` làm),
  // nên chạy luật trên thang z với mean=0/sd=1.
  const window: QcPointLike[] = [];
  for (const point of points || []) {
    if (rejectedOutside?.(point)) continue;
    const target = pointTarget(point, mean, sd);
    const normalized: QcPointLike = { val: target.z, trendTarget: target.key };
    const { F } = westgard([...window, normalized], 0, 1, isOn, actionOf);
    if (F[F.length - 1].level === 'rej') continue;
    out.push(point);
    window.push(normalized);
    if (window.length > 11) window.shift();
  }
  return out;
}

export function westgardByPoint(
  points: readonly QcPointLike[], mean: unknown, sd: unknown,
  isOn: (rule: string) => boolean = () => true,
  actionOf?: (rule: string) => RuleAction,
  at?: (index: number) => RuleFunctions,
): WestgardResult {
  const normalized = (points || []).map(p => {
    const target = pointTarget(p, mean, sd);
    return { val: target.z, trendTarget: target.key };
  });
  return westgard(normalized, 0, 1, isOn, actionOf, at);
}

export interface MultiLevelSet<T extends QcPointLike = QcPointLike> {
  level: number;
  /** Phân biệt các lô song song cùng mức khi đọc lịch sử. */
  key?: string;
  pts: readonly T[];
  mean: unknown;
  sd: unknown;
}
export interface MultiWestgardResult<T extends QcPointLike = QcPointLike> extends Map<T, string[]> {
  support: Map<T, string[]>;
  evidence: Map<T, Record<string, string[]>>;
}

/** Luật Westgard liên mức. Mỗi điểm dùng snapshot Mean/SD của chính nó; Map giữ tham chiếu điểm gốc để
 * caller ghép kết quả đơn mức và liên mức mà không dựa vào index toàn cục. */
export function westgardMultiByPoint<T extends QcPointLike>(
  levelSets: readonly MultiLevelSet<T>[], isOn: (rule: string) => boolean = () => true,
  at?: (point: T) => RuleFunctions, levelCount = 0,
): MultiWestgardResult<T> {
  // Tách riêng luồng chính và chạy song song, kể cả sau duyệt chuyển lô.
  // Kênh từng mức ở trên vẫn theo trọn lịch sử của lô còn được sử dụng.
  const contexts = new Map<string, MultiLevelSet<T>[]>();
  for (const set of levelSets) {
    const parts = new Map<string, T[]>();
    for (const point of set.pts) {
      const key = point.run_context ?? '';
      let part = parts.get(key);
      if (!part) { part = []; parts.set(key, part); }
      part.push(point);
    }
    for (const [key, pts] of parts) {
      const group = contexts.get(key) ?? [];
      group.push({ ...set, pts });
      contexts.set(key, group);
    }
  }
  const flags = new Map<T, string[]>() as MultiWestgardResult<T>;
  flags.support = new Map();
  flags.evidence = new Map();
  for (const group of contexts.values()) evaluateAcross(group, flags, isOn, at, levelCount);
  return flags;
}

// 2-2s liên mức chỉ xét trong cùng lần chạy. Các luật còn lại có thể
// nối nhiều lần chạy nhưng phải có đủ mức trong chính cửa sổ kích hoạt.
const ACROSS_RUN_RULES = WG_RUN_RULES.filter(([rule]) => rule !== '2-2s');

function evaluateAcross<T extends QcPointLike>(
  levelSets: readonly MultiLevelSet<T>[], flags: MultiWestgardResult<T>,
  isOn: (rule: string) => boolean, at: ((point: T) => RuleFunctions) | undefined, levelCount: number,
): void {
  type Item = { p: T; z: number; level: number; run: string; targetKey: string; material: string; epoch: number };
  const support = flags.support;
  // Key theo material/lô, không chỉ số mức: nhóm lô lịch sử có thể chứa hai
  // lô M1. Đè một điểm bằng điểm sau làm mất bằng chứng liên mức.
  // Mỗi lần chạy thường chỉ có 1–3 mức. Giữ một mảng nhỏ và tái dùng
  // chính các phần tử này khi quét chuỗi qua nhiều lần chạy.
  const runs = new Map<string, Item[]>();
  for (const set of levelSets || []) for (const point of set.pts || []) {
    const target = pointTarget(point, set.mean, set.sd), z = target.z; if (!Number.isFinite(z)) continue;
    const run = qcRunKey(point);
    let items = runs.get(run);
    if (!items) { items = []; runs.set(run, items); }
    const material = set.key || String(set.level);
    const i = items.findIndex(item => item.material === material);
    items[i < 0 ? items.length : i] = { p: point, z, level: set.level, run, targetKey: target.key, material, epoch: 0 };
  }
  const addRule = (map: Map<T, string[]>, point: T, rule: string) => { const list = map.get(point) || []; if (!list.includes(rule)) list.push(rule); map.set(point, list); };
  const add = (items: Item[], rule: string) => items.forEach((item) => addRule(flags, item.p, rule));
  const orderedRuns = [...runs.keys()].sort(compareQcRunKey);
  for (const items of runs.values()) {
    if (items.length < 2) continue;
    const enabled = at?.(items[0].p).across ?? isOn;
    const pos2 = items.filter((item) => item.z > 2), neg2 = items.filter((item) => item.z < -2);
    if (enabled('R4s')) {
      const lo = items.reduce((a, b) => b.z < a.z ? b : a), hi = items.reduce((a, b) => b.z > a.z ? b : a);
      if (hi.z > 2 && lo.z < -2 && hi.z - lo.z > 4) add([lo, hi], 'R4s');
    }
    if (enabled('2-2s')) { if (pos2.length >= 2) add(pos2, '2-2s'); if (neg2.length >= 2) add(neg2, '2-2s'); }
    // Xét nghiệm từ 3 mức: hai mức đã vượt cùng phía thì kết quả của mức
    // còn thiếu không đổi được kết luận, nên không chờ nhập đủ mức.
    const levels = Math.max(at?.(items[0].p).levelCount ?? levelCount, new Set(items.map(item => item.level)).size);
    if (levels >= WG_RULE_BY_ID['2of3-2s'].scopeMin && enabled('2of3-2s')) {
      for (const hits of [pos2, neg2]) if (new Set(hits.map(item => item.level)).size >= 2) add(hits, '2of3-2s');
    }
    if (enabled('3-1s')) {
      for (const sign of [1, -1]) {
        const hits = items.filter(item => sign * item.z > 1);
        if (new Set(hits.map(item => item.level)).size >= WG_RULE_BY_ID['3-1s'].scopeMin) add(hits, '3-1s');
      }
    }
  }
  let epoch = 0;
  const targetByLevel = new Map<number, string>();
  const seq: Item[] = [];
  for (const run of orderedRuns) {
    const items = runs.get(run)!.sort((a, b) => a.level - b.level);
    let changedTarget = false;
    for (const item of items) {
      const prior = targetByLevel.get(item.level);
      if (prior !== undefined && prior !== item.targetKey) changedTarget = true;
      targetByLevel.set(item.level, item.targetKey);
    }
    if (changedTarget) epoch++;
    for (const item of items) { item.epoch = epoch; seq.push(item); }
  }
  runs.clear();
  const scanRules = at ? ACROSS_RUN_RULES : ACROSS_RUN_RULES.filter(([id]) => isOn(id));
  for (let start = 0; start < seq.length;) {
    const currentEpoch = seq[start].epoch;
    let end = start + 1;
    while (end < seq.length && seq[end].epoch === currentEpoch) end++;
    const zs = new Array<number>(end - start);
    for (let i = start; i < end; i++) zs[i - start] = seq[i].z;
    wgScanRuns(zs, scanRules, isOn, (indices, rule) => {
      const items = indices.map(index => seq[index + start]), trigger = items.at(-1)!;
      for (const item of items) addRule(item.run === trigger.run ? flags : support, item.p, rule);
      // Cửa sổ kế tiếp có thể chỉ trả về chỉ số cuối. Lưu riêng các lần
      // liên quan cùng mức để tính Bias, không gộp toàn bộ dải cùng tên luật.
      const endIndex = start + indices.at(-1)!;
      const window = seq.slice(endIndex + 1 - WG_RULE_BY_ID[rule].run![0], endIndex + 1);
      for (const item of items) if (item.run === trigger.run) {
        const keys = window.filter(p => p.run !== trigger.run && p.level === item.level).map(p => p.run);
        if (!keys.length) continue;
        const prior = flags.evidence.get(item.p) ?? {};
        prior[rule] = [...new Set([...(prior[rule] ?? []), ...keys])];
        flags.evidence.set(item.p, prior);
      }
    }, (index, rule) => {
      const last = start + index;
      if (at && !at(seq[last].p).across(rule)) return false;
      const { run, scopeMin } = WG_RULE_BY_ID[rule];
      const levels = new Set<number>();
      for (let i = last; i > last - run![0]; i--) {
        levels.add(seq[i].level);
        if (levels.size >= scopeMin) return true;
      }
      return false;
    });
    start = end;
  }
}

export interface CombinedPointFlag extends PointFlag {
  /** Lần chạy làm bằng chứng cùng mức, tách theo từng luật của điểm này. */
  evidenceRuns?: Record<string, string[]>;
  /** Khoá lần chạy của bằng chứng trong mức, kể cả khi có điểm đạt xen giữa. */
  twoOfThreeRuns?: string[];
  z: number;
  /** Các mức bị loại trong chính luồng của điểm. Mảng rỗng là lần chạy
   * được chấp nhận, kể cả khi luồng khác trùng ngày và mã lần chạy. */
  runRejectedBy?: number[];
  /** Phần luật đến TỪ đánh giá liên mức (một lần chạy). Tách riêng khỏi
   * `rules` vì `acceptedPoints()` chỉ quét được luật từng mức — caller cần
   * biết luật nào nằm ngoài tầm nhìn đó để loại điểm cho đúng. */
  crossRules: string[];
}

/** Trong danh sách luật đã nổ, luật nào THỰC SỰ gây LOẠI BỎ sau khi áp hành
 * động ghi đè của phòng xét nghiệm. Phép phân giải giống hệt chỗ tính `level`
 * bên dưới — tách ra làm một hàm để nơi thứ hai (bảng nhập QC tách cột "Vi
 * phạm cảnh báo"/"Vi phạm loại bỏ") không dựng bản sao thứ hai của cùng một
 * quy tắc. Ví dụ điểm z=2,5 nổ `2-2s`: `rules` là `['1-2s','2-2s']` nhưng chỉ
 * `2-2s` là căn cứ loại bỏ, `1-2s` vẫn chỉ là cảnh báo. */
export function rejectingRules(rules: readonly string[], actionOf?: (rule: string) => RuleAction): string[] {
  return rules.filter((rule) => (actionOf?.(rule) || defaultRuleAction(rule, true)) === 'reject');
}

/** Ghép luật từng mức và liên mức thành một kết luận duy nhất cho mỗi điểm. */
export function combinedWestgardByPoint<T extends QcPointLike>(
  levelSets: readonly MultiLevelSet<T>[], within: (rule: string) => boolean, across: (rule: string) => boolean,
  actionOf?: (rule: string) => RuleAction,
  cuts: readonly QcCut[] = [],
  at?: (point: T) => RuleFunctions, levelCount = 0,
): Map<T, CombinedPointFlag> {
  // Mốc cắt sau sự cố (`qc-cuts.ts`): không ghép bằng chứng qua ranh giới,
  // và không thay đổi kết luận của giai đoạn trước mốc.
  if (cuts.length) {
    const epochs = new Map<number, MultiLevelSet<T>[]>();
    for (const set of levelSets) {
      const parts = new Map<number, T[]>();
      for (const point of set.pts) {
        const epoch = qcEpochOf(point, cuts);
        const pts = parts.get(epoch) || []; pts.push(point); parts.set(epoch, pts);
      }
      for (const [epoch, pts] of parts) {
        const sets = epochs.get(epoch) || []; sets.push({ ...set, pts }); epochs.set(epoch, sets);
      }
    }
    const merged = new Map<T, CombinedPointFlag>();
    for (const sets of epochs.values()) for (const [point, flag] of combinedWestgardByPoint(sets, within, across, actionOf, [], at, levelCount)) merged.set(point, flag);
    return merged;
  }
  const cross = westgardMultiByPoint(levelSets, across, at, levelCount);
  const out = new Map<T, CombinedPointFlag>();
  for (const set of levelSets) {
    const result = westgardByPoint(set.pts, set.mean, set.sd, within, actionOf, at && (index => at(set.pts[index])));
    set.pts.forEach((point, index) => {
      const one = result.F[index] || { level: 'ok' as const, rules: [], supportRules: [] };
      const crossRules = cross.get(point) || [];
      // Điểm không có bằng chứng không cần dựng hai tập khử trùng lặp.
      if (!one.rules.length && !one.supportRules.length && !crossRules.length && !cross.support.has(point)) {
        out.set(point, { level: 'ok', rules: [], supportRules: [], crossRules, z: result.zs[index] });
        return;
      }
      const rules = [...new Set([...one.rules, ...crossRules])];
      const supportRules = [...new Set([...one.supportRules, ...(cross.support.get(point) || [])])].filter((rule) => !rules.includes(rule));
      const level: RuleVerdict = rejectingRules(rules, at?.(point).actionOf ?? actionOf).length ? 'rej' : rules.length ? 'warn' : 'ok';
      const combined: CombinedPointFlag = { level, rules, supportRules, crossRules: [...crossRules], z: result.zs[index] };
      if (one.twoOfThreeIndices) combined.twoOfThreeRuns = one.twoOfThreeIndices.map(i => qcRunKey(set.pts[i]));
      const evidence = cross.evidence.get(point);
      if (evidence) combined.evidenceRuns = { ...evidence };
      for (const rule of one.rules) {
        const count = rule === '7T' ? 7 : WG_RULE_BY_ID[rule]?.run?.[0];
        const keys = rule === '2of3-2s' ? combined.twoOfThreeRuns
          : count ? set.pts.slice(index + 1 - count, index).map(p => qcRunKey(p)) : undefined;
        if (!keys?.length) continue;
        const byRule = combined.evidenceRuns ??= {};
        byRule[rule] = [...new Set([...(byRule[rule] ?? []), ...keys])];
      }
      out.set(point, combined);
    });
  }
  return out;
}

/** MỨC NÀO làm hỏng từng lần chạy — khoá `qcRunKey()`, giá trị là các mức có
 * điểm mang kết luận LOẠI BỎ trong lần chạy đó.
 *
 * `acceptedRunPoints()` loại CẢ lần chạy khi một mức bị loại, nhưng điểm của
 * những mức còn lại vẫn giữ verdict riêng của chúng ('Đạt'). Không có bản đồ
 * này thì màn hình chỉ nói được "Đạt" rồi lặng lẽ bỏ điểm đó khỏi n — người
 * dùng thấy 11 chấm xanh mà thống kê ghi n=9 và không có cách nào biết vì
 * sao. Tính ở đây, cạnh chính `acceptedRunPoints()`, để lý do và việc loại
 * không thể nói hai chuyện khác nhau. */
export function rejectedLevelsByRun<T extends QcPointLike>(
  levelSets: readonly MultiLevelSet<T>[],
  byPoint: ReadonlyMap<T, CombinedPointFlag>,
): Map<string, number[]> {
  const out = new Map<string, number[]>();
  // Mức đọc từ TẬP MỨC chứ không từ điểm: hàng `qc_points` có cột `level`
  // nhưng nhiều nơi chỉ SELECT những cột cần vẽ, và chính `levelSets` mới là
  // thứ đã sinh ra `byPoint` — lấy cùng một nguồn thì không có đường lệch.
  for (const set of levelSets || []) for (const point of set.pts || []) {
    const flag = byPoint.get(point);
    const rejected = flag?.runRejectedBy ?? (flag?.level === 'rej' ? [set.level] : []);
    if (!rejected.length) continue;
    const key = qcRunKey(point);
    const levels = out.get(key) || [];
    for (const level of rejected) if (!levels.includes(level)) levels.push(level);
    out.set(key, levels);
  }
  for (const levels of out.values()) levels.sort((a, b) => a - b);
  return out;
}

/** Tập thống kê dùng cùng kết luận với bảng; loại mọi mức của run bị loại.
 * Không tự tính lại luật trên một chuỗi đã lọc để nhận lại điểm bị reject. */
export function acceptedRunPoints<T extends QcPointLike>(byPoint: ReadonlyMap<T, CombinedPointFlag>): Set<T> {
  const excludedRuns = new Set<string>();
  for (const [point, flag] of byPoint) if (!flag.runRejectedBy && flag.level === 'rej') excludedRuns.add(qcRunKey(point));
  const accepted = new Set<T>();
  for (const [point, flag] of byPoint) {
    const rejected = flag.runRejectedBy ? flag.runRejectedBy.length > 0 : excludedRuns.size && excludedRuns.has(qcRunKey(point));
    if (Number.isFinite(flag.z) && !rejected) accepted.add(point);
  }
  return accepted;
}

export interface CusumResult { cPos: number[]; cNeg: number[]; flags: RuleVerdict[]; k: number; h: number; ma?: number[] }

/** Cộng có bù sai số từng phía để các bước nhỏ không bị mất dần trên
 * chuỗi dài. Khi tổng quay về 0 phải bỏ cả phần bù của chuỗi trước. */
function cusumSide() {
  let total = 0, error = 0;
  return {
    reset() { total = 0; error = 0; },
    step(delta: number, h: number) {
      const increment = delta - error;
      const next = total + increment;
      error = (next - total) - increment;
      total = Math.max(0, next);
      if (!total) error = 0;
      // CUSUM báo tại h (khác với luật Westgard chỉ báo khi vượt).
      // Chỉ chuẩn hoá giá trị trả về, giữ nguyên tổng cho bước kế tiếp.
      return Math.abs(total - h) <= 4 * Number.EPSILON * h ? h : total;
    },
  };
}

export function cusumScan<T extends QcPointLike>(
  points: readonly T[], mean: unknown, sd: unknown, k = 0.5, h = 4, maWindow = 0,
  /** Trả `true` để ĐẶT LẠI C+/C− (và MA) NGAY TRƯỚC điểm này — dùng cho mốc
   * "sự cố đã khắc phục xong và được kết luận hiệu quả".
   *
   * Vì sao cần: thực hành CUSUM chuẩn đặt lại chuỗi cộng dồn sau khi tín hiệu
   * đã được điều tra và nguyên nhân bị loại bỏ. Không đặt lại thì C+ chỉ trôi
   * về 0,5 mỗi điểm, nên một đợt drift đã khắc phục xong vẫn kéo cờ thêm
   * nhiều điểm nữa — đo được: drift 8 điểm ở +1,5SD rồi trở lại hoàn toàn
   * bình thường vẫn để lại 8 điểm mang cờ. Đó đúng là lớp lỗi "đã khắc phục
   * xong vẫn đỏ mãi" mà trang Tổng quan đã tránh có chủ đích. */
  resetBefore?: (point: T, index: number) => boolean,
  accepted?: ReadonlySet<T>,
): CusumResult {
  const meanN = qcNumber(mean);
  const sdN = qcNumber(sd);
  const { k: kFinal, h: hFinal } = cusumParameters(k, h);
  const window = maWindow ? Math.max(1, Math.round(Number(maWindow)) || 5) : 0;
  let cPos = 0;
  let cNeg = 0;
  const positive = cusumSide(), negative = cusumSide();
  let maSum = 0;
  let maCount = 0;
  const cPosArr: number[] = [];
  const cNegArr: number[] = [];
  const flags: RuleVerdict[] = [];
  const ma: number[] = [];
  const queue: number[] = [];
  let targetKey = '';
  (points || []).forEach((p, index) => {
    const target = pointTarget(p, meanN, sdN);
    // CUSUM chỉ có ý nghĩa trong một baseline ổn định. Điểm QC lưu snapshot
    // Mean/SD để bảo toàn lịch sử, nhưng không được phép mang phần cộng dồn
    // của dải CŨ sang dải MỚI (kể cả vẫn cùng lô QC). Reset cả C+/C− và MA.
    if (resetBefore?.(p, index) || target.key !== targetKey) {
      positive.reset(); negative.reset();
      cPos = 0; cNeg = 0; maSum = 0; maCount = 0; queue.length = 0;
      targetKey = target.key;
    }
    // Lần bị loại vẫn có thể là mốc đổi dải hoặc bắt đầu giai đoạn mới.
    // Chỉ giữ trạng thái sau khi xét mốc, không đưa điểm vào MA hoặc phát tín hiệu.
    if (accepted && !accepted.has(p)) {
      cPosArr.push(cPos);
      cNegArr.push(cNeg);
      flags.push('ok');
      if (window) ma.push(maCount ? maSum / maCount : NaN);
      return;
    }
    const z = target.z;
    if (Number.isFinite(z)) {
      cPos = positive.step(z - kFinal, hFinal);
      cNeg = -negative.step(-z - kFinal, hFinal) || 0;
    }
    cPosArr.push(cPos);
    cNegArr.push(cNeg);
    flags.push(Number.isFinite(z) && (cPos >= hFinal || cNeg <= -hFinal) ? 'rej' : 'ok');
    if (window) {
      queue.push(z);
      if (Number.isFinite(z)) { maSum += z; maCount++; }
      if (queue.length > window) { const old = queue.shift() as number; if (Number.isFinite(old)) { maSum -= old; maCount--; } }
      ma.push(maCount ? maSum / maCount : NaN);
    }
  });
  return window ? { cPos: cPosArr, cNeg: cNegArr, flags, k: kFinal, h: hFinal, ma } : { cPos: cPosArr, cNeg: cNegArr, flags, k: kFinal, h: hFinal };
}

export function cusum(
  points: readonly QcPointLike[], mean: unknown, sd: unknown, k = 0.5, h = 4,
  resetBefore?: (point: QcPointLike, index: number) => boolean,
): CusumResult {
  return cusumScan(points, mean, sd, k, h, 0, resetBefore);
}


