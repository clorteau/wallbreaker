// Wallbreaker background script.
// Runs as a service worker in Chrome and as an event page in Firefox.
// Uses the `chrome.*` namespace, which Firefox also exposes (with promises) in MV3.

const DEFAULTS = { enabled: true, blockScripts: true, unlockCopy: false, disabledSites: [] };
const SITE_RULE_BASE = 1000;

const siteKey = (hostname) => hostname.replace(/^www\./, "");

async function getSettings() {
  const stored = await chrome.storage.local.get(DEFAULTS);
  return { ...DEFAULTS, ...stored };
}

// Keep the network blocking in step with the settings:
// - the static ruleset is on only when the extension and script blocking are both on
// - each site the user turned off gets a higher-priority "allow" rule
async function syncRules() {
  const { enabled, blockScripts, disabledSites } = await getSettings();

  const want = enabled && blockScripts;
  await chrome.declarativeNetRequest.updateEnabledRulesets(
    want ? { enableRulesetIds: ["paywall_scripts"] } : { disableRulesetIds: ["paywall_scripts"] }
  );

  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const addRules = disabledSites.map((site, i) => ({
    id: SITE_RULE_BASE + i,
    priority: 10,
    action: { type: "allow" },
    condition: {
      initiatorDomains: [site],
      resourceTypes: ["script", "xmlhttprequest", "sub_frame"],
    },
  }));
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existing.map((r) => r.id),
    addRules,
  });
}

// Remove every cookie for a site and its subdomains.
async function clearCookies(hostname) {
  const domain = siteKey(hostname);
  const stores = await chrome.cookies.getAllCookieStores();
  let removed = 0;
  for (const store of stores) {
    const cookies = await chrome.cookies.getAll({ domain, storeId: store.id });
    for (const c of cookies) {
      const host = c.domain.replace(/^\./, "");
      const url = `http${c.secure ? "s" : ""}://${host}${c.path}`;
      const details = { url, name: c.name, storeId: c.storeId };
      if (c.partitionKey) details.partitionKey = c.partitionKey;
      try {
        await chrome.cookies.remove(details);
        removed++;
      } catch (_) {
        /* ignore cookies we cannot remove */
      }
    }
  }
  return removed;
}

function setBadge(tabId, count) {
  if (tabId == null) return;
  chrome.action.setBadgeBackgroundColor({ color: "#b3261e", tabId });
  chrome.action.setBadgeText({ text: count > 0 ? String(count) : "", tabId });
}

chrome.runtime.onInstalled.addListener(async () => {
  const current = await getSettings();
  await chrome.storage.local.set(current);
  await syncRules();
});

chrome.runtime.onStartup.addListener(syncRules);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if ("enabled" in changes || "blockScripts" in changes || "disabledSites" in changes) {
    syncRules();
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg?.type) {
      case "removed-count":
        setBadge(sender.tab?.id, msg.count);
        return { ok: true };
      case "clear-cookies":
        return { ok: true, removed: await clearCookies(msg.hostname) };
      default:
        return { ok: false };
    }
  })().then(sendResponse, (err) => sendResponse({ ok: false, error: String(err) }));
  return true; // keep the channel open for the async reply
});
