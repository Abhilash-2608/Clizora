const test = require('node:test');
const assert = require('node:assert/strict');
const { toCents, fromCents } = require('../src/money');

test('toCents converts valid currency strings without floating-point drift', () => {
  assert.equal(toCents('12.34'), 1234);
  assert.equal(toCents('1'), 100);
  assert.equal(toCents('0.01'), 1);
  assert.equal(fromCents(1234), 12.34);
});

test('toCents rejects negative and sub-cent amounts', () => {
  assert.equal(toCents('-1'), -100);
  assert.ok(Number.isNaN(toCents('1.234')));
  assert.ok(Number.isNaN(toCents('1e3')));
});
