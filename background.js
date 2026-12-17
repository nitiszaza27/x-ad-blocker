const DEFAULT_SETTINGS = {
  enabled: true,
  blockFeedAds: true,
  blockTrendsAds: true,
  blockWhoToFollowAds: true,
  blockPremiumUpsells: true,
  blockNetworkAds: true
};

const RULESET_ID = "x_ad_network_rules";

async function syncNetworkRuleset(settings) {
  try {
    const shouldEnable = Boolean(settings.enabled && settings.blockNetworkAds);
    await chrome.declarativeNetRequest.updateEnabledRulesets({
      enableRulesetIds: shouldEnable ? [RULESET_ID] : [],
      disableRulesetIds: shouldEnable ? [] : [RULESET_ID]
    });
  } catch (_) {
    // Ignore if ruleset is already in target state
  }
}

function formatBadge(count) {
  if (!count || count <= 0) return "";
  if (count > 999) return "999+";
  return String(count);
}

async function getTabCounts() {
  try {
    const res = await chrome.storage.session.get({ tabCounts: {} });
    return res.tabCounts || {};
  } catch (_) {
    return {};
  }
}

async function setTabCounts(tabCounts) {
  try {
    await chrome.storage.session.set({ tabCounts });
  } catch (_) {}
}

async function updateBadgeForTab(tabId, count, enabled) {
  try {
    if (!enabled) {
      await chrome.action.setBadgeText({ tabId, text: "OFF" });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: "#536471" });
      return;
    }
    await chrome.action.setBadgeText({ tabId, text: formatBadge(count) });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: "#1d9bf0" });
  } catch (_) {}
}

async function refreshAllBadges(enabled) {
  try {
    await chrome.action.setBadgeText({ text: enabled ? "" : "OFF" });
    await chrome.action.setBadgeBackgroundColor({ color: enabled ? "#1d9bf0" : "#536471" });
    const tabCounts = await getTabCounts();
    for (const [tabIdStr, count] of Object.entries(tabCounts)) {
      const tabId = Number(tabIdStr);
      if (Number.isInteger(tabId)) {
        await updateBadgeForTab(tabId, count, enabled);
      }
    }
  } catch (_) {}
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(null);
  const merged = {
    ...DEFAULT_SETTINGS,
    totalBlocked: 0,
    categoryCounts: { feed: 0, trend: 0, user: 0, premium: 0 },
    ...existing
  };
  await chrome.storage.local.set(merged);
  await syncNetworkRuleset(merged);
  await refreshAllBadges(merged.enabled);
});

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local") return;
  if ("enabled" in changes || "blockNetworkAds" in changes) {
    const current = await chrome.storage.local.get(DEFAULT_SETTINGS);
    await syncNetworkRuleset(current);
    await refreshAllBadges(current.enabled);
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const tabCounts = await getTabCounts();
  if (tabId in tabCounts) {
    delete tabCounts[tabId];
    await setTabCounts(tabCounts);
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.status === "loading") {
    const tabCounts = await getTabCounts();
    if (tabId in tabCounts) {
      tabCounts[tabId] = 0;
      await setTabCounts(tabCounts);
      const { enabled } = await chrome.storage.local.get({ enabled: true });
      await updateBadgeForTab(tabId, 0, enabled);
    }
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== "object") return false;

  if (message.type === "AD_BLOCKED") {
    const increment = Number(message.count) || 0;
    const category = message.category || "feed";
    const tabId = sender?.tab?.id;

    (async () => {
      if (increment <= 0) return;
      const stored = await chrome.storage.local.get({
        enabled: true,
        totalBlocked: 0,
        categoryCounts: { feed: 0, trend: 0, user: 0, premium: 0 }
      });

      const nextTotal = (stored.totalBlocked || 0) + increment;
      const nextCats = {
        feed: 0,
        trend: 0,
        user: 0,
        premium: 0,
        ...(stored.categoryCounts || {})
      };
      nextCats[category] = (nextCats[category] || 0) + increment;

      await chrome.storage.local.set({
        totalBlocked: nextTotal,
        categoryCounts: nextCats
      });

      if (typeof tabId === "number") {
        const tabCounts = await getTabCounts();
        tabCounts[tabId] = (tabCounts[tabId] || 0) + increment;
        await setTabCounts(tabCounts);
        await updateBadgeForTab(tabId, tabCounts[tabId], stored.enabled);
      }
    })();

    return false;
  }

  if (message.type === "GET_TAB_COUNT") {
    (async () => {
      const tabCounts = await getTabCounts();
      const count = typeof message.tabId === "number" ? tabCounts[message.tabId] || 0 : 0;
      sendResponse({ count });
    })();
    return true;
  }

  if (message.type === "RESET_STATS") {
    (async () => {
      await chrome.storage.local.set({
        totalBlocked: 0,
        categoryCounts: { feed: 0, trend: 0, user: 0, premium: 0 }
      });
      await setTabCounts({});
      const { enabled } = await chrome.storage.local.get({ enabled: true });
      await refreshAllBadges(enabled);
      sendResponse({ ok: true });
    })();
    return true;
  }

  return false;
});
