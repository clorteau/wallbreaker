# Wallbreaker

A Manifest V3 browser extension for Chrome, Firefox and Safari that removes client-side paywalls.

![Before and after: a subscribe pop-up, scroll lock, fade-out and blur are removed, and the rest of the article is restored from the page's data](screenshots/comparison.png)

*Demo page: an invented publication and article (`demo/index.html`).*

## What it does

- **Hides paywall overlays and backdrops**: fixed or sticky boxes that cover the page and ask you to subscribe or sign in, plus known widgets (Piano/Tinypass, Poool, Pelcro, Zephr…).
- **Unlocks scrolling**: undoes `overflow: hidden`, `position: fixed` body locks and "modal-open" classes.
- **Reveals the article**: removes blur, masks, fade-out gradients and `max-height` truncation, and shows paragraphs that were hidden with CSS.
- **Restores articles from embedded data**: when a page ships the full article as JSON (Next.js `__NEXT_DATA__`, urql/Apollo caches, JSON-LD) but draws only the first paragraphs, it appends the rest after the last visible paragraph. It matches that paragraph in the data first, so it doesn't append the wrong text. Restored paragraphs keep only safe inline tags (links, italics, bold). Nothing is fetched from elsewhere.
- **Blocks paywall scripts**: a declarativeNetRequest ruleset (`src/rules/paywall-scripts.json`) stops common paywall vendors' scripts from loading.
- **Clears site data**: one click removes the site's cookies, localStorage and sessionStorage and reloads the page. This resets metered "N free articles" counters.
- **Allows copy and right-click** (off by default): turns off sites' copy and right-click blocking.
- Can be turned off for a single site or everywhere. The toolbar badge shows how many elements it fixed on the page.

## Limits

It only works on content the browser already received. "Hard" paywalls, where the server sends only a teaser until you log in, cannot be bypassed this way. Blocking scripts can occasionally break a site; turn Wallbreaker off for that site from the popup.

## Build

```sh
python3 build.py
```

This produces `dist/chrome/`, `dist/firefox/`, and a zip of each. The only difference is the manifest: Chrome gets a `service_worker` background, and Firefox gets `background.scripts` and an add-on id. The Firefox add-on ID is `GECKO_ID` in `build.py`.

To have Mozilla sign the Firefox build for self-distribution (unlisted on AMO), set your AMO API credentials and add `--sign`:

```sh
export AMO_JWT_ISSUER='user:…'  AMO_JWT_SECRET='…'   # addons.mozilla.org → Tools → Manage API Keys
python3 build.py --sign   # → dist/wallbreaker-firefox-<version>-signed.xpi
```

Each signed upload needs a higher `version` in `src/manifest.base.json`.

## Install

Wallbreaker isn't in the Chrome Web Store or on addons.mozilla.org. Download it from the [Releases page](https://github.com/clorteau/wallbreaker/releases).

### Firefox and LibreWolf (128+)

1. Download `wallbreaker-firefox-<version>-signed.xpi` from the latest release.
2. Firefox shows an install prompt when you open the file. If it doesn't, open `about:addons`, click the gear icon, choose **Install Add-on From File…**, and select the `.xpi`.
3. If the popup says **Grant access**, click it. Firefox lets you withhold website access from extensions, and Wallbreaker can't work without it.

Mozilla signs this file, so it installs like any other add-on and stays installed. No `about:config` changes are needed.

### Chrome, Edge, Brave and other Chromium browsers

Chrome only installs extensions permanently from its store, so you load Wallbreaker as an unpacked extension:

1. Download `wallbreaker-chrome-<version>.zip` from the latest release and unzip it into a folder you'll keep. Chrome loads the extension from that folder, so don't delete it.
2. Open `chrome://extensions` (in Edge, `edge://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and select the unzipped folder.

It stays installed across restarts. Chrome may show a notice about developer-mode extensions. There are no automatic updates: to update, unzip the new version over the same folder and click the reload icon on Wallbreaker's card.

### Safari (macOS, and iOS/iPadOS)

Safari extensions ship inside a Mac app, which you build with Xcode on a Mac:

1. Run `python3 build.py --xcode`. This runs Apple's `safari-web-extension-converter` and creates an Xcode project in `safari-xcode/`, with macOS and iOS apps.
2. Open the project in Xcode, choose the **Wallbreaker (macOS)** scheme, and click **Run**. Xcode builds the app and opens it once.
3. If you haven't signed the app with an Apple Developer account, Safari only loads unsigned extensions in developer mode:
   1. In Safari, open **Settings → Advanced** and turn on **Show features for web developers**.
   2. Open **Develop → Developer Settings…** and turn on **Allow unsigned extensions**. Safari turns this off each time it quits.
4. In **Safari → Settings → Extensions**, enable Wallbreaker and set its website access to **Always Allow on Every Website**.

To use it on iPhone or iPad, run the iOS scheme on your device, then enable it under **Settings → Apps → Safari → Extensions**.

To share the Safari version with others, you need an Apple Developer Program membership ($99 a year). With it, you can sign and notarize the Mac app to distribute it yourself, or submit it to the App Store, which reviews it like any other app. Without it, each person has to build the project themselves as described above.

### From source

1. Build with `python3 build.py` (see [Build](#build)).
2. Chrome: use **Load unpacked** with `dist/chrome`. Safari: see above.
3. Firefox, to try it: open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and choose `dist/firefox/manifest.json`. It's removed when Firefox restarts.
4. Firefox, to keep it installed, either:
   - sign it with `python3 build.py --sign`, or
   - use Firefox Developer Edition, Nightly or LibreWolf with `xpinstall.signatures.required` set to `false` in `about:config`, then install `dist/wallbreaker-firefox-<version>.zip` with **Install Add-on From File…**. Regular Firefox ignores this setting.
=======
**Firefox** (128+): install .xpi from "install add-on from file"
>>>>>>> 11b0b8af4fdf59b7387051c04047e70de4eeefbf

## Screenshots

`demo/index.html` is an invented news page that uses the paywall tricks Wallbreaker handles. To regenerate the screenshots in `screenshots/`:

```sh
python3 build.py
python3 demo/screenshot.py            # uses firefox-developer-edition by default
python3 demo/screenshot.py librewolf  # or name another Firefox-based browser
```

It starts a local server, runs a headless browser with a throwaway profile, installs the extension temporarily, and needs ImageMagick for `comparison.png`. The demo page is also a quick regression test: the script prints what Wallbreaker changed.

## Layout

```
src/
  manifest.base.json     shared manifest (build.py adds the background section)
  background.js          settings → DNR rules, cookie clearing, badge
  content/content.js     overlay / scroll / truncation fixes
  popup/                 toolbar popup
  rules/                 static script-blocking ruleset
  icons/                 icon.svg source + PNGs
demo/                    invented test page + screenshot script
screenshots/             generated before/after images
build.py
```

## Tuning

- Paywall wording is matched by `PAYWALL_RE` and element names by `NAME_RE` / `STRICT_NAME_RE`, at the top of `content.js`.
- Elements hidden before first paint go in `EARLY_CSS`.
- Script domains to block go in `src/rules/paywall-scripts.json` (each rule needs a unique `id`).
- Every element it touches carries a `data-wallbreaker="hidden:…"` or `"revealed:…"` attribute, so you can see what it did in DevTools.

## License

[MIT](LICENSE)
