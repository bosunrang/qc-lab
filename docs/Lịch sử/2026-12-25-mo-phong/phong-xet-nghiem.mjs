// Chạy từ thư mục gốc sau npm run build. Mỗi lần chạy có một hồ sơ Electron riêng.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { bootstrapAndLogin, launchApp, login, openPage } from '../../../app/e2e/helpers.mjs';
import { downloadReportExcel } from '../../../app/e2e/report-excel-helper.mjs';
import { readScreen } from './doc-tung-the.mjs';
const require = createRequire(import.meta.url);
const { GatewayStore, LOCAL_ADMIN } = require('../../../app-dist/main/gateway/store.js');
const { startGateway } = require('../../../app-dist/main/gateway/server.js');
const { PAGE_DEFS } = require('../../../app-dist/main/domain/page-roles.js');
const { app, page, errors, userDataDir } = await launchApp();
const dir = path.join(userDataDir, 'minh-chung');
mkdirSync(dir);
console.log(dir);
const account = (username, name, role) => ({ username, name, role, password: randomBytes(16).toString('hex') });
const lab = {
  admin: account('admin', 'Trần Minh An', 'admin'), tech: account('ktv', 'Lê Hải Linh', 'technician'),
  viewer: account('xem', 'Ngô Tuấn Anh', 'viewer'), ym:'2026-11', date:'2026-11-18', runId:'1',
};
const report = { errors, pages: [], checks: [] };
function check(note, value = true) { report.checks.push({ note, value }); console.log(note, typeof value === 'object' ? '' : value); }
function call(method, ...args) { return page.evaluate(([method, args]) => window.qcApi[method](...args), [method, args]); }
function must(result, method) {
  assert.ok(result?.ok, method + ' ' + JSON.stringify(result?.error));
  return result.data;
}
async function save(method, data) { return must(await call(method, {data}), method); }
async function refuse(method, data) {
  const r = await call(method, {data});
  assert.equal(r.ok, false, method + ' ghi thành công ngoài dự kiến');
  return r.error.code;
}
async function switchTo(user) {
  await page.getByRole('button',{name:'Đăng xuất'}).first().click();
  const changed = await login(page, user);
  assert.equal((await call('currentUser')).id, user.id);
  return changed;
}
const snapshot = name => page.screenshot({path:path.join(dir,name + '.png')});
async function setup() {
  await bootstrapAndLogin(page,lab.admin);
  lab.admin.id = (await call('currentUser')).id;
  lab.today = (await call('getBusinessClock')).today;
  await save('saveLabProfile',{name:'PHÒNG XÉT NGHIỆM MÔ PHỎNG',dept:'Khoa Xét nghiệm',brandTitle:'QC Lab · Mẫu',brandSub:'Mô phỏng · Không dùng lâm sàng',logoText:'MP'});
  for (const u of [lab.tech,lab.viewer]) u.id = (await save('createUser',u)).id;
  const devices = [
    ['AU480-A','Sinh hoá','BIO',[
      ['Glucose','mmol/L',10,[5,0.2],[15,0.5]],['Creatinine','µmol/L',15,[85,2.5],[315,8]],
      ['Urea','mmol/L',10,[5.4,0.12],[18,0.42]],['ALT','U/L',20,[26,1.1],[125,4]],['AST','U/L',20,[30,1.2],[155,5]]]],
    ['EasyLyte-B','Điện giải','ION',[
      ['Sodium','mmol/L',4,[140,1.5],[158,1.7]],['Potassium','mmol/L',8,[3.7,0.15],[6.5,0.12]],
      ['Chloride','mmol/L',5,[102,1.3],[117,1.5]]]]
  ];
  lab.tests = [];
  for(const [instrumentName,section,prefix,assays] of devices) {
    const instrumentId = (await save('saveInstrument',{name:instrumentName,section,serial:'SIM-'+prefix})).id;
    const lots = [];
    for (const level of [1,2]) {
      const lotNo = prefix+'-2611-L'+level;
      const row = await save('saveLot',{lotNo,level,opened:'2026-11-01',exp:'2027-06-30'});
      lots.push({id:row.id,lotNo});
    }
    const group = await save('saveLotGroup',{name:prefix+'-2611',lotIds:lots.map(x=>x.id)});
    const testIds = [];
    for(const [name,unit,tea,...limits] of assays) {
      const teaRefKey = 'qclab-'+name.toLowerCase();
      await save('saveTeaRef',{analyteId:teaRefKey,name,unit,labValue:tea,labSource:'regulation',reference:'Quy định mô phỏng '+prefix,
        reason:'Chỉ dùng kiểm thử phần mềm, số liệu giả lập',effectiveDate:'2026-01-01',approvedDate:'2026-01-01',
        nextReviewDate:'2027-01-01',preparedBy:lab.tech.name,approvedBy:lab.admin.name});
      const testId = (await save('saveTest',{instrumentId,name,unit,decimalPlaces:2,teaRefKey,teaSource:'lab',operationalTeaSource:'lab',tea})).id;
      testIds.push(testId);
      for (const level of [1,2]) {
        const [mean,sd] = limits[level-1];
        must(await call('saveTestLevel',{testId,data:{level,mean,sd,qcLotId:lots[level-1].id}}),'saveTestLevel '+name);
      }
      lab.tests.push({testId,instrumentId,instrumentName,name,unit,tea,limits,groupId:group.id,lot1:lots[0].lotNo,lot2:lots[1].lotNo});
    }
    await save('savePanel',{name:section,instrumentId,testIds});
  }
  lab.glucose = lab.tests[0];
  check('Hai máy, hai nhóm lô, 16 bộ Mean/SD', lab.tests.length);
  assert.ok(await switchTo(lab.viewer));
  const links = page.getByRole('navigation',{name:'Điều hướng chính'}).getByRole('link');
  assert.equal(await links.count(), PAGE_DEFS.filter(p=>p.roles.includes('viewer')).length);
  check('Tài khoản chỉ xem bị từ chối ghi',await refuse('addPoint',{testId:lab.glucose.testId,date:'2026-11-01',val:5,level:1,runId:'1'}));
  assert.ok(await switchTo(lab.tech));
  check('Kỹ thuật viên không thể thêm máy',await refuse('saveInstrument',{name:'Máy chưa cấp quyền'}));
}
const expected = [];
async function series(start, end, ym=lab.ym) {
  const rows = [];
  for(let day=start;day<=end;day++) for(const [i,t] of lab.tests.entries()) for(const level of [1,2]) {
    const date=ym+'-'+String(day).padStart(2,'0');
    if(t===lab.glucose && date===lab.date) continue;
    const pattern=[-0.7,0.82,0.48,-1.12,-0.34,1.26,-0.43,0.12,0.53,-1.34,0.79,-0.06];
    const z = i===2 && level===2 && ['2026-11-12','2026-12-25'].includes(date) ? 2.3 : pattern[(day+3*i+level*7)%pattern.length] + (day%5-2)*0.032;
    const [m,s] = t.limits[level-1];
    rows.push({testId:t.testId,date,runId:'1',level,val:+(m+s*z).toFixed(2)});
  }
  if(start===1 && ym===lab.ym) {
    const wrong=await save('addPoint',{...rows[0],val:5.24});
    check('Chặn nhập lặp cùng mức, ngày và lần chạy',await refuse('addPoint',rows[0]));
    await save('voidPoint',{pointId:wrong.id,kind:'data-entry',reason:'Mô phỏng nhập nhầm giá trị, đối chiếu lại phiếu máy'});
  }
  await page.evaluate(async rows=>{
    for(const data of rows){
      const r=await window.qcApi.addPoint({data});
      if(!r.ok) throw Error(JSON.stringify([data,r.error]));
    }
  },rows);
  expected.push(...rows);
  check('Ghi QC '+ym+' ngày '+start+' đến '+end, rows.length);
}
async function lis(){
  const g=lab.glucose, store=new GatewayStore(path.join(userDataDir,'gateway.sqlite'));
  let server;
  try{
    const tokens=store.initialize();
    const sourceId='LIS-MO-PHONG';
    const source=store.createToken(LOCAL_ADMIN,{role:'ingest',sourceId,label:'Nguồn QC mô phỏng'});
    store.saveMappings(LOCAL_ADMIN,[1,2].map(level=>({sourceId,analyzerId:g.instrumentName,testCode:'GLU',qcLevel:String(level),
      qcLotCode:g['lot'+level],qclabTestId:g.testId,level,lot:g['lot'+level],unit:g.unit,displayName:g.name})));
    server=await startGateway({store});
    for(const [id,level,value,unit] of [['M2',2,15,g.unit],['M1',1,5.8,g.unit],['DON-VI',1,90,'mg/dL']]) {
      const message={messageId:'QC-1811-'+id,analyzerId:g.instrumentName,testCode:'GLU',qcLevel:String(level),
        qcLotCode:g['lot'+level],value,unit,measuredAt:'2026-11-18T01:00:00Z',runId:lab.runId,operator:'LIS mô phỏng'};
      const response=await fetch(server.url+'/api/v1/qc-results',{method:'POST',headers:{authorization:'Bearer '+source.token,
        'content-type':'application/json'},body:JSON.stringify(message)});
      assert.ok(response.ok,await response.text());
    }
    await save('saveLisSettings',{enabled:true,url:server.url,token:tokens.app.token});
    const queue=must(await call('pullLisQueue'),'pullLisQueue');
    assert.deepEqual([queue.pending.length,queue.unresolved.length],[2,1]);
    for(const record of queue.pending.sort((a,b)=>b.resolved.level-a.resolved.level)) {
      const imported=await save('importLisResult',{record});
      assert.ok(!imported.gatewayWarning,imported.gatewayWarning);
    }
    const again=await call('importLisResult',{data:{record:queue.pending[0]}});
    const after=must(await call('pullLisQueue'),'pullLisQueue');
    assert.deepEqual([after.pending.length,after.unresolved.length],[0,1]);
    check('LIS nhận hai mức, tách sai đơn vị, thử nhận lặp',again.error?.code || again.ok);
    await save('saveLisSettings',{enabled:false,url:server.url,token:''});
  } finally {
    if(server) await server.close();
    store.close();
  }
  for(const level of [1,2]){
    const points=(await call('analyzeLevel',g.testId,level)).points.filter(p=>p.date===lab.date);
    assert.equal(points.length,1);
    const p=points[0];
    assert.equal(p.accepted,false);
    check('Loại cả lần chạy Glucose, mức '+level,{z:p.z,verdict:p.verdict,runRejectedBy:p.runRejectedBy,rules:p.rules});
  }
}
async function reconcile(month) {
  const g = lab.glucose;
  assert.deepEqual(month.totals,{points:482,accepted:480,rejected:2,voided:1,voided_rejected:0,rejected_runs:1,nce:1,nce_open:0});
  assert.equal(month.rows.length,16);
  assert.equal(month.pending_runs.length+month.open_items.length,0);
  report.month={totals:month.totals,rows:[]};
  for (const row of month.rows){
    const {test_id:testId,level}=row;
    const values=expected.filter(p=>p.level===level && p.testId===testId && p.date.startsWith(lab.ym)).map(p=>p.val);
    if(g.testId===testId) values.push(level===1?5:15);
    const n=values.length, mean=values.reduce((a,b)=>a+b,0)/n;
    const sd=Math.sqrt(values.reduce((s,x)=>s+(x-mean)**2,0)/(n-1));
    const cv=sd*100/mean;
    assert.equal(row.accepted,n);
    const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,JSON.stringify([row.test_name,level,x,y]));
    near(row.mean,mean); near(row.sd,sd); near(row.cv,cv);
    if (testId===g.testId && report.eqa){
      const sg=report.eqa.levels.find(s=>s.level===level);
      assert.equal(sg.n,n); near(sg.cv,cv); near(sg.bias,1); near(sg.sigma,(10-1)/cv);
    }
    report.month.rows.push({name:row.test_name,lot:row.lot,level,n,mean,sd,cv});
  }
  const details=await call('queryIqcReport',{testId:g.testId,from:lab.ym+'-01',to:lab.ym+'-30',withNce:true});
  const good=details.points.filter(p=>p.accepted);
  assert.equal(good.length,60);
  assert.ok(details.nce.length>0);
  const warning=(await call('analyzeLevel',lab.tests[2].testId,2)).points.find(p=>p.date==='2026-11-12');
  assert.ok(warning.rules.includes('1-2s') && warning.accepted);
  check('Đối chiếu n, Mean, SD mẫu, CV của 16 dãy, báo cáo IQC và cảnh báo đơn lẻ',warning.verdict);
  const note='Theo dõi Glucose sau sự cố ngày 18/11. Đã đánh giá lại cả hai mức và đóng hồ sơ mô phỏng.';
  const data={ym:lab.ym,conclusion:'monitor',note};
  check('Không cho ký khi dữ liệu đã thay đổi',await refuse('signQcMonthlyReview',{...data,expectedReview:'[]'}));
  await openPage(page,'Báo cáo & Biểu mẫu');
  const panel=page.locator('.panel').filter({has:page.getByRole('heading',{name:'Biên bản xem xét QC tháng',exact:true})});
  await panel.locator('#review-year').selectOption('2026');
  await panel.locator('#review-month').selectOption('11');
  await panel.getByText(/482 điểm QC/).first().waitFor({state:'attached',timeout:3500}).catch(()=>{});
  await panel.locator('.monthly-review-sign summary').click();
  await panel.locator('#review-conclusion').selectOption('monitor');
  await panel.locator('#review-note').fill(note);
  const button=name=>page.getByRole('button',{name,exact:true});
  await button('Xem lại trước khi ký').click();
  await button('Ký xem xét').click();
  await panel.getByText('Đã ký',{exact:true}).first().waitFor();
  const signed=await call('getQcMonthlyReview',lab.ym);
  assert.equal(signed.signatures.length,1);
  assert.ok(!signed.signature_stale);
  must(await call('getQcMonthlyReviewSignedCopy',lab.ym,signed.signatures[0].id),'Bản đã ký');
  await snapshot('bao-cao-ky');
  const excel=await downloadReportExcel(app,panel.getByRole('button',{name:/Xuất Excel/}),path.join(dir,'bien-ban-thang-11.xlsx'));
  const text=excel.workbook.worksheets.map(sheet=>sheet.getSheetValues().flat().join(' ')).join(' ');
  for(const s of ['Bản đã ký','482 kết quả','480 dùng thống kê','Glucose','Potassium',note])assert.ok(text.includes(s),s);
  const pdf=path.join(dir,'bien-ban-thang-11.pdf');
  await app.evaluate(({dialog},filePath)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath});},pdf);
  await panel.getByRole('button',{name:'In bản đã ký',exact:true}).click();
  await app.evaluate(async (_,file)=>{
    const fs=process.getBuiltinModule('node:fs');
    for(let i=0;i<150;i++){
      if(fs.existsSync(file) && fs.statSync(file).size>5000 && fs.readFileSync(file).subarray(-50).includes('%%EOF'))return;
      await new Promise(r=>setTimeout(r,100));
    }
    throw Error('Không có PDF hoàn chỉnh');
  },pdf);
  check('Ký, đọc lại bản ký, đối chiếu Excel và xuất PDF',excel.name);
  await save('lockPeriod',{ym:lab.ym,note:'Đã đối chiếu hai máy, đóng tháng mô phỏng'});
  check('Chặn ghi vào kỳ đã khoá',await refuse('addPoint',{testId:g.testId,level:2,date:lab.date,runId:'3',val:15}));
  check('Chặn huỷ điểm đã khoá',await refuse('voidPoint',{pointId:good[0].id,kind:'data-entry',reason:'Thử thay đổi dữ liệu đã đóng kỳ'}));
}
async function audit(target){
  const chain=must(await target('verifyActivityChainNow'),'Kiểm tra nhật ký');
  const history=must(await target('queryActivity',{page:1,pageSize:50,includeActors:true}),'Đọc nhật ký');
  assert.ok(chain.ok); assert.equal(chain.unhashed,0); assert.equal(history.total,chain.checked);
  return {rows:history.total,chain,actors:history.actors?.length};
}
async function backup(){
  report.audit=await audit(call);
  const file=path.join(userDataDir,'ban-sao-thu.sqlite');
  await app.evaluate(({dialog},filePath)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath});},file);
  const backup=must(await call('exportBackup'),'Sao lưu');
  assert.equal(backup.path,file);
  const restored=await launchApp();
  try {
    const api=(method,...args)=>restored.page.evaluate(([method,args])=>window.qcApi[method](...args),[method,args]);
    await bootstrapAndLogin(restored.page,account('thunghiem','Tài khoản kiểm tra phục hồi','admin'));
    await restored.app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},file);
    const summary=must(await api('chooseBackupFile'),'Đọc sao lưu');
    assert.equal(summary.points,backup.points);
    const result=must(await api('importBackup',{keepAccounts:false}),'Phục hồi');
    if(result.signedOut){
      // Khi gọi IPC trực tiếp, tải lại trình kết xuất để đồng bộ việc kết thúc phiên ở máy chính.
      await restored.page.reload();
      await login(restored.page,lab.admin);
    }
    const recovered=await api('getQcMonthlyReview',lab.ym);
    assert.equal(recovered.signatures.length,1);
    assert.ok(!recovered.signature_stale);
    assert.deepEqual(recovered.totals,report.month.totals);
    assert.ok((await api('listPeriodLocks')).some(r=>r.ym===lab.ym));
    const chain=await audit(api);
    report.restoreErrors=restored.errors;
    report.backup={summary,chain};
    check('Khôi phục trên hồ sơ Electron thứ hai, kiểm tra chữ ký, kỳ và nhật ký',summary.points);
  } finally {await restored.app.close();}
}
async function screens(){
  for(const def of PAGE_DEFS){
    const visible=await readScreen(page,def);
    await snapshot('the-'+def.id);
    report.pages.push({label:def.label,id:def.id,characters:visible.length});
  }
  check('Mở và chụp từng thẻ qua thanh điều hướng',report.pages.length);
}
try {
  await setup();
  await series(1,18);
  await switchTo(lab.admin);
  await lis();
  const context={page,dir,lab};
  report.nce=await (await import('./khac-phuc.mjs')).nceFlow(context);
  check('Đã đóng hồ sơ khắc phục',report.nce.checks.length);
  await switchTo(lab.tech);
  await series(19,30);
  await switchTo(lab.admin);
  if(!process.argv.includes('--nhanh')){
    report.stock=await (await import('./kho-so-sanh.mjs')).stockFlow(context);
    report.eqa=await (await import('./ngoai-kiem.mjs')).eqaFlow(context);
  }
  const month=await call('getQcMonthlyReview',lab.ym);
  await reconcile(month);
  await series(1,Math.min(25,Number(lab.today.slice(8))),'2026-12');
  await screens();
  await backup();
  assert.deepEqual(report.restoreErrors,[]);
  assert.deepEqual(errors,[]);
  if(process.argv.includes('--xuat-mau') && report.eqa && report.stock){
    const { makeLabSample }=await import('./xuat-mau.mjs');
    await makeLabSample(userDataDir);
  }
} catch(e) {
  report.failure=String(e.stack);
  console.error(e);
  await snapshot('loi-kiem-tra').catch(()=>{});
  process.exitCode=1;
} finally {
  writeFileSync(path.join(dir,'ket-qua.json'),JSON.stringify(report,null,2));
  console.log('Số lỗi trình duyệt',errors.length);
  await app.close();
}
