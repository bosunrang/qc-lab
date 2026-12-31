import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout, seedOperationalTest } from './helpers.mjs';

test('Nhắc việc theo số dư, ngày bảo trì, biên bản và lần xuất đầu tiên', {timeout:120_000}, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const seed = await seedOperationalTest(page);
  await openPage(page, 'Kho vật tư & hoá chất');
  await page.evaluate(async ({instrumentId, testId}) => {
    const api = window.qcApi;
    const must = r => { if (!r.ok) throw Error(JSON.stringify(r.error)); return r.data; };
    const { today } = await api.getBusinessClock();
    const first = new Date(today.slice(0,7) + '-01T00:00:00Z');
    first.setUTCDate(0);
    const date = first.toISOString().slice(0,10);
    must(await api.addPoint({data:{testId, level:1, date, runId:date, val:5}}));
    const after = new Date(today + 'T00:00:00Z');
    after.setUTCDate(after.getUTCDate() + 9);
    const expiry = after.toISOString().slice(0,10);
    let { revision } = must(await api.getInventory());
    const save = async draft => must(await (draft.kind === 'item' ? api.saveInventoryAdmin : api.saveInventory)({
      requestId:'reminder-e2e-' + revision, revision:revision++, draft,
    }));
    const itemId = await save({kind:'item',id:'',name:'Pack 2124',category:'Điện giải',unit:'Hộp',
      sourceCode:'VT-01',active:true,trackLot:true,trackExpiry:true,decimals:0});
    for (const kind of ['in','out']) await save({kind,day:today,number:'',recipient:'',note:'',
      lines:[{itemId, lot:'112233', expiry, quantity:kind === 'in' ? '3' : '1'}]});
    must(await api.saveReminderOption({data:{kind:'maintenance', id:instrumentId, expectedValue:'', value:today}}));
  }, seed);
  await openPage(page,'Cài đặt & Kết nối');
  const operations = page.locator('.settings-operations');
  await operations.locator('#autoBackupEnabled').waitFor();
  await operations.locator('#lockMinutes').waitFor();
  for (const width of [1024, 1366, 1920]) {
    await resizeAndWaitForLayout(page, width, 900);
    const panels = await operations.locator('.panel').evaluateAll(list => list.map(panel => ({
      top:panel.offsetTop, height:panel.offsetHeight, overflow:panel.scrollWidth - panel.clientWidth,
    })));
    assert.equal(panels.length, 3);
    assert.ok(panels.every(p => p.top === panels[0].top && p.height === panels[0].height && p.overflow <= 1),
      'Ba bảng cài đặt nằm cùng hàng và vừa khung ở ' + width + 'px');
    const dateBox = await operations.locator('.settings-reminder-fields .datebox').boundingBox();
    assert.ok(dateBox && dateBox.width <= 180, 'Ô ngày bảo trì gọn cả nút lịch ở ' + width + 'px');
  }
  const panel = page.locator('section').filter({has: page.getByRole('heading',{name:'Nhắc việc trên Tổng quan'})}).last();
  await panel.locator('select').selectOption('minimum');
  const minimumBox = await panel.locator('#reminder-min').boundingBox();
  assert.ok(minimumBox && minimumBox.width <= 180, 'Ô tồn tối thiểu gọn như ô ngày bảo trì');
  assert.equal(await panel.locator('#reminder-target').inputValue(),'Tất cả mặt hàng');
  await panel.locator('#reminder-min').fill('2');
  await panel.getByText('Lưu mốc nhắc').click();
  await page.getByText('Đã lưu mốc nhắc việc.').waitFor();
  await panel.locator('#reminder-target').fill('Pack');
  await panel.getByText('Pack 2124',{exact:true}).click();
  await panel.getByText(/Đang dùng mốc chung 2 Hộp/).waitFor();
  await panel.getByLabel(/Tồn tối thiểu \(Hộp\)/).fill('4');
  await panel.getByText('Lưu mốc nhắc').click();
  await panel.getByText(/Bỏ mốc riêng để dùng mốc chung 2 Hộp/).waitFor();
  await panel.locator('select').selectOption('maintenance');
  assert.equal(await panel.locator('#reminder-target').inputValue(),'');
  await panel.locator('select').selectOption('minimum');
  assert.equal(await panel.locator('#reminder-target').inputValue(),'Tất cả mặt hàng');
  assert.equal(await panel.locator('#reminder-min').inputValue(),'2');
  // Mô phỏng phiên khác sửa mốc trong lúc đang mở bảng cài đặt.
  await page.evaluate(async () => {
    const api = window.qcApi;
    const target = (await api.getReminderOptions()).find(row => row.name === 'Tất cả mặt hàng');
    const result = await api.saveReminderOption({data:{kind:'minimum',id:target.id,expectedValue:'2',value:'1'}});
    if (!result.ok) throw Error(result.error.message);
  });
  await panel.locator('#reminder-min').fill('3');
  await panel.getByText('Lưu mốc nhắc').click();
  await panel.getByRole('alert').getByText('Tải lại').click();
  await panel.locator('#reminder-min:enabled').waitFor();
  assert.equal(await panel.locator('#reminder-min').inputValue(),'1');
  await openPage(page, 'Tổng quan');
  await page.locator('.dash-work').getByText('Dưới mức tồn tối thiểu').waitFor();
  await page.locator('.dash-bell').click();
  const drawer = page.getByRole('dialog', {name:'Công việc trong ca'});
  for (const text of ['Đến hạn hôm nay','Chưa ký xem xét','Còn 9 ngày','Đã xuất, chưa so sánh']) {
    await drawer.getByText(text,{exact:true}).waitFor();
  }
  await drawer.locator('.shift-item').filter({hasText:'Đã xuất, chưa so sánh'}).getByRole('link').click();
  await page.locator('.stock-lots').getByRole('button',{name:/Thẻ kho .*112233/}).waitFor();
  await openPage(page, 'Tổng quan');
  await page.locator('.dash-bell').click();
  await drawer.getByText('Xem biên bản').click();
  await page.locator('#report-review').waitFor();
  assert.deepEqual(errors, []);
});

test('Sigma đối chiếu hành động Westgard riêng của xét nghiệm, không ghi lại cấu hình', {timeout:120_000}, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const {testId} = await seedOperationalTest(page);
  await openPage(page,'Cấu hình chung');
  const before = await page.evaluate(async testId => {
    const api = window.qcApi;
    const must = r => { if (!r.ok) throw Error(JSON.stringify(r.error)); return r.data; };
    const {today} = await api.getBusinessClock();
    const period = (Number(today.slice(0,4))-1) + '-10';
    const assay = (await api.listTests()).find(t => t.id === testId);
    must(await api.saveTest({id:testId, data:{name:assay.name, instrumentId:assay.instrument_id,
      unit:assay.unit, teaRefKey:'qclab-glucose', operationalTeaSource:'clia'}}));
    must(await api.saveRuleAction(testId, '1-3s', 'inactive'));
    for (let i=1; i<=30; i++) {
      const date = period + '-' + String(i).padStart(2,'0');
      for (const level of [1,2]) {
        const val = (5 + (i%5 - 2)*.07) * (level === 1 ? 1 : 3);
        must(await api.addPoint({data:{testId, level, val, date, runId:date}}));
      }
    }
    const groups = await api.listSigmaCohorts(testId,period,[1,2]);
    must(await api.saveSigmaPeriod({testId, period, tea:8, teaSource:'clia', levels:groups.map(group => ({
      level:group.level, tea:8, biasEqa:.5, cvSource:'iqc-cohort', sourceLot:group.lot,
      refreshCohort:true, cohortReviewed:true, cohortFingerprint:group.fingerprint,
    }))}));
    return api.listRuleScopes(testId);
  }, testId);
  await openPage(page,'Six Sigma & Sai số');
  await page.locator('.sg-collapse-summary',{hasText:'Thiết kế QC'}).click();
  await page.getByText(/Chưa bật theo gợi ý · 1-3s/).waitFor();
  assert.deepEqual(await page.evaluate(id => window.qcApi.listRuleScopes(id), testId), before);
  assert.deepEqual(errors, []);
});
