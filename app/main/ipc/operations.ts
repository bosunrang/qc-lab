// Bảng thao tác một nguồn cho mọi đường gọi vào main: IPC của Electron, RPC
// của máy trạm LAN và bản xem trước qua trình duyệt đều đọc CÙNG bảng này.
//
// Mỗi dòng khai: tên hàm `QcApi`, kênh IPC, có mở qua LAN hay không, và hàm
// chạy nhận `CallContext`. Danh tính người gọi đi theo từng lời gọi qua
// `ctx.actor()`, không nằm trong biến toàn cục: trước đây LAN tráo tạm biến
// `sessionActor` của máy chính rồi trả lại, nên phải xếp hàng mọi lời gọi LAN
// và vẫn hở một khoảng khi handler có `await` (vd `auth:login` gán phiên sau
// `await`, tức máy trạm thay được phiên đang mở trên máy chính).
//
// LAN chỉ gọi được dòng có `lan: true` — danh sách cho phép tường minh, thay
// cho cách cũ tìm handler theo đuôi tên kênh.
//
// Máy trạm LAN chỉ dùng để NHẬP LIỆU (người dùng chốt 2026-09-25): mở mọi
// thao tác đọc và các thao tác ghi của KTV — điểm QC, ghi chú ngày, lập dải,
// NCE, Sigma, so sánh hoá chất, nhận/bỏ kết quả LIS, mật khẩu và ảnh của
// chính mình. Mọi thao tác quản trị chỉ làm trên máy chính, kể cả khi đăng
// nhập bằng tài khoản admin: người dùng, danh mục, lô, TEa, cấu hình luật
// Westgard, khoá kỳ, nhật ký, cài đặt LIS, hồ sơ đơn vị, mẫu báo cáo, xoá kỳ
// Sigma và phép so sánh hoá chất. Quy tắc gọn: thao tác nào handler đòi quyền
// admin thì `lan: false` (test canh điều này).
import type { QcApi } from '../../shared/qc-api';
import { businessClock } from '../domain/local-date';
import { describeError, logEvent } from '../logging/log-sink';
import type { Actor } from './shared';
import { canWriteRole } from '../domain/page-roles';
import type { createAuditHandlers } from './audit-handlers';
import type { createAuthHandlers } from './auth-handlers';
import type { createConfigHandlers } from './config-handlers';
import type { createEntryHandlers } from './entry-handlers';
import type { createLisHandlers } from './lis-handlers';
import type { createNceHandlers } from './nce-handlers';
import type { createInventoryHandlers } from './inventory-handlers';
import type { createReagentHandlers } from './reagent-handlers';
import type { createInstrumentEventHandlers } from './instrument-event-handlers';
import type { createEqaHandlers } from './eqa-handlers';
import type { createReportHandlers } from './report-handlers';
import type { createSettingsHandlers } from './settings-handlers';
import type { createSigmaHandlers } from './sigma-handlers';
import type { createWestgardHandlers } from './westgard-handlers';

export type ApiName = Exclude<keyof QcApi, 'onStoreChanged' | 'onUpdateInstalled'>;
type Args<N extends ApiName> = Parameters<QcApi[N]>;
type Result<N extends ApiName> = Awaited<ReturnType<QcApi[N]>>;

/** Ngữ cảnh của MỘT lời gọi. `actor()` ném lỗi "Chưa đăng nhập." khi lời gọi
 * không gắn với phiên nào — cùng hành vi `requireActor()` cũ. */
export interface CallContext {
  actor(): Actor;
  /** Phiên đang khoá do không thao tác; cổng quyền chặn tới khi mở khoá. */
  locked?(): boolean;
}

export interface Operation<N extends ApiName> {
  channel: string;
  /** `true`: máy trạm LAN gọi được qua `/api/rpc`. Mặc định của dòng mới là
   * `false`; chỉ mở khi là thao tác nhập liệu (xem đầu tệp), handler tự kiểm
   * quyền theo `ctx.actor()` và không đụng tới tài nguyên riêng của máy chính
   * (hộp thoại, tệp, cửa sổ, phiên). */
  lan: boolean;
  run(ctx: CallContext, ...args: Args<N>): Result<N> | Promise<Result<N>>;
}

export type OperationTable<N extends ApiName> = { [K in N]: Operation<K> };

/** Thao tác cần tài nguyên riêng của từng môi trường chạy (phiên đăng nhập,
 * hộp thoại tệp, cửa sổ in, Firebase, backup trên đĩa). Electron khai ở
 * `desktop-operations.ts`, bản xem trước tự cài ở `real-api.ts`. */
export type SoftwareApiName = 'getLicenseStatus' | 'activateSoftware' | 'getSoftwareUpdateStatus' | 'checkSoftwareUpdate' | 'downloadSoftwareUpdate' | 'installSoftwareUpdate';
export type HostApiName = SoftwareApiName
  | 'getConnectionInfo'
  | 'currentUser' | 'bootstrapAdmin' | 'login' | 'logout'
  | 'getSessionLock' | 'touchSession' | 'unlockSession'
  | 'getAutoBackup' | 'saveAutoBackup' | 'chooseAutoBackupFolder' | 'runAutoBackup'
  | 'getFirebaseSettings' | 'connectFirebase' | 'syncFirebase' | 'disconnectFirebase'
  | 'exportTableXlsx' | 'printHtmlToPdf'
  | 'exportBackup' | 'chooseBackupFile' | 'importBackup' | 'backupStatus' | 'resetOperationalData'
  | 'reportClientError' | 'openLogFolder' | 'exportLogBundle';
export type BusinessApiName = Exclude<ApiName, HostApiName>;

export interface BusinessHandlers {
  auth: ReturnType<typeof createAuthHandlers>;
  config: ReturnType<typeof createConfigHandlers>;
  audit: ReturnType<typeof createAuditHandlers>;
  entry: ReturnType<typeof createEntryHandlers>;
  westgard: ReturnType<typeof createWestgardHandlers>;
  sigma: ReturnType<typeof createSigmaHandlers>;
  nce: ReturnType<typeof createNceHandlers>;
  inventory: ReturnType<typeof createInventoryHandlers>;
  reagent: ReturnType<typeof createReagentHandlers>;
  instrumentEvent: ReturnType<typeof createInstrumentEventHandlers>;
  eqa: ReturnType<typeof createEqaHandlers>;
  settings: ReturnType<typeof createSettingsHandlers>;
  report: ReturnType<typeof createReportHandlers>;
  lis: ReturnType<typeof createLisHandlers>;
}

/** Lỗi gọi thao tác cần đăng nhập khi chưa có phiên. Có mã riêng để bọc
 * thành `IpcResult` với `code: 'unauthenticated'`. */
export class NotSignedInError extends Error {
  readonly code = 'unauthenticated';
  constructor() { super('Chưa đăng nhập.'); }
}

/** Lời gọi bị cổng quyền (`access-gate.ts`) chặn: không có quyền vào trang của
 * thao tác, hoặc tài khoản phải đổi mật khẩu trước. Lỗi dự kiến nên không ghi
 * log lỗi như lỗi lập trình. */
export class AccessError extends Error {
  constructor(readonly code: 'forbidden' | 'password-change-required' | 'activation-required' | 'session-locked', message: string) { super(message); }
}

/** Cổng quyền chạy trước MỌI thao tác (GV5): đọc lại tài khoản từ CSDL, chặn
 * theo trang và theo cờ phải đổi mật khẩu, trả ngữ cảnh mang vai trò mới
 * nhất. Ném `NotSignedInError`/`AccessError` khi không cho chạy. */
export interface AccessGate {
  guard(channel: string, ctx: CallContext): CallContext;
}

/** Ngữ cảnh đọc danh tính từ một phiên đang giữ trong bộ nhớ (máy chính,
 * bản xem trước). Đọc lại mỗi lần gọi `actor()`, không chụp lúc tạo. */
export function sessionContext(current: () => Actor | null, locked?: () => boolean): CallContext {
  return {
    locked,
    actor() {
      const actor = current();
      if (!actor) throw new NotSignedInError();
      return actor;
    },
  };
}

// ── Bọc lỗi một chỗ ──────────────────────────────────────────────────────
// Thao tác trả `IpcResult`: exception (chưa đăng nhập, lỗi SQLite, lỗi lập
// trình) thành `{ ok: false, error }`, để form hiện lỗi thay vì một promise
// bị từ chối mà renderer không bắt. Thao tác đọc trả thẳng dữ liệu (mảng,
// object) thì GIỮ việc ném lỗi: trả một object lỗi vào chỗ renderer chờ mảng
// sẽ làm vỡ `.map` ở nơi khác, khó lần hơn.

type DataApiName = { [K in ApiName]: Result<K> extends { ok: boolean } ? never : K }[ApiName];
const DATA_API_NAMES = [
  'getShiftReminders', 'getReminderOptions',
  'getConnectionInfo', 'getLicenseStatus', 'getSoftwareUpdateStatus', 'getBusinessClock',
  'hasAnyUsers', 'currentUser', 'listInstruments', 'listTests', 'listTestLevels', 'listPlannedTargets',
  'listRuleScopes', 'listLots', 'listLotGroups', 'listPanels', 'listLotTransitions',
  'listTeaRefs', 'queryPoints', 'getEntryWindow', 'getMachineQcDay', 'listEntryHistoryPoints', 'listVoidedEntryPoints', 'listParallelEntryColumns',
  'listPreviousEntryLotSeries', 'listTestSummaries', 'analyzeLevel', 'listRuleSettings', 'listArchivedBlocks', 'getWestgardLotScope',
  'listArchivedGroupTests', 'listPreviousLotBlocks', 'listPreviousLotLevels', 'listSigmaPeriods', 'listSigmaCohorts', 'getSigmaEqaBias', 'listNce', 'listNceSummary', 'listNceQueue', 'getNce', 'listNceUsers', 'getNceConfig',
  'listInstrumentEvents', 'listReagentComparisons', 'listReagentOperators', 'listEqaRounds', 'listEqaSchedule', 'listEqaPrograms', 'listEqaAssignees', 'getEqaRound', 'getEqaRoundSummary', 'getEqaReport', 'getEqaSeries', 'getEqaWorkload', 'getEqaInstrumentGrid', 'listEqaAttention', 'listEqaCorrective', 'getEqaCorrectiveEvidence', 'getLabProfile', 'getLoginBrand', 'getStorageInfo', 'getReportTemplateSettings', 'getWestgardPrintForm', 'getReagentPrintForm',
  'getFirebaseSettings', 'listPeriodLocks', 'listIqcReportLotGroups', 'listIqcReportLotGroupsBatch', 'queryIqcReport', 'queryReport', 'getQcMonthlyReview', 'backupStatus', 'getLisSettings', 'getSessionLock', 'touchSession',
] as const satisfies readonly DataApiName[];
// Trình biên dịch báo tên còn thiếu nếu `QcApi` có thêm hàm trả thẳng dữ liệu
// mà danh sách trên chưa ghi.
type MissingDataApi = Exclude<DataApiName, (typeof DATA_API_NAMES)[number]>;
const dataApiListIsComplete: [MissingDataApi] extends [never] ? true : MissingDataApi = true;
void dataApiListIsComplete;
const DATA_APIS: ReadonlySet<string> = new Set(DATA_API_NAMES);

/** Chuyển exception thành `IpcResult` lỗi. Lỗi ngoài dự kiến ghi ra console
 * và tệp log của main để lần được, vì renderer chỉ thấy câu thông báo. */
export function errorResult(error: unknown, operation?: string): { ok: false; error: { code: string; message: string } } {
  if (error instanceof NotSignedInError || error instanceof AccessError) return { ok: false, error: { code: error.code, message: error.message } };
  console.error(error);
  const described = describeError(error);
  logEvent({ level: 'error', source: 'ipc', message: operation ? `${operation}: ${described.message}` : described.message, detail: described.stack });
  const message = error instanceof Error && error.message ? error.message : 'Đã xảy ra lỗi không xác định.';
  return { ok: false, error: { code: 'internal-error', message } };
}

async function invokeOperation(name: string, operation: AnyOperation, ctx: CallContext, args: unknown[], gate?: AccessGate): Promise<unknown> {
  // Cổng quyền nằm TRONG phần bọc lỗi: thao tác trả `IpcResult` nhận
  // `{ ok:false, code }`, thao tác đọc ném lỗi như mọi lỗi đọc khác.
  if (DATA_APIS.has(name)) return operation.run(gate ? gate.guard(operation.channel, ctx) : ctx, ...args);
  try {
    return await operation.run(gate ? gate.guard(operation.channel, ctx) : ctx, ...args);
  } catch (error) {
    return errorResult(error, name);
  }
}

/** Các thao tác nghiệp vụ chỉ gọi handler của `main/ipc`, giống nhau ở mọi
 * môi trường chạy. */
export function createBusinessOperations(h: BusinessHandlers): OperationTable<BusinessApiName> {
  const { auth, config, audit, entry, westgard, sigma, nce, inventory, reagent, instrumentEvent, eqa, settings, report, lis } = h;
  // Bản tóm tắt phục vụ Tổng quan vẫn mở cho người chỉ xem đã đăng nhập.
  // Danh sách đầy đủ, hồ sơ chi tiết, hàng chờ và nhân sự chỉ dành cho NCE.
  const nceReader = (ctx: CallContext) => {
    const actor = ctx.actor();
    if (!canWriteRole(actor.role)) throw new Error('Bạn không có quyền xem hồ sơ chi tiết khắc phục sự cố.');
    return actor;
  };
  return {
    hasAnyUsers: { channel: 'auth:hasAnyUsers', lan: true, run: () => auth.hasAnyUsers() },
    listUsers: { channel: 'auth:listUsers', lan: false, run: (ctx) => auth.listUsers(ctx.actor()) },
    createUser: { channel: 'auth:createUser', lan: false, run: (ctx, input) => auth.createUser(input, ctx.actor()) },
    updateUser: { channel: 'auth:updateUser', lan: false, run: (ctx, input) => auth.updateUser(input, ctx.actor()) },
    deleteUser: { channel: 'auth:deleteUser', lan: false, run: (ctx, input) => auth.deleteUser(input, ctx.actor()) },
    resetUserPassword: { channel: 'auth:resetPassword', lan: false, run: (ctx, input) => auth.resetPassword(input, ctx.actor()) },
    setUserNceCapabilities: { channel: 'auth:setNceCapabilities', lan: false, run: (ctx, input) => auth.setNceCapabilities(input, ctx.actor()) },
    changeOwnPassword: { channel: 'auth:changeOwnPassword', lan: true, run: (ctx, input) => auth.changeOwnPassword(input, ctx.actor()) },
    verifyOwnPassword: { channel: 'auth:verifyPassword', lan: true, run: (ctx, input) => auth.verifyOwnPassword(input, ctx.actor()) },
    setAvatar: { channel: 'auth:setAvatar', lan: true, run: (ctx, input) => auth.setAvatar(input, ctx.actor()) },
    clearAvatar: { channel: 'auth:clearAvatar', lan: true, run: (ctx) => auth.clearAvatar(ctx.actor()) },

    listInstruments: { channel: 'config:listInstruments', lan: true, run: () => config.listInstruments() },
    saveInstrument: { channel: 'config:saveInstrument', lan: false, run: (ctx, input) => config.saveInstrument(input, ctx.actor()) },
    removeInstrument: { channel: 'config:removeInstrument', lan: false, run: (ctx, input) => config.removeInstrument(input, ctx.actor()) },
    listTests: { channel: 'config:listTests', lan: true, run: () => config.listTests() },
    saveTest: { channel: 'config:saveTest', lan: false, run: (ctx, input) => config.saveTest(input, ctx.actor()) },
    listTestLevels: { channel: 'config:listTestLevels', lan: true, run: (_ctx, testId) => config.listTestLevels(testId) },
    saveTestLevel: { channel: 'config:saveTestLevel', lan: false, run: (ctx, input) => config.saveTestLevel(input, ctx.actor()) },
    saveTargetMatrix: { channel: 'config:saveTargetMatrix', lan: false, run: (ctx, input) => config.saveTargetMatrix(input, ctx.actor()) },
    listPlannedTargets: { channel: 'config:listPlannedTargets', lan: true, run: () => config.listPlannedTargets() },
    savePlannedTargets: { channel: 'config:savePlannedTargets', lan: false, run: (ctx, input) => config.savePlannedTargets(input, ctx.actor()) },
    listRuleScopes: { channel: 'config:listRuleScopes', lan: true, run: (_ctx, testId) => config.listRuleScopes(testId) },
    saveRuleScope: { channel: 'config:saveRuleScope', lan: false, run: (ctx, testId, ruleId, scope) => config.saveRuleScope(testId, ruleId, scope, ctx.actor()) },
    listLots: { channel: 'config:listLots', lan: true, run: () => config.listLots() },
    saveLot: { channel: 'config:saveLot', lan: false, run: (ctx, input) => config.saveLot(input, ctx.actor()) },
    setTeaRefValue: { channel: 'config:setTeaRefValue', lan: false, run: (ctx, input) => config.setTeaRefValue(input, ctx.actor()) },
    restoreTeaRefDefaults: { channel: 'config:restoreTeaRefDefaults', lan: false, run: (ctx, input) => config.restoreTeaRefDefaults(input, ctx.actor()) },
    addTeaAnalyte: { channel: 'config:addTeaAnalyte', lan: false, run: (ctx, input) => config.addTeaAnalyte(input, ctx.actor()) },
    removeTest: { channel: 'config:removeTest', lan: false, run: (ctx, input) => config.removeTest(input, ctx.actor()) },
    removePanel: { channel: 'config:removePanel', lan: false, run: (ctx, input) => config.removePanel(input, ctx.actor()) },
    removeLot: { channel: 'config:removeLot', lan: false, run: (ctx, input) => config.removeLot(input, ctx.actor()) },
    listLotGroups: { channel: 'config:listLotGroups', lan: true, run: () => config.listLotGroups() },
    removeLotGroup: { channel: 'config:removeLotGroup', lan: false, run: (ctx, input) => config.removeLotGroup(input, ctx.actor()) },
    stopLotGroup: { channel: 'config:stopLotGroup', lan: false, run: (ctx, input) => config.stopLotGroup(input, ctx.actor()) },
    activateLotGroup: { channel: 'config:activateLotGroup', lan: false, run: (ctx, input) => config.activateLotGroup(input, ctx.actor()) },
    previewLotRename: { channel: 'config:previewLotRename', lan: true, run: (_ctx, input) => config.previewLotRename(input) },
    removeLotTransition: { channel: 'config:removeLotTransition', lan: false, run: (ctx, input) => config.removeLotTransition(input, ctx.actor()) },
    saveLotGroup: { channel: 'config:saveLotGroup', lan: false, run: (ctx, input) => config.saveLotGroup(input, ctx.actor()) },
    listPanels: { channel: 'config:listPanels', lan: true, run: () => config.listPanels() },
    savePanel: { channel: 'config:savePanel', lan: false, run: (ctx, input) => config.savePanel(input, ctx.actor()) },
    listLotTransitions: { channel: 'config:listLotTransitions', lan: true, run: () => config.listLotTransitions() },
    createLotTransition: { channel: 'config:createLotTransition', lan: false, run: (ctx, input) => config.createLotTransition(input, ctx.actor()) },
    listTeaRefs: { channel: 'config:listTeaRefs', lan: true, run: () => config.listTeaRefs() },
    saveTeaRef: { channel: 'config:saveTeaRef', lan: false, run: (ctx, input) => config.saveTeaRef(input, ctx.actor()) },
    removeTeaRef: { channel: 'config:removeTeaRef', lan: false, run: (ctx, input) => config.removeTeaRef(input, ctx.actor()) },
    removeTeaLabProfile: { channel: 'config:removeTeaLabProfile', lan: false, run: (ctx, input) => config.removeTeaLabProfile(input, ctx.actor()) },

    queryActivity: { channel: 'audit:query', lan: false, run: (ctx, input) => audit.query(input, ctx.actor()) },
    previewArchiveActivity: { channel: 'audit:previewArchive', lan: false, run: (ctx, input) => audit.previewArchive(input, ctx.actor()) },
    exportActivityCsv: { channel: 'audit:exportCsv', lan: false, run: (ctx, input) => audit.exportCsv(input, ctx.actor()) },
    verifyActivityChainNow: { channel: 'audit:verifyChainNow', lan: false, run: (ctx) => audit.verifyChainNow(ctx.actor()) },
    archiveActivity: { channel: 'audit:archive', lan: false, run: (ctx, input) => audit.archive(input, ctx.actor()) },

    queryPoints: { channel: 'entry:queryPoints', lan: true, run: (_ctx, testId, level) => entry.queryPoints(testId, level) },
    // Máy trạm đọc cùng dữ liệu theo khoảng như máy chính để nhập và kiểm tra QC.
    getEntryWindow: { channel: 'entry:getWindow', lan: true, run: (_ctx, testId, request) => entry.getEntryWindow(testId, request) },
    // Máy trạm đọc cùng các điểm của Nhập QC, gộp một lượt theo máy và ngày.
    getMachineQcDay: { channel: 'entry:getMachineQcDay', lan: true, run: (_ctx, instrumentId, date) => entry.getMachineQcDay(instrumentId, date) },
    listEntryHistoryPoints: { channel: 'entry:listHistoryPoints', lan: true, run: (_ctx, testId) => entry.listHistoryPoints(testId) },
    listVoidedEntryPoints: { channel: 'entry:listVoidedPoints', lan: true, run: (_ctx, testId) => entry.listVoidedPoints(testId) },
    // Máy trạm được đọc cùng căn cứ phân loại trước khi huỷ điểm QC.
    getVoidPointAssessment: { channel: 'entry:voidPointAssessment', lan: true, run: (_ctx, pointId) => entry.getVoidPointAssessment(pointId) },
    listParallelEntryColumns: { channel: 'entry:listParallelColumns', lan: true, run: (_ctx, testId) => entry.listParallelColumns(testId) },
    listPreviousEntryLotSeries: { channel: 'entry:listPreviousLotSeries', lan: true, run: (_ctx, testId) => entry.listPreviousLotSeries(testId) },
    getRangeCandidate: { channel: 'entry:rangeCandidate', lan: true, run: (_ctx, testId, level) => entry.rangeCandidate(testId, level) },
    applyLabRange: { channel: 'entry:applyLabRange', lan: true, run: (ctx, input) => entry.applyLabRange(input, ctx.actor()) },
    revertManufacturerRange: { channel: 'entry:revertManufacturerRange', lan: true, run: (ctx, input) => entry.revertManufacturerRange(input, ctx.actor()) },
    addPoint: { channel: 'entry:addPoint', lan: true, run: (ctx, input) => entry.addPoint(input, ctx.actor()) },
    voidPoint: { channel: 'entry:voidPoint', lan: true, run: (ctx, input) => entry.voidPoint(input, ctx.actor()) },
    setDayNote: { channel: 'entry:setDayNote', lan: true, run: (ctx, input) => entry.setDayNote(input, ctx.actor()) },

    getBusinessClock: { channel: 'clock:businessDay', lan: true, run: () => businessClock() },
    listTestSummaries: { channel: 'westgard:listTestSummaries', lan: true, run: () => westgard.listTestSummaries() },
    analyzeLevel: { channel: 'westgard:analyzeLevel', lan: true, run: (_ctx, testId, level) => westgard.analyzeLevel(testId, level) },
    // Chỉ quản trị viên trên máy chính được ghi cấu hình luật.
    saveRuleAction: { channel: 'westgard:saveRuleAction', lan: false, run: (ctx, testId, ruleId, action) => westgard.saveRuleAction(testId, ruleId, action, ctx.actor()) },
    listRuleSettings: { channel: 'westgard:listRuleSettings', lan: true, run: (_ctx, levelCount, testId) => westgard.listRuleSettings(levelCount, testId) },
    saveTestRuleActions: { channel: 'westgard:saveTestRuleActions', lan: false, run: (ctx, input) => westgard.saveTestRuleActions(input, ctx.actor()) },
    listArchivedBlocks: { channel: 'westgard:listArchivedBlocks', lan: true, run: (_ctx, testId, groupId) => westgard.listArchivedBlocks(testId, groupId) },
    getWestgardLotScope: { channel: 'westgard:getLotScope', lan: true, run: (_ctx, testId, scopeId) => westgard.getWestgardLotScope(testId, scopeId) },
    listArchivedGroupTests: { channel: 'westgard:listArchivedGroupTests', lan: true, run: (_ctx, groupId) => westgard.listArchivedGroupTests(groupId) },
    listPreviousLotBlocks: { channel: 'westgard:listPreviousLotBlocks', lan: true, run: (_ctx, testId) => westgard.listPreviousLotBlocks(testId) },
    // Kiểm tra mức có lô cũ để hiện nút, dữ liệu chi tiết chỉ tải khi mở lô.
    listPreviousLotLevels: { channel: 'westgard:listPreviousLotLevels', lan: true, run: (_ctx, testId) => westgard.listPreviousLotLevels(testId) },

    listSigmaPeriods: { channel: 'sigma:listPeriods', lan: true, run: (_ctx, testId, teaMode) => sigma.listPeriods(testId, teaMode) },
    listSigmaCohorts: { channel: 'sigma:listCohorts', lan: true, run: (_ctx, testId, period, levels) => sigma.listCohorts(testId, period, levels) },
    getSigmaEqaBias: { channel: 'sigma:eqaBias', lan: true, run: (_ctx, testId, period, level, windowMonths) => sigma.eqaBias(testId, period, level, windowMonths) },
    saveSigmaTeaConfig: { channel: 'sigma:saveTeaConfig', lan: true, run: (ctx, input) => sigma.saveTeaConfig(input, ctx.actor()) },
    saveSigmaPeriod: { channel: 'sigma:savePeriod', lan: true, run: (ctx, input) => sigma.savePeriod(input, ctx.actor()) },
    renameSigmaPeriod: { channel: 'sigma:renamePeriod', lan: true, run: (ctx, input) => sigma.renamePeriod(input, ctx.actor()) },
    removeSigmaPeriod: { channel: 'sigma:removePeriod', lan: false, run: (ctx, input) => sigma.removePeriod(input, ctx.actor()) },

    listNce: { channel: 'nce:list', lan: true, run: (ctx) => { nceReader(ctx); return nce.listNce(); } },
    listNceSummary: { channel: 'nce:listSummary', lan: true, run: (ctx) => nce.listNceSummary(ctx.actor()) },
    listNceQueue: { channel: 'nce:listQueue', lan: true, run: (ctx) => { nceReader(ctx); return nce.listNceQueue(); } },
    getNce: { channel: 'nce:get', lan: true, run: (ctx, id) => nce.getNce(id, nceReader(ctx)) },
    listNceUsers: { channel: 'nce:listUsers', lan: true, run: (ctx) => { nceReader(ctx); return nce.listNceUsers(); } },
    getNceConfig: { channel: 'nce:getConfig', lan: true, run: (ctx) => { nceReader(ctx); return nce.getNceConfig(); } },
    saveNceConfig: { channel: 'nce:saveConfig', lan: false, run: (ctx, input) => nce.saveNceConfig(input, ctx.actor()) },
    previewNceRelease: { channel: 'nce:previewRelease', lan: true, run: (ctx, input) => { nceReader(ctx); return nce.previewNceRelease(input); } },
    // Ngoại kiểm: đọc mở cho mọi vai trò đã đăng nhập; xem trước là bước của luồng nhập nên cần quyền ghi.
    listEqaRounds: { channel: 'eqa:listRounds', lan: true, run: (ctx) => { ctx.actor(); return eqa.listEqaRounds(); } },
    getEqaRound: { channel: 'eqa:getRound', lan: true, run: (ctx, id) => { ctx.actor(); return eqa.getEqaRound(id); } },
    getEqaRoundSummary: { channel: 'eqa:getRoundSummary', lan: true, run: (ctx, id) => { ctx.actor(); return eqa.getEqaRoundSummary(id); } },
    listEqaCorrective: { channel: 'eqa:listCorrective', lan: true, run: (ctx, scope) => { ctx.actor(); return eqa.listEqaCorrective(scope); } },
    getEqaCorrectiveEvidence: { channel: 'eqa:getCorrectiveEvidence', lan: true, run: (ctx, input) => { ctx.actor(); return eqa.getEqaCorrectiveEvidence(input); } },
    getEqaReport: { channel: 'eqa:getReport', lan: true, run: (ctx, scope, reviewId) => eqa.getEqaReport(scope, reviewId, canWriteRole(ctx.actor().role)) },
    getEqaWorkload: { channel: 'eqa:getWorkload', lan: true, run: (ctx, scope) => { ctx.actor(); return eqa.getEqaWorkload(scope); } },
    reviewEqaReport: { channel: 'eqa:reviewReport', lan: true, run: (ctx, input) => eqa.reviewEqaReport(input, ctx.actor()) },
    getEqaSeries: { channel: 'eqa:getSeries', lan: true, run: (ctx, testId) => { ctx.actor(); return eqa.getEqaSeries(testId); } },
    listEqaAttention: { channel: 'eqa:listAttention', lan: true, run: (ctx, input) => { ctx.actor(); return eqa.listEqaAttention(input); } },
    getEqaInstrumentGrid: { channel: 'eqa:getInstrumentGrid', lan: true, run: (ctx, input) => { ctx.actor(); return eqa.getEqaInstrumentGrid(input); } },
    previewEqaImport: { channel: 'eqa:previewImport', lan: true, run: (ctx, input) => { nceReader(ctx); return eqa.previewEqaImport(input); } },
    importEqaRound: { channel: 'eqa:importRound', lan: true, run: (ctx, input) => eqa.importEqaRound(input, ctx.actor()) },
    cancelEqaRound: { channel: 'eqa:cancelRound', lan: true, run: (ctx, input) => eqa.cancelEqaRound(input, ctx.actor()) },
    // Lịch và hạn nộp ngoại kiểm: việc của KTV, cùng nhóm với nhập báo cáo.
    listEqaSchedule: { channel: 'eqa:listSchedule', lan: true, run: (ctx) => { ctx.actor(); return eqa.listEqaSchedule(); } },
    // Máy trạm nhận nhắc hạn của chính tài khoản đăng nhập, dùng chung ngày nhắc trên máy chủ.
    claimEqaReminders: { channel: 'eqa:claimReminders', lan: true, run: (ctx) => eqa.claimEqaReminders(ctx.actor()) },
    listEqaPrograms: { channel: 'eqa:listPrograms', lan: true, run: (ctx) => { ctx.actor(); return eqa.listEqaPrograms(); } },
    // KTV chọn người phụ trách ở máy trạm; chỉ trả danh tính, không mở quyền quản trị người dùng.
    listEqaAssignees: { channel: 'eqa:listAssignees', lan: true, run: (ctx) => { ctx.actor(); return eqa.listEqaAssignees(); } },
    saveEqaSchedule: { channel: 'eqa:saveSchedule', lan: true, run: (ctx, input) => eqa.saveEqaSchedule(input, ctx.actor()) },
    markEqaSubmitted: { channel: 'eqa:markSubmitted', lan: true, run: (ctx, input) => eqa.markEqaSubmitted(input, ctx.actor()) },
    removeEqaSchedule: { channel: 'eqa:removeSchedule', lan: true, run: (ctx, input) => eqa.removeEqaSchedule(input, ctx.actor()) },
    createNce: { channel: 'nce:create', lan: true, run: (ctx, input) => nce.createNce(input, ctx.actor()) },
    attachNceRun: { channel: 'nce:attachRun', lan: true, run: (ctx, input) => nce.attachNceRun(input, ctx.actor()) },
    updateNce: { channel: 'nce:update', lan: true, run: (ctx, input) => nce.updateNce(input, ctx.actor()) },
    addNceAction: { channel: 'nce:addAction', lan: true, run: (ctx, input) => nce.addNceAction(input, ctx.actor()) },
    updateNceAction: { channel: 'nce:updateAction', lan: true, run: (ctx, input) => nce.updateNceAction(input, ctx.actor()) },
    completeNceAction: { channel: 'nce:completeAction', lan: true, run: (ctx, input) => nce.completeNceAction(input, ctx.actor()) },
    cancelNceAction: { channel: 'nce:cancelAction', lan: true, run: (ctx, input) => nce.cancelNceAction(input, ctx.actor()) },
    recordNceTechnicalAssessment: { channel: 'nce:recordTechnicalAssessment', lan: true, run: (ctx, input) => nce.recordNceTechnicalAssessment(input, ctx.actor()) },
    recordNcePatientImpact: { channel: 'nce:recordPatientImpact', lan: true, run: (ctx, input) => nce.recordNcePatientImpact(input, ctx.actor()) },
    releaseNce: { channel: 'nce:release', lan: true, run: (ctx, input) => nce.releaseNce(input, ctx.actor()) },
    reviewNceEffectiveness: { channel: 'nce:reviewEffectiveness', lan: true, run: (ctx, input) => nce.reviewNceEffectiveness(input, ctx.actor()) },
    submitNce: { channel: 'nce:submit', lan: true, run: (ctx, input) => nce.submitNce(input, ctx.actor()) },
    approveNce: { channel: 'nce:approve', lan: true, run: (ctx, input) => nce.approveNce(input, ctx.actor()) },
    returnNce: { channel: 'nce:return', lan: true, run: (ctx, input) => nce.returnNce(input, ctx.actor()) },
    cancelNce: { channel: 'nce:cancel', lan: true, run: (ctx, input) => nce.cancelNce(input, ctx.actor()) },

    // Máy trạm được tra cứu, nhập xuất, ghi sổ sử dụng và đề nghị sửa. Quản trị kho làm trên máy chính.
    getInventory: { channel: 'inventory:read', lan: true, run: (_ctx, query) => inventory.read(query) },
    saveInventory: { channel: 'inventory:save', lan: true, run: (ctx, input) => inventory.post(input, ctx.actor()) },
    saveInventoryAdmin: { channel: 'inventory:admin', lan: false, run: (ctx, input) => inventory.save(input, ctx.actor()) },
    previewInventoryImport: { channel: 'inventory:preview', lan: false, run: (ctx, input) => inventory.preview(input, ctx.actor()) },
    commitInventoryImport: { channel: 'inventory:import', lan: false, run: (ctx, input) => inventory.import(input, ctx.actor()) },
    listReagentComparisons: { channel: 'reagent:listComparisons', lan: true, run: () => reagent.listComparisons() },
    listReagentOperators: { channel: 'reagent:listOperators', lan: true, run: (ctx) => { ctx.actor(); return reagent.listOperators(); } },
    createReagentComparison: { channel: 'reagent:createComparison', lan: true, run: (ctx, input) => reagent.createComparison(input, ctx.actor()) },
    saveReagentMetadata: { channel: 'reagent:saveMetadata', lan: true, run: (ctx, input) => reagent.saveMetadata(input, ctx.actor()) },
    saveReagentRows: { channel: 'reagent:saveRows', lan: true, run: (ctx, input) => reagent.saveRows(input, ctx.actor()) },
    listInstrumentEvents: { channel: 'instrumentEvent:list', lan: true, run: (_ctx, input) => instrumentEvent.listEvents(input) },
    saveInstrumentEvent: { channel: 'instrumentEvent:save', lan: true, run: (ctx, input) => instrumentEvent.saveEvent(input, ctx.actor()) },
    voidInstrumentEvent: { channel: 'instrumentEvent:void', lan: true, run: (ctx, input) => instrumentEvent.voidEvent(input, ctx.actor()) },
    closeReagentComparison: { channel: 'reagent:closeComparison', lan: true, run: (ctx, input) => reagent.closeComparison(input, ctx.actor()) },
    reviewReagentZones: { channel: 'reagent:reviewZones', lan: false, run: (ctx, input) => reagent.reviewZones(input, ctx.actor()) },
    removeReagentComparison: { channel: 'reagent:removeComparison', lan: false, run: (ctx, input) => reagent.removeComparison(input, ctx.actor()) },
    listReagentQuickValues: { channel: 'reagent:listQuickValues', lan: true, run: (_ctx, input) => reagent.listQuickValues(input) },
    addReagentQuickValue: { channel: 'reagent:addQuickValue', lan: true, run: (ctx, input) => reagent.addQuickListValue(input, ctx.actor()) },
    removeReagentQuickValue: { channel: 'reagent:removeQuickValue', lan: true, run: (ctx, input) => reagent.removeQuickListValue(input, ctx.actor()) },

    getLabProfile: { channel: 'settings:getLabProfile', lan: true, run: () => settings.getLabProfile() },
    getShiftReminders: { channel: 'dashboard:reminders', lan: true, run: ctx => settings.getShiftReminders(ctx.actor(), report.getQcMonthlyReview) },
    getReminderOptions: { channel: 'settings:reminderOptions', lan: false, run: ctx => settings.getReminderOptions(ctx.actor()) },
    saveReminderOption: { channel: 'settings:saveReminderOption', lan: false, run: (ctx, input) => settings.saveReminderOption(input, ctx.actor()) },
    getLoginBrand: { channel: 'settings:getLoginBrand', lan: true, run: () => settings.getLoginBrand() },
    saveLabProfile: { channel: 'settings:saveLabProfile', lan: false, run: (ctx, input) => settings.saveLabProfile(input, ctx.actor()) },
    getStorageInfo: { channel: 'settings:getStorageInfo', lan: true, run: () => settings.getStorageInfo() },
    // Một chiều, chặn "Xoá sạch dữ liệu test": quản trị làm trên máy chính.
    enableOperationMode: { channel: 'settings:enableOperationMode', lan: false, run: (ctx) => settings.enableOperationMode(ctx.actor()) },
    saveSessionLock: { channel: 'settings:saveSessionLock', lan: false, run: (ctx, input) => settings.saveSessionLock(input, ctx.actor()) },

    listPeriodLocks: { channel: 'report:listPeriodLocks', lan: true, run: () => report.listPeriodLocks() },
    // Chỉ trả mẫu của trang được phép in, không cấp quyền đọc toàn bộ thiết lập.
    getWestgardPrintForm: { channel: 'westgard:printForm', lan: true, run: () => report.getReportTemplateSettings().westgard },
    getReagentPrintForm: { channel: 'reagent:printForm', lan: true, run: () => report.getReportTemplateSettings().reagent },
    getReportTemplateSettings: { channel: 'report:getTemplateSettings', lan: true, run: () => report.getReportTemplateSettings() },
    saveReportTemplateSettings: { channel: 'report:saveTemplateSettings', lan: false, run: (ctx, input) => report.saveReportTemplateSettings(input, ctx.actor()) },
    getQcMonthlyReview: { channel: 'report:getMonthlyReview', lan: true, run: (_ctx, ym) => report.getQcMonthlyReview(ym) },
    getQcMonthlyReviewSignedCopy: { channel: 'report:getMonthlyReviewSignedCopy', lan: true, run: (_ctx, ym, signatureId) => report.getQcMonthlyReviewSignedCopy(ym, signatureId) },
    signQcMonthlyReview: { channel: 'report:signMonthlyReview', lan: false, run: (ctx, input) => report.signQcMonthlyReview(input, ctx.actor()) },
    lockPeriod: { channel: 'report:lockPeriod', lan: false, run: (ctx, input) => report.lockPeriod(input, ctx.actor()) },
    unlockPeriod: { channel: 'report:unlockPeriod', lan: false, run: (ctx, input) => report.unlockPeriod(input, ctx.actor()) },
    // Máy trạm cần danh sách nhóm lô của xét nghiệm để lọc cùng báo cáo nội kiểm.
    listIqcReportLotGroups: { channel: 'report:listIqcReportLotGroups', lan: true, run: (_ctx, testId) => report.listIqcReportLotGroups(testId) },
    listIqcReportLotGroupsBatch: { channel: 'report:listIqcReportLotGroupsBatch', lan: true, run: (_ctx, testIds) => report.listIqcReportLotGroupsBatch(testIds) },
    queryIqcReport: { channel: 'report:queryIqcReport', lan: true, run: (_ctx, input) => report.queryIqcReport(input) },
    queryReport: { channel: 'report:queryReport', lan: true, run: (_ctx, input) => report.queryReport(input) },

    getLisSettings: { channel: 'lis:getSettings', lan: true, run: (ctx) => lis.getSettings(ctx.actor()) },
    saveLisSettings: { channel: 'lis:saveSettings', lan: false, run: (ctx, input) => lis.saveSettings(input, ctx.actor()) },
    pullLisQueue: { channel: 'lis:pullQueue', lan: true, run: (ctx) => lis.pullQueue(ctx.actor()) },
    importLisResult: { channel: 'lis:importResult', lan: true, run: (ctx, input) => lis.importResult(input, ctx.actor()) },
    rejectLisResult: { channel: 'lis:rejectResult', lan: true, run: (ctx, input) => lis.rejectResult(input, ctx.actor()) },
  };
}

type AnyOperation = { channel: string; lan: boolean; run(ctx: CallContext, ...args: unknown[]): unknown };
function entriesOf(tables: object[]): [string, AnyOperation][] {
  return tables.flatMap((table) => Object.entries(table) as [string, AnyOperation][]);
}

/** Đăng ký mọi dòng của các bảng lên `ipcMain` (hoặc bản giả trong test).
 * Kênh trùng giữa hai dòng là lỗi lập trình: ném ngay lúc khởi động. */
export function registerIpcOperations(
  ipc: { handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void },
  tables: object[],
  ctx: CallContext,
  gate?: AccessGate,
): void {
  const seen = new Set<string>();
  for (const [name, operation] of entriesOf(tables)) {
    if (seen.has(operation.channel)) throw new Error(`Kênh IPC bị khai hai lần: ${operation.channel} (${name}).`);
    seen.add(operation.channel);
    ipc.handle(operation.channel, (_event, ...args) => invokeOperation(name, operation, ctx, args, gate));
  }
}

export const LAN_UNKNOWN_OPERATION = {
  ok: false as const,
  error: { code: 'unknown-operation', message: 'Thao tác không được mở qua mạng nội bộ.' },
};

/** Bộ điều phối RPC của máy trạm LAN: tra ĐÚNG tên hàm `QcApi` trong danh
 * sách `lan: true`, chạy với actor của phiên HTTP. Không xếp hàng: mỗi lời
 * gọi mang danh tính riêng nên chạy song song như IPC của máy chính. */
export function createLanInvoker(tables: object[], gate?: AccessGate): (method: string, args: unknown[], actor: Actor, locked?: () => boolean) => Promise<unknown> {
  // `Map` thay vì tra thuộc tính object: tên như `constructor`, `__proto__`
  // không được khớp vào prototype.
  const allowed = new Map(entriesOf(tables).filter(([, operation]) => operation.lan));
  return async (method, args, actor, locked) => {
    const operation = allowed.get(method);
    if (!operation) return LAN_UNKNOWN_OPERATION;
    try {
      return await invokeOperation(method, operation, { actor: () => actor, locked }, args, gate);
    } catch (error) {
      // Thao tác đọc ném lỗi; qua HTTP thì gói lại kèm `readFailed` để client
      // LAN ném lại đúng lỗi, thay vì nhận một object lỗi ở chỗ chờ mảng.
      return { ...errorResult(error, method), readFailed: true };
    }
  };
}

/** Biến bảng thành các hàm `QcApi` gắn sẵn một ngữ cảnh — dùng cho bản xem
 * trước, nơi renderer gọi thẳng hàm thay vì qua IPC. */
export type BoundOperations<N extends ApiName> = { [K in N]: (...args: Args<K>) => Promise<Result<K>> };
export function bindOperations<N extends ApiName>(table: OperationTable<N>, ctx: CallContext, gate?: AccessGate): BoundOperations<N> {
  return Object.fromEntries(entriesOf([table]).map(([name, operation]) =>
    [name, (...args: unknown[]) => invokeOperation(name, operation, ctx, args, gate)])) as unknown as BoundOperations<N>;
}
