// Chạy từ thư mục gốc sau khi có app-dist. Tạo hồ sơ Electron tạm hoàn toàn riêng.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { entryCell, launchApp, openPage } from '../../../app/e2e/helpers.mjs';

const { app, page, errors, userDataDir } = await launchApp();
const account = (username, name, role) => ({ username, name, role, password: randomBytes(16).toString('hex') });
const lab = {
  admin: account('admin', 'Trần Minh An', 'admin'), tech: account('ktv', 'Lê Hải Linh', 'technician'),
  viewer: account('xem', 'Ngô Tuấn Anh', 'viewer'),
};
const report = { errors, checks: [], findings: [] };
const call = (method, ...args) => page.evaluate(([method, args]) => window.qcApi[method](...args), [method, args]);
function must(result, method) {
  assert.ok(result?.ok, method + ' ' + JSON.stringify(result?.error));
  return result.data;
}
const save = async (method, data) => must(await call(method, { data }), method);
async function setup() {
  await page.fill('#bootstrap-username', lab.admin.username);
  await page.fill('#bootstrap-name', lab.admin.name);
  await page.fill('#bootstrap-password', lab.admin.password);
  await page.getByRole('button', { name: 'Tạo tài khoản quản trị' }).click();
  await page.fill('#login-username', lab.admin.username);
  await page.fill('#login-password', lab.admin.password);
  await page.locator('#login-password').press('Enter');
  await page.getByRole('navigation', { name: 'Điều hướng chính' }).waitFor();
  assert.equal((await call('currentUser')).username, lab.admin.username);
  report.checks.push('Đăng nhập quản trị bằng Enter.');
  // Cùng cấu hình với setup của phong-xet-nghiem.mjs. Không chạy các bước LIS, kho và NCE.
  await save('saveLabProfile',{name:'PHÒNG XÉT NGHIỆM MÔ PHỎNG',dept:'Khoa Xét nghiệm',brandTitle:'QC Lab · Mẫu',brandSub:'Mô phỏng · Không dùng lâm sàng',logoText:'MP'});
  for (const u of [lab.tech,lab.viewer]) u.id = (await save('createUser',u)).id;
  const devices = [
    ['AU480-A','Sinh hoá','BIO',[
      ['Glucose','mmol/L',10,[5,0.2],[15,0.5]],['Creatinine','µmol/L',15,[85,2.5],[315,8]],
      ['Urea','mmol/L',10,[5.4,0.12],[18,0.42]],['ALT','U/L',20,[26,1.1],[125,4]],['AST','U/L',20,[30,1.2],[155,5]]]],
    ['EasyLyte-B','Điện giải','ION',[
      ['Sodium','mmol/L',4,[140,1.5],[158,1.7]],['Potassium','mmol/L',8,[3.7,0.15],[6.5,0.12]],
      ['Chloride','mmol/L',5,[102,1.3],[117,1.5]]]]
  ];
  lab.tests = [];
  for(const [instrumentName,section,prefix,assays] of devices) {
    const instrumentId = (await save('saveInstrument',{name:instrumentName,section,serial:'SIM-'+prefix})).id;
    const lots = [];
    for (const level of [1,2]) {
      const lotNo = prefix+'-2611-L'+level;
      const row = await save('saveLot',{lotNo,level,opened:'2026-11-01',exp:'2027-06-30'});
      lots.push({id:row.id,lotNo});
    }
    const group = await save('saveLotGroup',{name:prefix+'-2611',lotIds:lots.map(x=>x.id)});
    const testIds = [];
    for(const [name,unit,tea,...limits] of assays) {
      const teaRefKey = 'qclab-'+name.toLowerCase();
      await save('saveTeaRef',{analyteId:teaRefKey,name,unit,labValue:tea,labSource:'regulation',reference:'Quy định mô phỏng '+prefix,
        reason:'Chỉ dùng kiểm thử phần mềm, số liệu giả lập',effectiveDate:'2026-01-01',approvedDate:'2026-01-01',
        nextReviewDate:'2027-01-01',preparedBy:lab.tech.name,approvedBy:lab.admin.name});
      const testId = (await save('saveTest',{instrumentId,name,unit,decimalPlaces:2,teaRefKey,teaSource:'lab',operationalTeaSource:'lab',tea})).id;
      testIds.push(testId);
      for (const level of [1,2]) {
        const [mean,sd] = limits[level-1];
        must(await call('saveTestLevel',{testId,data:{level,mean,sd,qcLotId:lots[level-1].id}}),'saveTestLevel '+name);
      }
      lab.tests.push({testId,instrumentId,instrumentName,name,unit,tea,limits,groupId:group.id,lot1:lots[0].lotNo,lot2:lots[1].lotNo});
    }
    await save('savePanel',{name:section,instrumentId,testIds});
  }

  const panels = await call('listPanels');
  const levels = await Promise.all(lab.tests.map(t => call('listTestLevels', t.testId)));
  report.setup = { machines: (await call('listInstruments')).map(m => m.name),
    panels: panels.map(p => ({ name: p.name, count: p.testIds.length })),
    assays: (await call('listTests')).map(t => t.name), targets: levels.flat().filter(l => l.qc_lot_id).length };
  assert.deepEqual([report.setup.machines.length, report.setup.assays.length, report.setup.targets], [2, 8, 16]);
  report.checks.push('Đã cấu hình hai máy, tám xét nghiệm và 16 bộ Mean/SD gắn lô.');
}
const field = (name, key) => page.locator('.target-row', { hasText: name }).locator('[data-target-field="' + key + '"]');
async function openTargets() {
  await openPage(page, 'Cấu hình chung');
  await page.getByRole('navigation', { name: 'Danh mục cấu hình' }).getByRole('button', { name: /^Mean\/SD/ }).click();
  const panel = (await call('listPanels')).find(p => p.name === 'Điện giải');
  await page.locator('#target-panel').selectOption(panel.id);
  await page.locator('#target-lot-group').selectOption({ label: 'ION-2611' });
  await page.getByRole('group', { name: 'Chọn mức QC' }).getByRole('button', { name: 'Mức 1' }).click();
  await page.locator('.target-summary').getByText('3/3 đã gán').waitFor();
}
async function targetText() {
  const values = {};
  for (const key of ['mean','low','high','sd']) values[key] = await field('Potassium', key).inputValue();
  return values;
}
async function saveTargets(checkEmpty) {
  await page.getByRole('button', { name: 'Lưu Mean/SD mức này' }).click();
  const password = page.locator('#reauth-password');
  await password.waitFor();
  if (checkEmpty) {
    await password.press('Enter');
    report.emptyPassword = await page.locator('#reauth-password-error').innerText();
    const sodium = lab.tests.find(t => t.name === 'Sodium');
    assert.equal((await call('listTestLevels', sodium.testId)).find(l => l.level === 1).mean, 140);
  }
  await password.fill(lab.admin.password);
  await password.press('Enter');
  await password.waitFor({ state: 'hidden' });
  await page.getByText('Đã lưu Mean/SD mức 1 cho 1 xét nghiệm.', { exact: true }).waitFor();
}
async function openEntry() {
  await openPage(page, 'Nhập QC & Biểu đồ');
  await page.getByRole('searchbox', { name: 'Tìm xét nghiệm hoặc máy trong danh mục' }).fill('potassium');
  await page.locator('.tn-config').getByText('Potassium', { exact: true }).click();
  await page.locator('.qc-sheet-title strong', { hasText: 'Potassium' }).waitFor();
  await page.locator('.qc-sheet .qc-level-head').nth(1).waitFor();
}
async function enter(date, level, text) {
  const input = entryCell(page, date, level);
  const previous = await page.locator('.qc-sheet .qc-value-cell').count();
  await input.fill(text);
  await input.blur();
  await page.waitForFunction(n => document.querySelectorAll('.qc-sheet .qc-value-cell').length === n + 1, previous);
}
async function setActive(id, active) {
  const machine = (await call('listInstruments')).find(m => m.id === id);
  must(await call('saveInstrument', { id, expectedVersion: machine.edit_version, data: {
    name: machine.name, serial: machine.serial, section: machine.section, active,
  } }), 'saveInstrument');
}
async function westgard(assay) {
  await openPage(page, 'Phân tích Westgard');
  await page.getByLabel('Máy xét nghiệm', { exact:true }).selectOption(assay.instrumentId);
  const test = page.locator('#wgTestSelect');
  await test.fill('Potassium');
  await page.getByRole('listbox').getByRole('option', { name: /Potassium/ }).click();
  await page.locator('.wg-export-actions button:enabled').first().waitFor();
  const result = [];
  for (const level of [1, 2]) {
    await page.getByRole('group', {name:'Lọc điểm QC mức ' + level, exact:true}).getByRole('button', {name:/Tất cả/}).click();
    const rows = page.locator('.wg-table').nth(level - 1).locator('tbody tr');
    result.push(await rows.evaluateAll(rows => rows.map(row => {
      const cells = [...row.cells].map(c => c.innerText);
      return { date: cells[1].split('\n')[0], val: cells[2], z: cells[3], verdict: cells[4], rules: cells[5] };
    })));
  }
  return result;
}
try {
  page.setDefaultTimeout(12000);
  await setup();
  const assay = lab.tests.find(t => t.name === 'Potassium');
  const { testId, instrumentId } = assay;
  const date = (await call('getBusinessClock')).today;
  const prior = n => new Date(Date.parse(date) - 86400000 * n).toISOString().slice(0,10);
  report.date = date;
  await openTargets();
  report.target = await targetText();
  assert.deepEqual(report.target, {mean:'3.70',low:'3.40',high:'4.00',sd:'0.15'});
  report.checks.push('Bảng Mean/SD hiển thị Potassium mức 1 đúng 3.70, 3.40, 4.00 và 0.15.');
  await field('Sodium', 'mean').fill('140.20');
  await saveTargets(true);
  const sodium = lab.tests.find(t => t.name === 'Sodium');
  report.savedMean = (await call('listTestLevels', sodium.testId)).find(l => l.level === 1).mean;
  assert.equal(report.savedMean, 140.2);
  assert.deepEqual(await targetText(), report.target);
  report.checks.push('Enter khi để trống mật khẩu không ghi dữ liệu. Enter với mật khẩu đúng chỉ đổi Sodium và giữ nguyên dải Potassium.');
  await openEntry();
  report.tooltip = await page.locator('.qc-sheet .qc-level-head').first().getAttribute('data-qc-tooltip');
  assert.match(report.tooltip, /3\.70.*0\.1500.*3\.40.*4\.00/);
  await enter(prior(3), 1, '3.40');
  await entryCell(page, prior(3), 2).fill('6.60');
  await setActive(instrumentId, false);
  await page.getByRole('status').filter({ hasText: 'đã ngừng hoạt động' }).waitFor();
  const blocked = await call('addPoint', {data:{testId, level:2, date:prior(3), val:6.60}});
  report.stopped = { refused:blocked.error?.code, inputs:await page.locator('.qc-sheet .qc-inline-input').count(),
    extraRuns:await page.locator('.qc-sheet .qc-add-run-btn').count(),
    visible:await page.locator('.qc-sheet .qc-value-cell').allInnerTexts(), pendingLevelSaved:(await call('queryPoints', testId, 2)).length };
  assert.deepEqual(report.stopped, {refused:'instrument-inactive',inputs:0,extraRuns:0,visible:['3.40'],pendingLevelSaved:0});
  await setActive(instrumentId, true);
  assert.equal(await entryCell(page, prior(3), 2).inputValue(), '');
  await enter(prior(3), 2, '6.50');
  report.checks.push('Dừng máy khi đang nhập mức 2 giữ điểm mức 1, ẩn ô nhập và nút Thêm, chặn ghi lùi ngày. Bật lại cho nhập mới.');
  await enter(prior(2), 1, '4.00');
  await enter(prior(2), 2, '6.50');
  await enter(prior(1), 1, '3.70');
  await enter(prior(1), 2, '6.50');
  const charts = page.locator('[data-entry-section="charts"] .lj-mini');
  await charts.nth(1).locator('[aria-label*="3 điểm QC"]').waitFor();
  report.charts = await charts.evaluateAll(rows=>rows.map(r => ({
    chart:r.querySelector('canvas').getAttribute('aria-label'), count:r.querySelector('.lj-point-count').innerText,
    values:[...r.querySelectorAll('.lj-qc-stat .v')].map(c=>c.innerText),
  })));
  assert.deepEqual(report.charts.map(c=>[c.count,c.values[0],c.values[3]]),[['3 điểm','3.70','3.70'],['3 điểm','6.50','6.50']]);
  report.westgard = await westgard(assay);
  assert.deepEqual(report.westgard[0].map(r=>r.val),['3.70','4.00','3.40']);
  assert.deepEqual(report.westgard[1].map(r=>r.val),['6.50','6.50','6.50']);
  assert.ok(report.westgard.flat().every(r=>r.verdict==='Đạt'));
  report.checks.push('Nhập 6 điểm bằng biểu mẫu. Biểu đồ hiển thị đủ 3 điểm mỗi mức, Westgard xác nhận đúng hai biên ±2 SD và điểm tại Mean.');
  // Đối chứng cách nhập dải bằng hai giới hạn trên cùng xét nghiệm.
  await openTargets();
  await field('Potassium', 'low').fill('3.39');
  await field('Potassium', 'low').fill('3.40');
  report.limits = {display:await targetText()};
  await saveTargets(false);
  const target = (await call('listTestLevels', testId)).find(l=>l.level===1);
  report.limits.stored = {mean:target.mean,sd:target.sd,low:target.low,high:target.high};
  await openEntry();
  await enter(date,1,'3.40');
  await enter(date,2,'6.50');
  report.limits.westgard = (await westgard(assay))[0];
  report.limits.points = (await call('analyzeLevel', testId, 1)).points.map(p => ({
    date:p.date, val:p.val, mean:p.targetMean, sd:p.targetSd, z:p.z, verdict:p.verdict, rules:p.rules,
  }));
  const current = report.limits.points.find(p=>p.date===date);
  if (current.verdict !== 'ok') report.findings.push('Sau khi nhập dải bằng hai giới hạn, cùng giá trị 3.40 tại biên −2 SD chuyển từ Đạt sang ' + report.limits.westgard[0].verdict + '.');
  else report.checks.push('Nhập dải từ hai giới hạn vẫn cho cùng kết luận Westgard tại biên dưới.');
  // Dùng nút Thêm để kiểm tra cảnh báo sai có tích luỹ thành lần bị loại hay không.
  await openEntry();
  const today = page.locator('.qc-sheet tr.today .qc-run-cell');
  for (const [level, text] of [[1,'3.40'],[2,'6.50']]) {
    const add = today.nth(level-1).locator('.qc-add-run-btn');
    if (await add.count()) {
      await add.press('Enter');
    }
    await enter(date,level,text);
  }
  const latest = await westgard(assay);
  const queue = (await call('listNceQueue')).filter(r => r.test_id === testId);
  report.repeat = {
    westgard:latest.map(rows=>rows.slice(0,2)),
    queue:queue.map(r=>({date:r.date,runId:r.run_id,levels:r.rejected_levels.map(p=>({level:p.level,rules:p.rules}))})),
    sigma:(await call('listSigmaCohorts',testId,date.slice(0,7),[1,2])).map(c=>({level:c.level,status:c.status,unresolved:c.outOfControl.unresolved})),
  };
  if (queue.length) report.findings.push('Lặp lại 3.40 kèm mức 2 bằng 6.50 gây loại cả lần chạy, đẩy vào hàng chờ NCE.');
  assert.deepEqual(report.limits.stored, { mean: 3.70, sd: 0.15, low: 3.40, high: 4.00 });
  assert.equal(current.z, -2);
  assert.deepEqual(report.findings, []);
  assert.ok(report.repeat.westgard.flat().every(r => r.verdict === 'Đạt'));
  assert.equal(report.repeat.sigma.length, 2);
  assert.ok(report.repeat.sigma.every(r => r.unresolved === 0));
  report.checks.push('Hai lần nhập đúng biên đều đạt, không có việc khắc phục hoặc điểm chưa xử lý trong Sigma.');
  report.reproduce = [
    'Mở hồ sơ tạm có Potassium mức 1 Mean 3.70 và SD 0.15, mức 2 Mean 6.50 và SD 0.12.',
    'Nhập 3.40, 4.00, 3.70 ở mức 1 trong ba ngày trước. Mức 2 đều bằng 6.50.',
    'Tại Cấu hình chung, Mean/SD, sửa giới hạn dưới mức 1 thành 3.39 rồi nhập lại 3.40, giữ giới hạn trên 4.00. Lưu và xác thực bằng Enter.',
    'Ở ngày hiện tại, nhập 3.40 và 6.50. Kiểm tra Westgard rồi nhấn Thêm để nhập lại đúng hai mức này, đối chiếu hàng chờ NCE và Sigma.',
  ];
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(report,null,2));
} catch (error) {
  console.error(error);
  console.log((await page.locator('main').innerText()).slice(-1700));
  console.log(JSON.stringify(report,null,2));
  process.exitCode=1;
} finally {
  await app.close();
}
if (!process.exitCode) {
  const out = path.join(userDataDir, 'nhap-va-cau-hinh.json');
  writeFileSync(out, JSON.stringify(report,null,2)+'\n');
  console.log(out);
}

