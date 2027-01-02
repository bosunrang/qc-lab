/** PDF một trang theo nhãn của báo cáo VEQAS. Ký tự "~" của phông được gán cho chữ σ. */
export function veqasPdf() {
  const lines = ['TRUNG TAM KIEM CHUAN XET NGHIEM E2E', 'Chuong trinh ngoai kiem tra: SINH HOA E2E', 'Ma chuong trinh: BC99', 'Ma don vi: 99999',
    'Beckman AU480', 'Dot: 10', '202610990001', 'THONG SO: Glucose (GLUC) mmol/L', 'N  Gia tri an dinh  SD  CV%  So KQ loai', 'Beckman AU480 64 10 0.4 4 0',
    'Ket qua don vi: 9.9', 'Gia tri an dinh so sanh: 10', '~p: 0.4', 'z-score: -0.25', 'Thong so  Don vi do  Ket qua  Gia tri an dinh  ~p  z-score',
    'GLUC mmol/L 9.9 10 0.4 -0.25'];
  const body = lines.map((line, i) => `BT /F 11 Tf 40 ${790 - i * 36} Td (${line}) Tj ET`).join('\n');
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F 5 0 R >> >> >>',
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding << /BaseEncoding /WinAnsiEncoding /Differences [126 /sigma] >> >>',
    '<< /CreationDate (D:20261023120000) >>'];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => { const at = pdf.length; pdf += `${i + 1} 0 obj\n${object}\nendobj\n`; return `${String(at).padStart(10, '0')} 00000 n \n`; });
  const xref = pdf.length;
  pdf += `xref\n0 7\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return { name: 'VEQAS_BC99_10_10-01_99999_AU480.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf, 'ascii') };
}
