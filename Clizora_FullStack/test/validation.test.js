const test = require('node:test');
const assert = require('node:assert/strict');
const { isUuid } = require('../src/validation');

test('isUuid accepts canonical UUIDs', () => {
  assert.equal(isUuid('550e8400-e29b-41d4-a716-446655440000'), true);
});

test('isUuid rejects malformed identifiers', () => {
  assert.equal(isUuid('not-a-uuid'), false);
  assert.equal(isUuid(''), false);
});
