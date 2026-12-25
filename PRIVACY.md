# Wallbreaker privacy policy

*Last updated: December 25, 2026*

**Wallbreaker collects no data.** It has no account and no analytics, and it never sends anything to its developer or to any other server.

## What runs where

Everything Wallbreaker does happens inside your browser, on the page you're reading:

- It reads the page's own content and embedded data to hide paywall pop-ups and restore article text. Nothing is fetched from anywhere else.
- It blocks requests to a fixed list of paywall vendor domains. That list ships with the extension and is applied by the browser itself.
- It saves your settings (on/off, sites you turned it off for) in the browser's local extension storage, on your device only.

## Cookies and site data

Wallbreaker removes a site's cookies, localStorage and sessionStorage **only when you click "Clear site data & reload"** in its popup, and only for the site in the current tab. It doesn't read, store or send their contents.

## Permissions

| Permission | Why |
|---|---|
| Access to all websites | Paywalls can appear on any news site, so the content script has to run there. |
| `storage` | Saves your settings on your device. |
| `cookies` | Clears the current site's cookies when you ask it to. |
| `declarativeNetRequest` | Blocks paywall vendor scripts using the browser's built-in rule engine. |
| `scripting` | Clears the current site's storage when you ask it to, if the content script isn't running there. |

## Contact

Questions or concerns: open an issue at https://github.com/clorteau/wallbreaker/issues.
