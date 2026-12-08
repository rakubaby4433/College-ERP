const test = require('node:test');
const assert = require('node:assert');
const { splitInstallments, addMonths, toCents } = require('../src/server/services/money');

test('100000 splits into 11 x 8333 and a final 8337', () => {
  const parts = splitInstallments(toCents(100000));
  assert.strictEqual(parts.length, 12);
  assert.ok(parts.slice(0, 11).every((p) => p === 833300));
  assert.strictEqual(parts[11], 833700);
  assert.strictEqual(parts.reduce((a, b) => a + b, 0), 10000000);
});

test('installments always add up exactly', () => {
  for (const total of [1000.5, 99999.99, 12345.67, 12]) {
    const t = toCents(total);
    assert.strictEqual(splitInstallments(t).reduce((a, b) => a + b, 0), t);
  }
});

test('addMonths clamps the day', () => {
  assert.strictEqual(addMonths('2025-01-31', 1), '2025-02-28');
  assert.strictEqual(addMonths('2025-11-15', 3), '2026-02-15');
});
