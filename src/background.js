// Wallbreaker background script.
// Runs as a service worker in Chrome and as an event page in Firefox and Safari.

// Firefox and Safari expose `browser` (promise-based); Chrome exposes `chrome`.
const api = globalThis.browser ?? globalThis.chrome;

const DEFAULTS = { enabled: true, blockScripts: true, unlockCopy: false, disabledSites: [] };
const SITE_RULE_BASE = 1000;

const siteKey = (hostname) => hostname.replace(/^www\./, "");

async function getSettings() {
  const stored = await api.storage.local.get(DEFAULTS);
  return { ...DEFAULTS, ...stored };
}

// Keep the network blocking in step with the settings:
// - the static ruleset is on only when the extension and script blocking are both on
// - each site the user turned off gets a higher-priority "allow" rule
async function syncRules() {
  const { enabled, blockScripts, disabledSites } = await getSettings();

  const want = enabled && blockScripts;
  await api.declarativeNetRequest.updateEnabledRulesets(
    want ? { enableRulesetIds: ["paywall_scripts"] } : { disableRulesetIds: ["paywall_scripts"] }
  );

  const existing = await api.declarativeNetRequest.getDynamicRules();
  const addRules = disabledSites.map((site, i) => ({
    id: SITE_RULE_BASE + i,
    priority: 10,
    action: { type: "allow" },
    condition: {
      initiatorDomains: [site],
      resourceTypes: ["script", "xmlhttprequest", "sub_frame"],
    },
  }));
  try {
    await api.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: existing.map((r) => r.id),
      addRules,
    });
  } catch (err) {
    // Older Safari versions reject some rule conditions; the static ruleset
    // still works, only the per-site exceptions are lost.
    console.warn("Wallbreaker: per-site script rules not applied:", err);
  }
}

// Remove every cookie for a site and its subdomains.
async function clearCookies(hostname) {
  const domain = siteKey(hostname);
  // Safari may not support cookie stores; fall back to the default store.
  let storeIds = [undefined];
  try {
    const stores = await api.cookies.getAllCookieStores();
    if (stores?.length) storeIds = stores.map((s) => s.id);
  } catch (_) {}
  let removed = 0;
  for (const storeId of storeIds) {
    const query = storeId ? { domain, storeId } : { domain };
    const cookies = await api.cookies.getAll(query);
    for (const c of cookies) {
      const host = c.domain.replace(/^\./, "");
      const url = `http${c.secure ? "s" : ""}://${host}${c.path}`;
      const details = { url, name: c.name };
      if (c.storeId) details.storeId = c.storeId;
      if (c.partitionKey) details.partitionKey = c.partitionKey;
      try {
        await api.cookies.remove(details);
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
  api.action.setBadgeBackgroundColor({ color: "#b3261e", tabId });
  api.action.setBadgeText({ text: count > 0 ? String(count) : "", tabId });
}

api.runtime.onInstalled.addListener(async () => {
  const current = await getSettings();
  await api.storage.local.set(current);
  await syncRules();
});

api.runtime.onStartup.addListener(syncRules);

api.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if ("enabled" in changes || "blockScripts" in changes || "disabledSites" in changes) {
    syncRules();
  }
});

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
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
