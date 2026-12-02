const test = require('node:test');
const assert = require('node:assert/strict');
const { detectPlatform } = require('../src/services/videoPlatforms');

test('detectPlatform identifies supported video hosts', () => {
  assert.equal(detectPlatform('https://youtu.be/abc'), 'youtube');
  assert.equal(detectPlatform('https://www.youtube.com/watch?v=abc'), 'youtube');
  assert.equal(detectPlatform('https://www.instagram.com/reel/abc'), 'instagram');
  assert.equal(detectPlatform('https://www.tiktok.com/@creator/video/1'), 'tiktok');
});

test('detectPlatform rejects unsupported hosts', () => {
  assert.throws(() => detectPlatform('https://example.com/video'), /Unsupported video platform/);
});
