(() => {
  if (window.__XAB_NETWORK_FILTER_INSTALLED__) return;
  window.__XAB_NETWORK_FILTER_INSTALLED__ = true;

  const DEFAULT_SETTINGS = {
    enabled: true,
    blockFeedAds: true,
    blockTrendsAds: true,
    blockWhoToFollowAds: true,
    blockPremiumUpsells: true,
    blockNetworkAds: true
  };

  let settings = { ...DEFAULT_SETTINGS };

  const API_PATH_REGEX = /\/i\/api\/(graphql|2|1\.1)\//i;
  const PROMOTED_ID_REGEX = /^promoted[-_a-z]*-/i;
  const WHO_TO_FOLLOW_REGEX = /^(who-to-follow|connect-module)/i;
  const TREND_ENTRY_REGEX = /^(trends|guide-trend|explore-trend)/i;

  function reportBlocked(count, category) {
    if (!count || count <= 0) return;
    try {
      window.postMessage(
        {
          source: "XAB_MAIN_EVENT",
          type: "AD_BLOCKED",
          count,
          category
        },
        window.location.origin
      );
    } catch (_) {
      // Ignore postMessage errors on restricted origins
    }
  }

  function hasPromotedInjectionType(obj) {
    const type =
      obj?.clientEventInfo?.details?.timelinesDetails?.injectionType ||
      obj?.content?.clientEventInfo?.details?.timelinesDetails?.injectionType ||
      obj?.item?.clientEventInfo?.details?.timelinesDetails?.injectionType;
    return typeof type === "string" && /promoted/i.test(type);
  }

  function isPromotedTrendItem(item) {
    if (!item || typeof item !== "object") return false;
    if (typeof item.entryId === "string" && /promoted.*trend/i.test(item.entryId)) {
      return true;
    }
    const ic = item.itemContent || item.item?.itemContent || item.content?.itemContent;
    if (ic) {
      if (ic.itemType === "TimelineTrend" || ic.__typename === "TimelineTrend") {
        if (ic.promotedMetadata || ic.trendMetadata?.promotedMetadata || ic.trend_metadata?.promoted_metadata) {
          return true;
        }
        if (typeof ic.socialContext?.text === "string" && /promoted|โฆษณา|โปรโมต/i.test(ic.socialContext.text)) {
          return true;
        }
      }
    }
    const legacyTrend = item.content?.item?.content?.trend || item.item?.content?.trend;
    if (legacyTrend && (legacyTrend.promotedMetadata || legacyTrend.promoted_metadata)) {
      return true;
    }
    return false;
  }

  function isPromotedUserItem(item) {
    if (!item || typeof item !== "object") return false;
    const ic = item.itemContent || item.item?.itemContent || item.content?.itemContent;
    if (ic) {
      if (ic.itemType === "TimelineUser" || ic.__typename === "TimelineUser") {
        if (ic.promotedMetadata || ic.userPromotedMetadata) return true;
        if (ic.socialContext && /promoted|โฆษณา|โปรโมต/i.test(ic.socialContext.text || "")) {
          return true;
        }
      }
    }
    const legacyUser = item.content?.item?.content?.user || item.item?.content?.user;
    if (legacyUser && (legacyUser.promotedMetadata || legacyUser.promoted_metadata)) {
      return true;
    }
    return false;
  }

  function isPromotedTweetItem(item) {
    if (!item || typeof item !== "object") return false;
    if (typeof item.entryId === "string" && PROMOTED_ID_REGEX.test(item.entryId)) {
      return true;
    }
    const ic = item.itemContent || item.item?.itemContent || item.content?.itemContent;
    if (ic) {
      if (ic.promotedMetadata) return true;
      if (ic.tweet_results?.result?.promotedMetadata) return true;
      if (ic.tweet_results?.result?.tweet?.promotedMetadata) return true;
    }
    const legacyTweet = item.content?.item?.content?.tweet || item.item?.content?.tweet;
    if (legacyTweet && (legacyTweet.promotedMetadata || legacyTweet.promoted_metadata)) {
      return true;
    }
    if (hasPromotedInjectionType(item)) {
      return true;
    }
    return false;
  }

  function shouldRemoveEntry(entry, activeSettings) {
    if (!entry || typeof entry !== "object") return { remove: false };

    const entryId = typeof entry.entryId === "string" ? entry.entryId : "";

    if (activeSettings.blockTrendsAds && isPromotedTrendItem(entry)) {
      return { remove: true, category: "trend" };
    }

    if (activeSettings.blockWhoToFollowAds && isPromotedUserItem(entry)) {
      return { remove: true, category: "user" };
    }

    if (activeSettings.blockFeedAds && isPromotedTweetItem(entry)) {
      // Avoid misclassifying trend/user entries if their toggle is off
      if (TREND_ENTRY_REGEX.test(entryId) && !activeSettings.blockTrendsAds) {
        return { remove: false };
      }
      if (WHO_TO_FOLLOW_REGEX.test(entryId) && !activeSettings.blockWhoToFollowAds) {
        return { remove: false };
      }
      return { remove: true, category: "feed" };
    }

    return { remove: false };
  }

  function filterModuleItems(items, parentEntryId, activeSettings, stats) {
    if (!Array.isArray(items)) return items;
    const isWhoToFollow = WHO_TO_FOLLOW_REGEX.test(parentEntryId || "");
    const isTrends = TREND_ENTRY_REGEX.test(parentEntryId || "");

    return items.filter((sub) => {
      if (!sub || typeof sub !== "object") return true;

      if (activeSettings.blockTrendsAds && isPromotedTrendItem(sub)) {
        stats.removed += 1;
        stats.byCategory.trend += 1;
        return false;
      }

      if (activeSettings.blockWhoToFollowAds && (isPromotedUserItem(sub) || (isWhoToFollow && isPromotedTweetItem(sub)))) {
        stats.removed += 1;
        stats.byCategory.user += 1;
        return false;
      }

      if (!isWhoToFollow && !isTrends && activeSettings.blockFeedAds && isPromotedTweetItem(sub)) {
        stats.removed += 1;
        stats.byCategory.feed += 1;
        return false;
      }

      return true;
    });
  }

  function filterEntriesArray(entries, activeSettings, stats) {
    if (!Array.isArray(entries)) return entries;

    return entries.filter((entry) => {
      if (!entry || typeof entry !== "object") return true;

      const verdict = shouldRemoveEntry(entry, activeSettings);
      if (verdict.remove) {
        stats.removed += 1;
        stats.byCategory[verdict.category] = (stats.byCategory[verdict.category] || 0) + 1;
        return false;
      }

      // Inspect nested items inside TimelineTimelineModule (e.g., conversationthread, who-to-follow, trends)
      const moduleItems = entry.content?.items || entry.content?.timelineModule?.items;
      if (Array.isArray(moduleItems) && moduleItems.length > 0) {
        const beforeLen = moduleItems.length;
        const filtered = filterModuleItems(moduleItems, entry.entryId, activeSettings, stats);
        if (entry.content?.items) {
          entry.content.items = filtered;
        } else if (entry.content?.timelineModule?.items) {
          entry.content.timelineModule.items = filtered;
        }
        // If all items inside a module were promoted ads, drop the empty module container
        if (beforeLen > 0 && filtered.length === 0) {
          return false;
        }
      }

      return true;
    });
  }

  function stripVideoPreroll(obj, activeSettings, stats) {
    if (!activeSettings.blockFeedAds || !obj || typeof obj !== "object") return;
    if ("preroll_metadata" in obj && obj.preroll_metadata) {
      delete obj.preroll_metadata;
      stats.removed += 1;
      stats.byCategory.feed += 1;
    }
    if ("prerollMetadata" in obj && obj.prerollMetadata) {
      delete obj.prerollMetadata;
      stats.removed += 1;
      stats.byCategory.feed += 1;
    }
  }

  function walkAndFilter(node, activeSettings, stats, depth = 0) {
    if (!node || typeof node !== "object" || depth > 18) return;

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        walkAndFilter(node[i], activeSettings, stats, depth + 1);
      }
      return;
    }

    stripVideoPreroll(node, activeSettings, stats);

    // Handle Timeline instructions array (GraphQL and v2)
    if (Array.isArray(node.instructions)) {
      for (const instruction of node.instructions) {
        if (!instruction || typeof instruction !== "object") continue;

        if (Array.isArray(instruction.entries)) {
          instruction.entries = filterEntriesArray(instruction.entries, activeSettings, stats);
        }
        if (Array.isArray(instruction.addEntries?.entries)) {
          instruction.addEntries.entries = filterEntriesArray(instruction.addEntries.entries, activeSettings, stats);
        }
        if (Array.isArray(instruction.moduleItems)) {
          instruction.moduleItems = filterModuleItems(
            instruction.moduleItems,
            instruction.moduleEntryId || "",
            activeSettings,
            stats
          );
        }
        if (instruction.entry && shouldRemoveEntry(instruction.entry, activeSettings).remove) {
          stats.removed += 1;
          stats.byCategory.feed += 1;
          delete instruction.entry;
        }
      }
    }

    // Handle direct trend lists (e.g., explore/guide modules)
    if (activeSettings.blockTrendsAds && Array.isArray(node.trends)) {
      const before = node.trends.length;
      node.trends = node.trends.filter((t) => !(t && (t.promoted_content || t.promotedMetadata)));
      const diff = before - node.trends.length;
      if (diff > 0) {
        stats.removed += diff;
        stats.byCategory.trend += diff;
      }
    }

    // Recurse into child objects (skip already-processed entries/instructions arrays to keep O(N) fast)
    for (const key of Object.keys(node)) {
      if (key === "instructions" || key === "entries" || key === "moduleItems") continue;
      const val = node[key];
      if (val && typeof val === "object") {
        walkAndFilter(val, activeSettings, stats, depth + 1);
      }
    }
  }

  function filterApiPayload(data, activeSettings = settings) {
    const stats = {
      removed: 0,
      byCategory: { feed: 0, trend: 0, user: 0 }
    };
    if (!activeSettings.enabled || !data || typeof data !== "object") {
      return { data, stats };
    }
    try {
      walkAndFilter(data, activeSettings, stats, 0);
    } catch (_) {
      // Never break X timeline rendering on unexpected schemas
    }
    return { data, stats };
  }

  function filterJsonText(rawText, activeSettings = settings) {
    if (!activeSettings.enabled || typeof rawText !== "string" || rawText.length < 20) {
      return { text: rawText, removed: 0 };
    }
    // Fast-path check before JSON.parse to avoid overhead on unrelated responses
    if (
      !rawText.includes("promoted") &&
      !rawText.includes("Promoted") &&
      !rawText.includes("preroll")
    ) {
      return { text: rawText, removed: 0 };
    }
    try {
      const parsed = JSON.parse(rawText);
      const { data, stats } = filterApiPayload(parsed, activeSettings);
      if (stats.removed > 0) {
        for (const [cat, count] of Object.entries(stats.byCategory)) {
          if (count > 0) reportBlocked(count, cat);
        }
        return { text: JSON.stringify(data), removed: stats.removed, parsed: data };
      }
    } catch (_) {
      // Not valid JSON or non-standard response
    }
    return { text: rawText, removed: 0 };
  }

  // Expose pure helpers for automated testing without polluting normal site behavior
  Object.defineProperty(window, "__XAB_TEST_HOOKS__", {
    value: { filterApiPayload, filterJsonText, isPromotedTweetItem, isPromotedTrendItem, isPromotedUserItem },
    enumerable: false,
    configurable: true
  });

  // 1. Patch window.fetch
  const nativeFetch = window.fetch;
  if (typeof nativeFetch === "function") {
    window.fetch = async function patchedFetch(input, init) {
      const response = await nativeFetch.apply(this, arguments);
      try {
        if (!settings.enabled || !response || !response.ok) return response;
        const url = typeof input === "string" ? input : input?.url || response.url || "";
        if (!API_PATH_REGEX.test(url)) return response;

        const contentType = response.headers?.get?.("content-type") || "";
        if (!contentType.includes("application/json")) return response;

        const cloned = response.clone();
        const rawText = await cloned.text();
        const result = filterJsonText(rawText, settings);
        if (result.removed > 0) {
          const headers = new Headers(response.headers);
          headers.delete("content-length");
          const filteredResponse = new Response(result.text, {
            status: response.status,
            statusText: response.statusText,
            headers
          });
          try {
            Object.defineProperty(filteredResponse, "url", { value: response.url });
          } catch (_) {}
          return filteredResponse;
        }
      } catch (_) {
        // Fallback to original response
      }
      return response;
    };
  }

  // 2. Patch XMLHttpRequest (primary transport for X GraphQL API)
  const nativeOpen = XMLHttpRequest.prototype.open;
  const responseTextDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, "responseText");
  const responseDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, "response");

  if (nativeOpen && responseTextDesc && responseDesc) {
    XMLHttpRequest.prototype.open = function patchedOpen(method, url) {
      this.__xabUrl = typeof url === "string" ? url : String(url || "");
      this.__xabFiltered = null;
      return nativeOpen.apply(this, arguments);
    };

    function getFilteredXhr(xhr) {
      if (!settings.enabled || !xhr.__xabUrl || !API_PATH_REGEX.test(xhr.__xabUrl)) {
        return null;
      }
      if (xhr.readyState !== 4 || xhr.status < 200 || xhr.status >= 300) {
        return null;
      }
      if (xhr.__xabFiltered !== null) {
        return xhr.__xabFiltered;
      }

      const respType = xhr.responseType;
      if (respType === "" || respType === "text") {
        const rawText = responseTextDesc.get.call(xhr);
        const result = filterJsonText(rawText, settings);
        xhr.__xabFiltered = result.removed > 0 ? { text: result.text, parsed: result.parsed } : false;
      } else if (respType === "json") {
        const rawObj = responseDesc.get.call(xhr);
        if (rawObj && typeof rawObj === "object") {
          const cloned = structuredClone ? structuredClone(rawObj) : JSON.parse(JSON.stringify(rawObj));
          const { data, stats } = filterApiPayload(cloned, settings);
          if (stats.removed > 0) {
            for (const [cat, count] of Object.entries(stats.byCategory)) {
              if (count > 0) reportBlocked(count, cat);
            }
            xhr.__xabFiltered = { parsed: data, text: null };
          } else {
            xhr.__xabFiltered = false;
          }
        } else {
          xhr.__xabFiltered = false;
        }
      } else {
        xhr.__xabFiltered = false;
      }
      return xhr.__xabFiltered;
    }

    Object.defineProperty(XMLHttpRequest.prototype, "responseText", {
      configurable: true,
      get() {
        try {
          const filtered = getFilteredXhr(this);
          if (filtered && typeof filtered.text === "string") {
            return filtered.text;
          }
        } catch (_) {}
        return responseTextDesc.get.call(this);
      }
    });

    Object.defineProperty(XMLHttpRequest.prototype, "response", {
      configurable: true,
      get() {
        try {
          const filtered = getFilteredXhr(this);
          if (filtered) {
            if (this.responseType === "json" && filtered.parsed !== undefined) {
              return filtered.parsed;
            }
            if (typeof filtered.text === "string") {
              return filtered.text;
            }
          }
        } catch (_) {}
        return responseDesc.get.call(this);
      }
    });
  }

  // 3. React Fiber metadata check for SSR-hydrated tweets
  function hasPromotedFiber(el) {
    try {
      const keys = Object.keys(el);
      const fiberKey = keys.find((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactProps$"));
      if (!fiberKey) return false;
      let node = el[fiberKey];
      for (let i = 0; i < 14 && node; i++) {
        const props = node.memoizedProps || node;
        if (
          props?.promotedMetadata ||
          props?.tweet?.promotedMetadata ||
          props?.item?.promotedMetadata ||
          props?.item?.itemContent?.promotedMetadata ||
          props?.entry?.content?.itemContent?.promotedMetadata
        ) {
          return true;
        }
        node = node.return;
      }
    } catch (_) {}
    return false;
  }

  function scanFiberTweets() {
    if (!settings.enabled || !settings.blockFeedAds) return;
    const tweets = document.querySelectorAll('article[data-testid="tweet"]:not([data-xab-fiber-checked])');
    let count = 0;
    for (const tweet of tweets) {
      tweet.setAttribute("data-xab-fiber-checked", "1");
      if (hasPromotedFiber(tweet)) {
        const container = tweet.closest('[data-testid="cellInnerDiv"]') || tweet;
        if (!container.hasAttribute("data-xab-ad")) {
          container.setAttribute("data-xab-ad", "feed");
          count += 1;
        }
      }
    }
    if (count > 0) reportBlocked(count, "feed");
  }

  // Listen for settings sync from isolated content script
  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data) return;
    if (event.data.source === "XAB_SETTINGS_SYNC" && event.data.settings) {
      settings = { ...DEFAULT_SETTINGS, ...event.data.settings };
      if (settings.enabled && settings.blockFeedAds) {
        scanFiberTweets();
      }
    } else if (event.data.source === "XAB_TRIGGER_FIBER_SCAN") {
      scanFiberTweets();
    }
  });
})();
