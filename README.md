# Leizer v1

A lyrics overlay for Windows. Whatever is playing, from YouTube, YouTube Music, Spotify or any other player, Leizer finds the synced lyrics and types them across your screen: lines land at random spots and type in letter by letter, styled after Limbus Company's boss themes.

The overlay is click-through, so you can keep using your PC while it runs.

## Install

1. Download `Leizer-v1-Setup-1.0.0.exe` from [Releases](../../releases).
2. Run it. Windows may say "Windows protected your PC" because the app isn't code-signed: click **More info → Run anyway**.
3. Agree to the [terms](TERMS.md) (Leizer shows lyrics written by other people, and can't vet them).
4. Play a song. Leizer lives in the tray (bottom right).

## Controls

| Keys | What it does |
|---|---|
| Ctrl+Alt+L | Show / hide the overlay |
| Ctrl+Alt+S | Sync: tap when you hear a line start. Tap a few times to also fix the speed |
| Ctrl+Alt+← / → | Lyrics earlier / later by 0.5 s |
| Ctrl+Alt+R | Reset timing for this song |
| Ctrl+Alt+N | Wrong lyrics? Try the next match (after the last one, back to the first) |
| Ctrl+Alt+C | Cycle colour modes |
| Ctrl+Alt+X | Clean mode on / off (censors swearing and slurs) |

Timing and your lyrics pick are saved per song. The tray menu also has:

- **Text size:** Small, Normal, Large, Huge.
- **Show on screen:** which monitor, if you have more than one.
- **Dim lyrics while paused.**
- **Start with Windows.**
- **Open my lyrics folder:** drop your own `.lrc` files there, named `Title.lrc` or `Artist - Title.lrc`.

## What it does with the lyrics

- **Background vocals** (in brackets, or short chants like "ah, ey-ya" found by scanning the whole song) become smaller text placed where they're sung.
- **♪-only lines** show the note in the center of the screen.
- **Manual tuning:** if the lyrics are out of step with a particular video, fix the timing with the keys above. It's saved for that song.
- **Commas** break sentences into smaller fragments spread across the screen, except in fast rap lines.
- **Repeats** ("stay, stay, stay", "tell me why, tell me why") step across the screen as a staircase.
- **Long lines** are cut into pieces and take longer to type in, including long Japanese and Chinese lines.
- **The song's title**, when it's sung, is highlighted.
- **The last line** sits in the center, then sinks away and the song's name replaces it. If the last line *is* the title, it becomes the title card.
- **Long titles** are trimmed: credits like "feat. …" or "/ Cyberpunk Edgerunners" move under the title.
- **♪word♪** marks a dragged-out word, which types in slowly.
- **Typing speed** follows how fast the song is actually sung, learned per song.
- **Colours** adapt to what's behind the text. Modes: Legacy, Opposites, Complementary, Analogous, Triadic, Screen palette, and best of all: im gay.
- **The bar** on the "now playing" note shows the player: green Spotify, red YouTube, grey Apple, purple unknown.
- **Any script:** Latin, Cyrillic, Japanese, Chinese and Korean type letter by letter. Arabic, Hindi, Thai and similar scripts type word by word so their letters stay joined. Arabic and Hebrew read right to left.

Lyrics come from [LRCLIB](https://lrclib.net), then NetEase Cloud Music, then your own `.lrc` files.

## Run from source

Needs Node.js and Python 3.11+ on Windows 10/11.

```
npm install
python -m pip install winrt-runtime winrt-Windows.Media.Control winrt-Windows.Foundation
npm start
```

Build the installer (into `dist/`):

```
python -m pip install pyinstaller
npm run build:bridge
npm run dist
```

## How it works

- `media_bridge.py` reads Windows' "now playing" info (the same one the volume flyout shows) and prints it as JSON lines. The installer ships it as a bundled .exe, so no Python is needed.
- `main.js` (Electron) finds the lyrics (`lyrics.js`), works out which player is playing (`source.js`), keeps per-song timing and settings, and samples the screen once a second for the colours.
- `renderer/` draws the overlay. `text.js` plans each line (repeats, backing vocals, commas, highlights, clean mode), `color.js` does the colour theory, and `overlay.js` lays out and types the lines.

## Licence and terms

The code is under the [MIT License](LICENSE). Using the app means agreeing to the [Terms of Use](TERMS.md): the lyrics come from other people, and the author isn't responsible for what they say.
