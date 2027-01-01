import assert from 'node:assert/strict';
import test, { before, after } from 'node:test';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';

let server, dashboard, entry, eqa, report, manage, users, settings, reagent, sigma, sigmaShared;
before(async () => {
  server = await createServer({ configFile: false, root: fileURLToPath(new URL('../renderer', import.meta.url)), logLevel: 'error',
    appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] } });
  ({ useDashboardStore: dashboard } = await server.ssrLoadModule('/store/dashboard-store.ts'));
  ({ useEntryStore: entry } = await server.ssrLoadModule('/store/entry-store.ts'));
  ({ useEqaStore: eqa } = await server.ssrLoadModule('/store/eqa-store.ts'));
  ({ useManageStore: manage } = await server.ssrLoadModule('/store/manage-store.ts'));
  ({ useUsersStore: users } = await server.ssrLoadModule('/store/users-store.ts'));
  ({ useSettingsStore: settings } = await server.ssrLoadModule('/store/settings-store.ts'));
  ({ useReagentStore: reagent } = await server.ssrLoadModule('/store/reagent-store.ts'));
  ({ useSigmaStore: sigma } = await server.ssrLoadModule('/store/sigma-store.ts'));
  sigmaShared = await server.ssrLoadModule('/pages/sigma/shared.ts');
  ({ useReportStore: report } = await server.ssrLoadModule('/store/report-store.ts'));
});
after(async () => { await server?.close(); });

test('Báo cáo chỉ nhận danh sách kỳ khoá mới nhất và mở lại thao tác tải sau lỗi', async t => {
  const pending = setup(t, 'listPeriodLocks');
  const { loadLocks } = report.getState();
  const old = loadLocks(), current = loadLocks();
  pending[1].resolve([{ ym: '2026-10' }]);
  pending[0].resolve([]);
  await Promise.all([old, current]);
  assert.equal(report.getState().locks[0].ym, '2026-10');
  const failure = loadLocks();
  pending[2].reject(new Error('Không kết nối'));
  await failure;
  assert.equal(report.getState().locksLoading, false);
  assert.match(report.getState().locksError, /Không kết nối/);
  const retry = loadLocks();
  pending[3].resolve([]);
  await retry;
  assert.equal(report.getState().locksError, '');
  assert.deepEqual(report.getState().locks, []);
});

function setup(t, method) {
  const previousWindow = globalThis.window;
  const pending = [];
  globalThis.window = { qcApi: {
    listTestSummaries: async () => [], listNceSummary: async () => [], listLots: async () => [],
    listTests: async () => [{ id: 'old', active: 1 }, { id: 'new', active: 1 }],
    listPanels: async () => [{ active: 1, testIds: ['old', 'new'] }],
    listEqaRounds: async () => [], listEqaSchedule: async () => [], listEqaPrograms: async () => [],
    [method]: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
  } };
  dashboard.setState({ testSummaries: [], overdueActions: [], loading: true, error: null });
  eqa.setState({ rounds: [], schedule: [], programs: [], loading: false, loaded: false, error: '' });
  entry.getState().resetTestData();
  report.setState({ review: null, reviewLoading: false });
  t.after(() => { globalThis.window = previousWindow; });
  return pending;
}
test('Six Sigma: lần tải bị thay thế chờ lần tải mới nhất trước khi báo xong', async t => {
  const pending = setup(t, 'listSigmaPeriods');
  globalThis.window.qcApi.listTestLevels = async () => [];
  sigma.setState({ testId: '', ready: false, periods: [] });
  const { loadPeriods } = sigma.getState();
  let finished = false;
  const old = loadPeriods('A').then(() => { finished = true; });
  const current = loadPeriods('A');
  pending[0].resolve([{ id: 'p', testId: 'A', revision: 'cũ' }]);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(finished, false);
  pending[1].resolve([{ id: 'p', testId: 'A', revision: 'mới' }]);
  await Promise.all([old, current]);
  assert.equal(sigma.getState().periods[0].revision, 'mới');
});

test('Cấu hình giữ mức mới nhất của từng xét nghiệm khi tải song song', async t => {
  const pending = setup(t, 'listTestLevels');
  const old = manage.getState().loadLevels('A');
  const other = manage.getState().loadLevels('B');
  const next = manage.getState().loadLevels('A');
  pending[2].resolve([2]); pending[1].resolve([3]); pending[0].resolve([1]);
  await Promise.all([old, other, next]);
  assert.deepEqual(manage.getState().levelsByTestId.A, [2]);
  assert.deepEqual(manage.getState().levelsByTestId.B, [3]);
});

test('Người dùng bỏ phản hồi cũ, báo lỗi quyền và tải lại được', async t => {
  const pending = setup(t, 'listUsers');
  const old = users.getState().load();
  const next = users.getState().load();
  pending[1].resolve({ ok: false, error: { message: 'Không có quyền' } });
  pending[0].resolve({ ok: true, data: [{ id: 'old' }] });
  await Promise.all([old, next]);
  assert.equal(users.getState().loadState, 'error');
  assert.deepEqual(users.getState().users, []);
  const retry = users.getState().load();
  pending[2].resolve({ ok: true, data: [{ id: 'new' }] });
  await retry;
  assert.equal(users.getState().loadError, '');
  assert.equal(users.getState().users[0].id, 'new');
});

test('Người dùng giữ danh sách khi mất kết nối lúc tải lại, nhưng xoá khi bị từ chối quyền', async t => {
  const pending = setup(t, 'listUsers');
  users.setState({ users: [], loadState: 'loading', loadError: '' });
  const { load } = users.getState();
  const first = load(); pending[0].resolve({ ok: true, data: [{ id: 'a' }] }); await first;
  const offline = load(); pending[1].reject(new Error('Mất kết nối')); await offline;
  assert.equal(users.getState().loadState, 'ready');
  assert.equal(users.getState().loadError, 'Mất kết nối');
  assert.equal(users.getState().users[0].id, 'a');
  const denied = load(); pending[2].resolve({ ok: false, error: { message: 'Không có quyền' } }); await denied;
  assert.equal(users.getState().loadState, 'error');
  assert.deepEqual(users.getState().users, []);
});

test('Sigma giữ kỳ đang xem khi tải lại lỗi, và không giữ dữ liệu của xét nghiệm khác', async t => {
  const pending = setup(t, 'listSigmaPeriods');
  window.qcApi.listTestLevels = async () => [{ level: 1 }];
  const { loadPeriods } = sigma.getState();
  const first = loadPeriods('A'); pending[0].resolve([{ id: 'p1', testId: 'A' }]); await first;
  const offline = loadPeriods('A'); pending[1].reject(new Error('Mất kết nối')); await offline;
  assert.equal(sigma.getState().ready, true);
  assert.equal(sigma.getState().periods[0].id, 'p1');
  assert.match(sigma.getState().error, /Không tải được/);
  const retry = loadPeriods('A');
  assert.equal(sigma.getState().periods.length, 1, 'thử lại không xoá trắng vùng làm việc');
  pending[2].resolve([{ id: 'p2', testId: 'A' }]); await retry;
  assert.equal(sigma.getState().error, '');
  assert.equal(sigma.getState().periods[0].id, 'p2');
  const other = loadPeriods('B'); pending[3].reject(new Error('Mất kết nối')); await other;
  assert.equal(sigma.getState().ready, false);
  assert.deepEqual(sigma.getState().periods, []);
});

test('Sigma tách hàng nghìn bằng khoảng trắng, không dùng dấu phẩy dễ đọc nhầm', () => {
  const { formatDpmo, groupedNumber } = sigmaShared;
  assert.equal(formatDpmo(484447.3), '484\u00a0447');
  assert.equal(formatDpmo(1234567), '1\u00a0234\u00a0567');
  assert.deepEqual([formatDpmo(3.4), formatDpmo(233.2), formatDpmo(NaN)], ['3.40', '233', '—']);
  assert.equal(groupedNumber(10.001, 2, 4), '10.001');
  assert.equal(groupedNumber(-10, 2, 4), '-10.00');
  assert.equal(groupedNumber(1250.5, 0, 6), '1\u00a0250.5');
});

test('So sánh hoá chất bỏ phản hồi cũ sau khi đã đọc dữ liệu mới', async t => {
  const pending = setup(t, 'listReagentComparisons');
  const first = reagent.getState().load(), last = reagent.getState().load();
  pending[1].resolve([{ id: 'new' }]); pending[0].resolve([{ id: 'old' }]);
  await Promise.all([first, last]);
  assert.equal(reagent.getState().comparisons[0].id, 'new');
});

test('So sánh hoá chất giữ bản vừa ghi khi danh sách cũ trả về muộn', async t => {
  const pending = setup(t, 'listReagentComparisons');
  const store = reagent.getState();
  const id = 'na';
  const initial = store.load();
  pending[0].resolve([{ id, edit_version: 'v0' }]);
  await initial;
  const writes = [
    ['saveReagentRows', () => store.saveRows(id, [['1', '2']], 'v0')],
    ['saveReagentMetadata', () => store.saveMetadata(id, { operator: 'KTV' }, 'v1')],
    ['closeReagentComparison', () => store.finish(id, 'v2')],
  ];
  for (const [index, [method, write]] of writes.entries()) {
    const old = store.load();
    const updated = { id, edit_version: 'v' + (index + 1) };
    window.qcApi[method] = async () => ({ ok: true, data: updated });
    await write();
    pending[index + 1].resolve([{ id, edit_version: 'v' + index }]);
    await old;
    assert.deepEqual(reagent.getState().comparisons, [updated], method);
  }
});

test('Cài đặt không hiển thị lại hàng chờ cũ sau khi tắt LIS hoặc mất kết nối', async t => {
  const pending = setup(t, 'pullLisQueue');
  window.qcApi.saveLisSettings = async ({ data }) => ({ ok: true, data });
  const { pullLisQueue, saveLis } = settings.getState();
  const old = pullLisQueue(), next = pullLisQueue();
  pending[1].reject(new Error('Mất kết nối'));
  await next;
  assert.ok(settings.getState().lisError);
  await saveLis({ enabled: false, url: '', token: '' });
  pending[0].resolve({ ok: true, data: { pending: [{}], unresolved: [] } });
  await old;
  assert.equal(settings.getState().lisQueue, null);
  assert.equal(settings.getState().lisError, '');
});

test('Nhập QC: mức và điểm chỉ cập nhật theo cùng lượt mới nhất, kể cả khi mức cũ về muộn', async (t) => {
  const pending = setup(t, 'listTestLevels');
  window.qcApi.getEntryWindow = async id => ({ id });
  const old = entry.getState().loadTestData('old', {});
  const current = entry.getState().loadTestData('new', {});
  pending[1].resolve([{ level: 2 }]); await current;
  pending[0].resolve([{ level: 1 }]); await old;
  assert.equal(entry.getState().entryWindow.id, 'new');
  assert.equal(entry.getState().levels[0].level, 2);
  const failed = entry.getState().loadTestData('new', {});
  pending[2].reject(new Error('Mất kết nối')); await failed;
  assert.match(entry.getState().windowError, /Không tải/);
  const retry = entry.getState().loadTestData('new', {});
  pending[3].resolve([{ level: 3 }]); await retry;
  assert.equal(entry.getState().windowError, null);
  assert.equal(entry.getState().levels[0].level, 3);
});

test('Nhập QC: thử lại khi mất kết nối, bỏ qua dải cũ sau khi đổi mức hoặc kết thúc phiên', async (t) => {
  const pending = setup(t, 'getRangeCandidate');
  const load = level => entry.getState().loadRangeCandidate('A', level);
  const failed = load(1);
  pending[0].reject(new Error('Mất kết nối')); await failed;
  assert.match(entry.getState().rangeError, /Không tải/);
  const slow = load(1), latest = load(2);
  pending[2].resolve({ ok: true, data: { testId: 'A', level: 2 } }); await latest;
  pending[1].reject(new Error('Lỗi cũ')); await slow;
  assert.equal(entry.getState().rangeError, null);
  assert.equal(entry.getState().rangeCandidate.level, 2);
  const obsolete = load(2);
  entry.getState().resetTestData();
  pending[3].resolve({ ok: true, data: { testId: 'A', level: 2 } }); await obsolete;
  assert.equal(entry.getState().rangeCandidate, null);
});

const summaries = (id) => [{ testId: id, levels: [{}] }];

test('Tổng quan không truy vấn lại danh mục lô đã có trên từng mức QC', async (t) => {
  setup(t, 'listTestSummaries');
  let calls = 0;
  window.qcApi.listTestSummaries = async () => summaries('new');
  window.qcApi.listLots = async () => { calls++; return []; };
  await dashboard.getState().load('2026-12-20');
  assert.equal(dashboard.getState().error, null);
  assert.equal(dashboard.getState().asOf, '2026-12-20');
  assert.equal(calls, 0);
});

test('Tổng quan: phản hồi cũ không ghi đè dữ liệu mới', async (t) => {
  const pending = setup(t, 'listTestSummaries');
  const clock = t.mock.method(Date, 'now', () => 1000);
  const old = dashboard.getState().load(), latest = dashboard.getState().load();
  pending[1].resolve(summaries('new')); await latest;
  assert.equal(dashboard.getState().updatedAt, 1000);
  clock.mock.mockImplementation(() => 2000);
  pending[0].resolve(summaries('old')); await old;
  assert.equal(dashboard.getState().testSummaries[0].testId, 'new');
  assert.equal(dashboard.getState().updatedAt, 1000);
  const failed = dashboard.getState().load();
  pending[2].reject(new Error('Mất kết nối')); await failed;
  assert.equal(dashboard.getState().updatedAt, 1000);
});

test('Tổng quan: lỗi cũ đến muộn không che kết quả tải thành công', async (t) => {
  const pending = setup(t, 'listTestSummaries');
  const old = dashboard.getState().load(), latest = dashboard.getState().load();
  pending[1].resolve(summaries('new')); await latest;
  pending[0].reject(new Error('Mất mạng ở lượt cũ')); await old;
  assert.equal(dashboard.getState().error, null);
  assert.equal(dashboard.getState().testSummaries[0].testId, 'new');
});

test('Ngoại kiểm: phản hồi cũ không thay đợt, lịch và chương trình mới', async (t) => {
  const pending = setup(t, 'listEqaRounds');
  const old = eqa.getState().load(), latest = eqa.getState().load();
  pending[1].resolve([{ id: 'new' }]); await latest;
  pending[0].resolve([{ id: 'old' }]); await old;
  assert.equal(eqa.getState().rounds[0].id, 'new');
  assert.equal(eqa.getState().error, '');
});

test('Ngoại kiểm: lỗi cũ không xoá trạng thái tải mới đã thành công', async (t) => {
  const pending = setup(t, 'listEqaRounds');
  const old = eqa.getState().load(), latest = eqa.getState().load();
  pending[1].resolve([{ id: 'new' }]); await latest;
  pending[0].reject(new Error('Mất mạng ở lượt cũ')); await old;
  assert.equal(eqa.getState().error, '');
  assert.equal(eqa.getState().rounds[0].id, 'new');
});

test('Ngoại kiểm: lượt cũ không hạ cờ tải trong lúc lượt mới còn chờ', async (t) => {
  const pending = setup(t, 'listEqaRounds');
  const old = eqa.getState().load(), latest = eqa.getState().load();
  pending[0].resolve([{ id: 'old' }]); await old;
  assert.equal(eqa.getState().loading, true);
  pending[1].resolve([{ id: 'new' }]); await latest;
  assert.equal(eqa.getState().loading, false);
});

test('Ngoại kiểm: lỗi mới nhất vẫn hiện và lần thử lại cập nhật được dữ liệu', async (t) => {
  const pending = setup(t, 'listEqaRounds');
  const failed = eqa.getState().load();
  pending[0].reject(new Error('Không kết nối được máy chủ')); await failed;
  assert.equal(eqa.getState().error, 'Không kết nối được máy chủ');
  assert.equal(eqa.getState().loading, false);
  const retry = eqa.getState().load();
  pending[1].resolve([{ id: 'retried' }]); await retry;
  assert.equal(eqa.getState().rounds[0].id, 'retried');
  assert.equal(eqa.getState().error, '');
});

test('Biên bản tháng: lỗi tải mở lại nút thử lại, giữ dữ liệu đã có', async (t) => {
  const pending = setup(t, 'getQcMonthlyReview');
  const saved = { ym: '2026-11' };
  report.setState({ review: saved });
  const failed = report.getState().loadReview('2026-11');
  pending[0].reject(new Error('Không kết nối được máy chủ'));
  await assert.rejects(failed, /Không kết nối được máy chủ/);
  assert.equal(report.getState().reviewLoading, false);
  assert.equal(report.getState().review, saved);
  assert.match(report.getState().reviewError, /Không kết nối/);
  const retry = report.getState().loadReview('2026-11');
  pending[1].resolve({ ym: '2026-11', retried: true }); await retry;
  assert.equal(report.getState().review.retried, true);
  assert.equal(report.getState().reviewError, '');
  assert.equal(report.getState().reviewLoading, false);
});

test('Biên bản tháng: lỗi tháng cũ không hạ cờ tổng hợp tháng mới', async (t) => {
  const pending = setup(t, 'getQcMonthlyReview');
  const old = report.getState().loadReview('2026-10'), latest = report.getState().loadReview('2026-11');
  pending[0].reject(new Error('Lỗi lượt cũ'));
  await assert.rejects(old, /Lỗi lượt cũ/);
  assert.equal(report.getState().reviewLoading, true);
  assert.equal(report.getState().reviewError, '');
  pending[1].resolve({ ym: '2026-11' }); await latest;
  assert.equal(report.getState().review.ym, '2026-11');
  assert.equal(report.getState().reviewLoading, false);
});
