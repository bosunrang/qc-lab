// Mỗi lần chạy là một máy chủ mới với hồ sơ tạm. Chỉ tin CA tạm trên đúng phân vùng của từng máy trạm.
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { bootstrapAndLogin, launchApp, login, openPage, watchErrors } from '../../../app/e2e/helpers.mjs';

export const from='2025-12-25',to='2026-12-24';
export const dayOf=i=>new Date(Date.parse(from)+i*86400000).toISOString().slice(0,10);
export const must=(r,step='')=>{assert.ok(r?.ok,step+' '+JSON.stringify(r?.error));return r.data;};
export const call=(page,method,...args)=>page.evaluate(([m,a])=>window.qcApi[m](...a),[method,args]);
const account=(username,name,role,capabilities=[])=>({username,name,role,password:randomBytes(19).toString('base64url'),capabilities});

export async function tram(app,port,userDataDir,index){
  const input={partition:'tram-'+index,url:'https://127.0.0.1:'+port+'/',ca:readFileSync(path.join(userDataDir,'lan-tls','ca-cert.pem'),'utf8')};
  const [station]=await Promise.all([app.waitForEvent('window',{timeout:60000}),app.evaluate(({BrowserWindow,session},input)=>{
    const s=session.fromPartition(input.partition);
    const {X509Certificate}=process.getBuiltinModule('node:crypto');
    const ca=new X509Certificate(input.ca);
    s.setCertificateVerifyProc((req,done)=>{
      if(req.verificationResult==='net::OK')return done(0);
      const leaf=new X509Certificate(req.certificate.data);
      done(req.hostname==='127.0.0.1' && req.verificationResult==='net::ERR_CERT_AUTHORITY_INVALID'
        && leaf.checkIssued(ca) && leaf.verify(ca.publicKey)?0:-2);
    });
    const win=new BrowserWindow({width:1440,height:900,show:false,webPreferences:{sandbox:true,contextIsolation:true,session:s,backgroundThrottling:false}});
    void win.loadURL(input.url);
  },input)]);
  station.setDefaultTimeout(60000);
  await station.setViewportSize({width:1440,height:900});
  return station;
}

export async function taoTram({count=6,quick=false,seed}={}){
  const {app,page:main,port,userDataDir,errors}=await launchApp();
  const dir=path.join(userDataDir,'kiem-tra');
  mkdirSync(dir);
  console.log('Hồ sơ tạm',dir);
  const stations=[],users=[],browserErrors=[errors],http=[],signedIn=new Set();
  const admin=account('quantri','Quản trị mô phỏng','admin');
  const context={app,main,stations,dir,call,from,to,today:dayOf(365),users,admin,userDataDir,browserErrors,http,port};
  try{
    main.setDefaultTimeout(60000);
    await app.evaluate(({BrowserWindow})=>{for(const w of BrowserWindow.getAllWindows())w.webContents.setBackgroundThrottling(false);});
    await bootstrapAndLogin(main,admin);
    admin.id=(await call(main,'currentUser')).id;
    const save=async(method,data)=>must(await call(main,method,{data}),method);
    await save('saveLabProfile',{name:'PXN MÔ PHỎNG LAN',dept:'Kiểm thử một năm',brandTitle:'QC Lab · LAN',brandSub:'Mô phỏng',logoText:'MP'});
    for(let i=1;i<=count;i++){
      const user=i===6?account('xem','Giám sát mô phỏng','viewer'):account('ktv'+i,'Kỹ thuật viên '+i,'technician',i===1?['nce.release','nce.approve']:[]);
      user.id=(await save('createUser',user)).id;
      users.push(user);
    }
    const instrumentName='AU480-A',name='Glucose',unit='mmol/L';
    const instrumentId=(await save('saveInstrument',{name:instrumentName,section:'Sinh hoá',serial:'LAN-001'})).id;
    await save('saveTeaRef',{analyteId:'qclab-glucose',name,unit,labValue:10,labSource:'regulation',reference:'Mô phỏng LAN',
      reason:'Chỉ dùng kiểm thử phần mềm',effectiveDate:'2025-01-01',approvedDate:'2025-01-01',
      nextReviewDate:'2027-01-01',preparedBy:users[0].name,approvedBy:admin.name});
    const testId=(await save('saveTest',{name,instrumentId,unit,decimalPlaces:2,teaRefKey:'qclab-glucose',teaSource:'lab',operationalTeaSource:'lab',tea:10})).id;
    const lots=[];
    for (const level of [1,2])lots.push(await save('saveLot',{lotNo:'GLU-LAN-'+level,level,opened:from,exp:'2027-05-31'}));
    const groupId=(await save('saveLotGroup',{name:'GLU-LAN',lotIds:lots.map(l=>l.id)})).id;
    for (const level of [1,2])must(await call(main,'saveTestLevel',{testId,data:{level,mean:level===1?5:15,sd:level===1?0.2:0.5,qcLotId:lots[level-1].id}}));
    await save('savePanel',{name:'Glucose · nội kiểm',instrumentId,testIds:[testId]});
    context.glucose={name,unit,instrumentName,instrumentId,testId,groupId,lot1:'GLU-LAN-1',lot2:'GLU-LAN-2'};
    await openPage(main,'Người dùng');
    const db=new DatabaseSync(path.join(userDataDir,'qclab.sqlite'));
    try{
      assert.equal(db.prepare('SELECT name FROM lab').get().name,'PXN MÔ PHỎNG LAN');
      assert.equal(db.prepare('SELECT COUNT(*) n FROM qc_points').get().n,0);
      const insert=db.prepare('INSERT INTO qc_points(id,test_id,level,date,run_id,lot,val,value_decimals,qc_mean,qc_sd,entry_seq,run_level_count,operator_id,operator_username,operator_name) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
      db.exec('BEGIN IMMEDIATE');
      let n=0;
      for(let i=0;i<365;i++)for(const level of [1,2]){
        const mean=level===1?5:15,sd=level===1?0.2:0.5;
        const z=[-0.44,0.83,0.21,-0.75,-1.27,0.59,-0.20,0.28,-0.65,1.16,0.5,-0.26][(i+level*3)%12]+(i%7-3)*0.03;
        const user=users[i%Math.min(count,5)];
        insert.run('glu-'+i+'-'+level,testId,level,dayOf(i),'1',context.glucose['lot'+level],+(mean+sd*z).toFixed(2),2,mean,sd,++n,2,user.id,user.username,user.name);
      }
      db.exec('COMMIT');
      if(!quick && seed)context.seed=await seed(db,context);
    }finally{db.close();}
    await main.reload();
    await main.getByRole('navigation',{name:'Điều hướng chính'}).waitFor();
    await openPage(main,'Nhật ký hoạt động');
    for(let i=0;i<count;i++){
      const p=await tram(app,port,userDataDir,i+1);
      p.on('response',r=>{if(r.status()>=400)http.push({tram:i+1,path:new URL(r.url()).pathname,status:r.status(),login:signedIn.has(p)});});
      browserErrors.push(watchErrors(p));
      stations.push(p);
    }
    await Promise.all(stations.map(async(p,i)=>{
      assert.ok(await login(p,users[i]));
      assert.equal((await call(p,'currentUser')).id,users[i].id);
      signedIn.add(p);
      await openPage(p,'Báo cáo & Biểu mẫu');
    }));
    console.log('Đã kết nối qua HTTPS',stations.length);
    return context;
  }catch(e){await app.close();throw e;}
}
