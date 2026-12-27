// Dùng đúng ô của ma trận SOP. Hai cặp trục cùng tích điểm có thể khác mức.
import type { NceRiskMatrix } from '../../../shared/qc-api';
import { isOneOf, NCE_RISK_LEVELS, type NceRiskLevel, type NceValidation } from './types';

export function validateRiskMatrix(raw: unknown): NceValidation<NceRiskMatrix | null> {
  if (raw == null) return { ok: true, data: null };
  const matrix = typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const sopRef = typeof matrix.sopRef === 'string' ? matrix.sopRef.trim() : '';
  if (!sopRef || sopRef.length > 120) return { ok: false, code: 'matrix-sop', message: 'Ghi mã và phiên bản SOP của ma trận nguy cơ (tối đa 120 ký tự).' };
  const { levels } = matrix;
  if (!Array.isArray(levels) || levels.length !== 25 || !Array.from(levels).every(v => isOneOf(NCE_RISK_LEVELS, v))) {
    return { ok: false, code: 'matrix-incomplete', message: 'Chọn mức nguy cơ cho đủ 25 ô của ma trận SOP.' };
  }
  if (levels[24] === 'low') return { ok: false, code: 'matrix-maximum', message: 'Ô nguy cơ tối đa 5 × 5 không thể phân loại thấp.' };
  for (let i = 0; i < 25; i++) {
    const rank = NCE_RISK_LEVELS.indexOf(levels[i]);
    if ((i >= 5 && rank < NCE_RISK_LEVELS.indexOf(levels[i - 5])) || (i % 5 && rank < NCE_RISK_LEVELS.indexOf(levels[i - 1]))) {
      return { ok: false, code: 'matrix-order', message: `Ô ${Math.floor(i / 5) + 1} × ${i % 5 + 1} có phân loại giảm khi mức độ hoặc khả năng tăng. Kiểm tra lại ma trận SOP.` };
    }
  }
  return { ok: true, data: { sopRef, levels: [...levels] } };
}

export function matrixLevel(matrix: NceRiskMatrix | null | undefined, severity: number, probability: number): NceRiskLevel | '' {
  if (!matrix || ![severity, probability].every(n => Number.isInteger(n) && n >= 1 && n <= 5)) return '';
  const level = matrix.levels[(severity - 1) * 5 + probability - 1];
  return isOneOf(NCE_RISK_LEVELS, level) ? level : '';
}

export function riskClassificationProblem(matrix: NceRiskMatrix | null | undefined, severity: number, probability: number, level: string) {
  if (!level) return null;
  if (severity === 5 && probability === 5 && level === 'low') return 'Điểm tối đa 5 × 5 không thể phân loại thấp. Rà soát lại theo SOP.';
  const expected = matrixLevel(matrix, severity, probability);
  if (expected && level !== expected) return `Phân loại nguy cơ tại ô ${severity} × ${probability} không khớp ma trận ${matrix?.sopRef}. Rà soát lại theo SOP.`;
  return null;
}
