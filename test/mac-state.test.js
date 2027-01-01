const test = require('node:test');
const assert = require('node:assert');
const { macState } = require('../mac-state');

test('a song becomes the same shape as on Windows', () => {
  assert.deepStrictEqual(macState({ type: 'data', diff: false, payload: {
    bundleIdentifier: 'com.apple.WebKit.GPU', parentApplicationBundleIdentifier: 'com.apple.Safari', title: 'Judas', artist: 'Lady Gaga',
    album: 'Born This Way', durationMicros: 249000000, elapsedTimeMicros: 12500000, timestampEpochMicros: 1767312000000000, playing: true,
  } }), { app: 'com.apple.Safari', title: 'Judas', artist: 'Lady Gaga', album: 'Born This Way', duration: 249, position: 12.5, updatedAt: 1767312000000, playing: true });
});
test('nothing playing is null', () => {
  assert.strictEqual(macState({ type: 'data', diff: false, payload: {} }), null);
  assert.strictEqual(macState(null), null);
});
test('missing times still give usable numbers', () => {
  const s = macState({ payload: { bundleIdentifier: 'x', title: 'T', playing: false } }, 5);
  assert.deepStrictEqual([s.duration, s.position, s.updatedAt, s.playing, s.artist], [0, 0, 5, false, '']);
});
