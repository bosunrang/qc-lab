// Biểu mẫu Word dùng cùng nội dung và màu của phiếu PDF. Word tự phân trang
// bảng dài, lặp hàng tiêu đề và tính số trang sau khi dàn trang.
import type JSZip from 'jszip';
import { REPORT_FONT_FAMILY, REPORT_FONT_SIZE as size } from '../../main/domain/report-typography';
import { REPORT_LAYOUT_COLOR as layout, REPORT_MUTED_TEXT, REPORT_STATUS_COLOR as tone } from '../../main/domain/report-palette';
import { escapeHtml } from './print-document';
import type { PaperSection, RoundSheet } from './eqa-round-paper';
import type { roundPaperIdentity } from './eqa-round-html';

const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships';
const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
const font = REPORT_FONT_FAMILY.split(',')[0];
const body = layout['eqa-text'], muted = REPORT_MUTED_TEXT, key = tone['emphasis-text'];
const usable = 11906 - 1360;
type Style = { bold?: boolean; pt?: number; align?: 'center' | 'right'; color?: string; next?: boolean; after?: number; before?: number };
/** XML 1.0 cấm ký tự điều khiển; chữ dán từ PDF có thể mang theo và làm hỏng tệp. */
export const wordText = (s: string) => escapeHtml(s.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, ''));
function run(s: string, opt: Style = {}) {
  const value = wordText(s);
  return `<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/>${opt.bold ? '<w:b/>' : ''}<w:color w:val="${(opt.color || body).slice(1)}"/><w:sz w:val="${(opt.pt ?? size.body) * 2}"/></w:rPr><w:t xml:space="preserve">${value}</w:t></w:r>`;
}
function paragraph(content: string, opt: Style = {}) {
  return `<w:p><w:pPr>${opt.next ? '<w:keepNext/>' : ''}<w:spacing w:before="${opt.before ?? 0}" w:after="${opt.after ?? 45}" w:line="255" w:lineRule="auto"/>${opt.align ? '<w:jc w:val="' + opt.align + '"/>' : ''}</w:pPr>${content}</w:p>`;
}
const p = (s: string, opt: Style = {}) => paragraph(run(s, opt), opt);
type Cell = { content: string; fill?: string };
function grid(widths: number[], rows: Cell[][], borders = false) {
  const widthsTwips = widths.map(x => Math.round(x * usable / 100));
  const rule = (item: string) => '<w:' + item + ' w:val="single" w:sz="4" w:color="' + layout['table-border'].slice(1) + '"/>';
  const edges = borders ? ['top', 'right', 'bottom', 'left', 'insideH', 'insideV'] : [];
  const margins = ['top', 'left', 'bottom', 'right'].map(side => '<w:' + side + ' w:w="' + (borders ? 65 : 24) + '" w:type="dxa"/>').join('');
  const columns = widthsTwips.map(n => '<w:gridCol w:w="' + n + '"/>').join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="${usable}" w:type="dxa"/><w:tblBorders>${edges.map(rule).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar>${margins}</w:tblCellMar></w:tblPr><w:tblGrid>${columns}</w:tblGrid>` +
    rows.map((row, i) => '<w:tr><w:trPr><w:cantSplit/>' + (borders && i === 0 ? '<w:tblHeader/>' : '') + '</w:trPr>' +
      row.map((cell, j) => `<w:tc><w:tcPr><w:tcW w:w="${widthsTwips[j]}" w:type="dxa"/>${cell.fill ? '<w:shd w:val="clear" w:fill="' + cell.fill.slice(1) + '"/>' : ''}<w:vAlign w:val="center"/></w:tcPr>${cell.content}</w:tc>`).join('') +
    '</w:tr>').join('') + '</w:tbl>';
}
function section(s: PaperSection) {
  const color = s.tone ? tone[`${s.tone}-text`] : muted;
  let result = paragraph(run(s.title, { bold: true, color: key, pt: size.section }) +
    (s.summary ? run('     ' + s.summary, { color, pt: size.note, bold: true }) : ''), { next: true, before: 130, after: 75 });
  if (s.meta) {
    const pairs: Cell[][] = [];
    for (let i = 0; i < s.meta.length; i += 2) pairs.push(s.meta.slice(i, i + 2).map(([label, value]) => ({
      content: paragraph(run(label + '   ', { color: muted, pt: size.note }) + run(value, { bold: true, pt: size.table }), { after: 12 }),
    })));
    result += grid([50, 50], pairs);
  }
  for (const t of s.tables || []) {
    if (t.caption) result += p(t.caption, { next: true, bold: true, pt: size.note, before: 55 });
    const cell = (s: string, i: number, bold: boolean, col: string, fill?: string) => ({
      content: p(s, { pt: size.dense, align: i ? 'center' : undefined, after: 0, bold, color: col }), fill,
    });
    result += grid(t.widths, [
      t.headers.map((v, i) => cell(v, i, true, body, layout['table-head'])),
      ...t.rows.map(row => row.cells.map((v, i) => {
        const mark = row.tone !== 'ok' && [0, 4, 7].includes(i);
        const col = i === 6 && row.exceeds ? tone['warn-text'] : mark ? tone[row.tone === 'rej' ? 'rej-text' : 'warn-text'] : body;
        return cell(v, i, !i || mark, col, row.tone === 'rej' ? tone['rej-surface'] : row.tone === 'warn' ? tone['warn-surface'] : undefined);
      })),
    ], true);
  }
  for (const [label, value] of s.lines) {
    const pt = s.tables ? size.note : size.body;
    result += paragraph(run(label + '    ', { pt, bold: true }) + run(value, { pt }), { before: 30, after: 30 });
  }
  return result;
}
export async function roundPaperWord(zip: JSZip, id: ReturnType<typeof roundPaperIdentity>, pages: RoundSheet[]) {
  const line = (s: string, right = false, bold = false) => p(s, { align: right ? 'right' : undefined, bold, after: 15, pt: bold ? size.body : size.note, color: bold ? body : muted });
  const masthead = grid([60, 40], [[{ content: line(id.lab, false, true) + (id.dept ? line(id.dept) : '') },
    { content: line(id.code, true, true) + line(id.status, true) }]]);
  const content = pages.map(page => {
    const signatures = page.signatures ? grid([50, 50], [page.signatures.map(([name, sig]) => ({
      content: p(name, { bold: true, align: 'center', before: 190 }) + p(sig.reviewer, { align: 'center' }) +
        p('Ngày xem xét ' + sig.date, { align: 'center', pt: size.note, color: muted, after: sig.signed ? 40 : 500 }),
    }))]) : '';
    return masthead + p(page.title, { pt: size.title, bold: true, next: true, before: 130, align: 'center' }) +
      p(page.subtitle, { pt: size.body, color: muted, align: 'center', next: true }) + page.sections.map(section).join('') + signatures;
  }).join('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
  const pageNum = (name: string) => '<w:fldSimple w:instr="' + name + '"/>';
  const foot = (s: string) => run(s, { pt: size.fine, color: muted });
  zip.file('[Content_Types].xml', xml + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${mime}document.main+xml"/><Override PartName="/word/footer1.xml" ContentType="${mime}footer+xml"/></Types>`);
  zip.file('_rels/.rels', xml + `<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file('word/_rels/document.xml.rels', xml + `<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/footer" Target="footer1.xml"/></Relationships>`);
  zip.file('word/footer1.xml', xml + `<w:ftr xmlns:w="${w}">${paragraph(foot(id.code + '  ·  ' + id.version + '  ·  ' + id.reference + '     Trang ') + pageNum('PAGE') + foot(' / ') + pageNum('NUMPAGES'), { align: 'center' })}</w:ftr>`);
  zip.file('word/document.xml', xml + `<w:document xmlns:w="${w}" xmlns:r="${rel}"><w:body>${content}<w:sectPr><w:footerReference w:type="default" r:id="rId1"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="680" w:right="680" w:bottom="790" w:left="680" w:footer="320"/></w:sectPr></w:body></w:document>`);
  return zip.generateAsync({ type: 'blob', mimeType: mime + 'document', compression: 'DEFLATE' });
}
