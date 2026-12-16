<div align="center">

# 🎨 Civitai.red Batch Downloader

**A Chrome extension for batch-selecting and downloading images / videos from [civitai.red](https://civitai.red), organized into `author/id.format` folders.**

English · [中文](README.md) · [Disclaimer](#-disclaimer)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](../LICENSE)
[![Chrome Extension](https://img.shields.io/badge/Chrome-Extension-4285F4.svg)](https://developer.chrome.com/docs/extensions/)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-34A853.svg)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![Platform](https://img.shields.io/badge/Platform-Chrome%20%2F%20Edge%20%2F%20Brave-lightgrey.svg)](#)

</div>

> Batch-select images and videos on civitai.red **list pages and post pages, then download them with one click**. Files are auto-organized into `subfolder / author / id.ext`, saving you from right-clicking "Save As" one by one.

---

## ✨ Features

- ✅ **Batch select & download** — click to toggle / `Shift + click` range select / select all / videos only / images only / invert / clear
- ✅ **Original quality** — reads the original image/video URL directly from the DOM on post pages (no re-encoding); auto-opens detail pages for list pages
- ✅ **Auto-organized** — files saved into `subfolder / author / id.ext`; the subfolder can have several levels (e.g. `civitai/videos/favorites`)
- ✅ **Author detection** — taken from the card or the page URL (`/user/<name>/videos`) first, then from the detail page
- ✅ **Download queue** — tasks are persisted and can be retried / paused / resumed / deleted; if the browser recycles the background worker, in-flight downloads are picked up again instead of restarted
- ✅ **Save-location check** — every file's real save path is verified after download; if another extension rewrites the file name it is reported as an error instead of a false "completed"
- ✅ **Smart deduplication** — media already present in the download folder is auto-skipped, preventing duplicate downloads
- ✅ **Draggable floating panel** — drag the panel anywhere (its position is remembered); double-click the title bar to reset
- ✅ **Right-click save** — right-click any image/video to download just that one
- ✅ **Native downloads** — uses the browser's native `chrome.downloads` API: no CORS restrictions, correct Referer included
- ✅ **SPA-aware** — MutationObserver handles lazy loading, route changes, and dynamically added cards

---

## 📦 Installation

This extension is not on the Chrome Web Store. Load it in developer mode:

1. Download / clone this repository.
2. Open Chrome and navigate to `chrome://extensions`.
3. Toggle **Developer mode** (top-right) on.
4. Click **Load unpacked** and select the repository root (the directory that contains `manifest.json`).
5. The extension icon appears in the toolbar. Open [civitai.red](https://civitai.red) and log in, then you're ready to go.

> 💡 **Edge / Brave and other Chromium browsers** are also supported — same steps (Edge uses `edge://extensions`).
>
> ⚠️ **If a "Save As" dialog pops up for every file**: go to `chrome://settings/downloads` and turn off **"Ask where to save each file before downloading"**.
>
> 💡 **After updating the extension code** (and reloading it), civitai.red tabs that were already open must be **refreshed** to pick up the new page script.

---

## 🚀 Usage

### Option 1: Select + Batch Download (list pages / post pages)

1. Open a civitai.red list page (e.g. `/images`, `/user/<name>/videos`) or a post page. A floating panel **"Civitai 下载"** appears on the right.
2. Click **开启选择模式** (enable select mode) — a checkbox appears on the top-left of each card. Click to select images/videos; hold `Shift` and click another card for **range selection**.
3. Use the panel's **Select all / Videos only / Images only / Invert / Clear** buttons and see how many items are selected. The toolbar popup offers the same actions.
4. Click **下载所选** (Download Selected). Expand **下载列表** (download list) in the panel to see each task's status and retry / pause / resume / delete; hover a completed task to see where the file was actually saved.
5. **Drag the panel's title bar** to move it anywhere (the position is remembered); **double-click the title bar** to reset it.

Files are saved to `Chrome Downloads / subfolder / author / id.ext` — see "Save Path" below.

### Option 2: Right-click Save (any image/video)

Right-click any image or video → **"Civitai: Save this image/video (original quality)"**. The extension reads the element's original URL (auto-opens the detail page if missing) and downloads it to the same folder structure as Option 1.

> ⚠️ You **must operate inside a logged-in civitai.red tab** (the login cookie lives in that page).

---

## 📁 Save Path

```
<Chrome Downloads> / <subfolder> / <author> / <media id>.<extension>
```

| Field | Description |
|-------|-------------|
| **Subfolder** | Configurable in settings; defaults to `civitai`, may have several levels (e.g. `civitai/videos/favorites`). Leave empty for `Downloads / author / id.ext` |
| **Author** | Taken from the card / page URL (`/user/<name>/…`) first, then from the detail page; `unknown` when neither is available |
| **Filename** | `<media id>.<extension>`, e.g. `110915488.jpg`, `48496093.mp4` |

> 💡 The browser only allows an extension to write to the **Chrome Downloads folder** and its subfolders — it cannot silently save elsewhere. To put files on another drive or folder, change the browser's download location (this applies to all downloads); the settings page has a button that takes you straight there.

---

## ⚙️ Settings

Click the toolbar icon → **Open Settings**, or the ⚙ in the floating panel's title bar:

- **Save subfolder** — may have several levels; leave empty to skip it.
- **Change Chrome download location / open the download folder** — see "Save Path" above.
- **Download self-test** — downloads a small test file (deleted right away) to confirm files land inside the subfolder. See the first FAQ entry.
- **Download history** — view deduplicated count; one-click clear.

---

## 🛠️ How It Works

Downloads use the browser's **native `chrome.downloads`** (same path as right-click "Save As"):

- **No CORS restrictions** — native downloads don't enforce cross-origin checks, so `image.civitai.com` is directly reachable.
- **Correct Referer automatically** — the download request is sent with the origin of the current civitai.red tab, so `Referer: https://civitai.red/` is naturally correct.
- **Subdirectories supported** — passing `civitai/<author>/<id>.<ext>` makes Chrome create the folders automatically.

**File names, and where files actually end up.** Chrome lets every installed extension with an `onDeterminingFilename` listener vote on a download's file name, and the last one in load order wins — even if it only registered a listener and did nothing. This extension votes for its own downloads, then verifies the real save path once the target is determined. If another extension rewrote the path, the file is discarded, the task fails with an explicit reason and the queue is paused (see FAQ). The **download self-test** on the settings page checks for this conflict.

**Download queue.** Tasks are persisted in `chrome.storage`; the background service worker processes them one at a time and, after being recycled by the browser, re-attaches to a download that is still running instead of starting it over.

Getting the original-quality URL has two cases:

- **Post page** (`/posts/<id>`): the gallery already shows `original=true` images/videos → **read the DOM URL directly without reloading** (saves bandwidth).
- **Videos / images list page**: cards are thumbnails → the background **opens `/images/<id>` detail-page tabs one by one**, reads the original URL, then downloads (consistent with the Node project's "open detail pages one by one" approach).
- The `?ids=` API currently returns 500/503 (overloaded) and is unavailable.

---

## ❓ FAQ

<details>
<summary><b>Files don't end up in the author folder — they're scattered in the Downloads root?</b></summary>

Check the task in the panel's download list:

- If it shows <b>failed</b> with "保存位置被其他扩展改写" (save location rewritten by another extension): another installed extension has taken over download file names. Chrome gives the last-loaded extension with an `onDeterminingFilename` listener the final say — even one that only registers a listener and does nothing. Typical culprits are download managers and video sniffers (IDM, Xunlei/Thunder, FDM, Motrix, DownThemAll, Video DownloadHelper…), or <b>a second copy of this extension</b>. This extension cannot jump ahead of that order; it reports the problem instead: the renamed file is deleted and the queue is paused.

  Fix: disable that extension on `chrome://extensions` (or remove the duplicate copy), run the download self-test on the settings page until it passes, then click 重试全部 / 恢复全部 (retry all / resume all) in the panel.

- If it shows <b>completed</b>: hover the task to see the actual save path. If the file really is somewhere else, please open an Issue with the background (service worker) console log.

</details>

<details>
<summary><b>Author shows as "unknown"?</b></summary>

The author is taken from the card and the page URL first, then from the detail page. If it still shows `unknown` on a page like `/user/<name>/videos`, <b>refresh the civitai tab</b> so the new page script takes effect, then select and download again.

</details>

<details>
<summary><b>Do I have to start over if the download queue is interrupted?</b></summary>

No. The queue is persisted: after the browser recycles the background worker, a download still in progress is picked up again rather than restarted, and unfinished tasks are re-queued automatically. For paused tasks, click 恢复全部 (resume all) to continue.

</details>

<details>
<summary><b>Downloaded images won't open / look like thumbnails?</b></summary>

Cards on list pages are thumbnails by default; the extension automatically opens the detail page to fetch the original URL. If a specific file is still a thumbnail, make sure your network can reach the civitai detail page, then retry that file.
</details>

<details>
<summary><b>"Download Selected" does nothing when clicked?</b></summary>

Make sure: (1) the current tab is civitai.red and you're logged in; (2) at least one item is selected; (3) the browser hasn't blocked multiple file downloads (if there's a block prompt in the top-right, click "Allow").
</details>

<details>
<summary><b>Why does it ask where to save every time?</b></summary>

That's Chrome's global download setting — see the ⚠️ note under "Installation" above. Turn off "Ask where to save each file before downloading".
</details>

<details>
<summary><b>Will it download duplicate files?</b></summary>

No. Before downloading, the extension checks Chrome's download history: media that is already in the download folder and still on disk is skipped. Successful downloads are also recorded, and the record can be viewed or cleared on the settings page.
</details>

---

## 🧩 Directory Structure

```
civitai-downloader-chrome-extension/
├── manifest.json          # MV3: downloads/storage/scripting/tabs/notifications/contextMenus
├── civitai-core.js        # shared pure functions (page detection, id parsing, author names, path building)
├── background.js          # service worker: persisted download queue + file-name vote & save-path check + contextMenus + message routing
├── content.js             # page injection: draggable floating panel + select / range select + author detection + download list
├── content.css            # checkbox / floating panel styles
├── popup.html / popup.js  # toolbar popup
├── options.html / options.js  # settings page (subfolder / download location / self-test / history)
├── gen-icons.js           # generate icons (node gen-icons.js)
└── icons/                 # 16/32/48/128 PNG
```

### For maintainers

- `civitai-core.js`: pure functions (page detection, id extraction, author names, filename/extension, path building), shared across pages.
- `content.js`: injects the draggable floating panel + checkboxes; handles SPA routing & lazy loading (MutationObserver); Shift range-select; author detection (card link → walk up to an author row outside the card → page URL → title); right-click save; sends `{id, url, author, kind, pageUrl}` to background.
- `background.js`: the task queue is persisted in `chrome.storage.local.queue` and processed one at a time; URL fetching (use the URL if the task has one, otherwise open the detail page in a tab and inject a script). For each download it votes on the file name via `onDeterminingFilename`, verifies the real save path once the target is determined, and treats a rewritten path as a conflict (`handleNameConflict`). On every start the service worker runs recovery (`boot`) and re-attaches to a download that is still in progress, so nothing is downloaded twice.

---

## 🤝 Contributing

Issues and PRs are welcome! Please open an Issue first to describe the problem or proposal so we can align on direction.

1. Fork this repository
2. Create a branch `git checkout -b feature/your-feature`
3. Commit your changes `git commit -m "feat: ..."`
4. Push `git push origin feature/your-feature`
5. Open a Pull Request

---

## 📜 License

This project is open-sourced under the [MIT License](../LICENSE). You are free to use, modify, and distribute it.

---

## ⚖️ Disclaimer

**By installing or using this extension, you agree to the following:**

1. **No affiliation with Civitai.** This is an independent, third-party tool. Civitai (civitai.red / civitai.com) and its affiliates did not develop, sponsor, authorize, or endorse this project. All trademarks, logos, and brand names are the property of their respective owners.

2. **For personal, lawful use only.** This extension is intended to help individuals organize and download content they are **authorized** to access.

3. **You assume all risk and responsibility.** This extension does not store, proxy, or re-upload any content — all downloads happen directly between your browser and Civitai's servers. **You are solely responsible** for the legality of the content you download, use, or distribute, including but not limited to **copyright, rights of publicity, privacy, protection of minors, and your local laws**. The author is not liable for any direct or indirect damages arising from the use or misuse of this extension.

4. **Respect the target site's Terms.** Please read and comply with civitai.red's Terms of Service, content policies, and rate limits. Do **not** use this tool for commercial scraping, large-scale automation, access-control circumvention, payment bypass, or any activity that violates the website's rules or applicable law.

5. **Content compliance.** If downloaded content involves copyrighted works, follow the corresponding license (e.g., the license stated on the Civitai model/image page). For content involving real persons, ensure you have proper authorization. **It is strictly prohibited** to download, store, or distribute any illegal content, including but not limited to CSAM and non-consensual intimate content.

6. **No warranty.** This extension depends on the website's page structure; site changes may break functionality. The author is under no obligation to maintain it and provides no guarantee of availability or correctness.

7. **Takedown requests.** If you are a rights holder and believe this project affects your legitimate rights, contact the author via [Issues](../../issues) or email. **Note: this project does not host any copyrighted media files itself.**

**By continuing to install or use this extension, you acknowledge that you have read and accepted all of the above terms. If you do not agree, please uninstall and stop using it immediately.**

---

<div align="center">

<sub>Built with ❤️ for the Civitai community. Use responsibly.</sub>

</div>
