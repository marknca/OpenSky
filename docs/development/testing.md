# Testing OpenSky without a screen

OpenSky is tested by launching the **real** MagicMirror/Electron app on an off-screen (headless) Wayland
compositor and driving it with Playwright. Nothing appears on a physical display, so you can test on the same Pi
that runs a family's screen.

## One-time setup (development machine = a Raspberry Pi with Raspberry Pi OS)
1. Node.js 24 (MagicMirror 2.38 needs ≥ 22.22.2): `nvm install 24` (keep your existing default if another
   MagicMirror depends on it: `nvm alias default <old version>`).
2. MagicMirror for development, separate from any real install:
   `git clone --depth 1 --branch v2.38.0 https://github.com/MagicMirrorOrg/MagicMirror.git ~/opensky-dev/MagicMirror`
   then `cd ~/opensky-dev/MagicMirror && npm run install-mm` and, if `node_modules/electron/dist` is missing,
   `node node_modules/electron/install.js`.
3. Link this repo into it: `tools/dev-setup.sh` (re-run after adding a module).
4. Test tools: `cd tools && npm install` (Playwright core only — no browsers are downloaded).
5. Emoji font (also installed by `install.sh`): `sudo apt-get install fonts-noto-color-emoji`.

## Running tests
Everything at once: `tools/test-all.sh` (unit tests + every scenario; starts/stops the compositor itself).

One scenario at a time:
```
tools/headless.sh start                       # off-screen compositor (WAYLAND_DISPLAY=wayland-1)
node tools/harness.js tools/scenarios/smoke-timer.js
tools/headless.sh stop
```
- The app runs on port **8083** (`OPENSKY_PORT`) so it never clashes with a MagicMirror on 8080/8081.
- Settings come from `tools/fixtures/opensky.test.json` (a fictional family in Boston), never from a personal
  `config/opensky.json` — override with `OPENSKY_SETTINGS=/path/to/file.json`.
- Screenshots land in `tools/out/` (not committed).
- Scenarios export `async (page, h, app) => {}`; helpers: `h.tap(selector)`, `h.box`, `h.shot(name)`, `h.sleep`, `h.log`.

## Gotchas learned on the reference build
- Check what is really visible (computed style + `getBoundingClientRect` + `elementFromPoint`), not just classes or
  attributes. MMM-pages hides a page by fading its modules to opacity 0, not with `display: none`.
- Playwright's page screenshot renders `<webview>` content wrongly; for embedded pages use
  `grim -o HEADLESS-1 file.png` (with `WAYLAND_DISPLAY=wayland-1`) to see the true picture.
- Use `page.mouse.click` (or `h.tap`) for taps; Playwright's `page.click` actionability checks can time out on
  MagicMirror's layered regions.

## Calendar service test (Python)
`tools/test-calendar-service.py` runs the CalDAV calendar service against a throwaway **Radicale** CalDAV server.
One-time: `python3 -m venv ~/opensky-dev/venv && ~/opensky-dev/venv/bin/pip install -r services/calendar-service/requirements.txt radicale`
(`tools/test-all.sh` uses that venv, or `OPENSKY_PYTHON=/path/to/python`).

## Unit tests (no screen needed)
- `node tools/test-pickup.js` — pickup schedule engine; reproduces New Bedford's official 2026 yard-waste flyer
- `node tools/test-photos.js` — photo folder provider with the synthetic photos in `tools/fixtures/photos/`
- `node tools/test-setup.js` — the phone setup server: pairing limits (also when many guesses arrive at once), secrets
  stay write-only, damaged settings files are never overwritten
- `node tools/test-settings.js` — the Settings helper: a screen left off by a stopped run comes back on, damaged
  settings files are never overwritten

## Installer test
`install.sh` can be tried without touching the real desktop: run a copy of the repo with a throwaway `HOME` and
`--no-services`, e.g. `HOME=/path/to/scratch/home ./install.sh --yes --no-services`, then start it on the headless
compositor with `WAYLAND_DISPLAY=wayland-1 OPENSKY_PORT=8084 OPENSKY_HOME=<scratch>/home/.local/share/opensky tools/opensky run`.
The real end-to-end test is a fresh SD card.

## Coverage notes
`node tools/test-sports.js` covers PWHL score-feed routing, team matching, scheduled/live/final states, off days,
feed errors and existing NHL routing. `tools/scenarios/pwhl.js` pairs the real phone setup page, selects PWHL in
Extras, saves/reloads the team code, and checks the header's scheduled/live/final/off-day display using fictional
scores. `tools/test-config.js` checks the settings reach the Header. The live ESPN endpoint is not required by these tests.

`node tools/test-calendar-views.js` covers view cycling, month-end clamping, year changes and daylight saving.
`tools/scenarios/calendar-views.js` checks the real day/week/two-week/month grids, date ranges, first day of week,
navigation, Today/idle reset, the Add Event date, event/day taps, busy days and toolbar layout, with synthetic events.
`node tools/test-calendar-time-grid.js` covers clock positioning, overlap lanes, short events, configurable hours,
all-day/overnight events and DST boundaries. `tools/scenarios/calendar-time-grid.js` checks the rendered Day/Week
hour lines on empty and busy days, event geometry and taps, pinned headings/all-day row, scrolling to midnight,
refresh scroll retention, outside-hours access, colors/emoji, custom hours and 24-hour labels.

`tools/scenarios/calendar-emoji.js` checks event titles in Home (including Next Week), CalendarExt3, the day list,
event details and the edit form. It checks the font actually used for glyphs through Chromium's DevTools protocol,
including skin tones, joined family emoji, flags and variation selectors; keeping Unicode in the DOM alone would
not catch missing fonts. Screenshots are saved for visual inspection.

Every provider has a unit test against a fake server and an on-screen scenario (`tools/scenarios/`) that patches a copy
of the settings (`patchSettings` / `patchSecrets` / `env` in the scenario). Known gap: **CalDAV on the screen** —
the calendar service is tested against Radicale (`test-calendar-service.py`) and its wiring by `test-config.js`, but
no scenario runs the service and the screen together yet.
