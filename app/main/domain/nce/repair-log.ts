import type { NceInstrumentReview, NceRepairLog } from '../../../shared/qc-api';
import { cleanDate } from './format';

// Điểm QC chỉ có ngày đo. Giờ nhập không thay thế giờ đo trong nhật ký máy.
export function verifyRepairLog(raw: unknown, checks: NceInstrumentReview['checks'], detected: string, now: string): NceRepairLog | null {
  const log = raw as Partial<NceRepairLog> | undefined;
  const stamp = log?.completed_at;
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (typeof stamp !== 'string' || stamp.length !== 16 || stamp[10] !== 'T' || !time.test(stamp.slice(11))
    || !cleanDate(stamp.slice(0, 10)) || stamp.slice(0, 10) < detected || stamp > now || !Array.isArray(log?.runs)) return null;
  const runs: NceRepairLog['runs'] = [];
  for (const check of checks) {
    if (!check.run || check.run.date < stamp.slice(0, 10)) return null;
    if (check.run.date !== stamp.slice(0, 10)) continue;
    const at = log.runs.find(item => item?.test_id === check.test_id)?.time;
    if (typeof at !== 'string' || !time.test(at) || at <= stamp.slice(11) || check.run.date + 'T' + at > now) return null;
    runs.push({ test_id: check.test_id, time: at });
  }
  return { completed_at: stamp, runs };
}

export function localMinute() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
