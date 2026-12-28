// Kiểm tra lựa chọn bằng chứng trên Electron bằng hồ sơ và máy tạm.
import assert from 'node:assert/strict';
import test from 'node:test';
import { launchApp, bootstrapAndLogin, seedOperationalTest, openPage, todayIn } from './helpers.mjs';

async function setup(t, pairs) {
  const { app, page, errors } = await launchApp();
  t.after(async () => { await app.close(); });
  await bootstrapAndLogin(page);
  const f = await seedOperationalTest(page);
  const date = await todayIn(page);
  await page.evaluate(async ({ pairs, date, testId }) => {
    for (const [i, pair] of pairs.entries()) for (const [j, val] of pair.entries()) {
      const result = await window.qcApi.addPoint({ data: { testId, level: j + 1, date, runId: String(i + 1), val } });
      if (!result.ok) throw Error(result.error.message);
    }
  }, { pairs, date, testId: f.testId });
  await openPage(page, 'Khắc phục sự cố');
  return { ...f, page, errors };
}

test('NCE · lựa chọn nhóm QC xác minh khi 2-2s chỉ có một điểm ở mỗi mức', { timeout: 90000 }, async t => {
  const { page, errors } = await setup(t, [[5, 15], [5.5, 16.25], [4.9, 15], [5.1, 15]]);
  await page.getByRole('button', { name: /Lần chạy QC/ }).click();
  await page.locator('.nce-queue-item').getByRole('button', { name: 'Lập hồ sơ' }).click();
  const modal = page.getByRole('dialog', { name: 'Lập hồ sơ NCE', exact: true });
  await modal.locator('#nceCorrection').fill('Đã giữ kết quả và kiểm tra máy');
  await modal.locator('input[name="nceHold"]').first().check();
  await modal.getByRole('button', { name: 'Lập hồ sơ', exact: true }).click();
  const steps = page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' });
  await steps.getByRole('button', { name: /Xác minh kỹ thuật/ }).click();
  await page.getByRole('button', { name: 'Ghi đánh giá', exact: true }).click();
  const bias = await page.locator('#techIncidentBias').inputValue();
  assert.equal(await page.locator('#techStableBias').inputValue(), '');
  assert.equal(await page.locator('#techStableBias').getAttribute('placeholder'), 'Tạm tính 0% · 1/20');
  const field = page.locator('#techStableBias').locator('..');
  assert.equal(await field.locator('.nce-field-assist').count(), 0);
  const sop = field.getByRole('button', { name: 'Đánh giá lô mới theo SOP' });
  const inputBox = await page.locator('#techStableBias').boundingBox(), sopBox = await sop.boundingBox();
  assert.ok(sopBox.y >= inputBox.y && sopBox.y + sopBox.height <= inputBox.y + inputBox.height);
  assert.ok(sopBox.x > inputBox.x && sopBox.x + sopBox.width <= inputBox.x + inputBox.width);
  await page.locator('#techStableBias').fill('0');
  assert.equal(await page.locator('#techBiasSource').getAttribute('aria-required'), 'true');
  await sop.press('Enter');
  await page.locator('#techMetricReason:focus').waitFor();
  assert.equal(await page.locator('#techMode').inputValue(), 'new_lot');
  await page.locator('#techMode').selectOption('calculated');
  assert.equal(await page.locator('#techStableBias').inputValue(), '0');
  await page.locator('#techStableBias').fill('');
  assert.equal(await page.locator('#techN').inputValue(), '');
  await page.locator('#techVerification').check();
  await page.locator('#techVerificationFrom').selectOption({ index: 1 });
  await page.locator('#techVerificationTo').selectOption({ index: 1 });
  assert.equal(await page.locator('#techN').inputValue(), '2');
  const measured = await page.locator('#techDispersion').inputValue();
  assert.ok(measured && Number.isFinite(Number(measured)));
  const cautions = await page.locator('.nce-technical-inputs > .alert.warn').innerText();
  assert.match(cautions, /độ lệch của 1 điểm QC/);
  assert.match(cautions, /tính từ 2 điểm, dưới 20 điểm/);
  assert.equal(await page.locator('#techIncidentBias').inputValue(), bias);
  await page.getByRole('button', { name: 'Lưu nháp', exact: true }).click();
  await page.getByRole('button', { name: 'Tiếp tục bản nháp', exact: true }).click();
  assert.equal(await page.locator('#techStableBias').inputValue(), '');
  assert.equal(await page.locator('#techStableBias').getAttribute('placeholder'), 'Tạm tính 0% · 1/20');
  assert.equal(await page.locator('#techN').inputValue(), '2');
  assert.deepEqual(errors, []);
});

test('NCE · lô mới chưa có Bias nền, giữ nháp SOP, đối chiếu ở bước 5', { timeout: 90000 }, async t => {
  const { page, errors } = await setup(t, [[5, 17.1], [5, 15]]);
  await page.getByRole('button', { name: /Lần chạy QC/ }).click();
  await page.locator('.nce-queue-item').getByRole('button', { name: 'Lập hồ sơ' }).click();
  const modal = page.getByRole('dialog', { name: 'Lập hồ sơ NCE', exact: true });
  await modal.locator('#nceCorrection').fill('Đã giữ kết quả và kiểm tra máy');
  await modal.locator('input[name="nceHold"]').first().check();
  await modal.getByRole('button', { name: 'Lập hồ sơ', exact: true }).click();
  const steps = page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' });
  await steps.getByRole('button', { name: /Xác minh kỹ thuật/ }).click();
  await page.getByRole('button', { name: 'Ghi đánh giá', exact: true }).click();
  await page.locator('#techNature').selectOption('systematic');
  assert.equal(await page.locator('#techStableBias').getAttribute('placeholder'), 'Chưa có điểm nền');
  await page.getByRole('button', { name: 'Đánh giá lô mới theo SOP' }).click();
  assert.equal(await page.locator('#techMode').inputValue(), 'new_lot');
  assert.equal(await page.locator('#techStableBias').count(), 0);
  await page.locator('#techMetricReason').fill('Lô QC mới chưa có điểm nền');
  await page.locator('#techNewLotSop').fill('SOP thử nghiệm v2');
  await page.getByRole('button', { name: 'Lưu nháp', exact: true }).click();
  await page.getByRole('button', { name: 'Tiếp tục bản nháp', exact: true }).click();
  assert.equal(await page.locator('#techNewLotSop').inputValue(), 'SOP thử nghiệm v2');
  await page.locator('#techMethod').fill('Đối chiếu theo quy trình thử nghiệm');
  await page.locator('#techEvidence').fill('Đã xử lý và rà soát nhật ký');
  await page.locator('#techConclusion').fill('Đã xác minh theo quy trình');
  await page.locator('#techControl').selectOption('controlled');
  await page.locator('#techNewLotCriteria').fill('Tiêu chí kiểm thử số 2');
  const save = page.getByRole('button', { name: 'Ghi đánh giá kỹ thuật', exact: true });
  await save.click();
  await page.locator('#techNewLotEvidence[aria-invalid="true"]').waitFor();
  await page.locator('#techNewLotEvidence').fill('Bằng chứng đối chiếu số 15');
  await save.click();
  await page.locator('.nce-technical-record').filter({ hasText: 'Không tính ngưỡng' }).waitFor();
  await steps.getByRole('button', { name: /Cho hoạt động trở lại/ }).click();
  const panel = page.getByRole('region', { name: 'Cho phép hoạt động trở lại' });
  assert.match(await panel.innerText(), /Bằng chứng đối chiếu số 15/);
  await panel.locator('#relNewLot').check();
  assert.ok(await panel.getByRole('button', { name: 'Cho phép hoạt động trở lại', exact: true }).isDisabled());
  assert.deepEqual(errors, []);
});

test('NCE · bảng cho phép hoạt động trở lại giữ nháp, phân biệt thiếu mức và bị loại', { timeout: 90000 }, async t => {
  const { page, errors, testId } = await setup(t, [[5, 17.1], [5], [5, 17.3]]);
  await page.getByRole('button', { name: /Lần chạy QC/ }).click();
  await page.locator('.nce-queue-item[aria-label$=" 1"]').getByRole('button', { name: 'Lập hồ sơ' }).click();
  const modal = page.getByRole('dialog', { name: 'Lập hồ sơ NCE', exact: true });
  await modal.locator('#nceCorrection').fill('Đã giữ kết quả và kiểm tra máy');
  await modal.locator('input[name="nceHold"]').first().check();
  await modal.getByRole('button', { name: 'Lập hồ sơ', exact: true }).click();
  const steps = page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' });
  const back = steps.getByRole('button', { name: /Cho hoạt động trở lại/ });
  await back.click();
  const panel = page.getByRole('region', { name: 'Cho phép hoạt động trở lại' });
  const selector = panel.locator('#relRun');
  const submit = panel.getByRole('button', { name: 'Cho phép hoạt động trở lại', exact: true });
  await panel.getByRole('button', { name: 'Cập nhật lần chạy QC' }).click();
  const option = panel.locator('#relRun option[title="2"]');
  await option.waitFor({ state: 'attached' });
  assert.equal(await selector.inputValue(), '');
  await selector.selectOption(await option.getAttribute('value'));
  await panel.getByRole('status').filter({ hasText: 'Thiếu mức 2' }).waitFor();
  assert.equal(await panel.locator('tbody tr').count(), 2);
  assert.equal(await panel.locator('tbody tr').last().locator('td').last().innerText(), 'Thiếu');
  assert.ok(await submit.isDisabled());
  await selector.selectOption(await panel.locator('#relRun option[title="3"]').getAttribute('value'));
  await panel.getByRole('status').filter({ hasText: 'Mức 2 bị loại' }).waitFor();
  assert.ok(await submit.isDisabled());
  await panel.locator('#relReason').fill('Đang bổ sung căn cứ theo SOP');
  await panel.getByRole('button', { name: /Bước 3 · Xác minh kỹ thuật/ }).click();
  await page.locator('#techNature').waitFor();
  await back.click();
  assert.equal(await panel.locator('#relReason').inputValue(), 'Đang bổ sung căn cứ theo SOP');
  await panel.getByRole('button', { name: /Bước 4 · Ảnh hưởng bệnh nhân/ }).click();
  await page.locator('#impOutcome').waitFor();
  const draft = 'Căn cứ rà soát cần được giữ khi có thêm lần chạy';
  await page.locator('#impDesc').fill(draft);
  await page.evaluate(async ({ testId, date }) => {
    const result = await window.qcApi.addPoint({ data: { testId, date, runId: '4', level: 1, val: 5 } });
    if (!result.ok) throw Error(result.error.message);
  }, { testId, date: await todayIn(page) });
  const impact = page.getByRole('region', { name: 'Ảnh hưởng kết quả bệnh nhân' });
  await impact.getByText(/Thêm lần QC/).waitFor();
  const save = impact.getByRole('button', { name: 'Ghi quyết định', exact: true });
  assert.ok(await save.isDisabled());
  await impact.getByRole('button', { name: 'Đã rà soát lại' }).click();
  assert.equal(await page.locator('#impDesc').inputValue(), draft);
  assert.ok(await save.isEnabled());
  assert.deepEqual(errors, []);
});

test('NCE · chạy lại thiếu mức đang vận hành phải ghi căn cứ theo SOP mới cho phép', { timeout: 90000 }, async t => {
  const { page, errors, testId } = await setup(t, [[6], [5], [5]]);
  await page.evaluate(async ({ testId, date }) => {
    const api = window.qcApi, user = await api.currentUser();
    const must = result => { if (!result.ok) throw Error(result.error.message); return result.data; };
    let view = must(await api.createNce({ data: { source: 'iqc', testId, trigger: { date, runId: '1' }, description: 'QC mức 1 bị loại', correction: 'Đã dừng máy và kiểm tra',
      holdResults: true, detectedAt: date, ownerUserId: user.id } }));
    const base = () => ({ id: view.record.id, expectedVersion: view.record.row_version });
    const checks = ['qcMaterial', 'reagent', 'calibration', 'instrument', 'environment', 'operator', 'lotChange'];
    view = must(await api.updateNce({ data: { ...base(), patch: { containmentNote: 'Đã giữ kết quả từ 08:15 và báo phụ trách ca',
      checklist: Object.fromEntries(checks.map(key => [key, { status: 'ok', note: '' }])) } } }));
    view = must(await api.recordNceTechnicalAssessment({ data: { ...base(), assessment: { errorNature: 'random', controlStatus: 'controlled',
      classificationReason: 'Đã đối chiếu nhật ký thao tác', verificationMethod: 'Đối chiếu nhật ký máy và thao tác', correctiveEvidence: 'Đã vệ sinh kim hút và chạy lại',
      technicalConclusion: 'QC sau xử lý ổn định', metricMode: 'not_applicable', metricReason: 'Chưa đủ dữ liệu để tính ngưỡng', meanResetDecision: 'not_applicable' } } }));
    must(await api.recordNcePatientImpact({ data: { ...base(), impactScopeKey: view.impact_scope_key, impact: { outcome: 'not_reported', description: 'Chưa có mẫu trong khoảng', resultCount: 0, heldCount: 0 } } }));
  }, { testId, date: await todayIn(page) });
  await openPage(page, 'Tổng quan');
  await openPage(page, 'Khắc phục sự cố');
  await page.getByRole('button', { name: 'Mở hồ sơ', exact: true }).click();
  const back = page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' }).getByRole('button', { name: /Cho hoạt động trở lại/ });
  await back.click();
  const panel = page.getByRole('region', { name: 'Cho phép hoạt động trở lại' });
  const submit = panel.getByRole('button', { name: 'Cho phép hoạt động trở lại', exact: true });
  const option = panel.locator('#relRun option[title="2"]');
  await option.waitFor({ state: 'attached' });
  await panel.locator('#relRun').selectOption(await option.getAttribute('value'));
  await panel.locator('#relReason').fill('QC mức 1 chạy lại đạt sau xử lý');
  await panel.locator('#relLevels').waitFor();
  assert.ok(await submit.isDisabled(), 'thiếu căn cứ thì chưa cho phép');
  const basis = 'SOP 12 mục 4: xác minh riêng mức bị loại';
  await panel.locator('#relLevels').fill(basis);
  const selector = panel.locator('#relRun');
  await selector.selectOption(await selector.locator('option[title="3"]').getAttribute('value'));
  assert.equal(await panel.locator('#relLevels').inputValue(), '', 'căn cứ của lần 2 không được áp dụng cho lần 3');
  assert.ok(await submit.isDisabled());
  await selector.selectOption(await option.getAttribute('value'));
  assert.equal(await panel.locator('#relLevels').inputValue(), basis, 'quay lại lần 2 vẫn còn bản nháp');
  await submit.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cho phép', exact: true }).click();
  await page.locator('.nce-dossier-summary .tag', { hasText: 'Đã cho chạy lại' }).waitFor();
  // Cho phép xong, hồ sơ tự chuyển sang bước tiếp theo.
  await back.click();
  await panel.getByText(basis).waitFor();
  assert.deepEqual(errors, []);
});

test('NCE · chọn máy, xét nghiệm và đối chiếu lần QC ở bước cho hoạt động trở lại', { timeout: 90000 }, async t => {
  const { page, errors, instrumentId, testName } = await setup(t, [[5, 15]]);
  await page.getByRole('button', { name: '+ Lập hồ sơ từ nguồn khác', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Lập hồ sơ NCE từ nguồn khác' });
  await modal.locator('#nceInstrument').selectOption(instrumentId);
  await modal.getByRole('checkbox', { name: testName }).check();
  await modal.locator('#nceDescription').fill('Thay đầu hút trên máy xét nghiệm.');
  await modal.locator('#nceCorrection').fill('Đã kiểm tra sau thay thế.');
  await modal.getByLabel('Không cần', { exact: true }).check();
  await modal.getByRole('button', { name: 'Lập hồ sơ', exact: true }).click();
  await page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' }).getByRole('button', { name: /Cho hoạt động trở lại/ }).click();
  const panel = page.locator('.nce-release-verification', { hasText: 'Phạm vi xác minh' });
  assert.match(await panel.innerText(), /Máy E2E/);
  assert.ok((await panel.innerText()).includes(testName));
  assert.ok(await panel.locator('#relEquipment').isDisabled());
  await panel.locator('#repairAt').fill((await todayIn(page)) + 'T00:01');
  await panel.locator('#repairRun0').fill('00:01');
  assert.ok(await panel.locator('#relEquipment').isDisabled());
  await panel.locator('#repairRun0').fill('00:02');
  await panel.locator('#relEquipment').check();
  assert.deepEqual(errors, []);
});

for (const source of ['reagent', 'instrument']) test('NCE · hồ sơ chưa chọn xét nghiệm gắn bổ sung được, hoá chất đã giữ kết quả phải chọn · ' + source, { timeout: 90000 }, async t => {
  const { page, errors, instrumentId, testName, testId } = await setup(t, [[5, 15]]);
  await page.getByRole('button', { name: '+ Lập hồ sơ từ nguồn khác', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Lập hồ sơ NCE từ nguồn khác' });
  const save = modal.getByRole('button', { name: 'Lập hồ sơ', exact: true });
  await modal.locator('#nceSource').selectOption(source);
  await modal.locator('#nceDescription').fill('Hoá chất bị đông đá khi vận chuyển.');
  await modal.locator('#nceCorrection').fill('Đã cách ly hộp hoá chất.');
  if (source === 'reagent') {
    await modal.getByLabel('Đã dừng/giữ kết quả').check();
    await save.click();
    await modal.getByText('chọn máy và ít nhất một xét nghiệm').waitFor();
  }
  assert.equal((await page.evaluate(() => window.qcApi.listNce())).length, 0);
  await modal.getByLabel('Không cần', { exact: true }).check();
  await save.click();
  await page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' }).getByRole('button', { name: /Cho hoạt động trở lại/ }).click();
  const panel = page.locator('.nce-release-verification', { hasText: 'Phạm vi xác minh' });
  const assign = panel.getByRole('button', { name: 'Gắn xét nghiệm', exact: true });
  await panel.locator('#relScopeMachine').selectOption(instrumentId);
  assert.ok(await assign.isDisabled());
  await panel.getByRole('checkbox', { name: testName }).check();
  await assign.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Gắn xét nghiệm', exact: true }).click();
  await assign.waitFor({ state: 'detached' });
  assert.ok((await panel.innerText()).includes(testName));
  assert.equal((await page.evaluate(() => window.qcApi.listNce()))[0].test_id, testId);
  assert.deepEqual(errors, []);
});

test('NCE · ngoại kiểm lập tay có phân loại nguyên nhân, tách số lượng giữ khỏi số đã rà soát', { timeout: 90000 }, async t => {
  const { page, errors, testId } = await setup(t, [[5, 15]]);
  await page.getByRole('button', { name: '+ Lập hồ sơ từ nguồn khác', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Lập hồ sơ NCE từ nguồn khác' });
  await modal.locator('#nceSource').selectOption('eqa');
  await modal.locator('#nceTest').selectOption(testId);
  await modal.locator('#nceDescription').fill('Sự cố ngoại kiểm lập tay');
  await modal.locator('#nceCorrection').fill('Đã dừng trả và rà soát kết quả.');
  await modal.getByLabel('Đã dừng/giữ kết quả').check();
  await modal.getByRole('button', { name: 'Lập hồ sơ', exact: true }).click();
  const nav = page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' });
  await nav.getByRole('button', { name: /Rà soát & phân loại/ }).click();
  await page.getByText('Phân loại nguyên nhân ngoại kiểm', { exact: true }).first().waitFor();
  await nav.getByRole('button', { name: /Ảnh hưởng bệnh nhân/ }).click();
  if (!(await page.locator('#impCount').isVisible())) await page.getByRole('button', { name: 'Ghi quyết định', exact: true }).click();
  assert.equal(await page.locator('input[name="impactOutcome"][value="not_applicable"]').count(), 0);
  await page.locator('input[name="impactOutcome"][value="not_reported"]').check();
  await page.locator('#impCount').fill('0');
  await page.locator('#impHeldCount').fill('2');
  await page.locator('#impHeld').waitFor();
  assert.deepEqual(errors, []);
});
