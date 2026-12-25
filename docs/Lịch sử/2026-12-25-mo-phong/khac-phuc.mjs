// Hồ sơ nội kiểm trên máy mô phỏng. Các bước ghi đều đi qua IPC của Electron.
import assert from 'node:assert/strict';
import path from 'node:path';
import { ADMIN, TECH, bootstrapAndLogin, launchApp, login, openPage, seedOperationalTest } from '../../../app/e2e/helpers.mjs';

const assessment = {
  errorNature: 'random', verificationMethod: 'Kiểm tra cốc mẫu và chạy lại hai mức QC trên cùng máy, cùng lô.',
  correctiveEvidence: 'Đổi cốc có bọt khí, lần 2 ghi nhận 5 và 15 mmol/L, cả hai mức bằng đích.',
  technicalConclusion: 'Sai lệch đơn lẻ đã hết sau thay cốc QC.', metricMode: 'not_applicable',
  metricReason: 'Một lần sai lệch ngẫu nhiên chưa đủ để ước lượng Bias.', unit: '', tea: null, teaSource: '',
  stableBias: null, incidentBias: null, postCorrectionBias: null, sd: null, sdSource: '', observedDispersion: null,
  sampleCount: null, meanResetDecision: 'not_applicable', meanResetReason: '', meanResetEvidence: '',
};

export async function nceFlow({ page, dir, lab }) {
  const { admin, tech, glucose: { testId, name, lot1, lot2 }, date, runId, ym } = lab;
  const trigger = { date, runId }, rerun = { date, runId: '2' };
  const call = (method, ...args) => page.evaluate(([method, args]) => window.qcApi[method](...args), [method, args]);
  const write = async (method, input, refusal) => {
    const result = await call(method, input);
    if (refusal) {
      assert.equal(result.error?.code, refusal, method + ' · ' + JSON.stringify(result.error));
      return result.error;
    }
    assert.ok(result.ok, method + ' · ' + JSON.stringify(result.error));
    return result.data;
  };
  const switchTo = async user => {
    await page.getByRole('button', { name: 'Đăng xuất' }).first().click();
    await login(page, user);
    assert.equal((await call('currentUser')).id, user.id);
  };
  const queue = async () => (await call('listNceQueue')).filter(r => r.test_id === testId && r.date === date && r.run_id === runId);
  const cohorts = async () => (await call('listSigmaCohorts', testId, ym, [1, 2]))
    .filter(c => [lot1, lot2].includes(c.lot)).sort((a, b) => a.level - b.level)
    .map(c => ({ level: c.level, n: c.n, status: c.status, unresolved: c.outOfControl.unresolved, resolved: c.excluded.resolved }));
  const checks = [];
  const initial = await queue();
  assert.equal(initial.length, 1);
  assert.equal(initial[0].record, null);
  assert.deepEqual(initial[0].rejected_levels.map(p => p.level), [1]);
  assert.ok(initial[0].rejected_levels[0].rules.includes('1-3s'));
  const priorReview = await call('getQcMonthlyReview', ym);
  const pendingRun = r => r.test_id === testId && r.date === date && r.run_id === runId;
  assert.ok(priorReview.pending_runs.some(pendingRun));
  checks.push('Hàng chờ và biên bản tháng cùng ghi nhận một lần Glucose bị loại, mức 1 vi phạm 1-3s.');

  // Cấp cả hai quyền để kiểm tra ràng buộc duyệt độc lập ngay cả khi người lập có quyền duyệt.
  const original = (await call('listNceUsers')).find(u => u.id === tech.id).capabilities;
  const setRights = capabilities => write('setUserNceCapabilities', { id: tech.id, capabilities });
  await setRights(['nce.release', 'nce.approve']);
  try {
    await switchTo(tech);
    await openPage(page, 'Khắc phục sự cố');
    await page.getByRole('button', { name: /Lần chạy QC/ }).click();
    const row = page.getByRole('row', { name: ['Sự cố', name, date, runId].join(' '), exact: true });
    await row.getByRole('button', { name: 'Lập hồ sơ' }).waitFor();
    await page.screenshot({ path: path.join(dir, 'nce-hang-cho.png') });
    const draft = { source: 'iqc', testId, trigger, detectedAt: date, ownerUserId: tech.id,
      description: 'Glucose mức 1 đạt 5,8 mmol/L (+4 SD), mức 2 trong giới hạn. Ngừng trả kết quả.',
      correction: 'Giữ kết quả, loại lọ có bọt khí và chuẩn bị lại vật liệu cùng lô.', holdResults: true };
    let dossier = await write('createNce', { data: draft });
    const { id, nce_id: number } = dossier.record;
    const edit = async (method, fields = {}, refusal) => {
      const result = await write(method, { data: { id, expectedVersion: dossier.record.row_version, ...fields } }, refusal);
      if (!refusal) dossier = result;
      return result;
    };
    const preview = run => write('previewNceRelease', { data: { id, rerun: run } });
    assert.equal(dossier.record.detected_at, date);
    assert.equal(dossier.record.reported_by_user_id, tech.id);
    assert.equal(dossier.record.status, 'open');
    assert.equal((await queue())[0].record.id, id);
    const source = JSON.parse(dossier.runs.find(run => run.role === 'trigger').snapshot_json);
    assert.deepEqual(source.points.map(p => [p.level, p.lot, p.val, p.verdict]), [[1, lot1, 5.8, 'rej'], [2, lot2, 15, 'ok']]);
    assert.ok(Math.abs(source.points[0].z - 4) < 1e-8);
    const duplicate = await write('createNce', { data: draft }, 'run-has-record');
    assert.ok(duplicate.message.includes(number));
    const ownRun = await preview(trigger);
    assert.ok(ownRun.problems.some(p => p.code === 'rerun-is-failure'));
    checks.push('Hồ sơ hồi cứu giữ cả hai mức, từ chối lập trùng và dùng lần bị loại làm bằng chứng xác minh.');

    const checklist = {
      qcMaterial: { status: 'abnormal', note: 'Có bọt khí trong cốc mức 1, đã chuẩn bị lại.' },
      reagent: { status: 'ok', note: 'Hoá chất còn hạn, nhiệt độ bảo quản phù hợp.' },
      calibration: { status: 'ok', note: 'Đối chiếu nhật ký hiệu chuẩn.' },
      instrument: { status: 'ok', note: 'Máy không báo lỗi hút mẫu.' },
      environment: { status: 'ok', note: 'Không gián đoạn điện hoặc nước.' },
      operator: { status: 'ok', note: 'Đã rà soát thao tác hoàn nguyên.' },
      lotChange: { status: 'na', note: 'Không đổi lô hoá chất hoặc vật liệu.' },
    };
    const firstVersion = dossier.record.row_version;
    await edit('updateNce', { patch: { checklist,
      containmentNote: 'Đã tạm giữ 6 kết quả Glucose từ lần QC đạt gần nhất và báo phụ trách ca.',
      occurredNote: '07:00 phát hiện sai lệch, 07:05 thay cốc QC, 07:15 xác minh hai mức.' } });
    await edit('updateNce', { expectedVersion: firstVersion, patch: { description: 'Dữ liệu từ phiên chỉnh sửa cũ.' } }, 'stale');
    const impact = { outcome: 'not_reported', resultCount: 6, description: 'Đối chiếu sổ ca mô phỏng, cả 6 kết quả đều được giữ.' };
    await edit('recordNcePatientImpact', { impact: { ...impact, outcome: 'not_applicable' } }, 'outcome-not-applicable');
    await edit('recordNcePatientImpact', { impact });

    // Tách hai lượt nhập để kiểm tra cả cảnh báo trên Tổng quan trong thời gian chờ mức 2.
    const addLevel = (level, val) => write('addPoint', { data: { testId, ...rerun, level, val } });
    await addLevel(1, 5);
    const partial = await preview(rerun);
    assert.equal(partial.ok, false);
    assert.ok(partial.problems.some(p => p.code === 'rerun-missing-level' && p.message.includes('M2')));
    const summary = (await call('listTestSummaries')).find(s => s.testId === testId);
    const waiting = summary.levels.find(l => l.level === 2);
    assert.equal(waiting.latest.runId, runId);
    assert.deepEqual(waiting.latestRunRejectedBy, [1]);
    await addLevel(2, 15);
    const complete = await preview(rerun);
    assert.equal(complete.ok, true);
    assert.deepEqual(complete.points.map(p => p.verdict), ['ok', 'ok']);
    assert.ok(complete.impact_problems.some(p => p.code === 'patient-impact-end'));
    checks.push('Khi chỉ chạy lại mức 1, Tổng quan vẫn nhận diện mức 2 thuộc lần bị loại. Xem trước báo thiếu mức 2.');
    await edit('recordNceTechnicalAssessment', { assessment });
    const release = { reason: 'QC lần 2 đạt hai mức sau khi thay cốc. Đã rà soát cả 6 kết quả giữ lại.', rerun };
    const shortReview = await edit('releaseNce', { release }, 'gate');
    assert.match(shortReview.message, /chưa tới lần rerun/);
    await edit('recordNcePatientImpact', { impact: { ...impact, description: 'Rà soát đến hết lần QC thứ 2, cả 6 kết quả vẫn được giữ.' } });
    await edit('releaseNce', { release });
    assert.equal(dossier.record.status, 'released');
    assert.deepEqual(dossier.suspect_window.rerun, rerun);
    checks.push('Hai mức đạt vẫn bị chặn nếu đánh giá ảnh hưởng chưa bao phủ lần 2. Rà soát lại 6 kết quả mới cho hoạt động trở lại.');
    await edit('submitNce', {}, 'gate');
    await edit('updateNce', { patch: { tier: 'low', tierReason: 'Sự cố đơn lẻ, khắc phục ngay và chưa trả kết quả.',
      riskSeverity: 1, riskProbability: 1, riskLevel: 'low', riskBasis: 'Tất cả kết quả còn được giữ và QC đã về đích.' } });
    await edit('submitNce');
    assert.equal(dossier.record.status, 'pending_approval');
    assert.equal(dossier.can.approve, false);
    const selfApproval = await edit('approveNce', {}, 'not-independent');
    const pendingQueue = await queue();
    assert.equal(pendingQueue[0].record.id, id);
    checks.push('Hồ sơ thiếu phân tầng chưa được nộp. Kỹ thuật viên có quyền duyệt vẫn không thể tự duyệt hồ sơ mình lập.');
    await switchTo(admin);
    const before = await cohorts();
    const pending = await call('getQcMonthlyReview', ym);
    assert.equal(pending.nce.find(r => r.nce_id === number)?.status, 'pending_approval');
    assert.equal(pending.pending_runs.some(pendingRun), false);

    // Duyệt bằng giao diện để xác nhận hồ sơ hiện đúng trong danh sách của người duyệt.
    await openPage(page, 'Khắc phục sự cố');
    await page.getByRole('group', { name: 'Lọc hồ sơ' }).getByRole('button', { name: /Chờ duyệt/ }).click();
    await page.locator('table.nce-table tbody tr', { hasText: number }).getByRole('button', { name: 'Mở hồ sơ' }).click();
    const review = page.getByRole('region', { name: 'Nộp duyệt và phê duyệt' });
    await review.locator('#revNote').fill('Đã đối chiếu lần bị loại, hai mức chạy lại và phạm vi rà soát 6 kết quả.');
    await review.getByRole('button', { name: 'Duyệt đóng hồ sơ', exact: true }).click();
    await page.getByRole('heading', { name: 'Đã duyệt đóng hồ sơ', exact: true }).waitFor();
    await page.screenshot({ path: path.join(dir, 'nce-da-dong.png') });
    dossier = await call('getNce', id);
    assert.equal(dossier.record.status, 'closed');
    assert.equal(dossier.record.qc_resolved, 1);
    assert.equal(dossier.decisions.find(d => d.type === 'approve').actor_user_id, admin.id);
    assert.equal(dossier.decisions.find(d => d.type === 'release').actor_user_id, tech.id);
    const closedQueue = await queue();
    assert.deepEqual(closedQueue, []);
    await edit('updateNce', { patch: { description: 'Thử chỉnh sửa sau khi đóng hồ sơ.' } }, 'status');
    checks.push('Quản trị viên đã duyệt độc lập trên giao diện, hồ sơ rời hàng chờ và bị khoá sửa.');

    const after = await cohorts();
    const finalReview = await call('getQcMonthlyReview', ym);
    const daily = await call('queryIqcReport', { testId, from: date, to: date, withNce: true });
    assert.equal(finalReview.nce.find(r => r.nce_id === number)?.status, 'closed');
    assert.equal(daily.nce.find(r => r.nce_id === number)?.status, 'closed');
    const points = daily.points.filter(p => [runId, rerun.runId].includes(p.run_id) && !p.voided);
    assert.equal(points.length, 4);
    for (const level of [1, 2]) {
      const analysis = await call('analyzeLevel', testId, level);
      for (const p of points.filter(p => p.level === level)) {
        const wg = analysis.points.find(v => v.id === p.id);
        assert.equal(wg.accepted, p.run_id === rerun.runId);
        assert.equal(p.accepted, wg.accepted);
        assert.deepEqual(p.run_rejected_by, p.run_id === runId ? [1] : []);
        assert.equal(p.verdict, wg.verdict);
      }
    }
    checks.push('Báo cáo ngày và Westgard giữ đủ 4 điểm. Cả hai mức lần 1 bị loại khỏi thống kê, cả hai mức lần 2 được tính.');
    assert.equal(before.length, 2);
    assert.deepEqual(after.map(c => c.resolved), [1, 1]);
    assert.deepEqual(after.map(c => c.n), before.map(c => c.n - 1));
    checks.push('Sau khi đóng hồ sơ, Sigma loại đúng một điểm của lần bị loại ở mỗi mức.');
    return { checks, number, status: dossier.record.status, detectedAt: dossier.record.detected_at,
      createdAt: dossier.record.created_at, dueDate: dossier.record.due_date, tier: dossier.record.tier,
      decisions: dossier.decisions.map(d => ({ type: d.type, by: d.actor_name, at: d.decided_at })),
      suspectWindow: dossier.suspect_window,
      reviewed: dossier.decisions.filter(d => d.type === 'patient_impact').map(d => {
        const { resultCount, coverage } = JSON.parse(d.payload_json);
        return { resultCount, through: coverage.through };
      }),
      queue: { initial: initial.length, pending: pendingQueue.length, closed: closedQueue.length },
      refusals: { duplicate, missingLevel: partial.problems, shortReview, selfApproval },
      sigma: { before, after },
      report: points.map(({ run_id, level, val, verdict, accepted }) => ({ run_id, level, val, verdict, accepted })) };
  } finally {
    if ((await call('currentUser'))?.id !== admin.id) await switchTo(admin);
    await setRights(original);
  }
}

// Ca biên độc lập với mô phỏng chính. Mỗi lần gọi mở và đóng riêng một hồ sơ Electron tạm.
// Đối chứng bằng 17,1 mmol/L để mức 2 cũng tự vi phạm 1-3s.
export async function nceLateLevel(value = 15, dir) {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    const tech = { ...TECH };
    const date = '2026-11-18', ym = date.slice(0, 7);
    const trigger = { date, runId: '1' }, rerun = { date, runId: '2' };
    const call = (method, ...args) => page.evaluate(([method, args]) => window.qcApi[method](...args), [method, args]);
    const write = async (method, data) => {
      const result = await call(method, { data });
      assert.ok(result.ok, method + ' · ' + JSON.stringify(result.error));
      return result.data;
    };
    const add = (run, level, val) => write('addPoint', { testId, ...run, level, val });
    await write('createUser', { ...tech, role: 'technician', capabilities: ['nce.approve'] });
    const owner = await call('currentUser');
    // 29 ngày liên tục cộng lần chạy lại đạt tạo nhóm đủ 30 điểm ở mỗi mức.
    for (let i = 29; i >= 1; i--) {
      const run = { date: new Date(Date.UTC(2026, 10, 18 - i)).toISOString().slice(0, 10), runId: '1' };
      await add(run, 1, i % 2 ? 4.95 : 5.05);
      await add(run, 2, i % 2 ? 15.1 : 14.9);
    }
    await add(trigger, 1, 5.8);
    const draft = { source: 'iqc', testId, trigger, detectedAt: date, ownerUserId: owner.id,
      description: 'Glucose mức 1 ở +4 SD, mức 2 chưa nhập.',
      correction: 'Tạm giữ kết quả và thay cốc có bọt khí.', holdResults: true };
    let dossier = await write('createNce', draft);
    const edit = async (method, fields) => {
      const { id, row_version: expectedVersion } = dossier.record;
      dossier = await write(method, { id, expectedVersion, ...fields });
    };
    const checklist = Object.fromEntries(['instrument', 'operator', 'reagent', 'calibration', 'environment', 'lotChange']
      .map(key => [key, { status: 'ok', note: '' }]));
    checklist.qcMaterial = { status: 'abnormal', note: 'Đã thay cốc mức 1 có bọt khí.' };
    const switchTo = async user => {
      await page.getByRole('button', { name: 'Đăng xuất' }).first().click();
      await login(page, user);
    };
    const finish = async supplementary => {
      await edit('updateNce', { patch: { checklist, containmentNote: 'Giữ 6 kết quả và báo phụ trách ca.',
        occurredNote: '07:05 đã thay cốc QC.', tier: 'low', tierReason: 'Lỗi đơn lẻ do cốc mẫu có bọt khí.',
        riskSeverity: 1, riskProbability: 1, riskBasis: 'Chưa trả kết quả.', riskLevel: 'low' } });
      if (!supplementary) {
        await add(rerun, 1, 5);
        await add(rerun, 2, 15);
      }
      await edit('recordNcePatientImpact', { impact: { outcome: 'not_reported', resultCount: 6, description: 'Đã rà soát 6 kết quả giữ lại.' } });
      await edit('recordNceTechnicalAssessment', { assessment });
      await edit('releaseNce', { release: { rerun, reason: 'Hai mức nội kiểm đã về đích.' } });
      await edit('submitNce');
      await switchTo(tech);
      await edit('approveNce', { note: 'Đã đối chiếu hai mức xác minh và phạm vi giữ kết quả.' });
      assert.equal(dossier.record.status, 'closed');
    };
    await finish(false);
    const signed = dossier;
    const snapshot = async () => {
      const monthly = await call('getQcMonthlyReview', ym);
      const sigma = await call('listSigmaCohorts', testId, ym, [1, 2]);
      const queue = await call('listNceQueue');
      const level = (await call('queryPoints', testId, 2)).find(p => p.run_id === trigger.runId && p.date === date);
      return {
        queue: queue.map(r => ({ date: r.date, runId: r.run_id, levels: r.rejected_levels.map(p => p.level) })),
        monthly: { pending: monthly.pending_runs.length, open: monthly.open_items, nce: monthly.nce.map(r => r.status) },
        sigma: sigma.map(c => ({ level: c.level, n: c.n, excluded: c.excluded.resolved, unresolved: c.outOfControl.unresolved, status: c.status })),
        level2: level ? { val: level.val, verdict: level.verdict, accepted: level.accepted, runRejectedBy: level.runRejectedBy } : null,
      };
    };
    const before = await snapshot();
    assert.deepEqual(before.sigma.map(c => [c.n, c.status]), [[30, 'eligible'], [30, 'eligible']]);
    await add(trigger, 2, value);
    const after = await snapshot();
    assert.equal(after.monthly.pending, 1);
    assert.deepEqual(after.queue, [{ ...trigger, levels: [2] }]);
    assert.equal(after.sigma[1].unresolved, 1);
    assert.equal(after.sigma[1].status, 'out-of-control');
    await switchTo(ADMIN);
    await openPage(page, 'Khắc phục sự cố');
    await page.getByRole('button', { name: /Lần chạy QC/ }).click();
    const tag = page.locator('.nce-queue-item .tag').first();
    const label = await tag.innerText();
    assert.match(label, value === 15 ? /M2 bổ sung \(loại theo M1\)/ : /M2.*1-3s/);
    if (dir) await page.screenshot({ path: path.join(dir, 'nce-muc-muon-' + value + '.png') });
    dossier = await write('createNce', { ...draft, description: 'Đề nghị rà soát kết quả mức 2 bổ sung sau khi ký.' });
    assert.equal(JSON.parse(dossier.revisions[0].changes_json).supplements, signed.record.nce_id);
    assert.equal((await snapshot()).sigma[1].unresolved, 1);
    await finish(true);
    const reviewed = await snapshot();
    assert.equal(reviewed.monthly.pending, 0);
    assert.deepEqual(reviewed.queue, []);
    assert.deepEqual(reviewed.sigma.map(c => [c.n, c.status, c.excluded]), [[30, 'eligible', 1], [30, 'eligible', 1]]);
    const original = await call('getNce', signed.record.id);
    assert.deepEqual(original.runs, signed.runs);
    assert.deepEqual(original.decisions, signed.decisions);
    assert.deepEqual(errors, []);
    return { number: signed.record.nce_id, trigger, rerun, before, after, label,
      supplement: { number: dossier.record.nce_id, status: dossier.record.status }, reviewed };
  } finally {
    await app.close();
  }
}
