// Hồ sơ Electron tạm. Máy trạm chỉ kết nối đến ứng dụng thử nghiệm vừa tạo.
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {bootstrapAndLogin,launchApp,login,openPage,TECH} from '../../../app/e2e/helpers.mjs';
const {app,page,port,userDataDir}=await launchApp();
try {
  await bootstrapAndLogin(page);
  const technician={...TECH,role:'technician'};
  const id=await page.evaluate(async technician=>{
    const api=window.qcApi;
    const must=r=>{if(!r.ok)throw new Error(r.error.message);return r.data};
    must(await api.createUser({data:technician}));
    const one=must(await api.createReagentComparison({data:{name:'001 đầu'}}));
    must(await api.createReagentComparison({data:{name:'002 sau'}}));
    const rows=Array.from({length:20},(_,i)=>[String(i+1),String(i+2)]);
    must(await api.saveReagentRows({id:one.id,expectedVersion:one.edit_version,rows}));
    return one.id;
  },technician);
  await openPage(page,'So sánh hoá chất');
  const stat=target=>target.locator('.rc-stat-row').filter({hasText:'t Stat'}).first().innerText();
  const first=await page.locator('#rcSel').inputValue();
  console.log('SS08 · máy chủ',await stat(page));
    const ca = readFileSync(path.join(userDataDir, 'lan-tls', 'ca-cert.pem'), 'utf8');
    const [station] = await Promise.all([
      app.waitForEvent('window'),
      app.evaluate(({ BrowserWindow, session }, { port, ca }) => {
        const { X509Certificate } = process.getBuiltinModule('node:crypto');
        const authority = new X509Certificate(ca);
        const stationSession = session.fromPartition('so-sanh-thu');
        // Mô phỏng máy trạm đã cài đúng chứng chỉ gốc của máy chủ thử nghiệm.
        stationSession.setCertificateVerifyProc((request, callback) => {
          if (request.verificationResult === 'net::OK') return callback(0);
          const leaf = new X509Certificate(request.certificate.data);
          const trusted = request.verificationResult === 'net::ERR_CERT_AUTHORITY_INVALID'
            && leaf.checkIssued(authority) && leaf.verify(authority.publicKey);
          callback(trusted ? 0 : -2);
        });
        const window = new BrowserWindow({ width: 1366, height: 900, webPreferences: { sandbox: true, contextIsolation: true, session: stationSession } });
        void window.loadURL(`https://127.0.0.1:${port}/`);
      }, { port, ca }),
    ]);
    station.setDefaultTimeout(20_000);
    await login(station, technician);
  await openPage(station,'So sánh hoá chất');
  await station.locator('#rcSel').selectOption(id);
  console.log('SS08 · máy trạm',await stat(station));
  const input=page.locator('#rc-reagent');
  await input.fill('ZZZ đổi tên');
  await input.blur();
  await page.waitForFunction(async id=>(await window.qcApi.listReagentComparisons()).find(r=>r.id===id)?.reagent==='ZZZ đổi tên',id);
  await page.waitForTimeout(400);
  const selected=await page.locator('#rcSel').inputValue();
  console.log('SS10 · trước đổi tên đang chọn dòng 001',first===id,'sau đổi vẫn là 001',selected===id,'tên hiện tại',await input.inputValue());
  const cell=page.locator('[aria-label="Mẫu 1 – lô cũ"]');
  await cell.fill('812');await cell.blur();await page.waitForTimeout(500);
  console.log(await page.evaluate(async ()=>(await window.qcApi.listReagentComparisons()).map(r=>[r.reagent,r.rows[0][0]])));
} finally {await app.close()}
