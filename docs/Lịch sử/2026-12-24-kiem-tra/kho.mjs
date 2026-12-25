// Chạy từ thư mục gốc sau khi biên dịch main. Chỉ tạo dữ liệu SQLite trong bộ nhớ.
import {readFileSync} from 'node:fs'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
const req = createRequire(process.cwd() + '/package.json')
const { openDatabase } = req('./app-dist/main/db/open-database.js')
const { createInventoryHandlers } = req('./app-dist/main/ipc/inventory-handlers.js')
const { stockLedger, stockDay, availableStock } = req('./app-dist/main/domain/inventory.js')
const admin = {userId:'u1', role:'admin', name:'Quản trị thử', username:'admin', clientId:'test'}
const product = {kind:'item', id:'', code:'001', name:'Vật tư A', unit:'Hộp', category:'Chung', sourceCode:'', trackLot:true, trackExpiry:true, decimals:0, active:true}
const today = stockDay()
const day = '2025-01-01'
function setup() {
  const db = openDatabase(':memory:')
  const api = createInventoryHandlers(db)
  let counter = 0
  const data = () => api.read().data
  const call = draft => api.save({requestId:'kiemtrak-' + (++counter),revision:data().revision,draft},admin)
  function save(draft) {
    const r = call(draft)
    assert.ok(r.ok,r.error?.message)
    return r.data
  }
  const itemId = save(product)
  const line = (quantity, expiry='2099-12-31', lot='A') => ({itemId,lot,quantity:String(quantity),expiry})
  const mov = (kind,day,qty,expiry) => ({kind,day,number:'',note:'Lý do kiểm tra',recipient:'',lines:[line(qty,expiry)]})
  const lots = (date=today) => stockLedger(data(),'',date).lots
  function count(date,quantity) {
    const id = save({kind:'countDraft',id:'',day:date,rows:[{lotId:data().lots[0].id,quantity:String(quantity),note:''}]})
    return save({kind:'closeCount',id})
  }
  return {db, api, data, call, save, itemId, line, mov, lots, count}
}
{
  const {db, save, call, data, line, mov, lots} = setup()
  const voucherId = save(mov('in',day,10))
  const lineId = data().lines[0].id
  const expiry = '2025-01-02'
  const edit = call({kind:'editMovement',voucherId,lineId,day,note:'Lý do kiểm tra',line:line(10,expiry)})
  save({kind:'deleteMovement',voucherId,lineId})
  const afterDelete = {lots:data().lots.length, visible:lots().length}
  const reenter = call(mov('in',day,10,expiry))
  save(mov('in',day,10))
  const out = call(mov('out','2025-01-03',1))
  console.log('Hạn dùng', {edit:edit.error,afterDelete,reenter:reenter.error,out:out.ok})
  db.close()
}
{
  const {db, save, call, mov, lots, count} = setup()
  save(mov('in',day,10))
  count(today,10)
  console.log('Khoá kiểm kê', {shown:availableStock(lots()[0],today)/1000,out:call(mov('out',today,1)).error})
  db.close()
}
{
  const {db, api, call, data, save, line, mov, lots} = setup()
  const name = product.name.normalize('NFD')
  const ExcelJS = req('exceljs')
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Product_Master')
  ws.addRow(['STT','Tên sản phẩm','ĐVT','Mã hàng','Nhóm'])
  ws.addRow([1,name,product.unit,'',product.category])
  const preview = await api.preview({content: Buffer.from(await wb.xlsx.writeBuffer()).toString('base64')},admin)
  assert.ok(preview.ok,preview.error?.message)
  const other = save({...product,code:'',name})
  save(mov('in',day,4))
  save({...mov('in',day,6),lines:[{...line(6),itemId:other}]})
  {
    const id = save({kind:'countDraft',id:'',day,rows:[{lotId:lots().find(l=>l.item_id!==other).id,quantity:'4',note:''}]})
    save({kind:'closeCount',id})
  }
  console.log('Trùng tên', {preview:preview.data.new_items,items:data().items.length,
    distinct:new Set(data().items.map(i=>i.name.normalize('NFC'))).size,
    balances:lots().map(l=>l.end/1000),outOther:call({...mov('out',day,1),lines:[{...line(1),itemId:other}]}).ok})
  db.close()
}
{
  const {db, save, data, call, mov, count} = setup()
  save(mov('in',day,10))
  const rows = [{lotId:data().lots[0].id,quantity:'10',note:''}]
  const id = save({kind:'countDraft',id:'',day,rows})
  count(day,10)
  console.log('Nháp bị kẹt', {close:call({kind:'closeCount',id}).error,
    change:call({kind:'countDraft',id,day:'2025-01-02',rows}).error,
    empty:call({kind:'countDraft',id,day,rows:[]}).error,
    remove:call({kind:'deleteCountDraft',id}).error,
    drafts:data().counts.filter(c=>!c.voucher_id).length})
  db.close()
}
// Chạy phần xử lý của biểu mẫu gốc với các hook giả lập, không khởi động Electron.
const ts = req('typescript')
const renderer = (file, supplied={}) => {
  const source = readFileSync('app/renderer/pages/inventory/'+file,'utf8')
  const {outputText} = ts.transpileModule(source,{fileName:file,compilerOptions:{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,
  }})
  const exports = {}
  function load(name) {
    if (name.startsWith('../../../main/')) return req('./app-dist/main/'+name.slice('../../../main/'.length)+'.js')
    if (name === 'react/jsx-runtime') return req(name)
    return supplied[name] ?? {}
  }
  new Function('exports','require',outputText)(exports,load)
  return exports
}
const shared = renderer('Shared.tsx',{'./lot-expiry':renderer('lot-expiry.ts')})
for (const kind of ['out','dispose']) {
  const {db, save, data, mov, line} = setup()
  save({...mov('in',day,10),lines:[line(10,'2098-01-01','A'),line(10,'2099-01-01','B')]})
  let index = 0
  const stages = []
  const react = {
    useState(initial) {
      const i = index++
      if (i >= stages.length) stages[i] = initial
      return [stages[i],v=>{stages[i]=v}]
    },
    useRef:v=>({current:v}),
    useMemo:fn=>fn(),
  }
  const {MovementEditor} = renderer('MovementEditor.tsx',{
    react,'./Shared':shared,'./useInventoryForm':{useInventoryForm:()=>({form:{clear(){}}})},
    '../../components/AsyncButton':{useAsyncAction:()=>({busy:false})},
  })
  function draw() {
    index = 0
    const root = MovementEditor({initial:{kind,day:'2025-01-03',line:line('','2099-01-01','B')},data:data(),products:[]})
    const form = {}
    function visit(node) {
      if (Array.isArray(node)) node.forEach(visit)
      else if (node?.props) {
        const {name,children}=node.props
        if (name) form[name]=node.props
        visit(children)
      }
    }
    visit(root)
    return form
  }
  draw().lot.onChange({target:{value:'B'}})
  draw().quantity.onChange({target:{value:'3'}})
  draw().note.onChange({target:{value:'Lô B'}})
  const before = draw()
  before.day.onChange('2025-01-02')
  const after = draw()
  console.log('Đổi ngày',kind,{before:before.lot.value,after:after.lot.value,quantity:after.quantity.value,note:after.note.value})
  db.close()
}
{
  const {db,itemId,save,mov,lots} = setup()
  save(mov('in',day,10))
  save({...product,id:itemId,active:false})
  const {stockReport} = renderer('reports.ts',{'./Shared':shared})
  const report = stockReport(lots(),{from:'',to:today},'Tất cả lô')
  console.log('Báo cáo tồn kho',report.headers,report.rows)
  db.close()
}
{
  const {db, api, data, save, mov, count} = setup()
  const voucherId = save(mov('in',day,10))
  count(day,10)
  const tech = {...admin,userId:'t',role:'technician',username:'tech',name:'KTV'}
  const request = (n,reason) => api.post({requestId:'yeucau-'+n,revision:data().revision,
    draft:{kind:'request',voucherId,reason}},tech)
  const first = request(1,'Ghi nhầm')
  const second = request(2,'Cập nhật lại')
  console.log('Yêu cầu sửa sau chốt', {first:first.ok,second:second.error?.message,pending:data().vouchers[0].correction})
  db.close()
}
{
  const {db, data, save, call, mov, count, lots} = setup()
  console.log('Kiểm kê trực tiếp', {empty:data().lots.length,ok:call(mov('count',day,10)).ok,after:lots().map(l=>l.end/1000)})
  db.close()
}
{
  const {db, data, save, call, mov, count, lots} = setup()
  save(mov('in',day,10))
  const voucherId = save(mov('out',day,3))
  count('2025-01-02',7)
  const lineId = data().lines.find(l=>l.voucher_id===voucherId).id
  const edit = call({kind:'deleteMovement',voucherId,lineId})
  const reverse = call({kind:'reverse',voucherId,reason:'Đảo phiếu'})
  console.log('Đảo phiếu xuất sau chốt', {edit:edit.error?.message,reverse:reverse.ok,count:data().counts[0].rows[0].actual/1000,after:lots().map(l=>l.end/1000)})
  db.close()
}
