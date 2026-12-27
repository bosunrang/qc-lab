import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { parseEqaPdfReport } from '../../../app-dist/main/domain/eqa/pdf-report.js';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

async function readReport(sample, year) {
  const { name: fileName, buffer } = veqas(sample, year);
  const sha256 = createHash('sha256').update(buffer).digest('hex');
  const task = getDocument({ data: new Uint8Array(buffer), useSystemFonts: true });
  try {
    const doc = await task.promise;
    const { items } = await (await doc.getPage(1)).getTextContent();
    const pages = [items.filter(i => i.str?.trim()).map(i => ({ str: i.str, x: i.transform[4], y: i.transform[5] }))];
    const { info } = await doc.getMetadata();
    const creationDate = info.CreationDate.replace(/^D:(\d{4})(\d{2})(\d{2}).*$/, '$1-$2-$3');
    const parsed = parseEqaPdfReport({ fileName, pages, creationDate });
    assert.deepEqual(parsed.errors, []);
    return { ...parsed, file: { fileName, sha256, creationDate } };
  } finally {
    await task.destroy();
  }
}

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

const ok = (r, label) => {
  assert.equal(r?.ok, true, label + ' ' + JSON.stringify(r?.error));
  return r.data;
};

function oneWinner(results, code) {
  const errors = results.filter(r => !r.ok).map(r => r.error.code);
  assert.deepEqual(errors, [code]);
  return results.find(r => r.ok).data;
}

function verifyBias(bias, samples) {
  const values = samples.map(s => s.bias);
  const avg = a => a.reduce((sum, x) => sum + x, 0) / a.length;
  const mean = avg(values);
  const rms = Math.sqrt(avg(values.map(v => v * v)));
  assert.equal(bias.n, values.length);
  assert.deepEqual(bias.included.map(s => s.resultId).sort(), samples.map(s => s.id).sort());
  close(bias.mean, mean, 'Bias có dấu');
  close(bias.rms, rms, 'Bias RMS');
  if (values.length > 1) {
    const sem = Math.sqrt(avg(values.map(v => (v - mean) ** 2)) / (values.length - 1));
    close(bias.sem, sem, 'Sai số chuẩn Bias');
  }
  return { mean, rms, n: bias.n, sem: bias.sem };
}

export async function eqa({ main, stations, call, to, glucose }) {
  const { testId, instrumentId, instrumentName, unit } = glucose;
  const year = Number(to.slice(0, 4));
  const techs = stations.slice(0, 5);
  const pair = techs.slice(0, 2);
  assert.equal(pair.length, 2);
  const operators = await Promise.all(techs.map(p => call(p, 'currentUser')));
  const save = async (p, method, data) => ok(await call(p, method, { data }), method);
  const rounds = [];
  let programId;
  const signs = [2, -1, 1, -2, 1, 2, -1, 1, -1, 2, -1, 2];

  for (const [i, bias] of signs.entries()) {
    const no = String(i + 1).padStart(2, '0');
    const period = year + '-' + no;
    const assigned = [5, 10, 15][i % 3];
    const sample = { no, assigned, result: +(assigned * (1 + bias / 100)).toFixed(2), sigmaP: assigned * 0.04, z: bias / 4 };
    const { round, rows, file, reportDateFromFile } = await readReport(sample, year);
    const { program, provider, reportDate, reportCode, assignedLevel } = round;
    assert.equal(reportDate, period + '-23');
    const p = techs[i % techs.length];
    const assigneeId = operators[i % techs.length].id;
    const schedule = await save(p, 'saveEqaSchedule', {
      ...(programId ? { programId } : { programName: program, provider }), year, round: no,
      sampleType: 'Sinh hóa', receiveDate: period + '-07', runDate: period + '-10', dueDate: period + '-15',
      assigneeId, instrumentIds: [instrumentId], note: 'Huyết thanh mô phỏng, Glucose',
    });
    programId = schedule.program_id;
    assert.equal(schedule.assignee_id, assigneeId);
    const submit = { data: { id: schedule.id, changes: [{ instrumentId, expectedSubmittedAt: '', submitted: true }] } };
    const submitted = await Promise.all(pair.map(page => call(page, 'markEqaSubmitted', submit)));
    assert.equal(oneWinner(submitted, 'stale').status, 'submitted');

    // Chọn ánh xạ một lần. Các đợt sau buộc dùng đúng ánh xạ đã lưu của chương trình.
    const data = {
      round, rows: rows.map(r => ({ ...r, instrument: instrumentName })), source: 'pdf', sourceName: file.fileName,
      sourceFiles: [{ ...file, report: { instrumentId, samples: [no + '-01'], reportDate, reportCode, assignedLevel, reportDateFromFile } }],
      ...(!i ? { mappings: [{ code: 'GLUC', instrument: instrumentName, testId }] } : {}),
    };
    const preview = await save(p, 'previewEqaImport', data);
    assert.equal(preview.blocking, 0, JSON.stringify([preview.round_errors, preview.rows]));
    assert.equal(preview.pairs[0].test_id, testId);
    data.expectedMappingFingerprint = preview.mapping_fingerprint;
    const imports = await Promise.all((i ? pair : [p]).map(page => save(page, 'importEqaRound', data)));
    const { round: stored, results, decisions } = imports[0];
    assert.ok(imports.every(r => r.round.id === stored.id && r.round.version === 1));
    assert.equal(stored.program_id, programId);
    assert.equal(stored.report_date, reportDate);
    assert.equal(stored.accept_pct, 100);
    const payloads = decisions.filter(d => d.type === 'import');
    assert.equal(payloads.length, 1);
    assert.equal(JSON.parse(payloads[0].payload_json).sourceFiles[0].sha256, file.sha256);
    assert.equal(results.length, 1);
    const [r] = results;
    assert.deepEqual([r.test_id, r.instrument_id, r.unit, r.sample], [testId, instrumentId, unit, no + '-01']);
    assert.deepEqual([r.result, r.assigned, r.sigma_p], [sample.result, assigned, sample.sigmaP]);
    assert.deepEqual([r.provider_check, r.class, r.tea_pct, r.within_tea], ['match', 'ok', 10, true]);
    close(r.z, (sample.result - assigned) / sample.sigmaP, 'z tính lại');
    close(r.z_official, sample.z, 'z theo PDF');
    close(r.pct, bias, 'Sai lệch phần trăm');

    const scope = { programId, year, instrumentId, roundId: stored.id };
    let report = await call(main, 'getEqaReport', scope);
    assert.equal(report.requires_investigation, false);
    for (const kind of ['preliminary_review', 'analysis_review']) {
      const before = report.reviews[0]?.id ?? '';
      const review = { scope, kind, expectedReviewId: before, expectedFingerprint: report.fingerprint,
        conclusion: 'Đã đối chiếu kết quả Glucose của mẫu ' + r.sample + ', đạt yêu cầu mô phỏng.',
        communication: 'Đã thông báo và trao đổi với tổ sinh hóa mô phỏng.',
        communicationDate: reportDate, receivedDate: reportDate, warningNote: '', nextReviewDate: '',
        assessment: 'appropriate', carDecision: 'not_required', alternatives: [] };
      report = await save(main, 'reviewEqaReport', review);
      assert.equal(report.reviews[0].kind, kind);
      assert.equal(report.reviews[0].current, true);
      if (kind === 'analysis_review') assert.equal(report.reviews[0].preliminary_id, before);
    }
    const history = await call(techs[(i + 1) % techs.length], 'getEqaReport', scope, report.reviews[0].id);
    assert.equal(history.reviews.filter(v => v.current).length, 2);
    assert.equal(history.rounds[0].results[0].result, sample.result);
    rounds.push({ period, bias, id: r.id });
  }
  const workload = await call(pair[0], 'getEqaWorkload', { programId, year, instrumentId });
  assert.deepEqual(workload.rounds.map(r => r.state), rounds.map(() => 'analysis'));
  assert.equal(workload.required + workload.ongoing, 0);
  const schedules = (await call(pair[1], 'listEqaSchedule')).filter(s => s.program_id === programId);
  assert.equal(schedules.length, rounds.length);
  assert.ok(schedules.every(s => s.status === 'reported' && s.instruments[0].reported));
  const cohortMap = new Map();
  const biasAt = (p, period, months, level = 1) => call(p, 'getSigmaEqaBias', testId, period, level, months);
  const shared = (selected, months) => ({
    eqaWindowMonths: months, sharedEqaRounds: selected.included.map(s => ({
      lab: s.result, target: s.assigned, eqaResultId: s.resultId, label: s.label,
    })),
  });
  const last = rounds.at(-1).period;
  for (const [i, { period }] of rounds.entries()) {
    const p = techs[i % techs.length];
    const [eligible, selected] = await Promise.all([
      call(p, 'listSigmaCohorts', testId, period, [1, 2]),
      biasAt(techs[(i + 1) % techs.length], period, 3),
    ]);
    verifyBias(selected, rounds.slice(0, i + 1).slice(-3));
    const cohorts = [glucose.lot1, glucose.lot2].map((lot, j) => eligible.find(c => c.lot === lot && c.level === j + 1));
    assert.ok(cohorts.every(c => c?.n > 1 && c.cv > 0 && c.fingerprint), 'Dữ liệu IQC ' + period);
    cohortMap.set(period, cohorts);
    const levels = cohorts.map(c => ({ level: c.level, targetMean: c.targetMean, cvSource: 'iqc-cohort',
      sourceLot: c.lot, refreshCohort: true, cohortReviewed: true, cohortFingerprint: c.fingerprint }));
    const data = { testId, period, teaSource: 'lab', tea: 10, createOnly: true, levels, ...shared(selected, 3) };
    const created = await Promise.all(pair.map(page => call(page, 'saveSigmaPeriod', data)));
    oneWinner(created, 'duplicate-period');
  }
  const windows = [1, 3, 6, 12];
  const checks = await Promise.all(windows.map((w, i) => biasAt(techs[i % techs.length], last, w, i % 2 + 1)));
  const bias = checks.map((s, i) => verifyBias(s, rounds.slice(-windows[i])));
  // Hai người cùng mở tháng 12, áp dụng hai cửa sổ Bias khác nhau trên cùng phiên bản.
  const read = p => call(p, 'listSigmaPeriods', testId, 'operational');
  const current = (await read(main)).find(s => s.period === last);
  const writes = await Promise.all(pair.map((page, i) => call(page, 'saveSigmaPeriod', {
    testId, period: last, expectedRevision: current.revision, teaSource: 'lab', tea: 10,
    levels: current.levels.map(l => ({ level: l.level, tea: l.teaSnapshot, targetMean: l.targetMean,
      cv: l.cv, cvSource: l.cvSource, cohortN: l.cohortN, cohortStatus: l.cohortStatus, sourceLot: l.sourceLot,
      sourceStart: l.sourceStart, sourceEnd: l.sourceEnd, biasEqa: l.biasEqa, eqaRounds: l.eqaRounds,
      uCref: l.uCref, uCal: l.uCal, muBiasMode: l.muBiasMode })),
    ...shared(checks[2 + i], windows[2 + i]),
  })));
  const winner = oneWinner(writes, 'stale-sigma-period');
  const finalWindow = windows[2 + writes.findIndex(r => r.ok)];
  const saved = await read(main);
  assert.equal(saved.length, rounds.length);
  assert.equal(saved.find(p => p.period === last).revision, winner.revision);
  const replicas = await Promise.all(stations.map(read));
  for (const periods of replicas) assert.deepEqual(periods.map(s => s.revision), saved.map(s => s.revision));
  const levels = [];
  for (const [i, { period }] of rounds.entries()) {
    const record = saved.find(p => p.period === period);
    const months = period === last ? finalWindow : 3;
    const samples = rounds.slice(0, i + 1).slice(-months);
    const expected = verifyBias(await biasAt(main, period, months), samples);
    assert.equal(record.levels.length, 2);
    for (const l of record.levels) {
      const c = cohortMap.get(period).find(c => c.level === l.level);
      assert.deepEqual([l.tea, l.cvSource, l.sourceLot, l.cohortN, l.cohortReviewed], [10, 'iqc-cohort', c.lot, c.n, true]);
      close(l.cv, c.cv, 'CV theo lô');
      close(l.biasEqa, expected.mean, 'Bias dùng tính Sigma');
      close(l.biasRms, expected.rms, 'Bias RMS dùng tính MU');
      close(l.sigma.sigma, (10 - Math.abs(expected.mean)) / c.cv, 'Sigma theo mức');
      assert.equal(l.eqaWindowMonths, months);
      assert.deepEqual(l.eqaRounds.map(r => r.eqaResultId).sort(), samples.map(r => r.id).sort());
      levels.push({ period, level: l.level, n: c.n, cv: l.cv, sigma: l.sigma.sigma });
    }
  }
  return {
    scheduled: schedules.length, analysis: workload.rounds.length, signatures: rounds.length * 2,
    staleSubmissions: rounds.length, simultaneousPdfReplays: rounds.length - 1,
    sigmaPeriods: saved.length, sigmaLevels: levels.length, rejectedDuplicatePeriods: rounds.length,
    staleSigmaEdits: 1, stationsChecked: replicas.length, bias, finalWindow, december: levels.slice(-2),
  };
}

