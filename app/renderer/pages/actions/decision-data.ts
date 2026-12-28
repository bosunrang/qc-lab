import type { NceDecisionRow, NceTechnicalAssessmentInput } from '../../../shared/qc-api';

/** Chỉ đọc đối tượng đã lưu; JSON rỗng, lỗi hoặc khác dạng không làm vỡ hồ sơ. */
export function decisionPayload<T extends object>(row: Pick<NceDecisionRow, 'payload_json'>): Partial<T> {
  try {
    const value: unknown = JSON.parse(row.payload_json || '{}');
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Partial<T> : {};
  } catch { return {}; }
}

export interface TechnicalPayload extends NceTechnicalAssessmentInput {
  newLotContext?: string;
  stableBiasCount?: number;
  incidentBiasCount?: number;
  deltaSeCrit: number | null; deltaReCrit: number | null; seObs: number | null; reObs: number | null;
  technicalSignal: 'below_threshold' | 'exceeds_threshold' | 'not_calculated';
}
