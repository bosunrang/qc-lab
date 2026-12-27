// Mỗi trạm là một phiên HTTPS riêng, cùng ghi vào máy chủ Electron thử nghiệm.
import assert from 'node:assert/strict';

const checklist = {
  qcMaterial: { status: 'abnormal', note: 'Có bọt khí trong cốc mức 1, đã chuẩn bị lại.' },
  reagent: { status: 'ok', note: 'Hoá chất còn hạn, nhiệt độ bảo quản phù hợp.' },
  calibration: { status: 'ok', note: 'Đối chiếu nhật ký hiệu chuẩn.' },
  instrument: { status: 'ok', note: 'Máy không báo lỗi hút mẫu.' },
  environment: { status: 'ok', note: 'Không gián đoạn điện hoặc nước.' },
  operator: { status: 'ok', note: 'Đã rà soát thao tác hoàn nguyên.' },
  lotChange: { status: 'na', note: 'Không đổi lô hoá chất hoặc vật liệu.' },
};
const assessment = {
  errorNature: 'random', verificationMethod: 'Kiểm tra cốc mẫu và chạy lại hai mức QC trên cùng máy, cùng lô.',
  correctiveEvidence: 'Đổi cốc có bọt khí, lần 2 ghi nhận 5 và 15 mmol/L, cả hai mức bằng đích.',
  technicalConclusion: 'Sai lệch đơn lẻ đã hết sau thay cốc QC.', metricMode: 'not_applicable',
  metricReason: 'Một lần sai lệch ngẫu nhiên chưa đủ để ước lượng Bias.', unit: '', tea: null, teaSource: '',
  stableBias: null, incidentBias: null, postCorrectionBias: null, sd: null, sdSource: '', observedDispersion: null,
  sampleCount: null, meanResetDecision: 'not_applicable', meanResetReason: '', meanResetEvidence: '',
};

export async function nce({ main, stations, call, glucose, users, admin }) {
  const { testId, lot1, lot2 } = glucose;
  const date = (await call(main, 'getBusinessClock')).today;
  const ym = date.slice(0, 7);
  const trigger = { date, runId: '1' }, rerun = { date, runId: '2' };
  const actors = (await Promise.all(stations.map(page => call(page, 'currentUser'))));
  assert.deepEqual(actors.map(u => u.id), users.map(u => u.id));
  const writers = stations.filter((_, i) => actors[i].role === 'technician');
  assert.ok(writers.length >= 2);
  const [lead, second] = writers;
  const caller = page => actors[stations.indexOf(page)];
  const tech = caller(lead);
  const write = async (page, method, data, refusal) => {
    const result = await call(page, method, { data });
    if (refusal) {
      assert.equal(result.error?.code, refusal, method + ' · ' + JSON.stringify(result.error));
      return result.error;
    }
    assert.ok(result.ok, method + ' · ' + JSON.stringify(result.error));
    return result.data;
  };
  const races = [];
  // Lập yêu cầu đồng thời từ cùng một phiên bản. Kiểm tra cả mã lỗi từng trạm thua.
  const race = async (pages, method, input, expectedError) => {
    const start = performance.now();
    const results = await Promise.all(pages.map((page, i) => call(page, method, { data: input(i) })));
    const errors = results.filter(r => !r.ok).map(r => r.error);
    const winner = results.findIndex(r => r.ok);
    assert.equal(results.length - errors.length, 1, method + ' · ' + JSON.stringify(errors));
    assert.deepEqual(errors.map(e => e.code), Array(pages.length - 1).fill(expectedError), method);
    races.push({ method, requests: pages.length, accepted: 1, rejected: errors.length, expectedError,
      winner: pages[winner] === main ? admin.username : caller(pages[winner]).username,
      ms: Math.round(performance.now() - start) });
    return { dossier: results[winner].data, winner, errors };
  };
  const sameRun = r => r.test_id === testId && r.date === date && r.run_id === trigger.runId;
  const queue = async page => (await call(page, 'listNceQueue')).filter(sameRun);
  const cohorts = async page => (await call(page, 'listSigmaCohorts', testId, ym, [1, 2]))
    .filter(c => [lot1, lot2].includes(c.lot)).sort((a, b) => a.level - b.level)
    .map(c => ({ level: c.level, n: c.n, status: c.status, unresolved: c.outOfControl.unresolved, resolved: c.excluded.resolved }));
  const add = (page, run, level, val) => write(page, 'addPoint', { testId, ...run, level, val });
  const original = tech.capabilities;
  const required = [...new Set([...original, 'nce.release', 'nce.approve'])];
  const setRights = async capabilities => {
    const result = await call(main, 'setUserNceCapabilities', { id: tech.id, capabilities });
    assert.ok(result.ok, JSON.stringify(result.error));
  };
  const temporary = original.length !== required.length;
  if (temporary) await setRights(required);
  try {
    await Promise.all([add(lead, trigger, 1, 5.8), add(second, trigger, 2, 15)]);
    const initial = await queue(second);
    assert.equal(initial.length, 1);
    assert.equal(initial[0].record, null);
    assert.deepEqual(initial[0].rejected_levels.map(p => p.level), [1]);
    assert.ok(initial[0].rejected_levels[0].rules.includes('1-3s'));
    assert.ok((await call(main, 'getQcMonthlyReview', ym)).pending_runs.some(sameRun));

    const draft = { source: 'iqc', testId, trigger, detectedAt: date, ownerUserId: tech.id,
      description: 'Glucose mức 1 đạt 5,8 mmol/L (+4 SD), mức 2 trong giới hạn. Ngừng trả kết quả.',
      correction: 'Giữ kết quả, thay cốc có bọt khí và chuẩn bị lại vật liệu cùng lô.', holdResults: true };
    const created = await race(writers, 'createNce', () => draft, 'run-has-record');
    let dossier = created.dossier;
    const { id, nce_id: number, row_version: version } = dossier.record;
    assert.equal(dossier.record.reported_by_user_id, caller(writers[created.winner]).id);
    assert.equal(dossier.record.status, 'open');
    assert.ok(created.errors.every(e => e.message.includes(number)));
    assert.equal((await queue(main))[0].record.id, id);
    const source = JSON.parse(dossier.runs.find(run => run.role === 'trigger').snapshot_json);
    assert.deepEqual(source.points.map(p => [p.level, p.lot, p.val, p.verdict]),
      [[1, lot1, 5.8, 'rej'], [2, lot2, 15, 'ok']]);
    assert.ok(Math.abs(source.points[0].z - 4) < 1e-8);
    const occurrence = i => '07:00 phát hiện sai lệch, 07:05 thay cốc QC. Ghi nhận tại trạm ' + (i + 1) + '.';
    const updated = await race(writers, 'updateNce', i => ({ id, expectedVersion: version, patch: {
      checklist, containmentNote: 'Đã tạm giữ 6 kết quả Glucose và báo phụ trách ca.', occurredNote: occurrence(i),
    } }), 'stale');
    dossier = updated.dossier;
    const views = await Promise.all(writers.map(page => call(page, 'getNce', id)));
    for (const view of views) {
      assert.equal(view.record.occurred_note, occurrence(updated.winner));
      assert.equal(view.record.row_version, dossier.record.row_version);
    }

    const edit = async (method, fields = {}, refusal, page = lead) => {
      const result = await write(page, method, { id, expectedVersion: dossier.record.row_version, ...fields }, refusal);
      if (!refusal) dossier = result;
      return result;
    };
    const preview = run => write(lead, 'previewNceRelease', { id, rerun: run });
    assert.ok((await preview(trigger)).problems.some(p => p.code === 'rerun-is-failure'));
    const impact = { outcome: 'not_reported', resultCount: 6, description: 'Đối chiếu sổ ca mô phỏng, cả 6 kết quả đều được giữ.' };
    const unauthorized = writers.find(page => page !== lead && !caller(page).capabilities.includes('nce.release'));
    if (unauthorized) await edit('recordNcePatientImpact', { impact }, 'forbidden-patient-impact', unauthorized);
    await edit('recordNcePatientImpact', { impact });
    await add(second, rerun, 1, 5);
    const partial = await preview(rerun);
    assert.equal(partial.ok, false);
    assert.ok(partial.problems.some(p => p.code === 'rerun-missing-level' && p.message.includes('M2')));
    await add(lead, rerun, 2, 15);
    const complete = await preview(rerun);
    assert.equal(complete.ok, true);
    assert.deepEqual(complete.points.map(p => p.verdict), ['ok', 'ok']);
    assert.ok(complete.impact_problems.some(p => p.code === 'patient-impact-end'));
    await edit('recordNceTechnicalAssessment', { assessment });
    const release = { reason: 'QC lần 2 đạt hai mức sau khi thay cốc. Đã rà soát cả 6 kết quả giữ lại.', rerun };
    assert.match((await edit('releaseNce', { release }, 'gate')).message, /chưa tới lần rerun/);
    await edit('recordNcePatientImpact', { impact: { ...impact, description: 'Rà soát đến hết lần QC thứ 2, cả 6 kết quả vẫn được giữ.' } });
    await edit('releaseNce', { release });
    assert.equal(dossier.record.status, 'released');
    assert.deepEqual(dossier.suspect_window.rerun, rerun);
    await edit('submitNce', {}, 'gate');
    await edit('updateNce', { patch: { tier: 'low', tierReason: 'Sự cố đơn lẻ, khắc phục ngay và chưa trả kết quả.',
      riskSeverity: 1, riskProbability: 1, riskLevel: 'low', riskBasis: 'Tất cả kết quả còn được giữ và QC đã về đích.' } });
    await edit('submitNce');
    assert.equal(dossier.record.status, 'pending_approval');
    await edit('approveNce', {}, 'not-independent');
    const before = await cohorts(second);
    const pending = await call(main, 'getQcMonthlyReview', ym);
    assert.equal(pending.nce.find(r => r.nce_id === number)?.status, 'pending_approval');
    assert.equal(pending.pending_runs.some(sameRun), false);

    // Mô phỏng quản trị viên bấm duyệt hai lần trên cùng một phiên.
    const approved = await race([main, main], 'approveNce', () => ({
      id, expectedVersion: dossier.record.row_version, note: 'Đối chiếu đủ hai mức chạy lại và phạm vi rà soát 6 kết quả.',
    }), 'stale');
    dossier = approved.dossier;
    const closed = await Promise.all(writers.map(page => call(page, 'getNce', id)));
    for (const view of closed) {
      assert.equal(view.record.status, 'closed');
      assert.equal(view.record.qc_resolved, 1);
      assert.deepEqual(view.decisions.filter(d => d.type === 'approve').map(d => d.actor_user_id), [admin.id]);
      assert.deepEqual(view.decisions.filter(d => d.type === 'release').map(d => d.actor_user_id), [tech.id]);
    }
    assert.deepEqual(await queue(second), []);
    await edit('updateNce', { patch: { description: 'Thử chỉnh sửa sau khi đóng hồ sơ.' } }, 'status');
    const finalReview = await call(main, 'getQcMonthlyReview', ym);
    const daily = await call(second, 'queryIqcReport', { testId, from: date, to: date, withNce: true });
    assert.equal(finalReview.nce.find(r => r.nce_id === number)?.status, 'closed');
    assert.equal(daily.nce.find(r => r.nce_id === number)?.status, 'closed');
    const points = daily.points.filter(p => [trigger.runId, rerun.runId].includes(p.run_id) && !p.voided);
    assert.equal(points.length, 4);
    for (const level of [1, 2]) {
      const analysis = await call(second, 'analyzeLevel', testId, level);
      for (const p of points.filter(p => p.level === level)) {
        const wg = analysis.points.find(v => v.id === p.id);
        assert.equal(wg.accepted, p.run_id === rerun.runId);
        assert.equal(p.accepted, wg.accepted);
        assert.deepEqual(p.run_rejected_by, p.run_id === trigger.runId ? [1] : []);
        assert.equal(p.verdict, wg.verdict);
      }
    }
    const after = await cohorts(second);
    assert.equal(before.length, 2);
    assert.deepEqual(after.map(c => c.resolved), before.map(c => c.resolved + 1));
    assert.deepEqual(after.map(c => c.n), before.map(c => c.n - 1));
    return { date, number, status: dossier.record.status, races, synchronized: closed.length,
      decisions: dossier.decisions.map(d => d.type), held: impact.resultCount,
      blocked: { unauthorized: !!unauthorized, missingLevel: true, incompleteImpact: true,
        missingRisk: true, selfApproval: true, afterClose: true },
      sigma: { before, after },
      report: points.map(({ run_id, level, val, verdict, accepted }) => ({ run_id, level, val, verdict, accepted })) };
  } finally {
    if (temporary) await setRights(original);
  }
}
