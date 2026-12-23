import { DOCUMENT_CSS, documentHeader, escapeHtml as esc, LANDSCAPE_TABLE_CSS, loadPrintIdentity, signatureBlock } from '../../lib/print-document';
import type { Sheet } from './Shared';
import type { ControlReport } from './control-report';

// Tên sản phẩm có nhãn khác nhau giữa tồn kho, lịch sử nhập xuất và sổ kiểm soát.
const productHeaders = new Set(['Tên sản phẩm', 'Mặt hàng', 'Tên mặt hàng']);
const balanceHeaders = new Set(['Tồn cuối', 'Cuối kỳ', 'Tồn']);

async function stockIdentity() {
  const lab = await window.qcApi.getLabProfile();
  return {
    labName: lab.name, labDept: lab.dept, labAddress: lab.address, logoData: lab.logo_data,
    control: ['Kho chung'],
  };
}

// Độ rộng tính theo phần trăm trên giấy, gồm cả cột STT do mẫu in thêm vào.
export async function inventoryPrint(sheet: Sheet, widths?: number[]) {
  const identity = sheet.usage ? await loadPrintIdentity('vtth') : await stockIdentity();
  const header = documentHeader(identity, sheet.title, sheet.subtitle, []);
  return renderTable(sheet, header, widths);
}

export function controlPrint(report: ControlReport) {
  const kinds = report.kinds.map(({ label, checked }) =>
    `<span><i>${checked ? '×' : ''}</i>${esc(label)}</span>`).join('');
  const header = `<header class="control-header">
    <div>${esc(report.caption)}<aside>${report.control.map(esc).join('<br>')}</aside></div>
    <div><section><strong>${esc(report.facility)}</strong><br>${esc(report.department)}</section>
    <b>${esc(report.title)}</b></div>
    <div><strong>Phòng xét nghiệm: ${esc(report.room)}</strong><strong>Loại:</strong>${kinds}</div>
  </header>`;
  return renderTable({
    title:report.title, subtitle:'', usage:true, headers:report.headers.slice(1),
    rows:report.rows.map(row => row.slice(1).map(cell => cell instanceof Date
      ? cell.toISOString().slice(0,10).split('-').reverse().join('/') : cell ?? '')),
  }, header, [4, 29, 9, 12, 9, 8, 10, 10, 9]);
}

function renderTable(sheet: Sheet, header: string, widths?: number[]) {
  const signatures = signatureBlock(sheet.usage ? ['KIỂM TRA BỞI', 'TRƯỞNG PXN'] : sheet.signatures);
  const columns = widths ? '<colgroup>' + widths.map(w => '<col style="width:' + w + '%">').join('') + '</colgroup>' : '';
  const attributes = sheet.headers.map(h => productHeaders.has(h) ? ' class="product"' : balanceHeaders.has(h) ? ' class="balance"' : '');
  const headings = sheet.headers.map((h,i) => `<th scope="col"${attributes[i]}>${esc(h)}</th>`).join('');
  const rows = sheet.rows.map((row,i) => {
    const cells = row.map((c,j) => `<td${attributes[j]}>${esc(typeof c === 'number' ? c.toLocaleString('vi-VN') : c)}</td>`);
    return `<tr><td>${i + 1}</td>${cells.join('')}</tr>`;
  }).join('');
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(sheet.title)}</title>
    <style>${DOCUMENT_CSS}${LANDSCAPE_TABLE_CSS}
    .report-header{break-after:avoid;overflow-wrap:anywhere}
    table:has(colgroup){table-layout:fixed}
    .dense{font-size:var(--report-size-dense)}
    .product{text-align:left;padding-left:7px}
    .balance{font-weight:700;color:var(--report-heading-text)}
    tbody tr:nth-child(even) td{background:var(--report-table-stripe);print-color-adjust:exact;-webkit-print-color-adjust:exact}
    tbody tr:last-child{break-after:avoid}
    ${sheet.signatures?.length === 2 ? '.signatures{grid-template-columns:repeat(2,1fr)}' : ''}
    ${sheet.usage ? `
    .control-header{break-after:avoid;overflow-wrap:anywhere}
    .control-header>div{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-bottom:16px}
    .control-header>div:first-child{font-size:var(--report-size-note)}
    .control-header aside{text-align:right;line-height:1.4}
    .control-header section{text-align:center;width:35%;font-size:var(--report-size-section)}
    .control-header b{flex:1;text-align:center;font-size:var(--report-size-title)}
    .control-header strong:first-child{flex:1}
    .control-header span{display:flex;align-items:center;gap:6px}
    .control-header i{display:inline-block;border:1px solid;width:14px;height:14px;text-align:center;font-style:normal;line-height:12px}
    .signatures{grid-template-columns:repeat(2,1fr)}
    .signatures i:after{content:"Ngày ...... / ...... / ............";display:block;padding-top:38px;font-size:var(--report-size-note)}
    ` : ''}
    </style></head><body>${header}
    <table${sheet.headers.length >= 9 ? ' class="dense"' : ''}>${columns}
      <thead><tr><th scope="col">STT</th>${headings}</tr></thead><tbody>${rows}</tbody>
    </table>${signatures}</body></html>`;
}
