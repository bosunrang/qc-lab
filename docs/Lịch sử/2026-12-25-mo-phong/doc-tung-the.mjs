// Chờ dữ liệu trong thẻ sau khi đổi đường dẫn, không chụp lúc React đang tải.
import { openPage, resizeAndWaitForLayout } from '../../../app/e2e/helpers.mjs';
import assert from 'node:assert/strict';

export async function readScreen(page,def){
  await openPage(page,def.label);
  await page.waitForURL(u=>u.hash.split('?')[0]==='#'+def.path);
  await resizeAndWaitForLayout(page,1440,900);
  const ready=()=>page.waitForFunction(()=>{
    const s=document.querySelector('main')?.innerText.trim()||'';
    return s.length>100 && !s.includes('Đang mở trang');
  });
  await ready();
  if(def.id==='entry'){
    await page.getByRole('searchbox',{name:'Tìm xét nghiệm hoặc máy trong danh mục'}).fill('Urea');
    await page.locator('.tn-config').getByText('Urea',{exact:true}).click();
    await page.locator('.qc-sheet-title strong',{hasText:'Urea'}).waitFor();
    await page.locator('.qc-sheet .qc-level-head').nth(1).waitFor();
    await page.locator('[data-entry-section="charts"] .lj-mini').nth(1).locator('canvas').waitFor({state:'attached'});
  }
  if(def.id==='westgard'){
    const machine=page.getByLabel('Máy xét nghiệm',{exact:true});
    const value=await machine.locator('option',{hasText:'AU480-A'}).first().getAttribute('value');
    await machine.selectOption(value);
    await page.locator('#wgTestSelect').fill('Urea');
    await page.getByRole('listbox').getByRole('option',{name:/Urea/}).first().click();
    await page.locator('.wg-export-actions button:enabled').first().waitFor();
  }
  if(def.id==='users')await page.getByText('Lê Hải Linh',{exact:true}).first().waitFor();
  if(def.id==='manage')await page.getByText('AU480-A',{exact:true}).first().waitFor({state:'attached'});
  if(def.id==='audit')await page.locator('main tbody tr').first().waitFor();
  if(def.id==='settings')await page.locator('#labName').waitFor({state:'attached'});
  await resizeAndWaitForLayout(page,1440,900);
  await ready();
  const visible=await page.locator('main').first().innerText();
  assert.doesNotMatch(visible,/Đã xảy ra lỗi không|Cannot read properties|Unexpected Application Error|Đang mở trang/i);
  console.log(def.label,visible.length);
  return visible;
}
