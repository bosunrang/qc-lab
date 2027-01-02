// Giao diện máy trạm LAN: nút ghi của Cấu hình chung và Cài đặt bị khoá, không có
// hai trang chỉ đọc được trên máy chính, tải lại trang khi máy chủ lên phiên bản
// khác; và bản nháp cấu hình NCE không bị lần làm mới nền ghi đè.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const main = (name) => require(`../../app-dist/main/${name}.js`);
const hooks = fileURLToPath(new URL('./helpers/hook-react.mjs', import.meta.url));
const admin = { id: 'a', username: 'admin', name: 'Quản trị', role: 'admin', pagePerms: null };

async function startServer(plugins = [], noExternal = []) {
  return createServer({ configFile: false, root: fileURLToPath(new URL('../renderer', import.meta.url)), logLevel: 'error', plugins,
    define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify('1.0.0') }, ssr: { noExternal },
    appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] } });
}

let server, hookServer;
before(async () => {
  server = await startServer();
  // Bản React tối giản để chạy được hiệu ứng và bấm nút mà không cần trình duyệt.
  hookServer = await startServer([{ name: 'hook-react', enforce: 'pre', resolveId: (id) => /^react(\/jsx-(dev-)?runtime)?$/.test(id) ? hooks : null }], ['react', 'zustand']);
});
after(async () => { await server?.close(); await hookServer?.close(); });

async function station(t, value = true) {
  const { setLanStation } = await server.ssrLoadModule('/lib/runtime.ts');
  setLanStation(value);
  t.after(() => setLanStation(false));
}

test('máy trạm không có trang Người dùng và Nhật ký; phân quyền cho người khác vẫn đủ trang', async (t) => {
  const { openPageIds, userPageIds, firstAccessPath } = await server.ssrLoadModule('/lib/permissions.ts');
  assert.deepEqual(openPageIds(admin), userPageIds(admin), 'máy chính giữ nguyên');
  await station(t);
  assert.deepEqual(userPageIds(admin).filter((id) => !openPageIds(admin).includes(id)), ['users', 'audit']);
  const auditOnly = { role: 'admin', pagePerms: ['audit', 'settings'] };
  assert.equal(firstAccessPath(auditOnly, openPageIds(auditOnly)), '/settings');
  // Cờ của trang khớp với thao tác thật: trang bị bỏ là trang không đọc được qua LAN.
  const { createBusinessOperations } = main('ipc/operations');
  const channels = Object.values(createBusinessOperations(main('db/open-database').openDatabase(':memory:'), {}));
  const reads = { users: 'auth:listUsers', audit: 'audit:query' };
  for (const channel of Object.values(reads)) assert.equal(channels.find((op) => op.channel === channel)?.lan, false, channel);
});

/** Nhãn các nút, kèm việc nút có nằm trong khung bị khoá hay không. */
function buttonsOf(html) {
  const out = [];
  let locked = 0;
  for (const [, close, tag, attrs] of html.matchAll(/<(\/?)(fieldset|button)\b([^>]*)>/g)) {
    if (tag === 'fieldset') { if (close || / disabled/.test(attrs)) locked += close ? -1 : 1; continue; }
    if (close) continue;
    out.push({ attrs, locked: locked > 0 });
  }
  return out;
}

test('máy trạm: nút thêm, sửa, xoá, lưu ở Cấu hình chung bị khoá; máy chính không đổi', async (t) => {
  const db = main('db/open-database').openDatabase(':memory:');
  t.after(() => db.close());
  const config = main('ipc/config-handlers').createConfigHandlers(db);
  const actor = { userId: 'a', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 'test' };
  const ok = (result) => { assert.equal(result.ok, true, JSON.stringify(result)); return result.data; };
  const machine = ok(config.saveInstrument({ data: { name: 'Máy A' } }, actor));
  const glucose = ok(config.saveTest({ data: { name: 'Glucose', instrumentId: machine.id, unit: 'mg/dL' } }, actor));
  ok(config.saveTestLevel({ testId: glucose.id, data: { level: 1, mean: 100, sd: 2 } }, actor));
  const panel = ok(config.savePanel({ data: { name: 'Panel A', instrumentId: machine.id, testIds: [glucose.id] } }, actor));
  const lots = [['L1', 1], ['L2', 2], ['L3', 1]].map(([lotNo, level]) => ok(config.saveLot({ data: { lotNo, level, exp: '2028-01-01' } }, actor)));
  ok(config.saveLotGroup({ data: { name: 'Nhóm A', lotIds: [lots[0].id, lots[1].id] } }, actor));
  db.prepare("INSERT INTO lot_transitions(id,panel_id,from_lot_id,to_lot_id) VALUES ('ct',?,?,?)").run(panel.id, lots[0].id, lots[2].id);

  const { useManageStore } = await server.ssrLoadModule('/store/manage-store.ts');
  const { useAuthStore } = await server.ssrLoadModule('/store/auth-store.ts');
  useAuthStore.setState({ user: admin, status: 'logged-in' });
  useManageStore.setState({ instruments: config.listInstruments(), tests: config.listTests(), panels: config.listPanels(), lots: config.listLots(),
    lotGroups: config.listLotGroups(), lotTransitions: config.listLotTransitions(), levelsByTestId: { [glucose.id]: config.listTestLevels(glucose.id) } });
  // Kết xuất phía máy chủ đọc trạng thái khởi tạo; chép trạng thái vừa nạp vào đó.
  for (const store of [useManageStore, useAuthStore]) Object.assign(store.getInitialState(), store.getState());
  const { BusinessDayContext } = await server.ssrLoadModule('/lib/useBusinessDay.ts');

  const expected = { InstrumentsTab: 3, TestsTab: 3, PanelsTab: 3, LotsTab: 9, TransitionsTab: 3, TeaRefsTab: 1 };
  const WRITE = /btn teal|row-action|more-actions|btn ghost">/;
  for (const [name, count] of Object.entries(expected)) {
    const { [name]: Tab } = await server.ssrLoadModule(`/pages/manage/${name}.tsx`);
    const render = () => renderToStaticMarkup(createElement(BusinessDayContext.Provider, { value: '2027-01-02' }, createElement(Tab)));
    await station(t, false);
    const host = render();
    assert.ok(!host.includes('host-only'), `${name}: máy chính giữ nguyên cấu trúc`);
    await station(t);
    const html = render();
    const locked = buttonsOf(html).filter((button) => button.locked);
    assert.ok(locked.length >= count, `${name}: khoá ${locked.length} nút, cần ít nhất ${count}`);
    const open = buttonsOf(html).filter((button) => !button.locked && WRITE.test(button.attrs + '>') && !button.attrs.includes('aria-label="Trang '));
    assert.deepEqual(open.map((button) => button.attrs), [], `${name}: còn nút ghi chưa khoá`);
  }

  // Mean/SD chọn nhóm lô sau khi mở nên phải chạy hiệu ứng mới thấy bảng.
  const hooked = await hookServer.ssrLoadModule('/store/manage-store.ts');
  hooked.useManageStore.setState(useManageStore.getState());
  stubWindow(t, { listTestLevels: async (id) => config.listTestLevels(id) });
  const { TargetsTab } = await hookServer.ssrLoadModule('/pages/manage/TargetsTab.tsx');
  const { HostOnly } = await hookServer.ssrLoadModule('/components/HostOnly.tsx');
  const view = await mount(TargetsTab);
  const writes = view.nodes().filter(({ node }) => node.props['data-target-field'] || /^(Lưu Mean|Chọn tất cả|Bỏ chọn)/.test(textOf(node)) && node.type === 'button');
  assert.equal(writes.length, 8, 'ô dùng, bốn ô số và ba nút');
  assert.ok(writes.every(({ parents }) => parents.includes(HostOnly)));
});

/** Chạy một component bằng bản React tối giản tới khi hết thay đổi trạng thái. */
async function mount(component) {
  const react = await hookServer.ssrLoadModule(hooks);
  react.reset();
  const view = { tree: null };
  view.render = async () => {
    for (let i = 0; i < 20; i++) {
      view.tree = react.run(component);
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (!react.changed()) return;
    }
    assert.fail('trang không ngừng cập nhật');
  };
  /** Mọi phần tử, kèm các thẻ cha. */
  view.nodes = (node = view.tree, parents = []) => {
    if (Array.isArray(node)) return node.flatMap((child) => view.nodes(child ?? null, parents));
    if (!node || typeof node !== 'object' || !node.props) return [];
    return [{ node, parents }, ...view.nodes(node.props.children ?? null, [...parents, node.type])];
  };
  view.find = (id) => view.nodes().find(({ node }) => node.props.id === id)?.node;
  await view.render();
  return view;
}
const textOf = (node) => node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(textOf).join('')
  : typeof node === 'object' ? textOf(node.props?.children) : String(node);

function stubWindow(t, qcApi) {
  const previous = globalThis.window;
  const listeners = new Set();
  globalThis.window = { addEventListener: () => {}, qcApi: { onStoreChanged: (callback) => { listeners.add(callback); return () => listeners.delete(callback); }, ...qcApi } };
  t.after(() => { globalThis.window = previous; });
  return (tables) => { for (const callback of listeners) callback({ tables, testIds: [] }); };
}

test('máy trạm: Cài đặt chỉ còn thao tác với hàng chờ LIS, các nút ghi khác nằm trong khung bị khoá', async (t) => {
  stubWindow(t, {
    getLabProfile: async () => ({ name: '', dept: '', address: '', brand_title: '', brand_sub: '', logo_text: 'QC', logo_data: '' }),
    getStorageInfo: async () => ({}), backupStatus: async () => ({ operationMode: null, activityRows: 0, lastBackupAt: null }),
    getLisSettings: async () => ({ enabled: false, url: '', token: '' }),
    getFirebaseSettings: async () => ({ labCode: '', email: '', config: '', connected: false, conflictPending: false, status: '', dataPath: '' }),
  });
  const { setLanStation } = await hookServer.ssrLoadModule('/lib/runtime.ts');
  setLanStation(true);
  t.after(() => setLanStation(false));
  const { SettingsPage } = await hookServer.ssrLoadModule('/pages/SettingsPage.tsx');
  const { HostOnly } = await hookServer.ssrLoadModule('/components/HostOnly.tsx');
  const { NceConfigPanel } = await hookServer.ssrLoadModule('/pages/settings/NceConfigPanel.tsx');
  const view = await mount(SettingsPage);
  const controls = view.nodes().filter(({ node }) => ['button', 'input', 'textarea', 'select'].includes(node.type) || node.type === NceConfigPanel);
  assert.ok(controls.length > 20, `thấy ${controls.length} ô và nút`);
  assert.deepEqual(controls.filter(({ parents }) => !parents.includes(HostOnly)).map(({ node }) => textOf(node)), ['Xem hàng chờ QC']);
  const locked = HostOnly({ children: 'x' });
  assert.deepEqual([locked.type, locked.props.disabled], ['fieldset', true]);
});

test('cấu hình NCE: làm mới nền giữ bản nháp; nơi khác vừa đổi thì hỏi trước khi lưu', async (t) => {
  let stored = { dueDays: { low: 7, capa: 30 }, recurrenceWindowDays: 90, riskMatrix: null, separationException: { enabled: false, sopRef: '' } };
  const writes = [];
  const notify = stubWindow(t, {
    getNceConfig: async () => structuredClone(stored),
    saveNceConfig: async ({ data }) => { writes.push(data); stored = data; return { ok: true, data: structuredClone(data) }; },
  });
  const { NceConfigPanel } = await hookServer.ssrLoadModule('/pages/settings/NceConfigPanel.tsx');
  const { dialogStore } = await hookServer.ssrLoadModule('/state/dialog-store.ts');
  const view = await mount(NceConfigPanel);
  const capa = () => view.find('nceDueCapa').props.value;
  const type = async (value) => { view.find('nceDueCapa').props.onChange({ target: { value: String(value) } }); await view.render(); };
  const save = async (answer) => {
    view.nodes().find(({ node }) => textOf(node) === 'Lưu cấu hình NCE' && node.type === 'button').node.props.onClick();
    const { dialog } = dialogStore.getState();
    if (answer !== undefined) { assert.equal(dialog.kind, 'choice'); dialog.resolve(answer); } else assert.equal(dialog.kind, 'none');
    await view.render(); await view.render();
  };

  await type(45);
  notify(['app_meta']); await view.render();
  assert.equal(capa(), 45, 'lưu một mục khác trong Cài đặt không làm mất phần đang gõ');
  await save();
  assert.equal(writes.at(-1).dueDays.capa, 45);

  await type(50);
  stored = { ...stored, dueDays: { low: 3, capa: 20 } };
  notify(['app_meta']); await view.render();
  assert.equal(capa(), 50);
  await save(null);
  assert.equal(writes.length, 1, 'huỷ thì chưa ghi gì');
  assert.equal(capa(), 50);
  await save('reload');
  assert.equal(writes.length, 1);
  assert.equal(capa(), 20, 'xem bản mới');
  await type(60);
  stored = { ...stored, dueDays: { low: 3, capa: 21 } };
  notify(['app_meta']); await view.render();
  await save('overwrite');
  assert.equal(stored.dueDays.capa, 60);
});

test('máy chủ lên phiên bản khác: máy trạm tải lại trang đúng một lần', async (t) => {
  const { reloadIfOutdated } = await server.ssrLoadModule('/lan/reload-outdated.ts');
  let version = '1.1.0', reloads = 0;
  const saved = new Map();
  const globals = {
    fetch: async (path) => { assert.equal(path, '/api/health'); return { json: async () => ({ ok: true, data: { version } }) }; },
    sessionStorage: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) },
    location: { reload: () => { reloads += 1; } },
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    t.after(() => { if (previous) Object.defineProperty(globalThis, name, previous); else delete globalThis[name]; });
  }
  await reloadIfOutdated('1.0.0');
  assert.equal(reloads, 0, 'máy chính không hỏi máy chủ LAN');
  await station(t);
  await reloadIfOutdated('1.1.0');
  assert.equal(reloads, 0, 'cùng phiên bản');
  await reloadIfOutdated('1.0.0');
  await reloadIfOutdated('1.0.0');
  assert.equal(reloads, 1, 'trang cũ còn trong bộ đệm cũng không lặp mãi');
  version = '1.2.0';
  await reloadIfOutdated('1.0.0');
  assert.equal(reloads, 2);
  version = undefined;
  await reloadIfOutdated('1.0.0');
  assert.equal(reloads, 2, 'máy chủ cũ chưa báo phiên bản');
});
