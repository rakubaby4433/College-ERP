const ExcelJS = require('exceljs');

async function reportXlsx({ title, columns, rows }) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(title.slice(0, 31));
  ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: Math.max(14, c.header.length + 4) }));
  ws.getRow(1).font = { bold: true };
  rows.forEach((r) => {
    const row = {};
    columns.forEach((c) => { row[c.key] = c.numeric ? Number(r[c.key]) : r[c.key]; });
    ws.addRow(row);
  });
  columns.forEach((c, i) => { if (c.numeric) ws.getColumn(i + 1).numFmt = '#,##0.00'; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
module.exports = { reportXlsx };
