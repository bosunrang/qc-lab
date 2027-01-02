import { qcMeasurement, qcZText } from '../lib/westgard-view';
import { qcRunKey, compareQcRunKey } from '../../main/domain/sort-order';
// Biểu đồ Levey-Jennings và CUSUM dùng chung. Levey-Jennings có dải màu
// ±1/±2/±3SD, nhãn bậc SD bên trái, giá trị thật bên phải và nhãn ngày trục X.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { vnDate, vnDayMonth } from '../lib/format';
import { afterRunText, eventLotText, eventMarks, INSTRUMENT_EVENT_LABEL } from '../../main/domain/instrument-events';
import type { InstrumentEventRow } from '../../shared/qc-api';
import {
  chartLevelColor, CHART_DANGER, CHART_LIMIT_LINE, CHART_GRID, CHART_INFO, CHART_INK, CHART_MUTED_TEXT, CHART_NEUTRAL, CHART_OK_BAND,
  CHART_REJECT_BAND, CHART_SURFACE, CHART_TEAL, CHART_WARN_BAND, CHART_WARNING, CHART_WARNING_TEXT,
} from '../lib/chart-colors';
import { levelDash, markerShape, markerSize, pickRejectLabels, rejectRuleLabel, strokeLevelRing, traceMarker } from '../lib/qc-marker';

export interface QcChartPoint {
  date: string; runId: string; val: number; z: number;
  verdict: 'ok' | 'warn' | 'rej' | 'none'; rules: string[];
  /** Điểm có vào Mean/SD/CV thực hay không. `false` khi CẢ lần chạy bị loại. */
  accepted?: boolean;
  /** Mức nào trong cùng lần chạy đã bị loại — lý do một điểm "Đạt" vẫn không
   * vào thống kê. Rỗng/không có nghĩa là không biết lý do nào. */
  runRejectedBy?: number[];
}

/** Cách trình bày chuỗi đối chiếu trên cùng khung vẽ Levey-Jennings.
 * Giá trị, xếp loại và giới hạn do nơi gọi cung cấp; biểu đồ không đánh giá
 * lại nghiệp vụ. Không truyền thì giữ nguyên biểu đồ nội kiểm hiện có. */
export interface QcChartComparison {
  title: string;
  xTitle: string;
  /** Khung đã có tiêu đề bên ngoài. Đánh dấu đợt và ghi giá trị cạnh mẫu đang chọn. */
  compact?: boolean;
  selectedLabel?: string;
  unit: 'z' | '%';
  warning: number | null;
  rejection: number | null;
  labels: readonly string[];
  /** Nhóm (đợt ngoại kiểm) của từng điểm, đánh số 0, 1, 2… tăng dần. Có thì
   * trục X đặt mỗi nhóm một vị trí, điểm cùng nhóm nằm sát nhau và đường chỉ
   * nối điểm cùng thứ tự giữa các nhóm — mẫu khác nồng độ không nối với nhau. */
  groups?: readonly number[];
  /** Nhãn trục X của từng nhóm. */
  groupLabels?: readonly string[];
  /** Nhóm mở đầu một năm mới: vẽ vạch phân cách trước nhóm đó. */
  groupBreaks?: readonly number[];
  limits?: readonly (number | null)[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  tooltip: (index: number) => ReactNode;
}

/** Điểm KHÔNG vào thống kê nhưng TỰ NÓ không vi phạm: cả lần chạy bị loại vì
 * một mức khác. Đây là ca dễ hiểu nhầm nhất của biểu đồ — chấm xanh nằm giữa
 * dải mà vẫn bị trừ khỏi n. Điểm tự bị loại đã có màu đỏ riêng nên không gộp
 * vào đây. */
function isRunCollateral(point: QcChartPoint): boolean {
  return point.accepted === false && point.verdict !== 'rej' && !!point.runRejectedBy?.length;
}
/** Màu điểm theo kết luận; Đạt lấy màu của đường (teal ở biểu đồ một mức,
 * màu của mức ở biểu đồ nhiều mức). */
function verdictColor(verdict: QcChartPoint['verdict'], okColor: string): string {
  return verdict === 'rej' ? LJ.rejectPoint : verdict === 'warn' ? LJ.warnPoint : okColor;
}

/** Vẽ một điểm QC: hình theo kết luận (`lib/qc-marker.ts`), viền trắng để
 * tách khỏi đường nối. Điểm không vào thống kê vì CẢ lần chạy bị loại vẽ
 * RỖNG cùng hình: màu và hình vẫn nói kết luận của chính điểm, phần rỗng nói
 * nó không vào Mean/SD/CV. Điểm tự bị loại không bao giờ rỗng — đó là biến
 * cố, không phải hệ quả. */
function drawPoint(ctx: CanvasRenderingContext2D, point: QcChartPoint, px: number, py: number, color: string) {
  const shape = markerShape(point.verdict), radius = markerSize(point.verdict);
  ctx.setLineDash([]); ctx.lineJoin = 'miter';
  traceMarker(ctx, shape, px, py, radius);
  if (isRunCollateral(point)) {
    ctx.fillStyle = CHART_SURFACE; ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 2.2; ctx.stroke();
    return;
  }
  ctx.fillStyle = color; ctx.fill();
  ctx.strokeStyle = CHART_SURFACE; ctx.lineWidth = 1.8; ctx.stroke();
}

export interface QcChartCusum {
  cPos: number[]; cNeg: number[]; flags: ('ok' | 'warn' | 'rej')[];
  /** Tham số thật của xét nghiệm, được IPC giữ nguyên từ domain CUSUM. */
  k?: number; h?: number; ma?: number[];
  /** Ngưỡng đã dùng cho từng điểm; vắng mặt thì cả chuỗi dùng `k`, `h`. */
  limits?: CusumLimit[];
}
type CusumLimit = { k: number; h: number };

type LjReading = { level: number; lot?: string; point: QcChartPoint };
type LjMark = LjReading & { x: number; y: number };
type LjHover = { readings?: LjReading[]; left: number; top: number; level?: number; lot?: string; point: QcChartPoint; index?: number };
const VERDICT_TEXT: Record<QcChartPoint['verdict'], string> = { ok: 'Đạt', warn: 'Cảnh báo', rej: 'Loại bỏ', none: 'Chưa đánh giá' };

/** Tooltip điểm QC. Canvas không có phần tử điểm riêng để browser
 * tự hover, nên hit-test bằng đúng hình học đang dùng khi vẽ. */
function LjTooltip({ hit, decimals = 2 }: { hit: LjHover | null; decimals?: number }) {
  if (!hit) return null;
  const { point, level } = hit;
  const z = qcZText(point.z, 's');
  const date = vnDate(point.date, point.date);
  if (hit.readings && hit.readings.length > 1) return <div className="qc-chart-tooltip qc-chart-readings" style={{ left: hit.left, top: hit.top }}>
    <b>{date} · Lần chạy {point.runId || '—'}</b>
    {hit.readings.map(({ point: p, level, lot }, i) => <div key={i}>
      <strong>Mức {level}</strong> · {qcMeasurement(p.val, decimals)} · Z {qcZText(p.z, 's')} · {VERDICT_TEXT[p.verdict]}
      {p.rules.length > 0 && ' · ' + p.rules.join(', ')}
      {isRunCollateral(p) && ' · Không dùng vì lần chạy bị loại ở mức ' + p.runRejectedBy!.join(', ')}
      {lot && <div className="muted">Lô: {lot}</div>}
    </div>)}
  </div>;
  return <div className="qc-chart-tooltip" style={{ left: hit.left, top: hit.top }}>
    <b>{date}{level != null ? ` · Mức ${level}` : ''}</b>
    <div>Lần chạy: <strong>{point.runId || '—'}</strong></div>
    {hit.lot && <div>Lô: <strong>{hit.lot}</strong></div>}
    {/* Số thập phân của CHÍNH xét nghiệm, không phải 2 cố định: một xét
        nghiệm khai 0 hoặc 3 chữ số thì tooltip sẽ nói khác bảng bên cạnh. */}
    <div>Giá trị: {qcMeasurement(point.val, decimals)}</div>
    <div>Z: {z}</div>
    <div className="muted">Kết luận: {VERDICT_TEXT[point.verdict]}</div>
    {isRunCollateral(point) && <div className="muted">Thống kê: không dùng — lần chạy bị loại ở {point.runRejectedBy!.map((level) => `Mức ${level}`).join(', ')}</div>}
    <div className="muted">Luật: {point.rules.length ? point.rules.join(', ') : 'Đạt'}</div>
  </div>;
}

/** Vạch sự kiện máy đã vẽ, giữ lại để bắt con trỏ đúng chỗ. */
type EventHit = { x: number; top: number; bottom: number; events: readonly InstrumentEventRow[] };
type EventHover = { events: readonly InstrumentEventRow[]; left: number; top: number };

/** Vạch đứt tại chỗ sự kiện xảy ra, giữa hai lần chạy liền nhau. Dùng màu mực
 * trung tính và lá cờ nhỏ ở mép trên để không lẫn với hình điểm hay kết luận. */
function drawEventMarks(ctx: CanvasRenderingContext2D, { padT, ch, x }: Pick<ReturnType<typeof geometry>, 'padT' | 'ch' | 'x'>,
  runs: readonly { date: string; runId: string }[], events: readonly InstrumentEventRow[]): EventHit[] {
  const n = runs.length, edge = n === 1 ? 14 : 6;
  return eventMarks(runs, events).map(({ index, events: items }) => {
    const px = index === 0 ? x(0) - edge : index === n ? x(n - 1) + edge : (x(index - 1) + x(index)) / 2;
    ctx.strokeStyle = LJ.ink; ctx.lineWidth = 1.3; ctx.setLineDash([5, 3]);
    ctx.beginPath(); ctx.moveTo(px, padT); ctx.lineTo(px, padT + ch); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = LJ.ink; ctx.fillRect(px, padT, 7, 5);
    return { x: px, top: padT, bottom: padT + ch, events: items };
  });
}

/** Vạch gần con trỏ nhất trong 5px. Điểm QC luôn được ưu tiên trước vạch. */
function eventHoverAt(hits: readonly EventHit[], px: number, py: number, event: React.PointerEvent): EventHover | null {
  let hit: EventHit | undefined, nearest = 5;
  for (const mark of hits) {
    const distance = Math.abs(px - mark.x);
    if (distance <= nearest && py >= mark.top && py <= mark.bottom) { nearest = distance; hit = mark; }
  }
  if (!hit) return null;
  return {
    events: hit.events,
    left: Math.max(12, Math.min(window.innerWidth - 248, event.clientX + 14)),
    top: Math.max(12, Math.min(window.innerHeight - 24 - hit.events.length * 120, event.clientY + 14)),
  };
}

function EventTooltip({ hit }: { hit: EventHover | null }) {
  if (!hit) return null;
  return <div className="qc-chart-tooltip" style={{ left: hit.left, top: hit.top }}>
    {hit.events.map((event) => {
      const lot = eventLotText(event);
      return <div key={event.id}>
        <b>{INSTRUMENT_EVENT_LABEL[event.kind]} · {vnDate(event.event_date)}</b>
        <div>{afterRunText(event.after_run)}</div>
        {lot && <div>{lot}</div>}
        {event.note && <div>{event.note.length > 160 ? event.note.slice(0, 160) + '…' : event.note}</div>}
        <div className="muted">Thực hiện: {event.performed_by}</div>
      </div>;
    })}
  </div>;
}

/** Bảng màu chuẩn của biểu đồ Levey-Jennings — mọi màu lấy từ `lib/chart-colors.ts`
 * (trùng token). `ink`/`label`/`neutral` là chữ trục, nhãn phụ và điểm chưa đánh giá. */
const LJ = {
  okBand: CHART_OK_BAND, okMid: CHART_SURFACE, warnBand: CHART_WARN_BAND, rejectBand: CHART_REJECT_BAND,
  grid: CHART_GRID, mean: CHART_INK, line: CHART_TEAL,
  okPoint: CHART_TEAL, warnPoint: CHART_WARNING, rejectPoint: CHART_DANGER,
  ink: CHART_INK, label: CHART_MUTED_TEXT, neutral: CHART_NEUTRAL,
} as const;

/** Chú giải hình điểm dưới biểu đồ Levey-Jennings, viết bằng HTML để trình
 * đọc màn hình đọc được (canvas thì không). Hình trùng `drawPoint()`.
 * Nhãn nói theo LUẬT chứ không theo khoảng SD: kết luận do bộ luật Westgard
 * đang bật của xét nghiệm quyết định (`westgard-engine.ts`). Một điểm trong
 * ±3SD vẫn bị loại theo 2-2s hay R-4s; 1-2s có thể cấu hình thành luật loại
 * hoặc tắt hẳn. Trước 02/11/2026 nhãn ghi "Trong ±2SD", "Cảnh báo 2–3SD",
 * "Loại bỏ ngoài 3SD". */
export function QcChartLegend({ events = [], ruleNames = true }: {
  /** Biểu đồ tổng hợp nhiều mức không ghi tên luật cạnh điểm. */
  ruleNames?: boolean;
  /** Sự kiện máy đang có vạch trên biểu đồ. Canvas không đọc được nên liệt kê lại cho trình đọc màn hình. */
  events?: readonly InstrumentEventRow[];
}) {
  return <ul className="qc-legend" aria-label="Chú giải biểu đồ Levey-Jennings">
    <li><span className="qc-mark ok" aria-hidden="true" />Đạt · không vi phạm luật đang bật</li>
    <li><span className="qc-mark warn" aria-hidden="true" />Cảnh báo · vi phạm luật chỉ cảnh báo (thường là 1-2s)</li>
    <li><span className="qc-mark rej" aria-hidden="true" />Loại bỏ theo luật Westgard{ruleNames && ' · kèm tên luật'}</li>
    <li><span className="qc-mark excluded" aria-hidden="true" />Hình rỗng · lần chạy bị loại, không vào thống kê</li>
    {events.length > 0 && <li><span className="qc-mark event" aria-hidden="true" />Sự kiện máy
      <span className="sr-only">: {events.map((event) => [INSTRUMENT_EVENT_LABEL[event.kind], vnDate(event.event_date), afterRunText(event.after_run), eventLotText(event)].filter(Boolean).join(', ')).join('; ')}</span></li>}
  </ul>;
}

/** Dải nền theo bậc SD — `leveyJenningsBandRects`, đúng thứ tự vẽ (dải sau
 * phủ lên dải trước, nên ±1SD trắng nằm cuối). */
const BANDS: { low: number; high: number; color: keyof typeof LJ }[] = [
  { low: 3, high: 3.25, color: 'rejectBand' },
  { low: -3.25, high: -3, color: 'rejectBand' },
  { low: 2, high: 3, color: 'warnBand' },
  { low: -3, high: -2, color: 'warnBand' },
  { low: -2, high: 2, color: 'okBand' },
  { low: -1, high: 1, color: 'okMid' },
];

const CUSUM_COLORS = { pos: CHART_TEAL, neg: CHART_INFO, signal: CHART_WARNING, limit: CHART_LIMIT_LINE };

/** Chiều cao vẽ: mốc `height`; bật `responsiveHeight` thì giữ cùng tỷ lệ hình
 * học so với mốc 1180px, nhưng chỉ cho tăng tối đa 20% — ở trang Nhập QC, ẩn
 * sidebar/cây danh mục làm chiều rộng tăng hơn 40%, biểu đồ không được đẩy
 * các bảng phía dưới xuống quá xa. */
function renderHeightFor(width: number, height: number, responsiveHeight: boolean): number {
  return responsiveHeight ? Math.round(Math.max(height, Math.min(height * 1.2, (width / 1180) * height))) : height;
}

/**
 * Khung vẽ canvas dùng chung cho ba biểu đồ (kế hoạch kiến trúc D.8): đặt độ
 * phân giải bitmap theo `devicePixelRatio`, vẽ lại khi dữ liệu đổi và khi
 * khung chứa đổi kích thước. `paint` chỉ lo phần hình.
 *
 * - `draw` giữ MỘT tham chiếu suốt vòng đời (đọc props mới nhất qua ref):
 *   nếu `draw` đổi mỗi lần cha render (mảng `points`/`series` thường là tham
 *   chiếu mới dù nội dung không đổi), effect gắn `ResizeObserver` sẽ gỡ và
 *   gắn lại observer liên tục, có khoảng hở giữa hai lần.
 * - CHỈ đặt thuộc tính `width`/`height` của canvas (độ phân giải bitmap), không
 *   gán `style.width`: kích thước hiển thị do CSS `width:100%` quyết định nên
 *   canvas vẫn co giãn theo khung chứa.
 * - Vẽ lại theo CẢ `ResizeObserver` (khung chứa đổi vì layout xung quanh, vd
 *   thu/mở thanh điều hướng) LẪN `resize` của `window` (đổi cỡ cửa sổ thật):
 *   hai nguồn khác nhau; lỡ một nguồn không kích hoạt thì ô vẽ vẫn co giãn
 *   đúng, chỉ tạm kém sắc nét.
 */
function useCanvasDraw(
  height: number | '100%', responsiveHeight: boolean,
  paint: (ctx: CanvasRenderingContext2D, width: number, height: number) => void,
  dataDeps: readonly unknown[],
  extraHeight?: (ctx: CanvasRenderingContext2D, width: number) => number,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const latest = useRef({ height, responsiveHeight, paint, extraHeight });
  latest.current = { height, responsiveHeight, paint, extraHeight };
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const { height, responsiveHeight, paint, extraHeight } = latest.current;
    const width = wrap.clientWidth || 600;
    // Khi bố cục cấp sẵn chiều cao, vẽ lại theo kích thước thật để chữ và điểm không bị kéo giãn.
    const renderHeight = height === '100%' ? wrap.clientHeight : renderHeightFor(width, height, responsiveHeight);
    if (!renderHeight) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.height = Math.round((renderHeight + (extraHeight?.(ctx, width) ?? 0)) * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, renderHeight);
    paint(ctx, width, renderHeight);
  }, []);
  // Vẽ lại khi DỮ LIỆU đổi; mỗi biểu đồ khai đúng các prop dữ liệu của nó.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { draw(); }, [...dataDeps, height, responsiveHeight, draw]);
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const observer = new ResizeObserver(() => draw());
    observer.observe(wrap);
    window.addEventListener('resize', draw);
    return () => { observer.disconnect(); window.removeEventListener('resize', draw); };
  }, [draw]);
  return { canvasRef, wrapRef };
}

export function QcChart({ mode, points, cusum, mean, sd, lot, decimals = 2, height = 220, responsiveHeight = false, className, comparison, events }: {
  mode: 'lj' | 'cusum'; points: QcChartPoint[]; cusum?: QcChartCusum;
  /** Mean/SD đích của mức, dùng để in giá trị thật ở trục Y bên phải. */
  mean?: number | null; sd?: number | null; lot?: string; decimals?: number;
  height?: number | '100%'; responsiveHeight?: boolean; className?: string;
  comparison?: QcChartComparison;
  /** Sự kiện máy, chỉ vẽ trên biểu đồ Levey-Jennings. */
  events?: readonly InstrumentEventRow[];
}) {
  const [ljHover, setLjHover] = useState<LjHover | null>(null);
  const [eventHover, setEventHover] = useState<EventHover | null>(null);
  const eventHits = useRef<EventHit[]>([]);
  const { canvasRef, wrapRef } = useCanvasDraw(height, responsiveHeight, (ctx, width, renderHeight) => {
    eventHits.current = [];
    setEventHover(null);
    if (mode === 'lj') eventHits.current = drawLJ(ctx, width, renderHeight, points, mean, sd, decimals, comparison, events);
    else drawCusum(ctx, width, renderHeight, points, cusum || EMPTY_CUSUM);
  }, [mode, points, cusum, mean, sd, decimals, comparison, events]);
  // Tooltip đọc props mới nhất qua ref để hàm xử lý giữ một tham chiếu.
  const argsRef = useRef({ mode, points, cusum, mean, sd, lot, comparison });
  argsRef.current = { mode, points, cusum, mean, sd, lot, comparison };

  /** CUSUM là canvas nên không có từng điểm DOM để browser tự hiện title.
   * Tìm điểm gần con trỏ theo cùng hình học x của hàm vẽ, sau đó đặt native
   * tooltip (hỗ trợ cả chuột lẫn bàn phím/trình đọc màn hình qua `title`). */
  const updateCusumTooltip = useCallback((event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const { mode, points, cusum } = argsRef.current;
    if (!canvas || mode !== 'cusum' || !points.length || !cusum?.cPos.length) return;
    const rect = canvas.getBoundingClientRect();
    const padL = LJ_PAD_LEFT, padR = LJ_PAD_RIGHT, markPad = 10;
    const chartWidth = Math.max(1, rect.width - padL - padR - markPad * 2);
    const rawIndex = Math.round(((event.clientX - rect.left - padL - markPad) / chartWidth) * (points.length - 1));
    const index = Math.max(0, Math.min(points.length - 1, rawIndex));
    const number = (value: number | undefined) => Number.isFinite(value) ? (value as number).toFixed(2) : '—';
    const status = points[index].accepted === false ? 'Điểm không tham gia tính CUSUM'
      : cusum.flags[index] === 'rej' ? 'CUSUM đạt ngưỡng cảnh báo' : 'CUSUM chưa đạt ngưỡng cảnh báo';
    canvas.title = `${vnDate(points[index].date, points[index].date)}\nCUSUM+: ${number(cusum.cPos[index])}\nCUSUM−: ${number(cusum.cNeg[index])}\nMA(5): ${number(cusum.ma?.[index])}\n${status}`;
  }, [canvasRef]);

  const updateLjTooltip = useCallback((event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const { mode, points, mean, sd, lot, comparison } = argsRef.current;
    if (!canvas || mode !== 'lj' || !points.length) { setLjHover(null); return; }
    const rect = canvas.getBoundingClientRect();
    const hasTarget = mean != null && sd != null && sd > 0;
    const targetMean = hasTarget ? (mean as number) : 0, targetSd = hasTarget ? (sd as number) : 1;
    const { x: plainX, clampY, padL, padT, cw, ch, markPad } = geometry(rect.width, rect.height, points.length, targetMean, targetSd,
      comparison ? comparisonScale(points, comparison).limit : undefined, comparison ? COMPARISON_PAD_R : undefined, comparison?.compact);
    const x = groupLayout(points.length, comparison, padL, cw, markPad)?.x ?? plainX;
    const px = event.clientX - rect.left, py = event.clientY - rect.top;
    let hit: QcChartPoint | null = null;
    let hitIndex = -1;
    let closest = 14;
    points.forEach((point, index) => {
      // Cùng `plotValue()` mà `drawLJ()` dùng — hai công thức riêng thì vùng
      // bắt hover trôi khỏi chấm đang vẽ.
      const value = plotValue(point, hasTarget, targetMean, targetSd);
      if (!Number.isFinite(value)) return;
      const radius = markerSize(point.verdict);
      const pointY = Math.max(padT + radius, Math.min(padT + ch - radius, clampY(value)));
      const distance = Math.hypot(px - x(index), py - pointY);
      if (distance <= closest) { closest = distance; hit = point; hitIndex = index; }
    });
    setEventHover(hit ? null : eventHoverAt(eventHits.current, px, py, event));
    if (!hit) { setLjHover(null); return; }
    const left = Math.min(window.innerWidth - 248, event.clientX + 14);
    const top = Math.min(window.innerHeight - 142, event.clientY + 14);
    setLjHover({ left: Math.max(12, left), top: Math.max(12, top), lot, point: hit, index: hitIndex });
  }, [canvasRef]);

  const chartAriaLabel = comparison ? `${comparison.title}, ${points.filter((p) => Number.isFinite(p.z)).length} kết quả. Dùng phím mũi tên để chọn mẫu.` : mode === 'lj'
    ? `Biểu đồ Levey-Jennings${lot ? ` lô ${lot}` : ''}, ${points.length} điểm QC trong khoảng xem.`
    : `Biểu đồ CUSUM, ${points.length} điểm QC trong khoảng xem.`;

  return (
    <div ref={wrapRef} style={{ width: '100%', height: height === '100%' ? height : undefined }}>
      <canvas ref={canvasRef} className={className} role="img" aria-label={chartAriaLabel} tabIndex={comparison ? 0 : undefined}
        onClick={() => { if (comparison && ljHover?.index !== undefined && points[ljHover.index] === ljHover.point) comparison.onSelect(ljHover.index); }}
        onKeyDown={(event) => {
          if (!comparison) return;
          const available = points.flatMap((p, i) => Number.isFinite(p.z) ? [i] : []);
          if (!available.length) return;
          const current = Math.max(0, available.indexOf(comparison.selectedIndex));
          const next = event.key === 'Home' ? available[0] : event.key === 'End' ? available.at(-1)!
            : event.key === 'ArrowLeft' ? available[Math.max(0, current - 1)] : event.key === 'ArrowRight' ? available[Math.min(available.length - 1, current + 1)]
            : event.key === 'Enter' || event.key === ' ' ? available[current] : undefined;
          if (next !== undefined) { event.preventDefault(); comparison.onSelect(next); }
        }}
        onPointerMove={(event) => { updateCusumTooltip(event); updateLjTooltip(event); }}
        onPointerDown={comparison ? updateLjTooltip : undefined}
        onPointerLeave={() => { if (canvasRef.current) canvasRef.current.title = ''; setLjHover(null); setEventHover(null); }}
        style={{ width: '100%', height: responsiveHeight && height !== '100%' ? 'auto' : height, display: 'block' }} />
      {comparison ? <>
        <span className="sr-only" aria-live="polite">{comparison.labels[comparison.selectedIndex] ?? ''}</span>
        {ljHover?.index !== undefined && points[ljHover.index] === ljHover.point && <div className="qc-chart-tooltip" style={{ left: ljHover.left, top: ljHover.top }}>{comparison.tooltip(ljHover.index)}</div>}
      </> : <LjTooltip hit={ljHover?.index !== undefined && points[ljHover.index] === ljHover.point ? ljHover : null} decimals={decimals} />}
      <EventTooltip hit={eventHover} />
    </div>
  );
}

/** Hình học biểu đồ: chừa 56px bên trái cho bậc SD,
 * 78px bên phải cho giá trị thật, 34px trên cho tiêu đề, 48px dưới cho ngày;
 * trục Y phủ ±3.25SD (rộng hơn ±3 để dải "ngoài 3SD" có chỗ hiện). */
function geometry(width: number, height: number, count: number, mean: number, sd: number, extent = 3.25, padR = LJ_PAD_RIGHT, compact = false) {
  const padL = LJ_PAD_LEFT, padT = compact ? 8 : 34, padB = compact ? 32 : 48;
  const cw = width - padL - padR, ch = height - padT - padB, markPad = 10;
  const top = mean + extent * sd, bottom = mean - extent * sd;
  const y = (value: number) => padT + ((top - value) / (top - bottom)) * ch;
  const clampY = (value: number) => Math.max(padT, Math.min(padT + ch, y(value)));
  const x = (index: number) => (count <= 1 ? padL + cw / 2 : padL + markPad + (index / (count - 1)) * (cw - markPad * 2));
  return { padL, padT, cw, ch, markPad, y, clampY, x };
}

const LJ_PAD_LEFT = 56;
const LJ_PAD_RIGHT = 78;

/** Canvas cần chuỗi font đã phân giải. Đọc một lần cho mỗi lượt vẽ,
 * kể cả khi canvas xuất ảnh chưa được gắn vào trang. */
function chartFonts() {
  const root = getComputedStyle(document.documentElement);
  const token = (name: string) => root.getPropertyValue(name).trim();
  const family = token('--font-sans');
  const bold = token('--weight-bold');
  return {
    title: `${bold} ${token('--text-sm')} ${family}`,
    label: `${bold} ${token('--text-xs')} ${family}`,
    message: `${token('--weight-semibold')} ${token('--text-base')} ${family}`,
  };
}

/** Biểu đồ đối chiếu không in giá trị thật bên phải (trùng nhãn bên trái),
 * nên chỉ chừa lề phải đủ cho nhãn điểm. */
const COMPARISON_PAD_R = 24;

/** Trục X gom theo nhóm: mỗi nhóm một khoảng bằng nhau, điểm cùng nhóm đặt
 * sát nhau quanh tâm khoảng. `null` khi không gom. */
function groupLayout(n: number, comparison: QcChartComparison | undefined, padL: number, cw: number, markPad: number) {
  const groups = comparison?.groups;
  if (!groups || groups.length !== n || !n) return null;
  const count = Math.max(...groups) + 1;
  const sizes = new Array<number>(count).fill(0);
  const order = groups.map((g) => sizes[g]++);
  const widest = Math.max(...sizes);
  const inner = cw - markPad * 2, pitch = inner / count;
  const step = widest > 1 ? Math.min(14, (pitch * 0.5) / (widest - 1)) : 0;
  const center = (g: number) => padL + markPad + (g + 0.5) * pitch;
  return {
    count, order, widest, center,
    boundary: (g: number) => padL + markPad + g * pitch,
    x: (i: number) => center(groups[i]) + (order[i] - (sizes[groups[i]] - 1) / 2) * step,
  };
}

/** Toạ độ theo trục giá trị của MỘT điểm trên biểu đồ Levey-Jennings.
 *
 * Luôn đặt điểm theo `z` của chính nó, quy về thang của dải đang hiển thị —
 * KHÔNG phải theo `val` trên Mean/SD hiện hành. `z` do main tính qua
 * `pointTarget()`, tức theo Mean/SD đã CHỐT lúc nhập (`qc_mean`/`qc_sd`), y
 * hệt cái đã quyết định màu Đạt/Cảnh báo/Loại bỏ của điểm.
 *
 * Nếu đặt theo `val` thì sau một lần "Thiết lập dải PXN"/"Hoàn dải NSX" (hoặc
 * sửa Mean/SD ở Cấu hình chung), toàn bộ điểm cũ bị vẽ lại trên dải MỚI trong
 * khi kết luận vẫn giữ theo dải CŨ: chấm đỏ nằm gọn trong ±2SD, chấm xanh lại
 * ra ngoài ±3SD — hình vẽ nói ngược bảng ngay bên cạnh. Chính lớp lỗi mà
 * snapshot Mean/SD từng điểm được sinh ra để chặn (xem `pointTarget()`).
 *
 * Đánh đổi có chủ đích: nhãn giá trị thật ở trục Y bên phải chỉ đúng cho dải
 * đang dùng, nên một điểm thuộc dải cũ không nằm đúng vạch giá trị của nó.
 * Tooltip vẫn in giá trị thật và z thật của điểm. */
function plotValue(point: QcChartPoint, hasTarget: boolean, mean: number, sd: number): number {
  if (!hasTarget) return point.z;
  return Number.isFinite(point.z) ? mean + point.z * sd : point.val;
}

/** Nhãn trục X: tối đa 5 mốc, định dạng dd/mm. */
function ticksOf(points: QcChartPoint[], maxTicks = 5) {
  const count = points.length;
  if (!count) return [] as { index: number; label: string }[];
  const total = Math.min(maxTicks, count);
  const indices = total === 1 ? [0] : [...new Set(Array.from({ length: total }, (_, i) => Math.round((i * (count - 1)) / (total - 1))))];
  return indices.map((index) => {
    const raw = String(points[index].date || '');
    const label = vnDayMonth(raw, raw.slice(0, 5));
    return { index, label };
  });
}

/** Chỉ chọn thang vẽ đối xứng quanh 0; không tính lại kết luận của điểm.
 * Thang phần trăm giữ đơn vị thật và TEa riêng của mỗi mẫu. */
function comparisonScale(points: QcChartPoint[], comparison: QcChartComparison) {
  const peak = Math.max(0, ...points.map((p) => Number.isFinite(p.z) ? Math.abs(p.z) : 0), ...(comparison.limits ?? []).map((v) => v ?? 0));
  if (comparison.unit === 'z') {
    const rejection = comparison.rejection ?? 3, warning = comparison.warning ?? 2;
    // Chừa ít nhất 0,5 đơn vị z trên điểm cao nhất: viền chọn và nhãn của điểm
    // không chấp nhận không dính mép vùng vẽ.
    const limit = Math.max(rejection + 0.25, peak * 1.12, peak + 0.5);
    const ticks = [...new Set([-rejection, -warning, -1, 0, 1, warning, rejection])].filter((v) => Math.abs(v) <= limit).sort((a, b) => b - a);
    return { limit, ticks };
  }
  const rough = Math.max(peak, 1) / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= rough) ?? power * 10;
  const limit = Math.ceil(Math.max(peak, 1) * 1.12 / step) * step;
  const ticks = Array.from({ length: Math.round(2 * limit / step) + 1 }, (_, i) => Number((limit - i * step).toPrecision(8)));
  return { limit, ticks };
}

type ChartSegment = { x1: number; y1: number; x2: number; y2: number };
type LabelBox = { left: number; right: number; top: number; bottom: number };

// Chỉ xét đoạn nối nằm trong bề rộng nhãn, kể cả khi đường đi chéo qua nhãn.
function crossesLabel({ x1, y1, x2, y2 }: ChartSegment, box: LabelBox) {
  if (x2 < box.left || x1 > box.right) return false;
  const slope = x2 === x1 ? 0 : (y2 - y1) / (x2 - x1);
  const start = y1 + Math.max(0, box.left - x1) * slope;
  const end = y2 - Math.max(0, x2 - box.right) * slope;
  return Math.max(start, end) >= box.top && Math.min(start, end) <= box.bottom;
}

function drawLJ(
  ctx: CanvasRenderingContext2D, width: number, height: number,
  points: QcChartPoint[], meanIn?: number | null, sdIn?: number | null, decimals = 2,
  comparison?: QcChartComparison, events: readonly InstrumentEventRow[] = [],
): EventHit[] {
  const fonts = chartFonts();
  // Không có Mean/SD đích thì vẽ theo thang z (mean 0, sd 1).
  const hasTarget = meanIn != null && sdIn != null && sdIn > 0;
  const mean = hasTarget ? (meanIn as number) : 0;
  const sd = hasTarget ? (sdIn as number) : 1;
  const n = points.length;
  const scale = comparison ? comparisonScale(points, comparison) : null;
  const { padL, padT, cw, ch, markPad, y, clampY, x: plainX } = geometry(width, height, n, mean, sd, scale?.limit, comparison ? COMPARISON_PAD_R : undefined, comparison?.compact);
  const layout = groupLayout(n, comparison, padL, cw, markPad);
  const x = layout?.x ?? plainX;
  const gridLevels = scale?.ticks ?? [3, 2, 1, 0, -1, -2, -3];
  const bands = comparison ? comparison.unit === 'z' ? [
    { low: comparison.rejection ?? 3, high: scale!.limit, color: 'rejectBand' as const },
    { low: -scale!.limit, high: -(comparison.rejection ?? 3), color: 'rejectBand' as const },
    { low: comparison.warning ?? 2, high: comparison.rejection ?? 3, color: 'warnBand' as const },
    { low: -(comparison.rejection ?? 3), high: -(comparison.warning ?? 2), color: 'warnBand' as const },
    { low: -(comparison.warning ?? 2), high: comparison.warning ?? 2, color: 'okBand' as const },
    { low: -Math.min(1, comparison.warning ?? 2), high: Math.min(1, comparison.warning ?? 2), color: 'okMid' as const },
  ] : [] : BANDS;

  ctx.fillStyle = CHART_SURFACE; ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = comparison?.unit === '%' ? LJ.okMid : LJ.okBand; ctx.fillRect(padL, padT, cw, ch);
  ctx.save();
  ctx.beginPath(); ctx.rect(padL - markPad, padT, cw + markPad * 2, ch); ctx.clip();
  for (const band of bands) {
    const bandTop = y(mean + band.high * sd);
    ctx.fillStyle = LJ[band.color];
    ctx.fillRect(padL, bandTop, cw, y(mean + band.low * sd) - bandTop);
  }
  // Dải TEa thay đổi theo mẫu: mỗi đoạn nằm trên đúng khoảng của mẫu đó,
  // không nối qua mẫu thiếu TEa và không đổi phần trăm thành z hay SD.
  comparison?.limits?.forEach((limit, i) => {
    if (limit === null || !Number.isFinite(limit)) return;
    const left = i === 0 ? padL : (x(i - 1) + x(i)) / 2;
    const right = i === n - 1 ? padL + cw : (x(i) + x(i + 1)) / 2;
    ctx.fillStyle = LJ.okBand; ctx.fillRect(left, y(limit), right - left, y(-limit) - y(limit));
  });
  // Tô cả đợt, nhưng vạch chọn luôn đi qua đúng mẫu trong đợt.
  const selectedGroup = comparison?.compact ? comparison.groups?.[comparison.selectedIndex] : undefined;
  if (layout && selectedGroup !== undefined && comparison && Number.isFinite(points[comparison.selectedIndex]?.z)) {
    const px = x(comparison.selectedIndex);
    ctx.save();
    ctx.fillStyle = LJ.line; ctx.globalAlpha = 0.07;
    ctx.fillRect(layout.boundary(selectedGroup), padT, layout.boundary(selectedGroup + 1) - layout.boundary(selectedGroup), ch);
    ctx.strokeStyle = LJ.line; ctx.globalAlpha = 0.55; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
    ctx.beginPath(); ctx.moveTo(px, padT); ctx.lineTo(px, padT + ch); ctx.stroke();
    ctx.restore();
  }
  // Đường kẻ theo bậc SD; bậc 0 (Mean) đậm hơn — `leveyJenningsGridLines`.
  for (const z of gridLevels) {
    const gy = y(mean + z * sd);
    ctx.strokeStyle = z === 0 ? LJ.mean : LJ.grid;
    ctx.lineWidth = z === 0 ? 1.8 : 1.15;
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(padL + cw, gy); ctx.stroke();
  }
  // Vạch đứt phân cách năm, nằm dưới điểm và đường TEa.
  if (layout) for (const g of comparison?.groupBreaks ?? []) {
    if (g <= 0 || g >= layout.count) continue;
    const bx = layout.boundary(g);
    ctx.strokeStyle = LJ.mean; ctx.lineWidth = 1; ctx.setLineDash([3, 4]);
    ctx.beginPath(); ctx.moveTo(bx, padT); ctx.lineTo(bx, padT + ch); ctx.stroke();
    ctx.setLineDash([]);
  }
  // Vạch sự kiện máy nằm dưới đường nối và điểm QC.
  const hits = events.length ? drawEventMarks(ctx, { padT, ch, x }, points, events) : [];
  const segments: ChartSegment[] = [];
  comparison?.limits?.forEach((limit, i) => {
    if (limit === null || !Number.isFinite(limit)) return;
    const left = i === 0 ? padL : (x(i - 1) + x(i)) / 2;
    const right = i === n - 1 ? padL + cw : (x(i) + x(i + 1)) / 2;
    ctx.strokeStyle = CHART_LIMIT_LINE; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]);
    for (const sign of [-1, 1]) {
      const yy = y(sign * limit);
      segments.push({ x1: left, y1: yy, x2: right, y2: yy });
      ctx.beginPath(); ctx.moveTo(left, yy); ctx.lineTo(right, yy); ctx.stroke();
    }
    ctx.setLineDash([]);
  });
  ctx.restore();

  ctx.font = fonts.title;
  ctx.fillStyle = LJ.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  if (!comparison?.compact) ctx.fillText(comparison?.title ?? 'Levey-Jennings', padL + cw / 2, padT - 8);

  // Trục Y: bậc SD bên trái ('> +3'/'< -3' ở hai đầu), giá trị thật bên phải.
  // Biểu đồ đối chiếu chỉ có nhãn bên trái: bên phải sẽ lặp đúng giá trị đó.
  ctx.font = fonts.label;
  ctx.textBaseline = 'middle';
  for (const z of gridLevels) {
    const yy = y(mean + z * sd);
    const left = comparison ? `${z > 0 ? '+' : ''}${z}${comparison.unit === '%' ? '%' : ''}` : z === 3 ? '> +3' : z === -3 ? '< -3' : String(z);
    ctx.fillStyle = LJ.ink;
    ctx.textAlign = 'right'; ctx.fillText(left, padL - 9, yy);
    if (comparison) continue;
    ctx.textAlign = 'left';
    ctx.fillText(hasTarget ? (mean + z * sd).toFixed(decimals) : `${z > 0 ? '+' : ''}${z}SD`, padL + cw + 10, yy);
  }

  if (!n) {
    ctx.fillStyle = CHART_MUTED_TEXT; ctx.font = fonts.message;
    ctx.textAlign = 'center'; ctx.fillText('Chưa có điểm QC trong khoảng xem', padL + cw / 2, padT + ch / 2);
    return hits;
  }

  const valueOf = (p: QcChartPoint) => plotValue(p, hasTarget, mean, sd);
  ctx.save();
  ctx.beginPath(); ctx.rect(padL, padT, cw, ch); ctx.clip();
  // Đường biểu đồ nối toàn bộ quan sát theo thời gian, kể cả điểm bị loại, để
  // diễn biến dẫn tới vi phạm không bị đứt đoạn. Việc loại khỏi Mean/SD/CV do
  // tầng trình bày bên ngoài xử lý bằng cờ `accepted`.
  if (points.length > 1) {
    ctx.strokeStyle = LJ.line; ctx.lineWidth = 2.2; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.setLineDash([]);
    ctx.beginPath();
    // Gom theo nhóm: mỗi thứ tự trong nhóm (mẫu 1, mẫu 2…) là một đường riêng.
    // Nhóm không có số liệu nào làm đứt mọi đường, không nối qua đợt thiếu.
    const groups = comparison?.groups;
    const filled = new Set(points.flatMap((p, i) => Number.isFinite(valueOf(p)) ? [groups?.[i]] : []));
    for (let lane = 0; lane < (layout?.widest ?? 1); lane++) {
      let connected = false, x1 = 0, y1 = 0;
      points.forEach((point, i) => {
        if (groups && !filled.has(groups[i])) { connected = false; return; }
        if (layout && layout.order[i] !== lane) return;
        const value = valueOf(point);
        if (!Number.isFinite(value)) { connected = false; return; }
        const px = x(i), py = clampY(value);
        if (comparison && connected) segments.push({ x1, y1, x2: px, y2: py });
        if (connected) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        x1 = px; y1 = py;
        connected = true;
      });
    }
    ctx.stroke();
  }
  const marks = points.flatMap((p, i) => {
    const value = valueOf(p);
    if (!Number.isFinite(value)) return [];
    const radius = markerSize(p.verdict);
    // Giữ trọn điểm trong vùng vẽ và chừa chỗ cho vòng chọn khi xếp nhãn.
    const px = x(i), py = Math.max(padT + radius, Math.min(padT + ch - radius, clampY(value)));
    const selected = comparison?.selectedIndex === i;
    const outerRadius = selected ? radius + 4 : radius;
    if (selected) {
      traceMarker(ctx, markerShape(p.verdict), px, py, outerRadius);
      ctx.strokeStyle = LJ.line; ctx.lineWidth = 1.5; ctx.setLineDash([]); ctx.stroke();
    }
    drawPoint(ctx, p, px, py, comparison && p.verdict === 'none' ? LJ.neutral : verdictColor(p.verdict, LJ.okPoint));
    return [{ p, px, py, radius: outerRadius, selectedLabel: selected ? comparison?.selectedLabel : undefined }];
  });
  ctx.restore();

  // Tên luật cạnh điểm Loại hoặc cảnh báo vượt TEa, đặt về phía giữa biểu đồ để không ra khỏi vùng vẽ.
  ctx.font = fonts.label;
  ctx.textAlign = 'center';
  const tea = comparison?.unit === '%';
  const annotated = marks.filter(({ p, selectedLabel }) => selectedLabel || (p.verdict === (tea ? 'warn' : 'rej') && p.rules.length));
  // Tâm nhãn kẹp trong vùng vẽ: điểm sát hai đầu trục không đẩy nhãn đè lên
  // nhãn trục Y ở hai bên.
  const labels = annotated.map((m) => {
    const text = m.selectedLabel ?? (comparison ? m.p.rules[0] : rejectRuleLabel(m.p.rules));
    const metrics = ctx.measureText(text);
    const width = metrics.width;
    const x = Math.min(padL + cw - width / 2, Math.max(padL + width / 2, m.px));
    return { text, metrics, width, x, above: m.py > padT + ch / 2 };
  });
  const occupied: LabelBox[] = [];
  for (const i of pickRejectLabels(labels)) {
    const m = annotated[i], { text, above, x: tx, width, metrics } = labels[i];
    let ty: number | undefined;
    if (!comparison) {
      ctx.textBaseline = above ? 'bottom' : 'top';
      ty = above ? m.py - m.radius - 3 : m.py + m.radius + 3;
    } else {
      // Ưu tiên cạnh điểm. Nếu cả hai phía đều chật, giữ ký hiệu và chú giải
      // thay vì che đường nối. Nội dung đầy đủ vẫn có khi trỏ vào điểm.
      if (width > cw) continue;
      const half = Math.ceil((metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent || 14) / 2) + 3;
      const left = tx - width / 2 - 3, right = tx + width / 2 + 3;
      const direction = above ? -1 : 1;
      const distance = m.radius + half + 3;
      for (const offset of [distance, -distance, distance + half, -distance - half, distance + 2 * half]) {
        const center = m.py + direction * offset;
        const box = { left, right, top: center - half, bottom: center + half };
        if (box.top < padT || box.bottom > padT + ch) continue;
        if (segments.some(line => crossesLabel(line, box))) continue;
        if (marks.some(mark => mark.px + mark.radius >= left && mark.px - mark.radius <= right
          && Math.abs(mark.py - center) <= half + mark.radius)) continue;
        if (occupied.some(b => b.left < right && b.right > left && b.top < box.bottom && b.bottom > box.top)) continue;
        occupied.push(box);
        ty = center;
        break;
      }
      if (ty === undefined) continue;
      ctx.textBaseline = 'middle';
    }
    ctx.lineWidth = 3; ctx.strokeStyle = CHART_SURFACE; ctx.lineJoin = 'round'; ctx.strokeText(text, tx, ty);
    ctx.fillStyle = m.selectedLabel && m.p.verdict !== 'rej' && m.p.verdict !== 'warn' ? LJ.ink
      : tea || m.p.verdict === 'warn' ? CHART_WARNING_TEXT : LJ.rejectPoint;
    ctx.fillText(text, tx, ty);
  }

  ctx.fillStyle = LJ.label; ctx.font = fonts.label;
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  if (layout) {
    // Giãn nhãn theo chiều rộng chữ thực tế; tự bớt nhãn khi khung hẹp.
    const labelWidth = Math.max(0, ...(comparison?.groupLabels ?? []).map((label) => ctx.measureText(label).width));
    const pitch = layout.count > 1 ? layout.center(1) - layout.center(0) : cw;
    const step = Math.max(1, Math.ceil(Math.max(60, labelWidth + 16) / Math.max(1, pitch)));
    const picks = Array.from({ length: Math.ceil(layout.count / step) }, (_, i) => i * step);
    const last = layout.count - 1;
    if (picks.at(-1) !== last) {
      // Giữ nhãn đợt cuối, bỏ nhãn sát nó nếu không còn đủ khoảng trống.
      if (last - picks[picks.length - 1] < step) picks.pop();
      picks.push(last);
    }
    for (const g of picks) {
      ctx.fillStyle = g === selectedGroup ? LJ.line : LJ.label;
      ctx.fillText(comparison?.groupLabels?.[g] ?? '', layout.center(g), padT + ch + 10);
    }
  } else for (const tick of ticksOf(points, comparison ? Math.max(1, Math.floor(cw / 140)) : 5)) {
    const label = comparison ? comparison.labels[tick.index] ?? '' : tick.label;
    ctx.fillText(label, x(tick.index), padT + ch + 10);
  }
  if (comparison && !comparison.compact) { ctx.textBaseline = 'bottom'; ctx.fillText(comparison.xTitle, padL + cw / 2, height - 2); }
  return hits;
}

/** `label` chỉ cần khi một mức có NHIỀU đường (mức hiện hành + lô cũ khi bật
 * "Xem lô cũ"). Các lô của cùng mức giữ màu và phân biệt bằng kiểu nét. */
export interface QcMultiLevelSeries { level: number; lot?: string; label?: string; points: QcChartPoint[] }

/** Biểu đồ "Levey-Jennings tổng hợp" — quy đổi mọi mức về Z-score để so sánh
 * trên cùng trục, mỗi mức một màu. Trục X dùng ngày chung của mọi mức.
 * Chỉ vẽ tiêu đề khi thanh công cụ chưa hiển thị tên biểu đồ. */
export function QcMultiChart({ series, height = 220, responsiveHeight = false, className, decimals = 2, events, chartTitle }: {
  chartTitle?: string;
  series: QcMultiLevelSeries[]; height?: number; responsiveHeight?: boolean; className?: string; decimals?: number; events?: readonly InstrumentEventRow[];
}) {
  const [ljHover, setLjHover] = useState<LjHover | null>(null);
  const [eventHover, setEventHover] = useState<EventHover | null>(null);
  const eventHits = useRef<EventHit[]>([]);
  const legend = useRef<ReturnType<typeof multiLegend> | null>(null);
  const plotted = useRef<LjMark[]>([]);
  const { canvasRef, wrapRef } = useCanvasDraw(height, responsiveHeight, (ctx, width, renderHeight) => {
    if (!legend.current) return;
    const chart = drawMulti(ctx, width, renderHeight, series, legend.current, events);
    plotted.current = chart.marks;
    eventHits.current = chart.eventHits;
    setEventHover(null);
    setLjHover(null);
  }, [series, events, chartTitle], (ctx, width) => {
    legend.current = multiLegend(ctx, width, series, true, chartTitle);
    // Giữ chiều cao vùng dữ liệu, chỉ bỏ phần dưới ngày từng dùng để vẽ chú thích mức.
    return legend.current.extra - 22;
  });

  const updateLjTooltip = useCallback((event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top - (legend.current?.extra ?? 0);
    const match = multiReadingAt(plotted.current, px, py);
    setEventHover(match ? null : eventHoverAt(eventHits.current, px, py, event));
    if (!match) { setLjHover(null); return; }
    const { hit, readings } = match;
    const many = readings.length > 1;
    const left = Math.min(window.innerWidth - (many ? 432 : 248), event.clientX + 14);
    const top = Math.min(window.innerHeight - (many ? 56 + readings.length * 76 : 164), event.clientY + 14);
    setLjHover({ left: Math.max(12, left), top: Math.max(12, top), level: hit.level, lot: hit.lot, point: hit.point, readings });
  }, []);

  return (
    <div ref={wrapRef} style={{ width: '100%' }}>
      <canvas ref={canvasRef} className={className} onPointerMove={updateLjTooltip} onPointerLeave={() => { setLjHover(null); setEventHover(null); }}
        style={{ width: '100%', height: 'auto', display: 'block' }} />
      <LjTooltip hit={ljHover} decimals={decimals} />
      <EventTooltip hit={eventHover} />
    </div>
  );
}

/** Vẽ "Levey-Jennings tổng hợp" ra ảnh PNG (data URL) để chèn vào bản in PDF.
 * Dùng đúng `drawMulti()` của biểu đồ trên màn hình, vẽ ở độ phân giải gấp
 * `scale` lần để bản in không nhoè: 1100 × 3 = 3300 điểm ảnh trải trên khoảng
 * 277 mm bề ngang A4 nằm ngang, tức khoảng 300 DPI, ngưỡng in sắc nét. Bảng
 * màu cố định nên ảnh luôn nền sáng, kể cả khi ứng dụng đang ở chế độ tối. */
export function renderQcMultiChartPng(series: QcMultiLevelSeries[], events: readonly InstrumentEventRow[] = [], width = 1100, height = 320, scale = 3): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const legend = multiLegend(ctx, width, series);
  canvas.height = (height + legend.extra) * scale;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  drawMulti(ctx, width, height, series, legend, events);
  return canvas.toDataURL('image/png');
}

function drawMulti(ctx: CanvasRenderingContext2D, width: number, height: number, series: QcMultiLevelSeries[],
  legend = multiLegend(ctx, width, series), events: readonly InstrumentEventRow[] = []) {
  const fonts = chartFonts();
  const marks: LjMark[] = [];
  let eventHits: EventHit[] = [];
  const dashes = series.map(({ level }, i) => levelDash(level - 1 + series.slice(0, i).filter(s => s.level === level).length));
  const dates = Array.from(new Set(series.flatMap((s) => s.points.map(qcRunKey)))).sort(compareQcRunKey);
  const n = dates.length;
  const dateIndex = new Map(dates.map((d, i) => [d, i]));
  const { padL, padT, cw, ch, markPad, y, clampY, x } = geometry(width, height, n, 0, 1);

  ctx.fillStyle = CHART_SURFACE; ctx.fillRect(0, 0, width, height + legend.extra);
  if (legend.above) {
    // Căn chú thích theo mép trái vùng dữ liệu. Chỉ các hàng bổ sung mới đẩy biểu đồ xuống.
    ctx.save();
    ctx.font = fonts.title;
    const titleY = padT - legend.gap - legend.halfFont;
    if (legend.title) {
      ctx.fillStyle = LJ.ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(legend.title, padL + cw / 2, titleY);
    }
    drawLevelLegend(ctx, series, dashes, legend, titleY + legend.offset);
    ctx.restore();
    ctx.translate(0, legend.extra);
  }
  ctx.fillStyle = LJ.okBand; ctx.fillRect(padL, padT, cw, ch);
  ctx.save();
  ctx.beginPath(); ctx.rect(padL - markPad, padT, cw + markPad * 2, ch); ctx.clip();
  for (const band of BANDS) {
    const bandTop = y(band.high);
    ctx.fillStyle = LJ[band.color];
    ctx.fillRect(padL, bandTop, cw, y(band.low) - bandTop);
  }
  for (const z of [3, 2, 1, 0, -1, -2, -3]) {
    const gy = y(z);
    ctx.strokeStyle = z === 0 ? LJ.mean : LJ.grid;
    ctx.lineWidth = z === 0 ? 1.8 : 1.15;
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(padL + cw, gy); ctx.stroke();
  }
  if (events.length) {
    const runs = dates.map((key) => { const [date, runId] = key.split('\u0000'); return { date, runId }; });
    eventHits = drawEventMarks(ctx, { padT, ch, x }, runs, events);
  }
  ctx.restore();

  if (!legend.above) {
    ctx.font = fonts.title;
    ctx.fillStyle = LJ.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText('Levey-Jennings tổng hợp', padL + cw / 2, padT - 8);
  }

  ctx.font = fonts.label; ctx.textBaseline = 'middle';
  for (const z of [3, 2, 1, 0, -1, -2, -3]) {
    const yy = y(z);
    const left = z === 3 ? '> +3' : z === -3 ? '< -3' : String(z);
    ctx.fillStyle = LJ.ink;
    ctx.textAlign = 'right'; ctx.fillText(left, padL - 9, yy);
    ctx.textAlign = 'left'; ctx.fillText(`${z > 0 ? '+' : ''}${z}SD`, padL + cw + 10, yy);
  }

  if (!n) {
    ctx.fillStyle = CHART_MUTED_TEXT; ctx.font = fonts.message;
    ctx.textAlign = 'center'; ctx.fillText('Chưa có điểm QC trong khoảng xem', padL + cw / 2, padT + ch / 2);
    return { overlap: false, marks, eventHits };
  }

  ctx.save();
  ctx.beginPath(); ctx.rect(padL, padT, cw, ch); ctx.clip();
  series.forEach((s, li) => {
    const color = chartLevelColor(s.level);
    const pts = s.points;
    if (pts.length > 1) {
      // Mỗi mức một kiểu nét (liền/gạch/chấm) kèm màu: in đen trắng vẫn tách được mức.
      ctx.strokeStyle = color; ctx.lineWidth = 2.1; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.setLineDash(dashes[li]);
      ctx.beginPath();
      pts.forEach((p, j) => { const px = x(dateIndex.get(qcRunKey(p))!), py = clampY(p.z); if (j) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
      ctx.stroke();
    }
    for (const point of pts) {
      if (Number.isFinite(point.z)) marks.push({ x: x(dateIndex.get(qcRunKey(point))!), y: multiPointY(point, { padT, ch, clampY }), level: s.level, lot: s.lot, point });
    }
  });
  // Vẽ điểm sau tất cả các đường. Khi trùng, ưu tiên ký hiệu loại và cảnh báo.
  const priority = { none: 0, ok: 1, warn: 3, rej: 4 };
  const rank = (p: QcChartPoint) => isRunCollateral(p) ? 2 : priority[p.verdict];
  // Chỉ đổi thứ tự vẽ, giữ thứ tự mức và lô khi hiện thông tin các điểm trùng.
  const paintOrder = marks.slice().sort((a, b) => rank(a.point) - rank(b.point));
  for (const { point, x, y, level } of paintOrder) drawPoint(ctx, point, x, y, verdictColor(point.verdict, chartLevelColor(level)));
  ctx.restore();
  const overlap = markSharedLevels(ctx, marks);

  ctx.fillStyle = LJ.label; ctx.font = fonts.label;
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  const maxTicks = 5, total = Math.min(maxTicks, n);
  const tickIdx = total === 1 ? [0] : [...new Set(Array.from({ length: total }, (_, i) => Math.round((i * (n - 1)) / (total - 1))))];
  for (const i of tickIdx) { const raw = dates[i].split('\u0000')[0]; ctx.fillText(vnDayMonth(raw, raw.slice(0, 5)), x(i), padT + ch + 10); }

  if (legend.above) return { overlap, marks, eventHits };
  if (overlap) {
    ctx.textBaseline = 'middle';
    ctx.fillText('Vòng nhiều màu: các mức trùng vị trí', width / 2, height - 10);
  }
  ctx.font = fonts.title;
  drawLevelLegend(ctx, series, dashes, legend, height - 10 + (overlap ? 20 : 0));
  return { overlap, marks, eventHits };
}

// Dùng lại toạ độ đã vẽ. Các điểm cùng hoành độ thuộc đúng một lần chạy.
function multiReadingAt(marks: LjMark[], px: number, py: number) {
  const radius = 14;
  let hit: LjMark | undefined;
  let nearest = radius * radius;
  for (const mark of marks) {
    const dx = px - mark.x;
    if (Math.abs(dx) > radius) continue;
    const dy = py - mark.y;
    const distance = dx * dx + dy * dy;
    if (distance > nearest || (hit && distance === nearest)) continue;
    nearest = distance;
    hit = mark;
  }
  if (!hit) return null;
  const { x, y } = hit;
  const readings = marks.filter(mark => mark.x === x && Math.abs(mark.y - y) <= 9);
  return { hit, readings };
}

function drawLevelLegend(ctx: CanvasRenderingContext2D, series: QcMultiLevelSeries[], dashes: number[][],
  legend: ReturnType<typeof multiLegend>, firstY: number) {
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  for (const { lx, row, lines, li } of legend.items) {
    const ly = firstY + row * 20;
    ctx.strokeStyle = chartLevelColor(series[li].level); ctx.lineWidth = 2.6; ctx.lineCap = 'butt'; ctx.setLineDash(dashes[li]);
    ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + 22, ly); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = LJ.ink;
    lines.forEach((line, i) => ctx.fillText(line, lx + 29, ly + 20 * i));
  }
}

function multiPointY(point: QcChartPoint, { padT, ch, clampY }: Pick<ReturnType<typeof geometry>, 'padT' | 'ch' | 'clampY'>) {
  const radius = markerSize(point.verdict);
  return Math.max(padT + radius, Math.min(padT + ch - radius, clampY(point.z)));
}

// Đo bằng phông thật trước khi đặt chiều cao bitmap, kể cả khi in ở 300 DPI.
function multiLegend(ctx: CanvasRenderingContext2D, width: number, series: QcMultiLevelSeries[], above = false, title = '') {
  const fonts = chartFonts();
  ctx.font = fonts.title;
  const left = above ? LJ_PAD_LEFT : 16;
  const maxLabelWidth = width - left - 29 - 16;
  let lx = left, row = 0;
  const items = series.map((s, li) => {
    const label = s.label || `Mức ${s.level}`;
    const length = ctx.measureText(label).width;
    if (lx > left && lx + 29 + length > width - 16) { lx = left; row++; }
    const lines = [''];
    if (length <= maxLabelWidth) lines[0] = label;
    else for (const char of label) {
      if (lines.at(-1) && ctx.measureText(lines.at(-1) + char).width > maxLabelWidth) lines.push('');
      lines[lines.length - 1] += char;
    }
    const item = { lx, row, lines, li };
    row += lines.length - 1;
    lx += 29 + length + 18;
    return item;
  });
  const root = getComputedStyle(document.documentElement);
  const gap = parseFloat(root.getPropertyValue('--space-3'));
  const halfFont = Math.ceil(parseFloat(root.getPropertyValue('--text-sm')) / 2);
  // Nếu chú thích chạm tiêu đề, đưa cả nhóm mức xuống một dòng và giữ nguyên chiều cao vùng vẽ.
  const center = (width + LJ_PAD_LEFT - LJ_PAD_RIGHT) / 2;
  const offset = above && title && (row > 0 || lx > center - ctx.measureText(title).width / 2) ? 20 : 0;
  // Bản in cần thêm một dòng dưới trục ngày cho ghi chú khi các mức trùng nhau.
  return { items, above, title, offset, gap, halfFont, extra: offset + (row + (!above && series.length > 1 ? 1 : 0)) * 20 };
}

type LevelMark = { x: number; y: number; level: number };

// Không dịch điểm gốc. Vòng ngoài thể hiện các mức cùng phủ một điểm ảnh.
function markSharedLevels(ctx: CanvasRenderingContext2D, marks: LevelMark[]) {
  const groups = new Map<string, { x: number; y: number; levels: Set<number> }>();
  for (const { x, y, level } of marks) {
    const key = x + ':' + Math.round(y);
    const group = groups.get(key) ?? { x, y, levels: new Set<number>() };
    group.levels.add(level);
    groups.set(key, group);
  }
  let overlap = false;
  ctx.save();
  ctx.setLineDash([]); ctx.lineCap = 'butt'; ctx.lineWidth = 2.5;
  for (const { x, y, levels } of groups.values()) {
    if (levels.size < 2) continue;
    overlap = true;
    strokeLevelRing(ctx, x, y, [...levels].sort((a, b) => a - b).map(chartLevelColor));
  }
  ctx.restore();
  return overlap;
}

const EMPTY_CUSUM: QcChartCusum = { cPos: [], cNeg: [], flags: [] };

function cusumParameterText(value: number) {
  const fixed = value.toFixed(2);
  return Number(fixed) === value ? fixed : String(value);
}

/** Ngưỡng của từng điểm; biểu đồ trống dùng ngưỡng hiện hành. */
function cusumLimits({ cPos, limits, k = 0.5, h = 4 }: QcChartCusum): CusumLimit[] {
  return limits?.length ? limits : (cPos.length ? cPos : [0]).map(() => ({ k, h }));
}

/** Ngưỡng ghi ở tiêu đề. Khoảng xem có lần đổi ngưỡng thì ghi đủ theo thứ tự;
 * quá hai ngưỡng thì chỉ ghi ngưỡng đầu và cuối. */
function cusumLimitText(limits: CusumLimit[]) {
  const texts = [...new Set(limits.map(({ k, h }) => `k=${cusumParameterText(k)}, h=${cusumParameterText(h)}`))];
  return (texts.length > 2 ? [texts[0], '…', texts.at(-1)] : texts).join(' → ');
}

/** Vạch 0 và hai vạch ±h. `hs` là ngưỡng theo vị trí trục ngang: chỗ đổi
 * ngưỡng vạch chuyển bậc ở giữa hai lần chạy, nhãn bên phải ghi ngưỡng cuối. */
function drawCusumGrid(ctx: CanvasRenderingContext2D, left: number, width: number, hs: number[], x: (index: number) => number, y: (value: number) => number) {
  const first = hs[0], last = hs[hs.length - 1];
  ctx.textBaseline = 'middle';
  for (const sign of [1, 0, -1]) {
    ctx.strokeStyle = sign ? CUSUM_COLORS.limit : LJ.mean;
    ctx.lineWidth = sign ? 1.6 : 1.8;
    ctx.setLineDash(sign ? [4, 3] : []);
    ctx.beginPath(); ctx.moveTo(left, y(sign * first));
    if (sign) for (let i = 1; i < hs.length; i++) if (hs[i] !== hs[i - 1]) {
      const step = (x(i - 1) + x(i)) / 2;
      ctx.lineTo(step, y(sign * hs[i - 1])); ctx.lineTo(step, y(sign * hs[i]));
    }
    ctx.lineTo(left + width, y(sign * last)); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = LJ.ink;
    const label = (h: number) => sign ? `h=${sign > 0 ? '+' : ''}${sign * h}` : '0';
    ctx.textAlign = 'right'; ctx.fillText(label(first), left - 9, y(sign * first));
    if (sign && last !== first) { ctx.textAlign = 'left'; ctx.fillText(label(last), left + width + 9, y(sign * last)); }
  }
}

// Cờ 'rej' của chuỗi CUSUM chỉ báo đạt h, không phải kết luận Westgard.
function drawCusumMark(ctx: CanvasRenderingContext2D, x: number, y: number, signal: boolean, color: string) {
  ctx.fillStyle = signal ? CUSUM_COLORS.signal : color;
  traceMarker(ctx, signal ? 'triangle' : 'circle', x, y, signal ? markerSize('warn') : 3);
  ctx.fill();
  ctx.strokeStyle = CHART_SURFACE; ctx.lineWidth = 1.4; ctx.stroke();
}

// Chừa chỗ cho cả tam giác cảnh báo và vòng nhiều mức ở hai biên.
// Đổi miền hiển thị thay vì đẩy dấu ra khỏi toạ độ thật của điểm.
function cusumExtent(h: number, height: number, values: number[]) {
  const peak = Math.max(0, ...values.filter(Number.isFinite).map(Math.abs));
  const inset = Math.min(10, height / 4);
  return Math.max(1, h * 1.15, peak * height / Math.max(1, height - 2 * inset));
}

function branchesAtZero(values: number[]) {
  const data = values.filter(Number.isFinite);
  return data.length > 0 && data.every(value => Math.abs(value) < 1e-9);
}

function zeroNotice(ctx: CanvasRenderingContext2D, left: number, width: number, y: number) {
  const fonts = chartFonts();
  ctx.fillStyle = LJ.label; ctx.font = fonts.label; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  ctx.fillText('Các nhánh CUSUM đang trùng tại 0.00', left + width / 2, y - 10, width);
}

function drawCusum(ctx: CanvasRenderingContext2D, width: number, height: number, points: QcChartPoint[], cs: QcChartCusum) {
  const fonts = chartFonts();
  const padL = 56, padR = 78, padT = 34, padB = 32, markPad = 10;
  const cw = width - padL - padR, ch = height - padT - padB;
  const limits = cusumLimits(cs);
  const ma = cs.ma || [];
  const branches = [...cs.cPos, ...cs.cNeg];
  const yMax = cusumExtent(Math.max(...limits.map(({ h }) => h)), ch, [...branches, ...ma]);
  const yOf = (v: number) => padT + ch * (1 - (v + yMax) / (2 * yMax));
  const clampY = (v: number) => Math.max(padT, Math.min(padT + ch, yOf(v)));

  ctx.fillStyle = CHART_SURFACE; ctx.fillRect(0, 0, width, height);
  ctx.font = fonts.title;
  ctx.fillStyle = LJ.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  ctx.fillText(`CUSUM xu hướng (${cusumLimitText(limits)})`, padL + cw / 2, padT - 8, width - 32);

  const n = cs.cPos.length;
  const x = (i: number) => (n <= 1 ? padL + cw / 2 : padL + markPad + (i / (n - 1)) * (cw - markPad * 2));
  ctx.font = fonts.label;
  drawCusumGrid(ctx, padL, cw, limits.map(({ h }) => h), x, yOf);
  if (!n) {
    ctx.fillStyle = CHART_MUTED_TEXT; ctx.font = fonts.message;
    ctx.textAlign = 'center'; ctx.fillText('Chưa có dữ liệu CUSUM', padL + cw / 2, padT + ch / 2);
    return;
  }
  ctx.fillStyle = LJ.label; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (const tick of ticksOf(points)) ctx.fillText(tick.label, x(tick.index), padT + ch + 10);

  // Khi có nhiều tháng dữ liệu, giữ biểu đồ nhẹ nhưng không bao giờ bỏ điểm
  // vượt ngưỡng.
  const maxPoints = Math.max(80, Math.floor(Math.max(240, cw / 2) / 3));
  const sampled = n <= maxPoints ? Array.from({ length: n }, (_, i) => i) : (() => {
    const keep = new Set<number>([0, n - 1]);
    const step = Math.ceil(n / maxPoints);
    for (let i = 0; i < n; i += step) keep.add(i);
    cs.flags.forEach((flag, i) => { if (flag === 'rej') keep.add(i); });
    return [...keep].sort((a, b) => a - b);
  })();

  ctx.save(); ctx.beginPath(); ctx.rect(padL, padT, cw, ch); ctx.clip();
  const series = (values: number[], color: string, dash: number[] = []) => {
    const visible = sampled.filter((i) => Number.isFinite(values[i]));
    if (visible.length < 2) return;
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.setLineDash(dash);
    ctx.beginPath();
    visible.forEach((i, order) => { const px = x(i), py = clampY(values[i]); if (order) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
    ctx.stroke();
  };
  series(ma, LJ.neutral, [3, 3]);
  if (branchesAtZero(branches)) {
    ctx.restore();
    zeroNotice(ctx, padL, cw, yOf(0));
    return;
  }
  series(cs.cPos, CUSUM_COLORS.pos);
  series(cs.cNeg, CUSUM_COLORS.neg);
  ctx.setLineDash([]);
  sampled.forEach((i) => {
    const flagged = cs.flags[i] === 'rej';
    for (const [value, color] of [[cs.cPos[i], CUSUM_COLORS.pos], [cs.cNeg[i], CUSUM_COLORS.neg]] as const) {
      if (!Number.isFinite(value)) continue;
      drawCusumMark(ctx, x(i), clampY(value), flagged && Math.abs(value) >= limits[i].h, color);
    }
  });
  ctx.restore();
}

export interface QcMultiCusumSeries { level: number; points: QcChartPoint[]; cusum: QcChartCusum }

/** CUSUM tổng hợp: MỖI mức vẫn cộng dồn độc lập theo Mean/SD của chính mức
 * đó; biểu đồ này chỉ dùng chung trục thời gian/giá trị để đối chiếu, tuyệt
 * đối không gộp hai chuỗi vào cùng một phép tính CUSUM. */
export function QcMultiCusumChart({ series, height = 300, responsiveHeight = false, className }: { series: QcMultiCusumSeries[]; height?: number; responsiveHeight?: boolean; className?: string }) {
  const header = useRef<ReturnType<typeof multiCusumHeader> | null>(null);
  const { canvasRef, wrapRef } = useCanvasDraw(height, responsiveHeight, (ctx, width, renderHeight) => {
    if (header.current) drawMultiCusum(ctx, width, renderHeight + header.current.extra, series, header.current);
  }, [series], (ctx, width) => {
    header.current = multiCusumHeader(ctx, width, series);
    return header.current.extra;
  });
  return <div ref={wrapRef} style={{ width: '100%' }}><canvas ref={canvasRef} className={className} style={{ width: '100%', height: 'auto', display: 'block' }} /></div>;
}

function drawMultiCusum(ctx: CanvasRenderingContext2D, width: number, height: number, series: QcMultiCusumSeries[],
  header = multiCusumHeader(ctx, width, series)) {
  const fonts = chartFonts();
  const { padL, cw, limitOf, title, columns, slot, titleY, legendY, rowHeight } = header;
  const padT = 34 + header.extra, padB = 32, markPad = 10;
  const ch = height - padT - padB;
  const branches = ['pos', 'neg'] as const;
  const label = (level: number, branch: 'pos' | 'neg') => `M${level}${branch === 'pos' ? '+' : '−'}`;
  const dash = (branch: 'pos' | 'neg') => branch === 'pos' ? [] : [5, 3];
  const keyOf = qcRunKey;
  const runKeys = Array.from(new Set(series.flatMap((s) => s.points.map(keyOf)))).sort(compareQcRunKey);
  const indexOf = new Map(runKeys.map((key, index) => [key, index]));
  const values = series.flatMap(s => [...s.cusum.cPos, ...s.cusum.cNeg]);
  const allBranchesAtZero = branchesAtZero(values);
  const hs = runKeys.length ? runKeys.map(key => limitOf.get(key)!.h) : [cusumLimits(series[0]?.cusum ?? EMPTY_CUSUM)[0].h];
  const yMax = cusumExtent(Math.max(...hs), ch, [...values, ...series.flatMap(s => s.cusum.ma ?? [])]);
  const y = (value: number) => padT + ch * (1 - (value + yMax) / (2 * yMax));
  const clampY = (value: number) => Math.max(padT, Math.min(padT + ch, y(value)));
  const x = (index: number) => runKeys.length <= 1 ? padL + cw / 2 : padL + markPad + (index / (runKeys.length - 1)) * (cw - markPad * 2);

  ctx.fillStyle = CHART_SURFACE; ctx.fillRect(0, 0, width, height);
  ctx.font = fonts.title; ctx.fillStyle = LJ.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(title, padL + cw / 2, titleY, Math.max(1, width - 32));
  ctx.font = fonts.label;
  drawCusumGrid(ctx, padL, cw, hs, x, y);
  if (!runKeys.length) { ctx.fillStyle = CHART_MUTED_TEXT; ctx.font = fonts.message; ctx.textAlign = 'center'; ctx.fillText('Chưa có dữ liệu CUSUM', padL + cw / 2, padT + ch / 2); return; }

  ctx.save(); ctx.beginPath(); ctx.rect(padL, padT, cw, ch); ctx.clip();
  const marks: (LevelMark & { signal: boolean })[] = [];
  if (allBranchesAtZero) {
    zeroNotice(ctx, padL, cw, y(0));
  } else series.forEach((item) => {
    const color = chartLevelColor(item.level);
    const limits = cusumLimits(item.cusum);
    const points = item.points.map((point, index) => ({ h: limits[index].h, x: x(indexOf.get(keyOf(point))!), pos: item.cusum.cPos[index], neg: item.cusum.cNeg[index], flag: item.cusum.flags[index] }));
    const line = (field: 'pos' | 'neg') => {
      const visible = points.filter((point) => Number.isFinite(point[field])); if (visible.length < 2) return;
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.setLineDash(dash(field)); ctx.beginPath();
      visible.forEach((point, index) => { if (index) ctx.lineTo(point.x, clampY(point[field])); else ctx.moveTo(point.x, clampY(point[field])); }); ctx.stroke();
    };
    branches.forEach(line);
    ctx.setLineDash([]);
    points.forEach((point) => {
      for (const value of [point.pos, point.neg]) {
        if (!Number.isFinite(value)) continue;
        const signal = point.flag === 'rej' && Math.abs(value) >= point.h;
        marks.push({ x: point.x, y: clampY(value), level: item.level, signal });
      }
    });
  });
  // Vẽ cảnh báo sau cùng để nhánh khác không che dấu khi các mức trùng nhau.
  for (const signal of [false, true]) for (const mark of marks) {
    if (mark.signal === signal) drawCusumMark(ctx, mark.x, mark.y, signal, chartLevelColor(mark.level));
  }
  ctx.restore();
  ctx.fillStyle = LJ.label; ctx.font = fonts.label; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  markSharedLevels(ctx, marks);
  const ticks = Math.min(5, runKeys.length);
  const tickIndices = ticks === 1 ? [0] : [...new Set(Array.from({ length: ticks }, (_, i) => Math.round((i * (runKeys.length - 1)) / (ticks - 1))))];
  for (const index of tickIndices) { const date = runKeys[index].split('\u0000')[0]; ctx.fillText(vnDayMonth(date, date.slice(0, 5)), x(index), padT + ch + 10); }
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  series.forEach((item, index) => {
    const row = Math.floor(index / columns);
    const ly = legendY + row * rowHeight;
    branches.forEach((field, i) => {
      const lx = padL + (2 * (index % columns) + i) * slot;
      ctx.strokeStyle = chartLevelColor(item.level); ctx.lineWidth = 2.5; ctx.setLineDash(dash(field));
      ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + 17, ly); ctx.stroke();
      ctx.fillStyle = LJ.ink; ctx.fillText(label(item.level, field), lx + 21, ly);
    });
  });
  ctx.setLineDash([]);
}

function multiCusumHeader(ctx: CanvasRenderingContext2D, width: number, series: QcMultiCusumSeries[]) {
  const fonts = chartFonts();
  const padL = 56, padR = 78, cw = width - padL - padR;
  // Mọi mức của một lần chạy dùng cùng ngưỡng, nên xếp ngưỡng theo lần chạy.
  const limitOf = new Map<string, CusumLimit>();
  for (const { points, cusum } of series) {
    const limits = cusumLimits(cusum);
    points.forEach((point, index) => limitOf.set(qcRunKey(point), limits[index]));
  }
  const ordered = [...limitOf].sort(([a], [b]) => compareQcRunKey(a, b)).map(([, limit]) => limit);
  const title = `CUSUM tổng hợp theo mức (${cusumLimitText(ordered.length ? ordered : cusumLimits(series[0]?.cusum ?? EMPTY_CUSUM))})`;
  ctx.font = fonts.title;
  const titleWidth = ctx.measureText(title).width;
  ctx.font = fonts.label;
  const slot = 32 + Math.ceil(Math.max(ctx.measureText('M6+').width, ctx.measureText('M6−').width));
  // Giữ hai nhánh của mỗi mức cạnh nhau. Nếu chạm tiêu đề, đưa chú giải
  // xuống dòng ngay dưới tiêu đề và tăng chiều cao để giữ nguyên vùng vẽ.
  const columns = Math.max(1, Math.floor(cw / (2 * slot)));
  const separate = series.length * 2 * slot > (cw - titleWidth) / 2;
  const rowHeight = 20, titleY = 17;
  const extra = separate ? rowHeight * Math.ceil(series.length / columns) : 0;
  return { padL, cw, limitOf, title, columns, slot, titleY, legendY: titleY + (separate ? rowHeight : 0), rowHeight, extra };
}


