# Chrome Web Store: text to paste

Fill these in the Developer Dashboard after uploading `dist/wallbreaker-chrome-<version>.zip`.

## Store listing

**Category:** Privacy & Security (or Tools)

**Summary** (132 characters max):

> Clears paywall pop-ups, scroll locks and blur, and restores article text already in the page. Runs only in your browser.

**Description:**

> Wallbreaker removes client-side paywalls: the pop-ups, scroll locks, blur, fade-outs and height limits that hide text your browser has already received.
>
> What it does:
> • Hides subscribe and sign-in pop-ups and their backdrops, and unlocks scrolling.
> • Removes blur, masks, fade-outs and height truncation from articles.
> • Restores article text that the page ships as embedded data but doesn't draw.
> • Blocks scripts from common paywall vendors.
> • Clears a site's cookies and storage on request, which resets metered free-article counters.
> • Can be turned off per site from the toolbar popup.
>
> What it doesn't do: it can't recover text the site never sent. Hard paywalls, where the server sends only a teaser, stay closed.
>
> Privacy: everything runs locally in your browser. No account, no analytics, no servers. Wallbreaker collects nothing.
>
> Open source (MIT): https://github.com/clorteau/wallbreaker

**Images** (in `store/`):
- Store icon: `src/icons/icon128.png`
- Screenshots: `screenshot-1-comparison.png`, `screenshot-2-article.png` (1280×800)
- Small promo tile: `promo-tile-440x280.png`

## Privacy practices

**Single purpose:**

> Wallbreaker removes paywall overlays from web pages and reveals article text that the page has already delivered to the browser.

**Permission justifications:**

| Field | Text |
|---|---|
| Host permissions (all sites) | Paywall overlays appear on news sites of every domain, so the content script must run on any site the user reads. It only modifies the page locally and sends nothing anywhere. |
| `storage` | Saves the user's settings (on/off, sites they turned it off for) locally. |
| `cookies` | When the user clicks "Clear site data & reload", removes the current site's cookies to reset metered article counters. Never read or transmitted otherwise. |
| `declarativeNetRequest` | Blocks scripts from a fixed, bundled list of paywall vendor domains using the browser's rule engine. |
| `scripting` | When the user clicks "Clear site data & reload" on a tab where the content script isn't running, clears that site's localStorage and sessionStorage. |
| Remote code | No. All code ships in the package. |

**Data usage:** check none of the data types. Then certify:
- I do not sell or transfer user data to third parties.
- I do not use or transfer user data for purposes unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** https://github.com/clorteau/wallbreaker/blob/main/PRIVACY.md
