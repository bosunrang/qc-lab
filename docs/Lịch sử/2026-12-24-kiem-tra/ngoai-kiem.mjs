// Chạy từ gốc kho sau khi biên dịch main. Mỗi ca chỉ dùng SQLite trong bộ nhớ.
// node "docs/Lịch sử/2026-12-24-kiem-tra/ngoai-kiem.mjs"
// In kết quả thực tế để đối chiếu. Các thay đổi trên dữ liệu mẫu PDF đều ở bản sao trong bộ nhớ.
import { createRequire } from 'node:module'
const require = createRequire(process.cwd() + '/index.js')
const { openDatabase } = require('./app-dist/main/db/open-database.js')
const { createConfigHandlers } = require('./app-dist/main/ipc/config-handlers.js')
const { createEqaHandlers } = require('./app-dist/main/ipc/eqa-handlers.js')
const { eqaPaperModel } = require('./app-dist/main/domain/eqa/report-form.js')
const { eqaRoundZ, eqaClass } = require('./app-dist/main/domain/eqa/evaluation.js')
const actor = {userId:'admin', username:'admin', name:'Quản trị', role:'admin', clientId:'test'}
const actor2 = {...actor, userId:'user-b', name:'Người thứ hai', clientId:'test2'}
const must = r => { if (!r.ok) throw Error(JSON.stringify(r)); return r.data }
const base = {program:'VEQAS', provider:'Trung tâm', programCode:'BC', unitCode:'100', year:2026, round:'ĐỢT 01', reportDate:'2026-02-21'}
function run(name, fn) {
  const db = openDatabase(':memory:')
  try {
    const c = createConfigHandlers(db), e = createEqaHandlers(db)
    const [a,b] = ['Máy A','Máy B'].map(name => must(c.saveInstrument({data:{name}},actor)).id)
    const test = { name:'Sodium (Na)', instrumentId:a, unit:'mmol/L', teaRefKey:'qclab-sodium', operationalTeaSource:'clia' }
    const id = must(c.saveTest({ data:test },actor)).id
    const input = (row={},round={}) => ({round:{...base,...round},source:'pdf',sourceName:'bc.pdf',
      rows:[{ref:'Na',code:'Na',instrument:'Máy A',sample:'M1',unit:'mmol/L',result:141,assigned:140,sigmaP:1,zProvider:1,peer:{},...row}],
      mappings:[{code:'Na',instrument:'Máy A',testId:id}]})
    const add = (row,round) => must(e.importEqaRound({data:input(row,round)},actor)).round
    const plan = {programName:base.program,provider:base.provider, year:2026, round:base.round, dueDate:'2026-02-12',runDate:'2026-02-10'}
    const schedule = (instrumentIds=[]) => must(e.saveEqaSchedule({data:{...plan,instrumentIds}},actor))
    console.log(name)
    fn({db,c,e,a,b,id,test,input,add,plan,schedule})
  } catch(err) { console.error(err);process.exitCode=1 } finally { db.close() }
}

run("Chuyển máy",({e,c,id,b,test,add,schedule,a})=>{
 schedule([a]);const r=add();console.log(e.listEqaSchedule()[0].status)
 must(c.saveTest({id,data:{...test,instrumentId:b}},actor))
 console.log(e.getEqaRound(r.id).results[0].instrument_name,e.listEqaSchedule()[0].status)
})
run("Đổi lịch",({e,plan,add,schedule})=>{
 const {id}=schedule();add();console.log(e.listEqaSchedule()[0].status,e.removeEqaSchedule({data:{id}},actor))
 const moved=must(e.saveEqaSchedule({id,data:{...plan,round:'ĐỢT 02'}},actor))
 console.log(moved.round,moved.status,'Cho phép xóa',e.removeEqaSchedule({data:{id}},actor).ok)
})
run("Nộp chồng",({e,schedule,a,b})=>{
 const {id}=schedule([a,b]);for(const [who,m] of [[actor,a],[actor2,b]]) console.log(must(e.markEqaSubmitted({data:{id,instrumentIds:[m]}},who)).instruments.map(x=>[x.instrument_name,!!x.submitted_at]))
})

run("Chữ ký",({e,add})=>{
  const round=add({result:143,zProvider:3})
  const scope={programId:round.program_id,year:round.year,roundId:round.id}
  const first = e.getEqaReport(scope)
  const sign = (kind,conclusion,extra={}) => must(e.reviewEqaReport({data:{scope,expectedFingerprint:first.fingerprint,kind,conclusion,communication:'Đã truyền đạt cho nhân viên liên quan.',warningNote:'',receivedDate:'2026-02-22',nextReviewDate:'',alternatives:[],assessment:'pending',carDecision:'pending',...extra}},actor))
  sign('preliminary_review','Nhận định sơ khởi A')
  const pending=sign('analysis_review','Nhận định phân tích A')
  console.log('Yêu cầu điều tra, chưa chốt CAR',pending.requires_investigation,e.getEqaWorkload(scope).rounds[0])
  const done=sign('analysis_review','Nhận định phân tích A',{carDecision:'recorded',carReference:'NCE-001'})
  const changed=sign('preliminary_review','Nhận định sơ khởi B',{assessment:'not_appropriate'})
  const model = eqaPaperModel(changed)
  console.log('Trước và sau ký lại sơ khởi',eqaPaperModel(done).carReference,model.preliminary,model.analysis,model.carReference,e.getEqaWorkload(scope).rounds[0])
})
run("Làm tròn",({e,id,add})=>{
 const r=add({assigned:140,result:140.599,sigmaP:0.2,zProvider:null})
 const row=e.getEqaRound(r.id).results[0]
 console.log(row.z,row.z_official,eqaRoundZ(row.z),row.class,e.listEqaCorrective({programId:r.program_id,year:r.year})[0]?.required)
})
run("TEa",({e,id,add})=>{
 const r=add({result:142000,assigned:140000,sigmaP:2000,zProvider:1,unit:'µmol/L'})
 const x=e.getEqaRound(r.id).results[0]
 console.log(x.warnings,x.tea_pct,x.within_tea,x.unit,e.getEqaSeries(id).unit)
})

run("Đổi ánh xạ khi đang xem trước",({e,c,add,a,id,input})=>{
 add()
 const id2=must(c.saveTest({data:{name:'Sodium ion',instrumentId:a,unit:'mmol/L'}},actor)).id
 const queued=input({},{round:'ĐỢT 02'})
 queued.mappings=[]
 const before=must(e.previewEqaImport({data:queued}))
 const other=input({},{round:'ĐỢT 03'})
 other.mappings[0].testId=id2
 must(e.importEqaRound({data:other},actor2))
 const after=must(e.importEqaRound({data:queued},actor))
 console.log('Từ A sang B',before.pairs[0].test_id===id,after.results[0].test_id===id2)
})
const { parseEqaPdfReport } = require('./app-dist/main/domain/eqa/pdf-report.js')
const readVe = () => structuredClone(require('./app/tests/fixtures/veqas-bc20c-dot09.json'))
const readRi = () => structuredClone(require('./app/tests/fixtures/riqas-mc-cycle23-sample7.json'))
{
 const doc=readVe()
 doc.pages[1].find(x=>x.str==='-0.01' && x.y===589.6).str=''
 const p = parseEqaPdfReport(doc)
 console.log('z trong bảng tổng hợp còn -0.01',p.errors,p.warnings,p.rows[0].zProvider)
}
{
 const doc=readRi()
 const replace=(page,from,to)=>{const item=doc.pages[page].find(x=>x.str.includes(from));item.str=item.str.replace(from,to)}
 replace(1,'Mean for Comparison 112.325','Mean for Comparison 110.125')
 replace(1,'SDI -0.38','SDI 0.37')
 replace(4,'Chloride 112.325 111.200 -0.38','Chloride 110.125 111.200 0.37')
 const p=parseEqaPdfReport(doc)
 console.log('So sánh theo nhóm phương pháp',p.errors,p.warnings,p.rows[0])
}

run("Lập NCE với căn cứ thay đổi",({db,e,add})=>{
 const nce=require('./app-dist/main/ipc/nce-handlers.js').createNceHandlers(db)
 db.prepare('INSERT OR IGNORE INTO users(id,username,name,role,active) VALUES (?,?,?,?,1)').run(actor.userId,'qt',actor.name,'admin')
 const row={result:142.4,zProvider:2.4}
 const r=add(row,{round:'ĐỢT 02'})
 const resultId=e.getEqaRound(r.id).results[0].id
 const before=e.getEqaCorrectiveEvidence({resultId,runDate:'2026-02-20'})
 add(row,{reportDate:'2026-02-05'})
 const after=e.getEqaCorrectiveEvidence({resultId,runDate:'2026-02-20'})
 const description='Kết quả ngoại kiểm. '+before.reasons.join(', ')
 const saved=must(nce.createNce({data:{source:'eqa',eqaResultId:resultId,expectedEqaFingerprint:before.fingerprint,eqaRunDate:'2026-02-20',description,correction:'Đã đối chiếu báo cáo và dữ liệu gốc.',holdResults:false,detectedAt:'2026-02-21',ownerUserId:actor.userId}},actor))
 console.log(before.required,after.required,before.fingerprint===after.fingerprint,saved.record.description,JSON.parse(saved.record.eqa_snapshot_json).reasons)
})
run('Một mẫu RIQAS được tính hai lần',({add,id,e})=>{
 for(const sampleNo of ['7','07']) {
   const doc=readRi()
   for(const item of doc.pages.flat()) item.str=item.str.replaceAll('SAMPLE 7','SAMPLE '+sampleNo)
   const pdf=parseEqaPdfReport(doc)
   if(pdf.errors.length) throw Error(pdf.errors.join(', '))
   // Dùng tên đợt do bộ đọc trả về với cùng một dòng Na giả định ở cả hai lần nhập.
   add({result:142.4,zProvider:2.4,sample:''},pdf.round)
 }
 console.log(e.listEqaRounds().map(r=>[r.round,r.round_no]),e.getEqaSeries(id).points.map(p=>[p.j,p.signals]))
})
run('Dấu nộp cũ xuất hiện lại',({e,a,schedule,plan})=>{
 const {id}=schedule()
 const mark=data=>must(e.markEqaSubmitted({data:{id,...data}},actor))
 const save=instrumentIds=>must(e.saveEqaSchedule({id,data:{...plan,instrumentIds}},actor))
 console.log([mark({submitted:true}),save([a]),mark({instrumentIds:[]}),save([])].map(r=>[r.status,!!r.submitted_at,r.instruments.length]))
})
run('Mã CAR còn sau khi đổi lựa chọn',({e,add})=>{
 const r=add()
 const scope={programId:r.program_id,year:r.year,roundId:r.id}
 const draft={scope,expectedFingerprint:e.getEqaReport(scope).fingerprint,kind:'preliminary_review',conclusion:'Đã đánh giá toàn bộ.',communication:'Đã truyền đạt cho nhân viên.',warningNote:'',receivedDate:'2026-02-22',nextReviewDate:'',alternatives:[],assessment:'appropriate',carDecision:'recorded',carReference:'NCE-001'}
 // Chọn lại “Không đề xuất CAR” giống sự kiện onChange của trình soạn, ô mã được ẩn.
 draft.carDecision='not_required'
 const model=eqaPaperModel(must(e.reviewEqaReport({data:draft},actor)))
 console.log(model.carLabel,model.carReference)
})
{
 const stamp='2026-12-23T18:00:00.000Z'
 console.log('Ngày nộp khi cắt UTC so với giờ Việt Nam',stamp.slice(0,10),new Date(stamp).toLocaleDateString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}))
}
run('Ngày chọn mẫu Bias khi bổ sung mẫu khác',({db,e,id,add})=>{
 const sigma=require('./app-dist/main/ipc/sigma-handlers.js').createSigmaHandlers(db)
 add({sample:'M1'},{reportDate:'2026-02-28'})
 const selected=()=>sigma.eqaBias(id,'2026-02',1,1)
 console.log('Số mẫu tháng 2 trước khi bổ sung M2',selected().included.length)
 add({sample:'M2'},{reportDate:'2026-03-01'})
 console.log('Ngày trong EQA',e.getEqaSeries(id).points.map(p=>[p.sample,p.report_date]))
 console.log('Số mẫu tháng 2 sau khi bổ sung M2',selected().included.length,selected().excluded.map(p=>[p.label,p.reportDate,p.reason]))
})
{
 const doc=readVe()
 // Biến thể gần ngưỡng. Bảng tổng hợp ghi 3,00. Trang chi tiết mất trường z trong lớp chữ.
 for(const x of doc.pages[1].filter(x=>x.y>580&&x.y<645)){
   if(x.str==='141.000') x.str='169.236'
   if(x.str==='-0.01') x.str=''
 }
 for(const x of doc.pages[17].filter(x=>x.y===693.1)){
   if(x.str==='141.000') x.str='169.236'
   if(x.str==='-0.01') x.str='3.00'
 }
 const p=parseEqaPdfReport(doc), x=p.rows[0]
 const z=(x.result-x.assigned)/x.sigmaP
 console.log('Trang tổng hợp 3,00',p.errors,x.zProvider,z,eqaClass(x.zProvider??z))
}
