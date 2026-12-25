// Hồ sơ Electron tạm, không mở cơ sở dữ liệu người dùng.
import {bootstrapAndLogin,launchApp,openPage,seedOperationalTest} from '../../../app/e2e/helpers.mjs';

for(const probe of ['TQ01','TQ02','TQ03']){
  const {app,page}=await launchApp();
  try{
    await bootstrapAndLogin(page);
    await openPage(page,'Cấu hình chung');
    const {testId,instrumentId}=await seedOperationalTest(page);
    const result=await page.evaluate(async ({testId,instrumentId,probe})=>{
      const api=window.qcApi;
      const must=r=>{if(!r.ok)throw new Error(r.error.message);return r.data;};
      const {today}=await api.getBusinessClock();
      const put=(level,val,runId)=>api.addPoint({data:{testId,level,val,date:today,runId}});
      if(probe==='TQ01'){
        const m=(await api.listInstruments()).find(i=>i.id===instrumentId);
        must(await api.saveInstrument({id:instrumentId,expectedVersion:m.edit_version,data:{name:m.name,active:false}}));
        return (await put(1,5,'1')).error?.code;
      }
      if(probe==='TQ02'){
        must(await put(1,5.7,'1'));must(await put(2,15,'1'));must(await put(1,5,'2'));
        const m2=(await api.queryPoints(testId,2))[0];
        return {m2:m2.accepted,biLoaiBoi:m2.runRejectedBy};
      }
      must(await put(1,5,'1'));must(await put(1,5.7,'01'));
      const m1=(await api.listTestSummaries()).find(t=>t.testId===testId).levels[0];
      return [m1.latest.runId,m1.latestVerdict];
    },{testId,instrumentId,probe});
    await openPage(page,'Tổng quan');
    await page.locator('.dash-device, .panel .empty').first().waitFor({timeout:10000});
    if(probe!=='TQ01') await page.locator('.mz-values').first().waitFor();
    console.log(probe,result,await page.locator('.dash-device').allInnerTexts(),await page.locator('.mz-values').allInnerTexts());
  }finally{await app.close();}
}

