const SETTING_KEYS = [
  "enabled",
  "blockFeedAds",
  "blockTrendsAds",
  "blockWhoToFollowAds",
  "blockPremiumUpsells",
  "blockNetworkAds"
];

const DEFAULT_SETTINGS = {
  enabled: true,
  blockFeedAds: true,
  blockTrendsAds: true,
  blockWhoToFollowAds: true,
  blockPremiumUpsells: true,
  blockNetworkAds: true,
  totalBlocked: 0
};

const statusBadge = document.getElementById("statusBadge");
const controlsSection = document.getElementById("controlsSection");
const tabBlockedEl = document.getElementById("tabBlocked");
const totalBlockedEl = document.getElementById("totalBlocked");
const reloadBtn = document.getElementById("reloadBtn");
const resetStatsBtn = document.getElementById("resetStatsBtn");

function renderState(data) {
  for (const key of SETTING_KEYS) {
    const el = document.getElementById(key);
    if (el) el.checked = Boolean(data[key]);
  }

  const isEnabled = Boolean(data.enabled);
  statusBadge.textContent = isEnabled ? "กำลังป้องกันโฆษณา" : "ปิดการทำงานชั่วคราว";
  statusBadge.className = `status-badge ${isEnabled ? "active" : "paused"}`;
  controlsSection.classList.toggle("disabled", !isEnabled);
  totalBlockedEl.textContent = Number(data.totalBlocked || 0).toLocaleString();
}

async function loadTabCount() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;
    chrome.runtime.sendMessage({ type: "GET_TAB_COUNT", tabId: tab.id }, (resp) => {
      if (chrome.runtime.lastError) return;
      tabBlockedEl.textContent = Number(resp?.count || 0).toLocaleString();
    });
  } catch (_) {}
}

chrome.storage.local.get(DEFAULT_SETTINGS, (data) => {
  renderState(data);
  loadTabCount();
});

for (const key of SETTING_KEYS) {
  const el = document.getElementById(key);
  if (!el) continue;
  el.addEventListener("change", () => {
    const update = { [key]: el.checked };
    chrome.storage.local.set(update, () => {
      chrome.storage.local.get(DEFAULT_SETTINGS, renderState);
    });
  });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if ("totalBlocked" in changes) {
    totalBlockedEl.textContent = Number(changes.totalBlocked.newValue || 0).toLocaleString();
    loadTabCount();
  }
});

reloadBtn.addEventListener("click", async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = tab?.url || "";
    if (tab?.id && /^https?:\/\/([^/]+\.)?(x|twitter)\.com\//i.test(url)) {
      await chrome.tabs.reload(tab.id);
      window.close();
    } else {
      await chrome.tabs.create({ url: "https://x.com" });
      window.close();
    }
  } catch (_) {}
});

resetStatsBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "RESET_STATS" }, () => {
    tabBlockedEl.textContent = "0";
    totalBlockedEl.textContent = "0";
  });
});
