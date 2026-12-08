const PDFDocument = require('pdfkit');

const money = (v) => `NPR ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function build(draw) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    draw(doc);
    doc.end();
  });
}

function header(doc, title) {
  doc.fontSize(20).text('College ERP', { align: 'center' });
  doc.fontSize(14).text(title, { align: 'center' });
  doc.moveDown();
  doc.moveTo(50, doc.y).lineTo(545, doc.y).stroke();
  doc.moveDown();
}

// Draws a simple table; cols = [{header, key, width, align}]
function table(doc, cols, rows) {
  const draw = (cells, bold) => {
    const y = doc.y;
    let x = 50;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
    cols.forEach((c, i) => {
      doc.text(String(cells[i] ?? ''), x, y, { width: c.width - 4, align: c.align || 'left', lineBreak: false, ellipsis: true });
      x += c.width;
    });
    doc.y = y + 15;
  };
  draw(cols.map((c) => c.header), true);
  doc.moveTo(50, doc.y - 3).lineTo(545, doc.y - 3).stroke();
  for (const r of rows) {
    if (doc.y > 760) { doc.addPage(); draw(cols.map((c) => c.header), true); }
    draw(cols.map((c) => r[c.key]), false);
  }
  doc.font('Helvetica');
}

const receiptPdf = ({ payment, student, allocations }) => build((doc) => {
  header(doc, payment.reversed ? 'PAYMENT RECEIPT (REVERSED)' : 'PAYMENT RECEIPT');
  doc.fontSize(11);
  doc.text(`Receipt No: ${payment.receipt_no}`);
  doc.text(`Date: ${payment.payment_date}`);
  doc.text(`Student: ${student.first_name} ${student.last_name} (${student.registration_no})`);
  doc.text(`Course: ${student.course_name}`);
  doc.text(`Method: ${payment.method === 'cash' ? 'Cash' : 'Bank transfer'}${payment.reference_no ? `   Ref: ${payment.reference_no}` : ''}`);
  doc.moveDown().fontSize(12).text('Allocation', { underline: true }).moveDown(0.5);
  table(doc, [
    { header: 'Installment', key: 'no', width: 100 },
    { header: 'Due date', key: 'due', width: 150 },
    { header: 'Amount applied', key: 'amount', width: 245, align: 'right' },
  ], allocations.map((a) => ({ no: `#${a.installment_no}`, due: a.due_date, amount: money(a.amount) })));
  doc.moveDown().fontSize(13).text(`Total received: ${money(payment.amount)}`, { align: 'right' });
  if (payment.reversed) doc.fillColor('red').text(`REVERSED: ${payment.reversal_reason}`).fillColor('black');
});

const invoicePdf = ({ student, assignment, installments, adjustments }) => build((doc) => {
  header(doc, 'FEE INVOICE');
  doc.fontSize(11);
  doc.text(`Invoice No: INV-${String(assignment.id).padStart(6, '0')}`);
  doc.text(`Student: ${student.first_name} ${student.last_name} (${student.registration_no})`);
  doc.text(`Course: ${student.course_name}   Academic year: ${assignment.academic_year}`);
  doc.text(`Total fee: ${money(assignment.total_fee)}`);
  doc.moveDown().fontSize(12).text('Installments', { underline: true }).moveDown(0.5);
  table(doc, [
    { header: '#', key: 'no', width: 30 },
    { header: 'Due date', key: 'due', width: 85 },
    { header: 'Amount', key: 'amount', width: 90, align: 'right' },
    { header: 'Adjusted', key: 'adj', width: 85, align: 'right' },
    { header: 'Paid', key: 'paid', width: 85, align: 'right' },
    { header: 'Balance', key: 'bal', width: 120, align: 'right' },
  ], installments.map((i) => ({ no: i.installment_no, due: i.due_date, amount: money(i.amount_due), adj: money(i.adjusted), paid: money(i.paid), bal: money(i.remaining) })));
  if (adjustments.length) {
    doc.moveDown().fontSize(12).text('Adjustments', { underline: true }).fontSize(10);
    adjustments.forEach((a) => doc.text(`${a.type}: ${money(a.amount)} - ${a.reason}`));
  }
});

const reportPdf = ({ title, columns, rows }) => build((doc) => {
  header(doc, title);
  const width = Math.floor(495 / columns.length);
  table(doc, columns.map((c) => ({ header: c.header, key: c.key, width, align: c.numeric ? 'right' : 'left' })), rows);
});

module.exports = { receiptPdf, invoicePdf, reportPdf };
