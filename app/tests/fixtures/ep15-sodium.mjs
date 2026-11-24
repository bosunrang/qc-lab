// Số liệu mô phỏng để đối chiếu ANOVA, UVL và Bias trong hồ sơ Natri hai mức.
export const sodiumPlan = {
  scope: 'Xác minh Natri trên Máy điện giải thử nghiệm', specimen: 'Huyết thanh', principle: 'ISE gián tiếp',
  reagent: 'Điện giải thử nghiệm', reagentLot: 'REAG-01', calibration: 'CAL-01 · Kiểm tra theo SOP',
  ifu: 'IFU mô phỏng v1, mục độ chụm', sop: 'SOP-EP15 mô phỏng v1', plannedDate: '2025-06-01', statisticalException: false,
  levels: [139.5, 151.4].map((target, index) => ({
    material: 'Vật liệu chuẩn mô phỏng', lot: 'LOT-NA-' + (index + 1), supplier: 'Đơn vị mô phỏng', sampleCode: 'NA-' + (index + 1),
    claimKind: index ? 'cv' : 'sd', repeatClaim: index ? '0,6' : '0,7', labClaim: index ? '1,3' : '1,5',
    precisionSource: 'IFU mô phỏng v1, bảng 1', target: String(target), targetSource: 'Chứng chỉ mô phỏng ' + (index + 1),
    uncertaintyKind: index ? 'expanded' : 'standard', uncertainty: index ? '0,4' : '0,2', coverage: index ? '2' : '',
    biasKind: index ? 'percent' : 'absolute', biasLimit: index ? '2' : '3', biasSource: 'SOP mô phỏng v1, phụ lục A',
  })),
};
export const sodiumRuns = Array.from({ length: 5 }, (_, index) => ({
  date: '2025-06-0' + (index + 1), qc: 'pass', note: 'QC mô phỏng đạt',
  values: [138 + index, 150 + index].map((center) => [-1, -0.5, 0, 0.5, 1].map((offset) => String(center + offset))),
}));

export function sodiumWorkbookRows(runs = sodiumRuns, unit = 'mmol/L') {
  return runs.flatMap((run, index) => run.values.flatMap((level, i) => level.map((value, col) =>
    [run.date, index + 1, i + 1, sodiumPlan.levels[i].sampleCode, col + 1, value, unit, 'Đạt', run.note])));
}
