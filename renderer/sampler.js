// A hidden window that watches the screen through one small, slow stream (160x90, 2 frames a second)
// and hands main a frame when asked. Far cheaper than a fresh screenshot every second.
// The stream closes after a while with no requests (lyrics hidden, nothing playing) and reopens on the next.
const W = 160, H = 90;
const params = new URLSearchParams(location.search);
const SOURCE = params.get('source');
const canvas = new OffscreenCanvas(W, H);
const ctx = canvas.getContext('2d', { willReadFrequently: true });
let stream = null, grabber = null, opening = null, idleTimer = null;

async function open() {
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: SOURCE, maxWidth: W, maxHeight: H, maxFrameRate: 2 } },
  });
  grabber = new ImageCapture(stream.getVideoTracks()[0]);
}
function close() {
  if (stream) for (const t of stream.getTracks()) t.stop();
  stream = null; grabber = null;
}

window.sampler.onGrab(async () => {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(close, 15000);
  try {
    if (!grabber) await (opening ||= open().finally(() => { opening = null; }));
    const frame = await grabber.grabFrame();
    ctx.drawImage(frame, 0, 0, W, H);
    frame.close();
    window.sampler.frame({ w: W, h: H, rgba: ctx.getImageData(0, 0, W, H).data });
  } catch (e) {
    close();
    window.sampler.frame({ error: String(e && e.message || e) });
  }
});
