# Ad Blocker for X (Twitter)

An open-source, privacy-first **Manifest V3** browser extension for **Microsoft Edge, Google Chrome, Brave, and Chromium-based browsers** that cleanly removes ads, promoted posts, promoted trends, and ad trackers on X (`x.com` / `twitter.com`).

> **Disclaimer:** This is an independent, unofficial open-source project and is **not affiliated with, endorsed by, or sponsored by X Corp.** It operates purely client-side inside your browser without bypassing paywalls, authentication, or paid features.

---

## Features (3-Layer Blocking Architecture)

1. **Layer 1 — Network Blocking (Declarative Net Request)**
   - Blocks X/Twitter ad endpoints and impression beacons (`ads-api.x.com`, `ads-api.twitter.com`, `static.ads-twitter.com`, `analytics.x.com`, `promoted_content/log.json`, and third-party ad networks initiated by X).
2. **Layer 2 — GraphQL / API & React Fiber Filtering (MAIN world)**
   - Intercepts `fetch` and `XMLHttpRequest` responses from `/i/api/graphql/` and `/i/api/2/` to strip `promotedMetadata` entries (promoted tweets, promoted replies, promoted trends, promoted "Who to follow" accounts, and video pre-roll ad metadata) **before React renders them** — preventing flicker and layout jumps.
   - Inspects React Fiber metadata as a secondary check for SSR-hydrated tweets.
3. **Layer 3 — Smart DOM Fallback & Granular Popup Controls**
   - Detects localized ad disclosures (`Ad`, `Promoted`, `โฆษณา`, `โปรโมต`, `広告`, `광고`, etc.) strictly outside tweet body text and usernames to avoid false positives.
   - Clean dark-mode popup UI with live session/all-time counters and per-category toggles:
     - Feed & Reply Ads
     - Promoted Trends & Sidebar Ads
     - Promoted Accounts (Who to follow)
     - Premium Upsell Banners (optional)
     - Network Ad Trackers

---

## Privacy

- **100% local execution** — zero telemetry, zero analytics, zero remote servers.
- **Minimal permissions** — only requests `storage`, `declarativeNetRequest`, and host access limited to `x.com` and `twitter.com`.

---

## Installation

### Microsoft Edge
1. Download or clone this repository (or grab the latest `.zip` from [Releases](https://github.com/nitiszaza27/x-ad-blocker/releases) and extract it).
2. Open `edge://extensions` in Microsoft Edge.
3. Turn on **Developer mode** (left sidebar).
4. Click **Load unpacked** and select the extracted `x-ad-blocker` folder.
5. (Optional) Click the Extensions puzzle icon and **Pin** `Ad Blocker for X` to your toolbar.

> Windows PowerShell shortcut: run `.\deploy-to-edge.ps1` to copy the folder path to your clipboard and open `edge://extensions` automatically.

### Google Chrome / Brave / Arc
1. Open `chrome://extensions` (or `brave://extensions`).
2. Enable **Developer mode** (top-right).
3. Click **Load unpacked** and select the `x-ad-blocker` folder.

---

## วิธีติดตั้งอย่างรวดเร็ว (ภาษาไทย)

1. ดาวน์โหลดโค้ดหรือแตกไฟล์ `.zip` จากหน้า [Releases](https://github.com/nitiszaza27/x-ad-blocker/releases)
2. เปิดหน้า `edge://extensions` (สำหรับ Microsoft Edge) หรือ `chrome://extensions` (สำหรับ Chrome)
3. เปิดสวิตช์ **Developer mode (โหมดนักพัฒนา)**
4. กดปุ่ม **Load unpacked (โหลดที่แตกไฟล์แล้ว)** แล้วเลือกโฟลเดอร์ `x-ad-blocker`
5. รีเฟรชหน้า `https://x.com` เพื่อเริ่มใช้งานได้ทันที

---

## Development & Testing

Requires Node.js 18+ (no external npm dependencies needed):

```bash
node tests/verify.mjs
```

The test suite validates:
- `manifest.json` structure and asset references
- `rules/ad_block_rules.json` Declarative Net Request schema
- JavaScript syntax compilation for all scripts
- GraphQL/API payload filtering (HomeTimeline, TweetDetail replies, Who to follow, Trends, Video pre-roll)
- DOM classifier precision (zero false positives on organic tweets mentioning "Ad" or "โฆษณา")

---

## Contributing

Contributions, bug reports, and selector updates are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

## License

Licensed under the [MIT License](LICENSE).
