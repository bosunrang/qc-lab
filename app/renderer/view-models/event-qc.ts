import type { HistoryQcPointView } from '../../shared/qc-api';
import { eventChartEnd, eventSplitIndex, type EventMarkSource } from '../../main/domain/instrument-events';
import { isoLocalDateAfter } from '../../main/domain/local-date';
import { observedStats } from '../../main/domain/observed-stats';
import { compareQcPointOrder } from '../../main/domain/sort-order';
import { sampleMoments } from '../../main/domain/stable-stats';
import { pointTarget } from '../../main/domain/westgard-engine';

function observation(point: HistoryQcPointView, before: boolean) {
  // Không thay dải bị thiếu bằng dải của lô hiện tại.
  const target = pointTarget({ val: point.val, qcMean: point.qc_mean, qcSd: point.qc_sd }, null, null);
  return { point, target, before };
}
type Observation = ReturnType<typeof observation>;

function stats(points: Observation[]) {
  const accepted = points.filter(row => row.point.accepted && Number.isFinite(row.point.val));
  const { n, mean } = observedStats(accepted.map(row => row.point));
  // Chỉ hiện Z trung bình khi đủ dải cho cùng tập điểm dùng tính Mean.
  const scores = accepted.map(row => row.target.z);
  const z = n && scores.every(Number.isFinite) ? sampleMoments(scores).mean : null;
  return { n, mean, z };
}

export function eventPeriod(date: string, today: string) {
  const to = eventChartEnd(date, today);
  return { from: isoLocalDateAfter(-29, new Date(to + 'T12:00:00')), to };
}

export function compareEventQc(history: readonly HistoryQcPointView[], event: EventMarkSource, today: string) {
  const { from, to } = eventPeriod(event.event_date, today);
  const rows = history.filter(p => !p.voided && p.date >= from && p.date <= to).sort(compareQcPointOrder);
  const split = eventSplitIndex(rows.map(p => ({ date: p.date, runId: p.run_id })), event);
  const groups = new Map<string, { key: string; level: number; lot: string; before: Observation[]; after: Observation[] }>();
  rows.forEach((point, index) => {
    const { level, lot } = point;
    const key = level + ':' + lot;
    let group = groups.get(key);
    if (!group) {
      group = { key, level, lot, before: [], after: [] };
      groups.set(key, group);
    }
    const row = observation(point, index < split);
    (row.before ? group.before : group.after).push(row);
  });
  return [...groups.values()].sort((a, b) => a.level - b.level).map(group => {
    const before = stats(group.before);
    const after = stats(group.after);
    const changed = new Set([...group.before, ...group.after].map(row => row.target.key).filter(Boolean)).size > 1;
    return {
      ...group, left: before, right: after, changed,
      deltaMean: before.mean === null || after.mean === null ? null : after.mean - before.mean,
      deltaZ: before.z === null || after.z === null || changed ? null : after.z - before.z,
    };
  });
}

// Chỉ lọc bảng chi tiết. Giữ từng cặp trước/sau liền nhau ở chế độ gần nhất.
export function eventQcRows(groups: ReturnType<typeof compareEventQc>, level: number | null, all: boolean) {
  const selected = groups.filter(g => level === null || g.level === level);
  if (!all) return selected.flatMap(g => [...g.before.slice(-1), ...g.after.slice(0, 1)]);
  const rows = selected.flatMap(g => [...g.before, ...g.after]);
  return rows.sort((a, b) => compareQcPointOrder(b.point, a.point) || a.point.level - b.point.level
    || a.point.lot.localeCompare(b.point.lot, 'vi'));
}
