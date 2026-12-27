// Kiểm tra việc gỡ mẫu một năm trong ngữ cảnh Chrome tạm, tuyệt đối không dùng kho thật.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { watchErrors, bootstrapAndLogin } from '../../../app/e2e/helpers.mjs';

const browser=await chromium.launch({channel:'chrome',headless:true});
const base='http://127.0.0.1:5174/';
const lab=base+'?demo=lab#/dashboard';
const retired='qclab-lab-year-2026';
const context=await browser.newContext({viewport:{width:1440,height:900},locale:'vi-VN'});
context.setDefaultTimeout(60000);
const page=await context.newPage();
const calls=[],errors=watchErrors(page);
const nav=page.getByRole('navigation',{name:'Điều hướng chính'});
const api=(method,...args)=>page.evaluate(([method,args])=>window.qcApi[method](...args),[method,args]);
const flush=()=>page.evaluate(()=>window.__qcPreviewFlush());
context.on('request',r=>{if(r.url().includes('.sqlite.gz'))calls.push(new URL(r.url()).pathname);});
page.on('pageerror',err=>console.log('Lỗi',err.message));
const user={username:'thucong',name:'Quản trị kho gốc',password:randomUUID()};
const instrument='Máy thử '+randomUUID().slice(0,8);
const marker='Đã sửa bộ mẫu tháng 11 trên Chrome tạm';
async function checkNoSampleLink(){
  const name=/Mở dữ liệu mẫu 1 năm/i;
  assert.equal(await page.getByRole('button',{name,includeHidden:true}).count(),0);
  assert.equal(await page.getByRole('link',{name,includeHidden:true}).count(),0);
  assert.equal(await page.locator('a[href*="demo=year"]').count(),0);
  assert.equal(await page.getByText(name).count(),0);
}
async function checkOriginal(){
  await nav.waitFor();
  assert.equal((await api('currentUser')).username,user.username);
  assert.deepEqual((await api('listInstruments')).map(m=>m.name),[instrument]);
  assert.equal((await api('listTestSummaries')).length,0);
  assert.notEqual((await api('getLabProfile')).dept,marker);
  await checkNoSampleLink();
}
async function checkNovember(){
  await nav.waitFor();
  assert.equal((await api('currentUser')).username,'admin');
  assert.equal((await api('listTestSummaries')).length,8);
  assert.equal((await api('getLabProfile')).dept,marker);
}
async function seedRetired(){
  // Dùng đúng tên kho và khoá phiên cũ, không chứa dữ liệu mẫu thực.
  await page.evaluate(async name=>{
    await new Promise((resolve,reject)=>{
      const request=indexedDB.open(name,1);
      request.onupgradeneeded=()=>{
        request.result.createObjectStore('sqlite').put(new Uint8Array([1,2,3]),'snapshot');
      };
      request.onsuccess=()=>{request.result.close();resolve();};
      request.onerror=()=>reject(request.error);
    });
    sessionStorage.setItem(name+'-session','thu-nghiem');
  },retired);
  assert.deepEqual(await retiredState(),[true,'thu-nghiem']);
}
async function retiredState(){
  return page.evaluate(async name=>[
    (await indexedDB.databases()).some(db=>db.name===name),
    sessionStorage.getItem(name+'-session'),
  ],retired);
}
try{
  await page.goto(base);
  await page.locator('#bootstrap-username').waitFor();
  await checkNoSampleLink();
  assert.equal(await api('hasAnyUsers'),false);
  assert.deepEqual(calls,[]);
  await bootstrapAndLogin(page,user);
  const created=await api('saveInstrument',{data:{name:instrument}});
  assert.ok(created.ok,JSON.stringify(created.error));
  await flush();
  await page.goto(base+'?demo=preview');
  await checkOriginal();
  assert.deepEqual(calls,[]);

  await page.goto(lab);
  await nav.waitFor();
  const profile=await api('getLabProfile');
  const changed=await api('saveLabProfile',{data:{name:profile.name,address:profile.address,dept:marker,
    brandTitle:profile.brand_title,brandSub:profile.brand_sub,logoText:profile.logo_text}});
  assert.ok(changed.ok,JSON.stringify(changed.error));
  await flush();
  await checkNovember();

  for(const suffix of ['?demo=year','?demo=year#/dashboard']){
    await seedRetired();
    await page.goto(base+suffix);
    await checkOriginal();
    const url=new URL(page.url());
    assert.equal(url.origin+url.pathname,base);
    assert.equal(url.search,'');
    assert.deepEqual(await retiredState(),[false,null]);
    await page.reload();
    await checkOriginal();
    await page.goto(lab);
    await checkNovember();
    console.log(suffix,'đã về kho gốc, xoá đúng kho và phiên năm, giữ nguyên dữ liệu tháng 11');
  }

  await page.goto(base);
  await checkOriginal();
  await page.getByRole('button',{name:'Đăng xuất'}).first().click();
  await page.locator('#login-username').waitFor();
  await checkNoSampleLink();
  assert.equal(await api('currentUser'),null);
  await page.goto(lab);
  await checkNovember();
  assert.deepEqual(calls,['/browser-mock/phong-xet-nghiem.sqlite.gz']);
  assert.deepEqual(errors,[]);
  console.log('Không còn nút mẫu năm. Chỉ tải tệp mẫu tháng 11.',calls,'Lỗi',errors);
}finally{await browser.close();}
