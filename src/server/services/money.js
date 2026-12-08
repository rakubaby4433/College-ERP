// All money maths is done in integer paisa (cents) to avoid floating point errors.
const toCents = (v) => Math.round(Number(v) * 100);
const fromCents = (c) => (c / 100).toFixed(2);

// Splits a total into 12 installments: 11 equal whole-rupee amounts, last absorbs the remainder.
function splitInstallments(totalCents, count = 12) {
  const base = Math.floor(totalCents / count / 100) * 100;
  const amounts = Array(count - 1).fill(base);
  amounts.push(totalCents - base * (count - 1));
  return amounts;
}

// Adds months to 'YYYY-MM-DD', clamping the day (31 Jan + 1 month = 28/29 Feb).
function addMonths(dateStr, months) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

const today = () => {
  const n = new Date();
  const p = (x) => String(x).padStart(2, '0');
  return `${n.getFullYear()}-${p(n.getMonth() + 1)}-${p(n.getDate())}`;
};

module.exports = { toCents, fromCents, splitInstallments, addMonths, today };
