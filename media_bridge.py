"""Reads what Windows says is playing and prints it as JSON lines on stdout.

Works with anything that shows up in the Windows media popup:
Spotify, YouTube / YouTube Music in Chrome or Edge, most desktop players.
"""
import asyncio
import json
import sys
import time

from winrt.windows.media.control import (
    GlobalSystemMediaTransportControlsSessionManager as SessionManager,
)

PLAYING = 4  # GlobalSystemMediaTransportControlsSessionPlaybackStatus.PLAYING
POLL_SECONDS = 0.25

sys.stdout.reconfigure(encoding="utf-8")


def emit(obj):
    print(json.dumps(obj, ensure_ascii=False), flush=True)


async def pick_session(mgr):
    """Prefer whatever is actually playing; fall back to Windows' 'current' session."""
    sessions = list(mgr.get_sessions())
    for s in sessions:
        if s.get_playback_info().playback_status == PLAYING:
            return s
    return mgr.get_current_session() or (sessions[0] if sessions else None)


async def read(session):
    props = await session.try_get_media_properties_async()
    tl = session.get_timeline_properties()
    info = session.get_playback_info()
    return {
        "app": session.source_app_user_model_id,
        "title": props.title or "",
        "artist": props.artist or "",
        "album": props.album_title or "",
        "duration": tl.end_time.total_seconds(),
        "position": tl.position.total_seconds(),
        # when Windows last measured `position` (epoch ms), so the overlay can extrapolate
        "updatedAt": tl.last_updated_time.timestamp() * 1000,
        "playing": info.playback_status == PLAYING,
    }


async def main():
    mgr = await SessionManager.request_async()
    last = None
    last_sent = 0.0
    while True:
        try:
            session = await pick_session(mgr)
            state = await read(session) if session else None
        except Exception as e:  # sessions can vanish mid-read
            state = None
            print(f"bridge: {e}", file=sys.stderr, flush=True)
        # send on change, plus a heartbeat every 2s
        if state != last or time.time() - last_sent > 2:
            emit({"type": "media", "state": state})
            last, last_sent = state, time.time()
        await asyncio.sleep(POLL_SECONDS)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
