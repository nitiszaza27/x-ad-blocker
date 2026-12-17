(() => {
  const DEFAULT_SETTINGS = {
    enabled: true,
    blockFeedAds: true,
    blockTrendsAds: true,
    blockWhoToFollowAds: true,
    blockPremiumUpsells: true,
    blockNetworkAds: true
  };

  let settings = { ...DEFAULT_SETTINGS };
  let scanScheduled = false;
  let observer = null;

  // Exact localized labels used by X for Promoted / Ad disclosures
  const EXACT_AD_LABELS = new Set([
    "ad",
    "ads",
    "promoted",
    "sponsored",
    "โฆษณา",
    "โปรโมต",
    "ได้รับการโปรโมต",
    "広告",
    "プロモーション",
    "광고",
    "推广",
    "廣告",
    "anuncio",
    "promocionado",
    "anzeige",
    "gesponsert",
    "publicité",
    "sponsorisé",
    "patrocinado",
    "annuncio",
    "реклама",
    "diiklankan",
    "iklan",
    "quảng cáo"
  ]);

  const PROMOTED_PREFIX_REGEX = /^(promoted\s+by|sponsored\s+by|โปรโมตโดย|โฆษณาโดย|プロモーション|promocionado\s+por|gesponsert\s+von|sponsorisé\s+par|patrocinado\s+por)/i;

  function applyRootClasses() {
    const root = document.documentElement;
    if (!root) return;
    root.classList.toggle("xab-enabled", Boolean(settings.enabled));
    root.classList.toggle("xab-hide-premium", Boolean(settings.enabled && settings.blockPremiumUpsells));
  }

  function syncSettingsToMainWorld() {
    try {
      window.postMessage(
        {
          source: "XAB_SETTINGS_SYNC",
          settings
        },
        window.location.origin
      );
    } catch (_) {}
  }

  function notifyBackgroundBlocked(count, category) {
    if (!count || count <= 0) return;
    try {
      chrome.runtime.sendMessage({
        type: "AD_BLOCKED",
        count,
        category
      });
    } catch (_) {
      // Extension context may be invalidated after reload
    }
  }

  function markHidden(element, category) {
    if (!element) return false;
    if (element.classList.contains("xab-hidden-ad") || element.hasAttribute("data-xab-ad")) {
      return false;
    }
    element.classList.add("xab-hidden-ad");
    element.setAttribute("data-xab-ad", category);
    return true;
  }

  function unhideByCategory(category) {
    const selector = category ? `[data-xab-ad="${category}"]` : "[data-xab-ad]";
    document.querySelectorAll(selector).forEach((el) => {
      el.classList.remove("xab-hidden-ad");
      el.removeAttribute("data-xab-ad");
    });
  }

  function isInsideExcludedTweetContent(el, tweetRoot) {
    let cur = el;
    while (cur && cur !== tweetRoot) {
      const testId = cur.getAttribute?.("data-testid");
      if (
        testId === "tweetText" ||
        testId === "User-Name" ||
        testId === "UserDescription" ||
        testId === "card.wrapper" ||
        testId === "card.layoutLarge.media" ||
        testId === "card.layoutSmall.media" ||
        testId === "quoteTweet"
      ) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function isPromotedTweetElement(tweet) {
    if (!tweet) return false;

    // 1. Explicit official promoted indicator or ad disclosure link outside tweet text
    if (tweet.querySelector('[data-testid="promotedIndicator"]')) {
      return true;
    }

    const adLinks = tweet.querySelectorAll('a[href*="/i/ads"], a[href*="business.x.com/"], a[href*="ads.x.com/"]');
    for (const link of adLinks) {
      if (!isInsideExcludedTweetContent(link, tweet)) {
        return true;
      }
    }

    // 2. Check leaf <span> elements outside tweet body/user-name for exact Ad / Promoted / โฆษณา label
    // Specifically look near the header caret button or bottom meta bar
    const caret = tweet.querySelector('[data-testid="caret"]');
    const headerRow = caret?.parentElement?.parentElement;
    if (headerRow && headerRow !== tweet) {
      const headerSpans = headerRow.querySelectorAll("span");
      for (const span of headerSpans) {
        if (span.children.length > 0) continue;
        if (isInsideExcludedTweetContent(span, tweet)) continue;
        const text = (span.textContent || "").trim().toLowerCase();
        if (EXACT_AD_LABELS.has(text)) {
          return true;
        }
      }
    }

    // 3. Check footer/social-context leaf spans outside tweetText and quoteTweet
    const spans = tweet.querySelectorAll("span");
    for (const span of spans) {
      if (span.children.length > 0) continue;
      if (isInsideExcludedTweetContent(span, tweet)) continue;
      const raw = (span.textContent || "").trim();
      if (!raw || raw.length > 48) continue;

      if (PROMOTED_PREFIX_REGEX.test(raw)) {
        return true;
      }

      // Check exact label only when inside a small metadata container (not an action button or normal link)
      if (EXACT_AD_LABELS.has(raw.toLowerCase())) {
        const inActionBar = Boolean(span.closest('[role="group"]'));
        const inButton = Boolean(span.closest('button, [role="button"]'));
        const inNormalLink = Boolean(span.closest('a:not([href*="/i/ads"])'));
        const inTime = Boolean(span.closest("time"));
        if (!inActionBar && !inButton && !inNormalLink && !inTime) {
          return true;
        }
      }
    }

    return false;
  }

  function scanTweets() {
    if (!settings.blockFeedAds) return 0;
    let hiddenCount = 0;
    const tweets = document.querySelectorAll('article[data-testid="tweet"]');
    for (const tweet of tweets) {
      const container = tweet.closest('[data-testid="cellInnerDiv"]') || tweet;
      if (container.hasAttribute("data-xab-ad")) continue;

      if (isPromotedTweetElement(tweet)) {
        if (markHidden(container, "feed")) {
          hiddenCount += 1;
        }
      }
    }
    return hiddenCount;
  }

  function scanTrendsAndSidebar() {
    if (!settings.blockTrendsAds) return 0;
    let hiddenCount = 0;
    const trends = document.querySelectorAll('[data-testid="trend"]');
    for (const trend of trends) {
      const container = trend.closest('[data-testid="cellInnerDiv"]') || trend.parentElement || trend;
      if (container.hasAttribute("data-xab-ad")) continue;

      const spans = trend.querySelectorAll("span");
      let isAd = false;
      for (const span of spans) {
        if (span.children.length > 0) continue;
        const text = (span.textContent || "").trim();
        if (!text) continue;
        if (PROMOTED_PREFIX_REGEX.test(text) || EXACT_AD_LABELS.has(text.toLowerCase())) {
          isAd = true;
          break;
        }
      }

      if (isAd && markHidden(container, "trend")) {
        hiddenCount += 1;
      }
    }
    return hiddenCount;
  }

  function scanPromotedUsers() {
    if (!settings.blockWhoToFollowAds) return 0;
    let hiddenCount = 0;
    const userCells = document.querySelectorAll('[data-testid="UserCell"]');
    for (const cell of userCells) {
      const container = cell.closest('[data-testid="cellInnerDiv"]') || cell;
      if (container.hasAttribute("data-xab-ad")) continue;

      const spans = cell.querySelectorAll("span");
      let isPromoted = false;
      for (const span of spans) {
        if (span.children.length > 0) continue;
        if (span.closest('[data-testid="UserDescription"]')) continue;
        if (span.closest('a:not([href*="/i/ads"])')) continue;
        const text = (span.textContent || "").trim();
        if (!text) continue;
        if (PROMOTED_PREFIX_REGEX.test(text) || EXACT_AD_LABELS.has(text.toLowerCase())) {
          isPromoted = true;
          break;
        }
      }

      if (isPromoted && markHidden(container, "user")) {
        hiddenCount += 1;
      }
    }
    return hiddenCount;
  }

  function scanPremiumUpsells() {
    if (!settings.blockPremiumUpsells) return 0;
    let hiddenCount = 0;
    const sidebar = document.querySelector('[data-testid="sidebarColumn"]');
    if (!sidebar) return 0;

    const premiumLinks = sidebar.querySelectorAll('a[href="/i/premium_sign_up"], a[href^="/i/premium_sign_up?"]');
    for (const link of premiumLinks) {
      const card = link.closest("aside") || link.closest("section") || link.closest("div[tabindex]") || link.parentElement?.parentElement;
      if (card && card !== sidebar && !card.hasAttribute("data-xab-ad")) {
        if (markHidden(card, "premium")) {
          hiddenCount += 1;
        }
      }
    }
    return hiddenCount;
  }

  function handleVideoPrerollAd() {
    if (!settings.blockFeedAds) return;
    const players = document.querySelectorAll('[data-testid="videoPlayer"]');
    for (const player of players) {
      // Look for X's video pre-roll "Ad" badge or "Skip Ad" button
      const skipBtn = player.querySelector('[aria-label*="Skip Ad" i], [aria-label*="ข้ามโฆษณา" i]');
      if (skipBtn && typeof skipBtn.click === "function") {
        skipBtn.click();
        continue;
      }
      const adBadge = Array.from(player.querySelectorAll("span")).find((s) => {
        if (s.children.length > 0) return false;
        const txt = (s.textContent || "").trim();
        return /^Ad(\s*·|\s+\d|$)/i.test(txt) || /^โฆษณา(\s*·|\s+\d|$)/.test(txt);
      });
      if (adBadge) {
        const video = player.querySelector("video");
        if (video && Number.isFinite(video.duration) && video.duration > 0 && video.duration <= 65) {
          video.muted = true;
          if (video.currentTime < video.duration - 0.1) {
            video.currentTime = video.duration;
          }
        }
      }
    }
  }

  function runFullScan() {
    scanScheduled = false;
    applyRootClasses();

    if (!settings.enabled) {
      unhideByCategory(null);
      return;
    }

    if (!settings.blockFeedAds) unhideByCategory("feed");
    if (!settings.blockTrendsAds) unhideByCategory("trend");
    if (!settings.blockWhoToFollowAds) unhideByCategory("user");
    if (!settings.blockPremiumUpsells) unhideByCategory("premium");

    const feedHidden = scanTweets();
    const trendHidden = scanTrendsAndSidebar();
    const userHidden = scanPromotedUsers();
    const premiumHidden = scanPremiumUpsells();
    handleVideoPrerollAd();

    if (feedHidden > 0) notifyBackgroundBlocked(feedHidden, "feed");
    if (trendHidden > 0) notifyBackgroundBlocked(trendHidden, "trend");
    if (userHidden > 0) notifyBackgroundBlocked(userHidden, "user");
    if (premiumHidden > 0) notifyBackgroundBlocked(premiumHidden, "premium");

    // Ask MAIN world to run React Fiber check on newly rendered tweets
    try {
      window.postMessage({ source: "XAB_TRIGGER_FIBER_SCAN" }, window.location.origin);
    } catch (_) {}
  }

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    requestAnimationFrame(runFullScan);
  }

  function startObserver() {
    if (observer || !document.documentElement) return;
    observer = new MutationObserver((mutations) => {
      if (!settings.enabled) return;
      for (const m of mutations) {
        if (m.addedNodes && m.addedNodes.length > 0) {
          scheduleScan();
          return;
        }
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true
    });
  }

  // Receive ad-blocked notifications from MAIN world script
  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data) return;
    if (event.data.source === "XAB_MAIN_EVENT" && event.data.type === "AD_BLOCKED") {
      notifyBackgroundBlocked(event.data.count, event.data.category || "feed");
    }
  });

  // Load persisted settings from chrome.storage.local
  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    chrome.storage.local.get(DEFAULT_SETTINGS, (stored) => {
      settings = { ...DEFAULT_SETTINGS, ...stored };
      applyRootClasses();
      syncSettingsToMainWorld();
      scheduleScan();
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      let changed = false;
      for (const key of Object.keys(DEFAULT_SETTINGS)) {
        if (key in changes) {
          settings[key] = changes[key].newValue;
          changed = true;
        }
      }
      if (changed) {
        applyRootClasses();
        syncSettingsToMainWorld();
        scheduleScan();
      }
    });
  } else {
    applyRootClasses();
    syncSettingsToMainWorld();
  }

  // Expose DOM classifier helper for automated Node/JSDOM testing
  if (typeof globalThis !== "undefined") {
    globalThis.__XAB_DOM_HOOKS__ = { isPromotedTweetElement };
  }

  startObserver();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", scheduleScan, { once: true });
  } else {
    scheduleScan();
  }
})();
