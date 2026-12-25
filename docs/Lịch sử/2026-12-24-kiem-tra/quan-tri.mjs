// Mỗi ca có cơ sở dữ liệu giả riêng. Các kiểm tra xác nhận hiện tượng trước sửa.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const require = createRequire(import.meta.url)
const main = name => require('../../../app-dist/main/' + name + '.js')
const { openDatabase } = main('db/open-database')
const { createAuthHandlers } = main('ipc/auth-handlers')
const { createNceHandlers } = main('ipc/nce-handlers')
const { createConfigHandlers } = main('ipc/config-handlers')
const { createAuditHandlers } = main('ipc/audit-handlers')
const { addChangeListener, writeAudit } = main('ipc/shared')
const pages = main('domain/page-roles')
const { hasUserCapability } = main('domain/capabilities')
const { formatAuditDetailVN } = main('domain/audit-format')
const { initialsFromName } = main('domain/name-initials')
const admin = { userId:'admin-test', username:'quantri', name:'Quản trị thử', role:'admin', clientId:'may-thu' }
const staff = { ...admin, userId:'ktv-cu', username:'ktv-thu', name:'Kỹ thuật viên thử', role:'technician' }
const oldTime = '2020-10-25T03:04:05.678Z'
const now = Date.parse('2026-12-24T10:00:00Z')

// Biên dịch riêng các hàm thuần và kho trạng thái giao diện, không mở cửa sổ Electron.
function renderer(file, imports, window) {
  const ts = require('typescript')
  const source = readFileSync(new URL('../../../app/renderer/' + file, import.meta.url), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: { target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS } }).outputText
  const out = {}
  new Function('exports', 'require', 'window', js)(out, name => {
    assert.ok(Object.hasOwn(imports, name), name)
    return imports[name]
  }, window)
  return out
}
const { userAccessSummary, userAccessChanges } = renderer('pages/users/user-access.ts', {'../../lib/permissions': pages})
function ok(response) {
  assert.equal(response.ok, true, JSON.stringify(response.error))
  return response.data
}
function run(label, fn) {
  test(label, async t => {
    t.mock.timers.enable({ apis:['Date'], now })
    const db = openDatabase(':memory:')
    t.after(() => db.close())
    const auth = createAuthHandlers(db), audit = createAuditHandlers(db), nce = createNceHandlers(db)
    function seed(a) {
      db.prepare('INSERT INTO users(id,username,name,initials,role) VALUES(?,?,?,?,?)')
        .run(a.userId, a.username, a.name, initialsFromName(a.name), a.role)
    }
    seed(admin)
    seed(staff)
    const query = (params = {}) => ok(audit.query(params, admin))
    const get = () => auth.getUser(staff.userId)
    function edit(picked, grants = []) {
      const user = get()
      const changes = userAccessChanges(user, user.role, new Set(picked), new Set(grants))
      return ok(auth.updateUser({ id:user.id, expectedVersion:user.edit_version,
        data:{ name:user.name, role:user.role, active:user.active, ...changes } }, admin))
    }
    function assign() {
      const { record } = ok(nce.createNce({ data:{ source:'other', phase:'pre', detectedAt:'2026-12-23',
        description:'Thiếu thông tin mẫu thử', correction:'Liên hệ nơi gửi mẫu', holdResults:true, ownerUserId:staff.userId } }, admin))
      return ok(nce.addNceAction({ data:{ id:record.id, expectedVersion:record.row_version,
        action:{ kind:'corrective', description:'Rà soát phiếu nhận mẫu', ownerUserId:staff.userId, dueDate:'2026-12-26' } } }, admin))
    }
    const result = await fn({ db, auth, audit, nce, query, get, edit, seed, assign, clock:t.mock.timers })
    t.diagnostic(JSON.stringify(result))
  })
}

run('ND01 · Xoá người phụ trách NCE và hành động đang mở', ({ auth, nce, assign }) => {
  const before = assign()
  ok(auth.deleteUser({ id:staff.userId }, admin))
  const after = nce.getNce(before.record.id, admin)
  const owners = view => [view.record, view.actions[0]].map(v => [v.owner_user_id, v.owner_name, v.status])
  assert.deepEqual(owners(before), Array(2).fill([staff.userId, staff.name, 'open']))
  assert.deepEqual(owners(after), Array(2).fill([staff.userId, '', 'open']))
  return { before:owners(before), after:owners(after) }
})
run('ND02 · Giao việc cho KTV chỉ có Tổng quan', ({ nce, edit, assign }) => {
  const user = edit(['dash'])
  assert.equal(pages.canUserAccessPage('actions', user), false)
  assert.ok(nce.listNceUsers().some(u => u.id === user.id))
  const view = assign()
  assert.equal(view.record.owner_user_id, user.id)
  assert.equal(view.actions[0].owner_user_id, user.id)
  return { pages:user.pagePerms, dossier:view.record.owner_user_id, action:view.actions[0].owner_user_id }
})
run('ND03 · Đối chiếu mô tả quyền với các điều kiện ký và đánh giá', ({ edit, assign, nce }) => {
  const user = edit(['actions','eqa','report'], ['qc.config','nce.release','nce.approve'])
  const summary = userAccessSummary(user)
  assert.doesNotMatch(summary.capabilities, /tháng|ngoại kiểm|bệnh nhân/i)
  const view = nce.getNce(assign().record.id, staff)
  const conditions = [hasUserCapability(user, 'qc.config'), hasUserCapability(user, 'nce.approve'), view.can.patient_impact]
  assert.deepEqual(conditions, [true,true,true])
  return { summary, conditions }
})
run('ND04 · Lưu lại hồ sơ nguyên trạng', ({ db, query, get, edit }) => {
  const row = () => db.prepare('SELECT * FROM users WHERE id=?').get(staff.userId)
  const before = row(), changes = []
  const dispose = addChangeListener(p => changes.push(...p.tables))
  try { edit(pages.userPageIds(get())) } finally { dispose() }
  assert.deepEqual(row(), before)
  assert.equal(query().rows[0].type, 'Sửa người dùng')
  assert.ok(changes.includes('users'))
  return { changes, event:query().rows[0].detail }
})
run('ND05 · Đối chiếu thao tác xoá từ danh sách cũ với thao tác khoá', ({ auth, get, edit }) => {
  const opened = get()
  const current = edit(['entry'])
  assert.notEqual(current.edit_version, opened.edit_version)
  const lock = auth.updateUser({ id:opened.id, expectedVersion:opened.edit_version, data:{ active:false } }, admin)
  assert.equal(lock.error.code, 'stale')
  const removed = ok(auth.deleteUser({ id:opened.id }, admin))
  assert.equal(get(), null)
  return { lock:lock.error.code, removed }
})

run('NK01 · Đối chiếu bản lưu trữ với dòng gốc trước khi gỡ', async ({ db, clock, audit, query }) => {
  clock.setTime(Date.parse(oldTime))
  writeAudit(db, staff, 'Nhận mẫu', 'Ca sáng', 'Mẫu thử')
  clock.setTime(now)
  const row = query().rows[0]
  const preview = ok(audit.previewArchive({ data:{ months:12 } }, admin))
  assert.equal(preview.removedCount, 1)
  assert.equal(preview.csv, ok(audit.exportCsv({}, admin)))
  const values = preview.csv.split('\n')[1].split(',')
  const missing = ['id','userId','clientId','ts'].filter(key => !values.includes(row[key]))
  assert.deepEqual(missing, ['id','userId','clientId','ts'])
  assert.equal(row.ts, oldTime)
  const { CSV_BOM, matchesArchivedCsv } = renderer('lib/export.ts', {})
  assert.equal(await matchesArchivedCsv(new Blob([CSV_BOM, preview.csv, ' ']), preview.csv), false)
  assert.equal(await matchesArchivedCsv(new Blob([CSV_BOM, preview.csv]), preview.csv), true)
  const removed = ok(audit.archive({ data:{ months:12, previewId:preview.previewId } }, admin))
  assert.equal(removed.removedCount, 1)
  assert.equal(query().rows.some(r => r.id === row.id), false)
  return { missing, header:preview.csv.split('\n')[0], time:values[1], removed:removed.removedCount }
})
run('NK02 · Hai lần thay quyền thẻ cùng số lượng', ({ edit, query }) => {
  const first = edit(['entry']), second = edit(['sigma'])
  const details = query().rows.map(row => row.detail)
  assert.deepEqual(first.pagePerms, ['entry'])
  assert.deepEqual(second.pagePerms, ['sigma'])
  assert.equal(details.length, 2)
  assert.equal(details[0], details[1])
  return { before:first.pagePerms, after:second.pagePerms, details }
})
run('NK03 · Hai tài khoản kế tiếp cùng họ tên và tên đăng nhập', ({ db, auth, seed, query }) => {
  writeAudit(db, staff, 'Nhận mẫu', 'Ca sáng', 'Mẫu A')
  ok(auth.deleteUser({ id:staff.userId }, admin))
  const next = { ...staff, userId:'ktv-moi' }
  seed(next)
  writeAudit(db, next, 'Nhận mẫu', 'Ca chiều', 'Mẫu B')
  const people = query({includeActors:true}).actors.filter(a => a.username === staff.username)
  const options = people.map(a => [a.user + ' · @' + a.username, query({ actorKey:a.actor_key }).rows[0].target])
  assert.equal(people.length, 2)
  assert.equal(options[0][0], options[1][0])
  assert.notEqual(options[0][1], options[1][1])
  return options
})
run('NK04 · Sự kiện máy chính không có vai trò', ({ db, audit, query }) => {
  const actor = { userId:'', username:'activation', name:'Kích hoạt tại máy chính', role:'', clientId:'app-desktop' }
  writeAudit(db, actor, 'Kích hoạt phần mềm', 'Sự kiện thử')
  const result = query({ query:'chi xem' })
  assert.equal(result.filteredCount, 1)
  assert.equal(result.rows[0].role, '')
  const csv = ok(audit.exportCsv({}, admin))
  assert.match(csv, /,Chỉ xem,/)
  return { stored:result.rows[0].role, role:pages.roleLabel(result.rows[0].role), matches:result.filteredCount }
})
run('NK05 · Mã máy trông giống ngày trong chi tiết', ({ db, query, audit }) => {
  const code = 'X-2026-13-40-A'
  ok(createConfigHandlers(db).saveInstrument({ data:{ name:code } }, admin))
  const row = query().rows[0]
  assert.ok(row.detail.includes(code))
  const formatted = formatAuditDetailVN(row.detail)
  assert.ok(formatted.includes('X-40/13/2026-A'))
  assert.equal(query({query:'X-40/13/2026-A'}).filteredCount, 1)
  assert.ok(ok(audit.exportCsv({}, admin)).includes('X-40/13/2026-A'))
  return { target:row.target, raw:row.detail, formatted }
})
run('NK06 · Tra cứu mã dòng và tên hiển thị nguyên dấu đầu', ({ db, query }) => {
  writeAudit(db, staff, 'Nhận mẫu', 'Ca sáng', 'Mẫu thử')
  const counts = ['#1','1','@ktv-thu','ktv-thu','nhan mau'].map(term => query({query:term}).filteredCount)
  assert.deepEqual(counts, [0,1,0,1,1])
  return counts
})
run('NK07 · Trạng thái bảng trong khi đổi nội dung tìm', async ({ db, query }) => {
  writeAudit(db, staff, 'Nhận mẫu', 'Ca sáng', 'Mẫu A')
  writeAudit(db, staff, 'Nhận mẫu', 'Ca chiều', 'Mẫu B')
  const { useAuditStore:store } = renderer('store/audit-store.ts', { zustand:require('zustand') },
    { qcApi:{ queryActivity: async params => ({ok:true, data:query(params)}) } })
  const rows = () => store.getState().result.rows.map(r => r.target)
  await store.getState().load(true)
  store.getState().setQuery('Ca sáng')
  const pending = { query:store.getState().query, rows:rows() }
  await store.getState().load()
  assert.deepEqual(pending.rows, ['Mẫu B','Mẫu A'])
  assert.deepEqual(rows(), ['Mẫu A'])
  return { pending, loaded:rows() }
})
