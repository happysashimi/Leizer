// One message from mediaremote-adapter, as the same "what's playing" shape media_bridge.py sends on Windows.
function macState(msg, now = Date.now()) {
  const p = msg && msg.payload;
  if (!p || !p.title) return null; // nothing playing: the payload is empty
  return {
    // browsers play through a helper process; its parent is the app you know
    app: p.parentApplicationBundleIdentifier || p.bundleIdentifier || '',
    title: p.title,
    artist: p.artist || '',
    album: p.album || '',
    duration: (p.durationMicros || 0) / 1e6,
    position: (p.elapsedTimeMicros || 0) / 1e6,
    updatedAt: p.timestampEpochMicros ? p.timestampEpochMicros / 1000 : now, // when position was measured
    playing: !!p.playing,
  };
}
module.exports = { macState };
