// Bản xem trước trên Vite. Tất cả lượt ghi thử chỉ nằm trong ngữ cảnh Chrome tạm.
import { chromium } from 'playwright-core';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { bootstrapAndLogin, login, watchErrors } from '../../../app/e2e/helpers.mjs';
import { createRequire } from 'node:module';
import { readScreen } from './doc-tung-the.mjs';
const { PAGE_DEFS }=createRequire(import.meta.url)('../../../app-dist/main/domain/page-roles.js');
const dir=mkdtempSync(path.join(tmpdir(),'qc-lab-vite-'));
console.log(dir);
const browser=await chromium.launch({channel:'chrome',headless:true});
const start='http://127.0.0.1:5174/', url=start+'?demo=lab#/dashboard';
const context=await browser.newContext({viewport:{width:1440,height:900},locale:'vi-VN'});
const page=await context.newPage();
page.setDefaultTimeout(25000);
const errors=watchErrors(page),pages=[];
const api=(method,...args)=>page.evaluate(([method,args])=>window.qcApi[method](...args),[method,args]);
const go=async target=>{await page.goto(target);await page.waitForFunction(()=>!!window.qcApi);};
const nav=page.getByRole('navigation',{name:'Điều hướng chính'});
const flush=async()=>page.evaluate(()=>window.__qcPreviewFlush());
const demoUser={username:'admin',password:'Mau-QC-2611'};
const normalUser={username:'admin',name:'Phiên đối chứng',password:randomUUID()};
let fixtureFetches=0;
page.on('request',request=>{if(request.url().includes('phong-xet-nghiem.sqlite.gz'))fixtureFetches++;});
try{
  await go(start);
  assert.equal(await api('hasAnyUsers'),false);
  await bootstrapAndLogin(page,normalUser);
  const regular=await api('currentUser');
  assert.equal(regular.name,normalUser.name);
  assert.equal((await api('listTestSummaries')).length,0);
  await flush();
  await go(url);
  await nav.waitFor();
  assert.equal(fixtureFetches,1);
  const sample=await api('currentUser');
  assert.equal(sample.name,'Trần Minh An');
  assert.notEqual(sample.id,regular.id);
  const tests=await api('listTestSummaries');
  assert.equal(tests.length,8);
  const month=await api('getQcMonthlyReview','2026-11');
  assert.equal(month.totals.accepted,480);
  assert.equal(month.signatures.length,1);
  assert.ok(!month.signature_stale);
  assert.equal((await api('listPeriodLocks')).length,1);
  const audit=await api('verifyActivityChainNow');
  assert.ok(audit.data.ok,JSON.stringify(audit));
  console.log(month.totals,audit.data);
  for(const def of PAGE_DEFS){
    await readScreen(page,def);
    await page.screenshot({path:path.join(dir,'vite-'+def.id+'.png')});
    pages.push(def.id);
  }
  const data={testId:tests[0].testId,level:1,runId:'77',date:'2026-12-24',val:tests[0].levels[0].mean||5};
  const result=await api('addPoint',{data});
  assert.ok(result.ok,JSON.stringify(result.error));
  await flush();
  await page.reload();
  await nav.waitFor();
  assert.ok((await api('queryPoints',data.testId,1)).some(p=>p.id===result.data.id));
  await go(start);
  await nav.waitFor();
  assert.equal((await api('currentUser')).id,regular.id);
  assert.equal((await api('listTestSummaries')).length,0);
  await go(url);
  await nav.waitFor();
  assert.equal((await api('currentUser')).id,sample.id);
  await page.getByRole('button',{name:'Đăng xuất'}).first().click();
  await page.locator('#login-username').waitFor();
  await flush();
  await page.reload();
  await login(page,demoUser);
  assert.equal((await api('currentUser')).id,sample.id);
  const roles={};
  for(const [username,role] of [['ktv','technician'],['xem','viewer']]){
    await page.getByRole('button',{name:'Đăng xuất'}).first().click();
    await login(page,{username,password:demoUser.password});
    assert.equal((await api('currentUser')).role,role);
    const visible=await nav.getByRole('link').count();
    assert.equal(visible,PAGE_DEFS.filter(p=>p.roles.includes(role)).length);
    roles[role]=visible;
  }
  assert.equal(fixtureFetches,1);
  console.log('Đã kiểm tra',pages.length,'thẻ, ghi thêm, tải lại, đổi hồ sơ và đăng nhập lại.',errors);
  assert.deepEqual(errors,[]);
  writeFileSync(path.join(dir,'trinh-duyet.json'),JSON.stringify({pages,roles,errors,totals:month.totals,audit:audit.data,fixtureFetches,
    checks:['Tách phiên và dữ liệu dù cả hai tài khoản trùng tên đăng nhập','Tải lại giữ điểm mới','Đăng xuất, tải lại và đăng nhập bằng mật khẩu mẫu']},null,2));
}catch(e){
  console.error(e,errors.slice(0,4));
  await page.screenshot({path:path.join(dir,'loi.png')});
  process.exitCode=1;
}finally{await browser.close();}
