# Netflix Dual Subtitles (Local, Free)

Adds a second, live-translated subtitle line under Netflix's own captions.
Everything runs on your machine — no paid API, no account, no data leaving
your computer except the individual subtitle line sent to Google's public
translate endpoint at the moment it's spoken.

## How it works
1. Netflix's own caption text is captured straight from the page as it
   appears (no video ripping, no DRM involved).
2. That line is sent to a tiny local Python server.
3. The server asks Google Translate's public web endpoint for a translation
   (same one many free translate tools use, no API key needed).
4. The translated line is drawn just under Netflix's own captions.

## 1. Start the local server
```bash
cd server
pip install -r requirements.txt --break-system-packages   # or use a venv
python server.py
```
Leave this running in a terminal any time you're watching Netflix. It only
listens on `127.0.0.1:5000` (your machine only, not exposed to your network).

## 2. Load the extension
1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked**
4. Select the `extension` folder
5. Pin the extension so you can reach its settings popup

## 3. Configure languages
Click the extension icon:
- **Source** = whatever language Netflix's captions/CC are set to (or leave
  on Auto-detect)
- **Target** = the language you want the translation shown in
- The popup shows a green check if it can reach your local server

## 4. Watch
Open a title on Netflix, turn on Subtitles/CC (Netflix's own setting — the
extension needs Netflix's captions turned on to have something to
translate), and press play. The translated line appears under Netflix's
subtitles.

## Notes and known limitations
- The translate endpoint is unofficial. If Google rate-limits or tweaks it,
  translations may briefly fail — the cache keeps repeat requests to a
  minimum, since a line is only translated once per session.
- Netflix occasionally changes its internal CSS class names during
  redesigns. If subtitles stop being captured, open devtools on a playing
  title, inspect the caption element, and update the selector in
  `content.js` (`getNativeSubtitleText`) to match.
- No tap-to-translate word lookup or vocabulary saving is included in this
  version — it's dual-subtitle-only, by design, to keep it simple. Both
  are addable later without changing the core architecture: word lookup
  would just wrap each word in a clickable `<span>` in the overlay and add
  a dictionary-lookup call.
- Overlay position is a rough offset from the player element; nudge the
  `top` calculation in `content.js` (`positionOverlay`) if it overlaps your
  screen's native captions.
