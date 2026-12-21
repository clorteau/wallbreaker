const DEFAULTS = { enabled: true, blockScripts: true, unlockCopy: false, disabledSites: [] };
const $ = (id) => document.getElementById(id);
const siteKey = (h) => h.replace(/^www\./, "");
const matches = (host, s) => host === s || host.endsWith("." + s);

let tab = null;
let host = null;

function status(text) {
  $("status").textContent = text;
}

async function reloadTab() {
  if (tab) await chrome.tabs.reload(tab.id);
}

async function init() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    const url = new URL(tab.url);
    if (url.protocol === "http:" || url.protocol === "https:") host = siteKey(url.hostname);
  } catch (_) {}

  const s = { ...DEFAULTS, ...(await chrome.storage.local.get(DEFAULTS)) };
  $("enabled").checked = s.enabled;
  $("block-scripts").checked = s.blockScripts;
  $("unlock-copy").checked = s.unlockCopy;

  if (host) {
    $("site").textContent = host;
    $("site").title = host;
    $("site-enabled").checked = !s.disabledSites.some((d) => matches(host, d));
    try {
      const r = await chrome.tabs.sendMessage(tab.id, { type: "stats" });
      if (r?.active) $("count").textContent = `${r.count} fixed`;
      else $("count").textContent = "off here";
    } catch (_) {
      $("count").textContent = "reload to start";
    }
  } else {
    $("site").textContent = "No website in this tab";
    $("site-enabled").disabled = true;
    $("clear").disabled = true;
  }

  // Firefox lets people withhold host access; ask for it when it is missing.
  const granted = await chrome.permissions.contains({ origins: ["<all_urls>"] });
  $("perm").hidden = granted;
}

$("grant").addEventListener("click", async () => {
  const ok = await chrome.permissions.request({ origins: ["<all_urls>"] });
  $("perm").hidden = ok;
  if (ok) await reloadTab();
});

$("enabled").addEventListener("change", async (e) => {
  await chrome.storage.local.set({ enabled: e.target.checked });
  await reloadTab();
});

$("block-scripts").addEventListener("change", async (e) => {
  await chrome.storage.local.set({ blockScripts: e.target.checked });
  await reloadTab();
});

$("unlock-copy").addEventListener("change", async (e) => {
  await chrome.storage.local.set({ unlockCopy: e.target.checked });
  await reloadTab();
});

$("site-enabled").addEventListener("change", async (e) => {
  if (!host) return;
  const { disabledSites } = await chrome.storage.local.get(DEFAULTS);
  const next = e.target.checked
    ? disabledSites.filter((d) => !matches(host, d))
    : [...new Set([...disabledSites, host])];
  await chrome.storage.local.set({ disabledSites: next });
  await reloadTab();
});

$("clear").addEventListener("click", async () => {
  if (!host) return;
  $("clear").disabled = true;
  status("Clearing…");
  try {
    try {
      await chrome.tabs.sendMessage(tab.id, { type: "clear-storage" });
    } catch (_) {
      // The content script is not running here (site turned off, or the tab
      // predates the install): clear storage directly.
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => { try { localStorage.clear(); sessionStorage.clear(); } catch (_) {} },
      });
    }
    const r = await chrome.runtime.sendMessage({ type: "clear-cookies", hostname: host });
    status(r?.ok ? `Removed ${r.removed} cookies. Reloading…` : `Could not clear cookies: ${r?.error ?? "unknown error"}`);
    await reloadTab();
    setTimeout(() => window.close(), 600);
  } catch (err) {
    status(`Failed: ${err.message || err}`);
    $("clear").disabled = false;
  }
});

init();
