import type { MethodLevelPlan, MethodPlan, MethodRun } from '../../shared/qc-api';
import { blankEp15Plan, EP15_LEVELS, EP15_REPS, EP15_RUNS, parseEp15Number } from './ep15';
import { cleanText } from './text-utils';

export class Ep15InputError extends Error {}
export const EP15_EVIDENCE_MAX = 512 * 1024;

export function ep15Object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export const ep15Text = (value: unknown, max = 500) => typeof value === 'string' ? cleanText(value, max).trim() : '';

export function isEp15Date(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1900-01-01') return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseEp15Plan(input: unknown, freeze: boolean): MethodPlan {
  const object = ep15Object(input);
  const rawLevels: unknown[] = Array.isArray(object.levels) ? object.levels : [];
  if (rawLevels.length !== 2) throw new Ep15InputError('Hồ sơ cần đúng hai mức vật liệu.');
  const defaults = blankEp15Plan();
  const planFields = {
    scope: ep15Text(object.scope), specimen: ep15Text(object.specimen), principle: ep15Text(object.principle),
    reagent: ep15Text(object.reagent), reagentLot: ep15Text(object.reagentLot), calibration: ep15Text(object.calibration),
    ifu: ep15Text(object.ifu), sop: ep15Text(object.sop), plannedDate: ep15Text(object.plannedDate, 10),
  };
  if (planFields.plannedDate && !isEp15Date(planFields.plannedDate)) throw new Ep15InputError('Ngày dự kiến không hợp lệ.');
  if (freeze && Object.values(planFields).some((value) => !value)) {
    throw new Ep15InputError('Điền đủ thông tin phương pháp, ngày dự kiến, tài liệu nhà sản xuất và SOP có phiên bản.');
  }
  const levels = EP15_LEVELS.map((index): MethodLevelPlan => {
    const raw = ep15Object(rawLevels[index]);
    const level: MethodLevelPlan = {
      ...defaults.levels[index],
      material: ep15Text(raw.material), lot: ep15Text(raw.lot), supplier: ep15Text(raw.supplier),
      sampleCode: ep15Text(raw.sampleCode, 80),
      repeatClaim: ep15Text(raw.repeatClaim, 24), labClaim: ep15Text(raw.labClaim, 24),
      precisionSource: ep15Text(raw.precisionSource), target: ep15Text(raw.target, 24),
      targetSource: ep15Text(raw.targetSource), uncertainty: ep15Text(raw.uncertainty, 24),
      coverage: ep15Text(raw.coverage, 24), biasLimit: ep15Text(raw.biasLimit, 24), biasSource: ep15Text(raw.biasSource),
      claimKind: raw.claimKind === 'cv' ? 'cv' : 'sd',
      uncertaintyKind: raw.uncertaintyKind === 'expanded' || raw.uncertaintyKind === 'unsupported' ? raw.uncertaintyKind : 'standard',
      biasKind: raw.biasKind === 'percent' ? 'percent' : 'absolute',
    };
    if (level.uncertaintyKind !== 'expanded') level.coverage = '';
    if (level.uncertaintyKind === 'unsupported') level.uncertainty = '';
    if (!freeze) return level;
    const { material, lot, supplier, sampleCode, precisionSource, targetSource, biasSource } = level;
    const prefix = 'Mức ' + (index + 1) + ' · ';
    if ([material, lot, supplier, sampleCode, precisionSource, targetSource, biasSource].some((value) => !value)) {
      throw new Ep15InputError(prefix + 'điền đủ thông tin vật liệu và nguồn của từng tiêu chí.');
    }
    const [repeat, lab, target, limit] = [level.repeatClaim, level.labClaim, level.target, level.biasLimit].map(parseEp15Number);
    if (![repeat, lab, target, limit].every((n) => n >= 1e-9 && n <= 1e6) || lab < repeat) {
      throw new Ep15InputError(prefix + 'điền số dương hợp lệ. Tuyên bố độ chụm trong phòng phải ≥ lặp lại.');
    }
    const uncertainty = parseEp15Number(level.uncertainty);
    const coverage = parseEp15Number(level.coverage);
    if (level.uncertaintyKind !== 'unsupported' && !(uncertainty > 0 && uncertainty <= 1e6)) {
      throw new Ep15InputError(prefix + 'điền bất định từ chứng chỉ của vật liệu chuẩn hoặc chọn trường hợp chưa hỗ trợ.');
    }
    if (level.uncertaintyKind === 'expanded' && !(coverage >= 1 && coverage <= 10)) {
      throw new Ep15InputError(prefix + 'hệ số phủ k phải trong khoảng 1–10.');
    }
    return level;
  }) as MethodPlan['levels'];
  if (freeze && (levels[0].sampleCode.toLowerCase() === levels[1].sampleCode.toLowerCase() ||
    parseEp15Number(levels[0].target) === parseEp15Number(levels[1].target))) {
    throw new Ep15InputError('Hai mức phải có mã mẫu và nồng độ ấn định khác nhau.');
  }
  return { ...planFields, statisticalException: object.statisticalException === true,
    approvePlan: object.approvePlan === true, independentReviewer: object.independentReviewer === true, levels };
}

export function parseEp15Runs(input: unknown): MethodRun[] {
  if (!Array.isArray(input) || input.length !== EP15_RUNS) throw new Ep15InputError('Hồ sơ cần đúng 5 phiên.');
  const dates = new Set<string>();
  return input.map((raw, index) => {
    const item = ep15Object(raw);
    const date = ep15Text(item.date);
    const qc = item.qc;
    const note = ep15Text(item.note);
    const prefix = 'Phiên ' + (index + 1) + ' · ';
    if (date && (!isEp15Date(date) || dates.has(date))) throw new Ep15InputError(prefix + 'ngày sai hoặc trùng phiên khác.');
    if (qc !== '' && qc !== 'pass' && qc !== 'fail') throw new Ep15InputError(prefix + 'trạng thái QC không hợp lệ.');
    if (qc === 'fail' && !note) throw new Ep15InputError(prefix + 'ghi giải trình cho phiên QC không đạt.');
    if (date) dates.add(date);
    const values = item.values;
    if (!Array.isArray(values) || values.length !== 2) throw new Ep15InputError(prefix + 'thiếu hai mức vật liệu.');
    const parsed = EP15_LEVELS.map((level) => {
      const cells = values[level];
      if (!Array.isArray(cells) || cells.length !== EP15_REPS) throw new Ep15InputError(prefix + 'cần 5 lần lặp mỗi mức.');
      return cells.map((value: unknown, col: number) => {
        if (typeof value !== 'string') throw new Ep15InputError(prefix + 'số đo sai định dạng.');
        const cell = value.trim();
        const number = parseEp15Number(cell);
        if (cell && (cell.length > 24 || !(number >= 1e-9 && number <= 1e6))) {
          throw new Ep15InputError(prefix + 'số đo mức ' + (level + 1) + ', lần ' + (col + 1) + ' không hợp lệ.');
        }
        return cell;
      });
    }) as MethodRun['values'];
    if (!date && (qc || parsed.some((level) => level.some(Boolean)))) {
      throw new Ep15InputError(prefix + 'nhập ngày chạy trước khi lưu kết quả hoặc QC.');
    }
    return { date, qc, note, values: parsed };
  });
}
