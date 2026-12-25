// Mô phỏng trên hồ sơ Electron tạm của kịch bản chung. Không mở CSDL trực tiếp.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { openPage } from '../../../app/e2e/helpers.mjs';

const programName = 'Chương trình ngoại kiểm tra sinh hóa mô phỏng';
const provider = 'Trung tâm kiểm chuẩn xét nghiệm mô phỏng';
const samples = [
  { no: '09', assigned: 5, result: 5.10, sigmaP: 0.20, z: 0.50 },
  { no: '10', assigned: 10, result: 9.90, sigmaP: 0.40, z: -0.25 },
  { no: '11', assigned: 15, result: 15.30, sigmaP: 0.60, z: 0.50 },
];

function close(actual, expected, label) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < 1e-8,
    `${label} cần ${expected}, nhận được ${actual}`);
}

// Tạo tệp kiểm thử trong bộ nhớ theo các nhãn và vị trí của mẫu VEQAS.
// Cột số trang chi tiết và bảng tổng hợp phải khớp trước khi ứng dụng cho nhập.
function veqas({ no, assigned, result, sigmaP, z }, year) {
  const lines = [
    'TRUNG TAM KIEM CHUAN XET NGHIEM MO PHONG',
    'Chuong trinh ngoai kiem tra: SINH HOA MO PHONG', 'Ma chuong trinh: BC99',
    'Ma don vi: 99999', 'Beckman AU480', 'Dot: ' + no, year + no + '990001',
    'THONG SO: Glucose (GLUC) mmol/L',
    'N  Gia tri an dinh  SD  CV%  So KQ loai', `Beckman AU480 64 ${assigned} ${sigmaP} 4 0`,
    'Ket qua don vi: ' + result, 'Gia tri an dinh so sanh: ' + assigned,
    '~p: ' + sigmaP, 'z-score: ' + z,
    'Thong so  Don vi do  Ket qua  Gia tri an dinh  ~p  z-score',
    `GLUC mmol/L ${result} ${assigned} ${sigmaP} ${z}`,
  ];
  // Ký tự thứ 126 trong bảng mã của phông chữ được dành cho chữ σ.
  const body = lines.map((line, i) => `BT /F 11 Tf 40 ${790 - i * 36} Td (${line}) Tj ET`).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F 5 0 R >> >> >>',
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding << /BaseEncoding /WinAnsiEncoding /Differences [126 /sigma] >> >>',
    `<< /CreationDate (D:${year}${no}23120000) >>`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((obj, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
    return String(offset).padStart(10, '0') + ' 00000 n \n';
  });
  const xref = pdf.length;
  pdf += `xref\n0 7\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return { name: `VEQAS_BC99_${no}_${no}-01_99999_AU480.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(pdf, 'ascii') };
}

async function importFiles(page, files, glucose) {
  await openPage(page, 'Phân tích ngoại kiểm');
  await page.getByRole('button', { name: 'Nhập báo cáo PDF' }).first().click();
  const modal = page.getByRole('dialog', { name: 'Nhập báo cáo ngoại kiểm' });
  const click = name => modal.getByRole('button', { name, exact: true }).click();
  await modal.locator('#eqaFile').setInputFiles(files);
  for (const file of files) {
    await modal.getByLabel('Máy của PXN cho ' + file.name).selectOption({ label: glucose.instrumentName });
  }
  await click('Kiểm tra 3 đợt');
  await modal.getByRole('button', { name: 'Xem trước', exact: true }).first().click();
  const mapping = modal.getByRole('region', { name: 'Ánh xạ xét nghiệm', exact: true });
  const choice = mapping.getByRole('combobox').first();
  await choice.fill(glucose.name);
  await mapping.getByRole('option').getByText(glucose.name + ' · ' + glucose.instrumentName, { exact: true }).click();
  await modal.getByText('Đã ánh xạ 1/1', { exact: true }).waitFor();
  await click('Ghi đợt ngoại kiểm');
  await click('Nhập 2 đợt sẵn sàng');
  await modal.getByRole('button', { name: 'Xong', exact: true }).waitFor();
  assert.equal(await modal.getByText('Đã nhập', { exact: true }).count(), 3);
  await click('Xong');
  await modal.waitFor({ state: 'hidden' });
}

export async function eqaFlow({ page, dir, lab }) {
  const { glucose, ym } = lab;
  const { instrumentId, testId } = glucose;
  const year = Number(ym.slice(0, 4));
  const read = (method, ...args) => page.evaluate(([name, params]) => window.qcApi[name](...params), [method, args]);
  const save = async (method, payload) => {
    const response = await read(method, payload);
    assert.equal(response?.ok, true, `${method} — ${JSON.stringify(response?.error)}`);
    return response.data;
  };

  let programId;
  const files = [];
  for (const sample of samples) {
    const month = `${year}-${sample.no}`;
    const scheduled = await save('saveEqaSchedule', { data: {
      ...(programId ? { programId } : { programName, provider }), year, round: sample.no,
      sampleType: 'Sinh hóa', receiveDate: month + '-07', runDate: month + '-10', dueDate: month + '-15',
      assigneeId: lab.tech.id, instrumentIds: [instrumentId], note: 'Huyết thanh mô phỏng, Glucose',
    } });
    programId = scheduled.program_id;
    assert.equal(scheduled.assignee_id, lab.tech.id);
    const marked = await save('markEqaSubmitted', { data: { id: scheduled.id,
      changes: [{ instrumentId, expectedSubmittedAt: '', submitted: true }] } });
    assert.equal(marked.status, 'submitted');
    files.push(veqas(sample, year));
  }
  await importFiles(page, files, glucose);
  const schedules = (await read('listEqaSchedule')).filter(s => s.program_id === programId);
  assert.equal(schedules.length, samples.length);
  const rounds = [];
  const scope = { programId, year, instrumentId };
  for (const [i, input] of samples.entries()) {
    const row = schedules.find(s => s.round_no === Number(input.no));
    assert.equal(row.status, 'reported');
    assert.equal(row.instruments[0].reported, true);
    const { round, results, decisions } = await read('getEqaRound', row.round_id);
    const date = `${year}-${input.no}-23`;
    const file = JSON.parse(decisions.find(d => d.type === 'import').payload_json).sourceFiles[0];
    assert.equal(file.fileName, files[i].name);
    assert.equal(file.sha256, createHash('sha256').update(files[i].buffer).digest('hex'));
    assert.equal(round.report_date, date);
    assert.equal(round.accept_pct, 100);
    assert.equal(results.length, 1);
    const [r] = results;
    assert.deepEqual([r.test_id, r.instrument_id, r.unit, r.sample], [testId, instrumentId, glucose.unit, input.no + '-01']);
    assert.deepEqual([r.result, r.assigned, r.sigma_p], [input.result, input.assigned, input.sigmaP]);
    close(r.z, (input.result - input.assigned) / input.sigmaP, 'z tính lại');
    close(r.z_official, input.z, 'z trên báo cáo');
    close(r.pct, 100 * (input.result - input.assigned) / input.assigned, 'Sai lệch phần trăm');
    assert.deepEqual([r.provider_check, r.class, r.tea_pct, r.within_tea], ['match', 'ok', 10, true]);

    const query = { ...scope, roundId: round.id };
    let report = await read('getEqaReport', query);
    assert.equal(report.requires_investigation, false);
    for (const kind of ['preliminary_review', 'analysis_review']) {
      const before = report.reviews[0]?.id ?? '';
      report = await save('reviewEqaReport', { data: {
        scope: query, kind, expectedReviewId: before, expectedFingerprint: report.fingerprint,
        conclusion: kind === 'preliminary_review'
          ? `Đã đối chiếu mẫu ${r.sample}, máy ${glucose.instrumentName}. Số liệu khớp báo cáo.`
          : `Glucose mẫu ${r.sample} đạt, z = ${r.z_official}. Tiếp tục theo dõi kỳ sau.`,
        communication: 'Đã thông báo kết quả cho tổ sinh hóa trong buổi giao ban mô phỏng.',
        communicationDate: lab.today, warningNote: '', receivedDate: date, nextReviewDate: '',
        assessment: 'appropriate', carDecision: 'not_required', alternatives: [],
      } });
      const review = report.reviews[0];
      assert.equal(review.kind, kind);
      assert.equal(review.current, true);
      assert.equal(review.actor_name, lab.admin.name);
      if (kind === 'analysis_review') assert.equal(review.preliminary_id, before);
    }
    const history = await read('getEqaReport', query, report.reviews[0].id);
    assert.equal(history.rounds[0].results[0].result, r.result);
    rounds.push({ round: round.round, sample: r.sample, date, result: r.result, assigned: r.assigned,
      sigmaP: r.sigma_p, z: r.z_official, bias: r.pct, acceptance: round.accept_pct,
      resultId: r.id, signatures: history.reviews.filter(v => v.current).length });
  }
  const workload = await read('getEqaWorkload', scope);
  assert.deepEqual(workload.rounds.map(r => r.state), ['analysis', 'analysis', 'analysis']);
  assert.equal(workload.required + workload.ongoing, 0);
  const signed = rounds.reduce((n, r) => n + r.signatures, 0);
  assert.equal(signed, 6);

  await page.getByRole('button', { name: 'Báo cáo', exact: true }).click();
  await page.selectOption('#eqa-report-round', schedules.find(s => s.round_no === 11).round_id);
  await page.selectOption('#eqa-report-machine', instrumentId);
  const history = page.getByRole('region', { name: 'Lịch sử phiếu xem xét', exact: true });
  await history.getByRole('button').first().click();
  const paper = page.getByRole('article', { name: 'Phiếu xem xét ngoại kiểm một trang' });
  await paper.getByText(/Glucose mẫu 11-01 đạt/).waitFor();
  await page.screenshot({ path: path.join(dir, 'ngoai-kiem-ky.png') });

  // Phép đối chiếu độc lập. Mỗi mẫu xuất hiện đúng một lần, kể cả khi dùng cho hai mức.
  const expected = samples.map(s => (s.result - s.assigned) * 100 / s.assigned);
  const avg = a => a.reduce((s, x) => s + x, 0) / a.length;
  const mean = avg(expected);
  const rms = Math.sqrt(avg(expected.map(x => x * x)));
  const sem = Math.sqrt(avg(expected.map(x => (x - mean) ** 2)) / (expected.length - 1));
  const selection = await read('getSigmaEqaBias', testId, ym, 1, 3);
  assert.equal(selection.n, 3);
  assert.equal(selection.mixedSigns, true);
  close(selection.mean, mean, 'Bias có dấu');
  close(selection.rms, rms, 'Bias RMS');
  close(selection.sem, sem, 'Sai số chuẩn Bias');
  const oneMonth = await read('getSigmaEqaBias', testId, ym, 2, 1);
  assert.deepEqual(oneMonth.included.map(s => s.resultId), [rounds[2].resultId]);
  const cohorts = await read('listSigmaCohorts', testId, ym, [1, 2]);
  const selected = [glucose.lot1, glucose.lot2].map((lot, i) =>
    cohorts.find(c => c.lot === lot && c.level === i + 1));
  assert.ok(selected.every(c => c?.n > 1 && c.cv > 0 && c.fingerprint), 'Đủ dữ liệu CV theo lô IQC');
  await save('saveSigmaPeriod', { testId, period: ym, teaSource: 'lab', tea: 10, createOnly: true,
    levels: selected.map(c => ({ level: c.level, targetMean: c.targetMean, cvSource: 'iqc-cohort',
      sourceLot: c.lot, refreshCohort: true, cohortReviewed: true, cohortFingerprint: c.fingerprint })),
  });
  const modal = await openBias(page, glucose);
  assert.equal(await modal.getByRole('spinbutton', { name: 'Số tháng' }).inputValue(), '3');
  await modal.getByRole('button', { name: 'Lấy từ ngoại kiểm' }).click();
  await modal.locator('.sg-eqa-selection').waitFor();
  assert.equal(await modal.locator('.sg-eqa-table tbody tr').count(), 3);
  await page.screenshot({ path: path.join(dir, 'sigma-bias.png') });
  await modal.getByRole('button', { name: 'Áp dụng Bias%', exact: true }).click();
  await modal.waitFor({ state: 'hidden' });
  const saved = (await read('listSigmaPeriods', testId, 'operational')).find(p => p.period === ym);
  assert.equal(saved.levels.length, 2);
  const levels = saved.levels.map(l => {
    const c = selected.find(cohort => cohort.level === l.level);
    assert.deepEqual([l.tea, l.cvSource, l.sourceLot, l.cohortN, l.cohortReviewed], [10, 'iqc-cohort', c.lot, c.n, true]);
    close(l.cv, c.cv, 'CV sau áp dụng Bias');
    close(l.biasEqa, mean, 'Bias dùng tính Sigma');
    close(l.biasRms, rms, 'Bias RMS dùng cho MU');
    close(l.sigma.sigma, (10 - Math.abs(mean)) / c.cv, 'Sigma theo mức');
    assert.equal(l.eqaWindowMonths, 3);
    assert.deepEqual(l.eqaRounds.map(r => r.eqaResultId).sort(), rounds.map(r => r.resultId).sort());
    return { level: l.level, lot: l.sourceLot, n: c.n, excluded: c.excluded, cohort: c.status, cv: l.cv,
      tea: l.tea, bias: l.biasEqa, sigma: l.sigma.sigma, mean: l.targetMean, reviewed: l.cohortReviewed };
  });
  await page.screenshot({ path: path.join(dir, 'sigma-hai-muc.png') });
  return { rounds, signed, levels, bias: { n: selection.n, mean: selection.mean, rms: selection.rms, sem: selection.sem },
    checks: [
      'Ba lịch có người phụ trách và dấu nộp theo máy. Sau nhập tệp, cả ba đều có báo cáo.',
      'Nhập ba PDF VEQAS giả lập qua giao diện. Đối chiếu mã băm, mẫu, ngày, z, TEa và tỷ lệ chấp nhận 100%.',
      'Ba cặp chữ ký sơ khởi và phân tích đúng người, đúng đợt. Không có hồ sơ ngoại kiểm cần điều tra.',
      'Bộ lọc một tháng chỉ lấy mẫu tháng 11. Ba tháng có Bias trung bình 1%, RMS xấp xỉ 1,732% và sai số chuẩn 1%.',
      'Áp dụng Bias chung từ giao diện cho hai mức. Khi đọc lại, từng mức giữ đúng lô, CV, ba mã kết quả và Sigma.',
    ] };
}

async function openBias(page, glucose) {
  await openPage(page, 'Six Sigma & Sai số');
  await page.selectOption('#sgMachineSelect', glucose.instrumentId);
  const picker = page.getByRole('combobox', { name: 'Chọn xét nghiệm', exact: true });
  if (await picker.inputValue() !== glucose.name) {
    await picker.fill(glucose.name);
    await page.getByRole('option', { name: glucose.name, exact: true }).first().click();
  }
  await page.getByTitle('Nhập hoặc rà soát các vòng EQA/EQC cho mức 1', { exact: true }).click();
  return page.getByRole('dialog', { name: 'Bias% cho Six Sigma' });
}

// Nhánh kiểm tra riêng sau eqaFlow. Không chạy trên hồ sơ dùng để ký tháng.
export async function eqaDuplicateFlow({ page, dir, lab }) {
  const { glucose, ym } = lab;
  const year = Number(ym.slice(0, 4));
  const file = veqas(samples[1], year);
  const read = (method, ...args) => page.evaluate(([name, params]) => window.qcApi[name](...params), [method, args]);
  const readLevels = async () => {
    const saved = (await read('listSigmaPeriods', glucose.testId, 'operational')).find(p => p.period === ym);
    return saved.levels.map(l => ({ level: l.level, n: l.eqaRounds.length, cv: l.cv, bias: l.biasEqa,
      rms: l.biasRms, sem: l.biasSem, sigma: l.sigma.sigma }));
  };
  const before = await readLevels();
  const round = (await read('listEqaRounds')).find(r => r.program_code === 'BC99' && r.year === year && r.round_no === 10);
  const scope = { programId: round.program_id, year, roundId: round.id, instrumentId: glucose.instrumentId };
  const current = async () => (await read('getEqaReport', scope)).reviews.filter(r => r.current).length;
  const signaturesBefore = await current();
  await openPage(page, 'Phân tích ngoại kiểm');
  await page.getByRole('button', { name: 'Tổng quan', exact: true }).click();
  await page.getByRole('button', { name: 'Nhập báo cáo PDF' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Nhập báo cáo ngoại kiểm' });
  await dialog.locator('#eqaFile').setInputFiles(file);
  await dialog.getByLabel('Máy của PXN cho ' + file.name).selectOption({ label: glucose.instrumentName });
  const code = dialog.getByLabel('Mã mẫu cho ' + file.name);
  assert.equal(await code.inputValue(), '10-01');
  await code.fill('10-02');
  await dialog.getByRole('button', { name: 'Xem trước', exact: true }).click();
  const append = dialog.getByRole('button', { name: 'Bổ sung vào đợt', exact: true });
  await append.waitFor();
  const preview = await dialog.getByRole('alert').filter({ hasText: /đã được nhập.*10-01/ }).innerText();
  assert.equal(await append.isDisabled(), true);
  await page.screenshot({ path: path.join(dir, 'eqa-trung-xem-truoc.png') });
  await dialog.getByRole('button', { name: 'Đóng hộp thoại' }).click();
  await dialog.waitFor({ state: 'hidden' });

  const view = await read('getEqaRound', round.id);
  const sources = view.decisions.filter(d => ['append', 'import'].includes(d.type))
    .flatMap(d => JSON.parse(d.payload_json).sampleSources.map(f => ({
      operation: d.type, sample: f.sample, name: f.sourceName, sha256: f.sha256, reportCode: f.reportCode,
    })));
  const signaturesAfter = await current();
  const unchanged = await readLevels();
  const modal = await openBias(page, glucose);
  await modal.getByRole('button', { name: 'Lấy từ ngoại kiểm' }).click();
  await modal.locator('.sg-eqa-selection').waitFor();
  await page.screenshot({ path: path.join(dir, 'eqa-trung-bias.png') });
  await modal.getByRole('button', { name: 'Áp dụng Bias%', exact: true }).click();
  await modal.waitFor({ state: 'hidden' });
  const after = await readLevels();
  assert.equal(sources.length, 1);
  assert.equal(signaturesBefore, 2);
  assert.equal(signaturesAfter, signaturesBefore);
  assert.deepEqual(after, before);
  assert.deepEqual(unchanged, before);
  return {
    scope: 'Hồ sơ tạm riêng, không dùng để ký tháng. Dữ liệu và PDF đều mô phỏng.',
    steps: [
      'Chạy eqaFlow để nhập ba tệp VEQAS, ký sơ khởi và phân tích, áp dụng Bias cho Glucose ở hai mức.',
      'Mở Phân tích ngoại kiểm, nhập lại ' + file.name + ' trên máy ' + glucose.instrumentName + '.',
      'Giữ nguyên tệp, đổi Mã mẫu từ 10-01 thành 10-02, chọn Xem trước rồi kiểm tra cảnh báo và nút Bổ sung vào đợt.',
      'Mở kỳ ' + ym + ' trong Six Sigma, chọn Glucose, mở Bias mức 1, Lấy từ ngoại kiểm, Áp dụng Bias%.',
    ],
    expected: 'Cảnh báo tệp đã nhập cho chính máy và đợt này, tránh tự tính hai lần một mẫu khi thay mã.',
    preview, sources, signaturesBefore, signaturesAfter, before, unchanged, after,
    reproduced: before.every(l => l.n === 3 && Math.abs(l.bias - 1) < 1e-8)
      && after.every(l => l.n === 4 && Math.abs(l.bias - 0.5) < 1e-8),
    evidence: ['minh-chung/eqa-trung-xem-truoc.png', 'minh-chung/eqa-trung-bias.png'],
  };
}

// Đối chứng trên hai hồ sơ mới. Lần thứ hai chỉ khác ô Đơn vị tổ chức.
export async function eqaTimelineFlow({ page, dir, lab }, withProvider) {
  const { glucose } = lab;
  const year = Number(lab.ym.slice(0, 4));
  const file = veqas(samples[1], year);
  const program = 'CHƯƠNG TRÌNH NGOẠI KIỂM TRA SINH HOA MO PHONG';
  const providerText = 'TRUNG TAM KIEM CHUAN XET NGHIEM MO PHONG';
  const read = (method, ...args) => page.evaluate(([name, params]) => window.qcApi[name](...params), [method, args]);
  const click = name => page.getByRole('button', { name, exact: true }).first().click();
  const setDate = async (field, iso) => {
    await field.fill(iso);
    await field.press('Tab');
  };

  await openPage(page, 'Phân tích ngoại kiểm');
  await click('Lịch');
  await click('Thêm đợt');
  await page.selectOption('#eqa-s-program', '__new__');
  await page.fill('#eqa-s-name', program);
  if (withProvider) await page.fill('#eqa-s-provider', providerText);
  await page.selectOption('#eqa-s-sample', 'Sinh hóa');
  await page.fill('#eqa-s-round', 'ĐỢT 10');
  await page.fill('#eqa-s-year', String(year));
  await setDate(page.locator('#eqa-s-run'), year + '-10-10');
  await setDate(page.locator('#eqa-s-due'), year + '-10-15');
  await page.getByRole('checkbox', { name: /AU480-A/ }).check();
  await click('Thêm vào lịch');
  await page.locator('#eqa-s-name').waitFor({ state: 'hidden' });
  await click('Tổng quan');
  await click('Nhập báo cáo PDF');
  const modal = page.getByRole('dialog', { name: 'Nhập báo cáo ngoại kiểm' });
  await modal.locator('#eqaFile').setInputFiles(file);
  await modal.getByLabel('Máy của PXN cho ' + file.name).selectOption({ label: glucose.instrumentName });
  await click('Xem trước');
  await modal.getByRole('combobox').first().fill(glucose.name);
  await modal.getByRole('option').getByText(glucose.name + ' · ' + glucose.instrumentName, { exact: true }).click();
  await modal.getByText('Đã ánh xạ 1/1', { exact: true }).waitFor();
  await click('Ghi đợt ngoại kiểm');
  await modal.waitFor({ state: 'hidden' });

  const [round] = await read('listEqaRounds');
  const [schedule] = await read('listEqaSchedule');
  const programs = await read('listEqaPrograms');
  assert.equal(programs.length, 1);
  assert.equal(schedule.provider, providerText);
  assert.equal(schedule.round_id, round.id);
  assert.equal(schedule.status, 'reported');
  assert.equal(schedule.program_name, round.program_name);
  assert.equal(round.report_code, year + '10990001');
  await page.getByText('Bổ sung / nhập lại PDF', { exact: true }).waitFor();
  if (withProvider) await page.screenshot({ path: path.join(dir, 'eqa-pdf.png') });
  await openPage(page, 'Phân tích ngoại kiểm');
  await click('Lịch');
  await click('Danh sách');
  await page.locator('.eqa-schedule table tbody tr').first().waitFor();
  await page.screenshot({ path: path.join(dir, withProvider ? 'eqa-lich-khop.png' : 'eqa-lich-trong.png') });
  await click('Báo cáo');
  await page.selectOption('#eqa-report-machine', glucose.instrumentId);
  const editor = page.getByRole('complementary', { name: 'Chỉnh sửa nội dung xem xét' });
  await setDate(editor.getByLabel('Ngày nhận báo cáo', { exact: true }), year + '-10-06');
  await setDate(editor.getByLabel('Ngày truyền đạt (nếu đã thực hiện)', { exact: true }), year + '-09-20');
  await editor.locator('[name=conclusion]').fill('Đã kiểm tra mẫu Glucose đạt yêu cầu.');
  await editor.locator('[name=communication]').fill('Thông báo đến tổ sinh hóa.');
  await editor.getByRole('button', { name: 'Ký xem xét', exact: true }).click();
  const receivedError = await editor.getByRole('alert').filter({ hasText: /trước ngày phát hành/ }).innerText();
  await setDate(editor.getByLabel('Ngày nhận báo cáo', { exact: true }), year + '-10-23');
  await editor.getByRole('button', { name: 'Ký xem xét', exact: true }).click();
  const communicationError = await editor.getByRole('alert').filter({ hasText: /trước ngày nhận báo cáo/ }).innerText();
  if (withProvider) await page.screenshot({ path: path.join(dir, 'eqa-ngay.png') });
  const rejected = await read('getEqaReport', { programId: round.program_id, year, roundId: round.id, instrumentId: glucose.instrumentId });
  assert.equal(rejected.reviews.length, 0);
  await setDate(editor.getByLabel('Ngày truyền đạt (nếu đã thực hiện)', { exact: true }), year + '-10-24');
  await editor.getByRole('button', { name: 'Ký xem xét', exact: true }).click();
  await page.getByRole('region', { name: 'Lịch sử phiếu xem xét' }).getByRole('button').first().click();
  await page.getByRole('complementary', { name: 'Thông tin phiếu xem xét đã lưu' }).waitFor();
  const report = await read('getEqaReport', { programId: round.program_id, year, roundId: round.id, instrumentId: glucose.instrumentId });
  const [review] = report.reviews;
  assert.equal(report.reviews.length, 1);
  assert.ok(review.current && review.communication_date >= review.received_date && review.received_date >= round.report_date);
  return {
    receivedError, communicationError,
    program: round.program_name, providerInSchedule: schedule.provider, providerInPdf: round.provider,
    programCount: programs.length, file: file.name, reportCode: round.report_code, instrument: glucose.instrumentName,
    linked: schedule.round_id === round.id, status: schedule.status, runDate: schedule.run_date, dueDate: schedule.due_date,
    communicationDate: review.communication_date, receivedDate: review.received_date,
    reportDate: round.report_date, signed: !!review.id, current: review.current,
  };
}

// Khi chạy trực tiếp bằng Node, tái hiện ba tình huống trong hồ sơ tạm.
// Nhập mô-đun từ phong-xet-nghiem.mjs không khởi động phiên Electron khác.
if (import.meta.main) {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { launchApp, bootstrapAndLogin } = await import('../../../app/e2e/helpers.mjs');
  const out = mkdtempSync(path.join(tmpdir(), 'qc-lab-ngoai-kiem-'));
  const dir = path.join(out, 'minh-chung');
  mkdirSync(dir);
  console.log(out);
  const write = (name, data) => writeFileSync(path.join(out, name), JSON.stringify(data, null, 2) + '\n');

  async function runBranch(duplicate, withProvider = false) {
    const { page, app, errors } = await launchApp();
    try {
      await bootstrapAndLogin(page);
      await page.setViewportSize({ width: 1550, height: 980 });
      const lab = await page.evaluate(async needIqc => {
        const api = window.qcApi;
        const save = async (method, input) => {
          const result = await api[method](input);
          if (!result.ok) throw new Error(method + ' — ' + JSON.stringify(result.error));
          return result.data;
        };
        const admin = await api.currentUser();
        const today = (await api.getBusinessClock()).today;
        const instrumentName = 'AU480-A', name = 'Glucose', unit = 'mmol/L', ym = '2026-11';
        const instrumentId = (await save('saveInstrument', { data: { name: instrumentName } })).id;
        const second = (await save('saveInstrument', { data: { name: 'EasyLyte-B' } })).id;
        for (const analyte of ['ALT', 'AST', 'Creatinine', 'Urea', 'Sodium', 'Potassium', 'Chloride']) {
          const ions = ['Sodium', 'Potassium', 'Chloride'].includes(analyte);
          await save('saveTest', { data: { name: analyte, instrumentId: ions ? second : instrumentId,
            unit: analyte.startsWith('A') ? 'U/L' : analyte === 'Creatinine' ? 'µmol/L' : unit } });
        }
        await save('saveLabProfile', { data: { name: 'PHÒNG XÉT NGHIỆM MÔ PHỎNG', dept: 'Khoa Xét nghiệm',
          brandTitle: 'QC Lab · Mẫu', brandSub: 'Mô phỏng · Không dùng lâm sàng', logoText: 'MP' } });
        const teaRefKey = 'qclab-glucose';
        await save('saveTeaRef', { data: { analyteId: teaRefKey, name, unit, labValue: 10, labSource: 'regulation',
          reference: 'TEa mô phỏng', reason: 'Kiểm thử TEa của Glucose trong mô phỏng',
          effectiveDate: '2026-01-01', approvedDate: '2026-01-01', nextReviewDate: '2027-01-01',
          preparedBy: 'KTV A', approvedBy: 'Trưởng khoa' } });
        const testId = (await save('saveTest', { data: { name, instrumentId, unit, teaRefKey,
          tea: 10, teaSource: 'lab', operationalTeaSource: 'lab' } })).id;
        const lot1 = 'BIO-2611-L1', lot2 = 'BIO-2611-L2', lotIds = [];
        for (const [level, lotNo, mean, sd] of [[1, lot1, 5, 0.2], [2, lot2, 15, 0.5]]) {
          const qcLotId = (await save('saveLot', { data: { level, lotNo } })).id;
          lotIds.push(qcLotId);
          await save('saveTestLevel', { testId, data: { level, mean, sd, qcLotId } });
        }
        await save('saveLotGroup', { data: { name: 'Nhóm thử', lotIds } });
        await save('savePanel', { data: { name: 'Panel thử', instrumentId, testIds: [testId] } });
        if (needIqc) {
          for (let day = 1; day <= 30; day++) {
            const date = ym + '-' + String(day).padStart(2, '0');
            for (const [level, val] of [[1, day % 2 ? 4.9 : 5.1], [2, day % 2 ? 14.7 : 15.3]]) {
              await save('addPoint', { data: { testId, level, date, val } });
            }
          }
        }
        // Riêng ca tái hiện, quản trị viên tạm cũng phụ trách lịch.
        return { admin, tech: admin, today, ym, glucose: { name, instrumentName, instrumentId, testId, unit, lot1, lot2 } };
      }, duplicate);
      const context = { page, dir, lab };
      if (duplicate) await eqaFlow(context);
      const result = duplicate ? await eqaDuplicateFlow(context) : await eqaTimelineFlow(context, withProvider);
      assert.deepEqual(errors, []);
      return result;
    } finally {
      await app.close();
    }
  }

  const duplicate = await runBranch(true);
  duplicate.setup = 'Hai máy AU480-A và EasyLyte-B, tám xét nghiệm. Riêng Glucose chạy 30 ngày tháng 11/2026, hai mức luân phiên 4,90 và 5,10 mmol/L, 14,70 và 15,30 mmol/L. TEa 10%.';
  write('eqa-trung.json', duplicate);
  const withoutProvider = await runBranch(false);
  const withProvider = await runBranch(false, true);
  write('eqa-lich-ngay.json', {
    scope: 'Hai hồ sơ Electron tạm riêng, mỗi hồ sơ có hai máy và tám xét nghiệm giả lập. Chỉ thay đổi trường Đơn vị tổ chức khi lập lịch.',
    steps: [
      'Gọi eqaTimelineFlow trên hai hồ sơ mới, lần lượt với tham số thứ hai false và true.',
      'Lập lịch ĐỢT 10 năm 2026, máy AU480-A, loại mẫu Sinh hóa, ngày chạy 10/10, hạn 15/10. Nhập đúng tên chương trình như trên báo cáo. Lần thứ nhất bỏ trống Đơn vị tổ chức, lần thứ hai dùng đúng tên trong PDF.',
      'Nhập cùng PDF VEQAS mẫu 10-01 cho Glucose. Mở Lịch rồi Danh sách để đối chiếu trạng thái.',
      'Mở Báo cáo, chọn máy AU480-A. Nhập ngày nhận báo cáo 06/10/2026, ngày truyền đạt 20/09/2026. Thử ký, sửa ngày nhận thành 23/10, thử ký, sửa ngày truyền đạt thành 24/10, ký và đọc lại lịch sử.',
    ],
    withoutProvider, withProvider,
    unlinked: !withoutProvider.linked && withoutProvider.status === 'overdue' && withProvider.linked && withProvider.status === 'reported',
    datesAccepted: [withProvider, withoutProvider].every(r => r.current && r.communicationDate < r.receivedDate && r.receivedDate < r.reportDate),
    evidence: ['eqa-lich-trong', 'eqa-lich-khop', 'eqa-pdf', 'eqa-ngay'].map(name => 'minh-chung/' + name + '.png'),
  });
}
