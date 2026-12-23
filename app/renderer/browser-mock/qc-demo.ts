import { TEA_CATALOG } from '../../main/domain/tea-catalog';
import type { IpcResult, QcApi } from '../../shared/qc-api';

// Các dải giả lập chỉ để minh hoạ giao diện, không dùng cho vận hành.
type Assay = [key: string, unit: string, decimals: number, sd: number, ...means: number[]];
const gases: Assay[] = [
  ['blood-gas-ph', '', 3, 0.012, 7.15, 7.4, 7.58],
  ['blood-gas-pco2', 'mmHg', 1, 1.5, 25, 41, 65],
  ['blood-gas-po2', 'mmHg', 1, 3, 55, 98, 145],
];
const devices: { name: string; section: string; assays: Assay[] }[] = [
  { name: 'AU480', section: 'Sinh hoá', assays: [
    ['alt', 'U/L', 1, 2, 24, 62, 128],
    ['ast', 'U/L', 1, 1.8, 26, 54, 115],
    ['bilirubin-direct', 'mg/dL', 2, 0.03, 0.25, 0.8, 1.6],
    ['bilirubin-total', 'mg/dL', 2, 0.05, 0.8, 2.3, 4.1],
    ['cholesterol-total', 'mg/dL', 1, 4, 132, 196, 264],
    ['creatinine', 'mg/dL', 2, 0.04, 0.9, 2.4, 5.1],
    ['glucose', 'mg/dL', 1, 2.5, 78, 147, 265],
    ['hdl-c', 'mg/dL', 1, 1.4, 33, 52, 76],
    ['iron', 'ug/dL', 1, 3.4, 61, 115, 181],
    ['ldl-c', 'mg/dL', 1, 3, 75, 123, 185],
    ['triglycerides', 'mg/dL', 1, 4, 88, 158, 278],
    ['urea', 'mg/dL', 1, 1.2, 24, 55, 97],
    ['uric-acid', 'mg/dL', 2, 0.15, 3.7, 6.4, 9.2],
    ['ggt', 'U/L', 1, 2.1, 22, 65, 132],
  ] },
  { name: 'EasyBlood Gas 1', section: 'Khí máu', assays: gases },
  { name: 'EasyBlood Gas 2', section: 'Khí máu', assays: gases },
  { name: 'EasyLyte Expand', section: 'Sinh hoá', assays: [
    ['sodium', 'mmol/L', 1, 1.2, 140, 156],
    ['potassium', 'mmol/L', 2, 0.08, 3.8, 5.8],
    ['chloride', 'mmol/L', 1, 1, 101, 118],
  ] },
];

function unwrap<T>(result: IpcResult<T>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.data;
}

// Tạo số đo có thể tái hiện. Trạng thái và kết luận do chính ứng dụng tính.
function deviation(machine: number, test: number, level: number, age: number) {
  if (age === 0) {
    if (machine === 0 && test === 0 && level === 2) return 3.42;
    if (machine === 0 && test === 6 && level === 1) return -2.34;
    if (machine === 1 && test === 1 && level === 3) return 2.32;
  }
  if (machine === 0 && age > 1 && level === 2 && test === age % 14) {
    if (age % 5 === 0) return -3.26;
    if (age % 3 === 0) return 2.28;
  }
  const phase = machine * 13 + test * 7 + level * 17;
  return Math.sin(phase + age * 2.3) + 0.65 * Math.cos(phase * 1.7 - age * 1.4);
}

/** Chỉ khởi tạo trên cơ sở dữ liệu rỗng trong bộ nhớ của một thẻ xem thử. */
export async function seedQcDemo(api: QcApi, progress: (name: string) => void) {
  if (await api.hasAnyUsers()) throw new Error('Cần phiên mẫu trống.');
  const account = { username: 'demo', password: crypto.randomUUID() };
  unwrap(await api.bootstrapAdmin({ data: { ...account, name: 'Dữ liệu mẫu' } }));
  unwrap(await api.login({ data: account }));
  unwrap(await api.saveLabProfile({ data: {
    name: 'DỮ LIỆU MẪU', dept: 'Không dùng cho vận hành', brandTitle: 'QC Lab · Mẫu', brandSub: 'Phiên tạm thời',
  } }));
  const { today } = await api.getBusinessClock();
  const dateAt = (offset: number) => {
    const date = new Date(today + 'T12:00:00Z');
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  };
  const total = devices.reduce((sum, device) => sum + device.assays.length, 0);
  let completed = 0;
  for (const [machine, { name, section, assays }] of devices.entries()) {
    const { id: instrumentId } = unwrap(await api.saveInstrument({ data: { name, section } }));
    const lotIds: string[] = [];
    for (let level = 1; level <= assays[0].length - 4; level++) {
      const lot = unwrap(await api.saveLot({ data: {
        lotNo: 'DEMO-' + (machine + 1) + '-' + level, level, opened: dateAt(-35),
        exp: dateAt(machine === 3 && level === 1 ? 5 : 90),
      } }));
      lotIds.push(lot.id);
    }
    unwrap(await api.saveLotGroup({ data: { name: 'Mẫu · ' + name, lotIds } }));
    const testIds: string[] = [];
    for (const [key, unit, decimalPlaces, sd, ...means] of assays) {
      const ref = TEA_CATALOG.find(item => item.id === 'qclab-' + key);
      if (!ref) throw new Error('Thiếu xét nghiệm ' + key);
      const { id: testId } = unwrap(await api.saveTest({ data: {
        instrumentId, section, name: ref.name, teaRefKey: ref.id, unit, decimalPlaces,
      } }));
      testIds.push(testId);
      for (const [index, mean] of means.entries()) {
        unwrap(await api.saveTestLevel({ testId, data: { level: index + 1, mean, sd, qcLotId: lotIds[index] } }));
      }
    }
    unwrap(await api.savePanel({ data: { instrumentId, name: 'QC · ' + name, testIds } }));
    for (const [test, [, , decimalPlaces, sd, ...means]] of assays.entries()) {
      progress(name + ' · Xét nghiệm ' + (++completed) + '/' + total);
      await new Promise(resolve => setTimeout(resolve, 0));
      const testId = testIds[test];
      for (let age = 29; age >= 0; age--) {
        const date = dateAt(-age);
        for (const [index, mean] of means.entries()) {
          // Để lại một mức chưa chạy hôm nay trên máy khí máu thứ hai.
          if (!age && machine === 2 && test === 2 && index === 2) continue;
          const level = index + 1;
          const val = Number((mean + sd * deviation(machine, test, level, age)).toFixed(decimalPlaces));
          unwrap(await api.addPoint({ data: { testId, level, date, val, runId: date + '-1', note: 'Dữ liệu mẫu' } }));
        }
      }
    }
  }
}
