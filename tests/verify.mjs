import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const EXT_DIR = path.resolve(__dirname, "..");

// 1. Validate manifest.json and referenced files
const manifestPath = path.join(EXT_DIR, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
assert.equal(manifest.manifest_version, 3, "Must be Manifest V3");
assert.ok(manifest.name && manifest.version, "Name and version required");

const referencedFiles = [
  ...Object.values(manifest.icons || {}),
  ...Object.values(manifest.action?.default_icon || {}),
  manifest.action?.default_popup,
  manifest.background?.service_worker,
  ...(manifest.declarative_net_request?.rule_resources || []).map((r) => r.path),
  ...(manifest.content_scripts || []).flatMap((cs) => [...(cs.js || []), ...(cs.css || [])])
].filter(Boolean);

for (const rel of referencedFiles) {
  const full = path.join(EXT_DIR, rel);
  assert.ok(fs.existsSync(full), `Missing referenced file: ${rel}`);
}
console.log(`[PASS] manifest.json valid (${referencedFiles.length} referenced assets exist)`);

// 2. Validate DNR rules
const rulesPath = path.join(EXT_DIR, "rules/ad_block_rules.json");
const rules = JSON.parse(fs.readFileSync(rulesPath, "utf8"));
assert.ok(Array.isArray(rules) && rules.length >= 10, "Rules should be non-empty array");
const seenIds = new Set();
for (const r of rules) {
  assert.ok(Number.isInteger(r.id) && r.id >= 1, `Invalid rule id: ${r.id}`);
  assert.ok(!seenIds.has(r.id), `Duplicate rule id: ${r.id}`);
  seenIds.add(r.id);
  assert.equal(r.action?.type, "block", `Rule ${r.id} action must be block`);
  assert.ok(r.condition?.urlFilter, `Rule ${r.id} missing urlFilter`);
}
console.log(`[PASS] rules/ad_block_rules.json valid (${rules.length} DNR rules)`);

// 3. Syntax check all JS scripts
for (const rel of ["background.js", "scripts/network-filter.js", "scripts/content.js", "popup/popup.js"]) {
  const code = fs.readFileSync(path.join(EXT_DIR, rel), "utf8");
  new vm.Script(code, { filename: rel });
}
console.log("[PASS] All JS files pass syntax compilation");

// 4. Test network-filter.js in a sandboxed VM
const postedMessages = [];
function createNetworkFilterSandbox() {
  class MockXHR {
    open() {}
    get responseText() { return ""; }
    get response() { return ""; }
  }
  const win = {
    location: { origin: "https://x.com" },
    fetch: async () => ({ ok: true }),
    XMLHttpRequest: MockXHR,
    postMessage: (msg) => postedMessages.push(msg),
    addEventListener: () => {},
    document: { querySelectorAll: () => [] }
  };
  win.window = win;
  const ctx = vm.createContext({
    window: win,
    document: win.document,
    XMLHttpRequest: MockXHR,
    Headers: globalThis.Headers,
    Response: globalThis.Response,
    structuredClone: globalThis.structuredClone,
    console
  });
  const code = fs.readFileSync(path.join(EXT_DIR, "scripts/network-filter.js"), "utf8");
  vm.runInContext(code, ctx);
  return win.__XAB_TEST_HOOKS__;
}

const netHooks = createNetworkFilterSandbox();
assert.ok(netHooks, "Network filter test hooks must exist");

// 4a. HomeTimeline test
const homeTimelinePayload = {
  data: {
    home: {
      home_timeline_urt: {
        instructions: [
          {
            type: "TimelineAddEntries",
            entries: [
              {
                entryId: "tweet-1001",
                content: { itemContent: { itemType: "TimelineTweet", tweet_results: { result: { legacy: { full_text: "Hello X!" } } } } }
              },
              {
                entryId: "promoted-tweet-9999",
                content: { itemContent: { itemType: "TimelineTweet", promotedMetadata: { impressionId: "abc" } } }
              },
              {
                entryId: "tweet-1002",
                content: { itemContent: { itemType: "TimelineTweet", promotedMetadata: { impressionId: "def" } } }
              },
              {
                entryId: "cursor-bottom-1",
                content: { entryType: "TimelineTimelineCursor", value: "NEXT_CURSOR" }
              }
            ]
          }
        ]
      }
    }
  }
};

const homeRes = netHooks.filterJsonText(JSON.stringify(homeTimelinePayload));
assert.equal(homeRes.removed, 2, "Should remove exactly 2 promoted tweets");
const homeEntries = homeRes.parsed.data.home.home_timeline_urt.instructions[0].entries;
assert.deepEqual(Array.from(homeEntries.map((e) => e.entryId)), ["tweet-1001", "cursor-bottom-1"]);

// 4b. TweetDetail conversationthread with promoted reply + who-to-follow + trends + preroll
const mixedPayload = {
  data: {
    threaded_conversation_with_injections_v2: {
      instructions: [
        {
          type: "TimelineAddEntries",
          entries: [
            {
              entryId: "conversationthread-555",
              content: {
                entryType: "TimelineTimelineModule",
                items: [
                  { entryId: "conversationthread-555-tweet-1", item: { itemContent: { itemType: "TimelineTweet" } } },
                  { entryId: "conversationthread-555-promoted-tweet-2", item: { itemContent: { itemType: "TimelineTweet", promotedMetadata: { id: "p1" } } } }
                ]
              }
            },
            {
              entryId: "who-to-follow-1",
              content: {
                entryType: "TimelineTimelineModule",
                items: [
                  { entryId: "who-to-follow-1-user-1", item: { itemContent: { itemType: "TimelineUser" } } },
                  { entryId: "who-to-follow-1-user-2", item: { itemContent: { itemType: "TimelineUser", promotedMetadata: { id: "u1" } } } }
                ]
              }
            },
            {
              entryId: "trends-module",
              content: {
                entryType: "TimelineTimelineModule",
                items: [
                  { entryId: "trend-1", item: { itemContent: { itemType: "TimelineTrend", name: "#Thailand" } } },
                  { entryId: "trend-2", item: { itemContent: { itemType: "TimelineTrend", name: "#BrandPromo", promotedMetadata: { id: "t1" } } } }
                ]
              }
            }
          ]
        }
      ]
    },
    videoConfig: {
      track: { contentType: "video" },
      preroll_metadata: { adId: "video-ad-1" }
    }
  }
};

const mixedRes = netHooks.filterJsonText(JSON.stringify(mixedPayload));
assert.equal(mixedRes.removed, 4, "Should remove 1 promoted reply + 1 promoted user + 1 promoted trend + 1 preroll");
const mixedEntries = mixedRes.parsed.data.threaded_conversation_with_injections_v2.instructions[0].entries;
assert.equal(mixedEntries[0].content.items.length, 1, "Organic reply preserved");
assert.equal(mixedEntries[1].content.items.length, 1, "Organic who-to-follow preserved");
assert.equal(mixedEntries[2].content.items.length, 1, "Organic trend preserved");
assert.equal(mixedRes.parsed.data.videoConfig.preroll_metadata, undefined, "Preroll stripped");

// 4c. Disabled setting leaves payload untouched
const disabledRes = netHooks.filterApiPayload(structuredClone(homeTimelinePayload), {
  enabled: false,
  blockFeedAds: true,
  blockTrendsAds: true,
  blockWhoToFollowAds: true
});
assert.equal(disabledRes.stats.removed, 0, "Disabled filter must not remove anything");
console.log("[PASS] network-filter.js GraphQL/API filtering tests passed");

// 5. Test content.js DOM detection logic (zero false positives)
function makeEl(tag, attrs = {}, text = "", children = []) {
  const el = {
    tagName: tag.toUpperCase(),
    attrs: { ...attrs },
    textContent: text,
    children: [],
    parentElement: null,
    getAttribute(name) { return this.attrs[name] ?? null; },
    hasAttribute(name) { return name in this.attrs; },
    setAttribute(name, val) { this.attrs[name] = String(val); },
    removeAttribute(name) { delete this.attrs[name]; },
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matchesSimple(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(sel) {
      const selectors = sel.split(",").map((s) => s.trim());
      const out = [];
      const visit = (node) => {
        for (const c of node.children) {
          if (selectors.some((s) => matchesSimple(c, s))) out.push(c);
          visit(c);
        }
      };
      visit(this);
      return out;
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  };
  for (const c of children) {
    c.parentElement = el;
    el.children.push(c);
  }
  return el;
}

function matchesSimple(el, sel) {
  if (sel === "span" || sel === "time") return el.tagName === sel.toUpperCase();
  if (sel === 'button, [role="button"]') return el.tagName === "BUTTON" || el.attrs.role === "button";
  if (sel === "button") return el.tagName === "BUTTON";
  if (sel === '[role="button"]') return el.attrs.role === "button";
  if (sel === '[role="group"]') return el.attrs.role === "group";
  if (sel === 'a:not([href*="/i/ads"])') return el.tagName === "A" && !(el.attrs.href || "").includes("/i/ads");
  const testIdMatch = sel.match(/^\[data-testid="([^"]+)"\]$/);
  if (testIdMatch) return el.attrs["data-testid"] === testIdMatch[1];
  const hrefContains = sel.match(/^a\[href\*="([^"]+)"\]$/);
  if (hrefContains) return el.tagName === "A" && (el.attrs.href || "").includes(hrefContains[1]);
  return false;
}

const domCtx = vm.createContext({
  window: {
    location: { origin: "https://x.com" },
    postMessage: () => {},
    addEventListener: () => {}
  },
  document: {
    readyState: "complete",
    documentElement: {
      classList: { toggle: () => {} }
    },
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener: () => {}
  },
  MutationObserver: class { observe() {} },
  requestAnimationFrame: () => {},
  globalThis: {},
  console
});
domCtx.globalThis = domCtx;
vm.runInContext(fs.readFileSync(path.join(EXT_DIR, "scripts/content.js"), "utf8"), domCtx);
const { isPromotedTweetElement } = domCtx.__XAB_DOM_HOOKS__;

// 5a. Normal tweet containing "Ad" and "โฆษณา" inside tweetText and User-Name -> MUST BE FALSE
const normalTweet = makeEl("article", { "data-testid": "tweet" }, "", [
  makeEl("div", {}, "", [
    makeEl("div", { "data-testid": "User-Name" }, "", [makeEl("span", {}, "Ad")]),
    makeEl("div", {}, "", [makeEl("button", { "data-testid": "caret" }, "•••")])
  ]),
  makeEl("div", { "data-testid": "tweetText" }, "", [
    makeEl("span", {}, "Ad"),
    makeEl("span", {}, "โฆษณา")
  ])
]);
assert.equal(isPromotedTweetElement(normalTweet), false, "Normal tweet talking about Ad/โฆษณา must NOT be blocked");

// 5b. Real promoted tweet with "Ad" label next to caret -> MUST BE TRUE
const promotedEnTweet = makeEl("article", { "data-testid": "tweet" }, "", [
  makeEl("div", {}, "", [
    makeEl("div", { "data-testid": "User-Name" }, "", [makeEl("span", {}, "SomeBrand")]),
    makeEl("div", {}, "", [
      makeEl("div", {}, "", [makeEl("span", {}, "Ad")]),
      makeEl("div", {}, "", [makeEl("button", { "data-testid": "caret" }, "•••")])
    ])
  ]),
  makeEl("div", { "data-testid": "tweetText" }, "", [makeEl("span", {}, "Buy our new gadget!")])
]);
assert.equal(isPromotedTweetElement(promotedEnTweet), true, "Promoted tweet with header Ad badge MUST be blocked");

// 5c. Real promoted tweet in Thai UI with "โฆษณา" label -> MUST BE TRUE
const promotedThTweet = makeEl("article", { "data-testid": "tweet" }, "", [
  makeEl("div", {}, "", [
    makeEl("div", { "data-testid": "User-Name" }, "", [makeEl("span", {}, "ThaiBrand")]),
    makeEl("div", {}, "", [
      makeEl("span", {}, "โฆษณา"),
      makeEl("button", { "data-testid": "caret" }, "•••")
    ])
  ]),
  makeEl("div", { "data-testid": "tweetText" }, "", [makeEl("span", {}, "โปรโมชั่นพิเศษวันนี้!")])
]);
assert.equal(isPromotedTweetElement(promotedThTweet), true, "Thai promoted tweet with โฆษณา badge MUST be blocked");

// 5d. Real promoted tweet with promotedIndicator -> MUST BE TRUE
const promotedIndicatorTweet = makeEl("article", { "data-testid": "tweet" }, "", [
  makeEl("div", { "data-testid": "promotedIndicator" }, "Promoted")
]);
assert.equal(isPromotedTweetElement(promotedIndicatorTweet), true, "Tweet with promotedIndicator MUST be blocked");

console.log("[PASS] content.js DOM ad classifier tests passed (0 false positives)");
console.log("\nALL VERIFICATION CHECKS PASSED!");
