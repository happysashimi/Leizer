# Leizer v1

A lyrics overlay for Windows and Mac. Whatever is playing, from YouTube, YouTube Music, Spotify or any other player, Leizer finds the synced lyrics and types them across your screen: lines land at random spots and type in letter by letter, styled after Limbus Company's boss themes.

The overlay is click-through, so you can keep using your computer while it runs.

## Install

### Windows

1. Download `Leizer-v1-Setup-0.0.6.exe` from [Releases](../../releases).
2. Run it. Windows may say "Windows protected your PC" because the app isn't code-signed: click **More info → Run anyway**.
3. Agree to the [terms](TERMS.md) (Leizer shows lyrics written by other people, and can't vet them).
4. Play a song. Leizer lives in the tray (bottom right).

### Mac

1. Download the `.dmg` from [Releases](../../releases): `arm64` for Apple chips (M1 and later), `x64` for Intel. Drag Leizer into Applications.
2. Open it. macOS will block it because the app isn't signed with an Apple certificate: go to **System Settings → Privacy & Security**, scroll down and click **Open Anyway**.
3. Agree to the [terms](TERMS.md), then play a song. Leizer lives in the menu bar (top right).
4. macOS asks for **Screen Recording** the first time lyrics show. Leizer uses it to match the colours to what's behind the lyrics, and nothing leaves your Mac. Say no and everything else still works. If you say yes, reopen Leizer.

## Controls

| Keys | What it does |
|---|---|
| Ctrl+Alt+L | Show / hide the overlay |
| Ctrl+Alt+S | Sync: tap when you hear a line start. Tap a few times to also fix the speed |
| Ctrl+Alt+← / → | Lyrics earlier / later by 0.5 s |
| Ctrl+Alt+R | Reset timing for this song |
| Ctrl+Alt+C | Cycle colour modes |

On a Mac, use Control+Option instead of Ctrl+Alt.

Timing is saved per song.

### The tray panel

Left-click the tray icon to open the LEIZER cover. Each letter is a setting:

| Letter | What it does |
|---|---|
| **L** | Lock in: draw a box over what you're reading, and lyrics jump across it to the other side (a few letters may poke in). If there's no room there, the rest becomes a sentence of its own elsewhere. The ending and ♪ notes ignore it. Click **L** again to stop. |
| **E** | Colours: pick a colour mode |
| **I** | Text size: 50% to 200%, with a preview |
| **Z** | Sync, earlier, later, reset |
| **E** | Hide / show lyrics |
| **R** | Quit |

Click the record to search for songs by name or by a line you remember, and click one to open it on YouTube. While a song is playing, clicking a result uses its lyrics instead.

The record turns while something is playing, and its centre shows the colour mode. Right-click the tray icon to hide or show lyrics. Esc or a click elsewhere closes the panel.

Your own `.lrc` files go in the `lyrics` folder inside Leizer's data folder (`%APPDATA%\Leizer v1\lyrics`, or `~/Library/Application Support/Leizer v1/lyrics` on a Mac), named `Title.lrc` or `Artist - Title.lrc`.

## What it does with the lyrics

- **Background vocals** (in brackets, or short chants like "ah, ey-ya" found by scanning the whole song) become smaller text placed where they're sung.
- **♪-only lines** show the note in the center of the screen.
- **Manual tuning:** if the lyrics are out of step with a particular video, fix the timing with the keys above. It's saved for that song.
- **Commas** break sentences into smaller fragments spread across the screen, except in fast rap lines.
- **Every word** is its own box, tilted by up to 3° its own way.
- **Repeats** ("stay, stay, stay", "tell me why, tell me why") step across the screen as a staircase.
- **Long lines** are cut into pieces and take longer to type in, including long Japanese lines.
- **The song's title**, when it's sung, is highlighted.
- **The last line** sits in the center, then sinks away and the song's name replaces it. If the last line *is* the title, it becomes the title card.
- **Long titles** are trimmed: credits like "feat. …" or "/ Cyberpunk Edgerunners" move under the title.
- **♪word♪** marks a dragged-out word, which types in slowly.
- **Typing speed** follows how fast the song is actually sung, learned per song.
- **Colours** adapt to what's behind the text. Modes: Legacy, Opposites, Complementary, Analogous, Triadic, Screen palette, and best of all: im gay.
- **The bar** on the "now playing" note shows the player: green Spotify, red YouTube, grey Apple, purple unknown. On a Mac, anything in a browser is purple.

Lyrics come from [LRCLIB](https://lrclib.net), then NetEase Cloud Music, then your own `.lrc` files.

## Run from source

Windows 10/11, with Node.js and Python 3.11+:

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

Mac, with Node.js, cmake and Xcode's command line tools:

```
npm install
npm run build:bridge:mac
npm start
npm run dist:mac
```

Without a Mac, the **Mac build** workflow on GitHub builds the `.dmg` files.

## How it works

- `media_bridge.py` reads Windows' "now playing" info (the same one the volume flyout shows) and prints it as JSON lines. The installer ships it as a bundled .exe, so no Python is needed.
- On a Mac, [mediaremote-adapter](https://github.com/ungive/mediaremote-adapter) (BSD 3-Clause) does that job. `mac.js` holds everything else that's Mac-only.
- `main.js` (Electron) finds the lyrics (`lyrics.js`), works out which player is playing (`source.js`), keeps per-song timing, and samples the screen once a second for the colours.
- `renderer/` draws the overlay. `text.js` plans each line (repeats, backing vocals, commas, highlights), `color.js` does the colour theory, and `overlay.js` lays out and types the lines.

## Licence and terms

The code is under the [MIT License](LICENSE). Using the app means agreeing to the [Terms of Use](TERMS.md): the lyrics come from other people, and the author isn't responsible for what they say.
